# Extract a small, independent evaluation foundation

**Status:** proposed implementation specification. This handoff contains no copied executable source from `askgina/plugins`. Source inspection was performed on 11 November 2026 at public HEAD `d42106bc4d2c23a5eb69bc44b473c255de04d2df`.

## Decision

Build `intent-lab` as an independent Bun/TypeScript repository with `packages/core`, `packages/cli`, `packages/omp`, and `packages/collectors`. Selectively copy or adapt proven primitives **together with the tests that explain their behavior**. Do not add a runtime dependency on `@askgina/evals`.

That package depends on three Gina workspace packages, Effect 4 RC, the AI SDK harness/ACP stack, several provider adapters, and domain-specific contracts. Importing it as a library would make generic projects inherit a large compatibility and product surface. Source extraction costs more initially but gives the new project a smaller, explicit contract. Use JSON Schema 2020-12 as the stable interchange boundary; TypeScript types are derived or mechanically checked against it. Effect is optional only if a later decision demonstrates a concrete lifecycle benefit beyond the maintenance cost. [Package manifest](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/package.json)

The first extraction is a narrow seam: bounded JSON, hashing, lifecycle evidence, transcript handling and deterministic replay. Discovery grading and the OMP RPC adapter are new work. No Gina identity, financial tool, private API or production dataset belongs in core.

## Source treatment matrix

Paths in this table are relative to the pinned upstream repository. Destination paths are proposed `intent-lab` paths.

| Treatment | Upstream source | Proposed destination and change |
|---|---|---|
| Copy with a small adaptation | `packages/evals/src/canonical-json.ts` | `packages/core/src/evidence/digest.ts`. Retain sorted object keys, ordered arrays and SHA-256 helpers; validate bounded JSON first. Name/version this serializer explicitly; do not call it RFC 8785/JCS. |
| Adapt | `packages/evals/src/omp-transcript.ts` | `packages/core/src/evidence/transcript.ts`. Preserve split-secret redaction, cloned values, byte/message/depth bounds, explicit truncation and immutable sealing; replace Effect schemas and product-specific sanitizer dependencies. |
| Adapt | `packages/evals/src/trial-journal.ts` | `packages/core/src/evidence/journal.ts`. Preserve exclusive creation, private file modes, append-only lifecycle and source binding. Replace Gina URLs, catalog identity, fixed 64-case/5-repetition limits and OpenRouter-specific budget fields with declared campaign/slot/attempt records. |
| Adapt | `load-observations.ts`, `replay.ts`, `public-attempts.ts` under `packages/evals/src/` | `packages/core/src/replay/`. Preserve identity checks, duplicate rejection, coverage accounting and replay without inference calls. Introduce generic statuses and independently declared expected slots. |
| Adapt selectively | `configuration.ts`, `profile-identity.ts`, `provider-evidence.ts` under `packages/evals/src/` | `packages/core/src/evidence/runtime-receipt.ts`. Retain requested versus observed identity, hashes and explicit unknowns. Remove fixed Gina skill/server values, OpenRouter-only authentication and fixed dependency tuples. |
| Adapt later | `public-results.ts`, `publication.ts` under `packages/evals/src/`; `packages/contracts/src/eval-results.ts` | `packages/core/src/publication/`. Preserve exact-byte bindings, independently supplied provenance, immutable revisions, withdrawal notices and withheld detail. Replace domain enums and presentation fields. |
| Adapt selectively | `packages/evals/src/sanitize.ts` | `packages/core/src/evidence/redact.ts`. Retain useful credential detection; remove hardcoded synthetic prompt exceptions. Public output uses an allowlisted projection and explicit export choice. |
| Adapt policy | `packages/evals/src/execution/retry.ts` | `packages/core/src/campaign/retry.ts`. Preserve the prohibition on rerunning graded failures to select a better answer. Every attempted retry must have its own identity and remain visible. |
| New implementation | `packages/evals/src/omp-harness.ts` as reference | `packages/omp/src/`. Implement the separately qualified OMP RPC contract. The upstream adapter uses ACP and is strongly tied to Gina; renaming it would leave the wrong lifecycle and tool assumptions. |
| New implementation | `packages/evals/src/local-harness-sandbox.ts` as reference | Worker launch and teardown inside `packages/omp`. Borrow cleanup lessons, not a claimed isolation boundary. Disposable directories do not confine filesystem or network access. |
| New contracts/grader | `contracts.ts`, `grading.ts`, `live.ts`, `runner.ts` under `packages/evals/src/` | Generic campaign, observation, evidence, judgment and recipe contracts. Current plugin routing grades do not measure answer support or discovery usefulness. |
| New configurable gate | `tools/docs/check.mjs` | Content adapter in `packages/core`. Reuse inventory/link/check patterns; omit Mintlify/Gina navigation, naming, domain and catalog policies. |
| Adapt with correction | `tools/docs/sweep/compare.mjs`, `rubric.json`, `compare.test.mjs` | Generic content sweep comparison. Validate the exact expected page set, page digests, rubric identity and verdict schema before quality comparison. A generic rubric requires a new version. |
| Leave upstream | Plugin packages, market tools, corpora, OAuth endpoints, result archives, branding, marketplace manifests and dashboard | Optional product examples may be added separately using public or synthetic evidence. They cannot become core dependencies or default discovery hints. |

The full upstream evidence path is visible in the [eval README](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/README.md). File names in the matrix are extraction candidates, not an assertion that the entire files are reusable.

## Behaviors worth preserving

The transcript tests are unusually useful: they cover secrets split across streaming deltas, interrupted secret prefixes, UTF-8 caps, oversized nested JSON, output sealing, and late caller mutations. Port these cases with the transcript implementation, then add RPC event fixtures. A redacted or truncated transcript is not complete original evidence; retain that distinction in the receipt. [Transcript implementation](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/omp-transcript.ts) · [Transcript tests](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/__tests__/omp-transcript.test.ts)

For journals, carry duplicate dispatch, out-of-manifest identity, interrupted append/bind, output conflicts, and report/transcript mismatch cases. Extend them so every declared slot has an explicit terminal disposition, including not started and interrupted. Preserve raw attempts; changing which attempts enter a report must be a visible policy decision. [Journal implementation](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/trial-journal.ts)

Publication tests should preserve independent provenance checks, revision preconditions, immutable snapshots, withdrawals and explicitly withheld fields. Hashes establish byte identity; they do not establish that the declared runtime actually ran or authorize publication. [Publication implementation](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/publication.ts)

## Correct the content-sweep defect during extraction

The upstream comparator was executed locally against its committed baseline. Supplying only the six `self_serve` verdicts out of 68 baseline pages returned `failures: []`. It compares quality counts without establishing complete coverage. This reproduction is concrete evidence for a required new invariant, not a theoretical concern. [Comparator](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/tools/docs/sweep/compare.mjs)

The replacement must reject missing, extra and duplicate page identities; absent statuses; invalid numerical values; changed page digests; and mismatched rubric versions. A declared page with a judge error remains an explicit result and prevents a complete valid sweep. Since the current comparator reads headings from the checkout, the new implementation must bind those checks to the same captured source revision as the semantic judgment. A historical baseline without page digest receipts remains legacy evidence; do not backfill and label reconstructed receipts as contemporaneous observations.

## OMP boundary

The inherited adapter qualifies OMP 18.1.17 over ACP, stages Gina skills, and accepts Gina's fixed read-tool catalog. Its README documents hidden provider retries and provider-error ambiguity. Its local sandbox explicitly provides no confinement. These are reasons to extract the execution discipline while implementing a new worker. [Adapter](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/omp-harness.ts) · [Sandbox](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/local-harness-sandbox.ts)

OMP 18.18.9 is the candidate for this specification, subject to separate binary and protocol qualification. Foundation work must not claim that version is qualified. Cold discovery receives neutral tools and a fresh profile; the wizard's project knowledge stays outside the measured subject.

## Provenance and release boundaries

Root and eval/contracts package license files are Apache-2.0. The tracked source tree contained no root/package `NOTICE` file. Preserve the applicable license text, existing notices, exact source commit/path and modification notices when copying code. Record each extraction in `upstream/extractions.json`: source repository, commit, path, source digest, destination, treatment, adaptation summary, and retained test paths. Recheck selected files at extraction time; this finding is not a blanket audit of dependencies or image assets. [Upstream license](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/LICENSE)

Use Apache-2.0 as the proposed public repository license and `THIRD_PARTY_NOTICES.md` for the extraction map. Keep citations to upstream even when implementations change substantially. No source code is lifted, new repository published, registry package released, or personal skill installed by this specification.

## Acceptance

The extraction is complete when core works with two unrelated synthetic project packs, imports no `@askgina/*` package, contains no product-specific server/catalog assumptions, and retains the chosen lifecycle/redaction/replay behavior under meaningful failure tests. Bun commands run offline in CI; no provider key, private API, native personal profile or live content fetch is required. Upstream changes become deliberate source-review decisions rather than automatic updates.
