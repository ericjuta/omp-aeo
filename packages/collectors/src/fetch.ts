import { sha256 } from '../../core/src/contracts/json.ts';
import type {
  CollectorCapabilities,
  FetchArgs,
  FetchResult,
  RequestLimits,
  SecureFetcher,
} from './types.ts';
import {
  artifact,
  CaptureFailure,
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
import {
  publicURL,
  requestPinned,
  resolvePublicAddress,
  systemResolver,
  type Resolver,
  type Transport,
} from './network.ts';

export const FETCH_CAPABILITIES: CollectorCapabilities = {
  adapter: 'secure_fetch',
  version: '1.0.0',
  surface: 'public_document',
  api_revision: null,
  modes: ['live'],
  locale_controls: [],
  observable_fields: ['http_status', 'original_url', 'final_url', 'bounded_bytes', 'redirect_hops'],
  credential_refs: [],
  retries: 0,
  provider_search_count: 'unknown',
  cost_observability: 'unknown',
  qualification: 'source_verified',
  evidence_completeness: 'bounded_wire_capture',
  capture_limits: { max_response_bytes: 16_777_216, max_citations: null },
  qualification_receipt: null,
};
export interface SecureFetcherOptions extends RequestLimits {
  maxRedirects?: number;
}
export function createSecureFetcher(options: SecureFetcherOptions): SecureFetcher {
  return fetcherWithNetwork(options, systemResolver, requestPinned);
}
/** Internal deterministic test seam. Not exported from the collector entrypoint; never a permissive network policy. */
export function fetcherWithNetwork(
  options: SecureFetcherOptions,
  resolve: Resolver,
  transport: Transport,
): SecureFetcher {
  const reserve = requestBudget(options);
  const maxRedirects = integer(options.maxRedirects ?? 5, 0, 10);
  const { timeoutMs, maxResponseBytes } = options;
  return {
    async fetch(args: FetchArgs, signal?: AbortSignal): Promise<FetchResult> {
      const operation = deadline(timeoutMs, signal);
      const result: FetchResult = {
        original_url: args.url,
        final_url: null,
        http_status: null,
        status: 'capture_error',
        text: '',
        content_sha256: null,
        captured_at: new Date().toISOString(),
        content_type: null,
        truncated: false,
        hops: [],
        usage: unknownUsage(0, 0),
        artifacts: [],
        error: null,
        is_synthetic: false,
      };
      let requests = 0;
      try {
        exactKeys(object(args), ['url']);
        let url = publicURL(string(args.url, 8192));
        const visited = new Set<string>();
        for (let redirects = 0; ; redirects++) {
          if (visited.has(url.href)) throw new CaptureFailure('redirect_loop');
          visited.add(url.href);
          const address = await resolvePublicAddress(url, operation.signal, resolve);
          await reserve('fetch', operation.signal);
          requests++;
          const response = await transport({
            url,
            address,
            method: 'GET',
            headers: {
              accept: 'text/html,text/plain,application/json,application/xhtml+xml',
              'user-agent': 'IntentLab/1.0 (bounded source capture)',
            },
            maxBytes: maxResponseBytes,
            signal: operation.signal,
          });
          result.final_url = url.href;
          result.http_status = response.status;
          result.content_type = response.headers['content-type'] ?? null;
          result.hops.push({
            url: url.href,
            address: address.address,
            status: response.status,
            location: response.headers.location ?? null,
          });
          if ([301, 302, 303, 307, 308].includes(response.status)) {
            if (redirects >= maxRedirects) throw new CaptureFailure('redirect_limit');
            if (!response.headers.location) throw new CaptureFailure('redirect_without_location');
            url = publicURL(new URL(response.headers.location, url).href);
            continue;
          }
          result.truncated = response.truncated;
          result.content_sha256 = sha256(response.bytes);
          result.artifacts.push(
            artifact(
              'tool_result',
              response.bytes,
              result.captured_at,
              false,
              result.content_type ?? 'application/octet-stream',
            ),
          );
          const type = result.content_type?.split(';')[0].trim().toLowerCase() ?? '';
          if (response.status < 200 || response.status >= 300) {
            result.status =
              response.status === 401 || response.status === 403 ? 'denied' : 'http_error';
            result.error = `http_${response.status}`;
          } else if (
            ![
              'text/html',
              'text/plain',
              'text/markdown',
              'application/json',
              'application/xhtml+xml',
              'text/xml',
              'application/xml',
            ].includes(type) ||
            (response.headers['content-encoding'] &&
              response.headers['content-encoding'] !== 'identity') ||
            /charset\s*=\s*["']?(?!utf-8(?:["';\s]|$)|us-ascii(?:["';\s]|$))[^;\s]+/i.test(
              result.content_type ?? '',
            )
          ) {
            result.status = 'unsupported_content';
            result.error = 'unsupported_content_encoding_or_type';
          } else {
            // stream:true drops an incomplete final codepoint only for an explicitly truncated capture.
            result.text = new TextDecoder('utf-8', { fatal: true }).decode(response.bytes, {
              stream: response.truncated,
            });
            result.status = response.truncated ? 'truncated' : 'ok';
          }
          break;
        }
      } catch (error) {
        const code = errorCode(error);
        result.error = code;
        result.status =
          code === 'request_budget_exhausted'
            ? 'budget_exhausted'
            : operation.signal.aborted
              ? 'canceled'
              : [
                    'unsafe_url',
                    'unsafe_host',
                    'non_public_address',
                    'non_public_dns_answer',
                  ].includes(code)
                ? 'denied'
                : 'capture_error';
      } finally {
        operation.close();
      }
      result.usage = unknownUsage(requests, 0);
      result.captured_at = new Date().toISOString();
      result.artifacts.push(
        jsonArtifact(
          'tool_result',
          {
            adapter: 'secure_fetch@1.0.0',
            original_url: result.original_url,
            final_url: result.final_url,
            http_status: result.http_status,
            status: result.status,
            content_sha256: result.content_sha256,
            content_type: result.content_type,
            truncated: result.truncated,
            hops: result.hops,
            usage: result.usage,
            error: result.error,
            captured_at: result.captured_at,
          },
          result.captured_at,
          false,
        ),
      );
      return result;
    },
  };
}
