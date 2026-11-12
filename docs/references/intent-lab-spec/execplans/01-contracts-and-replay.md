# ExecPlan 01 — Compile declared experiments and replay complete evidence

## Purpose

Make the first usable vertical slice: a generic synthetic project freezes into an explicit sample, recorded results produce a report, and replay produces the same deterministic findings without a provider account. An incomplete run cannot look complete.

## Context and dependencies

Depends on [Plan 0](00-foundation-and-extraction.md). Read [the contracts](../specs/02-contracts.md), [measurement](../specs/06-measurement.md), and [draft schema](../schemas/intent-lab.schema.json). The `maple-docs` fixture is a four-slot contract example, deliberately smaller than the wizard's default exploratory pilot. Do not equate its synthetic results with a model experiment.

## Progress

- [ ] Finalize/version strict core schemas and migration policy.
- [ ] Implement normalized project compilation and reference checks.
- [ ] Implement deterministic manifest expansion and freeze.
- [ ] Implement journal writer, slot disposition, and recovery.
- [ ] Implement fixture execution, replay, and report model.
- [ ] Demonstrate complete, missing, duplicate, and interrupted examples.
- [ ] Record acceptance evidence and deviations.

## Decisions

Keep schema validation separate from cross-record validators. Use immutable frozen experiments and append-only run evidence. Default to one dispatch attempt per slot; recorded judgements are replay inputs. Live subjects and semantic judges do not run in this plan.

## Implementation steps

1. In `packages/core/src/contracts/`, implement the published record union and strict JSON parsing. Reject duplicate JSON keys before normal parsing loses them. Check bounded strings/arrays/bytes, UTC dates, known enum values, and explicit nulls for unknown values. Publish stable schema IDs; document any change to this draft with migration fixtures.

2. In `packages/cli/src/project/`, compile `project.json`, `intents.jsonl`, `capabilities.jsonl`, `sources.jsonl`, and `recipes.json`. Resolve identifiers, verify evidence files against their receipts, and separate useful warnings from live execution blockers. Freeze only valid executable conditions; unavailable credentials do not prevent saving a draft.

3. Expand the manifest from explicit case/variant/repetition/condition selections. A condition's mode is immutable; do not expose a run-time flag that changes fixture to live. Generate collision-resistant IDs from structured canonical inputs and keep exact file-byte digests distinct from semantic hashes. Write frozen experiments with exclusive creation, a digest sidecar, and explicit lineage.

4. Implement a single-writer journal, attempt lifecycle, and per-slot terminal disposition. Record a started attempt before dispatch. An interrupted dispatch has uncertain external effects until evidence resolves it; resume must not blindly reissue it. Preserve incomplete tails as diagnostics, rebuild completed state, and require an explicit declared recovery action.

5. Implement a provider-free fixture adapter that yields the supplied synthetic observations. It should exercise the same controller/journal/report paths as live adapters. Do not invent live-looking provider generation IDs, citations, usage, or model names. Produce an actual report from the fixture journal.

6. Implement deterministic report aggregation and replay. Report valid answers, no-feature captures, healthy budget failures, technical failures, canceled/skipped slots, and dimensional judgements separately. Replay validates every referenced receipt, reuses captured semantic labels, and has network access disabled in tests.

## Proposed commands

These commands become available through implementation:

```sh
intent-lab init --example maple-docs --project .intent-lab/projects/maple-demo
intent-lab project validate --project .intent-lab/projects/maple-demo
intent-lab experiment preview --project .intent-lab/projects/maple-demo
intent-lab experiment freeze --project .intent-lab/projects/maple-demo
intent-lab run --experiment <returned-frozen-experiment-path>
intent-lab replay --run <returned-run-directory>
intent-lab report --run <returned-run-directory>
bun test packages/core packages/cli
```

## Validation and acceptance

- The four-slot fixture reports two valid answers, one fully captured healthy budget failure, and one injected provider error. Capture coverage is 3/4; target mentions among valid answers are 1/2; discovery yield over all four slots is 1/4. The fixtures are explicitly labelled synthetic.
- A correct alternative remains a user-task success and target-discovery miss. Unknown real outcomes remain unknown.
- Removing any declared result prevents a complete report. Adding an undeclared or duplicate terminal result fails integrity. A changed receipt hash fails replay.
- Repeated freeze of the same inputs returns the same immutable experiment identity without overwriting. A changed prompt, condition, budget, or source creates a successor identity. Running again creates a new run.
- A retry-enabled test retains failed attempts, selects by the declared rule, and reports first-attempt and recovered coverage. A quality failure is not retried.
- Semantic rejudging creates a separate artifact; ordinary replay calls no model. Private source paths and secrets cannot leak into the public report shape.

Record actual command output, report digests, and failure messages in the PR. A schema-only pass does not complete this plan; the journal-to-report path must run.

## Recovery and idempotence

Never repair a run by deleting unfavorable records. A malformed final journal line can be quarantined with its byte digest; preserve the original and create a recovered view with a reason. Schema migrations write a new version and lineage. Exclusive-create conflicts return the existing matching artifact or an actionable collision error. Leave source fixtures unchanged when reproducing negative cases.

## Completion

The acceptance report is readable without a dashboard and reproducible without credentials. This unlocks the wizard, OMP adapter, evidence grader, external import, and recipe work through stable interfaces.

## Evidence and deviations

To be filled during implementation: commit, toolchain, exact commands, fixture/report digests, observed failures, and any contract changes. No runtime evidence is claimed in this specification.
