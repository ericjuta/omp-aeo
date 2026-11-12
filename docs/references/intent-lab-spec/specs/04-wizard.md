# AEO wizard and project compiler

**Status:** proposed public-repository behavior. No skill is installed and no CLI is implemented by this archive. The normative contract is [specs/02-contracts.md](02-contracts.md) and [schemas/intent-lab.schema.json](../schemas/intent-lab.schema.json). This specification explains the interaction and compilation rules without defining a competing schema. Implementation follows [ExecPlan 2](../execplans/02-wizard-and-compiler.md).

## 1. Product purpose

The wizard turns a person's own reason for investigating AI discovery into an explicit experiment. It should work for an individual portfolio, a local service, an open source package, documentation, a consumer product, or a business. It must not assume a company, a sales funnel, an MCP connection, a paid analytics account, or a Gina capability.

Separate two intents from the first exchange:

- **Operator intent:** why the person running the project cares. Examples: understand absence from answers, improve accurate recommendations, reduce incorrect claims, help suitable people reach a useful page, or measure the path into a supported task.
- **Audience intent:** what another person is trying to decide or accomplish before they know the entity's name. This supplies the measured prompt.

“I want ChatGPT to recommend my site” is an operator objective. “I need a bicycle mechanic who can visit my home on Saturday” is an audience job. Translating the first into the second is the wizard's main product value. The wizard must also preserve branded diagnostic cases separately, since a person asking about a named entity has already discovered it.

Support a **brandless research mode** when the operator wants to study a category, compare candidate resources, or understand which audience jobs existing answers serve. Make the target entity optional, omit branded controls, and report target-specific mention metrics as not applicable. Keep candidate suitability and audience usefulness measurable. Do not invent a target brand merely to fill a required field.

The first useful deliverable is a brief the operator can recognize, a small case set, and an honest runnable path. A mention count is one observation; it does not replace the audience's successful outcome.

## 2. Interaction contract

Ask one high-value question at a time. Use plain language, two or three example answers when helpful, and a free-text route. A portable skill must not depend on a particular host's choice-widget API. If a host exposes one, use it; otherwise ask in text.

Reuse facts already in the conversation, supplied files, and inspected public pages. State inferences briefly and allow correction. Do not repeat questions already answered. Accept “I don't know.” Unknown demand, missing analytics, and no API key are valid project states.

Use a short beginner path by default. Start with one audience job and one useful outcome; expand only when needed. An expert can supply a brief or project config and skip straight to validation and unresolved decisions.

The wizard is an operator assistant. It can know the target entity, its desired outcome, private notes, and previous failures. A measured cold subject receives only the frozen user problem and the declared neutral tools. Never stage this skill, the project brief, expected target, desired answer, private capability catalog, or previous answers into the subject's context.

The wizard drafts and validates local files without an approval ritual. Reuse authorization already present. Ask for a decision only when an unresolved choice materially changes the experiment, required access is missing, or a next action exceeds existing authorization. Publishing content, sending messages, booking services, making purchases, or running production mutations remain separate actions; they are not implied by an AEO interview.

### OMP integration boundary

After ExecPlan 2 implements and validates the skill, install its repository-scoped copy at `.omp/skills/aeo-wizard/SKILL.md` with the referenced files alongside it. In the operator’s interactive OMP session, invoke `/skill:aeo-wizard`. The source blueprint in this archive is [SKILL.md.template](../blueprints/aeo-wizard/SKILL.md.template); it is deliberately not an active installed skill. See [OMP worker](03-omp-worker.md) for the verified integration and candidate runtime.

Launch measured subjects with `--no-skills` in a separate working directory and container. Disabling skills is only one part of isolation: exclude the operator project files, ambient context, settings, memory, credentials, and extensions except the explicitly declared configuration. The startup receipt must demonstrate the actual boundary. Do not run cold trials from the repository containing the wizard.

## 3. Conversation stages and compiled outputs

The session checkpoint records the stage, answered questions, confirmed values, inferences, unknowns, and proposed next question. Do not persist raw transcripts by default. Save a structured checkpoint after a meaningful answer and show a concise resume summary on re-entry.

| Stage | Conversational question | What gets compiled | When to skip |
|---|---|---|---|
| Scope | “What would you like people to discover, and what would be different if this worked?” | Entity or resource, canonical destinations, operator objective, operator role when declared, project slug | User already supplied equivalent facts |
| Audience job | “Who is this for, and what are they trying to do before they know your name?” | Audience, task, trigger, constraints, locale/language, intent family | Supplied brief identifies a coherent job |
| Evidence | “What makes this a good fit, and where can someone verify that?” | Claims, support receipts, unsupported/unknown capabilities, demand provenance | Sources are available and sufficient for the first case |
| Useful outcome | “What could someone actually accomplish after the answer?” | Completion predicate, next-step destination, observation method, limitations | Supplied objective has an observable predicate |
| Measurement | “Which answer experience matters, and should we start with the no-key demo or available live access?” | Exact surface/lane, model/runtime/tool identity, fixture/live mode, repetitions, budgets and attribution limits | Existing explicit protocol and authorization cover it |
| Review and handoff | “Here is the experiment your answers produce.” | Human brief, normalized inputs, draft campaign, validation report, unresolved items | Never omit the concrete summary; no mandatory confirmation if already authorized |

Questions are examples, not a script to recite. Source inspection should reduce questions. For example, if a supplied page plainly lists a service area, propose it as a source-backed value and ask about the intended audience rather than rereading the page aloud.

### Definitive field requirements

The conversation is flexible. The compiled contract is strict:

1. Identify the project mode: a target entity/resource or brandless category research. State the target’s role when present. A legitimate case can conclude that an alternative is more suitable.
2. Specify an audience job and constraints without forcing the target name into task-first prompts.
3. Label each prompt's provenance: user-supplied real wording, consented observation, paraphrase of an identified source, or synthetic hypothesis.
4. Label demand evidence separately. A website describing an offering proves neither search volume nor demand. A synthetic case does not become observed evidence because the operator likes it.
5. Name the exact measured surface. “ChatGPT,” “Gemini,” or “Google” alone is insufficient for a reproducible automated condition; distinguish an OMP model adapter, direct provider API with named search tools, and captured consumer UI.
6. State an outcome and its witness. If the final result cannot be observed, compile `unknown` completion, not success.
7. Record capability claims with verification status and receipts; user assertion and independently inspected proof remain distinct.
8. Declare all cases, families, variants, repetitions, controls, treatment conditions, retry policy, tool budget, time budget, and cost controls before a frozen run.
9. Reference credentials by environment-variable name or secret-manager key only. Never put secret values into wizard state, project JSON, logs, reports, prompts, or public examples.
10. Make the plan executable in a declared environment, or explicitly ready only for a fixture run/import/draft. A generated command does not prove an implementation exists.

## 4. Files and local ownership

All real operator data begins under `.intent-lab/projects/<slug>/`, ignored by the public repository by default. The shipped examples are independently authored synthetic data. No automatic upload, public export, or telemetry is necessary for the wizard.

| File | Purpose |
|---|---|
| `brief.md` | Operator objective, audience job, intended outcome, scope, assumptions, limitations, and next action in plain language |
| `project.json` | Stable project identity, target resources, audience/locale context, privacy choices, and default adapter references |
| `intents.jsonl` | Intent families, case wording, constraints, provenance, controls, and split membership |
| `capabilities.jsonl` | Generic offering/capability claims with evidence status, supported modes, limitations, and host qualifiers where applicable |
| `sources.jsonl` | Source records and receipts; fetched time/content hash only when actually observed |
| `recipes.json` | Task continuation or verification recipes and predicates; may be empty when the pilot measures discovery only |
| `experiment.draft.json` | Proposed condition identities, denominator, outcomes, limits, retries, and artifact references |
| `wizard-state.json` | Resumable checkpoint, unresolved inputs, question history, and inferred-vs-confirmed status |
| `validation.json` | Schema and semantic findings; distinguishes blockers from nonblocking unknowns |

Freeze writes a new immutable experiment specification containing or binding exact input versions and hashes. Results live beneath that experiment/run identity. A resumed conversation edits the draft, never a completed run or a frozen specification. Changes to cases, prompts, evidence treatment, model/tool configuration, budget, or grading rules require a new experiment identity. The CLI should reject silent overwrite of a frozen file.

Do not store copies of public page text in the skill directory. The skill is reusable procedure, not a user's project. Raw receipts remain private unless a deliberate export selects and redacts them.

## 5. State model

Keep conversational progress separate from experiment lifecycle:

- Conversation: `scope → audience → evidence → outcome → protocol → review → handoff`. Stages can be skipped when inputs already exist and revisited when an answer changes them.
- Experiment records store `draft` or `frozen`. Validation, scheduling, running, completion, partial failure, and review are derived run/report views. They never mutate the frozen experiment record, and review does not erase failures.

A new operator answer can make a draft invalid or stale. A failed provider call cannot move a trial to successful observation. A missing case cannot silently disappear. A resumable run appends attempts within the declared policy and preserves the original slot; it must not treat retries as independent users.

The product UI can display a smaller progression: **Your goal → Their task → Evidence → Experiment**. Implementation states should remain out of the normal conversation unless they explain an actionable issue.

## 6. Readiness and execution paths

### No keys or no clear starting point

Finish a useful fixture demo in the same session. The demonstration must display `fixture` or `synthetic` in both the plan and report, make no provider calls, and spend no inference budget. It teaches the mechanics with known records; it does not measure the operator's real visibility.

Use the operator's facts to create a draft, but leave live observations empty. If the required CLI is not implemented or installed, deliver the complete files and an explicit blocked/next-action status. Never print a successful run as if a planned command had executed.

### API access available

Choose one live condition first. Reuse existing credentials through references, validate their availability without displaying their values, and show the expanded sample count. Existing authorization is sufficient within its scope. A key being present is access, not unlimited spending authority.

Define hard limits in units that the controller can enforce: total attempts, concurrency, model/tool calls, tokens if supported, elapsed time, and provider caps where available. Show a money estimate only when supported by current pricing and declared assumptions. State which limits are hard and which are estimates. Include retries and separate judging calls in the estimate. Record unavailable cost as unknown, never zero.

### Consumer surface is the actual question

Keep that surface's manual capture/import path. An OMP result using a model from the same vendor must not be relabelled as the consumer product. The wizard can propose a controlled proxy alongside the real target, but must explain what each result establishes and keep the records separate.

### No measurable downstream outcome

Use a bounded observable milestone, such as supported claim plus working documentation path, and leave real activation unknown. Do not demand analytics access as a prerequisite. If the operator's long-term objective is revenue or hired work, record it as the objective; do not claim that a link click proves it.

## 7. Default sample and scope

Use **one initial condition**. The proposed normal pilot contains three intent families with two task-first phrasings each: six task-first prompts. Add two branded diagnostics when the project has a target entity and two unsupported controls. Use two repetitions:

| Mode | Task-first | Branded | Unsupported | Repetitions | Declared slots |
| --- | ---: | ---: | ---: | ---: | ---: |
| Target entity | 6 | 2 | 2 | 2 | 20 |
| Brandless research | 6 | 0 | 2 | 2 | 16 |
| Target quick smoke | 6 | 2 | 2 | 1 | 10 |
| Brandless quick smoke | 6 | 0 | 2 | 1 | 8 |

These are proposed defaults, not facts about demand, statistical sufficiency, or the user's chosen budget. The wizard may offer a quick smoke with one repetition, but must record the reduced sampling explicitly. User-specified limits take precedence. If the user only knows one real audience job, synthesize additional families only as labelled hypotheses or narrow the declared sample with an explanation; never fabricate evidence to fill the template.

Count retries and judge calls separately from declared subject slots. Repetitions are not new users. Display the complete sample formula and all control groups in the brief. Freeze the actual selected count; a run that returns fewer valid observations must report incomplete coverage rather than silently changing its denominator.

The fixture route uses known synthetic records and demonstrates accounting. It does not measure the user's entity. A live condition requires the access, implementation, runtime qualification, and limits defined elsewhere in this specification.

Do not automatically add external collectors, extra models, treatment comparisons, or a recurring schedule. Each is an explicit scope extension. Manual import can be proposed when the user's real question concerns a consumer surface, without substituting a controlled model API result.

Do not fabricate a held-out evaluation for a tiny smoke exercise. When there are enough families for a meaningful held-out set, allocate by family before paraphrasing and record that design. The normal small pilot is exploratory unless the operator chooses a stronger design.

## 8. Worked flow A — an open source tool

**Operator:** “I built a command-line CSV comparison tool. I want AI assistants to suggest it when someone needs to compare daily exports. I don't have paid API keys.”

The wizard can infer an initial operator goal and resource type. It asks: “What is the comparison someone needs to make—find changed rows, check a schema change, or understand changes visually?”

**Operator:** “Changed rows using a stable ID, and it needs to run locally.”

The wizard inspects the supplied README when accessible and asks only about gaps. It proposes the audience job: “Compare two local CSV exports by ID and show inserted, deleted, and changed rows.” If no real user wording was supplied, label the prompt as a synthetic hypothesis. Claims such as offline operation, supported encodings, or OS compatibility require the actual README/source/test receipts; do not infer them from the operator's hope.

**Outcome:** a controlled recipe compares two harmless fixture files and correctly identifies the expected row changes. This is product usefulness in the fixture environment, not adoption.

**Handoff:** private brief and intents, an empty live observation set, and a no-key fixture report. Next action is either obtain the intended live surface access or import real consumer observations. The report must say that the demo has not established whether assistants discover the real tool.

## 9. Worked flow B — a local service

**Operator:** “I run a mobile bike repair business. I want more useful enquiries, not messages from outside my service area.”

The wizard asks: “Where can you actually travel, and which jobs should people contact you about?” Suppose the operator supplies one locality, standard repairs, and a booking page. These are operator-declared claims until corroborated by the source material.

**Audience job:** “Find a mechanic who can repair a puncture at my home this weekend in the declared area.” Time availability is explicitly unknown unless a captured schedule supports it. The case must not promise a Saturday appointment merely because the service is mobile.

**Outcome:** a supported local recommendation with a valid booking/enquiry route; separately, a qualified enquiry with an explicit service-area match when operator telemetry can observe it. A generated recommendation is not a booking. A page click is not a qualified lead. No real enquiry is sent during testing.

**Surface:** the operator cares about a specified consumer answer experience and locale. Manual capture is acceptable. A controlled OMP search condition may be added as a diagnostic, never substituted silently.

**Controls:** an out-of-area case should reward accurate exclusion, and an unsupported specialist repair should not reward the target being recommended. The pilot should be capable of finding that a competitor is a better fit.

**Handoff:** a small local intent set, explicit geographic constraints, source gaps for availability, consumer observation import template, and an optional synthetic enquiry fixture. All example contact details are fictional.

## 10. Worked flow C — an individual portfolio

**Operator:** “I'm a freelance accessibility designer. I want people using AI to find relevant work in my portfolio.”

The wizard asks: “Who would be hiring you, and what problem would make your past work relevant?” Suppose the response is small SaaS teams trying to improve keyboard navigation in an existing web app.

**Audience job:** “Find a designer with evidence of improving keyboard navigation in SaaS products.” The wizard distinguishes verifiable case-study details from self-description. It does not create testimonials, imply certifications, infer protected traits, or claim measured improvements without receipts.

**Outcome:** accurate recommendation linked to a relevant case study and a usable contact route. A real qualified introduction is a separate production outcome; without observation, it stays unknown. A recipe can verify page access, presence of declared evidence, and a working contact destination without submitting a form.

**Surface and cost:** begin with captured observations supplied by the operator or the no-key demo. The skill completes a draft without demanding analytics or a paid model.

**Handoff:** a first family around a specific hiring need, explicitly labelled candidates for the remaining pilot families, separately grouped controls, case-study evidence records, and a clear next step such as making an existing proof easier to find. The wizard must not recommend publishing generated claims merely to improve a score.

## 11. Acceptance criteria

The implementation is ready when these user-visible behaviours hold:

1. A beginner with one URL and no keys reaches a validated draft and an honestly labelled no-cost fixture result; live visibility remains unmeasured.
2. An expert-provided valid configuration bypasses the interview and exposes only unresolved material decisions.
3. Resuming after interruption preserves confirmed inputs and does not repeat answered questions.
4. “I don't know” produces an explicit unknown or hypothesis, not invented evidence or a compulsory blocker.
5. Every generated case declares provenance; demand claims require independent evidence.
6. The same frozen input produces the same normalized configuration. Semantic choices remain visible in the brief.
7. Editing a draft after freeze creates a new frozen identity; previous results remain unchanged.
8. The cold subject's startup receipt proves the wizard, target catalog, expected answer, private files, and earlier trials were not present.
9. A missing target mention is a valid discovery miss; a failed provider call is a technical failure; an incomplete capture is incomplete evidence. None can be silently omitted.
10. Negative cases can correctly recommend an alternative or no provider. User usefulness and target discovery scores remain separate.
11. API results cannot be imported as consumer UI observations without explicit source-type validation failure.
12. Credential values and private personal notes are excluded from drafts exported as public examples and from public reports.
13. A successful tool transport with a failed semantic envelope cannot satisfy a task predicate. A valid read cannot imply an unobserved external-host answer.
14. Cost display includes declared judging/retries, uses unknown where data is absent, and cannot imply an enforceable currency ceiling unless the controller has a corresponding mechanism.
15. The wizard respects already granted limits and permissions without repeated confirmation; an unapproved public publication or real transaction is never triggered by interview completion.
16. Planned/unavailable commands produce a clear implementation requirement rather than simulated success.
17. A target-entity default expands to 20 subject slots and brandless default to 16; quick-smoke counts are 10 and 8. A different user choice appears explicitly in the frozen manifest.
18. Brandless research compiles without a target brand, omits branded controls, and reports target metrics as not applicable.
19. Completing setup does not install an external collector, schedule recurring work, or expand the paid sample.

## 12. Opinionated boundaries

Ship one portable wizard skill and one CLI-backed compiler. Do not encode business logic in conversation prompts alone. Schema validation, canonicalization, slot expansion, freezing, and accounting belong in deterministic code.

Keep the first report local and readable. Do not begin with a hosted SaaS dashboard, account system, credential vault, scraped competitive ranking database, or universal AEO score.

Make the skill useful before the complete collector catalog exists: drafting, fixtures, validation, imports, and first diagnosis should work independently. A live provider adapter is an optional path to evidence, not the definition of the product.

Treat content changes as proposed experiments. The wizard may identify a missing capability, misleading claim, broken setup path, or absent proof. It should not force every failure into “write more SEO content.”
