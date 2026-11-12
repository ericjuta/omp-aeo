# ExecPlan 06 — Verify useful next steps and observable outcomes

## Purpose

Connect an answer to the useful result the operator actually cares about. Support code/documentation tasks, manual services, portfolio enquiries, and optional agent-tool recipes through generic predicates. Report only the strongest outcome the available witness establishes.

## Context and dependencies

Depends on [Plan 1](01-contracts-and-replay.md) and [Plan 4](04-evidence-and-grading.md). Read [contracts](../specs/02-contracts.md) and [measurement](../specs/06-measurement.md). A capability proof specifies what is supported; a recipe specifies how an intended task can be checked. A production outcome is separate evidence, not a side effect of a model saying it succeeded.

## Progress

- [ ] Define generic recipe/predicate extension interface.
- [ ] Implement fixture and read-only/manual recipe modes.
- [ ] Separate discovered continuation from direct-entry control.
- [ ] Import semantic outcome witnesses with deduplication.
- [ ] Preserve attribution uncertainty and external-host limits.
- [ ] Demonstrate three domains with the same core.
- [ ] Record acceptance evidence and remaining host gaps.

## Implementation steps

1. Add recipe records with input schema, prerequisites, environment/host, permission class, allowed actions, expected artifacts, and versioned success predicate. A fixture recipe can verify exact parsed rows. A service recipe can check service-area proof and an accessible enquiry route. A portfolio recipe can locate a relevant case study and contact destination without sending anything.

2. Implement a small predicate registry for structured-output equality/fields, referenced source conditions, and explicit outcome receipts. Keep optional domain plugins outside core. Missing witness means unknown/inconclusive. A successful HTTP response, returned tool call, or assistant statement cannot substitute for the required predicate.

3. Build two separate continuation paths. The discovery-conditioned path is eligible only when the observed answer identified a suitable target route. The direct-entry control begins from the canonical destination deliberately. A failed discovery path must not be rescued by silently handing the subject the target URL. Report both and conditional denominators.

4. Run automated recipes in a sandbox with fixed fixture resources and explicit capabilities. Prefer fixtures or read-only checks for v0. A live write, real enquiry, appointment, payment, publication, or trading action requires an explicit configured authorization and is outside the default release. Represent necessary manual steps honestly; do not grade them as automated completion.

5. Implement an outcome import adapter using generic events and predicates. Include unique event IDs, project-local actor pseudonyms, dedupe keys, eligibility, event time, host, predicate/version, semantic result, evidence kind, receipt references, and attribution basis. Treat operator-confirmed outcomes as a labelled witness class. Import aggregate analytics only when event-level claims do not exceed what the aggregate establishes.

6. Distinguish first data delivery, first valid read, qualified enquiry, verified signup, recipe completion, and complete workflow. Specifically reject success when a resolved response contains `{success:false}`. When an external assistant's final answer cannot be seen, retain successful data reads and mark the final answer/workflow outcome unknown.

7. Join report views by intent/recipe/variant IDs for navigation. Require explicit observed attribution evidence before claiming a journey edge. Shared topic, time proximity, or a referrer alone may support only limited inference. Do not synthesize a conversion funnel from unrelated counts.

## Proposed commands

```sh
bun test packages/core/src/recipes packages/core/src/outcomes
intent-lab run --experiment <frozen-fixture-recipe-experiment>
intent-lab import --surface production_outcomes --input <outcome-export.jsonl>
intent-lab report --run <returned-run-directory>
```

The import surface is a project evidence adapter, not a consumer AI surface. Implement validation so the two record types cannot be confused.

## Validation and acceptance

- A CSV fixture succeeds only when the expected structured rows are correct; a plausible explanation alone fails.
- A local service outside the declared area is excluded accurately; no booking or enquiry is submitted by a test.
- A portfolio route points to actual captured case-study evidence and a reachable contact path; it does not infer hired work.
- A valid API read without final-host visibility remains `first_valid_read`; `first_workflow_complete` stays unknown.
- Duplicate events do not inflate outcomes. Failed envelopes, expired proof, wrong host, and stale snapshots cannot satisfy a current recipe.
- A discovery miss plus a successful direct-entry control stays a discovery miss and a useful diagnosis.
- A production event with only topic similarity has unknown attribution to a particular answer observation.

## Recovery and idempotence

Recipes cannot overwrite external user state in the default mode. A failed fixture can be re-run as a new run, retaining earlier evidence. Outcome corrections use a superseding event and reason, preserve deduplication history, and recalculate affected reports under a new digest. A predicate version change triggers explicit re-evaluation; it does not rewrite historical assertions.

## Completion and evidence

Done when three domains share the same engine and every claimed outcome links to a witness of the stated strength. Record fixture outputs, duplicate/correction results, predicate versions, and limits of external-host observability.
