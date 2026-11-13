# Create your own project

[Documentation home](../README.md)

Complete the [keyless quickstart](quickstart.md) first. Your own project also starts synthetic unless you deliberately configure and authorize a live condition.

## Prepare five things

1. **Objective:** What do you want to learn? For example, whether an audience can discover documentation for a specific task.
2. **Audience task:** What would that person ask without knowing your brand? Keep this separate from your desired result.
3. **Evidence:** Which public sources support your claims? Your own claim is not an independently inspected source.
4. **Outcome:** What would completion look like, and what retained evidence could prove it?
5. **Protocol:** Start with `fixture`. Use `quick` for a smaller synthetic pilot. Neither choice measures live visibility.

If you do not have a target entity, use brandless research. Record unknowns rather than inventing a business, capability, or conversion event.

## Interview, pause, and resume

```sh
bun run intent-lab wizard interview --project .intent-lab/projects/my-project
```

Answer the prompts. Enter `/pause` to save and stop. Run the same command to resume.

The wizard stores structured answers, not the raw conversation. Never enter API keys, personal customer records, or private transcripts. Credential references are environment-variable names, not credential values.

## Compile and inspect

```sh
bun run intent-lab wizard compile --project .intent-lab/projects/my-project
bun run intent-lab project validate --project .intent-lab/projects/my-project
bun run intent-lab experiment preview --project .intent-lab/projects/my-project
```

Read `.intent-lab/projects/my-project/brief.md`. Check the objective, tasks, target, source evidence, slot count, and budget. Generated task wording is a hypothesis, not proof of actual audience demand.

Freeze only when these choices match your intent:

```sh
bun run intent-lab experiment freeze --project .intent-lab/projects/my-project
```

Use the returned path with `run --experiment`, as in the quickstart. A valid draft is not necessarily ready for live execution. Review any live blockers instead of assuming freeze grants authority.

## What to do after a report

- Change the draft and freeze a successor to test a different input. Preserve the previous experiment.
- Use [operations](../operations.md) for verified comparisons and reviewed exports.
- Use [collectors](../collectors.md) to import real consumer answers without relabeling them as controlled OMP runs.
- Read [live-run safety](live-runs.md) before connecting a model or retrieval provider.

The [wizard reference](../wizard.md) covers structured imports, question IDs, expert settings, and the optional OMP operator skill. The operator skill is never part of a measured subject's context.
