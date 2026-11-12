# What constitutes a defensible AEO result?

**Record:** D03 · **Status:** resolved for specification · **Basis:** author recommendation, not recorded user ratification.

## Question

What constitutes a defensible AEO result?

## Recommended resolution

Keep content/recipes, controlled OMP discovery, external observations, and real outcomes in distinct lanes with shared intent IDs and explicit denominators.

## Rationale

The same model brand can sit behind materially different hosts, retrieval systems and UI. Mention, citation, recommendation, claim support and completion establish different things. Technical failure and an honest discovery miss must not collapse.

## Alternatives and tradeoffs

A pooled visibility score would mix conditions and reward incomplete runs. The report uses counts, coverage, dimensions and uncertainty. Causal claims require an appropriate experiment.

## Source and implementation pointers

Read [the detailed specification](../../specs/06-measurement.md) for normative details and primary-source links. Implement through [the corresponding ExecPlan](../../execplans/04-evidence-and-grading.md). This decision records a design choice; runtime and human-review gates remain unfulfilled until their evidence exists.

## Acceptance and reopening condition

A technically failed slot remains in planned accounting; a useful alternative is separate from target discovery; outcome attribution does not arise from topic similarity. Reopen this decision if a concrete user need or observed failure cannot be represented without weakening those guarantees. Record the evidence and successor decision rather than changing history silently.
