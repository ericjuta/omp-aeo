# Intent Lab — public repository specification

**Status:** implementation handoff, 11 November 2026. `intent-lab` is a working name; repository and package-name availability have not been checked. This archive contains specifications, decision records, executable implementation plans, schema examples, and a complete wizard-skill blueprint. It does not contain the implemented eval runtime.

## The product

Help a person turn their own AEO question into a reproducible experiment: understand the audience's job, observe how an answer surface discovers and describes relevant options, test the path to a useful outcome, and choose a change supported by evidence.

The user can be a solo developer, writer, local business, product team, or researcher. They bring their own entity, sources, intent, locale, and outcome. Gina is an engineering ancestor and optional future example, never a required brand, account, domain, tool catalogue, or activation predicate.

The primary interface is a conversational **AEO wizard** in the operator's OMP session. The durable interface is a local project and frozen experiment. OMP runs cold discovery subjects in separate workers. The first experience uses recorded synthetic fixtures and costs no inference money. A live experiment requires a qualified runtime and explicit limits.

## Start here

| Need | Read |
| --- | --- |
| Understand the route and decisions | [WAYFINDER.md](WAYFINDER.md) |
| Hand this archive to an implementation agent | [HANDOFF.md](HANDOFF.md) |
| Follow the build order | [PLANS.md](PLANS.md) |
| Review the product and repository shape | [Product and architecture](specs/01-product-and-architecture.md) |
| Check data and lifecycle contracts | [Contracts](specs/02-contracts.md) and [JSON Schema](schemas/intent-lab.schema.json) |
| Inspect the OMP boundary | [OMP worker](specs/03-omp-worker.md) |
| Walk through the wizard | [Wizard specification](specs/04-wizard.md) |
| Decide what to take from Gina | [Extraction map](specs/05-extraction.md) |
| Evaluate what a result actually establishes | [Measurement](specs/06-measurement.md) |
| Prepare a public release | [Operations and release](specs/07-operations-and-release.md) |
| Check the research | [SOURCES.md](SOURCES.md) and [source lock](evidence/askgina-source-lock.json) |
| Review what was verified | [VALIDATION.md](VALIDATION.md) |

## Intended first user flow

1. Open the repository in OMP and invoke `/skill:aeo-wizard` after the implementation has installed its project skill.
2. Explain the project, audience problem, and desired first useful outcome in ordinary language.
3. Review a short brief, explicitly labelled hypotheses, a small prompt set, and a sample/budget preview.
4. Run the offline demo or freeze a declared live condition.
5. Read a report with evidence for discovery, claim support, next steps, completion, and coverage.
6. Change one thing and compare like-for-like conditions. A later external observation remains observational unless the design supports a stronger conclusion.

The proposed CLI is `intent-lab`. Every `intent-lab` or `bun` build/test command in this archive is an implementation target, not a claim that a binary is supplied. The archive's only executable utility is [tools/validate_spec.py](tools/validate_spec.py), for validating the handoff itself.

## Delivery inventory

- Eight decision records and a Wayfinder index.
- Eight ExecPlans, with dependencies, concrete tasks, acceptance criteria, and recovery instructions.
- A public-repository layout, adapter contracts, measurement definitions, data schema, and fixture examples.
- An OMP wizard blueprint with its interview and compiler guidance. The blueprint is deliberately named `SKILL.md.template`; implementing it is ExecPlan 2. No personal skill installation is performed by this archive.
- Source pin and extraction receipts, including the existing docs-completeness defect.
- A negative fixture that ensures incomplete runs do not produce a clean report.

## Recommended first release

Ship one complete path: **wizard → project → frozen fixture experiment → journal → deterministic report**, then qualify OMP and one live search/fetch condition. Include manual external-answer import from the beginning; add one API collector afterward. Keep all measurement lanes separately labelled.

Build the generic primitives with ordinary TypeScript and JSON Schema. Selectively port the proven hashing, journal, replay, and publication behaviors from `askgina/plugins`. Build a new OMP RPC adapter and an AEO grader. Maintain upstream attribution and exact extraction provenance.

Do not make a dashboard, SaaS account, database server, SEO crawler farm, automatic content publisher, or multi-provider benchmark leaderboard a prerequisite. Those are later projects if real usage justifies them.

## Boundary of this handoff

No source repository has been published, no Notion/GitHub issues have been created, no provider credentials have been used, and no live AEO result is claimed. The public source snapshots were inspected; the OMP candidate has not been runtime-qualified here. All example demand and results are explicitly synthetic.
