import { canonicalJSON, parseJSON, sha256 } from '../../../core/src/contracts/json.ts';
import type {
  Citation,
  Condition,
  Observation,
  SourceReceipt,
  Usage,
} from '../../../core/src/contracts/types.ts';
import type {
  CapturedArtifact,
  CollectionContext,
  CollectionResult,
  CollectorCapabilities,
  RequestLimits,
} from '../types.ts';
import {
  array,
  artifact,
  CaptureFailure,
  citationSpans,
  citationURL,
  deadline,
  errorCode,
  errorFields,
  integer,
  jsonArtifact,
  object,
  observation,
  requestBudget,
  sourceFor,
  string,
  timestamp,
  unknownUsage,
} from '../common.ts';
import { requestPinned, resolvePublicAddress, type WireResponse } from '../network.ts';

export const GEMINI_API_REVISION = '2026-05-20';
export const GEMINI_MODEL = 'gemini-3.8-flash';
export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
export const GEMINI_CAPABILITIES: CollectorCapabilities = {
  adapter: 'gemini_interactions',
  version: '1.0.0',
  surface: 'gemini_api',
  api_revision: GEMINI_API_REVISION,
  modes: ['fixture', 'live'],
  locale_controls: [],
  observable_fields: ['steps', 'text', 'annotations', 'usage', 'errors'],
  credential_refs: ['GEMINI_API_KEY'],
  retries: 0,
  provider_search_count: 'unknown',
  cost_observability: 'unknown',
  qualification: 'source_verified',
  evidence_completeness: 'bounded_wire_capture',
  capture_limits: { max_response_bytes: 16_777_216, max_citations: 10_000 },
  qualification_receipt: null,
};
export interface GeminiReplayInput {
  context: CollectionContext;
  raw: Uint8Array;
  httpStatus: number;
  apiRevision: string;
  finishedAt: string;
}
export interface GeminiCollectInput {
  context: CollectionContext;
  prompt: string;
  credential: string;
  authorizationRef: string;
  maxOutputTokens: number;
  /** Required acknowledgment: one HTTP dispatch does not cap provider searches or invoice cost. */
  allowUnknownSearchCost: boolean;
  limits: RequestLimits;
  signal?: AbortSignal;
}
export function geminiPreflight(
  condition: Condition,
  credential?: string,
): { ready: boolean; blockers: string[] } {
  const blockers: string[] = [];
  if (
    condition.surface !== 'gemini_api' ||
    condition.lane !== 'external_observation' ||
    condition.retrieval_mode !== 'provider_grounding' ||
    condition.adapter !== 'gemini_interactions' ||
    condition.adapter_version !== '1.0.0' ||
    condition.provider !== 'google' ||
    condition.model !== GEMINI_MODEL ||
    !['fixture', 'live'].includes(condition.mode)
  )
    blockers.push('gemini_condition_mismatch');
  if (condition.settings.api_revision !== GEMINI_API_REVISION)
    blockers.push('gemini_revision_mismatch');
  if (condition.mode === 'live' && (!credential?.trim() || /[\r\n]/.test(credential)))
    blockers.push('gemini_credential_missing_or_invalid');
  return { ready: blockers.length === 0, blockers };
}

/** Wire parsing is pinned to REST snake_case steps, NOT SDK camelCase or legacy outputs. */
function parseInteraction(
  raw: Uint8Array,
  synthetic: boolean,
): {
  status: Observation['status'];
  answer: Observation['answer'];
  usage: Usage;
  sources: SourceReceipt[];
  limitations: string[];
  metadata: unknown;
} {
  const value = object(parseJSON(raw));
  if ('outputs' in value || 'candidates' in value)
    throw new CaptureFailure('unsupported_gemini_response_revision');
  if (!string(value.id, 2048)) throw new CaptureFailure('missing_interaction_id');
  timestamp(value.created);
  timestamp(value.updated);
  const status = string(value.status, 64);
  if (!['completed', 'failed', 'cancelled', 'incomplete', 'requires_continuation'].includes(status))
    throw new CaptureFailure('nonterminal_or_unknown_interaction');
  const limitations = [
    'provider_search_request_count_unknown',
    'invoice_cost_unknown',
    'source_bytes_not_captured',
    'provider_locale_not_controlled',
  ];
  if (value.model == null) limitations.push('reported_model_unknown');
  else if (value.model !== GEMINI_MODEL) throw new CaptureFailure('response_model_mismatch');
  const usage = unknownUsage(synthetic ? 0 : 1, null);
  if (value.usage != null) {
    const reported = object(value.usage);
    usage.input_tokens =
      reported.total_input_tokens == null ? null : integer(reported.total_input_tokens);
    usage.output_tokens =
      reported.total_output_tokens == null ? null : integer(reported.total_output_tokens);
  } else limitations.push('token_usage_unknown');
  const texts: string[] = [];
  let offset = 0;
  const citations: Citation[] = [];
  const sources = new Map<string, SourceReceipt>();
  const searches: { id: string; queries: string[] | null }[] = [];
  const searchIds = new Set<string>();
  const results: unknown[] = [];
  for (const entry of array(value.steps, 10_000)) {
    const step = object(entry);
    switch (step.type) {
      case 'thought':
        break; // Preserved in original evidence, not part of the answer.
      case 'google_search_call': {
        const arguments_ = object(step.arguments);
        const id = string(step.id, 2048);
        if (!id || searchIds.has(id)) throw new CaptureFailure('invalid_search_call_identity');
        searchIds.add(id);
        // Reference declares queries; it is optional. An undocumented `query` remains raw, not guessed into a count.
        const queries =
          arguments_.queries == null
            ? null
            : array(arguments_.queries, 1000).map((query) => string(query, 16_384));
        if (queries === null) limitations.push('search_queries_not_exposed');
        searches.push({ id, queries });
        break;
      }
      case 'google_search_result': {
        const id = string(step.call_id, 2048);
        if (!searchIds.has(id)) throw new CaptureFailure('unmatched_search_result');
        array(step.result, 1000);
        if (step.is_error !== undefined && typeof step.is_error !== 'boolean')
          throw new CaptureFailure('invalid_search_result_status');
        if (step.is_error === true) limitations.push('provider_search_failed');
        results.push(step);
        break;
      }
      case 'model_output':
        for (const item of array(step.content, 1000)) {
          const content = object(item);
          if (content.type !== 'text') throw new CaptureFailure('unsupported_output_content');
          const text = string(content.text);
          const spans = citationSpans(text);
          for (const item of content.annotations == null ? [] : array(content.annotations)) {
            const annotation = object(item);
            if (annotation.type !== 'url_citation')
              throw new CaptureFailure('unsupported_annotation_type');
            const url = citationURL(annotation.url);
            const span = spans(annotation.start_index, annotation.end_index, 'utf8_byte');
            const source = sourceFor(url, synthetic);
            sources.set(source.source_id, source);
            if (citations.length >= 10_000) throw new CaptureFailure('citation_limit');
            citations.push({
              source_id: source.source_id,
              url,
              span_start: offset + span.start,
              span_end: offset + span.end,
              offset_unit: 'utf8_byte',
            });
          }
          texts.push(text);
          offset += Buffer.byteLength(text);
        }
        break;
      default:
        throw new CaptureFailure('unsupported_interaction_step');
    }
  }
  const text = texts.join(''); // No invented separators: annotation offsets reference the exact concatenation.
  if (status === 'completed' && !text.trim())
    throw new CaptureFailure('empty_completed_interaction');
  if (!citations.length) limitations.push('no_grounding_citations');
  const normalizedStatus =
    status === 'failed'
      ? 'provider_error'
      : status === 'cancelled'
        ? 'canceled'
        : status === 'incomplete' || status === 'requires_continuation'
          ? 'task_budget_exhausted'
          : 'valid_answer';
  return {
    status: normalizedStatus,
    answer: text ? { text, sha256: sha256(text), citations } : null,
    usage,
    sources: [...sources.values()],
    limitations,
    metadata: {
      interaction_id: value.id,
      reported_model: value.model ?? null,
      status,
      searches,
      results,
      reported_usage: value.usage ?? null,
      errors: value.errors ?? null,
      visible_search_steps: searches.length,
      visible_queries: searches.every((call) => call.queries !== null)
        ? searches.reduce((n, call) => n + call.queries!.length, 0)
        : null,
      citation_offset_unit: 'utf8_byte',
      search_suggestions_display: 'retained_private_not_rendered',
    },
  };
}

function normalize(
  input: GeminiReplayInput,
  requestArtifacts: CapturedArtifact[],
  synthetic: boolean,
  truncated = false,
): CollectionResult {
  const source_digest = sha256(input.raw);
  const artifacts = [
    ...requestArtifacts,
    artifact('answer_capture', input.raw, input.finishedAt, synthetic),
  ];
  let usage = unknownUsage(synthetic ? 0 : 1, null);
  try {
    const preflight = geminiPreflight(
      input.context.condition,
      synthetic ? undefined : 'credential-held-by-dispatch',
    );
    if (!preflight.ready) throw new CaptureFailure(preflight.blockers[0]);
    if (input.apiRevision !== GEMINI_API_REVISION)
      throw new CaptureFailure('response_revision_mismatch');
    if (truncated || input.raw.byteLength > 16_777_216)
      throw new CaptureFailure('response_byte_limit');
    if (input.httpStatus < 200 || input.httpStatus >= 300) {
      const code = `gemini_http_${input.httpStatus}`;
      return {
        source_digest,
        artifacts,
        sources: [],
        limitations: ['provider_error_not_a_discovery_miss', 'invoice_cost_unknown'],
        observation: observation(
          input.context,
          {
            status: 'provider_error',
            capture_complete: true,
            answer: null,
            usage,
            error: errorFields(code),
          },
          artifacts,
          input.finishedAt,
          `${input.context.attempt_id}:${source_digest}`,
        ),
      };
    }
    const parsed = parseInteraction(input.raw, synthetic);
    usage = parsed.usage;
    artifacts.push(
      jsonArtifact(
        'usage_receipt',
        {
          api_revision: GEMINI_API_REVISION,
          adapter: 'gemini_interactions@1.0.0',
          http_status: input.httpStatus,
          ...object(parsed.metadata),
        },
        input.finishedAt,
        synthetic,
      ),
    );
    return {
      source_digest,
      artifacts,
      sources: parsed.sources,
      limitations: parsed.limitations,
      observation: observation(
        input.context,
        {
          status: parsed.status,
          capture_complete: true,
          answer: parsed.answer,
          usage,
          error:
            parsed.status === 'valid_answer' ? null : errorFields(`interaction_${parsed.status}`),
        },
        artifacts,
        input.finishedAt,
        `${input.context.attempt_id}:${source_digest}`,
      ),
    };
  } catch (error) {
    const code = errorCode(error);
    return {
      source_digest,
      artifacts,
      sources: [],
      limitations: [code],
      observation: observation(
        input.context,
        {
          status: 'capture_error',
          capture_complete: false,
          answer: null,
          usage,
          error: errorFields(code),
        },
        artifacts,
        input.finishedAt,
        `${input.context.attempt_id}:${source_digest}`,
      ),
    };
  }
}
export function replayGemini(input: GeminiReplayInput): CollectionResult {
  if (input.context.condition.mode !== 'fixture')
    throw new CaptureFailure('fixture_cannot_populate_live_condition');
  return normalize(input, [], true);
}
export async function collectGemini(input: GeminiCollectInput): Promise<CollectionResult> {
  const { context } = input;
  if (context.condition.mode !== 'live') throw new CaptureFailure('live_condition_required');
  const operation = deadline(input.limits.timeoutMs, input.signal);
  const artifacts: CapturedArtifact[] = [];
  let dispatched = false;
  try {
    const preflight = geminiPreflight(context.condition, input.credential);
    if (!preflight.ready) throw new CaptureFailure(preflight.blockers[0]);
    if (!string(input.authorizationRef, 256).trim())
      throw new CaptureFailure('authorization_required');
    if (!input.allowUnknownSearchCost)
      throw new CaptureFailure('unbounded_provider_search_cost_not_authorized');
    const prompt = string(input.prompt, 65_536);
    if (!prompt.trim()) throw new CaptureFailure('empty_prompt');
    integer(input.maxOutputTokens, 1, 8192);
    if (context.condition.settings.max_output_tokens !== input.maxOutputTokens)
      throw new CaptureFailure('output_budget_condition_mismatch');
    const body = {
      model: GEMINI_MODEL,
      input: prompt,
      tools: [{ type: 'google_search' }],
      store: false,
      stream: false,
      generation_config: { max_output_tokens: input.maxOutputTokens },
    };
    const requestBody = new TextEncoder().encode(canonicalJSON(body));
    const request = jsonArtifact(
      'answer_capture',
      {
        method: 'POST',
        endpoint: GEMINI_ENDPOINT,
        api_revision: GEMINI_API_REVISION,
        authorization_ref: input.authorizationRef,
        body_sha256: sha256(requestBody),
        provider_search_limit: null,
        invoice_cost_limit: null,
      },
      context.started_at,
      false,
    );
    artifacts.push(request, artifact('answer_capture', requestBody, context.started_at, false));
    const url = new URL(GEMINI_ENDPOINT);
    const address = await resolvePublicAddress(url, operation.signal);
    await requestBudget(input.limits)('subject', operation.signal);
    dispatched = true;
    const response: WireResponse = await requestPinned({
      url,
      address,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'api-revision': GEMINI_API_REVISION,
        'x-goog-api-key': input.credential,
      },
      body: requestBody,
      maxBytes: input.limits.maxResponseBytes,
      signal: operation.signal,
    });
    return normalize(
      {
        context,
        raw: response.bytes,
        httpStatus: response.status,
        apiRevision: response.headers['api-revision'] ?? GEMINI_API_REVISION,
        finishedAt: new Date().toISOString(),
      },
      artifacts,
      false,
      response.truncated,
    );
  } catch (error) {
    const code = errorCode(error),
      finishedAt = new Date().toISOString();
    artifacts.push(
      jsonArtifact(
        'usage_receipt',
        {
          adapter: 'gemini_interactions@1.0.0',
          api_revision: GEMINI_API_REVISION,
          dispatched,
          code,
          partial_provider_cost_unknown: dispatched,
        },
        finishedAt,
        false,
      ),
    );
    const source_digest = artifacts[0].receipt.sha256;
    return {
      artifacts,
      source_digest,
      sources: [],
      limitations: [code, 'provider_search_request_count_unknown', 'invoice_cost_unknown'],
      observation: observation(
        context,
        {
          status: operation.signal.aborted
            ? 'canceled'
            : code === 'request_budget_exhausted'
              ? 'task_budget_exhausted'
              : 'capture_error',
          capture_complete: false,
          answer: null,
          usage: unknownUsage(dispatched ? 1 : 0, null),
          error: errorFields(code),
        },
        artifacts,
        finishedAt,
        `${context.attempt_id}:${source_digest}`,
      ),
    };
  } finally {
    operation.close();
  }
}
