import { canonicalJSON, digest, sha256 } from '../../core/src/contracts/json.ts';
import type { Observation, Usage } from '../../core/src/contracts/types.ts';
import {
  ENVIRONMENT,
  HOST_TOOLS,
  LIMITS,
  RELEASE,
  TOOL_SCHEMA_HASH,
  expectedSystemPrompt,
} from './constants.ts';
import {
  doctorOMP,
  launchIsolated,
  type InferenceHandler,
  type IsolatedProcess,
} from './launch.ts';
import {
  Lifecycle,
  RPCDecoder,
  WorkerFault,
  HostCallRegistry,
  comparableMessages,
  record,
  string,
  integer,
  type Frame,
} from './protocol.ts';
import type {
  CapturedArtifact,
  ExecuteInput,
  ExecuteResult,
  HostToolResult,
  HostTools,
  RuntimePin,
  StartupAttestation,
  ToolReceipt,
  ModelPrices,
} from './types.ts';

export function attestState(
  state: Record<string, unknown>,
  provider: string,
  model: string,
  thinking: string,
): void {
  const selected = record(state.model);
  const queues = record(state.queuedMessages);
  if (selected.provider !== provider || selected.id !== model || state.thinkingLevel !== thinking)
    throw new WorkerFault('MODEL_THINKING_MISMATCH', 'runner_error');
  if (
    state.messageCount !== 0 ||
    state.queuedMessageCount !== 0 ||
    state.isStreaming !== false ||
    state.isCompacting !== false ||
    state.isSettled !== true ||
    state.hasPendingAsyncWork !== false ||
    state.autoCompactionEnabled !== false ||
    state.goal !== null ||
    canonicalJSON(queues.steering) !== '[]' ||
    canonicalJSON(queues.followUp) !== '[]' ||
    queues.liveSteered !== 0
  )
    throw new WorkerFault('STARTUP_NOT_EMPTY_SETTLED', 'runner_error');
  if (canonicalJSON(state.systemPrompt) !== canonicalJSON(expectedSystemPrompt()))
    throw new WorkerFault('SYSTEM_PROMPT_MISMATCH', 'runner_error');
  if (!Array.isArray(state.dumpTools) || state.dumpTools.length !== 2)
    throw new WorkerFault('TOOL_INVENTORY_MISMATCH', 'runner_error');
  const tools = state.dumpTools
    .map((value) => {
      const t = record(value);
      return { name: t.name, description: t.description, parameters: t.parameters };
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const expected = HOST_TOOLS.map(({ name, description, parameters }) => ({
    name,
    description,
    parameters,
  })).sort((a, b) => a.name.localeCompare(b.name));
  if (digest(tools) !== digest(expected))
    throw new WorkerFault('TOOL_SCHEMA_MISMATCH', 'runner_error');
}
export function requireCredential(variable: string): string {
  if (!/^[A-Z][A-Z0-9_]*$/.test(variable) || !process.env[variable]?.trim())
    throw new WorkerFault('PROVIDER_CREDENTIAL_MISSING', 'runner_error');
  return process.env[variable]!;
}
export function validateToolArguments(name: string, args: unknown): Record<string, unknown> {
  const value = record(args);
  const keys = Object.keys(value);
  if (name === 'search_web') {
    const query = string(value.query);
    if (
      keys.some((k) => !['query', 'count', 'offset'].includes(k)) ||
      query.length > 600 ||
      query.trim().split(/\s+/u).length > 75
    )
      throw new WorkerFault('INVALID_TOOL_ARGUMENTS');
    if (value.count !== undefined) integer(value.count, 1, 20);
    if (value.offset !== undefined) integer(value.offset, 0, 9);
  } else if (name === 'fetch_url') {
    const url = string(value.url);
    if (keys.length !== 1 || url.length > 8192) throw new WorkerFault('INVALID_TOOL_ARGUMENTS');
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password)
      throw new WorkerFault('INVALID_TOOL_ARGUMENTS');
  } else throw new WorkerFault('UNKNOWN_HOST_TOOL');
  return value;
}
export interface RawRun {
  frames: Frame[];
  stdout: Buffer;
  stderr: Buffer;
  attestation: StartupAttestation | null;
  toolReceipts: ToolReceipt[];
  fault: WorkerFault | null;
  lifecycle: Lifecycle;
  requests: unknown[];
  shutdown: 'stdin' | 'abort' | 'kill';
  exitCode: number | null;
  statistics: Record<string, unknown> | null;
  bytes: { stdoutRead: number; stdoutCaptured: number; stderrRead: number; stderrCaptured: number };
}
export interface WorkerOptions {
  runtime: RuntimePin;
  provider: string;
  model: string;
  thinking: string;
  prompt: string;
  tools: HostTools;
  wallMs: number;
  cost: number;
  maxRequests: number;
  maxTools: number;
  signal?: AbortSignal;
  qualified: boolean;
  infer: InferenceHandler;
  operatorSkill?: string;
  prices?: ModelPrices;
  outputTokens?: number;
  inputTokens?: number;
}
export async function runWorker(options: WorkerOptions): Promise<RawRun> {
  const lifecycle = new Lifecycle('task-1', !!options.operatorSkill);
  const frames: Frame[] = [];
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  const result: RawRun = {
    frames,
    stdout: Buffer.alloc(0),
    stderr: Buffer.alloc(0),
    attestation: null,
    toolReceipts: [],
    fault: null,
    lifecycle,
    requests: [],
    shutdown: 'stdin',
    exitCode: null,
    statistics: null,
    bytes: { stdoutRead: 0, stdoutCaptured: 0, stderrRead: 0, stderrCaptured: 0 },
  };
  const abort = new AbortController();
  const ready = Promise.withResolvers<Frame>();
  const done = Promise.withResolvers<void>();
  const failed = Promise.withResolvers<never>();
  const exited = Promise.withResolvers<number | null>();
  // Install a rejection observer even before the first race is awaited.
  void failed.promise.catch(() => {});
  const pending = new Map<
    string,
    { command: string; resolve: (f: Frame) => void; reject: (e: unknown) => void }
  >();
  const toolControllers = new Map<string, AbortController>();
  const toolIds = new HostCallRegistry();
  const toolTasks = new Set<Promise<void>>();
  let runtime: IsolatedProcess | undefined;
  let sequence = 0;
  let acceptingTools = false;
  let outputSize = 0;
  let stderrSize = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  function fail(error: unknown): void {
    if (result.fault) return;
    result.fault = error instanceof WorkerFault ? error : new WorkerFault('INVALID_RPC_CAPTURE');
    failed.reject(result.fault);
    abort.abort();
    for (const c of toolControllers.values()) c.abort();
  }
  const externalCancel = () => fail(new WorkerFault('CONTROLLER_CANCELED', 'canceled'));
  options.signal?.addEventListener('abort', externalCancel, { once: true });
  const deadline = setTimeout(
    () =>
      fail(
        new WorkerFault(
          result.attestation ? 'WALL_TIME_BUDGET' : 'STARTUP_DEADLINE',
          result.attestation ? 'task_budget_exhausted' : 'runner_error',
        ),
      ),
    options.wallMs,
  );
  function send(value: Record<string, unknown>): void {
    const json = canonicalJSON(value) + '\n';
    if (Buffer.byteLength(json) > LIMITS.lineBytes) throw new WorkerFault('INPUT_FRAME_LIMIT');
    if (!runtime?.child.stdin.writable) throw new WorkerFault('STDIN_CLOSED');
    runtime.child.stdin.write(json);
  }
  async function command(type: string, data: Record<string, unknown> = {}): Promise<Frame> {
    const id = `cmd-${++sequence}`;
    const response = Promise.withResolvers<Frame>();
    pending.set(id, { command: type, resolve: response.resolve, reject: response.reject });
    const timeout = setTimeout(
      () => response.reject(new WorkerFault('COMMAND_TIMEOUT', 'runner_error')),
      LIMITS.commandMs,
    );
    try {
      send({ id, type, ...data });
      return await Promise.race([response.promise, failed.promise]);
    } finally {
      clearTimeout(timeout);
      pending.delete(id);
    }
  }
  async function hostCall(f: Frame): Promise<void> {
    const id = string(f.id),
      toolCallId = string(f.toolCallId),
      name = string(f.toolName);
    toolIds.admit(id, toolCallId);
    const receipt: ToolReceipt = {
      sequence: result.toolReceipts.length + 1,
      requestId: id,
      toolCallId,
      tool: name,
      arguments: f.arguments,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      status: 'running',
      returnedBytes: 0,
      sha256: null,
      executed: false,
      delivered: false,
      truncated: false,
      adapter: 'intent-lab/omp-host-v1',
      result: null,
    };
    result.toolReceipts.push(receipt);
    const controller = new AbortController();
    toolControllers.set(id, controller);
    const cancellation = Promise.withResolvers<never>();
    // Preflight can fail before Promise.race subscribes; fail() still aborts all tools.
    void cancellation.promise.catch(() => {});
    const canceled = () => cancellation.reject(new WorkerFault('TOOL_CANCELED', 'canceled'));
    controller.signal.addEventListener('abort', canceled, { once: true });
    let answer: HostToolResult;
    try {
      if (receipt.sequence > options.maxTools) {
        receipt.status = 'budget_exhausted';
        throw new WorkerFault('TOOL_CALL_BUDGET', 'task_budget_exhausted');
      }
      const args = validateToolArguments(name, f.arguments);
      receipt.executed = true;
      const operation =
        name === 'search_web'
          ? options.tools.search_web(
              {
                query: string(args.query),
                ...(args.count === undefined ? {} : { count: integer(args.count, 1, 20) }),
                ...(args.offset === undefined ? {} : { offset: integer(args.offset, 0, 9) }),
              },
              controller.signal,
            )
          : options.tools.fetch_url({ url: string(args.url) }, controller.signal);
      answer = await Promise.race([operation, cancellation.promise]);
      if (typeof answer.content !== 'string') throw new WorkerFault('INVALID_HOST_RESULT');
      const bytes = Buffer.from(canonicalJSON(answer));
      receipt.returnedBytes = bytes.length;
      receipt.sha256 = sha256(bytes);
      if (bytes.length > LIMITS.toolResultBytes) {
        receipt.truncated = true;
        throw new WorkerFault('TOOL_OUTPUT_LIMIT');
      }
      receipt.status = answer.isError ? 'error' : 'success';
      receipt.result = answer;
    } catch (error) {
      if (receipt.status !== 'budget_exhausted')
        receipt.status = controller.signal.aborted ? 'canceled' : 'error';
      answer = {
        content: receipt.status === 'canceled' ? 'Host tool canceled.' : 'Host tool failed.',
        isError: true,
      };
      receipt.result = answer;
      if (error instanceof WorkerFault && error.category === 'task_budget_exhausted') fail(error);
    } finally {
      receipt.finishedAt = new Date().toISOString();
      toolControllers.delete(id);
      controller.signal.removeEventListener('abort', canceled);
    }
    if (!abort.signal.aborted && acceptingTools && !controller.signal.aborted) {
      send({
        type: 'host_tool_result',
        id,
        result: { content: [{ type: 'text', text: answer.content }] },
        isError: answer.isError === true,
      });
      receipt.delivered = true;
    }
  }
  const decoder = new RPCDecoder((f) => {
    frames.push(f);
    if (f.type === 'ready') {
      if (frames.filter((x) => x.type === 'ready').length !== 1)
        throw new WorkerFault('DUPLICATE_READY');
      ready.resolve(f);
    }
    if (f.type === 'response' && typeof f.id === 'string' && pending.has(f.id)) {
      const waiter = pending.get(f.id)!;
      if (f.command !== waiter.command || typeof f.success !== 'boolean')
        throw new WorkerFault('RESPONSE_CORRELATION');
      pending.delete(f.id);
      if (f.success) waiter.resolve(f);
      else waiter.reject(new WorkerFault('RPC_COMMAND_REJECTED', 'runner_error'));
    }
    lifecycle.accept(f);
    if (f.type === 'message_end' && record(f.message).role === 'assistant') {
      const rawUsage = record(f.message).usage;
      if (rawUsage !== undefined) {
        const usage = record(rawUsage);
        inputTokens += integer(usage.input);
        outputTokens += integer(usage.output);
      }
      if (
        (options.inputTokens !== undefined && inputTokens > options.inputTokens) ||
        (options.outputTokens !== undefined && outputTokens > options.outputTokens)
      )
        throw new WorkerFault('TOKEN_BUDGET', 'task_budget_exhausted');
    }
    if (f.type === 'host_tool_call') {
      const task = hostCall(f).catch(fail);
      toolTasks.add(task);
      void task.finally(() => toolTasks.delete(task));
    }
    if (f.type === 'host_tool_cancel') {
      const target = string(f.targetId);
      toolControllers.get(target)?.abort();
    }
    if (['host_uri_request', 'extension_ui_request', 'extension_error'].includes(f.type))
      throw new WorkerFault('UNDECLARED_RUNTIME_SURFACE');
    if (lifecycle.complete) done.resolve();
  });
  try {
    if (options.signal?.aborted) externalCancel();
    if (result.fault) throw result.fault;
    runtime = await launchIsolated({
      ...options,
      signal: abort.signal,
      onFailure: fail,
      infer: async (request) => {
        if (options.outputTokens !== undefined) {
          const remaining = options.outputTokens - outputTokens;
          if (remaining <= 0) {
            fail(new WorkerFault('TOKEN_BUDGET', 'task_budget_exhausted'));
            throw result.fault;
          }
          const field =
            request.body.max_completion_tokens !== undefined
              ? 'max_completion_tokens'
              : 'max_tokens';
          request.body[field] = Math.min(Number(request.body[field] ?? remaining), remaining);
        }
        request.markDispatched();
        return options.infer(request);
      },
    });
    result.requests = runtime.requests;
    runtime.child.once('error', () => {
      fail(new WorkerFault('SPAWN_FAILED', 'runner_error'));
      exited.resolve(null);
    });
    runtime.child.stdin.on('error', () => fail(new WorkerFault('STDIN_WRITE_FAILED')));
    runtime.child.stdout.on('data', (bytes: Buffer) => {
      try {
        const remaining = LIMITS.totalBytes - outputSize;
        if (remaining > 0) stdout.push(Buffer.from(bytes.subarray(0, remaining)));
        outputSize += bytes.length;
        decoder.push(bytes);
      } catch (e) {
        fail(e);
      }
    });
    runtime.child.stderr.on('data', (bytes: Buffer) => {
      const remaining = LIMITS.stderrBytes - stderrSize;
      if (remaining > 0) stderr.push(Buffer.from(bytes.subarray(0, remaining)));
      stderrSize += bytes.length;
      if (stderrSize > LIMITS.stderrBytes) fail(new WorkerFault('STDERR_OUTPUT_LIMIT'));
    });
    runtime.child.once('close', (code) => {
      result.exitCode = code;
      try {
        decoder.finish();
        lifecycle.finish();
      } catch (e) {
        fail(e);
      }
      exited.resolve(code);
    });
    const startup = setTimeout(
      () => fail(new WorkerFault('STARTUP_TIMEOUT', 'runner_error')),
      LIMITS.startupMs,
    );
    let capabilities: Frame;
    try {
      capabilities = await Promise.race([ready.promise, failed.promise]);
    } finally {
      clearTimeout(startup);
    }
    if (
      capabilities.protocolVersion !== 1 ||
      !Array.isArray(capabilities.supportedProtocolVersions) ||
      !capabilities.supportedProtocolVersions.includes(2) ||
      capabilities.maxFrameBytes !== LIMITS.lineBytes ||
      capabilities.maxReassembledFrameBytes !== 67_108_864
    )
      throw new WorkerFault('UNSUPPORTED_RPC_CAPABILITIES', 'runner_error');
    const negotiated = record((await command('negotiate_protocol', { protocolVersion: 2 })).data);
    if (negotiated.protocolVersion !== 2) throw new WorkerFault('PROTOCOL_NEGOTIATION_FAILED');
    await command('set_host_tools', { tools: HOST_TOOLS });
    const state = record((await command('get_state')).data);
    if (options.operatorSkill) {
      const commands = frames
        .filter((f) => f.type === 'available_commands_update')
        .at(-1)?.commands;
      if (
        !Array.isArray(commands) ||
        !commands.some(
          (c) => record(c).name === 'skill:aeo-wizard' && record(c).source === 'skill',
        ) ||
        state.messageCount !== 0 ||
        state.isSettled !== true
      )
        throw new WorkerFault('OPERATOR_SKILL_NOT_DISCOVERED', 'runner_error');
    } else attestState(state, options.provider, options.model, options.thinking);
    if (runtime.requests.length) throw new WorkerFault('STARTUP_INFERENCE_REQUEST', 'runner_error');
    result.attestation = {
      release: RELEASE,
      executableSha256: options.runtime.executableSha256,
      imageDigest: options.runtime.imageDigest,
      protocolVersion: 2,
      capabilities,
      launchHash: digest(runtime.args),
      configHash: runtime.configurationHash,
      promptHash: digest(state.systemPrompt),
      toolSchemaHash: TOOL_SCHEMA_HASH,
      state,
      environmentNames: Object.keys(ENVIRONMENT),
      credentialReferences: [options.runtime.provider?.credentialRef ?? 'offline-fake-provider'],
      isolation: 'docker-network-none-unix-inference-bridge',
      qualified: options.qualified,
    };
    acceptingTools = true;
    toolIds.begin();
    send({ id: lifecycle.promptId, type: 'prompt', message: options.prompt });
    await Promise.race([done.promise, failed.promise]);
    acceptingTools = false;
    toolIds.close();
    if (lifecycle.undeclaredBackground) throw new WorkerFault('UNDECLARED_BACKGROUND_WORK');
    await Promise.all(toolTasks);
    const final = record((await command('get_state')).data);
    if (
      final.isSettled !== true ||
      final.hasPendingAsyncWork !== false ||
      final.isStreaming !== false ||
      final.queuedMessageCount !== 0
    )
      throw new WorkerFault('FINAL_NOT_SETTLED');
    result.statistics = record((await command('get_session_stats')).data);
    const history: unknown[] = [];
    let cursor: string | undefined;
    let total: number | undefined;
    const cursors = new Set<string>();
    do {
      const page = record(
        (await command('get_messages_page', { limit: 32, ...(cursor ? { cursor } : {}) })).data,
      );
      const count = integer(page.totalMessages);
      if (total !== undefined && total !== count) throw new WorkerFault('HISTORY_SNAPSHOT_CHANGED');
      total = count;
      if (!Array.isArray(page.messages)) throw new WorkerFault('INVALID_HISTORY_PAGE');
      history.push(...page.messages);
      cursor = page.nextCursor === undefined ? undefined : string(page.nextCursor);
      if (cursor && cursors.has(cursor)) throw new WorkerFault('REPEATED_HISTORY_CURSOR');
      if (cursor) cursors.add(cursor);
      if (history.length > 10000) throw new WorkerFault('HISTORY_MESSAGE_LIMIT');
    } while (cursor);
    if (
      history.length !== total ||
      comparableMessages(history, !!options.operatorSkill) !==
        comparableMessages(lifecycle.messages, !!options.operatorSkill)
    )
      throw new WorkerFault('HISTORY_STREAM_MISMATCH');
    if (runtime.violations.length)
      throw new WorkerFault(
        runtime.violations[0]!,
        runtime.violations.includes('PROVIDER_REQUEST_BUDGET')
          ? 'task_budget_exhausted'
          : 'capture_error',
      );
    runtime.child.stdin.end();
    const shutdown = setTimeout(() => {
      result.shutdown = 'kill';
      void runtime?.kill().catch(fail);
    }, LIMITS.graceMs);
    try {
      await Promise.race([exited.promise, failed.promise]);
    } finally {
      clearTimeout(shutdown);
    }
    if (result.exitCode !== 0) throw new WorkerFault('NONZERO_CHILD_EXIT', 'runner_error');
  } catch (error) {
    fail(error);
    if (runtime) {
      result.shutdown = 'abort';
      try {
        send({ id: 'abort-final', type: 'abort' });
      } catch {
        /* process may already be gone */
      }
      await Bun.sleep(LIMITS.graceMs);
      result.shutdown = 'kill';
      try {
        await runtime.kill();
      } catch {
        result.fault = new WorkerFault('CONTAINER_CLEANUP_FAILED', 'runner_error');
      }
    }
  } finally {
    acceptingTools = false;
    toolIds.close();
    abort.abort();
    for (const c of toolControllers.values()) c.abort();
    await Promise.all(toolTasks);
    clearTimeout(deadline);
    options.signal?.removeEventListener('abort', externalCancel);
    for (const p of pending.values()) p.reject(result.fault ?? new WorkerFault('SESSION_CLOSED'));
    pending.clear();
    try {
      await runtime?.cleanup();
    } catch {
      result.fault = new WorkerFault('CONTAINER_CLEANUP_FAILED', 'runner_error');
    }
    if (runtime && result.exitCode === null)
      await Promise.race([exited.promise, Bun.sleep(LIMITS.graceMs)]);
    result.stdout = Buffer.concat(stdout);
    result.stderr = Buffer.concat(stderr);
    result.bytes = {
      stdoutRead: outputSize,
      stdoutCaptured: result.stdout.length,
      stderrRead: stderrSize,
      stderrCaptured: result.stderr.length,
    };
  }
  return result;
}

function safeUsage(run: RawRun, synthetic: boolean, pricingSourceRef: string | null): Usage {
  const assistant = run.lifecycle.messages.filter((m) => m.role === 'assistant');
  const values = assistant.map((m) =>
    m.usage === undefined || m.stopReason === 'error' || m.stopReason === 'aborted'
      ? null
      : record(m.usage),
  );
  const modelCosts = values.map((v) => (v?.cost === undefined ? null : record(v.cost).total));
  const toolCosts = run.toolReceipts.map((t) => t.result?.observedCost);
  const costs = [...modelCosts, ...toolCosts];
  const estimate =
    costs.length && costs.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
      ? costs.reduce<number>((total, value) => total + Number(value), 0)
      : null;
  const sum = (key: string) =>
    values.length &&
    values.every(
      (v) => v && typeof v[key] === 'number' && Number.isFinite(v[key]) && Number(v[key]) >= 0,
    )
      ? values.reduce((n, v) => n + Number(v![key]), 0)
      : null;
  return {
    input_tokens: sum('input'),
    output_tokens: sum('output'),
    provider_requests: run.requests.filter((r) => record(r).dispatched === true).length,
    search_requests: run.toolReceipts.filter((r) => r.tool === 'search_web' && r.executed).length,
    observed_total_cost: synthetic ? 0 : null,
    estimated_total_cost: synthetic ? 0 : estimate,
    currency: 'USD',
    pricing_source_ref: pricingSourceRef,
  };
}
export async function executeOMP(input: ExecuteInput): Promise<ExecuteResult> {
  const start = input.startedAt ?? new Date().toISOString();
  const artifacts: CapturedArtifact[] = [];
  let run: RawRun | undefined;
  let preflight: WorkerFault | null = null;
  try {
    if (!input.condition.provider || !input.condition.model || input.condition.mode !== 'live')
      throw new WorkerFault('LIVE_CONDITION_REQUIRED', 'runner_error');
    if (
      input.condition.adapter !== 'omp_rpc' ||
      input.condition.adapter_version !== '1.0.0' ||
      input.condition.surface !== 'controlled_omp' ||
      input.condition.lane !== 'controlled_discovery' ||
      input.condition.retrieval_mode !== 'live_web'
    )
      throw new WorkerFault('WORKER_IDENTITY_MISMATCH', 'runner_error');
    if (input.condition.settings.runtime_pin_digest !== digest(input.runtime))
      throw new WorkerFault('CONDITION_RUNTIME_PIN_MISMATCH', 'runner_error');
    if (
      Object.keys(input.condition.settings).some(
        (key) =>
          ![
            'runtime_pin_digest',
            'thinking_level',
            'max_cost_usd',
            'max_attempt_cost_usd',
            'search_provider',
            'search_country',
            'search_language',
            'search_safe_search',
          ].includes(key),
      )
    )
      throw new WorkerFault('UNKNOWN_WORKER_SETTINGS', 'runner_error');
    const checked = await doctorOMP(input.runtime);
    if (
      !checked.available ||
      (!checked.qualified && !input.developerOverride) ||
      (!checked.qualified && input.condition.qualification !== 'unqualified')
    )
      throw new WorkerFault('RUNTIME_NOT_QUALIFIED', 'runner_error');
    const p = input.runtime.provider;
    if (!p) throw new WorkerFault('PROVIDER_CONFIG_REQUIRED', 'runner_error');
    if (
      !p.pricing ||
      !p.pricingSourceRef ||
      Object.keys(p.pricing).sort().join(',') !== 'cacheRead,cacheWrite,input,output' ||
      Object.values(p.pricing).some((v) => !Number.isFinite(v) || v < 0) ||
      !(p.pricing.input + p.pricing.output > 0)
    )
      throw new WorkerFault('PROVIDER_PRICING_REQUIRED', 'runner_error');
    const credential = requireCredential(p.credentialEnv);
    const endpoint = new URL(p.endpoint);
    if (
      endpoint.protocol !== 'https:' ||
      endpoint.username ||
      endpoint.password ||
      endpoint.hash ||
      endpoint.search ||
      !endpoint.pathname.endsWith('/chat/completions') ||
      endpoint.hostname === 'localhost' ||
      /^[\d:[\]]+$/.test(endpoint.hostname)
    )
      throw new WorkerFault('PROVIDER_ENDPOINT_REFUSED', 'runner_error');
    if (input.provider) throw new WorkerFault('UNFROZEN_PROVIDER_OVERRIDE', 'runner_error');
    const thinking = input.condition.settings.thinking_level;
    if (thinking !== 'off') throw new WorkerFault('EXPLICIT_OFF_THINKING_REQUIRED', 'runner_error');
    const cost = input.condition.settings.max_cost_usd;
    if (typeof cost !== 'number' || !Number.isFinite(cost) || cost <= 0)
      throw new WorkerFault('POSITIVE_COST_CAP_REQUIRED', 'runner_error');
    run = await runWorker({
      runtime: input.runtime,
      provider: input.condition.provider,
      model: input.condition.model,
      thinking,
      prompt: [input.intent.prompt, ...input.intent.constraints].join('\n'),
      tools: input.tools,
      wallMs: input.experiment.budget.max_wall_time_ms,
      cost,
      maxRequests: Math.min(
        integer(p.maxRequests, 1),
        input.experiment.budget.max_provider_requests_total,
      ),
      maxTools: input.experiment.budget.max_tool_calls_per_attempt,
      prices: p.pricing,
      outputTokens: input.experiment.budget.max_output_tokens_per_attempt ?? undefined,
      inputTokens: input.experiment.budget.max_input_tokens_per_attempt ?? undefined,
      signal: input.signal,
      qualified: checked.qualified,
      infer: async ({ body, signal }) =>
        fetch(endpoint, {
          method: 'POST',
          redirect: 'error',
          headers: { authorization: `Bearer ${credential}`, 'content-type': 'application/json' },
          body: canonicalJSON(body),
          signal,
        }),
    });
  } catch (error) {
    preflight =
      error instanceof WorkerFault ? error : new WorkerFault('PREFLIGHT_FAILED', 'runner_error');
  }
  const add = (
    kind: CapturedArtifact['kind'],
    bytes: Uint8Array,
    mediaType = 'application/json',
  ) => {
    const id = `${input.attemptId}-omp-${artifacts.length + 1}`;
    artifacts.push({
      id,
      kind,
      bytes,
      mediaType,
      capturedAt: new Date().toISOString(),
      isSynthetic: false,
    });
    return id;
  };
  const json = (value: unknown) => Buffer.from(canonicalJSON(value));
  if (run) {
    add('raw_rpc', run.stdout, 'application/x-ndjson');
    add('raw_rpc', run.stderr, 'text/plain');
    add('startup_inventory', json(run.attestation));
    for (const receipt of run.toolReceipts) add('tool_result', json(receipt));
    add(
      'usage_receipt',
      json({
        providerRequests: run.requests,
        statistics: run.statistics,
        shutdown: run.shutdown,
        exitCode: run.exitCode,
        bytes: run.bytes,
      }),
    );
  }
  const fault = preflight ?? run?.fault ?? null;
  const terminal = run?.lifecycle.terminal;
  let status: Observation['status'] =
    fault?.category ??
    (terminal?.status === 'aborted'
      ? 'canceled'
      : terminal?.status === 'error'
        ? record(terminal.error).code === 'cost_cap'
          ? 'task_budget_exhausted'
          : 'provider_error'
        : 'valid_answer');
  const last = run?.lifecycle.messages.filter((m) => m.role === 'assistant').at(-1);
  const text =
    last && Array.isArray(last.content)
      ? last.content
          .filter((v) => record(v).type === 'text')
          .map((v) => String(record(v).text ?? ''))
          .join('')
      : '';
  if (status === 'valid_answer' && (!text || text.length > 20000)) status = 'capture_error';
  const answer = status === 'valid_answer' ? { text, sha256: sha256(text), citations: [] } : null;
  if (answer) add('answer_capture', json(answer));
  if (fault) add('startup_inventory', json({ failed: true, code: fault.code }));
  const observation: Observation = {
    schema_version: 'intent-lab.v1',
    record_type: 'observation',
    observation_id: `${input.attemptId}-observation`,
    experiment_id: string(input.experiment.experiment_id),
    run_id: input.runId,
    slot_id: input.slot.slot_id,
    attempt_id: input.attemptId,
    attempt_index: input.attemptIndex,
    surface: input.condition.surface,
    status,
    started_at: start,
    finished_at: new Date().toISOString(),
    capture_complete: !fault && !!run?.lifecycle.complete && status !== 'capture_error',
    answer,
    receipt_refs: artifacts.map((a) => a.id),
    usage: run
      ? safeUsage(run, false, input.runtime.provider?.pricingSourceRef ?? null)
      : {
          input_tokens: null,
          output_tokens: null,
          provider_requests: 0,
          search_requests: 0,
          observed_total_cost: 0,
          estimated_total_cost: 0,
          currency: 'USD',
          pricing_source_ref: null,
        },
    error:
      status === 'valid_answer'
        ? null
        : {
            class: status,
            code: fault?.code ?? String(terminal?.status ?? 'EMPTY_ANSWER'),
            message:
              'Controlled OMP attempt did not produce a complete successful answer; inspect private receipts.',
          },
    is_synthetic: false,
  };
  return {
    observation,
    artifacts,
    attestation: run?.attestation ?? null,
    toolReceipts: run?.toolReceipts ?? [],
  };
}
