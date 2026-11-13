# Output contract

Use the [core schema](../../../../schemas/intent-lab.schema.json) and [generated types](../../../../packages/core/src/contracts/types.ts). The [contract specification](../../../../docs/references/intent-lab-spec/specs/02-contracts.md) defines record semantics. Do not create a second schema here.

The compiler writes private project, intent, capability, source, artifact, recipe, rubric and experiment records. `brief.md` explains them. It is not runtime truth. `wizard-state.json` stores confirmed values, unknowns, assumptions and the next question. `validation.json` separates validity from live readiness.

The subject sample is selected case rows × repetitions × conditions. Retries and judge calls do not add users. Brandless projects have no branded controls. Target-brand metrics are not applicable.

Freeze copies every bound input and receipt into a content-addressed snapshot. Hash source bytes exactly. Never mutate a frozen experiment. Changed measured inputs create a successor. Re-freezing unchanged inputs returns the original timestamp and path.

Only generated schema credential references are allowed. Do not write secrets, unnecessary personal notes or raw conversations. Export requires a separate review.

The synthetic adapter templates use `fixture-` filenames. The controller writes separate final output files. Every synthetic record must retain its label after identity rebinding.
