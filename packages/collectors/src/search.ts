import { parseJSON } from '../../core/src/contracts/json.ts';
import type {
  CapturedArtifact,
  CollectorCapabilities,
  RequestLimits,
  SearchArgs,
  SearchProvider,
  SearchResult,
} from './types.ts';
import {
  array,
  artifact,
  CaptureFailure,
  citationURL,
  deadline,
  errorCode,
  exactKeys,
  integer,
  jsonArtifact,
  object,
  requestBudget,
  string,
  unknownUsage,
} from './common.ts';
import { requestPinned, resolvePublicAddress } from './network.ts';

export const BRAVE_API_VERSION = '2023-01-01';
export const BRAVE_CAPABILITIES: CollectorCapabilities = {
  adapter: 'brave_web_search',
  version: '1.0.0',
  surface: 'brave_web_search',
  api_revision: BRAVE_API_VERSION,
  modes: ['live'],
  locale_controls: ['country', 'search_lang'],
  observable_fields: ['ranked_web_results', 'query'],
  credential_refs: ['BRAVE_SEARCH_API_KEY'],
  retries: 0,
  provider_search_count: 'unknown',
  cost_observability: 'unknown',
  qualification: 'source_verified',
  evidence_completeness: 'bounded_wire_capture',
  capture_limits: { max_response_bytes: 16_777_216, max_citations: null },
  qualification_receipt: null,
};
export interface BraveSearchOptions extends RequestLimits {
  credential: string;
  country: string;
  searchLanguage: string;
  safeSearch: 'off' | 'moderate' | 'strict';
}
const COUNTRIES =
  'AR AU AT BE BR CA CL DK FI FR DE GR HK IN ID IT JP KR MY MX NL NZ NO CN PL PT PH RU SA ZA ES SE CH TW TR GB US ALL'.split(
    ' ',
  );
const LANGUAGES =
  'ar eu bn bg ca zh-hans zh-hant hr cs da nl en en-gb et fi fr gl de el gu he hi hu is it ja jp kn ko lv lt ms ml mr nb pl pt-br pt-pt pa ro ru sr sk sl es sv ta te th tr uk vi'.split(
    ' ',
  );

/** No arbitrary parameters/headers: Goggles, target boosts, cookies and location headers cannot enter this boundary. */
export function braveParameters(
  args: SearchArgs,
  settings: Pick<BraveSearchOptions, 'country' | 'searchLanguage' | 'safeSearch'>,
): Record<string, string> {
  exactKeys(object(args), ['query', 'count', 'offset']);
  const query = string(args.query, 1200);
  if (!query.trim() || [...query].length > 600 || query.trim().split(/\s+/u).length > 75)
    throw new CaptureFailure('invalid_search_query');
  if (
    !COUNTRIES.includes(settings.country) ||
    !LANGUAGES.includes(settings.searchLanguage) ||
    !['off', 'moderate', 'strict'].includes(settings.safeSearch)
  )
    throw new CaptureFailure('invalid_search_locale_or_safety');
  return {
    q: query,
    country: settings.country,
    search_lang: settings.searchLanguage,
    safesearch: settings.safeSearch,
    count: String(integer(args.count ?? 10, 1, 20)),
    offset: String(integer(args.offset ?? 0, 0, 9)),
    result_filter: 'web',
    spellcheck: 'false',
    text_decorations: 'false',
    extra_snippets: 'false',
    enable_rich_callback: 'false',
    operators: 'false',
    operators_fallback: 'false',
  };
}
function parseSearch(
  raw: Uint8Array,
  parameters: Record<string, string>,
): Pick<SearchResult, 'results' | 'more_results_available'> {
  const value = object(parseJSON(raw));
  const query = object(value.query);
  string(query.original, 1200);
  if (query.more_results_available != null && typeof query.more_results_available !== 'boolean')
    throw new CaptureFailure('invalid_more_results');
  const hits = value.web == null ? [] : array(object(value.web).results, 20);
  if (hits.length > Number(parameters.count)) throw new CaptureFailure('result_count_exceeded');
  return {
    results: hits.map((item, index) => {
      const hit = object(item);
      return {
        rank: Number(parameters.offset) * Number(parameters.count) + index + 1,
        page_rank: index + 1,
        url: citationURL(hit.url),
        title: string(hit.title, 16_384),
        description: hit.description == null ? null : string(hit.description, 65_536),
      };
    }),
    more_results_available:
      query.more_results_available == null ? null : (query.more_results_available as boolean),
  };
}
export function createBraveSearchProvider(options: BraveSearchOptions): SearchProvider {
  exactKeys(object(options), [
    'credential',
    'country',
    'searchLanguage',
    'safeSearch',
    'maxRequests',
    'maxResponseBytes',
    'timeoutMs',
    'reserve',
  ]);
  const reserve = requestBudget(options);
  const { credential, country, searchLanguage, safeSearch, timeoutMs, maxResponseBytes } = options;
  // Snapshot policy, not the caller's mutable object. Secret is retained only by the controller closure.
  braveParameters({ query: 'preflight' }, { country, searchLanguage, safeSearch });
  if (!credential?.trim() || /[\r\n]/.test(credential))
    throw new CaptureFailure('brave_credential_missing_or_invalid');
  return {
    id: `brave_web_search@1.0.0:${BRAVE_API_VERSION}`,
    async search(args: SearchArgs, signal?: AbortSignal): Promise<SearchResult> {
      const operation = deadline(timeoutMs, signal);
      const artifacts: CapturedArtifact[] = [];
      const result: SearchResult = {
        provider: 'brave_web_search',
        status: 'capture_error',
        results: [],
        more_results_available: null,
        parameters: {},
        captured_at: new Date().toISOString(),
        usage: unknownUsage(0, 0),
        artifacts,
        error: null,
        is_synthetic: false,
      };
      let dispatched = false;
      try {
        result.parameters = braveParameters(args, { country, searchLanguage, safeSearch });
        const url = new URL('https://api.search.brave.com/res/v1/web/search');
        url.search = new URLSearchParams(result.parameters).toString();
        artifacts.push(
          jsonArtifact(
            'tool_result',
            {
              adapter: 'brave_web_search@1.0.0',
              api_version: BRAVE_API_VERSION,
              endpoint: url.origin + url.pathname,
              parameters: result.parameters,
              reranking: 'disabled',
              target_boosts: 'disabled',
            },
            result.captured_at,
            false,
          ),
        );
        const address = await resolvePublicAddress(url, operation.signal);
        await reserve('search', operation.signal);
        dispatched = true;
        const response = await requestPinned({
          url,
          address,
          method: 'GET',
          headers: {
            'x-subscription-token': credential,
            'api-version': BRAVE_API_VERSION,
            accept: 'application/json',
          },
          maxBytes: maxResponseBytes,
          signal: operation.signal,
        });
        artifacts.push(artifact('tool_result', response.bytes, result.captured_at, false));
        artifacts.push(
          jsonArtifact(
            'tool_result',
            { status: response.status, headers: response.headers, truncated: response.truncated },
            result.captured_at,
            false,
          ),
        );
        if (response.status !== 200) {
          result.status = 'provider_error';
          result.error = `brave_http_${response.status}`;
        } else if (response.truncated) {
          result.status = 'capture_error';
          result.error = 'search_response_byte_limit';
        } else if (
          response.headers['api-version'] &&
          response.headers['api-version'] !== BRAVE_API_VERSION
        )
          throw new CaptureFailure('brave_revision_mismatch');
        else {
          Object.assign(result, parseSearch(response.bytes, result.parameters));
          result.status = 'ok';
        }
      } catch (error) {
        const code = errorCode(error);
        result.error = code;
        result.status = operation.signal.aborted
          ? 'canceled'
          : code === 'request_budget_exhausted'
            ? 'budget_exhausted'
            : 'capture_error';
      } finally {
        operation.close();
      }
      result.usage = unknownUsage(dispatched ? 1 : 0, dispatched ? 1 : 0);
      result.captured_at = new Date().toISOString();
      artifacts.push(
        jsonArtifact(
          'usage_receipt',
          {
            status: result.status,
            error: result.error,
            usage: result.usage,
            provider_internal_requests: null,
            pricing_evidence: null,
          },
          result.captured_at,
          false,
        ),
      );
      return result;
    },
  };
}
export interface SearchFixture {
  query: string;
  raw: Uint8Array;
  country?: string;
  searchLanguage?: string;
  safeSearch?: 'off' | 'moderate' | 'strict';
}
export function createFixtureSearchProvider(fixtures: readonly SearchFixture[]): SearchProvider {
  const byQuery = new Map(
    fixtures.map((fixture) => [fixture.query, { ...fixture, raw: Uint8Array.from(fixture.raw) }]),
  );
  if (byQuery.size !== fixtures.length) throw new CaptureFailure('duplicate_search_fixture');
  return {
    id: 'fixture_search@1.0.0',
    async search(args, signal) {
      if (signal?.aborted) throw new CaptureFailure('canceled');
      const fixture = byQuery.get(args.query);
      if (!fixture) throw new CaptureFailure('search_fixture_not_found');
      const parameters = braveParameters(args, {
        country: fixture.country ?? 'US',
        searchLanguage: fixture.searchLanguage ?? 'en',
        safeSearch: fixture.safeSearch ?? 'moderate',
      });
      const captured_at = '2026-11-12T00:00:00Z';
      const parsed = parseSearch(fixture.raw, parameters);
      return {
        provider: 'fixture',
        status: 'ok',
        ...parsed,
        parameters,
        captured_at,
        usage: { ...unknownUsage(0, 0), observed_total_cost: 0, estimated_total_cost: 0 },
        artifacts: [artifact('tool_result', Uint8Array.from(fixture.raw), captured_at, true)],
        error: null,
        is_synthetic: true,
      };
    },
  };
}
