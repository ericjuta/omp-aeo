# Concepts and report interpretation

[Documentation home](../README.md)

## The experiment vocabulary

| Term | Meaning |
| --- | --- |
| Operator | The person or assistant designing the experiment |
| Subject | The isolated agent answering a task, without the operator's private context |
| Project | Your editable objective, audience tasks, claims, sources, and experiment draft |
| Intent case | A task someone might ask an answer engine to perform |
| Condition | The declared runtime, model, surface, retrieval settings, and other execution choices |
| Slot | One planned case/variant/repetition under a condition |
| Attempt | One execution of a slot; a retry is another attempt, not another planned slot |
| Observation | The captured answer or failure, with its usage and evidence references |
| Source receipt | A record identifying source evidence and its provenance |
| Artifact | Retained bytes, such as a response or document, with an integrity hash |
| Freeze | Copy and hash the declared inputs so later execution cannot silently change the experiment |
| Seal | A set of hashes binding completed run files |
| Replay | Validate the saved run and reconstruct its report without retrieval or new judging |
| Outcome witness | Evidence that a real task completed; an answer alone is not a witness |

Hashes help detect changes. They do not establish whether a source is true or a judge is correct.

## Keep evidence types separate

- **Synthetic fixture:** authored answers and failures. Useful for checking the software, not measuring discovery.
- **Controlled OMP:** a cold agent with declared tools and settings. This is not a consumer ChatGPT or Gemini session.
- **Provider API:** an answer from a declared API configuration. It does not stand in for that provider's consumer interface.
- **Manual consumer capture:** retained evidence from an identified consumer surface and capture time.
- **Production outcome:** independently captured evidence of task completion, with its attribution limits.

Do not combine these into one visibility score. A citation does not prove the cited page supports the claim. A mention does not prove recommendation, and neither proves conversion.

## Read a report in this order

1. **Identity and conditions:** Is the evidence synthetic or live? Which model, surface, retrieval mode, and frozen inputs does it describe?
2. **Slot accounting:** How many slots were planned, answered, failed technically, exhausted a budget, or never dispatched?
3. **Coverage and denominators:** Which population does each rate describe?
4. **Judgements:** Is a dimension pass, fail, inconclusive, or not applicable? Is supporting evidence present?
5. **Costs:** Are amounts observed, estimated, or unknown? What spending scope was authorized?
6. **Outcomes:** Is completion observed, inferred, or unknown? What witness supports it?

In the Maple demo, capture coverage includes a healthy budget-failure observation but excludes the technical failure. The mention rate uses valid answers as its denominator. Discovery yield uses all planned slots. See the [quickstart's expected results](quickstart.md#4-check-the-result) for the exact fixture values.

## Interpret negative and missing results honestly

A valid answer that omits the target can be a discovery miss. A transport error cannot: the subject did not produce a valid answer. A slot skipped before dispatch is not an attempted failure.

Unknown cost is not zero cost. Missing outcome evidence is not zero conversions. Inconclusive grading is not a failed capability.

The proposed semantic calibration cases still need human review. Do not turn their existence into an accuracy claim. Comparisons are descriptive unless the experimental design supports a stronger conclusion. See [evidence and outcomes](../evidence.md) and [implementation status](../implementation.md).
