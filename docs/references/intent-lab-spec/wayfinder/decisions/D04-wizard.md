# How should the wizard become executable?

**Record:** D04 · **Status:** resolved for specification · **Basis:** author recommendation, not recorded user ratification.

## Question

How should the wizard become executable?

## Recommended resolution

Place a portable operator skill at .omp/skills/aeo-wizard, backed by a deterministic project compiler. Support resume, expert input, unknowns, and a no-key fixture path.

## Rationale

The skill is the user’s guide, while schemas, sample expansion, hashes, freeze and accounting belong in code. This makes the result editable and testable outside conversation. The measured subject must never inherit the wizard’s target knowledge.

## Alternatives and tradeoffs

A long form with mandatory answers blocks useful progress. A prompt-only agent has no dependable contract. A short adaptive interview plus compiler balances the two.

## Source and implementation pointers

Read [the detailed specification](../../specs/04-wizard.md) for normative details and primary-source links. Implement through [the corresponding ExecPlan](../../execplans/02-wizard-and-compiler.md). This decision records a design choice; runtime and human-review gates remain unfulfilled until their evidence exists.

## Acceptance and reopening condition

Three distinct user types reach a reviewable project. No keys produce a labelled demo, no fabricated demand, and no claim of measured live visibility. Reopen this decision if a concrete user need or observed failure cannot be represented without weakening those guarantees. Record the evidence and successor decision rather than changing history silently.
