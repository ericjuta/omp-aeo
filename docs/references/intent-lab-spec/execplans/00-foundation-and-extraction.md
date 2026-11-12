# ExecPlan 00 — Establish the repository and extract the evidence core

**Status:** ready to implement after accepting the specification's repository boundaries. All commands below are proposed implementation commands. They are not runnable against this specification archive, which has no application implementation.

## Purpose and user-visible outcome

Create the independent `intent-lab` workspace and the smallest dependable evidence foundation. A contributor can install the declared toolchain, run offline checks, inspect documented schemas and replay a synthetic lifecycle without any Gina account or model key. Later work can build the wizard and OMP adapter without importing product-specific eval contracts.

The public product goal is to help a person define a discovery problem, gather evidence and decide a useful improvement. This plan establishes evidence integrity; it does not claim to measure live AEO visibility.

## Context

The source precedent is public `askgina/plugins@d42106bc4d2c23a5eb69bc44b473c255de04d2df`. Its eval package provides hashing, transcript handling, lifecycle journals, replay and publication conventions, but imports Gina workspace packages and Effect RC. Its OMP adapter uses ACP. The generic project uses Bun/TypeScript, JSON Schema 2020-12 interchange contracts and a separately qualified RPC adapter. Read [the extraction specification](../specs/05-extraction.md) before choosing individual files.

## Progress

- [ ] Create the workspace, package boundaries and offline CI commands.
- [ ] Record source provenance and applicable license/notices.
- [ ] Introduce strict schema validation and canonical serialization policy.
- [ ] Adapt bounded hashing/transcript/journal primitives with relevant tests.
- [ ] Add the content-completeness regression fixture.
- [ ] Demonstrate a synthetic receipt/replay seam and document commands.
- [ ] Complete review and attach command output to the implementation PR.

Update this checklist with dated evidence as work proceeds. Do not mark source research as implementation.

## Decisions and constraints

1. Use `packages/core`, `packages/cli`, `packages/omp`, and `packages/collectors`. Core cannot import the other packages; adapters depend on core contracts.
2. Keep no runtime dependency on `@askgina/evals` or `@askgina/*`. Do not adopt Effect unless a separate, evidenced decision justifies it.
3. Use stable versioned JSON Schema 2020-12 at file/interprocess boundaries. Reject unknown keys unless a field is explicitly an extension map. Avoid permissive schemas that silently discard misspellings.
4. Keep raw project runs private by default. Use synthetic evidence in tests and repository examples.
5. Treat OMP 18.18.9 as a candidate; qualifying or upgrading it belongs to the OMP plan. No binary is needed for this plan.
6. Keep the existing upstream repository untouched. Work in the new repository; opening a correction upstream is a separate contribution.

## Implementation steps

### 1. Bootstrap the independent workspace

Create the four packages, root scripts and dependency-direction lint rule. Pin Bun and dependency versions in the lockfile and toolchain declaration. Provide `check`, `test` and `build` without network or provider credentials after installation. Add a minimal root `AGENTS.md`, contribution guide and `.gitignore` for runtime evidence, local credentials and work profiles. Public examples live separately from ignored run outputs. Do not copy upstream dashboard, CI deployment or private API assumptions.

### 2. Establish extraction provenance

Read the selected source files at the exact upstream commit. Record their SHA-256 byte digests, original path, proposed destination and change summary in `upstream/extractions.json`. Add the applicable Apache-2.0 license text and attribution/modification notices. Copy only selected files or functions; document why each survived. Record retained tests beside its source entry. Avoid a monolithic copy followed by deleting obvious branding.

### 3. Define the minimum contract boundary

Add schema version identifiers, bounded identifiers, UTC timestamps, nullable unknown measurements and explicit evidence completeness. Define a canonical JSON serialization version and test stable key order, array order, Unicode and rejection of non-JSON values. Validate before hashing. Hash exact persisted bytes separately when binding a file receipt; do not confuse semantic-object hashes with raw-file digests.

Introduce only the minimal lifecycle seam required here: declared identity, started attempt, terminal disposition and captured artifact receipt. Full experiment semantics remain in the campaign-contract plan.

### 4. Adapt the evidence primitives

Adapt hashing, bounded transcript collection and exclusive journal creation. Preserve redaction across split deltas, bounded nested JSON, sealed snapshots, explicit truncation, private file mode and predictable failure codes. Replace domain-specific schemas rather than wrapping them. Keep transport decoding outside core. Journals must not overwrite an existing run or convert interrupted records into success.

### 5. Add a completeness regression and synthetic replay

Represent an expected set of 68 synthetic page identities and a six-page supplied subset. The validator must reject it before quality aggregation. Cover an extra identity, duplicate identity, missing status, invalid verdict, changed source digest and rubric mismatch. Replay one valid synthetic lifecycle from persisted evidence; replay must make no network call and must report evidence gaps without inventing observations.

## Proposed commands

Run these from the future `intent-lab` repository root after the implementation exists:

```sh
bun install --frozen-lockfile
bun run check
bun test
bun run build
```

The implementation PR should document the actual fixture/replay command once its CLI entrypoint exists. Do not add a fake working command to this handoff.

## Validation and acceptance evidence

Require passing offline schema, dependency-direction and behavior tests. Verify both an unrelated documentation project and a generic service project can use the same minimal contracts without core changes. Search source and lockfile for unintended Gina dependencies and fixed endpoint/catalog assumptions; preserve intentional upstream citations/notices. Record command exit codes and representative fixture output. A successful build alone is insufficient.

## Recovery and idempotency

Use small commits: workspace, schema seam, digest, transcript, journal, fixture. Existing evidence is immutable; migrations write new versioned outputs. Exclusive-create conflicts are actionable errors, not retry-with-overwrite behavior. If an extraction introduces excessive coupling, revert that unit and port its behavior independently while retaining provenance for any surviving code. Do not modify the upstream baseline or discard failing tests to finish the extraction.

## Dependencies and completion

No provider credentials, live APIs or OMP installation are dependencies. This plan unlocks campaign contracts, the wizard's artifact compiler and adapter work. It is done when a fresh checkout passes the documented offline commands, synthetic replay is deterministic, incomplete coverage is rejected, notices/provenance are reviewable, and core is product-independent. Publishing the repository or package is not part of this plan.
