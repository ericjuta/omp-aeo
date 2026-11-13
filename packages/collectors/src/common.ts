import { canonicalJSON, sha256 } from '../../core/src/contracts/json.ts';
import { validateRecord } from '../../core/src/contracts/validate.ts';
import type {
  ArtifactReceipt,
  Citation,
  Observation,
  SourceReceipt,
  Usage,
} from '../../core/src/contracts/types.ts';
import type { CapturedArtifact, CollectionContext, RequestKind, RequestLimits } from './types.ts';

export class CaptureFailure extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'CaptureFailure';
  }
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new CaptureFailure('invalid_object');
  return value as Record<string, unknown>;
}
export function string(value: unknown, max = 1_000_000): string {
  if (typeof value !== 'string' || value.length > max || !value.isWellFormed())
    throw new CaptureFailure('invalid_string');
  return value;
}
export function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw new CaptureFailure('invalid_integer');
  return value;
}
export function array(value: unknown, max = 10_000): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw new CaptureFailure('invalid_array');
  return value;
}
export function exactKeys(value: Record<string, unknown>, keys: readonly string[]): void {
  if (Object.keys(value).some((key) => !keys.includes(key)))
    throw new CaptureFailure('unknown_field');
}
export function timestamp(value: unknown): string {
  const text = string(value, 64);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(text) ||
    !Number.isFinite(Date.parse(text))
  )
    throw new CaptureFailure('invalid_timestamp');
  const year = Number(text.slice(0, 4)),
    month = Number(text.slice(5, 7)),
    day = Number(text.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (
    day < 1 ||
    day > days[month - 1] ||
    Number(text.slice(11, 13)) > 23 ||
    Number(text.slice(14, 16)) > 59 ||
    Number(text.slice(17, 19)) > 59
  )
    throw new CaptureFailure('invalid_timestamp');
  return text;
}
export function citationURL(value: unknown): string {
  const text = string(value, 8192);
  const url = new URL(text);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new CaptureFailure('invalid_citation_url');
  return text; // Preserve tracking/redirect identity; resolving is a separate fetch receipt.
}
export function unknownUsage(
  providerRequests: number | null = null,
  searchRequests: number | null = null,
): Usage {
  return {
    input_tokens: null,
    output_tokens: null,
    provider_requests: providerRequests,
    search_requests: searchRequests,
    observed_total_cost: null,
    estimated_total_cost: null,
    currency: 'USD',
    pricing_source_ref: null,
  };
}
export function artifact(
  kind: ArtifactReceipt['kind'],
  bytes: Uint8Array,
  capturedAt: string,
  synthetic: boolean,
  mediaType = 'application/json',
): CapturedArtifact {
  const hash = sha256(bytes);
  return {
    bytes,
    receipt: validateRecord('artifact_receipt', {
      schema_version: 'intent-lab.v1',
      record_type: 'artifact_receipt',
      artifact_id: `artifact-${sha256(canonicalJSON({ hash, kind, capturedAt, synthetic, mediaType }))}`,
      kind,
      path: `artifacts/${hash}.bin`,
      sha256: hash,
      media_type: mediaType,
      captured_at: capturedAt,
      confidentiality: synthetic ? 'public_fixture' : 'private',
      is_synthetic: synthetic,
    }),
  };
}
export function jsonArtifact(
  kind: ArtifactReceipt['kind'],
  value: unknown,
  capturedAt: string,
  synthetic: boolean,
): CapturedArtifact {
  return artifact(kind, new TextEncoder().encode(canonicalJSON(value)), capturedAt, synthetic);
}
export function sourceFor(url: string, synthetic: boolean, operator = false): SourceReceipt {
  return {
    schema_version: 'intent-lab.v1',
    record_type: 'source_receipt',
    source_id: `source-${sha256(canonicalJSON({ url, synthetic, operator }))}`,
    kind: 'operator_pointer',
    original_url: url,
    captured_at: null,
    capture_status: 'not_captured',
    snapshot_path: null,
    snapshot_sha256: null,
    public_export_eligible: false,
    data_provenance: synthetic ? 'synthetic' : operator ? 'operator_supplied' : 'observed',
  };
}
/** One validator per text block: UTF-8 encoding/codepoint counting happen at most once, not per citation. */
export function citationSpans(
  text: string,
): (start: unknown, end: unknown, unit: Citation['offset_unit']) => { start: number; end: number } {
  if (!text.isWellFormed()) throw new CaptureFailure('invalid_citation_text');
  let bytes: Uint8Array | undefined;
  let codepoints: number | undefined;
  return (start, end, unit) => {
    const a = integer(start),
      b = integer(end);
    if (b <= a) throw new CaptureFailure('invalid_citation_span');
    if (unit === 'utf8_byte') {
      bytes ??= new TextEncoder().encode(text);
      if (
        b > bytes.length ||
        (bytes[a] & 0xc0) === 0x80 ||
        (b < bytes.length && (bytes[b] & 0xc0) === 0x80)
      )
        throw new CaptureFailure('invalid_citation_span');
    } else if (unit === 'utf16_codeunit') {
      const atStart = text.charCodeAt(a),
        atEnd = text.charCodeAt(b);
      if (
        b > text.length ||
        (atStart >= 0xdc00 && atStart <= 0xdfff) ||
        (atEnd >= 0xdc00 && atEnd <= 0xdfff)
      )
        throw new CaptureFailure('invalid_citation_span');
    } else if (unit === 'unicode_codepoint') {
      if (codepoints === undefined) {
        codepoints = 0;
        for (const _point of text) codepoints++;
      }
      if (b > codepoints) throw new CaptureFailure('invalid_citation_span');
    } else throw new CaptureFailure('invalid_citation_offset_unit');
    return { start: a, end: b };
  };
}
export function observation(
  context: CollectionContext,
  fields: Pick<Observation, 'status' | 'capture_complete' | 'answer' | 'usage' | 'error'>,
  artifacts: CapturedArtifact[],
  finishedAt: string,
  identity: string,
): Observation {
  return validateRecord('observation', {
    schema_version: 'intent-lab.v1',
    record_type: 'observation',
    observation_id: `observation-${sha256(identity)}`,
    experiment_id: context.experiment_id,
    run_id: context.run_id,
    slot_id: context.slot_id,
    attempt_id: context.attempt_id,
    attempt_index: context.attempt_index,
    surface: context.condition.surface,
    started_at: timestamp(context.started_at),
    finished_at: timestamp(finishedAt),
    ...fields,
    receipt_refs: [...new Set(artifacts.map((item) => item.receipt.artifact_id))],
    is_synthetic: context.condition.mode === 'fixture',
  });
}
export function errorFields(code: string): NonNullable<Observation['error']> {
  return { class: 'collector', code, message: code };
}
export function errorCode(error: unknown): string {
  return error instanceof CaptureFailure ? error.code : 'capture_failed';
}
export function deadline(
  timeoutMs: number,
  parent?: AbortSignal,
): { signal: AbortSignal; close(): void } {
  integer(timeoutMs, 1, 300_000);
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new CaptureFailure('deadline_exceeded')),
    timeoutMs,
  );
  const cancel = () => controller.abort(new CaptureFailure('canceled'));
  if (parent?.aborted) cancel();
  else parent?.addEventListener('abort', cancel, { once: true });
  return {
    signal: controller.signal,
    close() {
      clearTimeout(timer);
      parent?.removeEventListener('abort', cancel);
    },
  };
}
/** Also bounds non-cooperative DNS/reservation callbacks. No sockets are created before this resolves. */
export function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new CaptureFailure('canceled'));
  const result = Promise.withResolvers<T>();
  const abort = () => {
    cleanup();
    result.reject(new CaptureFailure('canceled'));
  };
  const cleanup = () => signal.removeEventListener('abort', abort);
  signal.addEventListener('abort', abort, { once: true });
  promise.then(
    (value) => {
      cleanup();
      result.resolve(value);
    },
    (error) => {
      cleanup();
      result.reject(error);
    },
  );
  return result.promise;
}
export function requestBudget(
  limits: RequestLimits,
): (kind: RequestKind, signal: AbortSignal) => Promise<void> {
  integer(limits.maxRequests, 1, 100_000);
  integer(limits.maxResponseBytes, 1, 16_777_216);
  integer(limits.timeoutMs, 1, 300_000);
  const { maxRequests, reserve } = limits;
  let reserved = 0;
  return async (kind, signal) => {
    if (signal.aborted) throw new CaptureFailure('canceled');
    if (reserved >= maxRequests) throw new CaptureFailure('request_budget_exhausted');
    reserved++; // Before await: simultaneous calls cannot over-admit. Denied reservations are conservative, not refunded.
    if (!(await abortable(Promise.resolve(reserve(kind)), signal)))
      throw new CaptureFailure('request_budget_exhausted');
    if (signal.aborted) throw new CaptureFailure('canceled');
  };
}
