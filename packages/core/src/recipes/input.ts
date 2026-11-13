import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { RecipeWitness } from './index.ts';

const ajv = new Ajv2020({ strict: true, allErrors: true });
addFormats(ajv);
const text = { type: 'string', minLength: 1, maxLength: 20000 };
const validate = ajv.compile<RecipeWitness>({
  type: 'object',
  additionalProperties: false,
  required: ['value', 'host', 'captured_at', 'valid_until', 'evidence_refs', 'input_digest'],
  properties: {
    value: {},
    host: text,
    captured_at: { type: 'string', format: 'date-time' },
    valid_until: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    evidence_refs: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true, items: text },
    input_digest: { type: 'string', pattern: '^[a-f0-9]{64}$' },
  },
});
export function parseRecipeWitness(value: unknown): RecipeWitness {
  if (!validate(value)) throw new Error('Invalid recipe witness schema');
  return value;
}
export function parseRecipePrerequisites(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.some((v) => typeof v !== 'string' || !v.trim()) ||
    new Set(value).size !== value.length
  )
    throw new Error('Recipe prerequisites must be distinct nonempty strings');
  return value;
}
