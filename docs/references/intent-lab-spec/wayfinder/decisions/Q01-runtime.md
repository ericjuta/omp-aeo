# Does the selected OMP executable satisfy the worker contract?

**Record:** Q01 · **Status:** open · **Type:** research · **Claim:** unassigned.

## Question

Does the selected OMP executable satisfy the worker contract?

## Work that resolves it

Run the real pinned executable against the fake streaming provider and protocol-fault corpus. Capture executable/image/toolchain digests, observed inventories, request counts, terminal events and error mapping. Source review alone leaves this question open.

## Evidence required to close

A qualification receipt passes every required gate for that exact pin. No live model credentials are necessary for the fake-provider tests.

## Implementation gate

[Open the ExecPlan](../../execplans/03-omp-worker.md). This question is not a blocker for completing the specification or the earlier provider-free path.
