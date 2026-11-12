# Compiler output contract

Use the root `record_type` discriminant and `snake_case` field names. A publisher project has a target entity; personal/category research can set `entity` to `null` under the root schema. Do not invent additional mode values.

The normative definitions are [contracts](../../../specs/02-contracts.md) and [JSON Schema](../../../schemas/intent-lab.schema.json). The paths here map the interaction to those definitions. Do not add a competing version of the schema to the skill. During implementation, update these links for the final skill installation layout and validate them as part of packaging.

All real project state starts under `.intent-lab/projects/<slug>/`, ignored by version control by default. Public examples must use synthetic data prepared for publication. Keep user data outside the skill itself.

| Artifact | Content required by the interaction |
| --- | --- |
| `brief.md` | Operator goal, audience job, outcome, assumptions, scope, next action |
| `project.json` | Stable identity, mode, target or category, destinations, locale, privacy and adapter references |
| `intents.jsonl` | Family and case identities, prompt text, constraints, provenance, controls and split membership |
| `capabilities.jsonl` | Candidate/offering claims, scope, supported modes, limitations, verification status, evidence references |
| `sources.jsonl` | Source pointers and actual inspection/capture receipts; no fabricated timestamps or hashes |
| `recipes.json` | Continuation/verification recipe definitions and predicates; empty if this experiment needs none |
| `experiment.draft.json` | Declared sample, condition identities, references, limits, retries, outcomes and grader |
| `wizard-state.json` | Stage, confirmed values, inferences, unknowns, answered questions, next useful question |
| `validation.json` | Structural and semantic findings, blockers, nonblocking unknowns and readiness |

## Compilation rules

1. Treat normalized records as the durable interface. The assistant explains and proposes; deterministic code validates, canonicalizes, expands slots, freezes, and writes hashes.
2. Never infer evidence provenance from fluent wording. Preserve whether text was supplied by a real participant, paraphrased from an identified observation, or synthesized.
3. Preserve the difference between a declared claim and an inspected supported claim. A URL alone is not a fetched source receipt. Unknown demand must remain unknown.
4. Include the actual chosen denominator. The proposed default expands to 20 target-entity slots or 16 brandless slots; quick-smoke reductions must be explicit.
5. Keep condition identity precise enough to distinguish controlled OMP, a named provider API tool configuration, and a particular consumer observation. A display label is not sufficient identity.
6. Require an outcome witness or an explicit unknown. Do not turn a tool transport success, valid read, or click into a completed audience task.
7. Store credentials through references only. Exclude secret values and unnecessary personal details. Keep raw receipts private by default.
8. Derive frozen identity from the canonical specification and the referenced artifact identities under the root hashing contract. Never invent a hash algorithm or strip measurement fields to make a comparison pass.
9. Draft validation can succeed with nonblocking unknowns. Live readiness is stricter: require implemented adapters, qualified runtime when used, available access, and valid limits.
10. Preserve frozen inputs and prior results. Write a new draft/successor experiment after a material change.

## Planned commands

The root CLI specification controls names and flags. The intended flow is initialize or resume a project, validate it, freeze a condition, run the declared mode, and render a report. An absent executable means the skill can produce a draft, not that it has run an experiment. Do not expose secrets while checking credential availability.
