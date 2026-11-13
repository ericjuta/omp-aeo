import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parseJSON, sha256 } from '../contracts/json.ts';
import type { ArtifactReceipt, JsonValue } from '../contracts/types.ts';
import { validateRecord } from '../contracts/validate.ts';
import type { OutcomeWitness } from './index.ts';

type WitnessDocument = Omit<OutcomeWitness, 'receipt' | 'bytes'> & { payload: JsonValue };
const text = { type: 'string', minLength: 1, maxLength: 20000 },
  nullable = { anyOf: [text, { type: 'null' }] };
const ajv = new Ajv2020({ strict: true, allErrors: true });
addFormats(ajv);
const validate = ajv.compile<WitnessDocument>({
  type: 'object',
  additionalProperties: false,
  required: [
    'host',
    'event_id',
    'event_time',
    'predicate_id',
    'predicate_version',
    'eligible',
    'eligibility_reason',
    'final_host_visible',
    'attribution',
    'payload',
  ],
  properties: {
    host: text,
    event_id: text,
    event_time: { type: 'string', format: 'date-time' },
    predicate_id: text,
    predicate_version: { type: 'integer', minimum: 1 },
    eligible: { type: ['boolean', 'null'] },
    eligibility_reason: nullable,
    final_host_visible: { type: 'boolean' },
    payload: {},
    attribution: {
      oneOf: [
        {
          type: 'object',
          additionalProperties: false,
          properties: {
            kind: { const: 'observed' },
            observation_id: text,
            basis: text,
            receipt_ref: text,
            condition_id: nullable,
            variant_id: nullable,
          },
          required: [
            'kind',
            'observation_id',
            'basis',
            'receipt_ref',
            'condition_id',
            'variant_id',
          ],
        },
        {
          type: 'object',
          additionalProperties: false,
          properties: {
            kind: { const: 'inferred' },
            basis: text,
            evidence: { enum: ['referrer', 'time_proximity'] },
          },
          required: ['kind', 'basis', 'evidence'],
        },
        {
          type: 'object',
          additionalProperties: false,
          properties: { kind: { const: 'unknown' }, basis: nullable },
          required: ['kind', 'basis'],
        },
      ],
    },
  },
});

export function parseOutcomeWitness(receipt: ArtifactReceipt, bytes: string): OutcomeWitness {
  validateRecord('artifact_receipt', receipt);
  if (sha256(bytes) !== receipt.sha256) throw new Error('Outcome witness digest mismatch');
  const value = parseJSON(bytes);
  if (!validate(value)) throw new Error('Invalid captured outcome witness schema');
  const { payload: _payload, ...metadata } = value;
  return { receipt, bytes, ...metadata };
}
