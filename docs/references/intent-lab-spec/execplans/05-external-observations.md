# ExecPlan 05 — Import actual answer surfaces and add one API collector

## Purpose

Let users study the answer experience they care about while preserving what was actually observed. A manual consumer capture and a direct API response use a shared evidence model with distinct surface identities.

## Context and dependencies

Depends on [Plan 1](01-contracts-and-replay.md); live comparisons with OMP require [Plan 3](03-omp-worker.md). The proposed first API collector is Gemini with Google Search grounding. The current official guide uses the Interactions API and inline annotations; pin the API revision and SDK/schema being implemented rather than assuming a legacy response shape. [Official guide](https://aistudio.google.com/docs/google-search)

This plan does not automate consumer UI browsing or log into user accounts. The manual route is useful without an API key and remains a valid distinct evidence class.

## Progress

- [ ] Define collector capability/identity and manual import contract.
- [ ] Implement manual import with partial-capture status.
- [ ] Add provider-response fixtures and revision-specific parser.
- [ ] Implement bounded Gemini grounding dispatch and receipts.
- [ ] Validate citation offsets and search/cost metadata.
- [ ] Demonstrate impossible-surface-label rejection.
- [ ] Record access, compatibility, and observed limitations.

## Implementation steps

1. Define `CollectorCapabilities` in core: actual surface, API revision, supported locale controls, observable fields, evidence completeness, and budget observability. Missing model/routing/account information is explicit null. Keep collector identity independent of model brand.

2. Build manual import around original query, answer text, citations, timestamp, named surface, locale, authentication/personalization context if known, and capture artifact references. Preserve the original text/attachments privately; sanitize a separate display view. Mark absent context or incomplete answer as a capture limitation. A complete record showing no AI feature is `valid_no_feature`, not a transport failure.

3. Implement the first Gemini adapter in `packages/collectors/src/gemini/` against one documented API revision. Preserve raw requests without secrets, responses, search calls/results, inline annotation offsets, error details, and usage. If supporting a legacy `generateContent`/grounding-metadata response later, give it a separate adapter version and fixture corpus. Unknown fields remain in raw evidence; unknown required shapes fail capture visibly.

4. Reconcile each citation span with the original answer text and source URL. Test Unicode index semantics explicitly. Preserve provider redirect/tracking URLs and resolved source identities. When source bytes cannot be fetched or legally redistributed, retain the pointer and status, and let support grading abstain where needed.

5. Preflight credential availability and declared provider/revision/model compatibility. Use one fresh interaction per trial, with no prior chat and no hidden model fallback. Record search requests when exposed, API/model usage, estimates, and missing price evidence. Provider search may perform several queries; do not budget it as one free search per prompt. Follow provider requirements for any displayed search suggestions; do not present stripped material as a compliant hosted integration without checking the chosen display path.

6. Register manual and API collectors under the controller. A fixture replay and real request never share a live result flag. `surface=gemini_consumer` cannot be populated by a direct Gemini API adapter. `surface=google_ai_mode` requires evidence from that consumer surface. The report names actual conditions and may compare them descriptively, without pooled rates.

## Proposed commands

```sh
intent-lab import --surface gemini_consumer --input <manual-capture.json>
intent-lab experiment preview --project <project-path>
intent-lab experiment freeze --project <project-path>
intent-lab run --experiment <frozen-api-experiment>
intent-lab report --run <returned-run-directory>
bun test packages/collectors
```

All commands are implementation targets. Offline response fixtures are the default CI route. A live smoke request is optional, explicitly bounded, and does not validate the consumer application.

## Validation and acceptance

Test complete answer, complete no-feature capture, partial screenshot/text, missing timestamp/locale, wrong surface identity, provider 401/429/5xx, empty output, safety refusal, malformed citation offsets, emoji/non-Latin spans, absent grounding, denied source fetch, and changed response revision. A valid ungrounded answer can remain a valid observation with no citations; its source support is assessed from available evidence.

No imported record invents an unobservable model ID or original user locale. A denied request cannot turn into a target-discovery miss. Every planned slot has a disposition. A repeated import with the same source digest is idempotent; distinct captures at different times remain separate. Redaction preserves the evidence identity through a private-to-public mapping.

## Recovery

Retain raw input and schema/version receipts on parsing failures. Upgrading a parser creates a new normalized artifact and lineage, with source bytes unchanged. A provider contract change disables the affected adapter with an actionable error; it must not quietly fall back to a different endpoint/model. Captures can be corrected with a superseding record and reason.

## Completion and evidence

The manual lane works without credentials, the API lane passes its recorded-response corpus, and the report clearly separates actual consumer capture, API grounding, and OMP discovery. Record revision, fixture hashes, test output, live-smoke status if authorized, and limitations during implementation.
