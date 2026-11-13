import Ajv2020 from 'ajv/dist/2020.js';
import { digest } from '../contracts/json.ts';
import type { ContentManifest, ContentRubric } from './content.ts';

const text = { type: 'string', minLength: 1, maxLength: 20000 };
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const nullableText = { anyOf: [text, { type: 'null' }] };
const roles = ['tutorial', 'conceptual', 'reference', 'service', 'portfolio'];
const pageSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    page_id: text,
    role: { enum: roles },
    source_id: text,
    source_sha256: hash,
    source_receipt_digest: hash,
  },
  required: ['page_id', 'role', 'source_id', 'source_sha256', 'source_receipt_digest'],
};
const manifestSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    manifest_id: text,
    rubric_digest: hash,
    pages: { type: 'array', minItems: 1, maxItems: 10000, items: pageSchema },
    parent_manifest_id: nullableText,
    migration_reason: nullableText,
  },
  required: ['manifest_id', 'rubric_digest', 'pages', 'parent_manifest_id', 'migration_reason'],
};
const roleSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    criteria: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true, items: text },
    pass_threshold: { type: 'number', minimum: 0, maximum: 1 },
  },
  required: ['criteria', 'pass_threshold'],
};
const rubricSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    rubric_id: text,
    version: { type: 'integer', minimum: 1 },
    roles: {
      type: 'object',
      minProperties: 1,
      propertyNames: { enum: roles },
      additionalProperties: roleSchema,
    },
  },
  required: ['rubric_id', 'version', 'roles'],
};
const ajv = new Ajv2020({ strict: true, allErrors: true });
const manifestValidator = ajv.compile<ContentManifest>(manifestSchema);
const rubricValidator = ajv.compile<ContentRubric>(rubricSchema);

export function parseContentManifest(value: unknown): ContentManifest {
  if (!manifestValidator(value)) throw new Error('Invalid content manifest schema');
  const { manifest_id, ...body } = value;
  if (
    manifest_id !== `content-${digest(body)}` ||
    new Set(value.pages.map((p) => p.page_id)).size !== value.pages.length
  )
    throw new Error('Content manifest identity or page coverage is invalid');
  return value;
}
export function parseContentRubric(value: unknown): ContentRubric {
  if (!rubricValidator(value)) throw new Error('Invalid content rubric schema');
  return value;
}
export function parseContentCheckInput(value: unknown): {
  manifest: ContentManifest;
  rubric: ContentRubric;
  results: unknown[];
} {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join() !== 'manifest,results,rubric'
  )
    throw new Error('content-check expects exactly manifest, rubric, and results');
  const manifest = parseContentManifest(Reflect.get(value, 'manifest')),
    rubric = parseContentRubric(Reflect.get(value, 'rubric'));
  const results: unknown = Reflect.get(value, 'results');
  if (!Array.isArray(results)) throw new Error('Content results must be an array');
  return { manifest, rubric, results };
}
