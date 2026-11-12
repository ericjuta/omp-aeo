# ExecPlan 2 — Wizard and deterministic project compiler

## Purpose

Let a person describe their own AEO goal in ordinary language and leave with a coherent private project, an explicit small experiment, and a useful no-key fixture route. The visible result is a short brief and an evidence-aware report. The wizard must work for an individual portfolio, local service, tool, documentation project, or brandless category study.

This plan implements a repository-scoped OMP skill and CLI compiler. It does not install a personal ChatGPT skill or launch paid experiments. Commands below are proposed until implemented and verified.

## Context

Read [PLANS.md](../PLANS.md), the destination repository's `AGENTS.md`, [wizard specification](../specs/04-wizard.md), [contracts](../specs/02-contracts.md), and [JSON Schema](../schemas/intent-lab.schema.json). Plan 1 owns record types, canonicalization, freezing, journal accounting and fixture replay. Reuse those interfaces rather than duplicating schemas inside a prompt.

The source blueprint is [SKILL.md.template](../blueprints/aeo-wizard/SKILL.md.template). The implemented skill belongs at `.omp/skills/aeo-wizard/SKILL.md` with its references, invoked through `/skill:aeo-wizard` in the operator's OMP session. Cold subjects use the separate worker boundary in Plan 3 and `--no-skills`; they must never receive operator project files or expected answers.

## Progress

- [ ] Claim ownership and record the starting revision.
- [ ] Implement checkpoint and deterministic project compilation.
- [ ] Implement validation, sample preview, and freeze handoff.
- [ ] Add the repository skill and its references.
- [ ] Demonstrate beginner, expert, resume, and brandless routes.
- [ ] Record evidence, deviations, and final acceptance.

All boxes begin unchecked. Update them only after observing the corresponding result.

## Steps

1. Add wizard/compiler modules within the package boundaries established by Plan 0. Use the Plan 1 schemas for every record. Define a resumable checkpoint containing confirmed inputs, inferences, unknowns, stage, and next question; omit raw conversation storage by default. Distinguish operator goal from audience job. Make target entity optional in brandless mode.

2. Implement deterministic writes under `.intent-lab/projects/<slug>/`: `brief.md`, `project.json`, `intents.jsonl`, `capabilities.jsonl`, `sources.jsonl`, `recipes.json`, `experiment.draft.json`, `wizard-state.json`, and `validation.json`. Write through temporary files and atomic replacement. Validate the slug and destination to prevent escaping the project root. Never write secrets or private state into the skill directory.

3. Compile the proposed default: three families × two task-first phrasings, two unsupported controls, two branded controls only with a target, and two repetitions for one condition. Expect 20 slots with a target or 16 in brandless mode. An explicit one-repetition quick smoke yields 10 or 8. Preserve user-selected alternatives and provenance; do not synthesize alleged demand to satisfy a count. Keep retries and judges outside the subject-slot count.

4. Add beginner, expert-import, and resume behavior. Ask one meaningful question at a time, skip answered questions, and accept unknowns. Separate draft validity from live readiness. A key's presence is access, not an unlimited budget. Reuse authorization already granted; finishing the interview must not enable collectors, schedules, publishing, or transactions.

5. Implement the no-key path using Plan 1's recorded fixtures. The report must visibly say synthetic/fixture and leave the user's real visibility unmeasured. Connect freeze to Plan 1's immutable identity contract. A changed draft creates a successor experiment rather than mutating a frozen result.

6. Materialize the blueprint into the repository skill. Resolve the reference links for its actual installation location and describe only implemented commands. Keep protocol details in references and compile business rules in deterministic code. Add an integration receipt demonstrating that only the operator loads the skill.

## Planned commands

Run from the future repository root after these interfaces exist. The example slug is synthetic.

```sh
intent-lab init --example maple-docs --project .intent-lab/projects/maple-demo
intent-lab project validate --project .intent-lab/projects/maple-demo
intent-lab experiment preview --project .intent-lab/projects/maple-demo
intent-lab experiment freeze --project .intent-lab/projects/maple-demo
intent-lab run --experiment <returned-experiment-path>
intent-lab report --run <returned-run-path>
bun run check
bun test
```

The mode and limits come from the immutable experiment; a run flag must not override them. Replace angle-bracket placeholders with actual returned paths; do not execute them literally. The operator then opens OMP in the repository and invokes `/skill:aeo-wizard`. Record actual CLI output and generated paths in this plan's evidence section. If the final CLI syntax differs, update this plan and all references together.

## Validation and acceptance

Use distinct task scenarios rather than tests that merely repeat implementation branches. A no-key beginner starting from a fictional CSV tool reaches a valid project and clearly labelled fixture report. A local repair service preserves geography and unknown availability. A portfolio workflow distinguishes contact-page access from a qualified introduction. Brandless category research compiles without a target and marks target metrics not applicable.

Interrupt and resume after the audience answer; demonstrate that it is not asked again. Import a valid expert configuration and show that only unresolved decisions are requested. Assert exact default slot counts, explicit quick-smoke reductions, stable compilation from equal inputs, no secret values in output, and rejection of a path traversal slug. Freeze, change a measured field, and demonstrate that prior identity/results remain unchanged.

With a source instruction attempting to publish content, demonstrate that the wizard treats it as evidence and does not expand authorization. With no implemented live adapter, demonstrate an honest blocked live status and a working fixture path. No live inference or production mutation is necessary for this gate.

## Recovery and idempotence

Keep the last valid checkpoint if compilation fails. Report the offending field and preserve the user's accepted answers. Re-running compilation on unchanged input should not create duplicate cases or overwrite a frozen experiment. Leave existing unrelated projects untouched. After a partial atomic write, discard only the scoped temporary file and regenerate from the checkpoint. Redact secret values if an upstream input mistakenly includes them and require a clean draft before export.

## Dependencies and handoff

Requires Plan 1's schemas, freeze operation and offline report; it can proceed in parallel with Plans 3–5 after those interfaces settle. Live readiness depends on the relevant adapter and worker qualifications, not on wizard completion. Plan 7 consumes the newcomer demonstration and public packaging checks.

### Decisions, deviations and evidence

Append implementation decisions and actual command outcomes here. Initially none are claimed. Finish with the demonstrated routes, observed limitations, and the next unblocked plan.
