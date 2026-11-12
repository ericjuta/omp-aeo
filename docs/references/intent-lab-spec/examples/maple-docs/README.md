# Maple CSV: synthetic contract example

This is a **hand-authored synthetic fixture**, using an imaginary product and the reserved `maple.example` domain. It is data for implementing and testing the controller. No CLI, model, search provider, recipe engine, or real package ran to produce these records.

The example deliberately uses two selected case/variant rows, two repetitions, and one fixture condition: **four planned slots**. It is smaller than the wizard's proposed 20-slot default because its purpose is to show accounting and evidence contracts.

| Files | Role |
| --- | --- |
| `project.json`, `intents.jsonl`, `capabilities.jsonl` | Operator objective, audience task, declared synthetic cases and proof |
| `source-quickstart.md`, `sources.jsonl` | Fixture document and exact byte receipt |
| `recipes.json` | Versioned expected result and input schema |
| `recipe-result.json`, `artifacts.jsonl` | Explicitly synthetic recorded output and receipt; not an actual execution claim |
| `rubric.json`, `experiment.frozen.json` | Frozen sample, source/config/rubric identities, limits and dimensions |
| `observations.jsonl`, `dispositions.jsonl` | Synthetic attempted observations and exactly one closure per planned slot |
| `judgements.jsonl`, `grade-set.json` | All seven dimensions and the explicit selected judgement set |
| `outcomes.jsonl` | Real developer completion remains unknown |
| `wizard-state.json` | A resumable checkpoint using the stored stage vocabulary |
| `expected-metrics.json`, [expected-report.md](expected-report.md) | Expected deterministic aggregation |
| `incomplete-case.json` | Negative mutation recipe; not a valid run |

The example has a supported target recommendation, a useful alternative, an injected provider error, and an injected healthy budget exhaustion. All provider request/token/cost values are zero because these are authored fixtures. Repeating them provides no evidence of model variability or user demand.

The validator checks schema shape, input/source/artifact hashes, identity recipes, slot accounting, selected judgements, evidence references, expected metrics, and rejection of missing/duplicate results. Actual runtime behavior belongs to the ExecPlans.

Run from the specification archive root with Python 3 and `jsonschema` available:

```sh
python3 tools/validate_spec.py
```

The future implemented `intent-lab init --example maple-docs` flow will copy a corresponding synthetic example into private project state. It must keep its synthetic label visible.
