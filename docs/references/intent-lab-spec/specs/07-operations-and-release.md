# Operations, compatibility, and public release

## Release shape

The proposed public repository is a source-checkout Bun/TypeScript CLI with an OMP operator skill and portable JSON contracts. Use `intent-lab` as a working name until a maintainer checks repository/package availability. Recommend Apache-2.0 for the implementation to align with selected upstream material; preserve each extracted file's actual license and attribution. The maintainer identifies the copyright owner before publishing. This handoff does not publish or relicense an existing repository.

Default CI uses synthetic fixtures and no account credentials. Public examples cover developer documentation, a local service, and an individual portfolio. A future Gina example can be contributed through the same extension points; generic core must not acquire financial assumptions to support it.

## Adapter boundary

Each adapter declares an ID/version, measured surface, supported modes, required credential references, observable fields, retry behavior, cost observability, capture limits, and qualification receipt. Core owns validation, journal, sample allocation, and report semantics. An adapter cannot invent a slot, change the retry policy, select a favorable result, or hide unknown fields.

The first controlled live retrieval provider should be **Brave Web Search**, behind a `SearchProvider` interface. Retain its raw ranked results and query parameters, then use a separate bounded fetcher for source evidence. Record country, search language, safe-search, count, offset, and returned rank. Disable custom Goggles/reranking and target-domain boosts for the cold baseline. Keep provider identity visible; results reflect this retrieval provider. [Official API guide](https://api-dashboard.search.brave.com/app/documentation/web-search/get-started)

The provider's agent-oriented LLM Context endpoint may be evaluated as a later separate condition. The initial Web Search choice provides an inspectable result-list boundary. No paid plan, price, or free quota is assumed. The fixture provider has the same interface and performs no network access.

`fetch_url` returns original/final URL, response status, bounded text, content digest, capture time, content type, and truncation/capture status. It does not execute page scripts or forward the operator's cookies. The controller fetcher rejects private/link-local/loopback addresses and rechecks DNS/redirect targets to prevent untrusted search results from reaching internal services. The loopback fake provider used in tests is a separate, explicit test network policy. External sources are untrusted data and cannot change task instructions or request secrets.

## Compatibility and upgrades

Qualify OMP 18.18.9 at its exact source/executable/image identity as described in [the worker spec](03-omp-worker.md). Read-only source inspection is not qualification. Record a compatibility matrix for OS/architecture, runtime, protocol, and provider shape. An unqualified binary fails live preflight or requires an explicitly labelled experimental condition; do not silently run it as a supported pin.

Upgrade in an isolated PR: preserve old fixtures, capture new protocol/provider fixtures, run fault and actual-process tests, explain changed defaults, and assign a new configuration identity. The release can continue to support older qualified pins separately.

Schema versions are explicit. Patch display changes do not rewrite records; breaking contract changes require a new schema version plus an immutable migration result and lineage. External API revisions and consumer surface changes are adapter events, not silent parser relaxations.

## Cost and access

Keep credentials in environment/OS secret storage and only reference them in project files. `doctor` checks presence and compatibility without displaying values. A missing key must offer the fixture/manual route rather than force setup.

Use controller-owned reservations before concurrent work, defaulting to concurrency one. Account for subject, search, fetch, and judge work separately. Provider-side caps and measured upper bounds can strengthen monetary enforcement; a local estimated cap must state its possible in-flight exposure. Do not let a helpful wizard silently start more models, a wider corpus, model-based grading, or recurring monitoring.

## Private evidence and export

User projects and raw run material are private local state. Store only the conversation values necessary to resume; full operator transcripts are optional. Page snapshots and prompts may contain private or third-party material, so the exporter starts from an allowlist. It can include aggregate counts, configuration metadata, limited approved examples, source URLs/digests, and explicitly selected redacted receipts.

Review the concrete export manifest. Honor existing authorization for that exact export scope; ask only where the intended audience/content expands beyond it. Secret-pattern scanning supplements field selection and inspection. It does not prove that arbitrary free text is safe to publish. Publication is not automatically triggered by the wizard or a successful report.

Record source-bound publication IDs, superseding corrections, withdrawal status, and reasons. Never rewrite a historical public result as if it was the original. If a private source must be removed, remove the content under the applicable process and retain only non-sensitive integrity metadata that is appropriate to keep; a hash is not a universal reason to retain personal data.

## Maintainer operations

The repository needs a concise contribution guide, issue templates for adapter regressions and evidence discrepancies, source-notice inventory, dependency update process, and vulnerability reporting instructions. Reuse existing hosting only after the maintainer chooses it; the toolkit itself needs no server.

A hosted dashboard, tenant accounts, scheduled workers, analytics integration, or automatic content editing can be later adapters/projects. Do not burden the first release with their operational responsibilities.

## Release gates

1. Fresh checkout can build and run the synthetic demo without private accounts.
2. Wizard works for three domains and brandless research, resumes correctly, and never claims the demo measured live visibility.
3. Coverage, evidence identity, failed envelopes, and public-export negatives fail correctly.
4. Exact OMP qualification receipt exists for every supported live pin.
5. Semantic claims have a reviewed calibration set and visible limitations; otherwise release deterministic/provisional grading with that status.
6. Manual captures and the optional direct API collector retain distinct identities and actual evidence.
7. Source attribution, license text, modification notices, and dependency licenses are present.
8. Public name, owner, destination, and any registry publishing are resolved before publication.

Source-checkout documentation can be complete even if provider credentials, a live campaign, or public package registration remain unconfigured. The README must say exactly which capabilities have been implemented and qualified at release time.
