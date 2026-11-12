# What should be extracted from Gina?

**Record:** D02 · **Status:** resolved for specification · **Basis:** author recommendation, not recorded user ratification.

## Question

What should be extracted from Gina?

## Recommended resolution

Create an independent repository. Lift canonical hashing selectively and adapt journals, evidence, replay, provenance and publication behavior with the relevant tests. Build new domain contracts and RPC transport.

## Rationale

The inspected source imports Gina’s catalogue, SDK and workspace contracts. The OMP adapter uses ACP and stages Gina skills. Those are intentional plugin-eval assumptions and would bias cold discovery. The extraction map identifies exact paths and tests.

## Alternatives and tradeoffs

A dependency on @askgina/evals or wholesale fork would drag product and dependency coupling into every user’s project. A clean-room rewrite of everything would discard mature evidence behaviors. Selective adaptation keeps the useful seam.

## Source and implementation pointers

Read [the detailed specification](../../specs/05-extraction.md) for normative details and primary-source links. Implement through [the corresponding ExecPlan](../../execplans/00-foundation-and-extraction.md). This decision records a design choice; runtime and human-review gates remain unfulfilled until their evidence exists.

## Acceptance and reopening condition

No runtime Gina dependency, private account, trading fixture or fixed endpoint survives. Retained source has a pinned origin, license and modification record. Reopen this decision if a concrete user need or observed failure cannot be represented without weakening those guarantees. Record the evidence and successor decision rather than changing history silently.
