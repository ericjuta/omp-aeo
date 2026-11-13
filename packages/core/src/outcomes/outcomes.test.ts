import { describe, expect, test } from 'bun:test';
import { canonicalJSON, sha256 } from '../contracts/json.ts';
import type { ArtifactReceipt, JsonValue, Outcome, OutcomeSpec } from '../contracts/types.ts';
import {
  importAggregate,
  importOutcomes,
  parseOutcomePredicates,
  parseOutcomeWitness,
  projectActorKey,
  summarizeOutcomes,
  type OutcomeWitness,
} from './index.ts';
import { time } from '../grading/test-fixtures.ts';

const spec: OutcomeSpec = {
  outcome_type: 'first_valid_read',
  predicate_id: 'valid-read',
  predicate_version: 1,
  recipe_id: null,
  witness: 'server_predicate',
};
const predicates = () =>
  parseOutcomePredicates({
    version: 'intent-lab-outcome-predicates-v1',
    predicates: [
      {
        predicate_id: 'valid-read',
        version: 1,
        outcome_type: 'first_valid_read',
        payload_schema: {
          type: 'object',
          properties: { data_valid: { type: 'boolean' }, success: { type: 'boolean' } },
          required: ['data_valid'],
          additionalProperties: false,
        },
        equals: { '/data_valid': true },
      },
    ],
  });
function event(
  id = 'one',
  payload: JsonValue = { data_valid: true },
  overrides: Partial<Outcome> = {},
  attribution: OutcomeWitness['attribution'] = {
    kind: 'unknown',
    basis: 'Shared topic is not a journey link',
  },
) {
  const metadata = {
    host: 'test-host',
    event_id: `event-${id}`,
    event_time: time,
    predicate_id: 'valid-read',
    predicate_version: 1,
    eligible: true,
    eligibility_reason: 'Synthetic eligible actor',
    final_host_visible: false,
    attribution,
  };
  const bytes = canonicalJSON({ ...metadata, payload });
  const receipt: ArtifactReceipt = {
    schema_version: 'intent-lab.v1',
    record_type: 'artifact_receipt',
    artifact_id: `receipt-${id}`,
    kind: 'production_event',
    path: `event-${id}.json`,
    sha256: sha256(bytes),
    media_type: 'application/json',
    captured_at: time,
    confidentiality: 'public_fixture',
    is_synthetic: true,
  };
  const record: Outcome = {
    schema_version: 'intent-lab.v1',
    record_type: 'outcome',
    outcome_id: `outcome-${id}`,
    project_id: 'project',
    intent_family_id: 'csv-family',
    recipe_id: null,
    event_id: metadata.event_id,
    dedupe_key: 'business-action',
    actor_key: 'actor-test',
    event_time: time,
    outcome_type: 'first_valid_read',
    predicate_id: 'valid-read',
    predicate_version: 1,
    result: 'succeeded',
    evidence_kind: 'server_predicate',
    evidence_refs: [receipt.artifact_id],
    attribution: 'unknown',
    attribution_basis: metadata.attribution.basis,
    is_synthetic: true,
    host: metadata.host,
    eligible: true,
    eligibility_reason: metadata.eligibility_reason,
    condition_id: null,
    variant_id: null,
    supersedes_outcome_id: null,
    correction_reason: null,
    ...overrides,
  };
  return { record, witness: parseOutcomeWitness(receipt, bytes) };
}
function options(witnesses: OutcomeWitness[]) {
  return { project_id: 'project', specs: [spec], witnesses, predicates: predicates(), at: time };
}

describe('deduplicated witnessed outcomes', () => {
  test('an actual semantic read stays a read when final-host output is invisible', () => {
    const { record, witness } = event();
    const imported = importOutcomes([record], options([witness]));
    expect(imported.active[0]!.outcome_type).toBe('first_valid_read');
    expect(imported.active[0]!.result).toBe('succeeded');
    expect(imported.active[0]!.attribution).toBe('unknown');
    const workflowSpec = { ...spec, outcome_type: 'first_workflow_complete' as const };
    const workflow = {
      ...record,
      outcome_type: 'first_workflow_complete' as const,
      result: 'unknown' as const,
    };
    expect(
      importOutcomes([workflow], {
        ...options([witness]),
        specs: [workflowSpec],
        predicates: { 'valid-read@1': () => 'succeeded' },
      }).active[0]!.result,
    ).toBe('unknown');
    expect(() =>
      importOutcomes([{ ...workflow, result: 'succeeded' }], {
        ...options([witness]),
        specs: [workflowSpec],
        predicates: { 'valid-read@1': () => 'succeeded' },
      }),
    ).toThrow('witness');
  });
  test('deduplicates events and preserves correction history without inflating counts', () => {
    const first = event();
    const imported = importOutcomes([first.record, first.record], options([first.witness]));
    expect(imported.history).toHaveLength(1);
    expect(imported.duplicates).toEqual(['outcome-one']);
    expect(
      importOutcomes([first.record], { ...options([first.witness]), existing: imported.history })
        .history,
    ).toHaveLength(1);
    const corrected = event(
      'two',
      { data_valid: false },
      {
        result: 'failed',
        supersedes_outcome_id: first.record.outcome_id,
        correction_reason: 'Synthetic correction: initial validation was wrong',
      },
    );
    const next = importOutcomes([corrected.record], {
      ...options([corrected.witness]),
      existing: imported.history,
    });
    expect(next.history).toHaveLength(2);
    expect(next.active).toHaveLength(1);
    expect(next.active[0]!.result).toBe('failed');
    expect(next.digest).not.toBe(imported.digest);
    expect(summarizeOutcomes(next.history).succeeded).toBe(0);
    const fork = event(
      'three',
      { data_valid: false },
      {
        result: 'failed',
        supersedes_outcome_id: first.record.outcome_id,
        correction_reason: 'Bad stale correction',
      },
    );
    expect(() =>
      importOutcomes([fork.record], { ...options([fork.witness]), existing: next.history }),
    ).toThrow('superseded');
  });
  test('rejects successful transport error envelopes and wrong-host snapshots', () => {
    const failed = event('failure', { success: false, data_valid: true });
    expect(() => importOutcomes([failed.record], options([failed.witness]))).toThrow(
      'expected failed',
    );
    expect(
      importOutcomes([{ ...failed.record, result: 'failed' }], options([failed.witness])).active[0]!
        .result,
    ).toBe('failed');
    const valid = event();
    expect(() =>
      importOutcomes([valid.record], {
        ...options([valid.witness]),
        expected_host: 'another-host',
      }),
    ).toThrow('host');
    expect(() =>
      importOutcomes([valid.record], options([{ ...valid.witness, host: 'forged-host' }])),
    ).toThrow('metadata');
    expect(() =>
      importOutcomes([valid.record], options([{ ...valid.witness, bytes: '{}' }])),
    ).toThrow('bytes');
  });
  test('requires explicit observed journey evidence, never topic similarity', () => {
    const inferred = event(
      'inferred',
      { data_valid: true },
      {},
      { kind: 'inferred', basis: 'Documented referrer only', evidence: 'referrer' },
    );
    const imported = importOutcomes([inferred.record], options([inferred.witness]));
    expect(imported.active[0]!.attribution).toBe('inferred');
    expect(imported.active[0]!.condition_id).toBeNull();
    const linked = event(
      'linked',
      { data_valid: true },
      { evidence_refs: ['receipt-linked', 'link-receipt'] },
      {
        kind: 'observed',
        observation_id: 'answer',
        basis: 'Explicit consented journey identifier',
        receipt_ref: 'link-receipt',
        condition_id: 'condition-a',
        variant_id: 'variant-a',
      },
    );
    expect(() => importOutcomes([linked.record], options([linked.witness]))).toThrow(
      'verified observation',
    );
    const proved = importOutcomes([linked.record], {
      ...options([linked.witness]),
      observation_ids: ['answer'],
      receipt_ids: ['link-receipt'],
    });
    expect(proved.active[0]!.attribution).toBe('observed');
    expect(proved.active[0]!.condition_id).toBe('condition-a');
  });
  test('predicate configuration requires semantic fields, exact versions, and the declared event class', () => {
    expect(() =>
      parseOutcomePredicates({
        version: 'intent-lab-outcome-predicates-v1',
        predicates: [
          {
            predicate_id: 'transport',
            version: 1,
            outcome_type: 'first_workflow_complete',
            payload_schema: { type: 'object' },
            equals: { '/success': true },
          },
        ],
      }),
    ).toThrow('semantic');
    const valid = event();
    expect(() =>
      importOutcomes([{ ...valid.record, predicate_version: 2 }], options([valid.witness])),
    ).toThrow('declared');
    expect(() =>
      importOutcomes([valid.record], { ...options([valid.witness]), predicates: {} }),
    ).toThrow('expected unknown');
  });
  test('actor keys are project-local and aggregate analytics cannot manufacture events', () => {
    const key = new Uint8Array(32).fill(7);
    expect(projectActorKey('project', 'actor@example.test', key)).not.toContain(
      'actor@example.test',
    );
    expect(projectActorKey('project', 'actor@example.test', key)).not.toBe(
      projectActorKey('other-project', 'actor@example.test', key),
    );
    const aggregate = {
      project_id: 'project',
      metric: 'data_delivered',
      count: 8,
      period_start: '2026-11-10T00:00:00Z',
      period_end: time,
      receipt_ref: 'aggregate-receipt',
      attribution: 'unknown' as const,
    };
    expect(importAggregate(aggregate, 'project').count).toBe(8);
    expect(() => importOutcomes([aggregate], options([]))).toThrow();
    expect(() => importAggregate({ ...aggregate, count: -1 }, 'project')).toThrow();
  });
});
