# Troubleshooting

[Documentation home](../README.md)

Start with `bun run intent-lab --help`. Run commands from the repository root, using the pinned Bun version and installed dependencies.

| Symptom | Next action |
| --- | --- |
| Clone says repository not found | Check repository access and Git authentication. The repo remains private until an explicit publication decision. |
| Bun is missing or has a different version | Install Bun 1.4.4, then run `bun install --frozen-lockfile`. Do not rewrite the lockfile to bypass installation errors. |
| Project initialization refuses the destination | Choose a new empty directory. Preserve existing projects and runs. |
| You do not know the frozen file path | Use the `experiment` value returned by freeze. Do not guess an identifier or use the draft as a frozen file. |
| Demo contains a budget failure or provider failure | This is intentional in Maple. Compare with the quickstart's expected results. |
| Your custom project produces synthetic answers | This is the default. A website URL or API key does not enable live measurement. |
| Live preflight refuses a run | Read the blocker. Check frozen authorization, expiry, condition digests, runtime qualification, pricing receipts, and caps. |
| The second prompt is skipped for budget reasons | Inspect cost scope, unknown exposure, full-attempt reservations, and request caps. Do not change a completed run's budget. |
| Report or replay rejects evidence | Preserve the directory. Check retained receipts and hashes. Do not fetch replacements or edit evidence to force a pass. |
| A runtime qualification test is skipped | A skip is not qualification. Follow the explicit runtime setup and qualification procedure. |

## A run stopped or reporting failed after dispatch

A failed CLI command does not mean no paid request occurred. Inspect retained evidence before any new run. Do not delete a writer lease while its process may still be active.

Once the writer has stopped, use a new output directory for offline recovery:

```sh
bun run intent-lab recover --run BROKEN_RUN --action cancel --output NEW_RECOVERY_DIRECTORY
```

Replace both placeholders with your paths. Recovery does not retry inference. It preserves completed observations and records uncertain attempts as canceled with unknown exposure. Closed, unsealed runs can be finalized offline if their evidence is valid. Already sealed runs use replay instead.

Recovery is not a general evidence-repair command. If validation still fails, preserve the originals and report the error. Do not normalize or rewrite historical evidence without a separately recorded correction and provenance.

## Report a reproducible problem

Include:

- The source revision, Bun version, operating system, and whether Docker/OMP is involved.
- The command with private paths replaced by placeholders.
- The error code and sanitized message.
- Whether the run was synthetic or live, and whether dispatch might have occurred.
- A minimal synthetic reproduction when possible.

Do not attach `.intent-lab/`, `.runtime/`, environment dumps, API keys, authorization headers, raw conversations, or unreviewed reports to a public issue. For a suspected vulnerability, obtain a private reporting channel from the repository owner before sharing exploit details. A dedicated public security contact remains a [release prerequisite](checklist.md).
