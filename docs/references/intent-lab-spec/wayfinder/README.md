# Local decision tracker

`index.json` is the machine-readable index. Decision details live only in their Markdown records. Titles are the user-facing identity; IDs are stable linking keys.

The initial resolved records carry `resolution_basis: specification_recommendation`. They are design defaults for this handoff, not evidence that the user explicitly answered a human-in-the-loop question. Source facts inside them have primary links.

Open questions remain `open`; `blocked_by` lists other question IDs, not implementation PR numbers. `implementation_gate` links the ExecPlan whose concrete evidence will answer the question. A question is on the frontier when open, unclaimed, and all question dependencies are resolved. The initial records are unclaimed because no implementation is underway.

During implementation, claim a question before working, record evidence and the resolution in its file, then update this index and the map's one-line link. Human-in-the-loop questions require an actual human response; an agent cannot invent that response. Research/runtime qualifications can be answered from observed technical evidence. Importing records into an issue tracker must preserve title, dependencies, resolution basis, and source links.

The `specification_recommendation` status can be revised in a new decision if real evidence contradicts it. It must not be upgraded to `runtime_verified` merely because code compiles.
