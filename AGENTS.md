# Intent Lab

Read docs/references/intent-lab-spec/HANDOFF.md and the relevant ExecPlan before changing contracts. The imported archive is immutable provenance; implementation progress lives in docs/implementation.md.

Core owns schemas, normalized records and integrity. Adapters depend on core, never the reverse. The CLI assembles adapters. Keep fixtures, controlled OMP, API, consumer captures and production outcomes distinct. Unknown is not zero. Never relabel synthetic observations as measurements of a user's site.

Private projects and runs belong under .intent-lab (ignored). No paid inference, publication, account access, personal skill installation or production mutation without explicit scoped authorization. Default checks are offline. Run bun run check, bun test, bun run build after integration, not concurrently with edits.
