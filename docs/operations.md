# Operating Intent Lab

Run commands as `bun run intent-lab ...` from the source checkout. All paths below are operator-selected private paths. Existing frozen inputs and completed runs are never edited to change evidence.

## Freeze, execute, replay

`experiment preview --project PATH` shows denominator and readiness before spending. `experiment freeze --project PATH` copies and hashes the declared project inputs into an immutable snapshot. Run the returned `experiment.frozen.json` with `run --experiment FILE`; no command-line override changes the frozen mode.

`replay --run PATH` authenticates the run seal, journal chain, complete slot accounting, selected grade set and source/artifact bytes. It performs no retrieval or judging. `report --run PATH` renders that verified view. Digest mismatch is a hard failure, not a reason to fetch replacement evidence.

## Interrupted runs

Do not delete a live writer lease or redispatch a possibly billed request. After the writer has stopped:

```sh
bun run intent-lab recover --run BROKEN_RUN --action cancel --output NEW_RECOVERY_DIRECTORY
```

Recovery verifies the retained journal, preserves completed attempts, marks uncertain dispatched attempts canceled with unknown exposure, and leaves the original journal untouched. It does not retry. A live or unverifiable lease is refused. If evidence is corrupt, preserve it for inspection rather than manufacture a complete run. An intentionally new experiment can be frozen after resolving the uncertainty.

## Grading

```sh
bun run intent-lab grade --run RUN --output NEW_GRADE_DIRECTORY
bun run intent-lab grade --run RUN --judgements CAPTURED_JUDGEMENTS_JSONL --output NEW_GRADE_DIRECTORY
```

This produces a successor grade set, bound to the original run and frozen rubric; it never overwrites historical judgements. Model grading requires actual captured responses and their receipts, not an implicit paid request. A changed rubric requires a newly frozen experiment. The seven dimensions retain pass/fail/inconclusive/not-applicable distinctions; missing semantic evidence is not a failure score. See [grading, calibration and recipes](evidence.md).

## Manual consumer answers

Freeze a project whose conditions declare the exact consumer surface, `manual` mode, `external_observation` lane and `manual_capture` adapter. Supply one capture per planned slot, with matching query and surface:

```sh
bun run intent-lab import --surface gemini_consumer --input captures.json --experiment FROZEN_FILE --output NEW_RUN
```

The importer retains original bytes and capture metadata, validates citations, and distinguishes partial capture, no feature, provider failure and valid answer. Reimporting the same file into the same matching destination is idempotent. An API answer cannot be imported as a consumer UI answer. Input shapes and supported surfaces: [collectors](collectors.md).

## Outcomes are separate evidence

```sh
bun run intent-lab import --surface production_outcomes --input events.jsonl --project PROJECT --predicates predicates.json --output NEW_IMPORT
bun run intent-lab report --outcomes NEW_IMPORT
```

The import snapshots its project, experiment, rules, input and referenced witnesses. The outcome report revalidates and recomputes it even if the source project is gone. Pass `--existing PREVIOUS_IMPORT` for deduplication and append-only corrections. For observed journey attribution, also pass `--run VERIFIED_RUN`; the importer validates and snapshots that entire sealed run, and replay revalidates it before admitting observation/link receipt IDs. Without that link, observed attribution is refused rather than inferred. All referenced artifacts and source indexes are digest-bound, not just the event witness. Predicate results require captured semantic witness data: transport success alone is not workflow completion. Attribution remains observed, inferred or unknown, and an outcome report is not an inferred conversion funnel.

Recipe evaluation supports `recipe --project PROJECT --recipe-id ID --path direct_entry|discovered` with optional `--observation`, `--judgement`, `--prerequisites`, and `--witness` JSON inputs. Discovered continuation requires the corresponding discovery evidence; do not relabel a direct-entry control. Live recipe writes are not performed.

## Content sweeps

`content-check --manifest pages.json --results results.json` requires the exact versioned manifest, rubric and page results described in [evidence](evidence.md). Missing or duplicate pages, stale source/rubric digests and incomplete reports fail. Six pages are not a complete 68-page sweep.

## Comparison

```sh
bun run intent-lab compare --baseline RUN_A --candidate RUN_B --intervention sources
```

Both runs must replay. Comparison pairs case/variant/repetition/condition positions, exposes changed factors and unmatched slots, and reports descriptive limitations. Unsupported intervention names fail. It never claims causality or pools different surfaces. For repeated experiments change inputs in the draft and freeze a successor; preserve train/holdout family separation.

## Reviewed export, corrections and withdrawal

```sh
bun run intent-lab export --run RUN --preview --output review.json
# Inspect the printed candidate and review.json before proceeding.
bun run intent-lab export --run RUN --reviewed-manifest review.json --output NEW_EXPORT
```

Preview binds the selected aggregate fields to report and candidate hashes. The review can select from `summary`, `coverage`, `dimensions`, `costs`, and `outcomes`; regenerating a selection requires a matching candidate digest. Stale or edited mismatching reviews fail. Raw prompts, answers, source content, credentials and machine paths are not export fields.

For a correction set `supersedes_export_id` to the previous export ID in the review. For withdrawal also set `withdrawal_reason` to `privacy`, `evidence_error`, or `operator_withdrawal`; the resulting record contains no data. Preserve previous exports and publish lineage together only under separate authorization. The command returns `published: false` and never contacts a publication service.

## Live readiness and privacy

A frozen authorization artifact must bind the exact condition digests, providers, destinations, read-only privilege, expiry and all request/spend caps. The default `budget.cost_scope` is `all_services`: unknown live cost stops further dispatch. OMP additionally requires the exact runtime pin, offline qualification receipt and pricing; Brave requires locale/safe-search settings. Gemini explicitly acknowledges unavailable search-count/billing evidence.

For keyless Exa with OMP, an explicitly authorized `budget.cost_scope: "inference_only"` separates the inference-dollar cap from `max_search_requests`. The authorization must declare the identical scope. Each dispatch permanently consumes its full `max_attempt_cost_usd` reservation, including failures; the worker's positive `max_cost_usd` must not exceed that reservation. No refunds are inferred from missing billing. Only live OMP with `exa_public_mcp` and zero judge calls admits this policy. Unknown request counts still stop further dispatch. Search billing and aggregate actual/estimated costs remain unknown, not zero. Reports label the scope; this is not an all-services spending guarantee. Freeze a new experiment to change scope; never edit historical runs.

Private directories and files use restrictive modes. Shared or hostile host users are outside this local filesystem trust model; run under your own account. Never commit `.intent-lab`, `.env`, raw paid-provider transcripts or `.runtime`. Review exports manually, especially where small aggregate cohorts could disclose sensitive outcomes.
