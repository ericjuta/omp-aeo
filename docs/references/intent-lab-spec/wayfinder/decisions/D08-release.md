# What should the first public release include?

**Record:** D08 · **Status:** resolved for specification · **Basis:** author recommendation, not recorded user ratification.

## Question

What should the first public release include?

## Recommended resolution

Ship the local wizard/CLI/fixture loop, a narrow qualified OMP path, manual external import, one optional API collector, readable reports and reviewed redacted export.

## Rationale

Newcomers need to experience the method without maintainer accounts. A public repository needs clear qualification, provenance and data boundaries, not an always-on service. The first live study is optional and explicitly authorized.

## Alternatives and tradeoffs

A broad collector matrix and automatic content publishing delay useful feedback and expand operational scope. Build one complete path, observe usage, then extend.

## Source and implementation pointers

Read [the detailed specification](../../specs/07-operations-and-release.md) for normative details and primary-source links. Implement through [the corresponding ExecPlan](../../execplans/07-experiments-and-release.md). This decision records a design choice; runtime and human-review gates remain unfulfilled until their evidence exists.

## Acceptance and reopening condition

A clean checkout runs offline. Source attribution is preserved. Public exports pass negative tests. Working name, owner and publishing destination are settled before release. Reopen this decision if a concrete user need or observed failure cannot be represented without weakening those guarantees. Record the evidence and successor decision rather than changing history silently.
