# Product and architecture

## Product thesis

Answer Engine Optimization is useful when an audience can find an appropriate option, understand its supported claims, and reach a useful outcome. Intent Lab makes that route inspectable. It connects the operator's objective to the audience's task, the available evidence, the observed answer, and a concrete next change.

The operating loop is **discover intent → establish proof → observe discovery → test next steps → observe outcomes → choose one change → repeat**. Each arrow needs evidence or an explicit unknown. The system must be useful for a person who has a single website and for a developer testing an agent integration.

### First-class users

| User | Operator objective | Audience job | Possible first useful outcome |
| --- | --- | --- | --- |
| Independent developer | Help suitable developers find a library | Parse a malformed CSV safely | Example command returns the expected parsed rows |
| Local service | Receive relevant enquiries | Find a repairer serving this postcode | Qualified enquiry delivered to the right service |
| Consultant or creator | Attract fitting work or readership | Identify expertise for a specific problem | Relevant case study found, then suitable enquiry or subscription |
| SaaS/product team | Improve qualified adoption | Complete a task under constraints | Supported setup and a task-specific result |
| Researcher | Understand a category's answer patterns | Compare suitable approaches | Grounded comparison with evidence and limitations |

These are product scenarios, not observed demand. A generic `entity` can be absent in research mode. A recipe can be automated, manual, or unavailable. MCP is one optional recipe transport.

## Product surfaces

1. **Wizard skill:** interviews the operator, proposes cases, explains unknowns, and compiles files. It is allowed to know the target entity and private project context.
2. **CLI/controller:** validates projects, freezes experiments, budgets runs, starts adapters, writes receipts, grades, and reports. This layer owns sample allocation and permissions.
3. **OMP subject:** receives only the declared user task, neutral system prompt, and permitted neutral tools. It does not receive the operator interview, target-brand scoring criteria, private sources, earlier outcomes, or grader.
4. **Local report:** readable Markdown plus JSON with evidence links. A static HTML report can follow when it improves inspection; no hosted application is required for v0.

The wizard and CLI use the same compiler. A person can edit the project files without using the wizard. A host that cannot invoke tools can still produce a draft and show a proposed command. It must not claim that a command ran.

## Four measurement lanes

| Lane | Subject | Valid conclusion |
| --- | --- | --- |
| Content and recipe | Frozen documents and declared task fixture | Evidence is sufficient for the declared task, or a specific gap exists |
| Controlled discovery | Pinned OMP/model/search configuration | This condition found and used relevant evidence on this sample |
| External observation | Named API or actual consumer surface | That surface displayed this response at this time and context |
| Real outcomes | Imported production/participant evidence | A qualifying event or workflow was observed under its predicate |

Shared intent IDs make the lanes navigable. They do not create causal attribution. An OMP subject using Gemini and a Gemini API grounding request are different conditions; neither reproduces the Gemini consumer application or Google AI Mode.

## Target repository

The future implementation tree is intentionally small:

| Path | Responsibility |
| --- | --- |
| `packages/core/` | JSON-domain validation, IDs, schemas, manifests, append-only journal, replay, grading primitives, report model, export policy |
| `packages/cli/` | Commands, project compiler, run orchestration, budget ledger, fixtures, user errors |
| `packages/omp/` | Pinned worker launch, RPC codec, neutral host tools, capability receipt, lifecycle and isolation |
| `packages/collectors/` | Manual capture import, first direct API adapter, typed evidence conversion |
| `.omp/skills/aeo-wizard/` | Operator-only skill and concise references |
| `examples/` | Synthetic generic projects and provider-free fixture inputs |
| `docs/` | User guide, architecture, measurement glossary, adapter authoring, source attribution |
| `execplans/`, `wayfinder/` | Build records and decision navigation, or later issue-tracker equivalents |
| `schemas/` | Published schema identifiers and migrations |
| `upstream/` | Extraction manifest, licenses, modifications, and behavior provenance |

Use a Bun/TypeScript workspace, with an exact Bun version qualified in Plan 0 and lockfile committed. Prefer a mature JSON Schema 2020-12 validator and ordinary asynchronous TypeScript. Do not carry Effect RC, the Gina SDK, financial adapters, or the AI SDK harness into the new core merely because the ancestor uses them. OMP is an external pinned executable in v0, reached through a narrow process interface.

No domain name, target tool, provider model, business funnel, or customer identifier is baked into `core`. A public example must run without the maintainers' credentials. External provider/model names are user configuration and receipts.

## Data and process boundaries

```mermaid
flowchart TD
  A["Operator and wizard"] --> B["Private project draft"]
  B --> C["Controller and frozen manifest"]
  C --> D["Isolated OMP subject"]
  C --> E["External collectors"]
  C --> F["Docs and recipe fixtures"]
  D --> G["Receipts and journal"]
  E --> G
  F --> G
  G --> H["Grader and report"]
  I["Observed outcomes"] --> H
  H --> A
```

The controller retains the target entity and expected capabilities. For a task-first case, it constructs the subject input from an explicit allowlist: prompt, user constraints, public locale/host context, neutral tools, limits. A prompt intentionally naming the entity belongs in the calibration group. A test must detect entity leakage through tool names/descriptions, filesystem paths, settings, environment, retrieval fixtures, and system prompts.

The grader receives reference evidence after the observation closes. An analyst can propose future cases from historical failures, but cannot add them to the current frozen campaign. A judge's model, rubric, inputs, and output are versioned independently from the subject.

## Local project and artifact storage

Private state lives by default in `.intent-lab/projects/<slug>/`, excluded from Git. Restrict directory access where supported. Keep repository examples separate from user projects. Resolve each user path under the chosen project root; reject traversal and symlinks for managed evidence writes.

The project contains the brief, resumable wizard state, typed project/cases/capabilities/sources/recipes, draft experiments, immutable frozen experiments, append-only runs, and private reports. Public exports are newly constructed from allowed fields. Importing a public example creates a private working copy.

Use JSON/JSONL first. Build SQLite or DuckDB views later if local queries justify them; raw content-addressed receipts remain authoritative. Source graphs and journey graphs are records and relations, not a graph-database requirement.

## Proposed command surface

All commands in this table are implementation targets.

| Command | Behavior |
| --- | --- |
| `intent-lab doctor` | Check toolchain, adapter qualification, keys by presence only, and useful next steps |
| `intent-lab init --example maple-docs --project <path>` | Copy a synthetic example into private state |
| `intent-lab project validate --project <path>` | Validate records and cross-file references without spending money |
| `intent-lab experiment preview --project <path>` | Show selected prompts, slots, limits, capabilities, unresolved inputs |
| `intent-lab experiment freeze --project <path>` | Write immutable experiment and source/config receipts |
| `intent-lab run --experiment <file>` | Execute only the declared condition within recorded authorization |
| `intent-lab import --surface <name> --input <file>` | Validate manual/API evidence without inventing missing fields |
| `intent-lab replay --run <dir>` | Rebuild deterministic results from the journal and recorded judgements |
| `intent-lab grade --run <dir> --rubric <file>` | Produce a new judgement artifact; model judging requires a separate budget |
| `intent-lab report --run <dir>` | Build a readable report with explicit denominators and evidence links |
| `intent-lab compare --baseline <dir> --candidate <dir>` | Enforce comparability and explain unmatched conditions |
| `intent-lab export --run <dir> --reviewed-manifest <file>` | Produce a redacted, source-bound public bundle after export selection |

A recurring schedule is not created merely because a project has a desired review cadence. An automation integration is a separate user-directed capability.

## Scope of v0

Include a fixture-only start, resumable wizard, strict accounting, OMP search/fetch worker, manual external capture, one direct API collector, source-bound deterministic and calibrated semantic grading, generic recipes, outcome import, report comparison, and redacted export.

Defer autonomous SEO rewriting/publishing, web-scale crawling, browser automation across every consumer assistant, production credential provisioning, a hosted multi-tenant service, demand-volume estimation from synthetic prompts, universal rankings, and automatic integrations with analytics vendors. A user can still import existing evidence in the common format.

## Acceptance at product level

Three people with different project types can produce a meaningful brief without knowing the internal schemas. A contributor can reproduce the fixture report without accounts. A live user can see the exact surface, configuration, sample size, technical failures, and observed support for each claim. Every recommended change cites a diagnosed gap. An unknown business outcome remains unknown.
