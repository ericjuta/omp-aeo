# Source register

Inspected on **11 November 2026**. This handoff uses public source code and primary product documentation. The earlier Gina-specific plan supplies the continuity of intent; private Notion content, task IDs, customer data and internal account details are not needed or included in this generic specification.

## Engineering ancestor: askgina/plugins

Pinned commit: `d42106bc4d2c23a5eb69bc44b473c255de04d2df`.

| Source | What it supports |
| --- | --- |
| [Eval README](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/README.md) | Existing eval/replay/publishing workflow, qualified historical OMP notes and caveats |
| [Package dependencies](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/package.json) | Bun, Effect RC, AI SDK and Gina workspace coupling |
| [Canonical JSON](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/canonical-json.ts) | Small digest/serialization primitive suitable for selective adaptation |
| [Trial journal](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/trial-journal.ts) | Durable run/attempt lifecycle and evidence binding precedent |
| [Configuration](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/configuration.ts) | Source/runtime/configuration provenance pattern |
| [OMP adapter](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/omp-harness.ts) | ACP path, Gina tool inventory, skill staging and teardown |
| [Local sandbox](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/local-harness-sandbox.ts) | Ordinary host processes are not isolation |
| [Grading](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/grading.ts) | Existing standard verdicts focus on tool/skill behavior |
| [Publication](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/src/publication.ts) | Reviewed source-bound publication and correction pattern |
| [Docs comparator](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/tools/docs/sweep/compare.mjs) and [baseline](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/tools/docs/sweep/baseline-2026-10-20.json) | Reproduced six-result/68-page completeness defect |
| [Frozen rubric](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/tools/docs/sweep/rubric.json) | Page-role, self-service, UI-only and drift criteria to generalize |
| [Wayfinder](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/.agents/skills/wayfinder/SKILL.md) | A decision-question index, separate from build execution |
| [Root license](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/LICENSE) and [eval license](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/packages/evals/LICENSE) | Apache-2.0 source notices to preserve on extraction |

The local source checkout was used for inspection when the browsing renderer could not fetch GitHub pages. The [source-lock JSON](evidence/askgina-source-lock.json) records the exact file bytes inspected. No implementation source was copied into this specification pack. The extraction plan records how a future implementation should preserve provenance.

## OMP candidate

Source candidate: **18.18.9**, commit `50da2d357039404a81d7c64622740ce13e4c54b4`. The package metadata and source documentation were inspected at that commit. This is a concrete candidate for qualification, not a statement that its executable has been tested here.

| Primary source | Relevant contract |
| --- | --- |
| [RPC](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/rpc.md) | Framing, host tools, command correlation, prompt results and settling |
| [RPC implementation](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/packages/coding-agent/src/modes/rpc/rpc-mode.ts) | Concrete event/state behavior behind the worker specification |
| [CLI](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/cli-reference.md) | Supported launch flags and modes |
| [Skills](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/skills.md) | `.omp/skills/<name>/SKILL.md` and `/skill:<name>` invocation |
| [Settings](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/settings.md) | Retry, fallback and auxiliary behavior controls |
| [Environment](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/environment-variables.md) | Filesystem/environment resolution and profile caveats |
| [Models/authentication](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/models.md) | Provider/model configuration and credential resolution |
| [Package metadata](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/packages/coding-agent/package.json) | Version and runtime requirements |

The [OMP source lock](evidence/omp-source-lock.json) gives inspected paths and digests. The previous plan's [18.18.0 RPC snapshot](https://github.com/can1357/oh-my-pi/blob/b5a6b2f7e5b6606b6562e678ead83f21738f34a0/docs/rpc.md) remains a historical reference. Do not silently compare old ACP and new RPC results as one condition.

## External primary documentation

- [Google Search: AI features and your website](https://developers.google.com/search/docs/appearance/ai-features): ordinary SEO requirements, no special AI markup, and Web reporting context.
- [Gemini: Grounding with Google Search](https://aistudio.google.com/docs/google-search): current grounding workflow, Interactions response/citation structure, search metadata, and provider requirements. Endpoint, revision, model availability and pricing must be checked again when implementing the optional adapter.
- [Brave Web Search API](https://api-dashboard.search.brave.com/app/documentation/web-search/get-started): query parameters, result-list boundary, locales and explicit reranking controls for the first neutral search adapter.

## Interpretation and limits

Repository/package choice, scope, PR sequence, sample size, work estimate, and metric design are recommendations in this handoff. They are not upstream product claims. All Maple data and wizard scenarios are synthetic. The archive validates its own examples and links; it does not establish live discovery, provider correctness, human judge accuracy, production acquisition, or an OMP executable qualification.
