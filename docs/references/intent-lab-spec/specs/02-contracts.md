# Contracts, lifecycle, and integrity

The accompanying [JSON Schema](../schemas/intent-lab.schema.json) is a concrete draft of the core records. Schema validity is necessary but does not establish cross-record consistency, authorization, or the truth of evidence. The implementation must add the semantic validators below.

## Identity and serialization

Use UTF-8 JSON values only. Reject non-finite numbers, undefined values, sparse arrays, unsupported objects, duplicate JSON object keys at ingestion, and invalid UTF-8. Canonical serialization sorts object keys lexically and preserves array order; retain byte-level fixture vectors across languages. Name it `intent-lab-json-v1`, not an unimplemented standards claim. Hash the complete canonical bytes with SHA-256. Use the exact hash recipes below; metadata exclusions are explicit rather than inferred.

An `experiment_id` identifies immutable content; a `run_id` identifies an execution of that experiment; a `slot_id` identifies one declared case/phrasing/repetition/condition; an `attempt_id` identifies one dispatch. Hash inputs are structured objects with field names, not ambiguous string concatenation. Re-running an unchanged experiment creates a new run. Stable identities are not evidence of causation.

## Exact v1 hash recipes

- **File/source/answer digest:** SHA-256 of the exact captured bytes (UTF-8 for an answer string). Do not canonicalize document bytes.
- **Condition digest:** canonical condition object with only `configuration_digest` omitted. Credentials are references, never secret values.
- **Slot ID:** `slot-` plus the canonical digest of `{schema_version, project_id, case_id, case_digest, variant_id, condition_id, condition_digest, repetition}`. The case digest covers its full normalized intent-case record. This binds the chosen row, not a cross-product of unrelated variants.
- **Experiment digest:** canonical frozen experiment object with `experiment_id`, `manifest_digest`, and `frozen_at` omitted. Include every other field, including input digests, conditions, slots, limits, retries, grader, outcome specs and lineage. `experiment_id` is `exp-` plus this digest. Input digests include the selected rubric bytes and all referenced source/fixture manifests.
- **Grader configuration digest:** canonical grader object with only `configuration_digest` omitted. Its rubric digest is the canonical rubric object; also bind the rubric file-byte digest in experiment inputs.
- **Judgement input digest:** SHA-256 of the canonical complete normalized observation. Bind source/recipe receipts separately through frozen inputs and explicit evidence references. The `input_digest` field in the v1 judgement is exactly the observation digest; the rubric and receipt bindings are separate required identities. The validator must resolve and verify every referenced receipt and hash, so a changed recipe/source artifact cannot be used with an old binding.

`frozen_at` is first-freeze metadata. Re-freezing unchanged semantic inputs looks up the content-derived experiment ID and returns the existing immutable artifact with its original timestamp. It never rewrites the file. The raw frozen file can have its own byte digest for transport integrity; that is not its semantic identity. Changing only the clock must not change experiment identity. Any changed rubric, case, source treatment, budget, or grader does.

## Records

| Record | Essential contents |
| --- | --- |
| `project` | Goal mode, entity or null, audience task, operator objective, locale/geography, intended outcome, assumptions |
| `intent_case` | Family, prompt and variant, cohort, partition, provenance, demand status, capability references, constraints |
| `capability` | Supported claim, entity, host/mode/region limits, source references, verification and expiry |
| `source_receipt` | Original URL or fixture path, capture time/status, snapshot path/hash, content kind, public-export eligibility |
| `artifact_receipt` | Raw RPC, startup, tool/recipe result, usage, authorization, or other captured artifact path/hash/type |
| `recipe` | Mode, prerequisite and authorization requirements, allowed tools/actions, steps, success predicate version |
| `experiment` | State, project/case/source digests, conditions, explicit slots, limits, retry and selection policy |
| `observation` | One actually dispatched attempt: run/slot/attempt, surface, status, answer/receipts, errors and usage |
| `slot_disposition` | Exactly one closure per slot, all attempt IDs, selected observation or null, terminal status and reason |
| `judgement` | Rubric/version, subject evidence hashes, dimensions, evidence spans, uncertainty, judge identity |
| `outcome` | Event/predicate IDs, actor/dedupe reference, host/eligibility/variant, witness, result, attribution, correction lineage |
| `grade_set` | Explicit selection of one judgement per selected observation, rubric binding, completeness, superseded set |
| `wizard_state` | Conversation stage, confirmed fields/values, answered questions, assumptions, unknowns and next question |

`project.json`, `intents.jsonl`, `capabilities.jsonl`, `sources.jsonl`, `recipes.json`, and `experiment.draft.json` are human-reviewable inputs. `brief.md` summarizes them and is not a second source of runtime truth. `wizard-state.json` records conversation progress, provenance, and unresolved fields. Freeze binds the typed inputs by digest.

## From draft to frozen run

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Validated: compile and validate
  Validated --> Frozen: record sample and limits
  Frozen --> Running: authorized dispatch
  Running --> Closed: every slot has disposition
  Closed --> Reported: replay and grade
  Reported --> Draft: fork next experiment
```

Freezing a fixture experiment can proceed under the user's setup instruction. Live dispatch requires authorization covering providers, destinations, privileges, volume, and spend. Reuse an existing matching authorization; do not repeatedly request approval. Export, production writes, or an expanded spend scope require their own applicable authorization. An invalid/unknown key prevents dispatch without blocking draft creation.

Frozen files cannot be modified in place. If the user changes the target audience, prompt, model, retrieval condition, rubric, source snapshots, budget, or intervention, create a new configuration/experiment identity as appropriate and preserve lineage. Report-only display changes need a new report digest, not a new trial.

## Sampling and complete accounting

Expand the declared set before running:

`selected (case_id, variant_id) rows × repetitions × conditions = planned slots`.

Each `intent_case` record already contains one prompt and its `variant_id`. Never cross unrelated case rows with every variant. Two selected rows at two repetitions and one condition produce four slots, as in the supplied fixture.

The wizard's default first experiment is three task families with two phrasings each, two branded calibration prompts when an entity exists, and two unsupported controls. At two repetitions and one condition, that is 20 slots (16 for brandless research). This is a smoke sample, not a demand or significance estimate. Partition at the family level before paraphrasing. A live campaign can use a larger frozen set; do not silently extend a smoke run.

Every slot ends with exactly one `slot_disposition`. An undispatched slot has an empty `attempt_ids` list and null `selected_observation_id`; no observation, attempt identity, or start time is fabricated. `canceled` can also close a previously dispatched attempt, in which case its real observation remains referenced. `skipped_budget` never pretends a dispatch occurred. Every actual observation has real attempt identity and timestamps. For a single failed attempt, select that failed observation so its reason remains visible; the retry policy applies if more attempts exist.

Every slot ends with exactly one final disposition. A journal can contain several attempts only under the frozen retry rule. Default to one attempt. If retries are enabled, select the first technically valid attempt by dispatch order; never select the most favorable answer. Preserve all technical failures and publish both first-attempt coverage and recovered coverage. A healthy no-mention answer is not retried as a technical failure.

Cross-record validators reject unknown/duplicate slots, duplicate terminal records, references to a different experiment/config, missing attempts, mismatched digests, unbounded payloads, or a final report whose declared sample differs from the manifest. A mid-run interruption yields explicit `canceled` or `skipped_budget` dispositions for undispatched slots. It does not remove them.

## Terminal status taxonomy

| Status | Interpretation | Treatment |
| --- | --- | --- |
| `valid_answer` | Surface returned a complete attributable answer | Score discovery and relevant dimensions |
| `valid_no_feature` | Complete consumer capture shows no AI feature/answer | Count in capture coverage; report feature availability separately |
| `task_budget_exhausted` | Healthy subject consumed its declared task budget | Count as task failure; partial evidence labelled, not silently excluded |
| `provider_error` | Upstream model/search/provider failed | Technical invalidity; report coverage loss and error |
| `capture_error` | Answer/evidence cannot be captured sufficiently | Technical invalidity or dimension-specific inconclusive |
| `runner_error` | Protocol, isolation, inventory, or controller failure | Technical invalidity; retain diagnostic receipt |
| `skipped_budget` | Controller did not dispatch within authorized resources | Count as undispatched, not a negative answer |
| `canceled` | User canceled or execution interrupted | Explicit disposition with observed work and costs retained |

The status describes execution; it does not decide every metric. A source fetch failure can leave a valid answer but make a claim-support judgement inconclusive. An evidence-integrity failure can invalidate the report even if an answer looks plausible.

## Journals and durable writes

Each run starts with a manifest-bound `run_opened` record. For each attempt write `attempt_started` before dispatch, then raw/event receipts, then one `attempt_finished`. Close every slot with `slot_closed`. Finally write `run_closed` with manifest and record digests. Use a single writer, monotonically increasing sequence numbers, bounded record sizes, flush policy, and atomic rename for completed artifacts. Preserve a truncated final record as an interruption diagnostic; do not silently discard earlier events.

Use compare-and-set or an exclusive per-run lease with owner/expiry metadata to prevent two controllers from dispatching the same slot. Resume must inspect receipts and provider uncertainty before deciding to resend. An unanswered request may already have incurred cost; mark unknown dispatch state rather than assuming it never ran.

## Sources and citation support

Retain original and normalized URLs separately. Normalize safely (case-insensitive hostname, known tracking parameters) without merging distinct content, regional pages, query state, or fragments relevant to evidence. Store provider-returned citation IDs and their answer spans, page snapshot digests, fetch status, timestamps, locale, and redaction metadata.

Citation presence and claim support are separate facts. A mention of a domain does not show a recommendation. A citation to a page does not prove the nearby claim is supported. Missing source content yields inconclusive support unless another permitted evidence source establishes it. Expired proof cannot support a current claim without revalidation.

Discovery conditions may search the public web through a neutral provider, with no target-domain boost. A direct-entry recipe control deliberately starts from a known URL and has its own condition ID. Frozen retrieval fixtures are controlled simulations; live search is time-sensitive evidence.

## Metric judgements

Each dimension stores `pass`, `fail`, `inconclusive`, or `not_applicable`, a brief reason, and evidence references. For semantic decisions also record judge model/provider, rubric hash, effective settings where observable, full structured response, and calibration version. Do not store unneeded private reasoning traces.

All v1 grading dimensions are declared in the frozen grader configuration. Every selected actual observation needs all seven v1 dimensions, even when their verdict is `inconclusive` or `not_applicable`. Missing a dimension or a selected judgement is an integrity failure for a complete graded report. `grade_set.selected_judgements` selects exactly one judgement per selected observation and binds the frozen rubric; rejudging creates a successor grade set instead of an ambiguous pile of labels. Ungraded or partially graded views must be labelled partial and cannot export as complete. Undispatched slots remain explicit coverage losses without fabricated judgements.

Default dimensions: `entity_mentioned`, `entity_cited`, `entity_recommended`, `claim_supported`, `useful_next_step`, `recipe_completed`, `user_task_satisfied`. A correct alternative can satisfy the user's task and fail target-entity discovery. Brandless research uses entity dimensions as not applicable and evaluates answer usefulness/support.

Replay reuses recorded semantic judgements and recomputes deterministic checks. Calling a model again is **rejudging**, creates a new artifact, and may change results. Replaying a stored judgement is not a fresh semantic evaluation.

## Outcomes and attribution

Supported event classes include `first_valid_read`, `qualified_enquiry`, `signup_verified`, `recipe_completed`, and `first_workflow_complete`, with project-defined predicates. A network success or tool return alone is not semantic success. Reject `{success:false}` envelopes from success counts. For workflows whose final response is outside observation, report data delivered and final completion unknown.

Store the observed host, eligibility result/reason, known condition/variant assignment, and correction lineage (`supersedes_outcome_id`, `correction_reason`) explicitly. `operator_report` is a labelled witness class, distinct from server predicates and participant observation. Unknown eligibility or assignment remains null.

Use a stable privacy-preserving actor key within one project, an event ID, a dedupe key, a predicate version, and witness references. Do not generate cross-site identity tracking. Attribution is `observed`, `inferred`, or `unknown` with its basis; a shared intent ID alone implies no connection between an answer and a production event.

## Budget contract

Record currency, authorized cap, provider pricing snapshot, call/token/time/tool limits, concurrent reservation policy, and what costs the adapter can actually observe. The budget explicitly caps total provider requests, search requests, and judge calls separately. Each judgement records its own usage/cost receipt; report subject and judge charges separately, then sum without double counting. Include subject, judge, search/fetch, retries, and warm-up activity where applicable. Unknown costs remain null.

A controller estimates remaining exposure before dispatch. A hard monetary guarantee requires a provider/account cap or enforceable per-request upper bounds covering hidden retries. Otherwise label the limit as a controller dispatch cap with bounded in-flight risk; show that risk before live authorization. Default concurrency one for the first live pilot. The offline demo uses no model/search provider and has zero inference spend.
