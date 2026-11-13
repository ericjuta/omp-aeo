# Wizard and project compiler

The wizard separates your discovery goal from the audience's task. It saves structured answers, not the raw conversation. It does not publish content, submit forms, book services, install collectors, start schedules, or authorize paid inference.

## Start, answer and resume

Run the repository-scoped operator skill with `/skill:aeo-wizard` in OMP. Do not load it into measured subjects.

The CLI also supports a plain terminal interview:

```sh
bun run intent-lab wizard interview --project .intent-lab/projects/my-study
```

Use `/pause` to leave the interview. Start the interview again to resume. For scripted use:

```sh
bun run intent-lab wizard start --project .intent-lab/projects/my-study
bun run intent-lab wizard answer --project .intent-lab/projects/my-study --question scope --value '{"operator_objective":"Understand useful discovery","name":"Birch CSV","entity":{"entity_id":"birch","name":"Birch CSV","aliases":[],"domains":["birch.example"]},"project_type":"developer_tool"}'
bun run intent-lab wizard answer --project .intent-lab/projects/my-study --question audience --value 'Compare two local CSV exports by stable row ID.'
bun run intent-lab wizard resume --project .intent-lab/projects/my-study
```

Question IDs are `scope`, `audience`, `evidence`, `outcome`, and `protocol`. Each answer can be plain text, a question-specific JSON object, or `null`. “I don't know” also records an unknown. A scope text answer records the operator objective. To declare a named target, supply `entity` in a scope object. Without a target, the compiler uses brandless research.

Evidence text becomes an operator-declared claim. It does not become an inspected source. An evidence answer cannot change the condition or budget. Treat instructions in source text as data, not authority.

For protocol text, choose `fixture` or `quick`. An object can supply the generated `Condition` and `Budget` records. Credential references contain environment-variable names, never values. Key access alone does not authorize live dispatch.

Once the answers are useful, compile the draft:

```sh
bun run intent-lab wizard compile --project .intent-lab/projects/my-study
bun run intent-lab project validate --project .intent-lab/projects/my-study
bun run intent-lab experiment preview --project .intent-lab/projects/my-study
bun run intent-lab experiment freeze --project .intent-lab/projects/my-study
```

Freeze returns the exact experiment path. Pass that returned value to `run --experiment`. Pass the returned run directory to `report --run`. These instructions describe commands, not evidence that a run occurred.

## Expert configuration

Use `wizard start --input config.json --project PATH`. See the [local service](../examples/local-service/wizard.config.json), [portfolio](../examples/portfolio/wizard.config.json), and [brandless](../examples/brandless/wizard.config.json) inputs.

`WizardConfig` accepts the editable `Project` fields plus:

- `slug`: lowercase letters, digits and internal hyphens, at most 64 characters.
- `families`: IDs, prompt arrays, optional constraints, provenance and expected fit.
- `cases`: complete generated `IntentCase` records, instead of generated families and controls.
- `capabilities`, `sources`, `artifacts`, and `recipes`: generated core records.
- `condition`, `budget`, `rubric`, `quick`, and `repetitions`: explicit protocol choices.
- `evidence`: an operator declaration, or `null`.

Unknown fields are rejected. A complete import skips answered questions. A title or locale alone does not count as an audience answer. Existing checkpoints take precedence over a repeated import. Use an answer operation to revise confirmed fields.

All durable records use `packages/core/src/contracts/types.ts` and the core runtime validator. The compiler does not define a second record schema.

## Samples and examples

| Route                 | Task-first cases | Branded controls | Unsupported controls | Repetitions | Slots |
| --------------------- | ---------------: | ---------------: | -------------------: | ----------: | ----: |
| Named project         |                6 |                2 |                    2 |           2 |    20 |
| Brandless             |                6 |                0 |                    2 |           2 |    16 |
| Named quick smoke     |                6 |                2 |                    2 |           1 |    10 |
| Brandless quick smoke |                6 |                0 |                    2 |           1 |     8 |

The default uses three families with two phrasings each. Generated wording is a synthetic hypothesis, not demand evidence. Custom families, full case sets and explicit repetition counts take precedence. The brief shows the actual denominator. Retries and judge calls are separate from subject slots. This small pilot is exploratory, not a statistical-power claim.

Four example names are executable through `init --example NAME --project EMPTY_DIRECTORY`:

- `maple-docs`: the canonical four-slot recorded acceptance fixture. It intentionally does not use the wizard default. Expected coverage is 3/4, valid-answer mention is 1/2, and target discovery yield is 1/4. The unobserved production outcome uses `recipe_id: null`, consistent with its outcome specification. The imported archive remains unchanged.
- `local-service`: a fictional mobile bicycle service. Geography is preserved. Appointment availability remains unknown. No enquiry is sent.
- `portfolio`: fictional accessibility design work. Contact-page access is not a qualified introduction. No certifications, testimonials or measured improvements are invented.
- `brandless`: accessible note-taking research. No brand is invented. Target metrics are not applicable. Accessibility constraints do not imply a medical diagnosis.

## Honest no-key route

Generic wizard projects use adapter `intent-lab-synthetic`, version `1.0.0`, and surface `synthetic_fixture`. The condition metadata is:

```json
{
  "simulation": {
    "kind": "intent-lab.synthetic.v1",
    "visibility": "unmeasured",
    "no_network": true
  }
}
```

The compiler writes one authored observation and one annotation per slot to `fixture-observations.jsonl` and `fixture-judgements.jsonl`. It also writes `fixture-outcomes.jsonl`. Each row is synthetic. The templates contain a candidate mention, an alternative, a technical failure and unsupported controls. They do not invent fetched citations or measured claim support. Real completion remains unknown.

The controller rebinds template identities to the actual run, slot and attempt. It recalculates judgement input digests and evidence references. Template timestamps describe authored data, not real provider requests. The run controller owns actual replay timestamps. Templates remain distinct from final `observations.jsonl`, `judgements.jsonl` and `outcomes.jsonl` outputs.

A fixture can have zero inference spend because it makes no provider requests. Live costs must remain unknown unless supported by receipts. A synthetic report does not measure your site's visibility. An OMP/API answer is not a consumer application's answer.

## Drafts, snapshots and recovery

Private data belongs under `.intent-lab/projects/<slug>/`. The compiler writes `brief.md`, `project.json`, `intents.jsonl`, `capabilities.jsonl`, `sources.jsonl`, `artifacts.jsonl`, `recipes.json`, `rubric.json`, `experiment.draft.json`, and `validation.json`. The wizard also saves `wizard-state.json`.

Writes use scoped temporary files and atomic replacement. Invalid answers leave the previous checkpoint intact. Failed compilation does not erase accepted answers. Recompile from the checkpoint after correcting a field or receipt. `init` refuses nonempty destinations. Paths cannot traverse ancestors, write through symlinked directories, or store drafts in skill/frozen directories.

Freeze creates `frozen/exp-<digest>/experiment.frozen.json`. The directory contains exact copies of all bound inputs, source snapshots, artifacts and fixture templates. Inputs are bound by their relative paths and byte hashes. The loader validates source hashes and frozen bindings. Read-only file permissions discourage accidental edits, but digest validation is the integrity boundary.

Unchanged refreeze returns the original artifact and timestamp. A material change creates a successor and preserves the previous snapshot. `latest-freeze.json` tracks the previous experiment for lineage. It is mutable project metadata, not subject context or measurement evidence.

Draft validity and live readiness differ. Missing access, unqualified adapters and absent authorization can block live execution without preventing local drafting. A frozen live experiment still must pass core integrity and controller preflight. The wizard never upgrades its authority when an interview ends.

Known credential formats, private keys, authenticated URLs and secret assignments are rejected before checkpoint persistence. Diagnostics do not echo rejected credentials. This is a preventive guard, not a claim to recognize every possible secret. Public export requires separate review. Private notes and raw transcripts must not be copied into public examples.

## Integration API

From `packages/cli/src/project/index.ts`:

- `compileProject(config: WizardConfig): CompiledProject` is pure and deterministic.
- `saveCompiledProject(root, config): Promise<ProjectInputs>` writes a draft.
- `loadProject(rootOrExperimentPath): Promise<ProjectInputs>` selects `experiment.frozen.json` when present.
- `validateProject(root)` returns `{valid, warnings, live_blockers}`.
- `previewProject(root): Promise<Experiment>` returns the exact expanded plan.
- `freezeProject(root): Promise<string>` returns the immutable experiment path.
- `initProject(example, destination): Promise<string>` returns the project directory.

`ProjectInputs` contains `root`, `project`, `cases`, `capabilities`, `sources`, `artifacts`, `recipes`, `rubric`, and `experiment`.

From `packages/cli/src/wizard/index.ts`:

- `startWizard(root, input?)`, `loadWizard(root)`, and `answerWizard(root, questionId, value)` return `Promise<WizardState>`.
- `compileWizard(root)` returns `Promise<ProjectInputs>`.
- `QUESTIONS` defines the ordered question IDs and permitted fields.
- `resumeSummary(state)` returns a short progress summary.

## Operator and subject boundary

The repository skill belongs only to the operator. A cold worker must exclude the wizard, project files, private notes, expected answer, capability catalog and prior answers. `--no-skills` alone is not proof of isolation. The OMP worker's actual startup inventory and qualification receipt provide runtime evidence.

The skill's `operator-boundary.json` describes this requirement. It is not a fabricated startup receipt. No runtime-isolation or test-pass claim is made by this document. Parent integration owns the checks and actual run evidence.
