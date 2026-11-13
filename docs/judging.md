# Grade a sealed run with OMP's judge role

Intent Lab uses OMP's native `judge_batch` API. It does not hard-code Clef,
Clairic, or a provider endpoint. OMP selects the model and credentials for its
judge role. The role name is not proof of which model served a request.

The discovery subject never sees the judge, its context, or its outputs. Judging
starts after the observation run is sealed. The original experiment, answers,
and grades remain unchanged.

## Verified acceptance

An authorized live proof judged one observation through the native role. The host reported `openrouter/cloudflare/clef` and $0.00093984, with no invalid responses or judge errors. Offline replay matched the sealed report digest. This verifies integration, not classification accuracy; human calibration remains pending. See the [acceptance log](implementation.md#authorized-live-judge-proof).
## Requirements and authorization

- A source checkout with Bun and Python 3.
- An OMP session whose Python `eval` exposes `judge_batch`.
- A sealed run that passes `intent-lab replay`.
- Explicit authorization to transmit that run's selected answers, prompts, target,
  rubric and captured source text to the configured judge provider.

Judge work has a **separate authorization** from subject inference. Preparing a
plan is offline. The `--authorize` flag records approval of the stated call cap;
it is not a dollar-spend guarantee. Do not use a prior subject-run budget as
implicit permission for judging.

The cap counts observation states. Each state has four independent semantic
questions. The host can use more than one underlying request to answer those
questions. Transport retry, fallback, cache and provider billing details that
OMP does not expose remain unknown. The bridge requests zero batch retries,
concurrency one, and stops waiting after five minutes. It does not claim to
prevent every retry internal to the host or provider.

## Prepare, invoke, replay

From the repository root, replace the paths with your sealed run and a new
private output directory. Choose a cap that covers the complete eligible
inventory; preparation refuses to silently sample it.

```sh
bun run intent-lab judge prepare \
  --run .intent-lab/runs/demo \
  --output .intent-lab/grades/demo-judge \
  --max-judge-calls 2 --authorize
bun run intent-lab judge inspect --input .intent-lab/grades/demo-judge
```

Inspect the prepared plan before transmission. It freezes exact states,
questions, rubric, role configuration, authorization cap and base-run seal.
The workflow accepts at most 32 eligible observations, each at most 128 KiB;
it refuses oversized evidence instead of silently trimming it.

In **OMP Python eval**, load the helper in its own cell:

```python
%load tools/omp-judge.py
```

Then invoke it in a second cell:

```python
result = await run_intent_lab_judge(".intent-lab/grades/demo-judge")
print(result)
```

If OMP's working directory is not this repository, use absolute paths and pass
`repo="/absolute/path/to/omp-aeo"` to the function. This is an eval helper, not a
shell command and not a global skill installation.

The helper verifies the plan before transmission and creates an exclusive
`dispatch.json` marker. It calls the native judge role, saves settled results,
and invokes the offline finalizer. Loading it again does not dispatch anything;
calling it twice for the same directory fails before a second batch.

Replay the completed successor grade set with no model calls:

```sh
bun run intent-lab judge replay --input .intent-lab/grades/demo-judge
```

Use the successor directory's `grading/report.json` and `grading/report.md`. The original run's
report still describes its original grades. Replaying the base run does not
silently select the new judge result.

## What the grades mean

The judge classifies four dimensions: target recommendation, claim support,
useful next step, and user-task satisfaction. Deterministic mention/citation
checks and recipe evidence remain separate. Technical failures are not sent to
the judge or turned into successful answers. Low-confidence classifications
(selected-label probability below 0.7) abstain.

Native judge returns typed classifications, not generated explanations or
localized quotes. Stored spans identify the **complete supplied context**, not
model-selected supporting passages. Reasons state this explicitly. Core evidence
gates still require answer evidence and current captured sources where needed.
A classification is a model assessment, not a verified entailment proof.

Receipts bind original observations, rubric, question/configuration hashes,
responses and source bytes. Host-reported served model and batch cost estimates
are retained when available. They do not establish complete routing provenance,
verified charges, or per-observation token usage. Missing usage remains null,
not zero. Calibration is proposed, not human-reviewed; public semantic accuracy
claims remain disabled.

## Failures and recovery

A failed or malformed judge result yields inconclusive semantic dimensions,
not an invented pass. Missing or mismatched result identities fail finalization.
Partial host events are saved as they settle. Provider diagnostic text is not
copied into saved failure messages.

If `host-results.json` exists but finalization was interrupted, finalize offline:

```sh
bun run intent-lab judge finish --input .intent-lab/grades/demo-judge
```

Do not remove the dispatch marker to retry a possibly billed request. A process
crash can leave an uncertain batch; preserve the directory and reconcile its
recorded batch ID with the host before doing anything else. There is no automatic
redispatch. A separately authorized rejudge uses a new plan directory.

See [evidence contracts](evidence.md) for core grading APIs and
[operations](operations.md) for observation-run recovery.
