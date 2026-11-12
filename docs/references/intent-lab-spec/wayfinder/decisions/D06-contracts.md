# What is the core data model?

**Record:** D06 · **Status:** resolved for specification · **Basis:** author recommendation, not recorded user ratification.

## Question

What is the core data model?

## Recommended resolution

Versioned JSON records, immutable experiments with explicit slots, append-only attempts and receipts, strict semantic validation, and deterministic replay of stored judgements.

## Rationale

Complete accounting is the common requirement across docs sweeps, model trials and consumer captures. Separate file-byte digests, semantic hashes, experiment identity, run identity and attempt identity. Null means unknown, not zero.

## Alternatives and tradeoffs

A database-first design adds operational work without solving integrity. JSON/JSONL enables audit and replay; query views can be added later. A schema alone is insufficient for cross-record truth.

## Source and implementation pointers

Read [the detailed specification](../../specs/02-contracts.md) for normative details and primary-source links. Implement through [the corresponding ExecPlan](../../execplans/01-contracts-and-replay.md). This decision records a design choice; runtime and human-review gates remain unfulfilled until their evidence exists.

## Acceptance and reopening condition

Changing an input changes identity; incomplete or duplicate results fail integrity; replay has no network calls and cannot silently rejudge with a model. Reopen this decision if a concrete user need or observed failure cannot be represented without weakening those guarantees. Record the evidence and successor decision rather than changing history silently.
