# Wayfinder — from personal AEO intent to inspectable evidence

## Destination

A reviewable specification for a generic public repository that uses OMP to turn an operator's AEO objective into declared intent experiments, evidence-linked diagnosis, and useful-outcome checks, with a conversational wizard and implementable build sequence.

## Notes

This map follows the decision-index idea in the ancestor's [Wayfinder skill](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/.agents/skills/wayfinder/SKILL.md). The requested destination is a ZIP handoff, so the tracker here is local Markdown plus [index.json](wayfinder/index.json). No live issues are required or created.

The records below are **resolved for this specification as recommended defaults**. They do not claim user ratification, runtime qualification, human judge calibration, paid-run authorization, or publication approval. Source-verified facts are identified in the individual records. Precise questions that remain for implementation live in the tracker; open questions are retrieved from its status/dependency metadata rather than duplicated here.

Implementation work lives in [PLANS.md](PLANS.md). A decision ticket answers a question; an ExecPlan delivers and verifies the resulting behavior.

## Decisions so far

- [What does the product help someone accomplish?](wayfinder/decisions/D01-product.md): compile personal AEO goals into audience tasks, proof, and observable outcomes.
- [What should be extracted from Gina?](wayfinder/decisions/D02-extraction.md): selectively adapt generic evidence primitives and tests into an independent repository.
- [What constitutes a defensible AEO result?](wayfinder/decisions/D03-measurement.md): retain four measurement lanes and explicit denominator/uncertainty semantics.
- [How should the wizard become executable?](wayfinder/decisions/D04-wizard.md): use a resumable operator skill and deterministic compiler with an honest no-key path.
- [How should OMP run the measured subject?](wayfinder/decisions/D05-worker.md): a new pinned RPC worker with neutral tools and actual-process qualification.
- [What is the core data model?](wayfinder/decisions/D06-contracts.md): versioned records, immutable experiments, complete slots, append-only evidence, and replay.
- [How do we recognize useful completion?](wayfinder/decisions/D07-outcomes.md): project-specific recipes and witnessed outcomes with explicit attribution limits.
- [What should the first public release include?](wayfinder/decisions/D08-release.md): a local CLI/skill/fixture experience, narrow live support, and reviewable exports.

## Not yet specified

Real operator usage may expose new recipe/predicate classes or report interactions worth supporting. The exact extension boundaries should follow concrete examples after the first three-domain pilot; do not prebuild a plugin marketplace for hypothetical domains.

After a meaningful held-out corpus exists, the team can choose a more powerful experiment design and uncertainty estimator. The initial smoke sample is deliberately exploratory.

## Out of scope

Hosted SaaS, multi-tenant accounts, automatic SEO content publishing, mass competitive scraping, universal AEO rankings, browser automation across every consumer assistant, recurring schedules created without a user request, live transactions as default recipes, and a requirement to adopt Gina. These are separate efforts if later desired.

## Next route

Start with [Foundation and extraction](execplans/00-foundation-and-extraction.md), then [Contracts and replay](execplans/01-contracts-and-replay.md). The open tracker questions are implementation/release gates and do not prevent building the provider-free path. See [tracker rules](wayfinder/README.md) to query the frontier.
