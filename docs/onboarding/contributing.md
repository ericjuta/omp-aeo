# Contributing from a source checkout

[Documentation home](../README.md)

Start with the [quickstart](quickstart.md). You should be able to explain why the fixture's budget and technical failures are intentional before changing accounting or reporting.

## Repository map

| Directory | Owns |
| --- | --- |
| `packages/core` | Schemas, validation, digests, integrity, grading, outcomes, reports |
| `packages/cli` | Wizard, projects, frozen snapshots, journals, budget orchestration, command wiring |
| `packages/omp` | Cold-worker isolation, RPC transport, runtime qualification |
| `packages/collectors` | Search, fetch, API capture, manual capture |
| `schemas` | JSON Schema interchange contracts |
| `examples` | Synthetic example projects and proposed calibration cases |
| `tools` | Type generation, dependency-boundary checks, offline smoke |
| `docs/references` | Immutable imported specification and design plans |

Adapters depend on core. Core must not depend on an adapter. The CLI connects the packages. Do not introduce a second schema convention for an adapter.

## Before changing behavior

1. Read [AGENTS.md](../../AGENTS.md), the [handoff](../references/intent-lab-spec/HANDOFF.md), and the relevant plan for contract changes.
2. Keep synthetic, controlled-agent, API, consumer, and production evidence distinct.
3. Preserve unknowns, exact slot accounting, and original evidence.
4. Use a deterministic offline reproduction. No default check should need your credentials or paid inference.
5. Keep private experiments under ignored `.intent-lab/` and runtime evidence under ignored `.runtime/`.

For adapter work, start with the [collector contracts](../collectors.md) or [OMP boundary](../omp.md). An adapter must retain provenance, failures, usage uncertainty, and bounded captures. It must not hide retries or substitute a successful-looking response for an error.

## Checks

After installing dependencies, the repository's verification commands are:

```sh
bun run check
bun test
bun run build
bun tools/smoke.ts
```

`check` covers TypeScript and package boundaries. The smoke exercises the offline CLI lifecycle and reviewed export. The explicit OMP runtime test can be skipped without a runtime pin; do not describe a skip as qualification. Runtime setup and qualification are separate, opt-in operations.

If you change the JSON Schema, regenerate TypeScript bindings:

```sh
bun run generate:types
```

Generated types do not replace runtime semantic validation. Add behavioral regression coverage for consumer-visible defects, not tests that only repeat implementation details.

## Preparing a contribution

Describe the behavior change, relevant evidence, checks you actually ran, and remaining limits. Update user-facing documentation and the changelog. Record implementation evidence in [implementation.md](../implementation.md), not in the immutable reference archive.

Never include raw live transcripts or credentials as test fixtures. Use authored synthetic data and label it. Follow the [troubleshooting guide](troubleshooting.md#report-a-reproducible-problem) for sanitized bug reports.

## License and release boundaries

The repository uses [Apache-2.0](../../LICENSE). Preserve [upstream attribution](../../upstream/NOTICE) and [extraction provenance](../provenance.md) when modifying derived code.

Source-checkout use does not imply a registry release, stable compatibility promise, or public security-response SLA. Schema compatibility, versioning, security reporting, and public packaging policies need an explicit maintainer decision before release. See the [checklist](checklist.md).
