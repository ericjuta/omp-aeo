# Controlled OMP worker

The adapter is `omp_rpc@1.0.0`, surface `controlled_omp`, lane `controlled_discovery`, retrieval `live_web`. Core replay does not load or require OMP. A source pin, a passing mocked protocol test, and a passing real-runtime qualification are different evidence.

## Pinned runtime

Candidate: OMP **18.18.9**, source commit `50da2d357039404a81d7c64622740ce13e4c54b4`. The Linux x64 release executable SHA-256 is `942a0c59a13a2eccffceab551e73ca9a5a148d69ae6320b7bfa1a7a130aafad3`; upstream `bun.lock` SHA-256 is `b373f6f25523ebf61dde2831307ecdf3fbf965a49974f0357f9d40ee247f8b31`. These identify the source and downloadable candidate, not qualification. Other platforms are refused rather than using an installed floating `omp`.

Prerequisites are Linux x64, Bun, and a local Docker daemon at `/var/run/docker.sock`. No global OMP installation is touched. The build uses the digest-pinned Bun base image in `packages/omp/runtime/Dockerfile` and downloads the hash-checked upstream executable. If that base image is not cached, pull that exact digest first. Installation/build needs network; qualification does not need public network or provider credentials.

```sh
bun packages/omp/scripts/prepare-runtime.ts
bun test packages/omp/test/protocol
bun packages/omp/scripts/qualify-runtime.ts packages/omp/.runtime/pin.json packages/omp/.runtime/qualification-001
```

The qualification destination must not already exist; reruns get new directories. Qualification writes bounded raw streams, parsed events, exact startup inventory, tool receipts, independent request counts, a report, and `qualification.json`. It returns a nonzero exit status unless all protocol and actual-runtime checks pass. There is no prewritten passing receipt. A failed or unavailable runtime is not qualified.

Alternatively set `INTENT_LAB_RUNTIME_PIN` to an absolute pin JSON path and run `bun test packages/omp/test/runtime`. Without that variable the runtime test is explicitly skipped, not passed or qualified. Keep private generated artifacts in ignored `.runtime/` or the controller's private run root.

After a passing run, add its absolute `qualificationPath` and the SHA-256 of that receipt as `qualificationSha256` to the runtime pin, freeze a new condition with `settings.runtime_pin_digest = digest(pin)`, and retain the receipt/evidence. Never rewrite an old condition to claim a different image. Qualification is offline controlled-subject compatibility, not live discovery or provider compatibility evidence. Live smoke remains a separately authorized paid gate.

## Separate operator skill proof

After preparing the final image, run the separate no-paid-call probe:

```sh
bun packages/omp/scripts/qualify-operator.ts packages/omp/.runtime/pin.json packages/omp/.runtime/operator-001 .omp/skills/aeo-wizard
```

This mounts only the named skill directory read-only, never the repository/home. It starts a fresh operator container with skills enabled, observes `skill:aeo-wizard` in the real available-command inventory, invokes `/skill:aeo-wizard`, and requires the fake provider to receive the actual skill body. It writes its own `operator-qualification.json` with the skill hash, runtime identity, request count and captured evidence. It proves discovery and slash expansion only, not an interview or compilation. It never qualifies the cold worker. The cold worker continues to exclude this directory and all skill loading.

## APIs

`packages/omp/src/index.ts` exports:

- `doctorOMP(runtime?)`: `{ available, qualified, blockers, runtime }`. It checks actual image identity, in-container executable hash/version, the compatibility receipt, and configured credential presence without printing credential values.
- `qualifyOMP({ runtime, outputDir })`: executes the real pinned image with a deterministic local fake OpenAI chat-completions endpoint and controller fixture tools; returns the compatibility receipt. It never forwards requests to a paid endpoint.
- `executeOMP({ experiment, condition, intent, slot, runId, attemptId, attemptIndex, startedAt?, runtime, tools, signal?, developerOverride? })`: returns `{ observation, artifacts, attestation, toolReceipts }`. The controller supplies an already reserved/authorized frozen attempt. `startedAt` preserves the timestamp journaled before dispatch. The parent persists `CapturedArtifact.bytes` atomically and binds the matching IDs in `observation.receipt_refs`.
- `HOST_TOOLS`: exactly two closed JSON schemas. `search_web({query,count?,offset?}, signal)` and `fetch_url({url}, signal)` return `{ content, isError?, metadata?, observedCost? }`. Query limits are 600 characters/75 words; count 1–20 and offset 0–9. The collector enforces URL/DNS/redirect/SSRF policy. Semantic failures must set `isError: true`.

`RuntimePin` contains fixed `release`, `sourceCommit`, `executablePath: '/opt/omp'`, `executableSha256`, `dependencyLockSha256`, immutable `imageDigest`, optional `qualificationPath` plus `qualificationSha256`, and for live work `provider: {endpoint, credentialEnv, credentialRef, maxRequests, pricing, pricingSourceRef}`. `endpoint` is the exact HTTPS chat-completions endpoint; the current adapter supports OpenAI-compatible HTTP/SSE, not arbitrary provider APIs or WebSockets. The credential variable must be explicitly named, present, and nonempty. It is read by the controller, not inherited by OMP. Live conditions require `settings.thinking_level: 'off'` and positive `settings.max_cost_usd`. Provider request and tool caps are enforced independently of OMP's advisory cost cap. `pricing` has nonnegative `input`, `output`, `cacheRead`, and `cacheWrite` USD-per-million-token rates, with positive input or output rate and a retained `pricingSourceRef`; missing pricing refuses live execution instead of treating it as free. Model usage/billing not evidenced remains null. Catalog estimates are separate from observed billing. Output request limits narrow to the remaining token budget; reported input/output usage is reconciled before another request. A provider can exceed a requested token limit in flight; this is retained as budget exhaustion, not represented as an invoice guarantee.

The developer override still requires the fixed hash/image and an explicitly `unqualified` condition. It cannot label a public/comparable baseline runtime-qualified.

## Isolation and startup

Every attempt starts a new unprivileged container with read-only root, dropped capabilities, no-new-privileges, PID/memory/CPU bounds, bounded tmpfs home/session/work directory, and `--network=none`. It receives only read-only generated neutral configuration and one controller-owned Unix socket directory. Neither repository nor host home, SSH agent, Docker socket, wizard skill, expected answer, project registry, credentials, or previous transcript is mounted. A fresh `cwd` is **not** the isolation boundary.

The upstream executable extracts native addons on first startup. A separate 256 MiB executable tmpfs at `/trial/home`, owned by UID/GID 65532 with mode 0700, permits that loader and private runtime state; the other temporary mounts remain non-executable. It is fresh for every attempt, capped by the container memory limit, and never backed by the host home.

A loopback-only in-container HTTP relay reaches that Unix socket. The controller accepts only POST `/v1/chat/completions`, the exact model, and the declared request count. Production forwarding goes only to the frozen endpoint with redirects refused. Provider credentials never enter the container or process argv. Search/fetch occurs in controller callbacks, not through subject network access. All other subject egress is denied by its network namespace.

Startup waits for `ready`, negotiates RPC v2, installs both host tools as `essential` with `readsSkillUris:false`, and calls `get_state`. Before sending a task it checks full schemas/descriptions, empty messages and queues, no background work, settled state, exact provider/model/thinking, and the complete system prompt. Dynamic tool mounting and all source-specified auxiliary features are disabled in the fixed overlay.

Important source fact: `--system-prompt` replaces the main prompt but OMP 18.18.9 still appends its built-in project-context block with kernel/architecture and three critical task directives. The adapter attests that entire two-block prompt against the pinned template, not merely a neutral substring. OS facts are from the local Docker host; a remote daemon is not supported. Any extra project, skill, rule, or wizard text fails startup. The observed exact prompt hash is retained.

Sources: [RPC](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/rpc.md), [custom prompt](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/packages/coding-agent/src/prompts/system/custom-system-prompt.md), [project prompt](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/packages/coding-agent/src/prompts/system/project-prompt.md), [models](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/models.md).

## Lifecycle and accounting

Admission success is not answer success. The worker correlates one terminal `prompt_result` and waits for settlement. Local command completion is rejected. Unexpected background continuations invalidate the condition. Authoritative `message_end` payloads survive compacted `agent_end`; paginated final history must match the streamed transcript, excluding only OMP's host-added assistant `completedAt`, numeric `contextSnapshot` metrics, and the explicit `errorId: 0` no-error sentinel. Original frames retain those fields; nonzero error IDs are not normalized away. Answer, usage, tools and all other fields must still match.

The strict byte decoder validates UTF-8, duplicate JSON keys, canonical base64, chunk identity/order/count/length, interruption, missing chunks, physical frames, and EOF. Limits are 1 MiB physical frames, 8 MiB logical frames and total stdout, 1 MiB stderr, 512 KiB each host result, and 20,000 final-answer characters. The runtime advertises 64 MiB logical frames, but this controller deliberately enforces its smaller capture bound. Overflow is incomplete `capture_error`, never a silent successful elision.

Tool calls get monotonic receipts before execution. Duplicate IDs cannot execute again. Cancellation propagates to callbacks; a late completion cannot write a result or change the terminal verdict. Callback failures remain top-level `isError` tool results. Deadline, tool-count, provider-count, and OMP cost-cap exhaustion retain spent usage under the same planned slot. Unknown provider billing is null, not zero. The controller remains responsible for campaign reservation/reconciliation and new attempt identity on explicit retries.

Stock OMP's low-level HTTP retry loop is separate from `retry.enabled`. The controller terminates an admitted attempt on HTTP 408/429/5xx or transport failure, retaining the original status/request receipt as a provider error before another upstream dispatch. Cancellation closes the subject's inference bridge; it never turns the error into a successful response. Qualification verifies exactly one dispatched request for a transient 500. Repeated identical inference bodies are also refused before dispatch, including stock OMP's empty-answer retry; genuine tool continuation carries new message evidence and a different body. Explicit retries, if commissioned, belong to new journaled attempts rather than a hidden provider retry loop.

Shutdown keeps draining output after stdin closes. Cancellation sends abort, waits a bounded grace period, then removes the named container and kills the CLI transport. EOF, spawn failures, nonzero exits, malformed transport, and lost terminal evidence remain technical failures rather than discovery misses.
