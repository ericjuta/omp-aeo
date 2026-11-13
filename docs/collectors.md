# External captures and controller retrieval

The collector entrypoint is `packages/collectors/src/index.ts`. It exports manual imports, one Gemini Interactions parser, Brave Web Search, and bounded source retrieval. No collector selects experiment slots, retries a failed attempt, grades an answer, or publishes evidence. The controller owns those operations.

## Qualification and provenance

`packages/collectors/provider-pins.json` records the documented revisions, source URLs, and fixture hashes. All bundled provider responses are **synthetic contract fixtures**, not recorded live measurements. No paid request or account-backed compatibility test was made during this implementation. Tests were added but were not run by the collector implementation agent.

Official documentation was read on 2026-11-12:

- [Google Search grounding](https://aistudio.google.com/docs/google-search) specifies Interactions, inline annotations, search steps, and the revision header.
- [Interactions migration](https://aistudio.google.com/docs/interactions-breaking-changes-may-2026.md) specifies the `2026-05-20` revision and the replacement of `outputs` with `steps`.
- [Interactions REST reference](https://aistudio.google.com/api-reference/interactions-api/create-interaction.md) defines request fields, statuses, usage, and byte-indexed URL citations.
- [Brave Web Search](https://api-dashboard.search.brave.com/app/documentation/web-search/get-started) describes ranked web results.
- [Brave REST reference](https://api-dashboard.search.brave.com/api-reference/web/search/get) defines country, language, safety, count, offset, and operator controls.
- [Brave versioning](https://api-dashboard.search.brave.com/documentation/guides/versioning) documents `Api-Version: 2023-01-01`. The adapter uses that explicit pin rather than the floating default. Its acceptance by a live account remains unqualified.

A provider schema change requires a new adapter version and new fixtures. Unknown required shapes produce `capture_error`. They do not trigger another endpoint, model, or legacy parser.

## Shared return contract

```ts
interface CollectionContext {
  condition: Condition;
  experiment_id: string;
  run_id: string;
  slot_id: string;
  attempt_id: string;
  attempt_index: number;
  started_at: string;
}
interface CapturedArtifact {
  receipt: ArtifactReceipt;
  bytes: Uint8Array;
}
interface CollectionResult {
  observation: Observation;
  artifacts: CapturedArtifact[];
  sources: SourceReceipt[];
  limitations: string[];
  source_digest: string;
}
```

Store every artifact at `receipt.path` under the private run root before committing an observation. Each receipt binds its original bytes by SHA-256. Its ID also binds capture time, kind, media type, and provenance. Reuse identical content paths without overwriting different bytes. Do not expose the private run root through a web server.

Citations refer to `SourceReceipt` records. These start as pointers with `capture_status=not_captured`, null snapshots, and `public_export_eligible=false`. The provider redirect URL is not replaced with a guessed publisher URL. A later fetch returns both original and final URLs. Keep that mapping in its receipt when attaching source bytes. Support grading must abstain when source evidence is insufficient.

The controller must record a disposition for every planned slot, including errors and budget refusals. This package cannot invent or close a slot.

`manualCapabilities(surface)`, `GEMINI_CAPABILITIES`, `BRAVE_CAPABILITIES`, and `FETCH_CAPABILITIES` declare identity, revisions, modes, credentials, observability, retries, and capture ceilings. Qualification receipts are null. Source inspection and unexecuted fixtures do not establish runtime qualification.

## Manual import

```ts
importManualCapture({
  raw,          // original UTF-8 JSON bytes
  context,
  importedAt,   // controller import timestamp, not the original capture time
  attachments,  // optional CapturedArtifact[] already supplied by the operator
  existing,     // optional ReadonlyMap<raw SHA-256, CollectionResult>
}): CollectionResult
```

Use adapter `manual_capture`, version `1.0.0`, lane `external_observation`, and retrieval mode `manual_capture`. Actual captures use mode `manual`. Synthetic tests use mode `fixture`. Allowed surfaces are `gemini_consumer`, `google_ai_mode`, `google_ai_overview`, `chatgpt_consumer`, `claude_consumer`, `perplexity_consumer`, and `microsoft_copilot_consumer`. An API label is not a manual consumer surface.

The JSON shape is closed:

```json
{
  "schema_version": "intent-lab.manual.v1",
  "surface": "gemini_consumer",
  "query": "The exact original query",
  "answer": "The original answer text",
  "citations": [],
  "captured_at": "2026-11-12T00:00:00Z",
  "locale": "en-US",
  "authenticated": null,
  "personalization": null,
  "model": null,
  "feature_present": true,
  "capture_complete": true,
  "artifact_refs": []
}
```

Each citation has `url`, `span_start`, `span_end`, and `offset_unit`. Supported units are `unicode_codepoint`, `utf8_byte`, and `utf16_codeunit`. Spans must be nonempty and end on character boundaries. The importer preserves original text, URLs, attachments, and offsets.

A complete no-feature capture has `feature_present=false`, `answer=null`, and no citations. It becomes `valid_no_feature`. Missing capture time or locale, missing attachments, missing answer text, or a declared partial capture produces `capture_error`. Unknown authentication, personalization, and model details remain explicit limitations. They are not invented from the condition.

Populate `existing` from the controller's private import ledger before each import. The same raw digest returns its original result without a new observation. A repeated capture cannot populate another slot or experiment. Different capture times produce different source digests. The controller must serialize ledger admission to prevent concurrent duplicate imports.

Known locale or model values must agree with the frozen condition. Raw manual JSON has a 4 MiB admission limit. Referenced attachments have a combined 16 MiB limit. Receipts, content hashes, provenance, and relative paths are validated before attachments enter the return value. The controller must still prevent symlink traversal when writing into its private run root.

Corrections require both `supersedes_digest` and `correction_reason`. Keep the previous bytes and record intact. The controller verifies that the superseded digest belongs to the same project. Parsing failures retain the original raw input and a capture-error observation.

`manualDisplay(result)` returns HTML-escaped display text plus the original source digest, original answer digest, display digest, and transform version. It does not change the evidence. Do not apply original citation offsets to the escaped text. This display mapping is not authorization to publish private content.

## Gemini Interactions

The only supported request shape is:

- Endpoint: `POST https://generativelanguage.googleapis.com/v1beta/interactions`
- Header: `Api-Revision: 2026-05-20`
- Model: `gemini-3.8-flash`
- Tool: `google_search`
- Fresh text input, `store=false`, `stream=false`, bounded `generation_config.max_output_tokens`
- No prior interaction ID, SDK retries, polling, hidden fallback, or continuation request

Use surface `gemini_api`, adapter `gemini_interactions`, version `1.0.0`, provider `google`, and retrieval mode `provider_grounding`. The condition must bind `settings.api_revision` and `settings.max_output_tokens`. The lane is `external_observation`.

```ts
collectGemini({
  context,
  prompt,
  credential,                 // controller-held value, never a project-file secret
  authorizationRef,
  maxOutputTokens,             // 1..8192 and equal to the frozen condition value
  allowUnknownSearchCost,      // must be true to permit dispatch
  limits,
  signal,
}): Promise<CollectionResult>

replayGemini({
  context, raw, httpStatus, apiRevision, finishedAt,
}): CollectionResult
```

`geminiPreflight(condition, credential?)` returns `{ready, blockers}` without network access. Missing credentials leave the manual and fixture routes available. Replay requires mode `fixture` and always marks its observation synthetic. A direct API result cannot populate `gemini_consumer` or `google_ai_mode`.

The parser accepts `steps`, `model_output`, text content, `url_citation`, thoughts, and Google Search call/result steps. It preserves unknown fields in raw bytes. It rejects unknown step/content/annotation types and mismatched call IDs. Refusal text is an observed answer, not a transport outage. Empty completed output is a capture error. HTTP 401/429/5xx and failed interactions remain provider errors. An incomplete interaction is task-budget exhaustion, never a discovery miss.

The REST reference explicitly defines citation offsets in **bytes**. The guide also contains language-native slicing examples that do not distinguish Unicode units. This adapter follows the reference and validates UTF-8 boundaries. It concatenates text blocks without invented separators and rebases each annotation by prior UTF-8 byte length. Fixtures cover emoji, accented text, non-Latin text, and malformed offsets.

Raw search steps, queries, results, suggestions, errors, and usage remain private artifacts. Visible search steps and query counts are recorded separately. They are not an invoice-grade count of internal provider requests. Search suggestions are retained, not executed or displayed. A hosted display integration must satisfy Google's current display and licensing requirements separately.

The adapter has no provider locale control. A condition's locale does not establish the provider's internal search locale. Missing reported model or usage remains unknown.

## Request and cost control

`RequestLimits` contains:

```ts
{
  maxRequests: number; // local dispatch ceiling
  maxResponseBytes: number; // 1..16 MiB per response
  timeoutMs: number; // 1..300000 ms per operation, including DNS and redirects
  reserve: (kind: 'subject' | 'search' | 'fetch') => boolean | (Promise<boolean>);
}
```

The controller must atomically reserve campaign allowance before returning `true`. A false result prevents dispatch. Search and fetch instances maintain their own cumulative request ceiling. Each redirect needs another reservation. Concurrent calls cannot race past the local ceiling. A Gemini call makes at most one subject dispatch, while the controller bounds all calls across attempts.

All adapters use zero automatic retries. Network bodies and headers are bounded. Deadline or caller cancellation stops active requests. Late DNS completion cannot create a socket after cancellation.

`provider_requests` counts client dispatch attempts, not hidden provider work. Gemini `search_requests` remains null, even when visible search steps are present. Live observed and estimated costs remain null without pricing receipts. No free quota or invoice ceiling is claimed. `allowUnknownSearchCost=true` explicitly accepts this remaining provider exposure. Output tokens and local HTTP limits do not bound the provider's internal search count or monetary bill.

## Neutral Brave Web Search

```ts
createBraveSearchProvider({
  credential, country, searchLanguage, safeSearch,
  maxRequests, maxResponseBytes, timeoutMs, reserve,
}): SearchProvider

provider.search({ query, count?, offset? }, signal?): Promise<SearchResult>
createFixtureSearchProvider(fixtures): SearchProvider
```

The provider owns the credential in a controller-only closure. Subjects receive only query, count, and offset. The request has no Goggles, reranking, target-domain inputs, custom headers, location headers, cookies, or target boosts. Closed argument validation rejects extra fields. Search operators, spellcheck, rich callbacks, and extra snippets are explicitly disabled. Query text is not rewritten to promote a target.

Country, search language, safe search, count, offset, and returned rank remain in receipts. `rank` is the page-offset position and `page_rank` is the position in the returned page. Results remain in provider order. `count` is 1..20. `offset` is a page number from 0..9. Queries are limited to 600 Unicode codepoints and 75 words. No automatic pagination occurs.

The provider uses only the documented Web Search endpoint. It does not invoke LLM Context, local POI, summarizer, or rich-result endpoints. Raw response bytes preserve future fields. A URL in a search result is untrusted and does not grant fetch permission.

Fixture search uses the same `SearchProvider` interface without credentials or network. It always returns `provider=fixture` and `is_synthetic=true`. Do not install it into a live worker condition.

## Keyless Exa public MCP

Set the frozen OMP condition's `settings.search_provider` to `exa_public_mcp`. The controller uses `https://mcp.exa.ai/mcp?tools=web_search_exa`, the keyless public route used by pinned OMP. No Exa API key or Brave key is needed. The exact endpoint must appear in the authorization receipt.

This route is rate-limited and has no paid API fallback or retries. It preserves bounded JSON/SSE response bytes and provider-ordered results. Counts are 1–10; nonzero offsets are rejected. Locale and safe-search controls are unavailable, not inherited from Brave. Search billing remains unknown in receipts rather than an invented invoice-grade zero. Inference still requires separate credentials and a frozen spend cap. Source retrieval retains the same public-address checks and isolated worker boundary.

## Secure source fetch

```ts
createSecureFetcher({ ...limits, maxRedirects?: number }): SecureFetcher
fetcher.fetch({ url }, signal?): Promise<FetchResult>
```

`FetchResult` contains original/final URL, status, HTTP status, bounded text, content SHA-256, capture time, content type, truncation, redirect hops, usage, and raw artifacts. Success status is `ok`. Denial, HTTP error, unsupported encoding, truncation, cancellation, capture failure, and budget refusal remain distinct. Map non-`ok` tool results to an explicit host-tool error.

The fetcher accepts only HTTP/HTTPS on their standard ports. It rejects URL credentials, local hostnames, private addresses, loopback, link-local, CGNAT, multicast, documentation ranges, IPv4-mapped IPv6, and transition ranges. IPv6 admission is conservative public unicast only. It checks **all** DNS answers before choosing one.

Each socket connects to the selected numeric IP, not the original DNS name. HTTP Host and TLS SNI still identify the original host. TLS verifies that original identity. No second hostname lookup occurs at connection time. Every redirect repeats URL and DNS checks. There is no connection pool, ambient proxy, cookie jar, automatic decompression, script execution, or browser session.

Content bytes are capped before decoding. Unsupported compression and character sets produce an explicit result. UTF-8 truncation does not invent a replacement character or claim a complete capture. HTML remains untrusted source text and is never executed.

The test-only transport fixture explicitly binds loopback and bypasses the public URL entrypoint. Production `createSecureFetcher` has no option to enable private addresses or replace its transport.

## Integration checks for the parent

After all slices settle, run the collector tests as part of the parent's single verification pass:

```sh
bun test packages/collectors/test
```

The fixtures cover manual idempotency and missing context, no-feature captures, consumer/API label rejection, HTTP denials, empty outputs, refusal text, revision drift, Unicode offsets, ranked search, DNS rebinding, redirects, private networks, cancellation, and request limits. A loopback-only socket test checks numeric-address connection pinning and byte limits. These tests do not require account credentials or paid traffic.
