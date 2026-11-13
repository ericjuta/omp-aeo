# Intent Lab

A private, evidence-bound toolkit for intent discovery and answer-engine experiments. Built on Bun/TypeScript with an optional, isolated OMP subject runtime.

**The default is offline and synthetic.** It does not measure your site's live visibility. Controlled OMP answers, provider API answers, manually captured consumer answers, and production outcomes remain separate evidence. No command publishes, installs global skills, or performs production writes.

## New here?

Start with the [documentation home](docs/README.md) and [keyless quickstart](docs/onboarding/quickstart.md). They explain the project without prior context, show expected results, and cover reports, your own project, optional live runs, troubleshooting, and contributing. The [onboarding and release checklist](docs/onboarding/checklist.md) separates available guidance from remaining public-release work. The repository remains private until explicitly published.

## First run — no keys

Requires Bun 1.4.4. From this source checkout:

```sh
bun install --frozen-lockfile
bun run intent-lab init --example maple-docs --project .intent-lab/projects/demo
bun run intent-lab project validate --project .intent-lab/projects/demo
bun run intent-lab experiment preview --project .intent-lab/projects/demo
bun run intent-lab experiment freeze --project .intent-lab/projects/demo
```

Use the returned frozen file path, then the returned run directory:

```sh
bun run intent-lab run --experiment <frozen-file>
bun run intent-lab replay --run <run-directory>
bun run intent-lab report --run <run-directory>
```

The Maple fixture has four planned slots: two answers, one healthy budget failure, and one provider failure. Coverage is 3/4, mention rate among answers is 1/2, and discovery yield is 1/4. Production completion remains **unknown**, not zero. These values describe authored fixtures, not a measured provider.

Other executable examples: `local-service`, `portfolio`, and `brandless`.

## Start with your own objective

```sh
bun run intent-lab wizard interview --project .intent-lab/projects/my-project
```

Use `/pause` to save and stop; rerun to resume. The repository-scoped OMP operator skill is `/skill:aeo-wizard`. It is never loaded into measured subjects. Structured and expert workflows are in [the wizard guide](docs/wizard.md).

## What is implemented

- Strict versioned JSON contracts, canonical digests, immutable experiment snapshots, exact slot accounting.
- Append-only attempt journals, exclusive writers, uncertainty-preserving recovery, offline replay and successor grading.
- Resumable wizard, deterministic project compiler, four keyless examples.
- Isolated pinned OMP RPC worker, neutral search/fetch tools, bounded capture and actual-runtime qualification procedures.
- Manual consumer-capture import, Gemini Interactions/Search adapter, Brave Search, keyless Exa public MCP search, and SSRF-aware bounded document retrieval.
- Source receipts, citation offset conversion, deterministic grading and [OMP-native judge-role workflow](docs/judging.md), 24 proposed calibration cases.
- Recipe predicates, direct-entry versus discovery evidence, independently replayable production-outcome imports and correction history.
- Paired comparisons and explicit-review, allowlisted exports. No combined AEO score or inferred conversion funnel.

Semantic calibration cases are **proposed, not human-reviewed**. Public semantic accuracy claims and paid/live pilots are not established by offline checks. See [implementation evidence and release gates](docs/implementation.md).

## Commands and operations

```sh
bun run intent-lab --help
bun tools/smoke.ts
```

[Operations](docs/operations.md) covers recovery, grading, imports, comparisons and export. [OMP](docs/omp.md), [collectors](docs/collectors.md), and [evidence and outcomes](docs/evidence.md) document the adapter contracts and limits.

Live execution requires a frozen condition, exact runtime/provider configuration, scoped authorization with expiry and destinations, explicit request/spend limits, and qualification appropriate to the surface. Having an API key is not authorization. Raw evidence stays in ignored `.intent-lab/` directories.

## Repository

| Path                              | Responsibility                                                       |
| --------------------------------- | -------------------------------------------------------------------- |
| `packages/core`                   | Contracts, digests, integrity, grading, recipes, outcomes, reporting |
| `packages/cli`                    | Wizard, project snapshots, journal, budget orchestration, commands   |
| `packages/omp`                    | Cold subject isolation, RPC, pinned-runtime qualification            |
| `packages/collectors`             | Manual/API capture, search and secure fetch                          |
| `schemas`                         | JSON Schema 2020-12 interchange boundary                             |
| `examples`                        | Synthetic projects and proposed calibration data                     |
| `docs/references/intent-lab-spec` | Unchanged imported 66-file specification                             |

CI owns build verification and runs credential-free checks, behavioral tests and the CLI smoke. Local verification commands are recorded in the implementation log.

## License and provenance

Apache-2.0; see [LICENSE](LICENSE). Selective canonical JSON extraction is attributed in [upstream/NOTICE](upstream/NOTICE), with exact source hashes in [upstream/extractions.json](upstream/extractions.json). Other components are independently implemented, not a dependency on `@askgina/evals`. See [provenance](docs/provenance.md).
