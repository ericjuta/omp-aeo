import Ajv2020 from 'ajv/dist/2020.js';
import type { CalibrationCorpus } from './calibration.ts';

const text = { type: 'string', minLength: 1, maxLength: 20000 };
const dimensionNames = [
  'entity_mentioned',
  'entity_cited',
  'entity_recommended',
  'claim_supported',
  'useful_next_step',
  'recipe_completed',
  'user_task_satisfied',
];
const validate = new Ajv2020({ strict: true, allErrors: true }).compile<CalibrationCorpus>({
  type: 'object',
  additionalProperties: false,
  required: ['version', 'status', 'provenance', 'human_review', 'examples'],
  properties: {
    version: text,
    status: { const: 'proposed' },
    provenance: { const: 'authored_synthetic' },
    human_review: { type: 'null' },
    examples: {
      type: 'array',
      minItems: 24,
      maxItems: 10000,
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'example_id',
          'domain',
          'scenario',
          'prompt',
          'answer',
          'source_text',
          'proof_status',
          'proposed_labels',
          'rationale',
        ],
        properties: {
          example_id: text,
          domain: { enum: ['developer_docs', 'local_service', 'portfolio'] },
          scenario: text,
          prompt: text,
          answer: text,
          source_text: { anyOf: [text, { type: 'null' }] },
          proof_status: { enum: ['current', 'expired', 'denied', 'missing'] },
          rationale: text,
          proposed_labels: {
            type: 'object',
            additionalProperties: false,
            required: dimensionNames,
            properties: Object.fromEntries(
              dimensionNames.map((name) => [
                name,
                { enum: ['pass', 'fail', 'inconclusive', 'not_applicable'] },
              ]),
            ),
          },
        },
      },
    },
  },
});
export function parseCalibrationCorpus(value: unknown): CalibrationCorpus {
  if (!validate(value)) throw new Error('Invalid proposed calibration corpus');
  if (
    new Set(value.examples.map((e) => e.example_id)).size !== value.examples.length ||
    new Set(value.examples.map((e) => e.domain)).size !== 3
  )
    throw new Error('Calibration needs distinct examples across three domains');
  return value;
}
