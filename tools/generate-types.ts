import { compile } from 'json-schema-to-typescript';
import { readFile, writeFile } from 'node:fs/promises';
const schema = JSON.parse(await readFile('schemas/intent-lab.schema.json', 'utf8'));
const names: Record<string, string> = {
  project: 'Project',
  intent_case: 'IntentCase',
  source_receipt: 'SourceReceipt',
  artifact_receipt: 'ArtifactReceipt',
  capability: 'Capability',
  recipe: 'Recipe',
  experiment: 'Experiment',
  observation: 'Observation',
  judgement: 'Judgement',
  outcome: 'Outcome',
  wizard_state: 'WizardState',
  slot_disposition: 'SlotDisposition',
  grade_set: 'GradeSet',
};
for (const [key, value] of Object.entries(names)) schema.$defs[key].title = value;
// Conditional refinements are enforced by Ajv at ingestion; the type generator
// otherwise drops the entire object when it encounters if/then-only allOf.
for (const value of Object.values(schema.$defs))
  if (typeof value === 'object' && value !== null && 'allOf' in value) delete value.allOf;
for (const [key, value] of Object.entries(schema.$defs))
  if (typeof value === 'object' && value !== null)
    (value as Record<string, unknown>).title ??= key
      .split('_')
      .map((s) => s[0].toUpperCase() + s.slice(1))
      .join('');
await writeFile(
  'packages/core/src/contracts/types.ts',
  await compile(schema, 'LabRecord', {
    bannerComment:
      '/* Generated from schemas/intent-lab.schema.json. Run bun run generate:types. */',
    unreachableDefinitions: true,
    additionalProperties: false,
    maxItems: -1,
    style: { singleQuote: true, printWidth: 100 },
  }),
);
