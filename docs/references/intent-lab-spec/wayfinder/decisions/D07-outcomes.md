# How do we recognize useful completion?

**Record:** D07 · **Status:** resolved for specification · **Basis:** author recommendation, not recorded user ratification.

## Question

How do we recognize useful completion?

## Recommended resolution

Use generic project-specific recipes and versioned outcome predicates with witnesses. Distinguish discovery-conditioned continuation, direct-entry control, controlled success and real-user outcomes.

## Rationale

Different projects have different useful endpoints. A valid read may be observable while the external host’s final answer is not. A clicked contact page is weaker evidence than a qualified enquiry.

## Alternatives and tradeoffs

A single activation flag would overstate results and bake one business model into core. Domain adapters may add predicates while the evidence contract remains generic.

## Source and implementation pointers

Read [the detailed specification](../../specs/02-contracts.md) for normative details and primary-source links. Implement through [the corresponding ExecPlan](../../execplans/06-recipes-and-outcomes.md). This decision records a design choice; runtime and human-review gates remain unfulfilled until their evidence exists.

## Acceptance and reopening condition

Failed semantic envelopes never count as success. Unknown final-host behavior stays unknown. Three domains share the same core without sending real enquiries or transactions. Reopen this decision if a concrete user need or observed failure cannot be represented without weakening those guarantees. Record the evidence and successor decision rather than changing history silently.
