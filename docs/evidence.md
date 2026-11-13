# Evidence, grading, content checks, recipes, and outcomes

These modules implement the evidence boundaries in plans 04 and 06. They do not fetch pages, call a model, submit enquiries, or publish content by default. The CLI owns file storage, authorization, and final bundle verification.

## Evidence identity

`packages/core/src/evidence/index.ts` exports:

- `captureSource({receipt, bytes, final_url?, redirect_urls?, provider_citation_ids?, locale?, redactions?, valid_until?})`: retains a normalized source receipt and an exact byte copy.
- `normalizeURL(url)`: accepts credential-free HTTP(S), removes known tracking keys, and preserves meaningful query state and fragments.
- `sourceText(source)`: checks the byte digest again and decodes UTF-8 strictly.
- `evidenceSpan(text, start, end, unit)`: converts explicit code-point, UTF-8-byte, or UTF-16-code-unit offsets to a validated text span.
- `resolveCitation(answer, citation, sources, at)`: checks source identity, recorded redirects, answer bounds, source availability, and proof dates.

A source receipt records capture status and a byte digest. The `CapturedSource` companion retains redirect history, provider citation IDs, locale, redactions, and expiry. Store that companion in a private artifact when the adapter supplies those fields. Do not discard its metadata during replay. Unknown metadata stays null or empty; it is not reconstructed as observed data.

A denied fetch does not invalidate an independently captured answer. It prevents a claim-support pass when no other permitted proof exists. A source URL can be cited correctly while its content is irrelevant or contradictory. Citation presence and claim support remain separate dimensions.

Original bytes must not be replaced with redacted or reformatted text under the same digest. A new fetch creates a new receipt. A citation cannot split a UTF-8 sequence or UTF-16 surrogate pair. Unknown offset encodings are rejected.

## Deterministic grading

`gradeObservation(input)` returns a schema-valid `Judgement` with all seven dimensions. Each dimension uses `pass`, `fail`, `inconclusive`, or `not_applicable` and evidence references. `input_digest` is the canonical digest of the complete normalized observation.

Required input fields are `observation`, `project`, `intent`, and frozen `grader`. Optional evidence includes `sources`, `entity_matching`, `exact_claims`, `recipe_result`, `tool_violations`, and the exact frozen `rubric` object.

The rules are deliberately conservative:

- Entity names and declared aliases use word boundaries. A short or declared ambiguous name needs a domain or independent context term.
- Entity citations require an actual source and a valid mapping. They do not imply a recommendation.
- An absent target can fail recommendation while a valid alternative still satisfies the task.
- Exact claim checks compare declared spans with captured current source text. A pass requires coverage of the full answer, not one convenient excerpt. Paraphrase support remains semantic work.
- An exact unsupported-control answer can pass task satisfaction only under the frozen rubric and current proof references.
- Tool permission violations and `{ "success": false }` cannot count as completion.
- Technical errors and canceled attempts abstain. Healthy task-budget exhaustion fails completion even when capture is incomplete.
- A direct-entry control cannot change a discovery observation's grade.
- Brandless healthy observations mark entity dimensions not applicable.

`gradeBundle(bundle)` creates deterministic base judgements only for selected actual observations. It does not fabricate grades for undispatched slots. The parent selects stored fixture annotations or explicit model results and constructs the grade set. A deterministic base is not a replacement for a frozen semantic grader.

`diagnoseJudgements([{intent, judgement}])` ranks observed failure families and returns evidence references, a likely owner, and a testable next experiment. Proposed causes are labelled analyst hypotheses. The function does not establish causal effects or publish changes.

## Optional semantic judge

The shipped [OMP judge workflow](judging.md) prepares sealed evidence, invokes OMP's native judge role from Python eval, persists successor grades, and replays them offline. It does not hard-code a provider model or install a global skill.

At the core boundary, `judgeObservation(input)` uses an injected `SemanticAdapter`. The adapter declares provider, model, and configuration digest. Its `judge(request, signal)` function returns a structured response and usage. Core owns no network client or automatic retry. The OMP adapter records full-context evidence spans, not model-extracted supporting quotes; served-model metadata and unknown billing remain explicit.

The caller must provide:

1. A complete, closed observation and the exact independent rubric.
2. A new `judgement_id` for each call.
3. An `authorize_call` callback that reserves the configured judge budget.
4. An abort signal.
5. A `persist_receipt(bytes)` callback that stores the exact private response receipt and returns its artifact record.
6. Calibration metadata, or null when unavailable.

The request includes the answer, case constraints, target identity, and relevant source text. It contains no reference answer. The response covers recommendation, claim support, useful next step, and task satisfaction. Each label supplies exact answer/source spans and may abstain. The adapter cannot erase deterministic failures or claim that a recipe ran.

The returned receipt binds the request, full structured response, provider/model, rubric/configuration hashes, calibration status, self-judge status, and usage. Its artifact ID is included in semantic evidence references. Schema or span errors yield inconclusive semantic labels and retain the response. A provider failure retains unknown cost unless a valid usage receipt exists. A mismatched persisted receipt fails closed.

The return value always has `public_semantic_claims_allowed: false`. Producing a model label does not qualify public semantic claims. The release owner must separately inspect real human calibration evidence and its model/configuration scope.

## Proposed calibration corpus

`examples/calibration/corpus.json` contains 24 authored synthetic examples: eight each for developer documentation, local services, and individual portfolios. Each domain includes supported, contradictory, ambiguous, missing-proof, denied-fetch, expired-proof, valid-alternative, and unsupported-control cases.

The corpus is explicitly `proposed`, has `human_review: null`, and contains proposed labels only. No human review, measured accuracy, paid model result, enquiry, signup, or hiring outcome is claimed. The plain-text examples contain no provider citations. Citation mapping has separate behavioral tests.

`parseCalibrationCorpus(value)` validates the public input shape. `compareCalibration(corpus, predictions, humanReview?)` requires exact example and dimension coverage. It reports per-dimension disagreement and inconclusive counts and rates. Without human review, its basis is `proposed_not_human`.

A real `HumanCalibrationReview` must identify the reviewer, review time, corpus digest, retained receipt, version, and all seven labels for every example. `qualifyCalibration` also requires a `prediction_receipt` that binds measured predictions, corpus digest, judge identity, and rubric digest to exact bytes in a `qualification` artifact. Its document version is `intent-lab-calibration-predictions-v1`. Human labels alone, or automated agreement with proposed labels, cannot qualify a judge. Thresholds are explicit pilot policy, not universal accuracy. No human review or measured prediction receipt is supplied in this repository.

## Exact content coverage

Content checking uses an explicit manifest, never a fresh directory scan. `buildContentManifest({rubric, pages})` binds page identity, role, source ID, exact source bytes, the full source receipt digest, and rubric digest. The page array cannot be empty or contain duplicate identities.

A role rubric has this shape:

```json
{
  "rubric_id": "page-quality-v1",
  "version": 1,
  "roles": {
    "conceptual": { "criteria": ["purpose", "claims"], "pass_threshold": 0.8 },
    "tutorial": { "criteria": ["purpose", "steps", "outcome"], "pass_threshold": 0.8 }
  }
}
```

Every result must contain exactly `page_id`, `source_id`, `source_sha256`, `source_receipt_digest`, `rubric_digest`, `status`, `scores`, and `error`. An `ok` result has all and only its role's criteria, finite scores from zero to one, and null error. An `error` result has null scores and a nonempty error.

`checkContentCoverage(manifest, rawResults, rubric)` returns issue codes before comparing quality. Six results against a 68-page manifest produce missing-page issues and `quality: null`. Duplicate and unknown pages, stale rubric hashes, changed bytes or receipts, invalid schemas, and explicit judge errors also prevent quality comparison. Conceptual pages need not contain tutorial steps.

`migrateContentManifest(manifest, rubric, {additions, removals, reason, approved})` requires an explicit approved migration. It retains the parent identity. `compareContentSweeps` validates both complete inputs and refuses undeclared page-set changes. Source changes remain explicit in each manifest.

CLI input parsers are `parseContentManifest`, `parseContentRubric`, and `parseContentCheckInput`. The last accepts exactly `{manifest, rubric, results}` and returns typed inputs. The CLI can store `{manifest, rubric}` separately from the results file.

## Recipe execution and controls

`packages/core/src/recipes/index.ts` exports `runRecipe(input)`, `parseCSV`, `defaultPredicates`, `parseRecipeWitness`, `parseRecipePrerequisites`, and `summarizeRecipePaths`.

`runRecipe` requires `recipe`, `path`, `canonical_destination`, and explicit `at`. It accepts captured sources, capabilities, outcomes, established prerequisites, and a receipt-bound witness. It returns separate `readiness` and `completion` dimensions, route eligibility, the structured result, and synthetic provenance.

The built-in versioned predicates are:

| Predicate             | Evidence checked                                                                        |
| --------------------- | --------------------------------------------------------------------------------------- |
| `rows-equal@1`        | Exact parsed CSV rows, not explanatory prose                                            |
| `structured-equal@1`  | Exact JSON output                                                                       |
| `fields-equal@1`      | Explicit required JSON fields                                                           |
| `source-conditions@1` | Captured excerpts, current proof, and optional exact snapshot hashes                    |
| `service-route@1`     | Evidenced service area plus a captured reachable enquiry route                          |
| `portfolio-route@1`   | Captured relevant case-study evidence plus a reachable contact destination              |
| `outcome-receipt@1`   | Current, eligible, matching-host outcome assertions; superseded assertions are excluded |

A custom registry can supply other versioned predicates. Domain integrations stay outside core. The fixture CSV parser has no filesystem, shell, network, or user-code execution capability. Read-only and manual modes evaluate captured witnesses; they do not fetch a destination themselves. Live-write and authorization-requiring recipes are refused by this default executor.

Service expectations contain `areas`, `requested_area`, `contact_url`, and `source_conditions`. Portfolio expectations contain `contact_url` and `source_conditions`. A source condition contains `source_id`, an exact `excerpt`, and optionally `snapshot_sha256`. A route witness value is `{reachable: true, url: "https://example.test/contact"}`. This proves a route, not an enquiry, booking, employment, or completed external workflow.

A `RecipeWitness` contains `value`, `host`, `captured_at`, nullable `valid_until`, `evidence_refs`, and `input_digest`. Supply its original `witness_bytes` and artifact inventory. The evaluator requires a matching `recipe_result` byte receipt and checks input, host, time, expiry, and provenance. Missing prerequisites or proof remain inconclusive. A manual route may pass readiness while completion remains inconclusive.

The two paths never share a discovery denominator:

- `discovered` requires the canonical route to occur in the actual answer and an observation-bound `discovery_judgement` that establishes a useful, suitable recommendation.
- `direct_entry` deliberately begins at the canonical destination. It does not repair the discovery answer or count as discovered traffic.

A discovery miss followed by successful direct entry is a discoverability diagnosis, not discovery success. Summaries report planned, eligible, complete, and inconclusive counts separately for each path.

## Outcome imports and attribution

`packages/core/src/outcomes/index.ts` exports `importOutcomes`, `parseOutcomeWitness`, `parseOutcomePredicates`, `projectActorKey`, `importAggregate`, and `summarizeOutcomes`.

`importOutcomes(records, options)` accepts raw outcome records, not consumer observations. Options bind the project, declared outcome specs, existing history, captured witnesses, predicate implementations, known observation/receipt IDs, optional expected host, and evaluation time. The return value contains immutable `history`, current `active` records, duplicate IDs, and a report-input digest.

Every observed event needs an event ID, dedupe key, host, event time, witness class, and evidence references. `projectActorKey(project, actor, privateProjectKey)` derives a project-local HMAC pseudonym. It does not expose the actor ID or provide a cross-site identifier. Use a different private key per project.

Captured witness JSON contains exactly:

```text
host, event_id, event_time, predicate_id, predicate_version,
eligible, eligibility_reason, final_host_visible, attribution, payload
```

`parseOutcomeWitness(receipt, bytes)` validates that document and its byte digest. The metadata is inside the receipt; loose success flags do not override it. Supported attribution variants are:

- `{kind: "unknown", basis: null | string}`.
- `{kind: "inferred", basis: string, evidence: "referrer" | "time_proximity"}`.
- `{kind: "observed", observation_id, basis, receipt_ref, condition_id, variant_id}` with explicit known observation and link receipt IDs.

A shared topic or intent family does not establish a journey edge. Inferred and unknown links do not inherit condition/variant assignments. `operator_report` remains a labelled witness class, not server instrumentation.

The CLI can load a declarative predicate file with `parseOutcomePredicates`. For example:

```json
{
  "version": "intent-lab-outcome-predicates-v1",
  "predicates": [
    {
      "predicate_id": "valid-read",
      "version": 1,
      "outcome_type": "first_valid_read",
      "payload_schema": {
        "type": "object",
        "properties": { "data_valid": { "type": "boolean" } },
        "required": ["data_valid"],
        "additionalProperties": false
      },
      "equals": { "/data_valid": true }
    }
  ]
}
```

Equality keys are JSON pointers. Bare transport success, HTTP status, or an assistant completion statement is not a sufficient semantic predicate. Predicate versions and outcome classes must match the experiment. Store the predicate-file byte digest with the import artifact. No arbitrary project JavaScript runs through this parser.

The asserted result must equal the evaluated witness. Failed envelopes cannot assert success. An unknown predicate yields unknown, not success. Unknown eligibility cannot produce an eligible success. An invisible external final answer keeps `first_workflow_complete` unknown even when `first_valid_read` succeeds.

Raw delivery facts remain in captured payloads. Aggregate data-delivery counts can use `importAggregate`. They do not become event-level valid reads or workflows. The v1 outcome schema has no separate `first_data_delivery` class; this module does not invent one or mislabel delivery as validation.

Duplicate event and dedupe identities do not inflate counts. Conflicting assertions require a new correction event, `supersedes_outcome_id`, and a reason. A correction preserves actor, outcome class, recipe, and dedupe identity. It must supersede the current event, not an old branch. Historical evidence remains intact and the report-input digest changes. Predicate version changes require explicit re-evaluation through this correction boundary.

## Verification status and remaining human gates

Behavioral tests were added in the four owned subsystem directories. They cover Unicode mapping, source mutation, six-of-68 coverage, role rubrics, deterministic abstention, judge receipt binding, three-domain recipes, discovery controls, failed envelopes, deduplication, corrections, and attribution.

Tests, builds, linters, and formatters were not executed during this implementation assignment. The parent integration owner must run the repository checks after edits settle. No paid inference, real outcome import, human calibration, enquiry, booking, signup, or production action was performed. Human review and live-host evidence remain separate authorization and publication gates.
