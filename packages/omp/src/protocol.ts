import { parseJSON, canonicalJSON } from '../../core/src/contracts/json.ts';
import { LIMITS } from './constants.ts';
export type Frame = Record<string, unknown> & { type: string };
export class WorkerFault extends Error {
  constructor(
    public readonly code: string,
    public readonly category:
      | 'capture_error'
      | 'runner_error'
      | 'provider_error'
      | 'task_budget_exhausted'
      | 'canceled' = 'capture_error',
  ) {
    super(code);
  }
}
export function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new WorkerFault('EXPECTED_OBJECT');
  return value as Record<string, unknown>;
}
export function string(value: unknown): string {
  if (typeof value !== 'string' || !value) throw new WorkerFault('EXPECTED_STRING');
  return value;
}
export function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw new WorkerFault('EXPECTED_INTEGER');
  return value;
}
function frame(value: unknown): Frame {
  const out = record(value);
  string(out.type);
  return out as Frame;
}

/** Independent decoder matching pinned RPC v2 metadata and base64 rules; no OMP imports. */
export class RPCDecoder {
  private line = Buffer.alloc(LIMITS.lineBytes);
  private lineLength = 0;
  private total = 0;
  private pending: {
    id: string;
    count: number;
    length: number;
    index: number;
    received: number;
    bytes: Buffer;
  } | null = null;
  private ids = new Set<string>();
  constructor(
    private readonly onFrame: (value: Frame) => void,
    private readonly maxTotal = LIMITS.totalBytes,
  ) {}
  push(chunk: Uint8Array): void {
    this.total += chunk.byteLength;
    if (this.total > this.maxTotal) throw new WorkerFault('TOTAL_OUTPUT_LIMIT');
    let offset = 0;
    while (offset < chunk.byteLength) {
      const newline = chunk.indexOf(10, offset);
      const end = newline < 0 ? chunk.byteLength : newline;
      const length = end - offset;
      if (this.lineLength + length + 1 > LIMITS.lineBytes)
        throw new WorkerFault('PHYSICAL_FRAME_LIMIT');
      this.line.set(chunk.subarray(offset, end), this.lineLength);
      this.lineLength += length;
      if (newline < 0) break;
      if (!this.lineLength) throw new WorkerFault('EMPTY_FRAME');
      this.accept(frame(parseJSON(this.line.subarray(0, this.lineLength))));
      this.lineLength = 0;
      offset = newline + 1;
    }
  }
  private accept(value: Frame): void {
    if (value.type !== 'rpc_chunk') {
      if (this.pending) throw new WorkerFault('INTERRUPTED_CHUNKS');
      if (value.type === 'rpc_frame_error') throw new WorkerFault('REMOTE_FRAME_OVERFLOW');
      this.onFrame(value);
      return;
    }
    const id = string(value.chunkId);
    const count = integer(value.count, 2, 256);
    const index = integer(value.index, 0, count - 1);
    const length = integer(value.byteLength, LIMITS.lineBytes, LIMITS.frameBytes);
    if (id.length > 128) throw new WorkerFault('CHUNK_ID_LIMIT');
    const text = string(value.data);
    if (
      text.length > 349528 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text)
    )
      throw new WorkerFault('INVALID_BASE64');
    const bytes = Buffer.from(text, 'base64');
    if (bytes.length > 262144 || bytes.toString('base64') !== text)
      throw new WorkerFault('INVALID_BASE64');
    if (!this.pending) {
      if (index !== 0 || this.ids.has(id)) throw new WorkerFault('CHUNK_SEQUENCE_START');
      this.ids.add(id);
      this.pending = {
        id,
        count,
        length,
        index: 0,
        received: 0,
        bytes: Buffer.allocUnsafe(length),
      };
    }
    const p = this.pending;
    if (p.id !== id || p.count !== count || p.length !== length || p.index !== index)
      throw new WorkerFault('CHUNK_SEQUENCE_MISMATCH');
    if (p.received + bytes.length > length) throw new WorkerFault('CHUNK_LENGTH_OVERFLOW');
    bytes.copy(p.bytes, p.received);
    p.received += bytes.length;
    p.index++;
    if (p.index === count) {
      if (p.received !== length) throw new WorkerFault('CHUNK_LENGTH_MISMATCH');
      this.pending = null;
      const logical = frame(parseJSON(p.bytes));
      if (logical.type === 'rpc_chunk') throw new WorkerFault('NESTED_CHUNKS');
      this.accept(logical);
    }
  }
  finish(): void {
    if (this.pending || this.lineLength) throw new WorkerFault('TRUNCATED_RPC');
  }
}

export class HostCallRegistry {
  private requests = new Set<string>();
  private calls = new Set<string>();
  private open = false;
  begin(): void {
    this.open = true;
  }
  close(): void {
    this.open = false;
  }
  admit(requestId: string, callId: string): void {
    if (!this.open || this.requests.has(requestId) || this.calls.has(callId))
      throw new WorkerFault('DUPLICATE_OR_LATE_HOST_CALL');
    this.requests.add(requestId);
    this.calls.add(callId);
  }
}

function validateMessage(value: unknown, allowSkillPrompt = false): Record<string, unknown> {
  const message = record(value);
  const skillPrompt =
    allowSkillPrompt &&
    message.role === 'custom' &&
    message.customType === 'skill-prompt' &&
    message.attribution === 'user' &&
    typeof message.content === 'string' &&
    record(message.details).name === 'aeo-wizard';
  if (!skillPrompt && !['user', 'assistant', 'toolResult'].includes(String(message.role)))
    throw new WorkerFault('MESSAGE_ROLE');
  if (message.role === 'assistant') {
    if (!Array.isArray(message.content)) throw new WorkerFault('ASSISTANT_CONTENT');
    for (const value of message.content) {
      const block = record(value);
      const type = string(block.type);
      if (type === 'text' && typeof block.text !== 'string')
        throw new WorkerFault('ASSISTANT_TEXT');
      if (type === 'toolCall') {
        string(block.id);
        string(block.name);
        record(block.arguments);
      }
    }
  }
  return message;
}
/** OMP decorates emitted/persisted messages after the provider event.
 * Raw frames retain those fields; only host timing/context metrics and the
 * explicit no-error sentinel are normalized, never answer/tool/usage content. */
export function comparableMessages(messages: readonly unknown[], allowSkillPrompt = false): string {
  return canonicalJSON(
    messages.map((value) => {
      const message = validateMessage(value, allowSkillPrompt);
      if (message.role !== 'assistant') return message;
      if (message.completedAt !== undefined) integer(message.completedAt);
      if (message.contextSnapshot !== undefined) {
        const snapshot = record(message.contextSnapshot);
        for (const [key, value] of Object.entries(snapshot)) {
          if (
            !['promptTokens', 'nonMessageTokens', 'toolSchemaTokens', 'compactionEpoch'].includes(
              key,
            )
          )
            throw new WorkerFault('UNKNOWN_CONTEXT_METRIC');
          integer(value);
        }
      }
      const { completedAt, contextSnapshot, ...content } = message;
      if (content.errorId === 0) delete content.errorId;
      return content;
    }),
  );
}

export class Lifecycle {
  admitted = false;
  terminal: Frame | null = null;
  settled = false;
  undeclaredBackground = false;
  readonly messages: Record<string, unknown>[] = [];
  private turnMessages: Record<string, unknown>[] = [];
  private agentRuns = 0;
  constructor(
    readonly promptId: string,
    private readonly allowSkillPrompt = false,
  ) {}
  accept(f: Frame): void {
    if (f.type === 'response' && f.id === this.promptId) {
      if (f.command !== 'prompt' || typeof f.success !== 'boolean')
        throw new WorkerFault('PROMPT_RESPONSE_SHAPE');
      if (!f.success) throw new WorkerFault('PROMPT_REJECTED', 'runner_error');
      if (this.admitted || this.terminal) throw new WorkerFault('DUPLICATE_ADMISSION');
      if (f.data !== undefined && record(f.data).agentInvoked === false)
        throw new WorkerFault('LOCAL_COMMAND_NOT_TASK', 'runner_error');
      this.admitted = true;
    }
    if (f.type === 'agent_start') {
      if (++this.agentRuns > 1 || this.terminal) throw new WorkerFault('UNDECLARED_CONTINUATION');
      this.turnMessages = [];
    }
    if (f.type === 'message_end') {
      const m = validateMessage(f.message, this.allowSkillPrompt);
      this.messages.push(m);
      this.turnMessages.push(m);
    }
    if (f.type === 'agent_end') {
      if (!Array.isArray(f.messages)) throw new WorkerFault('INVALID_AGENT_END');
      const count = f.messageCount === undefined ? f.messages.length : integer(f.messageCount);
      const remaining = f.messages.map((message) =>
        validateMessage(message, this.allowSkillPrompt),
      );
      if (f.messageCount !== undefined) {
        const omitted = count - remaining.length;
        if (
          count !== this.turnMessages.length ||
          omitted < 0 ||
          comparableMessages(remaining, this.allowSkillPrompt) !==
            comparableMessages(this.turnMessages.slice(omitted), this.allowSkillPrompt)
        )
          throw new WorkerFault('UNRECONCILED_MESSAGE_ELISION');
      } else if (
        comparableMessages(remaining, this.allowSkillPrompt) !==
        comparableMessages(this.turnMessages, this.allowSkillPrompt)
      )
        throw new WorkerFault('MESSAGE_STREAM_MISMATCH');
    }
    if (f.type === 'prompt_result') {
      if (f.id !== this.promptId || !this.admitted || this.terminal)
        throw new WorkerFault('PROMPT_RESULT_CORRELATION');
      if (
        !['completed', 'aborted', 'error'].includes(String(f.status)) ||
        typeof f.sessionSettled !== 'boolean' ||
        f.agentInvoked !== true
      )
        throw new WorkerFault('INVALID_PROMPT_RESULT');
      if (f.status === 'error') {
        const error = record(f.error);
        string(error.message);
        if (typeof error.retryable !== 'boolean') throw new WorkerFault('INVALID_PROMPT_ERROR');
      }
      this.terminal = f;
      this.settled = f.sessionSettled;
      this.undeclaredBackground = !f.sessionSettled;
    }
    if (f.type === 'session_settled' && this.terminal) this.settled = true;
    if (
      /^(?:subagent_|btw_|live_|dictation_|auto_retry|auto_compaction|manual_compaction)/.test(
        f.type,
      )
    )
      throw new WorkerFault('UNDECLARED_AUXILIARY_ACTIVITY');
  }
  get complete(): boolean {
    return this.terminal !== null && this.settled;
  }
  finish(): void {
    if (!this.complete) throw new WorkerFault('EOF_WITHOUT_SETTLED_PROMPT');
  }
}
