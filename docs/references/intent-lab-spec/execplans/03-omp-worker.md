# ExecPlan 03 — Qualify the OMP discovery worker

## Purpose

Implement one controlled subject that can answer an intent with neutral search and retrieval, while producing complete, replayable evidence. A completed command, a completed model turn, and a settled session must have distinct meanings. The first deliverable is one synthetic task passing through real pinned OMP against a local fake model endpoint and fixture tools, without buying inference or depending on live search.

## Status and progress

- [x] Source-audit OMP 18.18.9 at `50da2d357039404a81d7c64622740ce13e4c54b4`.
- [x] Specify the launch, neutral-tool, lifecycle, and qualification contract.
- [ ] Implement the adapter and isolated launch environment.
- [ ] Pass protocol-fault and actual-runtime qualification tests.
- [ ] Produce a compatibility receipt and offline end-to-end report.
- [ ] Run an explicitly budgeted live smoke test after credentials are configured.

No runtime qualification, live inference, or deployment has occurred in this specification handoff.

## Context and dependencies

Read [the worker specification](../specs/03-omp-worker.md) in full. `packages/core` must first supply versioned conditions, slots, attempts, immutable artifact references, terminal outcomes, and budget accounting. `packages/omp` implements the transport and launcher; `packages/collectors` owns neutral search/fetch; `packages/cli` invokes them. The controller, grader, and wizard remain outside the subject process.

Reuse the general preparation/receipt/journal patterns identified in the extraction plan. Do not import Gina tool registries or installed financial skills. Keep the existing ACP adapter's results historical; this RPC adapter defines a different measured condition.

## Decisions

Use the source-verified candidate 18.18.9; freeze its actual executable and image only after qualification. Use its custom JSONL RPC v2 protocol. Start a new container/process per attempt, with a clean home and working directory. Use only host-owned `search_web` and `fetch_url`, explicitly essential, with dynamic tool mounting disabled. Default to no model fallback, retry, auxiliary generation, or memory. Keep OMP optional so fixture replay works on a machine without it.

## Implementation steps

1. **Create the adapter boundary.** Define a core-owned worker interface for prepare, execute, cancel, and collect. Never expose OMP internal message classes as the durable evidence schema. Add a private raw-event decoder and a stable normalization layer. Make every artifact write atomic and every state transition idempotent.

2. **Build reproducible launch inputs.** Generate the exact argument array and overlay in the worker specification. Require an absolute executable path, expected release, executable hash, and resolved image digest. Check model/provider and credential availability before reserving a live attempt. Run the runtime as an unprivileged user with no host home or repository mounted. Use an environment allowlist and reject unknown overlays. Verify that dotenv files cannot reintroduce user state.

3. **Implement startup attestation.** Wait for `ready`, negotiate v2, install the two tools, then snapshot `get_state`. Assert the model, reasoning level, prompt, empty history, empty queues, settled state, and exact schemas. Record hashes and the observed versions. A mismatch terminates before the task prompt; write a failed preflight receipt.

4. **Implement the event state machine.** Track admission and prompt completion independently. Correlate IDs; tolerate unrelated events without confusing them with a response. Resolve a trial only after terminal prompt evidence and settlement. Handle local-command completion as a rejected case shape. Preserve authoritative `message_end` payloads and complete chunk sequences. Bound line, frame, reassembly, total-output, and stderr sizes with explicit incomplete-capture outcomes.

5. **Implement host tools and cancellation.** Validate arguments before execution, issue a monotonic tool receipt, propagate host cancellation, and write results only once. Preserve an error receipt even when OMP exits before delivery. Apply URL/network policies in the controller service. A tool's semantic failure must survive a transport-success envelope. Do not let retrieved text alter the controller, grader, frozen config, or publication policy.

6. **Implement accounting.** Reserve campaign budget before dispatch; reconcile after completion or failure. Track output usage, search/fetch costs, wall time, and every attempt. Count actual provider requests in the qualification proxy. Treat unknown usage as unknown rather than zero. Enforce local deadlines, send abort, then close/kill after a grace period; record which mechanism ended the process.

7. **Run the exact runtime against a fake provider.** Register an explicit local model through `models.yml`, using the documented API shape and fixed local URL. Return deterministic streaming responses and tool calls from a loopback endpoint. Check that the runtime actually uses the specified endpoint/model and makes the expected number of requests. Do not infer this from mocked RPC frames alone.

8. **Publish compatibility evidence.** Emit the receipt described in the specification with all test IDs and real digests. Mark only that artifact pair supported. The default CLI refuses an unqualified or mismatched binary; an explicit developer override records `unqualified` and prevents a comparable/public baseline label.

## Planned commands

These are proposed repository commands to implement; they are not working commands supplied in this ZIP:

```sh
bun test packages/omp/test/protocol
bun test packages/omp/test/runtime
intent-lab doctor --target omp
intent-lab run --experiment <frozen-fixture-experiment>
```

The first two suites use no public network or paid inference. `doctor` validates the selected binary/config and reports missing credentials without printing them. The fixture run must distinguish a recorded-fixture replay from the separate real-OMP/fake-provider integration test; neither is reported as a live discovery result.

## Acceptance matrix

| Test | Required evidence |
|---|---|
| Actual pinned binary starts | Version, hash, ready capabilities, and zero paid API calls |
| Exact tools and context | Two top-level schemas, no mounted devices, no wizard/brand canary |
| Admission then provider error | `success: true` admission never becomes a successful answer |
| Yield then delayed background work | Worker waits for settlement and flags undeclared continuation |
| UTF-8 split and oversized frames | Lossless reconstruction, bounded memory, no silent elision |
| Corrupt/missing/interleaved chunks | Explicit capture failure; no grader success |
| Truncated `agent_end` history | Streamed authoritative messages reconstruct the final transcript |
| Duplicate/late host-tool result | One execution and receipt; late delivery cannot mutate verdict |
| Abort during tool/provider wait | Cancellation receipt, bounded process exit, no orphan child |
| EOF/crash after admission | Incomplete attempt retained under the planned slot |
| Same-model retry and fallback probes | Disabled by default; outbound request count independently observed |
| Cost cap/deadline/tool budget | Correct budget outcome, total spend retained, no best-attempt selection |
| Polluted user home/repo/environment | No source leak; preflight or isolation prevents contamination |
| Missing environment-backed key | Fails before model call; literal placeholder is never sent |
| Repeated fixture execution | Same normalized deterministic evidence and grades |

The test harness should include a non-network fake RPC peer for framing faults and the actual OMP executable for runtime behavior. Neither substitutes for the other. One live smoke case, when enabled, verifies real provider compatibility without changing the frozen fixture expectations.

## Recovery and rollback

Keep partial receipts and raw streams on failure, mark the attempt terminal, and release unused reservations. Never rerun into the same attempt directory or overwrite prior artifacts. A retry gets a new attempt ID under its original slot. Failed qualification leaves the pin unsupported. Roll back by selecting a previously qualified executable/image and creating a new run condition; do not rewrite historical condition IDs. Stop after the concrete failures are resolved and the matrix passes.

## Completion evidence

Attach the compatibility receipt, fake-provider request log with secrets excluded, representative success/error/cancel transcripts, evidence hashes, and one generated report. Document any unsupported platform or provider explicitly. This plan is complete when a second developer can reproduce the same fixture result using the pinned runtime without credentials, host setup history, or access to Ask Gina.
