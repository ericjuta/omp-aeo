# Implementation and acceptance log

## Scope and authority

Imported `intent-lab-wayfinder-execplans.zip` into `docs/references/intent-lab-spec/`. All manifest entries passed SHA-256 verification; commit `50d62ab` preserves the 66-file archive. The archive remains unchanged. This log records implementation progress instead of rewriting the source specification's original unchecked plans.

The initial implementation authorized autonomous work and local commits, but not paid inference or publication. Later scoped live authorizations and private repository pushes are recorded below. They do not authorize a public release, production mutation, messages to third parties, or personal skill installation.

## OMP-native semantic judging (2026-11-13)

Added `judge prepare|inspect|finish|replay` and `tools/omp-judge.py`. The bridge uses OMP's native `judge_batch` role and host credential routing, not a hard-coded Clef/Clairic client. Plans bind the base seal, exact selected evidence, independent rubric, questions and separate state-count authorization. Exclusive dispatch markers prevent repeat submission. Results produce a sealed successor grade set without changing the original experiment or report.

Verification: `bun run check` passed. `bun test` passed 182 tests, skipped one optional runtime test, and failed none. The full offline CLI/Python bridge smoke produced two model-graded synthetic answers and two deterministic non-answer grades. Finish and replay matched report digest `0bc1767197495faca582203a49d488f8a1f4e420e49132c260253339765f8edb`. The smoke used an explicitly labelled fake host judge, not a live OMP/provider call. Its evidence is in ignored `.intent-lab/judge-e2e-p8vIZd/`. No new paid inference, personal skill installation or publication occurred; local build verification was left to CI.

Tests cover failed and malformed host results, low-confidence abstention, unknown usage, cancellation, duplicate-dispatch refusal, exact result coverage, base/plan/result/grade tampering and unchanged base replay. Receipts identify full supplied context, not model-extracted supporting passages. Actual served-model metadata and host cost estimates remain raw host evidence where supplied; routing, self-judge status and per-observation billing stay unknown. Human calibration and live judge compatibility are not established by these offline checks. See [judging](judging.md) for invocation and limits.

### Authorized live judge proof

After separate spending authorization, OMP judged one eligible observation from the sealed live run; the technical-failure observation retained its deterministic grade. The host reported `openrouter/cloudflare/clef`, one completed state, zero judge errors or invalid responses, and an estimated cost of $0.00093984. No subject was rerun. The bridge requested zero retries; internal provider retry behavior remains unknown.

The successor is saved privately at `.intent-lab/grades/omp-live-proof-001/`. Offline replay matched report digest `019042eb131517f2c061629bd32f3041775a165e5047b09a312bb6cebd1eff43`. This establishes live integration and reproducible saved grading, not semantic accuracy, independent billing verification, or human calibration.

## Zero-context onboarding documentation (2026-11-13)

Added `docs/README.md` and seven guides under `docs/onboarding/` for readers with no project history: keyless quickstart, concepts, personal projects, live-run safeguards, troubleshooting, contributing, and a release checklist. The root README links the entry point. Repository visibility remains unchanged.

Verification: `bun tools/smoke.ts` passed init, validation, freeze, run, replay, report, and reviewed export with zero paid requests. The fixture retained the documented metrics and matching replay digest. A local link check passed all 62 relative links across the root README, documentation home, and seven onboarding pages. This was an existing-checkout CLI check, not an independent newcomer or fresh-install acceptance test. No broad code suite or build was rerun for this documentation-only change.

## Plan delivery

| ExecPlan                 | Implemented surface                                                                                                      | Evidence                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| 00 Foundation            | Bun workspace, package boundaries, Apache provenance, canonical JSON, strict schema                                      | Type/boundary checks; canonical and schema behavioral tests                                                                  |
| 01 Contracts/replay      | Frozen inputs, exact slot accounting, writer leases, hash-chained journal, source seals, recovery, replay                | Controller tests; real source-CLI Maple workflow                                                                             |
| 02 Wizard/compiler       | Repository operator skill, resumable checkpoints, compiler, named/brandless examples                                     | Wizard/compiler tests; local-service, portfolio and brandless CLI runs                                                       |
| 03 OMP worker            | Digest-pinned executable/image, isolated cold subject, neutral tools, RPC capture, budget/cancel handling, qualification | Protocol checks and actual-runtime qualification artifacts described below                                                   |
| 04 Evidence/grading      | Source receipts, offsets, complete content sweeps, deterministic/semantic grading, calibration gate                      | Evidence/content/grading tests; 24 proposed calibration cases                                                                |
| 05 External observations | Original-byte manual import, Gemini wire replay/live adapter, Brave search, SSRF-aware fetch                             | Collector tests with Unicode, faults, redirects and budgets; manual import controller test                                   |
| 06 Recipes/outcomes      | Structured predicates, distinct discovered/direct-entry paths, attributed outcome imports, correction history            | Recipe/outcome tests; independent import replay after project deletion; verified observed attribution with a snapshotted run |
| 07 Experiments/release   | Pairing, mismatch disclosures, reports, reviewed allowlisted export, corrections/withdrawal, docs/CI                     | Comparison/export tests; actual reviewed-export CLI smoke                                                                    |

## Executed verification

- `bun run check`: strict TypeScript and package boundaries passed after integration and after final runtime protocol changes.
- `bun test`: **169 passed, 1 skipped, 0 failed**, 170 tests across 15 files. The skip is the opt-in Docker runtime test, not a passing qualification claim.
- Focused `bun test packages/omp/test/protocol`: passed after adding regressions for host message annotations and operator-only custom skill messages.
- `bun tools/smoke.ts`: actual source CLI passed `init → validate → freeze → run → replay → report → reviewed export`; zero paid requests. Four-slot Maple accounting matched the reference, and replay retained the report digest.
- Outcome integration: six existing controller tests passed; the new observed-attribution regression passed separately after its fixture fixes. A missing verified run is rejected; with a linked run, observed attribution survives deletion of both the source project and source run. Tampering with a non-witness supporting artifact is rejected. Import snapshots now bind all referenced artifact/source indexes and the sealed linked run, not just the event witness.
- Actual source CLI exercised `init → freeze → run → replay` for local service (20 slots), portfolio (20) and brandless research (16), with zero paid requests and matching replay digests.
- Pinned OMP image preparation completed. Image: `sha256:c56857c838c157b0c9341835d5e3e10a4682f36c7e589ad02fffd9b43f8b82da`; executable: `942a0c59a13a2eccffceab551e73ca9a5a148d69ae6320b7bfa1a7a130aafad3`.

Build verification belongs to CI. The workflow checks source and built CLI paths; no local CLI build or remote CI pass is claimed.

## Actual-runtime qualification

Qualification uses the real pinned OMP executable in a network-isolated container, a local deterministic provider, and controller fixture tools. The operator probe separately exercises skill discovery and slash expansion; it cannot qualify the cold subject.

Initial attempts exposed integration defects that mocked peers could not establish: the `omp/` version banner, executable native-addon extraction and home ownership, emitted versus persisted host message annotations, command-inventory skill discovery without a skill-reader tool, operator-only `custom` skill messages, and low-level provider retries that are independent of OMP's session retry setting. These were repaired without relaxing cold-worker tool/prompt isolation. Failed attempt receipts are retained locally under ignored `packages/omp/.runtime/`, not relabeled as passes.

The controller now terminates transient provider/transport failures with their original receipt and blocks repeated identical inference bodies before another upstream dispatch. A tool-budget refusal before the cancellation race was attached also exposed an unhandled rejection; the cancellation promise is now observed before preflight, while the failure remains a budget refusal.

Final qualification passed in `packages/omp/.runtime/qualification-010/qualification.json`: all 26 checks passed (12 protocol checks and 14 actual-runtime probes), using the pinned OMP executable and deterministic local provider with zero paid calls. This covers startup/tools, provider errors, hidden retry prevention, cancellation, request/tool/token/cost/wall budgets, polluted-host exclusion, repeatable normalized evidence, and network/filesystem isolation. The final cleanup repair uses single-flight asynchronous container removal so RPC and HTTP drains remain live during teardown.

The separate `operator-006/operator-qualification.json` proves skill discovery and slash invocation with one local fake-provider request and zero paid calls. This operator proof is distinct from cold-worker qualification. Runtime receipts remain local and ignored; qualification does not establish compatibility with live provider accounts or real-site visibility.

## Deliberate deviations and release gates

- Runtime schema refinements add missing `type` declarations to conditional object/array bounds so Ajv strict mode can compile them. The archived schema is untouched. Generated TypeScript omits conditional `allOf` refinements because its generator otherwise erases structural types; runtime Ajv still enforces them.
- The executable Maple fixture repairs its unobserved production outcome's `recipe_id` to `null`, matching the outcome specification. The archived fixture remains untouched.
- Recovery closes uncertain dispatched attempts as canceled without retry. It never guesses whether the provider billed an interrupted request.
- Grading preserves every historical judgement. Paid model calls require explicit captured responses/receipts; replay never silently rejudges.
- The 24 semantic calibration cases are proposed fixture labels, not human decisions. Human review and measured calibration remain prerequisites to public semantic accuracy claims.
- Live Gemini/Brave/provider access and a real-domain pilot were not exercised. Offline adapter tests are not live-provider compatibility or real-site visibility measurements.
- This is an unpublished source-checkout release. Publication, personal skill installation and external account setup remain separate authorized operations.

## Corrected live experiment and offline recovery

A separately authorized fresh experiment used valid pricing-source evidence and a $0.9971968 inference ceiling. It captured one cited answer (three inference requests, two search requests); the second of two planned slots was skipped because aggregate search cost remained unknown. No retries or additional inference were used during repair.

Post-execution verification exposed two media defects: all artifact bytes were parsed as JSON, and Exa SSE response bytes were mislabeled as JSON. Verification now parses only JSON media, while Exa preserves the response Content-Type. Closed, unsealed journals can be recovered to a separate directory without redispatch; sealed runs still require replay. Type/dependency checks and all eight controller tests passed, including HTML integrity, tampering, and closed-journal recovery coverage.

The fresh original run `run-54091b88-c37e-46e9-b504-8d14cf714657` remains unchanged. An explicit derived correction binds its original journal bytes and the captured `text/event-stream` header, replaces only the erroneous receipt media identity and references, and retains unchanged source/answer bytes. The corrected derivative was sealed at `.intent-lab/runs/exa-live-verified`; CLI replay passed. This is an offline-recovered derivative, not an uninterrupted live-run pass. Report digest: `49e1f6296649ada2060d7ccb7347de18ac86bda607837b081e60c7d232fd161a`.

Read-only OpenRouter generation receipts reconciled fresh inference charges to $0.0027896, or $0.0055928 across both live runs. Billing receipts remain private in `.intent-lab/live-acceptance-billing.json`; the sealed report correctly retains unknown aggregate cost rather than substituting inference-only charges. Coverage is 1/2; semantic support and user-task completion remain inconclusive. Two completed live prompts and an uninterrupted live-to-report path are not proven.

## Scoped inference budget proof (2026-11-13)

Added frozen `budget.cost_scope: inference_only`, requiring identical authorization and bounded live OMP with keyless Exa, no judges. Full per-attempt inference reservations are retained even for failures; keyless searches have an independent request cap. Missing request counts still stop dispatch. Aggregate billing remains unknown. Six offline policy scenarios and eight controller regressions passed; TypeScript and package boundaries passed.

A fresh two-slot experiment dispatched both prompts, with zero budget skips and zero retries. One answer completed; the second ended with `PROVIDER_TRANSPORT_ERROR`. Repeated tool evidence exposed duplicate receipt references; the CLI now deduplicates reference IDs without deleting underlying receipts. The original run is unchanged at `.intent-lab/runs/exa-scoped-acceptance`. A separate correction records the original journal hash and exact reference-list change; offline recovery at `.intent-lab/runs/exa-scoped-verified` sealed and replayed with matching report digest `905576748c9a3a16d6a279149a651bc4e3abc15e9b91d93a9b9694c01c447f97`.

Read-only OpenRouter billing reconciliation for all five captured generations returned **$0.0039308** for this run and **$0.0095236** cumulative inference across the live proofs. Private billing evidence remains outside Git. Search billing is still unknown. This proves scoped dispatch and offline replay, not two successful answers or an uninterrupted live-to-report path. The provider failure was not retried.

## First live keyless-Exa compatibility smoke

With explicit $1 authority, one `openai/gpt-4.1-mini` attempt completed through the isolated OMP worker: three inference requests, two keyless Exa MCP searches, public documentation retrieval, and a cited answer. The second planned prompt was skipped because aggregate search cost remained unknown; no paid retry was made. OpenRouter's read-only generation receipts report $0.0028032 total inference charges. Keyless Exa supplied no billing receipt; unknown search cost is not recorded as zero.

This smoke did **not** pass end-to-end reporting/replay: its manually prepared pricing reference pointed to an artifact rather than the required source receipt. The original frozen inputs and journal are preserved unchanged in ignored private storage. Project loading now rejects missing pricing-source references before freezing or dispatch; all 11 project compiler tests pass, including the new regression, and type/dependency checks pass. A fresh measured experiment would need corrected source metadata and separate execution; none was dispatched to conceal this failure. The result establishes live search/inference compatibility, not a valid visibility measurement or a sealed replay proof.
