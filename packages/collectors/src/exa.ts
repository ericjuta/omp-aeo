import { parseJSON } from "../../core/src/contracts/json.ts";
import type { RequestLimits, SearchProvider, SearchResult } from "./types.ts";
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
} from "./common.ts";
import { requestPinned, resolvePublicAddress } from "./network.ts";

export const EXA_MCP_ENDPOINT = "https://mcp.exa.ai/mcp?tools=web_search_exa";

/** Public MCP only: no API key, redirects, automatic retries or paid API fallback. */
export function createExaSearchProvider(
  options: RequestLimits,
): SearchProvider {
  const reserve = requestBudget(options);
  const { timeoutMs, maxResponseBytes } = options;
  return {
    id: "exa_public_mcp@1.0.0",
    async search(args, signal): Promise<SearchResult> {
      const operation = deadline(timeoutMs, signal);
      const result: SearchResult = {
        provider: "exa_public_mcp",
        status: "capture_error",
        results: [],
        more_results_available: null,
        parameters: {},
        captured_at: new Date().toISOString(),
        usage: unknownUsage(0, 0),
        artifacts: [],
        error: null,
        is_synthetic: false,
      };
      let dispatched = false;
      try {
        exactKeys(object(args), ["query", "count", "offset"]);
        const query = string(args.query, 1200);
        if (!query.trim()) throw new CaptureFailure("invalid_search_query");
        if ((args.offset ?? 0) !== 0)
          throw new CaptureFailure("exa_pagination_unsupported");
        const count = integer(args.count ?? 5, 1, 10);
        result.parameters = { query, numResults: String(count), type: "auto" };
        const body = new TextEncoder().encode(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: {
              name: "web_search_exa",
              arguments: { query, numResults: count, type: "auto" },
            },
          }),
        );
        result.artifacts.push(
          artifact("tool_result", body, result.captured_at, false),
        );
        const url = new URL(EXA_MCP_ENDPOINT);
        const address = await resolvePublicAddress(url, operation.signal);
        await reserve("search", operation.signal);
        dispatched = true;
        const response = await requestPinned({
          url,
          address,
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body,
          maxBytes: maxResponseBytes,
          signal: operation.signal,
        });
        result.artifacts.push(
          artifact(
            "tool_result",
            response.bytes,
            result.captured_at,
            false,
            response.headers["content-type"] ?? "application/octet-stream",
          ),
        );
        result.artifacts.push(
          jsonArtifact(
            "tool_result",
            {
              status: response.status,
              headers: response.headers,
              truncated: response.truncated,
            },
            result.captured_at,
            false,
          ),
        );
        if (response.status !== 200) {
          result.status = "provider_error";
          result.error = `exa_http_${response.status}`;
        } else {
          if (response.truncated)
            throw new CaptureFailure("search_response_byte_limit");
          const wire = new TextDecoder("utf-8", { fatal: true }).decode(
            response.bytes,
          );
          const messages = wire.trimStart().startsWith("{")
            ? [wire]
            : wire
                .split(/\r?\n\r?\n/)
                .map((block) =>
                  block
                    .split(/\r?\n/)
                    .filter((line) => line.startsWith("data:"))
                    .map((line) => line.slice(5).trimStart())
                    .join("\n"),
                )
                .filter(Boolean);
          const envelopes = messages
            .map((text) => object(parseJSON(text)))
            .filter((value) => value.id === 1);
          if (envelopes.length !== 1)
            throw new CaptureFailure("exa_rpc_response_mismatch");
          const envelope = envelopes[0];
          if (envelope.error) throw new CaptureFailure("exa_rpc_error");
          const payload = object(envelope.result);
          if (payload.isError === true)
            throw new CaptureFailure("exa_tool_error");
          const text = array(payload.content, 100)
            .map((part) => {
              const item = object(part);
              if (item.type !== "text")
                throw new CaptureFailure("exa_content_type");
              return string(item.text, maxResponseBytes);
            })
            .join("\n");
          const sections = text
            .split(/(?=^Title: )/m)
            .filter((section) => section.startsWith("Title: "));
          if (!sections.length)
            throw new CaptureFailure("exa_unrecognized_results");
          if (sections.length > count)
            throw new CaptureFailure("result_count_exceeded");
          result.results = sections.map((section, index) => {
            const title = /^Title: (.+)$/m.exec(section)?.[1];
            const url = /^URL: (.+)$/m.exec(section)?.[1];
            return {
              rank: index + 1,
              page_rank: index + 1,
              title: string(title, 16384),
              url: citationURL(url),
              description: section.slice(0, 65536),
            };
          });
          result.status = "ok";
        }
      } catch (error) {
        result.error = errorCode(error);
        result.status = operation.signal.aborted
          ? "canceled"
          : result.error === "request_budget_exhausted"
            ? "budget_exhausted"
            : "capture_error";
      } finally {
        operation.close();
      }
      result.usage = unknownUsage(dispatched ? 1 : 0, dispatched ? 1 : 0);
      result.artifacts.push(
        jsonArtifact(
          "usage_receipt",
          {
            usage: result.usage,
            access: "keyless_public_mcp",
            paid_fallback: false,
          },
          result.captured_at,
          false,
        ),
      );
      return result;
    },
  };
}
