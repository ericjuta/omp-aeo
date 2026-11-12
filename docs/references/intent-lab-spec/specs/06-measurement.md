# Measurement and experimental design

## The report answers a decision

Start every report with the operator objective, audience job, condition, sample, coverage, and one evidence-backed next action. Show at least one representative success and failure, with source links. A useful action could be repairing a setup step, correcting an unsupported claim, clarifying a service area, improving an example, or collecting evidence of actual demand before building more pages.

There is no default combined AEO score. A score that rewards mention frequency can obscure unsupported claims, wrong audiences, broken next steps, and missing observations.

## Explicit denominators

Let `N` be all planned slots. Partition terminal dispositions into valid answers `A`, captured no-feature cases `F`, healthy task-budget failures `B`, technical failures `T`, and undispatched/canceled slots `U`. The accounting invariant is `N = A + F + B + T + U`.

Let `B_complete` be healthy task-budget failures whose event capture is complete. Report complete-capture coverage as `(A + F + B_complete) / N`. All budget failures remain in `B` for total accounting; incomplete capture reduces coverage. A supported healthy budget failure still contributes to completion failure under that budget. Report answer availability among complete consumer observations as `A / (A + F)` where that surface can omit a feature. On controlled OMP, `F` is not applicable.

For mention/citation/recommendation rates, show the numerator and denominator of scorable valid answers, plus inconclusive and not-applicable counts. Also show discovery yield over all planned task-first slots to expose missing coverage. Do not label either quantity universal market visibility. Never combine the branded calibration and unsupported-control cohorts with task-first rates.

A complete graded report requires exactly one selected judgement with all seven default dimensions for each selected actual observation. Missing judgements/fields are integrity errors, not exclusions. Rejudging creates an explicitly selected successor grade set.

For a dimension let `P`, `Q`, `I`, and `X` denote pass, fail, inconclusive, and not applicable among eligible observations. Display `P/(P+Q)`, alongside `I` and `X`, and an evidence coverage fraction `(P+Q)/(P+Q+I)`. If `P+Q=0`, output null with explanation, not zero or 100%.

For task completion under an execution budget, healthy budget exhaustion contributes a failure. Provider failures remain technical failures and reduce coverage. This dual reporting prevents a weak configuration from looking good merely because its worst trials were excluded.

## Repetitions and uncertainty

Prompt paraphrases and repeated runs are not independent people or demand observations. Keep the intent family as the grouping unit. With the default smoke sample, report counts and variability, not significance claims. For a later study, predeclare sample size, primary metric, unit of analysis, and stopping rule. Use cluster-aware intervals or resampling by family if intervals are meaningful, and name the method and assumptions.

Do not create search-volume estimates from how many prompts an analyst generated. Demand evidence should come from consented research, approved analytics, or explicitly qualified external evidence. Keep synthetic hypotheses in their own provenance class.

## Controlled experiments

For a content intervention, pair baseline and candidate on the same prompts, model/runtime/search configuration, budgets, and rubric. Freeze retrieval evidence where the aim is to isolate document changes. Randomize run order, record the seed, and preserve failures. With live search, record the retrieval time and uncontrolled drift.

Changes to model, system prompt, tool inventory, locale, host, source treatment, retry policy, or budget create a new condition. Compare explicitly named differences; refuse an automatic before/after improvement headline when multiple dimensions changed without a design.

Hold out entire intent families before paraphrasing. The analyst can learn from development failures and propose new families. It must not silently rewrite held-out cases or train the subject through memory, caches, mounted project data, or answer keys.

## External surfaces

Direct model APIs are useful standardized probes. Consumer applications can add different prompts, personalization, search/retrieval policies, model routing, and UI. Record the actual surface identity, locale, authenticated state if known, time, query, capture method, citations, and missing context.

Capture a no-feature result deliberately when that is what appeared. A manual screenshot with no complete query/context cannot establish a reproducible full observation; retain it as partial evidence. Do not automate consumer websites in v0. Manual capture is a legitimate adapter with its own limits.

Google says its existing SEO fundamentals continue to apply to AI features and that special AI markup is unnecessary. Its documentation places AI-feature traffic in Search Console's overall Web performance reporting. Treat crawlability and accurate visible content as evidence checks; do not advertise a special `llms.txt` requirement or invent an AI-only acquisition series from aggregate data. [Primary source](https://developers.google.com/search/docs/appearance/ai-features)

External pre/post citation changes are observational unless a stronger design identifies the causal effect. Index refresh times, competing content, model updates, and retrieval variation are possible competing explanations. A controlled fixture improvement proves behavior under that fixture, not a live ranking increase.

## Grading implementation

Use deterministic rules for manifest completeness, schema validity, fixture predicates, tool permission violations, source hash identity, dates, URL mapping, and semantic error envelopes. Use calibrated semantic judgements for recommendation relevance, intent satisfaction, claim/source support, and whether the next step is feasible.

The judge must cite evidence spans and may abstain. Calibrate it against a small human-labelled set with positive, negative, ambiguous, and unavailable-evidence examples across at least three domains. Record disagreement and failure types. Do not use a second model's agreement as human truth. Keep any self-judge or shared-model condition visible.

The public corpus should contain only redistributable synthetic material or appropriately licensed sources. Store external page snapshots privately as needed for reproducibility; public reports can reference their URL/hash and permitted evidence excerpts without copying whole source collections.

## Docs gate and recipe control

Declare the expected page set and exact input bytes before judging. Every page needs exactly one result or explicit error. Unknown, duplicate, omitted, or unapproved deleted pages fail coverage. Compare quality only after coverage and rubric/source identity pass. Compare pages by stable identity and classify additions/removals explicitly.

The ancestor's comparator can accept six results against a 68-page baseline; a generic version must fix that before being reused. [Inspected comparator](https://github.com/askgina/plugins/blob/d42106bc4d2c23a5eb69bc44b473c255de04d2df/tools/docs/sweep/compare.mjs)

The page rubric becomes domain-specific configuration over generic concepts: what the page is for, prerequisites, supported claims, required actions, limitations, and verifiable outcome. A conceptual page can be good without being a task tutorial. A manual service enquiry can be the correct next step; do not require every business to offer an API.

Run the direct-entry recipe control separately from discovery. If discovery fails and direct entry works, investigate discoverability/evidence placement. If discovery works and the recipe fails, investigate documentation/setup/product behavior. If fixture success does not reproduce on the intended real host, report the host gap.

## Production and participant outcomes

A qualified enquiry needs project-specific eligibility criteria, evidence of delivery, and deduplication. A signup is an intermediate event unless the user's chosen outcome is signup. A valid data read does not prove an external assistant produced a correct final answer. Record the strongest observable witness and its limits.

For owned conversion changes, use an eligible-user experiment when feasible and retain variant assignment. Do not infer conversion uplift from different mixes of users or from topic-level joins. Participant reports can supplement instrumentation, with their own evidence class and consent.

## Required report sections

1. Objective, audience task, outcome, and whether cases are hypotheses or observed demand.
2. Exact surface and configuration identity, dates, condition differences, sample and controls.
3. Coverage/disposition table including every declared slot.
4. Discovery/support/next-step/completion dimensions with denominators and uncertainty.
5. Evidence-linked cases, source gaps, and technical failures.
6. Actual/estimated/unknown costs and budget events.
7. Real outcome evidence with attribution basis and unknowns.
8. One ranked change proposal per diagnosed failure family, plus a clearly labelled next experiment.

A result export includes the report's source hashes and correction/withdrawal lineage. A pretty report cannot override failed integrity checks.
