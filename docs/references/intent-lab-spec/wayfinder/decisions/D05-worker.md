# How should OMP run the measured subject?

**Record:** D05 · **Status:** resolved for specification · **Basis:** author recommendation, not recorded user ratification.

## Question

How should OMP run the measured subject?

## Recommended resolution

Build a new RPC worker and qualify OMP 18.18.9 at its exact executable/image identity. Use a clean container, explicit settings, neutral search/fetch, and startup receipts.

## Rationale

The current source distinguishes prompt admission, terminal prompt_result and session_settled. Defaults and local files can add hidden context or work. Source inspection alone cannot prove runtime behavior, so qualification is a first-class gate.

## Alternatives and tradeoffs

Copying the ACP adapter would retain Gina assumptions. Running in the operator session would teach the subject the target. A fresh folder alone does not isolate credentials or networking.

## Source and implementation pointers

Read [the detailed specification](../../specs/03-omp-worker.md) for normative details and primary-source links. Implement through [the corresponding ExecPlan](../../execplans/03-omp-worker.md). This decision records a design choice; runtime and human-review gates remain unfulfilled until their evidence exists.

## Acceptance and reopening condition

Actual pinned OMP against a counting fake provider passes lifecycle/error and canary-leakage tests, in addition to protocol fixtures. Reopen this decision if a concrete user need or observed failure cannot be represented without weakening those guarantees. Record the evidence and successor decision rather than changing history silently.
