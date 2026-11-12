# ExecPlan 07 — Run the pilot, compare honestly, and prepare the public repository

## Purpose

Turn the assembled parts into a coherent contributor and user experience. A newcomer can complete the no-key flow, a bounded live pilot can be inspected end to end, and a redacted report can be exported without exposing private project state.

## Context and dependencies

Depends on Plans 2–6 plus their foundational gates. Use [operations and release](../specs/07-operations-and-release.md) and the [Wayfinder](../WAYFINDER.md). This plan prepares a release; actual public publication follows the active user's authorization and chosen owner/name.

## Progress

- [ ] Implement comparison compatibility checks and experiment lineage.
- [ ] Finish evidence-linked Markdown/JSON reports and cost display.
- [ ] Implement allowlisted public export and correction/withdrawal metadata.
- [ ] Run three-domain newcomer and wizard acceptance checks.
- [ ] Qualify one bounded live condition if authorized.
- [ ] Review source attribution, documentation, examples, and packaging.
- [ ] Prepare a concrete release candidate and record gates.

## Implementation steps

1. Implement comparison around explicit baseline/candidate manifests. Verify case-family, cohort, surface, model/runtime, source treatment, retry/budget, and rubric compatibility. A deliberate changed factor is an intervention; unexplained differences make the comparison descriptive or blocked. Preserve case-level pairs and unmatched observations. Small exploratory samples show counts and uncertainty rather than unsupported significance claims.

2. Complete report rendering with the sections required in measurement.md. Link every metric to its source observations and every recommendation to a diagnosed gap. Show conditions and synthetic/live labels in headings and machine fields. Show all denominators, technical exclusions, estimated/observed/unknown spend, and outcome limits.

3. Build public export from a new allowlisted object tree. Exclude secrets, user identity, private prompts, raw source dumps, credential paths, signed URLs, personal project locations, and raw transcripts by default. Scan the candidate export and present selected fields/artifacts for review. Bind exports to source hashes. A corrected export names what it supersedes; a withdrawn export retains a machine-readable withdrawal record.

4. Run the wizard with a developer-tool, local-service, and portfolio scenario. Include no keys, missing proof, category research without an entity, resumed setup, expert config, unsupported capabilities, and a private claim that must stay out of export. Have at least one fresh contributor follow README from a clean checkout. Fix usability failures before adding more collectors.

5. If live execution is authorized, run one pinned OMP condition on the frozen smoke sample, with a single selected search provider, model, locale, and declared budget. Record first-attempt coverage, failures, receipts, and actual costs. A live result may be null or negative. Do not increase the sample until a favorable result appears. Manual/API observation samples remain separate.

6. Demonstrate one controlled content change using frozen retrieval fixtures and a matched direct-entry recipe control. The report must name what changed and the observable effect under the controlled condition. If observing external answers before/after, label that evidence observational and preserve capture timing.

7. Prepare release documentation, dependency/license notices, security contact or reporting instructions, schema compatibility policy, example-data provenance, and adapter-authoring guide. Pin verified installation/runtime requirements. Never document unpublished package names as installable. Provide source-checkout instructions first until a registry package exists. Package the wizard at its verified OMP path and test interactive invocation separately from cold workers.

## Proposed commands

```sh
bun run check
bun test
bun run build
intent-lab compare --baseline <baseline-run> --candidate <candidate-run>
intent-lab export --run <run-directory> --reviewed-manifest <export-selection.json>
```

Use the actual release artifact in the clean-checkout acceptance check. Provider credentials must be absent from default CI. Publication commands belong in the implementation's reviewed release checklist once the repository owner and destination are known.

## Validation and acceptance

Every default command works without maintainers' private accounts. The no-key demo is offline and labelled synthetic. The wizard produces valid projects for all three domains and brandless research. Exact OMP qualification evidence is published for supported pins; unsupported versions fail preflight with a clear remedy. Optional provider tests are labelled and opt-in.

Public export fixtures contain planted secrets, identifying notes, query-string tokens, and split-delta examples; none may survive. Test allowlists rather than relying only on secret-pattern scans. A complete report with unfavorable results can be published as readily as a favorable one. Correction/withdrawal preserves history and source identity.

A four-slot incomplete run cannot produce a clean public report. A comparator refuses to call a multi-factor change a causal improvement. An external observation is never labelled an OMP test and vice versa. Outcome unknowns remain visible.

## Recovery

Use a release-candidate tag and immutable artifacts; do not overwrite published files silently. If an export is wrong, revoke or withdraw it through the chosen publication mechanism and create a correction record. Do not force-push upstream history or discard source provenance. Provider breakage disables the optional adapter; the offline wizard/demo remains usable.

## Completion and evidence

The release candidate includes a recorded clean-checkout walkthrough, fixture/report digests, source notices, wizard evaluation results, runtime qualification status, and any authorized live pilot evidence. Remaining optional integrations are documented as future work. The maintainer can review a concrete public repository candidate without reopening product or measurement fundamentals.
