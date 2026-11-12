# Execution contract and build order

These ExecPlans are implementation instructions for a new public repository. Each plan is a living record: keep its progress, evidence, deviations, and outcomes current as work proceeds. They are separate from Wayfinder decisions.

## Order and parallelism

| Plan | Deliverable | Depends on | Main acceptance gate |
| --- | --- | --- | --- |
| [0 — Foundation and extraction](execplans/00-foundation-and-extraction.md) | Independent workspace, provenance, selected primitives | None | No runtime Gina imports or private data; attributed source provenance |
| [1 — Contracts and offline replay](execplans/01-contracts-and-replay.md) | Strict records, complete accounting, fixture report | 0 | Same evidence reproduces results; missing/duplicate slots rejected |
| [2 — Wizard and compiler](execplans/02-wizard-and-compiler.md) | Resumable interview to project and experiment | 1 | Three different user types produce valid bounded drafts |
| [3 — OMP worker](execplans/03-omp-worker.md) | Qualified RPC subject and neutral tools | 1 | Actual pinned process passes lifecycle, error, leakage, and budget tests |
| [4 — Evidence and grading](execplans/04-evidence-and-grading.md) | Source receipts, claim judgements, docs gate | 1 | Unsupported/incomplete evidence cannot pass as supported |
| [5 — External observations](execplans/05-external-observations.md) | Manual importer and one Gemini API collector | 1; 3 for live OMP comparison | API, consumer UI, and controlled OMP conditions cannot be merged |
| [6 — Recipes and outcomes](execplans/06-recipes-and-outcomes.md) | Generic recipe predicates, outcome import | 1, 4 | Invocation, valid read, and workflow completion remain distinct |
| [7 — Experiments and public release](execplans/07-experiments-and-release.md) | Comparisons, redacted exports, release pilot | 2, 3, 4, 5, 6 | Reproducible denominators and a newcomer can complete the demo |

```mermaid
flowchart TD
  A["Foundation"] --> B["Contracts and replay"]
  B --> C["Wizard"]
  B --> D["OMP worker"]
  B --> E["Evidence and grading"]
  B --> F["External observations"]
  E --> G["Recipes and outcomes"]
  C --> H["Experiment and release"]
  D --> H
  F --> H
  G --> H
```

The fixture path is useful after Plans 0–2. Plans 2–5 can be assigned independently after Plan 1 freezes interfaces. The live release gate additionally needs worker qualification, semantic calibration, and clear outcome limitations.

## Per-plan discipline

Before editing, read the target repository's `AGENTS.md`, this file, the plan, and its linked decision. Use one branch or isolated worktree per plan when several agents work concurrently. Claim a plan in its progress section before work. Avoid overlapping edits to schema definitions without coordination.

Every implementation PR must say what user behavior changes, which invariant it establishes, how it was verified, and what remains unknown. Record actual commands and outcomes; commands below are proposed until they have been executed in the implemented repository.

No plan may convert a proposed default into an alleged user-approved decision. No plan may silently change frozen artifacts, weaken a completeness check to pass a fixture, replace missing evidence with zero, or present synthetic results as live observations.

## Common local checks to implement in Plan 0

From the future repository root:

```sh
bun install --frozen-lockfile
bun run check
bun test
bun run build
```

These commands become real only after Plan 0 adds and tests the corresponding package scripts. Use the pinned lockfile and toolchain. Do not substitute live inference for fixture-based CI. Integration tests must have explicit opt-in credentials and budgets.

## Definition of an executable plan

A newcomer should be able to identify the relevant files, make the change, observe failure before the fix, observe the intended behavior afterward, and recover from partial execution. Explain any unfamiliar terms in the plan. Include dependency contracts by path rather than copying competing definitions.

Update the plan's progress checklist, decision/deviation log, and acceptance evidence in the same PR as its implementation. A plan is complete only when its acceptance gate has been demonstrated. A source-reviewed OMP pin is not a qualified runtime; a schema-valid experiment is not a real demand signal.

## Planning estimate

Estimate **19–29 focused engineering days** for the full first public release, with one experienced engineer and intermittent product/judging review. This is a planning judgment, not a measured commitment. The fixture/wizard milestone should fit roughly 5–8 days; OMP qualification and external access are the major uncertainty. External index changes and real user-outcome observation need additional elapsed time. Parallel work can shorten calendar time after the contracts settle.
