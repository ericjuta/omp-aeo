import { sha256 } from '../contracts/json.ts';
import type { Citation, SourceReceipt } from '../contracts/types.ts';
import { validateRecord } from '../contracts/validate.ts';

export {
  buildContentManifest,
  checkContentCoverage,
  compareContentSweeps,
  migrateContentManifest,
} from './content.ts';
export {
  parseContentManifest,
  parseContentRubric,
  parseContentCheckInput,
} from './content-input.ts';
export type {
  ContentManifest,
  ContentPage,
  ContentResult,
  ContentRubric,
  ManifestMigration,
  CoverageResult,
} from './content.ts';

export class EvidenceError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'EvidenceError';
  }
}

/** Query state and fragments are evidence. Remove only known tracking keys. */
export function normalizeURL(input: string): string {
  const url = new URL(input);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new EvidenceError('URL_INVALID', 'Evidence URLs must be credential-free HTTP(S) URLs');
  }
  const query = url.search
    .slice(1)
    .split('&')
    .filter((part) => {
      let key: string;
      try {
        key = decodeURIComponent(part.split('=', 1)[0]!.replace(/\+/g, ' '));
      } catch {
        return true;
      }
      return !/^(utm_(source|medium|campaign|term|content)|gclid|fbclid)$/i.test(key);
    })
    .join('&');
  if (query !== url.search.slice(1)) url.search = query;
  return url.href;
}

export interface CapturedSource {
  receipt: SourceReceipt;
  /** Exact original bytes. Never substitute the decoded or redacted text for the byte digest. */
  bytes: Uint8Array | null;
  normalized_url: string | null;
  final_url: string | null;
  redirect_urls: string[];
  provider_citation_ids: string[];
  locale: string | null;
  redactions: string[];
  valid_until: string | null;
}

export function captureSource(input: {
  receipt: SourceReceipt;
  bytes?: Uint8Array | string | null;
  final_url?: string | null;
  redirect_urls?: string[];
  provider_citation_ids?: string[];
  locale?: string | null;
  redactions?: string[];
  valid_until?: string | null;
}): CapturedSource {
  const receipt = validateRecord('source_receipt', input.receipt);
  const bytes =
    input.bytes == null
      ? null
      : typeof input.bytes === 'string'
        ? new TextEncoder().encode(input.bytes)
        : input.bytes.slice();
  if (
    receipt.capture_status === 'available' &&
    (!bytes || sha256(bytes) !== receipt.snapshot_sha256)
  ) {
    throw new EvidenceError('SOURCE_DIGEST', 'Available source bytes must match their receipt');
  }
  if (receipt.capture_status !== 'available' && bytes !== null)
    throw new EvidenceError('SOURCE_STATUS', 'Unavailable sources cannot carry available bytes');
  const urls = [receipt.original_url, input.final_url, ...(input.redirect_urls ?? [])];
  for (const url of urls) if (url != null) normalizeURL(url);
  if (input.valid_until != null && !Number.isFinite(Date.parse(input.valid_until)))
    throw new EvidenceError('SOURCE_EXPIRY', 'Invalid source expiry');
  return {
    receipt: structuredClone(receipt),
    bytes,
    normalized_url: receipt.original_url ? normalizeURL(receipt.original_url) : null,
    final_url: input.final_url ?? receipt.original_url,
    redirect_urls: [...(input.redirect_urls ?? [])],
    provider_citation_ids: [...(input.provider_citation_ids ?? [])],
    locale: input.locale ?? null,
    redactions: [...(input.redactions ?? [])],
    valid_until: input.valid_until ?? null,
  };
}

export function sourceText(source: CapturedSource): string | null {
  if (source.receipt.capture_status !== 'available' || !source.bytes) return null;
  if (sha256(source.bytes) !== source.receipt.snapshot_sha256)
    throw new EvidenceError('SOURCE_DIGEST', 'Source changed after capture');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(source.bytes);
  } catch {
    throw new EvidenceError('SOURCE_ENCODING', 'Source is not valid UTF-8 text');
  }
}

/** Explicit conversion of provider offsets; reject split UTF-8 sequences and UTF-16 surrogates. */
export function evidenceSpan(
  text: string,
  start: number,
  end: number,
  unit: Citation['offset_unit'],
): { start: number; end: number; text: string } {
  if (!['unicode_codepoint', 'utf8_byte', 'utf16_codeunit'].includes(unit))
    throw new EvidenceError('CITATION_ENCODING', 'Unsupported citation offset encoding');
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start) {
    throw new EvidenceError('CITATION_SPAN', 'Evidence span must be a nonempty integer range');
  }
  let count = 0,
    offset = 0;
  let convertedStart: number | undefined, convertedEnd: number | undefined;
  for (const point of text) {
    if (count === start) convertedStart = offset;
    if (count === end) convertedEnd = offset;
    const code = point.codePointAt(0)!;
    const byteWidth = code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
    count +=
      unit === 'unicode_codepoint' ? 1 : unit === 'utf16_codeunit' ? point.length : byteWidth;
    offset += point.length;
  }
  if (count === start) convertedStart = offset;
  if (count === end) convertedEnd = offset;
  if (convertedStart === undefined || convertedEnd === undefined)
    throw new EvidenceError(
      'CITATION_SPAN',
      'Evidence span is outside text or splits an encoded character',
    );
  return {
    start: convertedStart,
    end: convertedEnd,
    text: text.slice(convertedStart, convertedEnd),
  };
}

export interface ResolvedCitation {
  citation: Citation;
  answer_span: { start: number; end: number; text: string };
  source: CapturedSource;
  source_text: string | null;
  current: boolean;
}

export function resolveCitation(
  answer: string,
  citation: Citation,
  sources: readonly CapturedSource[],
  at: string,
): ResolvedCitation {
  if (!Number.isFinite(Date.parse(at)))
    throw new EvidenceError('EVIDENCE_TIME', 'Invalid evidence evaluation time');
  const matches = sources.filter((source) => source.receipt.source_id === citation.source_id);
  if (matches.length !== 1)
    throw new EvidenceError('CITATION_SOURCE', 'Citation needs one known source identity');
  const source = matches[0]!;
  const normalized = normalizeURL(citation.url);
  const identities = [source.receipt.original_url, source.final_url, ...source.redirect_urls]
    .filter((url): url is string => url !== null)
    .map(normalizeURL);
  if (!identities.includes(normalized))
    throw new EvidenceError(
      'CITATION_URL',
      'Citation URL does not match the recorded source or redirect chain',
    );
  const capture = source.receipt.captured_at;
  const current =
    capture !== null &&
    Date.parse(capture) <= Date.parse(at) &&
    (source.valid_until === null || Date.parse(source.valid_until) > Date.parse(at));
  return {
    citation,
    source,
    answer_span: evidenceSpan(answer, citation.span_start, citation.span_end, citation.offset_unit),
    source_text: sourceText(source),
    current,
  };
}

export function isSemanticFailure(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.hasOwn(value, 'success') && Reflect.get(value, 'success') === false;
}
