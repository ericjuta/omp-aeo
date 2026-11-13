import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, chmod, rm, readFile, stat, realpath } from 'node:fs/promises';
import { join, dirname, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { canonicalJSON, digest, parseJSON, sha256 } from '../../core/src/contracts/json.ts';
import {
  ENVIRONMENT,
  EXECUTABLE_SHA256,
  LOCK_SHA256,
  OVERLAY,
  RELEASE,
  SOURCE_COMMIT,
  SUBJECT_PROMPT,
  TOOL_SCHEMA_HASH,
  REQUIRED_RUNTIME_TESTS,
  expectedSystemPrompt,
  launchArgs,
} from './constants.ts';
import { record, WorkerFault } from './protocol.ts';
import type { RuntimePin, ModelPrices } from './types.ts';

const HOST_ENV = {
  PATH: '/usr/local/bin:/usr/bin:/bin',
  HOME: '/nonexistent',
  DOCKER_CONFIG: '/nonexistent',
};
const docker = ['--host', 'unix:///var/run/docker.sock'];
export const ISOLATION_ARGS = [
  '--network=none',
  '--read-only',
  '--cap-drop=ALL',
  '--security-opt=no-new-privileges',
  '--pids-limit=64',
  '--memory=1g',
  '--cpus=1',
  '--user=65532:65532',
  '--tmpfs',
  '/trial:rw,nosuid,nodev,size=128m,mode=1777',
  '--tmpfs',
  '/trial/home:rw,exec,nosuid,nodev,size=256m,mode=700,uid=65532,gid=65532',
  '--tmpfs',
  '/tmp:rw,nosuid,nodev,size=128m,mode=1777',
];
function modelConfiguration(
  provider: string,
  model: string,
  prices?: ModelPrices,
  outputTokens?: number,
) {
  return {
    providers: {
      [provider]: {
        baseUrl: 'http://127.0.0.1:18489/v1',
        api: 'openai-completions',
        apiKey: 'INTENT_LAB_PROVIDER_KEY',
        models: [
          {
            id: model,
            name: model,
            reasoning: false,
            input: ['text'],
            contextWindow: 65536,
            maxTokens: outputTokens ?? 4096,
            cost: prices ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    },
  };
}
function configurationHash(models: unknown, overlay: unknown): string {
  return digest({ models, overlay, subjectPrompt: SUBJECT_PROMPT, environment: ENVIRONMENT });
}
export function validatePin(pin: RuntimePin): void {
  if (
    process.platform !== 'linux' ||
    process.arch !== 'x64' ||
    pin.release !== RELEASE ||
    pin.sourceCommit !== SOURCE_COMMIT ||
    pin.executablePath !== '/opt/omp' ||
    pin.executableSha256 !== EXECUTABLE_SHA256 ||
    pin.dependencyLockSha256 !== LOCK_SHA256 ||
    !/^sha256:[a-f0-9]{64}$/.test(pin.imageDigest)
  )
    throw new WorkerFault('RUNTIME_PIN_MISMATCH', 'runner_error');
}
export function dockerCommand(args: string[], timeout = 30000): string {
  const child = spawnSync('/usr/bin/docker', [...docker, ...args], {
    env: HOST_ENV,
    encoding: 'utf8',
    timeout,
    maxBuffer: 1024 * 1024,
  });
  if (child.status !== 0 || child.error)
    throw new WorkerFault('DOCKER_COMMAND_FAILED', 'runner_error');
  return child.stdout.trim();
}
export async function doctorOMP(runtime?: RuntimePin): Promise<{
  available: boolean;
  qualified: boolean;
  blockers: string[];
  runtime: RuntimePin | null;
}> {
  const blockers: string[] = [];
  if (!runtime)
    return {
      available: false,
      qualified: false,
      blockers: ['No pinned runtime supplied. Run packages/omp/scripts/prepare-runtime.ts.'],
      runtime: null,
    };
  let available = false,
    qualified = false;
  try {
    validatePin(runtime);
    if (
      dockerCommand(['image', 'inspect', runtime.imageDigest, '--format', '{{.Id}}']) !==
      runtime.imageDigest
    )
      throw new WorkerFault('IMAGE_DIGEST_MISMATCH', 'runner_error');
    const observed = record(
      parseJSON(
        dockerCommand([
          'run',
          '--rm',
          ...ISOLATION_ARGS,
          '--entrypoint',
          '/usr/local/bin/bun',
          runtime.imageDigest,
          '-e',
          "console.log(JSON.stringify({hash:new Bun.CryptoHasher('sha256').update(await Bun.file('/opt/omp').arrayBuffer()).digest('hex'),version:Bun.spawnSync(['/opt/omp','--version'],{env:{PATH:'/usr/bin:/bin',HOME:'/trial'}}).stdout.toString().trim(),runtime:Bun.version}))",
        ]),
      ),
    );
    if (observed.hash !== EXECUTABLE_SHA256 || observed.version !== `omp/${RELEASE}`)
      throw new WorkerFault('EXECUTABLE_VERSION_HASH_MISMATCH', 'runner_error');
    available = true;
    if (runtime.qualificationPath) {
      if ((await stat(runtime.qualificationPath)).size > 1024 * 1024)
        throw new WorkerFault('QUALIFICATION_SIZE_LIMIT', 'runner_error');
      const bytes = await readFile(runtime.qualificationPath);
      if (sha256(bytes) !== runtime.qualificationSha256)
        throw new WorkerFault('QUALIFICATION_DIGEST_MISMATCH', 'runner_error');
      const receipt = record(parseJSON(bytes));
      qualified =
        receipt.schema === 'intent-lab.omp-qualification.v1' &&
        receipt.qualified === true &&
        receipt.release === RELEASE &&
        receipt.sourceCommit === SOURCE_COMMIT &&
        receipt.executableSha256 === runtime.executableSha256 &&
        receipt.imageDigest === runtime.imageDigest &&
        receipt.dependencyLockSha256 === LOCK_SHA256 &&
        receipt.configHash ===
          configurationHash(
            modelConfiguration('intent-lab-fixture', 'intent-lab-fixture-model'),
            OVERLAY,
          ) &&
        receipt.promptHash === digest(expectedSystemPrompt()) &&
        receipt.toolSchemaHash === TOOL_SCHEMA_HASH &&
        Array.isArray(receipt.tests) &&
        receipt.tests.every((t) => record(t).passed === true) &&
        REQUIRED_RUNTIME_TESTS.every((id) =>
          (receipt.tests as unknown[]).some((t) => record(t).id === id),
        );
      if (!Array.isArray(receipt.artifacts) || !receipt.artifacts.length) qualified = false;
      else {
        const base = await realpath(dirname(runtime.qualificationPath));
        for (const raw of receipt.artifacts) {
          const artifact = record(raw);
          if (typeof artifact.path !== 'string')
            throw new WorkerFault('QUALIFICATION_ARTIFACT_PATH', 'runner_error');
          const path = await realpath(resolve(base, artifact.path));
          if (
            !path.startsWith(base + sep) ||
            (await stat(path)).size > 16 * 1024 * 1024 ||
            sha256(await readFile(path)) !== artifact.sha256
          )
            throw new WorkerFault('QUALIFICATION_ARTIFACT_MISMATCH', 'runner_error');
        }
      }
    }
    if (!qualified)
      blockers.push('Exact executable/image has no passing actual-runtime qualification receipt.');
    if (runtime.provider && !process.env[runtime.provider.credentialEnv]?.trim())
      blockers.push('Configured provider credential is missing or empty.');
  } catch (e) {
    qualified = false;
    blockers.push(e instanceof WorkerFault ? e.code : 'RUNTIME_INSPECTION_FAILED');
  }
  return { available, qualified, blockers, runtime };
}
export interface InferenceRequest {
  body: Record<string, unknown>;
  signal: AbortSignal;
  sequence: number;
  markDispatched(): void;
}
export type InferenceHandler = (request: InferenceRequest) => Promise<Response>;
export interface InferenceReceipt {
  sequence: number;
  model: string;
  bodySha256: string;
  forwardedBodySha256: string | null;
  dispatched: boolean;
  status: number | null;
  failed: boolean;
}
export interface IsolatedProcess {
  child: ChildProcessWithoutNullStreams;
  args: string[];
  configurationHash: string;
  requests: InferenceReceipt[];
  violations: string[];
  cleanup(): Promise<void>;
  kill(): Promise<void>;
}
export async function launchIsolated(options: {
  runtime: RuntimePin;
  provider: string;
  model: string;
  thinking: string;
  wallMs: number;
  cost: number;
  maxRequests: number;
  infer: InferenceHandler;
  signal: AbortSignal;
  onFailure(error: WorkerFault): void;
  operatorSkill?: string;
  prices?: ModelPrices;
  outputTokens?: number;
}): Promise<IsolatedProcess> {
  validatePin(options.runtime);
  const directory = await mkdtemp(join(tmpdir(), 'intent-omp-'));
  const name = 'intent-omp-' + randomUUID();
  const config = join(directory, 'config');
  const bridge = join(directory, 'bridge');
  const requests: InferenceReceipt[] = [];
  const dispatchedBodies = new Set<string>();
  const violations: string[] = [];
  const controllers = new Set<AbortController>();
  const server = createServer(async (req, res) => {
    const abort = new AbortController();
    controllers.add(abort);
    const canceled = () => abort.abort();
    options.signal.addEventListener('abort', canceled, { once: true });
    res.on('close', () => {
      if (!res.writableFinished) abort.abort();
    });
    let receipt: InferenceReceipt | undefined;
    try {
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
        violations.push('UNDECLARED_ENDPOINT');
        res.writeHead(403).end();
        return;
      }
      const pieces: Buffer[] = [];
      let size = 0;
      for await (const data of req) {
        size += data.length;
        if (size > 4 * 1024 * 1024) throw new WorkerFault('INFERENCE_INPUT_LIMIT');
        pieces.push(data);
      }
      const bytes = Buffer.concat(pieces);
      const body = record(parseJSON(bytes));
      receipt = {
        sequence: requests.length + 1,
        model: String(body.model),
        bodySha256: digest(body),
        forwardedBodySha256: null,
        dispatched: false,
        status: null,
        failed: false,
      };
      requests.push(receipt);
      if (body.model !== options.model) {
        violations.push('UNDECLARED_MODEL');
        res.writeHead(403).end();
        return;
      }
      if (requests.length > options.maxRequests) {
        violations.push('PROVIDER_REQUEST_BUDGET');
        options.onFailure(new WorkerFault('PROVIDER_REQUEST_BUDGET', 'task_budget_exhausted'));
        res.writeHead(429, { 'x-should-retry': 'false' }).end();
        return;
      }
      if (options.signal.aborted) throw new WorkerFault('CANCELED', 'canceled');
      if (dispatchedBodies.has(receipt.bodySha256)) {
        options.onFailure(new WorkerFault('HIDDEN_PROVIDER_RETRY', 'provider_error'));
        res.writeHead(400).end();
        return;
      }
      dispatchedBodies.add(receipt.bodySha256);
      const captured = receipt;
      const canceled = Promise.withResolvers<never>();
      const cancel = () => canceled.reject(new WorkerFault('INFERENCE_CANCELED', 'canceled'));
      abort.signal.addEventListener('abort', cancel, { once: true });
      let ownsResponse = true;
      const operation = options.infer({
        body,
        signal: abort.signal,
        sequence: receipt.sequence,
        markDispatched() {
          captured.dispatched = true;
          captured.forwardedBodySha256 = digest(body);
        },
      });
      void operation.then(
        (response) => {
          if (!ownsResponse) void response.body?.cancel().catch(() => {});
        },
        () => {},
      );
      let response: Response;
      try {
        response = await Promise.race([operation, canceled.promise]);
      } catch (error) {
        ownsResponse = false;
        throw error;
      } finally {
        abort.signal.removeEventListener('abort', cancel);
      }
      receipt.status = response.status;
      // Stock OMP's low-level HTTP retries are independent of retry.enabled.
      // Terminate this admitted attempt before any transient failure can cause
      // another upstream dispatch. Preserve its original status in the receipt.
      if ([408, 429].includes(response.status) || response.status >= 500) {
        options.onFailure(new WorkerFault('PROVIDER_HTTP_ERROR', 'provider_error'));
        await response.body?.cancel();
        res.destroy();
        return;
      }
      res.writeHead(response.status, {
        'content-type': response.headers.get('content-type') ?? 'application/json',
      });
      let output = 0;
      if (response.body)
        for await (const part of response.body) {
          output += part.length;
          if (output > 16 * 1024 * 1024) throw new WorkerFault('PROVIDER_OUTPUT_LIMIT');
          if (!res.write(part)) {
            const wait = Promise.withResolvers<void>();
            const close = () => wait.reject(new Error('closed'));
            res.once('drain', wait.resolve);
            res.once('close', close);
            try {
              await wait.promise;
            } finally {
              res.off('drain', wait.resolve);
              res.off('close', close);
            }
          }
        }
      res.end();
    } catch (error) {
      if (error instanceof WorkerFault && error.category !== 'canceled')
        violations.push(error.code);
      if (receipt) receipt.failed = true;
      if (!options.signal.aborted && receipt?.dispatched)
        options.onFailure(new WorkerFault('PROVIDER_TRANSPORT_ERROR', 'provider_error'));
      if (!res.headersSent) res.writeHead(502);
      res.end();
    } finally {
      controllers.delete(abort);
      options.signal.removeEventListener('abort', canceled);
    }
  });
  let child: ChildProcessWithoutNullStreams | undefined;
  let cleaned = false;
  let removal: Promise<void> | undefined;
  function kill(): Promise<void> {
    if (removal) return removal;
    for (const c of controllers) c.abort();
    // Keep draining RPC and HTTP while Docker tears down the container. A
    // synchronous rm blocks those drains and can deadlock its own shutdown.
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    removal = promise;
    const remover = spawn('/usr/bin/docker', [...docker, 'rm', '-f', name], {
      env: HOST_ENV,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      remover.kill('SIGKILL');
      child?.kill('SIGKILL');
    }, 15000);
    remover.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 4096) stderr += chunk.toString('utf8').slice(0, 4096 - stderr.length);
    });
    remover.once('error', () => {
      clearTimeout(timeout);
      child?.kill('SIGKILL');
      reject(new WorkerFault('CONTAINER_CLEANUP_SPAWN_FAILED', 'runner_error'));
    });
    remover.once('close', (code) => {
      clearTimeout(timeout);
      child?.kill('SIGKILL');
      if (timedOut) reject(new WorkerFault('CONTAINER_CLEANUP_TIMEOUT', 'runner_error'));
      else if (code === 0 || stderr.includes('No such container')) resolve();
      else reject(new WorkerFault('CONTAINER_CLEANUP_FAILED', 'runner_error'));
    });
    return removal;
  }
  async function cleanup(): Promise<void> {
    if (cleaned) return;
    cleaned = true;
    try {
      await kill();
    } finally {
      server.closeAllConnections();
      const closed = Promise.withResolvers<void>();
      server.close(() => closed.resolve());
      await closed.promise;
      await rm(directory, { recursive: true, force: true });
    }
  }
  try {
    await chmod(directory, 0o755);
    await mkdir(config, { mode: 0o755 });
    await mkdir(bridge, { mode: 0o755 });
    const args = launchArgs(
      options.provider,
      options.model,
      options.thinking,
      options.wallMs,
      options.cost,
    ).filter((arg) => !options.operatorSkill || arg !== '--no-skills');
    await writeFile(
      join(config, 'launch.json'),
      canonicalJSON({
        args,
        environment: ENVIRONMENT,
        executableSha256: EXECUTABLE_SHA256,
        operatorSkill: !!options.operatorSkill,
      }),
      { mode: 0o444 },
    );
    const overlay = options.operatorSkill ? { ...OVERLAY, skills: { enabled: true } } : OVERLAY;
    const models = modelConfiguration(
      options.provider,
      options.model,
      options.prices,
      options.outputTokens,
    );
    await writeFile(join(config, 'omp.yml'), canonicalJSON(overlay), { mode: 0o444 });
    await writeFile(join(config, 'subject.txt'), SUBJECT_PROMPT, { mode: 0o444 });
    await writeFile(join(config, 'models.yml'), canonicalJSON(models), { mode: 0o444 });
    const listening = Promise.withResolvers<void>();
    server.once('error', listening.reject);
    server.listen(join(bridge, 'inference.sock'), listening.resolve);
    await listening.promise;
    await chmod(join(bridge, 'inference.sock'), 0o666);
    if (options.signal.aborted) throw new WorkerFault('CANCELED', 'canceled');
    child = spawn(
      '/usr/bin/docker',
      [
        ...docker,
        'run',
        '--rm',
        '--name',
        name,
        '-i',
        ...ISOLATION_ARGS,
        '--mount',
        `type=bind,src=${config},dst=/config-src,readonly`,
        '--mount',
        `type=bind,src=${bridge},dst=/bridge,readonly`,
        ...(options.operatorSkill
          ? [
              '--mount',
              `type=bind,src=${await realpath(options.operatorSkill)},dst=/operator-skill,readonly`,
            ]
          : []),
        options.runtime.imageDigest,
      ],
      { env: HOST_ENV, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    return {
      child,
      args,
      configurationHash: configurationHash(models, overlay),
      requests,
      violations,
      kill,
      cleanup,
    };
  } catch (e) {
    await cleanup();
    throw e;
  }
}
