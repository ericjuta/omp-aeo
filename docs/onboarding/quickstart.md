# Quickstart: your first report without keys

[Documentation home](../README.md)

## Requirements

- Git and [Bun](https://bun.sh/) **1.4.4**, the repository's pinned package-manager version.
- Network access to clone the repository and install dependencies.
- A terminal and a writable local directory.

The demo itself runs offline. It does not need Docker, OMP, provider credentials, or a paid account. The maintained execution evidence is from Linux. Other operating systems are not established by this walkthrough.

## 1. Get the source

```sh
git clone https://github.com/ericjuta/omp-aeo.git
cd omp-aeo
bun --version
bun install --frozen-lockfile
```

The repository currently requires access while private. A repository-not-found response can mean that your account lacks access. These instructions do not assume a published npm package.

## 2. Create and inspect the demo

Run all remaining commands from the repository root:

```sh
bun run intent-lab init --example maple-docs --project .intent-lab/projects/demo
bun run intent-lab project validate --project .intent-lab/projects/demo
bun run intent-lab experiment preview --project .intent-lab/projects/demo
bun run intent-lab experiment freeze --project .intent-lab/projects/demo
```

Use an empty destination. If `demo` already exists, choose a different project name rather than deleting prior evidence.

Validation should return `valid: true`. Preview shows the planned cases, conditions, budget, and readiness. Freeze returns an `experiment` path containing a content-derived identifier. Your identifier may differ from another checkout's.

## 3. Execute the frozen fixture

Copy the exact returned `experiment` path into the variable below. Replace the placeholder before running the command:

```sh
FROZEN_FILE='PASTE_THE_RETURNED_EXPERIMENT_PATH'
bun run intent-lab run --experiment "$FROZEN_FILE"
```

The command returns a `run` directory and a report. Copy that directory into the next variable:

```sh
RUN_DIRECTORY='PASTE_THE_RETURNED_RUN_DIRECTORY'
bun run intent-lab replay --run "$RUN_DIRECTORY"
bun run intent-lab report --run "$RUN_DIRECTORY"
```

Replay verifies saved evidence without calling providers. Its `report_digest` should equal the original report digest. Report renders a human-readable view.

## 4. Check the result

Maple is an authored four-slot fixture, not a scan of a real site:

| Check | Expected result |
| --- | --- |
| Planned slots | 4 |
| Valid answers | 2 |
| Budget failures | 1 |
| Technical failures | 1 |
| Capture coverage | 3/4 (75%) |
| Mention rate among valid answers | 1/2 (50%) |
| Discovery yield over planned slots | 1/4 (25%) |
| Production completion | Unknown |
| Paid provider requests | 0 |

The intentional failures demonstrate honest reporting. Do not try to make every row green. [Concepts](concepts.md) explains why these denominators differ.

## What you created

- A private draft under `.intent-lab/projects/demo`.
- A frozen snapshot beneath that project's `frozen/` directory.
- A run directory containing a journal, observations, evidence, grades, and report files.

Keep `.intent-lab/` out of Git. Do not edit a frozen snapshot or a completed run to change its result. Edit a draft and freeze a successor instead.

**Next:** [create your own project](your-first-project.md), or use [troubleshooting](troubleshooting.md) if a step fails.
