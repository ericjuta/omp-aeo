# Provenance and integrity

## Source extraction

The foundation selectively adapts `packages/evals/src/canonical-json.ts` from [askgina/plugins at d42106bc4d2c23a5eb69bc44b473c255de04d2df](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/canonical-json.ts). Raw upstream bytes were retrieved on 2026-11-12 and compared with the immutable handoff's source lock before adaptation: 1,341 bytes, SHA-256 `daffbd36c96ddffd5208e28c7b444e623af8f80cbdb910c8345d4d59002a2157`.

Root and eval-package Apache-2.0 licenses were each retrieved and verified: 9,156 bytes, SHA-256 `4d2da3c7527be9a6127cca7805335cbe8a5f97fcc56c88f3be3b9360bd5db8da`. `upstream/LICENSE` preserves the bytes; `upstream/NOTICE` records downstream attribution and changes. The source-lock inventory reports no upstream root/package NOTICE. The original code is retained as non-executable `upstream/canonical-json.ts.txt`; `upstream/extractions.json` is the machine-readable extraction ledger.

Retained behaviors are lexical object keys, ordered arrays, exact-byte SHA-256 and canonical object digests. Local tests exercise those behaviors and stricter requirements; no upstream tests are falsely represented as copied. Schema validation, cross-record integrity and reporting are independent implementations of the imported specification. This extraction introduces no `@askgina/*` runtime dependency and does not qualify an OMP binary.

## Serialization and schema

`intent-lab-json-v1` is a named local serialization contract, not RFC 8785/JCS. It sorts all object keys by JavaScript lexical code-unit order, including integer-looking keys, preserves array order and exact Unicode, and emits finite JSON numbers (`-0` becomes `0`). Non-JSON values, unsupported object prototypes, getters, hidden/symbol properties, sparse or extended arrays, cycles and unpaired surrogates are rejected rather than omitted or coerced. Repeated references to the same noncyclic JSON subtree are allowed.

Ingestion rejects duplicate keys before parsing can discard them, including escaped aliases such as `x` and `\u0078`. UTF-8 decoding is fatal; a byte-order mark outside the JSON grammar is not silently removed. Structural bounds are 8 MiB per JSON value, depth 64, 10,000 properties/items per container and 200,000 nodes. These are admission limits, not truncation: rejected evidence must be recaptured or handled explicitly.

`validateRecord` uses the repository JSON Schema 2020-12 without coercion, defaults or key stripping. Timestamps must be real UTC dates; entity domains are hostnames, not URLs, ports, wildcards or userinfo. Cross-record constraints are separate from structural schemas.

`validateDraftExperiment` accepts compiled draft slots and condition/grader digests, with null frozen identity. It skips only frozen-identity checks and live qualification readiness; draft capture never fabricates qualification. `validateExperiment` requires a fully frozen manifest and qualified executable live conditions.

Hashes are lowercase 64-character hexadecimal SHA-256 as required by the schema. `sha256` hashes exact bytes; `digest` hashes canonical JSON. Condition hashes omit only `configuration_digest`; grader hashes do likewise. Experiment hashes omit only `experiment_id`, `manifest_digest` and first-freeze `frozen_at`. Slot IDs bind the full case digest, chosen variant, condition digest and repetition in a structured object. A changed rubric, budget, source binding or prompt creates a new identity; clock-only changes do not.

## Complete bundle gate

Call `await verifyBundle(bundle, root)` before exporting `buildReport(bundle)`. The report builder is pure and repeats record/accounting checks, but cannot attest filesystem contents. The controller separately verifies its journal, run seal and immutable run metadata. Hashes prove identity, not truthful execution or publication authorization.

The frozen manifest binds exact bytes for `project.json`, `intents.jsonl`, `capabilities.jsonl`, `sources.jsonl`, `artifacts.jsonl`, `recipes.json` and `rubric.json`, plus every frozen source/artifact payload and the selected fixture manifests. Typed records must agree with those frozen bytes. Runtime receipts may be appended; frozen entries cannot be removed or changed. Every receipt is verified, even when not selected for grading. Paths must be relative, contained, non-symlink regular files. Raw receipt hashing is streamed and capped at 128 MiB; parsed JSON remains subject to the smaller JSON cap. Missing or changed evidence fails the gate.

Every manifest slot has exactly one terminal disposition. Actual attempts are unique, contiguous and referenced in dispatch order. Retries are allowed only after technical failure under the frozen retry rule, never after a healthy no-mention answer or task-budget failure. The first technically valid attempt is selected; if all attempts fail, the final technical failure remains selected. Undispatched slots have no invented observation. All attempts remain available for cost and first-attempt/recovered coverage reporting.

A complete grade set explicitly selects exactly one judgement per selected actual observation. All seven dimensions, exact observation input digest, rubric and configured judge identity are required. Rejudged labels coexist only with explicit grade selection; duplicate IDs and unresolved evidence references are errors. A deterministic technical/canceled abstention may retain the same frozen rubric even when the configured grader is a fixture or semantic judge. A false semantic result envelope cannot count as recipe/outcome success. Corrections preserve event identity and cannot fork, cycle or create duplicate active events.

## Report boundaries

Reports partition planned slots into answers, no-feature captures, healthy budget failures, technical failures and undispatched/canceled slots. Complete-capture coverage includes only fully captured budget failures. Entity rates use scorable valid answers; discovery yield uses all planned task-first slots. Branded calibration and unsupported controls remain separate. Unknown denominators and costs remain null, never zero or 100%. Subject and judge charges are separate; retries and nonselected grading costs remain visible; estimates are not added to known actual charges.

The Maple regression derives a runnable successor from the immutable handoff: it adds omitted snapshot-byte bindings and reconciles the unobserved real-outcome recipe reference with the declared null recipe. Its expected counts are two answers, one budget failure, one technical failure, 3/4 capture coverage, 1/2 mentions among valid answers and 1/4 discovery yield. The correct alternative remains user-task success; real-world completion stays unknown. These are synthetic contract assertions, not measured visibility.

The public projection withholds raw answers, private local paths, actor keys, error text and judge reasoning. It retains evidence IDs, source hashes, selected grade-set identity, condition differences, correction lineage and uncertainty. Public source URLs appear only when export-eligible, without query strings. Brief text is redacted. This conservative projection does not replace explicit publication review, source licensing or the controller's export authorization.

Tests have been authored in `packages/core/src/contracts/json.test.ts` and `packages/core/src/integrity.test.ts`. They were not run during the delegated implementation; the integration owner runs checks after all slices settle. Source hash verification above is retrieval provenance, not runtime/test evidence.
