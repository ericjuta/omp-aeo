import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import schema from '../../../../schemas/intent-lab.schema.json';
import { canonicalJSON } from './json.ts';
import type {
  Project,
  IntentCase,
  Capability,
  SourceReceipt,
  ArtifactReceipt,
  Recipe,
  Experiment,
  Observation,
  SlotDisposition,
  Judgement,
  GradeSet,
  Outcome,
  WizardState,
} from './types.ts';

export interface RecordMap {
  project: Project;
  intent_case: IntentCase;
  capability: Capability;
  source_receipt: SourceReceipt;
  artifact_receipt: ArtifactReceipt;
  recipe: Recipe;
  experiment: Experiment;
  observation: Observation;
  slot_disposition: SlotDisposition;
  judgement: Judgement;
  grade_set: GradeSet;
  outcome: Outcome;
  wizard_state: WizardState;
}
export const DIMENSIONS = [
  'entity_mentioned',
  'entity_cited',
  'entity_recommended',
  'claim_supported',
  'useful_next_step',
  'recipe_completed',
  'user_task_satisfied',
] as const;
export type DimensionName = (typeof DIMENSIONS)[number];

const ajv = new Ajv2020({
  strict: true,
  allowUnionTypes: true,
  allErrors: false,
  removeAdditional: false,
  coerceTypes: false,
  useDefaults: false,
});
addFormats(ajv);
ajv.addFormat('hostname', {
  type: 'string',
  validate: (host: string) =>
    host.length <= 253 &&
    /^[a-z0-9.-]+$/i.test(host) &&
    host
      .split('.')
      .every(
        (label) =>
          label.length >= 1 &&
          label.length <= 63 &&
          /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
      ),
});
ajv.addFormat('date-time', {
  type: 'string',
  validate: (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z$/.exec(value);
    if (!match) return false;
    const [, y, m, d, h, min, sec] = match;
    const date = new Date(value);
    return (
      Number.isFinite(date.getTime()) &&
      date.getUTCFullYear() === Number(y) &&
      date.getUTCMonth() + 1 === Number(m) &&
      date.getUTCDate() === Number(d) &&
      Number(h) < 24 &&
      Number(min) < 60 &&
      Number(sec) < 60
    );
  },
});
ajv.addSchema(schema);
const validators = new Map<keyof RecordMap, ValidateFunction>();

/** Validates without mutation, coercion, defaults or stripping. Error messages never embed values. */
export function validateRecord<K extends keyof RecordMap>(kind: K, value: unknown): RecordMap[K] {
  canonicalJSON(value);
  let validate = validators.get(kind);
  if (!validate) {
    if (!Object.hasOwn(schema.$defs, kind)) throw new Error('INVALID_RECORD: unknown record type');
    validate = ajv.compile({ $ref: `${schema.$id}#/$defs/${kind}` });
    validators.set(kind, validate);
  }
  if (!validate(value)) {
    const error = validate.errors?.[0];
    throw new Error(
      `INVALID_RECORD ${kind}: ${error?.keyword ?? 'schema'} at ${error?.instancePath ?? '/'}`,
    );
  }
  // AJV proves the schema-derived type. No fields are changed at this boundary.
  return value as RecordMap[K];
}
