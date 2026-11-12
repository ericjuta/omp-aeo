# ExecPlan 04 — Ground claims and make incomplete content checks fail

## Purpose

Explain why an observed answer was useful or misleading using inspectable evidence. A target mention, supported recommendation, feasible next step, and completed recipe become distinct judgements. A content sweep cannot hide missing pages.

## Context and dependencies

Depends on [Plan 1](01-contracts-and-replay.md). Use [measurement](../specs/06-measurement.md), [contracts](../specs/02-contracts.md), and the [extraction map](../specs/05-extraction.md). The existing Gina rubric is useful precedent for page quality, but its task-only assumptions and grader dimensions are not generic defaults.

## Progress

- [ ] Implement source receipts, URL handling, citation spans, and evidence resolution.
- [ ] Add deterministic dimension rules and explicit abstention.
- [ ] Build a small human-labelled semantic calibration set.
- [ ] Add versioned judge adapter with evidence-span output.
- [ ] Add complete-page-manifest docs gate and migration rules.
- [ ] Add evidence-linked diagnosis to local reports.
- [ ] Record acceptance and calibration limits.

## Implementation steps

1. Create generic source/citation modules in core. Retain original URLs, normalized identities, provider citation IDs, answer offsets, original content bytes, capture timestamps/status, and source digests. Refuse offset mappings that are out of range or use a different text encoding without conversion evidence. A redirect URL and final URL are both retained.

2. Implement deterministic checks for mentioned/cited entities, exact fixture predicates, tool permission violations, source identity, proof expiry, and semantic error envelopes. Entity matching needs declared aliases and disambiguation; a substring alone is insufficient for ambiguous names. Keep the original answer around each match as evidence. A recommendation judgement normally needs semantic interpretation.

3. Implement the four-state judgement contract: pass, fail, inconclusive, not applicable. Missing source evidence cannot generate a supported-claim pass. A valid alternative can satisfy the user while missing the target. Unsupported-control success rewards accurate limitation handling. Distinguish answer capture problems from a lack of evidence for one particular claim.

4. Add a versioned semantic judge adapter. Inputs contain the observed answer, relevant source excerpts/receipts, case constraints, and criterion. Outputs contain structured dimensional verdicts and evidence spans. Record model, provider, rubric/config hashes, usage, and calibration version. Use an independently specified rubric. Do not expose reference answers to the discovery subject or judge before the observation closes.

5. Create at least 24 manually reviewable calibration examples spanning developer docs, local service, and individual portfolio cases, including ambiguity and missing proof. Label the set as proposed until a human reviews it; automated agreement alone does not satisfy calibration. Report per-dimension disagreement and inconclusive rates. A small calibration set qualifies behavior for the pilot, not universal judge accuracy.

6. Build docs manifests from selected source bytes and page roles. Require exact expected identity coverage before comparing quality. Fix the six-of-68 omission failure and reject unknown/duplicate results, schema errors, stale rubric hashes, and changed source receipts. Support explicit page additions/removals as a declared manifest migration. Conceptual/reference pages receive an appropriate rubric instead of failing for lacking a tutorial.

7. Add ranked diagnosis records with evidence links. Each proposed change names the failure, relevant source/case, likely owner category, and a testable next experiment. Distinguish evidence-backed diagnosis from speculative analyst suggestions. The tool does not publish content.

## Proposed commands

```sh
bun test packages/core/src/evidence packages/core/src/grading
intent-lab grade --run <fixture-run> --rubric <versioned-rubric>
intent-lab report --run <fixture-run>
```

Implement and document a content-check subcommand as part of this PR, with an explicit manifest input. Do not let directory scanning silently redefine the baseline.

## Validation and acceptance

The six-result subset fails before any quality comparison; the complete valid set passes its coverage gate. Source mutation, duplicate page, omitted page, rubric mismatch, and approved page removal each produce a distinct expected result.

A fabricated citation fails mapping; a real citation to irrelevant evidence does not pass claim support. A denied source fetch produces inconclusive support where appropriate. A supported alternative is useful but not a target recommendation. A stale availability claim for a local service is not treated as current fact. A conceptual page can pass its declared role rubric.

Replay with stored labels is byte-stable at the canonical report-data layer. A model rejudge receives a new judgement ID. Report both the human calibration process and unresolved limitations before enabling public semantic claims. Keep live judging optional and budgeted; fixture checks remain provider-free.

## Recovery

Judge or capture failures leave evidence intact and the dimension inconclusive. Re-fetching a source creates a new receipt and rejudging creates a new judgement; neither overwrites the earlier inputs. If a criterion changes, create a rubric version and re-evaluate comparisons explicitly. A correction can supersede a report, with the original retained and marked.

## Completion and evidence

Done when a reader can trace every score to evidence, every missing page is visible, and calibration quality is stated honestly. Record commands, fixture IDs, rubric hashes, reviewer-labelled examples, and unresolved disagreements here during implementation.
