import Ajv2020 from 'ajv/dist/2020.js';
import { canonicalJSON } from '../contracts/json.ts';
import type { JsonValue, Outcome } from '../contracts/types.ts';
import { isSemanticFailure } from '../evidence/index.ts';
import type { OutcomePredicate } from './index.ts';

export interface OutcomePredicateConfig {
  version: 'intent-lab-outcome-predicates-v1';
  predicates: {
    predicate_id: string;
    version: number;
    outcome_type: Outcome['outcome_type'];
    payload_schema: Record<string, JsonValue>;
    equals: Record<string, JsonValue>;
  }[];
}
const validator = new Ajv2020({ strict: true }).compile<OutcomePredicateConfig>({
  type: 'object',
  additionalProperties: false,
  required: ['version', 'predicates'],
  properties: {
    version: { const: 'intent-lab-outcome-predicates-v1' },
    predicates: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['predicate_id', 'version', 'outcome_type', 'payload_schema', 'equals'],
        properties: {
          predicate_id: { type: 'string', minLength: 1, maxLength: 20000 },
          version: { type: 'integer', minimum: 1 },
          outcome_type: {
            enum: [
              'first_valid_read',
              'qualified_enquiry',
              'signup_verified',
              'recipe_completed',
              'first_workflow_complete',
            ],
          },
          payload_schema: { type: 'object' },
          equals: {
            type: 'object',
            minProperties: 1,
            maxProperties: 100,
            propertyNames: { type: 'string', pattern: '^/' },
          },
        },
      },
    },
  },
});
function pointer(
  payload: JsonValue,
  path: string,
): { found: boolean; value: JsonValue | undefined } {
  if (/~(?![01])/.test(path)) throw new Error('Invalid JSON pointer escape');
  let current: JsonValue | undefined = payload;
  for (const token of path
    .slice(1)
    .split('/')
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, token))
      return { found: false, value: undefined };
    current = Reflect.get(current, token);
  }
  return { found: true, value: current };
}
/** Compile reviewed declarative JSON, never arbitrary project JavaScript. */
export function parseOutcomePredicates(value: unknown): Record<string, OutcomePredicate> {
  canonicalJSON(value);
  if (!validator(value)) throw new Error('Invalid declarative outcome predicate configuration');
  const result: Record<string, OutcomePredicate> = Object.create(null);
  for (const entry of value.predicates) {
    const key = `${entry.predicate_id}@${entry.version}`;
    if (Object.hasOwn(result, key)) throw new Error('Duplicate versioned outcome predicate');
    // Transport acknowledgements and assistant claims never constitute semantic completion.
    const semanticPaths = Object.keys(entry.equals).filter(
      (path) =>
        !/(?:^|\/)(?:success|ok|status|status_code|http_status|http_code|tool_returned|assistant_says_complete|message)$/i.test(
          path,
        ),
    );
    if (!semanticPaths.length)
      throw new Error(
        'Outcome predicate requires semantic fields beyond transport success or an assistant statement',
      );
    for (const path of Object.keys(entry.equals)) pointer(null, path);
    const payloadValidator = new Ajv2020({ strict: true, allErrors: true }).compile(
      entry.payload_schema,
    );
    const expected = structuredClone(entry.equals);
    result[key] = Object.assign(
      (payload: JsonValue): Outcome['result'] => {
        if (isSemanticFailure(payload)) return 'failed';
        if (!payloadValidator(payload)) return 'failed';
        for (const [path, value] of Object.entries(expected)) {
          const actual = pointer(payload, path);
          if (!actual.found || canonicalJSON(actual.value) !== canonicalJSON(value))
            return 'failed';
        }
        return 'succeeded';
      },
      { outcome_type: entry.outcome_type },
    );
  }
  return result;
}
