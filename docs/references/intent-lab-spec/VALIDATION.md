# Handoff validation

## What was checked

The public ancestor and pinned OMP source were inspected. The specification received a separate contract-consistency review, followed by a bounded recheck of the reported issues. A separate usage exercise applied the wizard blueprint to an open-source CSV-library brief with no model keys or analytics; it produced a useful narrow draft and did not fabricate capabilities or executed results. That exercise used an earlier draft, so it is behavioral feedback, not a claim that the final implemented skill passed an end-to-end runtime test.

The pack's [validator](tools/validate_spec.py) was executed against the final typed synthetic example and local links. Its machine-readable result is [spec-validation.json](evidence/spec-validation.json).

Checks include:

- JSON Schema 2020-12 validity and every typed fixture record.
- Exact source/artifact/input hashes, condition and experiment identity recipes, and freeze-time invariance.
- Valid case/variant pair expansion, complete slot dispositions, explicit selected grade set, and all seven required dimensions.
- Citation bounds and evidence references.
- Expected accounting metrics and a synthetic recipe-result witness.
- Negative cases for missing/duplicate slot closures, missing selected observation, missing judgement, missing dimension in both semantic/schema checks, rubric drift, and incomplete no-feature capture.
- An undispatched slot without fabricated attempts or observations.
- Local Markdown links, Wayfinder record/gate paths, eight ExecPlans, and blueprint checkpoint naming.

## What the check establishes

The handoff is internally navigable and its concrete example matches its stated schema, identity and accounting rules. The supplied fixture reducer is intentionally small and is not the future production controller or general-purpose grader.

The archive contains **specification and authored fixtures**. No `intent-lab` CLI, installed OMP wizard, paid provider experiment, live recipe, runtime-qualified OMP image, semantic judge calibration, or public repository publication is claimed. Those outcomes have explicit acceptance gates in the ExecPlans.

`MANIFEST.sha256` binds every delivered file except itself. It supports archive-content verification; it is not a signature or proof of source authenticity.
