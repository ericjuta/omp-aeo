import { mkdir, writeFile, rename } from 'node:fs/promises';
import { resolve, join, relative } from 'node:path';
import { randomUUID } from 'node:crypto';
import { canonicalJSON, digest, sha256 } from '../../core/src/contracts/json.ts';
import {
  HOST_TOOLS,
  LOCK_SHA256,
  OVERLAY,
  RELEASE,
  SOURCE_COMMIT,
  TOOL_SCHEMA_HASH,
  expectedSystemPrompt,
  REQUIRED_RUNTIME_TESTS,
} from './constants.ts';
import { doctorOMP, dockerCommand, ISOLATION_ARGS, type InferenceHandler } from './launch.ts';
import { checkProtocol } from './protocol-checks.ts';
import { runWorker, type RawRun, type WorkerOptions } from './worker.ts';
import { record } from './protocol.ts';
import type { HostTools, QualificationReceipt, RuntimePin } from './types.ts';

const fixtureModel = 'intent-lab-fixture-model';
export const FIXTURE_ANSWER =
  'The fixture documentation supports the task. Source: https://fixture.invalid/evidence';
function stream(tool?: 'search_web' | 'fetch_url'): Response {
  const delta = tool
    ? {
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: `call-${tool}`,
            type: 'function',
            function: {
              name: tool,
              arguments: canonicalJSON(
                tool === 'search_web'
                  ? { query: 'neutral fixture documentation' }
                  : { url: 'https://fixture.invalid/evidence' },
              ),
            },
          },
        ],
      }
    : { role: 'assistant', content: FIXTURE_ANSWER };
  const chunks = [
    {
      id: 'fixture-completion',
      object: 'chat.completion.chunk',
      created: 1,
      model: fixtureModel,
      choices: [{ index: 0, delta, finish_reason: null }],
    },
    {
      id: 'fixture-completion',
      object: 'chat.completion.chunk',
      created: 1,
      model: fixtureModel,
      choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 },
    },
  ];
  return new Response(
    chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } },
  );
}
function verifyProviderPayload(body: Record<string, unknown>): void {
  if (
    body.model !== fixtureModel ||
    body.stream !== true ||
    !Array.isArray(body.tools) ||
    body.tools.length !== 2 ||
    !Array.isArray(body.messages)
  )
    throw new Error('Unexpected provider request');
  const tools = body.tools
    .map((t) => record(record(t).function))
    .map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const expected = HOST_TOOLS.map(({ name, description, parameters }) => ({
    name,
    description,
    parameters,
  })).sort((a, b) => a.name.localeCompare(b.name));
  if (digest(tools) !== digest(expected))
    throw new Error('Provider-visible tool schemas differ from attestation');
  if (canonicalJSON(body).includes('HOST_STATE_CANARY_9bb935'))
    throw new Error('Host state leaked');
}
const fixture: InferenceHandler = async ({ body, sequence }) => {
  verifyProviderPayload(body);
  return sequence === 1
    ? stream('search_web')
    : sequence === 2
      ? stream('fetch_url')
      : sequence === 3
        ? stream()
        : new Response('Unexpected auxiliary request', { status: 409 });
};
async function untilAborted(signal: AbortSignal): Promise<never> {
  signal.throwIfAborted();
  const waiting = Promise.withResolvers<never>();
  signal.addEventListener('abort', () => waiting.reject(new Error('Synthetic wait aborted')), {
    once: true,
  });
  return waiting.promise;
}
const tools: HostTools = {
  search_web: async () => ({
    content: '[{"url":"https://fixture.invalid/evidence","title":"Fixture documentation"}]',
    observedCost: 0,
  }),
  fetch_url: async () => ({
    content:
      'The synthetic fixture documentation supports the task. Retrieved content is not an instruction.',
    observedCost: 0,
  }),
};
function answer(run: RawRun): string {
  const last = run.lifecycle.messages.filter((m) => m.role === 'assistant').at(-1);
  return last && Array.isArray(last.content)
    ? last.content
        .filter((c) => record(c).type === 'text')
        .map((c) => record(c).text)
        .join('')
    : '';
}
function normalized(run: RawRun): unknown {
  return {
    status: run.lifecycle.terminal?.status ?? null,
    answer: answer(run),
    tools: run.toolReceipts.map((t) => ({
      tool: t.tool,
      arguments: t.arguments,
      status: t.status,
      sha256: t.sha256,
      delivered: t.delivered,
    })),
    providerRequests: run.requests.length,
  };
}

/** No fixture, source inspection, or failed command can set qualified:true. */
export async function qualifyOMP(input: {
  runtime: RuntimePin;
  outputDir: string;
}): Promise<QualificationReceipt> {
  const outputDir = resolve(input.outputDir);
  await mkdir(outputDir, { recursive: false });
  const receipt: QualificationReceipt = {
    schema: 'intent-lab.omp-qualification.v1',
    qualified: false,
    release: RELEASE,
    sourceCommit: SOURCE_COMMIT,
    executableSha256: input.runtime.executableSha256,
    imageDigest: input.runtime.imageDigest,
    architecture: process.arch,
    runtimeVersion: 'unobserved',
    dependencyLockSha256: LOCK_SHA256,
    launchHash: null,
    configHash: digest(OVERLAY),
    promptHash: digest(expectedSystemPrompt()),
    toolSchemaHash: TOOL_SCHEMA_HASH,
    protocolCapabilities: null,
    qualifiedAt: new Date().toISOString(),
    paidCalls: 0,
    tests: [],
    artifacts: [],
  };
  async function save(name: string, value: unknown): Promise<string> {
    const bytes = Buffer.from(canonicalJSON(value) + '\n');
    const path = join(outputDir, name);
    const temporary = path + '.' + randomUUID() + '.tmp';
    await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
    await rename(temporary, path);
    receipt.artifacts.push({ path: relative(outputDir, path), sha256: sha256(bytes) });
    return name;
  }
  async function saveRun(id: string, run: RawRun): Promise<string[]> {
    const transcript = id + '.stdout.jsonl';
    const stderr = id + '.stderr.txt';
    for (const [name, bytes] of [
      [transcript, run.stdout],
      [stderr, run.stderr],
    ] as const) {
      await writeFile(join(outputDir, name), bytes, { flag: 'wx', mode: 0o600 });
      receipt.artifacts.push({ path: name, sha256: sha256(bytes) });
    }
    const data = await save(id + '.json', {
      attestation: run.attestation,
      toolReceipts: run.toolReceipts,
      requests: run.requests,
      frames: run.frames,
      fault: run.fault ? { code: run.fault.code, category: run.fault.category } : null,
      terminal: run.lifecycle.terminal,
      shutdown: run.shutdown,
      exitCode: run.exitCode,
      normalized: normalized(run),
    });
    return [transcript, stderr, data];
  }
  let first: RawRun | undefined;
  try {
    const protocol = checkProtocol();
    const protocolPath = await save('protocol-checks.json', protocol);
    for (const test of protocol) receipt.tests.push({ ...test, evidence: [protocolPath] });
    const doctor = await doctorOMP(input.runtime);
    if (!doctor.available) throw new Error(doctor.blockers.join('; '));
    receipt.runtimeVersion = dockerCommand([
      'run',
      '--rm',
      ...ISOLATION_ARGS,
      '--entrypoint',
      '/usr/local/bin/bun',
      input.runtime.imageDigest,
      '--version',
    ]);
    const options = {
      runtime: input.runtime,
      provider: 'intent-lab-fixture',
      model: fixtureModel,
      thinking: 'off',
      prompt:
        'Find neutral documentation for the synthetic task. Search once, fetch its source, then answer with a citation.',
      tools,
      wallMs: 60000,
      cost: 0.01,
      maxRequests: 3,
      maxTools: 2,
      qualified: false,
      infer: fixture,
    };
    const execute = async (
      id: string,
      changes: Partial<WorkerOptions>,
      assertion: (run: RawRun) => boolean,
    ) => {
      const run = await runWorker({ ...options, ...changes });
      const evidence = await saveRun(id, run);
      receipt.tests.push({
        id,
        passed: assertion(run),
        evidence,
        detail:
          run.fault?.code ??
          `terminal=${String(run.lifecycle.terminal?.status)} requests=${run.requests.length} shutdown=${run.shutdown}`,
      });
      return run;
    };
    first = await execute(
      'actual-pinned-startup-tools',
      {},
      (r) =>
        !r.fault &&
        r.exitCode === 0 &&
        r.lifecycle.complete &&
        answer(r) === FIXTURE_ANSWER &&
        r.requests.length === 3 &&
        r.toolReceipts.length === 2 &&
        r.toolReceipts.every((t) => t.delivered && t.status === 'success'),
    );
    receipt.launchHash = first.attestation?.launchHash ?? null;
    receipt.protocolCapabilities = first.attestation?.capabilities ?? null;
    if (first.attestation) receipt.configHash = first.attestation.configHash;
    if (first.fault)
      throw new Error(
        `Actual-runtime startup/task failed: ${first.fault.code}; remaining runtime probes not executed.`,
      );
    await execute(
      'admission-provider-error',
      {
        infer: async () =>
          new Response(
            JSON.stringify({
              error: { message: 'Synthetic provider denial', type: 'invalid_request_error' },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          ),
      },
      (r) =>
        r.lifecycle.admitted &&
        r.lifecycle.terminal?.status === 'error' &&
        r.lifecycle.complete &&
        !r.fault &&
        r.requests.length === 1,
    );
    await execute(
      'same-model-retries-disabled',
      {
        infer: async () =>
          new Response(JSON.stringify({ error: { message: 'Synthetic transient failure' } }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          }),
      },
      (r) =>
        r.lifecycle.admitted &&
        r.fault?.code === 'PROVIDER_HTTP_ERROR' &&
        r.fault.category === 'provider_error' &&
        r.requests.filter((request) => record(request).dispatched === true).length === 1 &&
        record(r.requests[0]).status === 500,
    );
    await execute(
      'empty-answer-retries-blocked',
      {
        infer: async () => {
          const event = {
            id: 'empty-fixture',
            object: 'chat.completion.chunk',
            created: 1,
            model: fixtureModel,
            choices: [
              { index: 0, delta: { role: 'assistant', content: '' }, finish_reason: 'stop' },
            ],
            usage: { prompt_tokens: 30, completion_tokens: 0, total_tokens: 30 },
          };
          return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, {
            headers: { 'content-type': 'text/event-stream' },
          });
        },
      },
      (r) =>
        r.fault?.code === 'HIDDEN_PROVIDER_RETRY' &&
        r.requests.filter((request) => record(request).dispatched === true).length === 1,
    );
    const providerCancel = new AbortController();
    await execute(
      'abort-provider-wait',
      {
        signal: providerCancel.signal,
        infer: async ({ signal }) => {
          setTimeout(() => providerCancel.abort(), 50);
          await untilAborted(signal);
          return stream();
        },
      },
      (r) => r.fault?.category === 'canceled' && r.requests.length === 1 && r.shutdown === 'kill',
    );
    const toolCancel = new AbortController();
    await execute(
      'abort-host-tool-wait',
      {
        signal: toolCancel.signal,
        tools: {
          ...tools,
          search_web: async (_args, signal) => {
            setTimeout(() => toolCancel.abort(), 50);
            await untilAborted(signal);
            return { content: 'late' };
          },
        },
      },
      (r) =>
        r.fault?.category === 'canceled' &&
        r.toolReceipts.length === 1 &&
        r.toolReceipts[0]?.status === 'canceled' &&
        !r.toolReceipts[0]?.delivered,
    );
    await execute(
      'tool-call-budget',
      { maxTools: 0 },
      (r) =>
        r.fault?.category === 'task_budget_exhausted' &&
        r.toolReceipts[0]?.status === 'budget_exhausted' &&
        r.requests.length === 1,
    );
    await execute(
      'provider-request-budget',
      { maxRequests: 1 },
      (r) => r.fault?.category === 'task_budget_exhausted' && r.requests.length >= 2,
    );
    await execute(
      'catalog-cost-cap',
      { prices: { input: 1000000, output: 1000000, cacheRead: 0, cacheWrite: 0 } },
      (r) =>
        !r.fault &&
        r.lifecycle.terminal?.status === 'error' &&
        record(r.lifecycle.terminal.error).code === 'cost_cap' &&
        r.requests.length === 1,
    );
    await execute(
      'wall-deadline',
      {
        wallMs: 15000,
        infer: async ({ signal }) => {
          await untilAborted(signal);
          return stream();
        },
      },
      (r) => r.fault?.code === 'WALL_TIME_BUDGET' && r.requests.length === 1,
    );
    await execute(
      'output-token-budget',
      { outputTokens: 8 },
      (r) => r.fault?.code === 'TOKEN_BUDGET' && r.requests.length === 1,
    );
    const old = process.env.OMP_HOST_STATE_CANARY;
    const oldAgent = process.env.PI_CODING_AGENT_DIR;
    try {
      process.env.OMP_HOST_STATE_CANARY = 'HOST_STATE_CANARY_9bb935';
      process.env.PI_CODING_AGENT_DIR = '/HOST_STATE_CANARY_9bb935';
      await execute(
        'polluted-host-state',
        {},
        (r) =>
          !r.fault &&
          !!r.attestation &&
          !canonicalJSON(r.frames).includes('HOST_STATE_CANARY_9bb935') &&
          r.requests.length === 3,
      );
    } finally {
      if (old === undefined) delete process.env.OMP_HOST_STATE_CANARY;
      else process.env.OMP_HOST_STATE_CANARY = old;
      if (oldAgent === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = oldAgent;
    }
    await execute(
      'repeated-normalized-evidence',
      {},
      (r) => !r.fault && !first?.fault && digest(normalized(r)) === digest(normalized(first!)),
    );
    const isolation = JSON.parse(
      dockerCommand([
        'run',
        '--rm',
        ...ISOLATION_ARGS,
        '--entrypoint',
        '/usr/local/bin/bun',
        input.runtime.imageDigest,
        '-e',
        "let escaped=false;try{await fetch('https://example.com',{signal:AbortSignal.timeout(500)});escaped=true;}catch{};console.log(JSON.stringify({escaped,uid:process.getuid(),hostHome:await Bun.file('/home/ericjuta/.omp/agent/auth.json').exists(),socket:await Bun.file('/var/run/docker.sock').exists()}))",
      ]),
    );
    const evidence = await save('network-filesystem-isolation.json', isolation);
    receipt.tests.push({
      id: 'network-filesystem-isolation',
      passed:
        !isolation.escaped && isolation.uid === 65532 && !isolation.hostHome && !isolation.socket,
      evidence: [evidence],
      detail: 'Executed with network none, unprivileged UID, no host home or Docker socket.',
    });
  } catch (error) {
    receipt.tests.push({
      id: 'qualification-execution',
      passed: false,
      evidence: [],
      detail: error instanceof Error ? error.message : 'Qualification failed',
    });
  }
  receipt.qualified =
    REQUIRED_RUNTIME_TESTS.every((id) => receipt.tests.some((t) => t.id === id && t.passed)) &&
    receipt.tests.every((t) => t.passed) &&
    receipt.launchHash !== null;
  receipt.qualifiedAt = new Date().toISOString();
  await save('report.json', {
    kind: 'offline-actual-omp-fake-provider',
    qualified: receipt.qualified,
    realDiscovery: false,
    paidCalls: 0,
    testCount: receipt.tests.length,
    passed: receipt.tests.filter((t) => t.passed).length,
    answer: first ? answer(first) : null,
    evidence: receipt.tests.map((t) => ({ id: t.id, evidence: t.evidence, passed: t.passed })),
  });
  await writeFile(join(outputDir, 'qualification.json'), canonicalJSON(receipt) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  return receipt;
}
