import { digest, sha256 } from '../contracts/json.ts';
import type {
  GraderConfig,
  IntentCase,
  Observation,
  Project,
  Recipe,
  SourceReceipt,
} from '../contracts/types.ts';
import { captureSource } from '../evidence/index.ts';
import { dimensions, zeroUsage } from './index.ts';

export const time = '2026-11-11T12:00:00Z';
export const project: Project = {
  schema_version: 'intent-lab.v1',
  record_type: 'project',
  project_id: 'synthetic-test',
  name: 'Synthetic test',
  goal_mode: 'publisher',
  project_type: 'docs',
  entity: {
    entity_id: 'maple',
    name: 'Maple Data',
    aliases: ['Maple'],
    domains: ['maple.example'],
  },
  operator_objective: 'Understand useful evidence',
  audience_job: 'Parse CSV',
  audience: 'Developers',
  locale: 'en-US',
  geography: null,
  desired_outcome: 'Valid structured rows',
  assumptions: [],
  data_provenance: 'synthetic',
  destinations: [{ role: 'docs', url: 'https://maple.example/docs', source_ref: 'source' }],
  privacy: { retain_raw_operator_transcript: false, export_policy: 'review_required' },
  adapter_refs: [],
  operator_role: null,
};
export const intent: IntentCase = {
  schema_version: 'intent-lab.v1',
  record_type: 'intent_case',
  project_id: project.project_id,
  case_id: 'csv',
  family_id: 'csv-family',
  variant_id: 'one',
  prompt: 'Parse a CSV locally.',
  cohort: 'task_first',
  partition: 'development',
  provenance: { kind: 'synthetic_hypothesis', evidence_refs: [], demand_status: 'unknown' },
  constraints: [],
  capability_refs: [],
  expected_fit: 'supported',
};
export function grader(rubric: unknown = { rubric_id: 'test-rubric' }): GraderConfig {
  const body = {
    mode: 'deterministic' as const,
    rubric_id: 'test-rubric',
    rubric_digest: digest(rubric),
    dimensions: [...dimensions] as GraderConfig['dimensions'],
    provider: null,
    model: null,
  };
  return { ...body, configuration_digest: digest(body) };
}
export function observation(text = 'Maple Data parses CSV.'): Observation {
  return {
    schema_version: 'intent-lab.v1',
    record_type: 'observation',
    observation_id: 'observation-test',
    experiment_id: 'exp-test',
    run_id: 'run-test',
    slot_id: 'slot-test',
    attempt_id: 'attempt-test',
    attempt_index: 1,
    surface: 'fixture',
    status: 'valid_answer',
    started_at: time,
    finished_at: time,
    capture_complete: true,
    answer: { text, sha256: sha256(text), citations: [] },
    receipt_refs: [],
    usage: zeroUsage(),
    error: null,
    is_synthetic: true,
  };
}
export function source(text = 'Maple Data parses CSV.', overrides: Partial<SourceReceipt> = {}) {
  const receipt: SourceReceipt = {
    schema_version: 'intent-lab.v1',
    record_type: 'source_receipt',
    source_id: 'source',
    kind: 'fixture_snapshot',
    original_url: 'https://maple.example/docs',
    captured_at: time,
    capture_status: 'available',
    snapshot_path: 'source.txt',
    snapshot_sha256: sha256(text),
    public_export_eligible: true,
    data_provenance: 'synthetic',
    ...overrides,
  };
  return captureSource({ receipt, bytes: receipt.capture_status === 'available' ? text : null });
}
export function recipe(overrides: Partial<Recipe> = {}): Recipe {
  return {
    schema_version: 'intent-lab.v1',
    record_type: 'recipe',
    recipe_id: 'csv-recipe',
    project_id: project.project_id,
    name: 'Parse exact CSV rows',
    mode: 'fixture',
    host: 'fixture',
    requires_authorization: false,
    capability_refs: [],
    allowed_tools: ['fixture.parse_csv'],
    prerequisites: [],
    steps: ['Parse the quoted fixture input'],
    success_predicate: {
      predicate_id: 'rows-equal',
      version: 1,
      input: 'name,note\nAda,"hello, world"\n',
      expected: [
        ['name', 'note'],
        ['Ada', 'hello, world'],
      ],
    },
    completion_evidence_kind: 'fixture_result',
    input_schema: { type: 'string', maxLength: 10000 },
    ...overrides,
  };
}
