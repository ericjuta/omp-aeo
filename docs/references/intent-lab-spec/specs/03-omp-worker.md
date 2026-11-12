# OMP worker contract

Status: implementation specification; no live worker has been built or qualified by this handoff.

## Decision and source baseline

Use OMP as a separately installed, pinned child process over its documented stdio RPC dialect. Keep the adapter in `packages/omp`; keep cases, evidence, grading, and reports in `packages/core`. Core replay must work without OMP, credentials, or network access. Do not fork OMP or import its session internals into the generic domain model.

The candidate pin is **OMP 18.18.9**, upstream commit `50da2d357039404a81d7c64622740ce13e4c54b4`, released on 11 November 2026. Its package declares Bun `>=1.4.4`. The RPC, CLI, settings, skill-loading, and model-configuration contracts below were inspected at that commit. This is a **source-verified candidate**, not a runtime-qualified release. The earlier 18.18.0 snapshot remains source history; qualification must use the selected executable and image, not a floating tag. Record the actual executable SHA-256 and image digest at build time; none is supplied or invented here.

Sources: [RPC](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/rpc.md), [CLI](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/cli-reference.md), [settings](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/settings.md), [package](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/packages/coding-agent/package.json).

## Isolation and context

Allocate one process and ephemeral container filesystem per trial attempt. A fresh directory or OMP profile isolates some state; neither is a security boundary. The container has a clean home, an empty subject working directory, read-only runtime/config mounts, a bounded writable evidence area, and no host repository, SSH agent, Docker socket, cloud credentials, or home-directory mounts. Its network route permits the configured inference endpoint only. Search and document retrieval execute in controller-owned services with separate network and credential policy.

The controller retains the target entity, brand aliases, capability proofs, expected answer, user wizard transcript, accepted intent registry, and grading rules. The cold subject receives only the task wording, explicit user constraints, neutral system instructions, and neutral search/fetch schemas. A branded prompt is a separate declared calibration condition. A direct-entry recipe is another condition. Neither may quietly replace a failed discovery continuation.

OMP loads dotenv files from the launch directory, agent directory, config root, and home. An environment allowlist therefore requires an empty filesystem too. Start with a clean container environment; pass only runtime necessities and the one intended provider credential. Do not inherit `PI_*`, `OMP_*`, `OTEL_*`, `DEBUG*`, proxy settings, or unrelated provider keys. Log allowed variable names and credential-reference IDs, never values. Do not pass secrets with `--api-key` on the command line. For custom `models.yml` configuration, `apiKey: ENV_NAME` falls back to the literal string when the variable is absent: reject absent or empty credentials before launch.

Sources: [environment resolution](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/environment-variables.md), [model/auth configuration](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/models.md).

## Launch recipe

The implementation must build an argument array, not concatenate a shell command. This shell form describes the same intended arguments; placeholders come from a frozen, validated condition:

```sh
omp --mode rpc --no-ui --profile default \
  --cwd /trial/subject --session-dir /trial/session \
  --config /trial/config/omp.yml \
  --system-prompt /trial/config/subject.txt \
  --model '<provider>/<exact-model-id>' --thinking '<explicit-level>' \
  --no-tools --no-skills --no-rules --no-context-files \
  --no-extensions --no-lsp --no-pty --no-prewalk --no-title \
  --max-time '<declared-duration>' --max-cost '<positive-declared-usd>'
```

Use the default profile in a clean container, optionally relocating its agent directory with `PI_CODING_AGENT_DIR=/trial/agent`. Do not combine that relocation with a named profile: named profiles ignore it. Do not use `--continue`, `--resume`, `--fork`, session import, model aliases, positional file arguments, or ambient extensions. RPC rejects `@file` CLI arguments. Inspect the effective model and thinking level after startup; a mismatch fails preflight.

The generated overlay must include these source-verified controls, with final validity checked against the selected executable:

```yaml
autoResume: false
tools:
  xdev: false
  intentTracing: false
skills:
  enabled: false
mcp:
  enableProjectConfig: false
  notifications: false
async:
  enabled: false
advisor:
  enabled: false
memory:
  backend: off
autolearn:
  enabled: false
  autoContinue: false
compaction:
  enabled: false
contextPromotion:
  enabled: false
retry:
  enabled: false
  modelFallback: false
  usageAwareFallback: false
providers:
  cacheWarming: off
  anthropic:
    serverSideFallback: false
spotlight:
  experiment:
    enabled: false
telemetry:
  otlpExportEnabled: false
```

These settings eliminate known auxiliary generation and source-discovery paths; they are not a sandbox. `--no-extensions` still allows explicit extension arguments, so the launcher must not add them. There is no invented `mcp.enabled` toggle in this contract. Empty configuration roots and observed tool inventories remain required. Disable or account for any additional side-request feature found during qualification. Fail the qualification on unexpected outbound requests, including catalog/update probes, rather than opening broader network access silently.

## RPC lifecycle and evidence

OMP RPC is newline-delimited JSON, not JSON-RPC 2.0. Preserve stdout bytes and parsed events separately; stderr is diagnostic evidence, never a verdict. Apply bounded buffering and continuously drain output.

1. Await `ready` with a startup timeout. Negotiate protocol v2 using `{ "id": "protocol-1", "type": "negotiate_protocol", "protocolVersion": 2 }` and require success.
2. Register exactly `search_web` and `fetch_url` with `set_host_tools`. Set `loadMode: "essential"` explicitly; host tools otherwise default to discoverable. Use closed JSON schemas and `readsSkillUris: false`.
3. Call `get_state`. Verify the exact model, thinking level, zero prior messages/queues, settled state, full system prompt, and the two expected tool definitions. Hash the returned prompt and tool schemas. With `tools.xdev: false`, assert the inventory is exact; `dumpTools` alone is insufficient when dynamic devices are enabled.
4. Send one `prompt` with a unique command ID. A successful `response` acknowledges admission. It does not establish completion or a successful provider request.
5. Serve `host_tool_call` requests by their host request ID and retain `toolCallId`, arguments, timestamps, adapter/version, returned bytes, semantic status, truncation metadata, and content digests. Propagate cancellation from `host_tool_cancel.targetId`. A host failure uses top-level `isError: true` in `host_tool_result`; a successful transport can still return an application failure, which must remain explicit in the receipt.
6. Correlate exactly one terminal `prompt_result` for that prompt. Interpret `status: completed | aborted | error`; a provider error can follow an admission response with `success: true`. Builtin local commands may instead complete in a response with `data.agentInvoked: false`; ordinary case prompts must not take this path.
7. Completion is provisional until `prompt_result.sessionSettled` is true or a later `session_settled` arrives. `agent_end` is a turn boundary and has no prompt identity. A background continuation may still occur; any undeclared auxiliary activity invalidates the condition even if it later settles.
8. Collect authoritative final messages, usage/session statistics, and final state, then close stdin and await bounded shutdown. EOF after admission without a terminal result is an incomplete attempt, never a discovery miss.

Protocol v2 chunks require strict validation of `chunkId`, index, count, byte length, ordering, UTF-8, and reassembly limits. Prefer the pinned exported `RpcFrameDecoder` if it fits the adapter dependency boundary; otherwise implement the documented decoder with identical fault tests. Retain `message_end` messages: oversized `agent_end` frames may omit already-streamed messages. Any `rpc_frame_error`, unreconciled truncation, or missing message page makes capture incomplete. Preserve unknown event fields in raw evidence while validating required known fields.

## Limits, retries, and outcome mapping

The controller owns wall time, tool-call counts, output bytes, maximum provider requests, campaign reservations, and cancellation. OMP's `--max-cost` checks before sending a request; in-flight spend can exceed it. It uses catalog prices and excludes some background memory work. It is an additional guard, not a guaranteed invoice ceiling.

For the first condition, disable runtime retries and fallback. A controller retry creates a new attempt under the same declared slot, preserving the failed attempt. Select attempts by a predeclared rule, never by the most favorable answer. Later conditions may allow bounded same-model retries if their policy, count, time, and cost are recorded. Provider SDK retries must be established with a counting fake endpoint or controlled inference proxy; unknown hidden request counts remain unknown. Keep model, search, fetch, and judging cost separate. Record provider-reported usage and catalog estimates with their respective provenance.

Map healthy task-budget exhaustion to a completion failure under the declared budget. Map infrastructure outages, malformed transport, missing evidence, and startup contamination to technically invalid evidence. A provider refusal is an observed response category, not automatically a transport failure. A deliberate controller cancel is distinct from a runtime crash. All consume their planned slot; reports separately show observation coverage, valid-answer results, and total spend.

## Wizard separation

The interactive operator skill belongs at `.omp/skills/aeo-wizard/SKILL.md`, with its references beneath that directory. From the repository, launch interactive `omp` and invoke `/skill:aeo-wizard` with optional intent text. OMP discovers skills one level beneath a skills root; arbitrary deeper nesting does not work. The skill's `name` and `description` must be explicit. This loading route is source-verified; installation and an interactive end-to-end test remain implementation gates.

The wizard may retain the user's project context. The measured worker must never inherit that conversation or skill. A wizard writes a declarative project configuration; the controller extracts a minimal trial input. Test this boundary with target-brand and expected-answer canaries.

Source: [skills](https://github.com/can1357/oh-my-pi/blob/50da2d357039404a81d7c64622740ce13e4c54b4/docs/skills.md).

## Qualification receipt

Publish a machine-readable compatibility receipt containing upstream commit/release, executable hash, image digest, architecture, Bun/runtime version where applicable, dependency lock digest, launch/config/prompt/tool-schema hashes, protocol capabilities, test IDs/results, and qualification date. A version change creates a new condition identity. Only the exact tested executable/image becomes supported. Source inspection alone must never produce `qualified: true`.
