import type {
  ArtifactReceipt,
  Condition,
  Observation,
  SourceReceipt,
  Usage,
} from '../../core/src/contracts/types.ts';

export interface CollectorCapabilities {
  adapter: string;
  version: string;
  surface: string;
  api_revision: string | null;
  modes: readonly ('fixture' | 'live' | 'manual')[];
  locale_controls: readonly string[];
  observable_fields: readonly string[];
  credential_refs: readonly string[];
  retries: 0;
  provider_search_count: 'unknown';
  cost_observability: 'unknown';
  qualification: 'source_verified' | 'fixture_only';
  evidence_completeness: 'operator_declared' | 'bounded_wire_capture';
  capture_limits: { max_response_bytes: number; max_citations: number | null };
  qualification_receipt: string | null;
}
export interface CollectionContext {
  condition: Condition;
  experiment_id: string;
  run_id: string;
  slot_id: string;
  attempt_id: string;
  attempt_index: number;
  started_at: string;
}
/** Caller stores these bytes at receipt.path in the private run root. */
export interface CapturedArtifact {
  receipt: ArtifactReceipt;
  bytes: Uint8Array;
}
export interface CollectionResult {
  observation: Observation;
  artifacts: CapturedArtifact[];
  sources: SourceReceipt[];
  limitations: string[];
  source_digest: string;
}
export type RequestKind = 'subject' | 'search' | 'fetch';
/** An atomic controller reservation. A false return prohibits the dispatch. */
export type ReserveRequest = (kind: RequestKind) => boolean | Promise<boolean>;
export interface RequestLimits {
  maxRequests: number;
  maxResponseBytes: number;
  timeoutMs: number;
  reserve: ReserveRequest;
}
export interface SearchArgs {
  query: string;
  count?: number;
  offset?: number;
}
export interface SearchHit {
  rank: number;
  page_rank: number;
  url: string;
  title: string;
  description: string | null;
}
export interface SearchResult {
  provider: 'brave_web_search' | 'exa_public_mcp' | 'fixture';
  status: 'ok' | 'provider_error' | 'capture_error' | 'budget_exhausted' | 'canceled';
  results: SearchHit[];
  more_results_available: boolean | null;
  parameters: Record<string, string>;
  captured_at: string;
  usage: Usage;
  artifacts: CapturedArtifact[];
  error: string | null;
  is_synthetic: boolean;
}
export interface SearchProvider {
  readonly id: string;
  search(args: SearchArgs, signal?: AbortSignal): Promise<SearchResult>;
}
export interface FetchArgs {
  url: string;
}
export interface FetchHop {
  url: string;
  address: string;
  status: number;
  location: string | null;
}
export interface FetchResult {
  original_url: string;
  final_url: string | null;
  http_status: number | null;
  status:
    | 'ok'
    | 'denied'
    | 'http_error'
    | 'unsupported_content'
    | 'truncated'
    | 'capture_error'
    | 'budget_exhausted'
    | 'canceled';
  text: string;
  content_sha256: string | null;
  captured_at: string;
  content_type: string | null;
  truncated: boolean;
  hops: FetchHop[];
  usage: Usage;
  artifacts: CapturedArtifact[];
  error: string | null;
  is_synthetic: false;
}
export interface SecureFetcher {
  fetch(args: FetchArgs, signal?: AbortSignal): Promise<FetchResult>;
}
