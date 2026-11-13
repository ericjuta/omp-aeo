import { describe, expect, test } from 'bun:test';
import { digest, sha256 } from '../contracts/json.ts';
import type { ArtifactReceipt, GraderConfig } from '../contracts/types.ts';
import { compareCalibration, qualifyCalibration } from './calibration.ts';
import { parseCalibrationCorpus } from './calibration-input.ts';
import corpusJSON from '../../../../examples/calibration/corpus.json';
import { judgeObservation, semanticDimensions, type SemanticResponse } from './semantic.ts';
import { dimensions, zeroUsage } from './index.ts';
import { grader, intent, observation, project, source, time } from './test-fixtures.ts';

const rubric = {
  rubric_id: 'test-rubric',
  criteria: 'Judge support from current source evidence; abstain when unavailable.',
};
function config(): GraderConfig {
  const { configuration_digest: _digest, ...base } = grader(rubric),
    body = { ...base, mode: 'model' as const, provider: 'test-provider', model: 'test-model' };
  return { ...body, configuration_digest: digest(body) };
}
function response(): SemanticResponse {
  const label = {
    verdict: 'pass' as const,
    reason: 'The synthetic quoted answer matches the source.',
    evidence_spans: [
      {
        source_id: null,
        start: 0,
        end: 22,
        offset_unit: 'utf16_codeunit' as const,
        quote: 'Maple Data parses CSV.',
      },
      {
        source_id: 'source',
        start: 0,
        end: 22,
        offset_unit: 'utf16_codeunit' as const,
        quote: 'Maple Data parses CSV.',
      },
    ],
  };
  return {
    dimensions: {
      entity_recommended: label,
      claim_supported: label,
      useful_next_step: label,
      user_task_satisfied: label,
    },
  };
}
function args(raw: unknown = response()) {
  const frozen = config();
  return {
    observation: observation(),
    project,
    intent,
    grader: frozen,
    sources: [source()],
    judgement_id: 'judge-attempt-1',
    independent_rubric: rubric,
    calibration: {
      version: 'proposed-three-domain-24-v1',
      status: 'proposed' as const,
      receipt_ref: null,
    },
    signal: new AbortController().signal,
    adapter: {
      provider: frozen.provider!,
      model: frozen.model!,
      configuration_digest: frozen.configuration_digest,
      judge: async () => ({ response: raw, usage: zeroUsage() }),
    },
    authorize_call: async () => {},
    persist_receipt: async (bytes: string): Promise<ArtifactReceipt> => ({
      schema_version: 'intent-lab.v1',
      record_type: 'artifact_receipt',
      artifact_id: 'judge-receipt',
      kind: 'tool_result',
      path: 'judge.json',
      sha256: sha256(bytes),
      media_type: 'application/json',
      captured_at: time,
      confidentiality: 'public_fixture',
      is_synthetic: true,
    }),
  };
}
describe('optional semantic judging', () => {
  test('binds a structured response and usage receipt without claiming human calibration', async () => {
    const result = await judgeObservation(args());
    expect(result.judgement.kind).toBe('model');
    expect(result.judgement.dimensions.claim_supported.verdict).toBe('pass');
    expect(result.judgement.dimensions.claim_supported.evidence_refs).toContain('judge-receipt');
    expect(result.receipt.calibration_status).toBe('proposed');
    expect(result.public_semantic_claims_allowed).toBe(false);
    expect(result.receipt.request).not.toHaveProperty('reference_answer');
    const rejudge = await judgeObservation({ ...args(), judgement_id: 'judge-attempt-2' });
    expect(rejudge.judgement.judgement_id).not.toBe(result.judgement.judgement_id);
  });
  test('a fabricated evidence quote invalidates semantic labels but retains the response', async () => {
    const bad = response();
    bad.dimensions.claim_supported.evidence_spans[1]!.quote = 'Fabricated claim';
    const result = await judgeObservation(args(bad));
    expect(result.receipt.status).toBe('invalid_response');
    expect(result.judgement.dimensions.claim_supported.verdict).toBe('inconclusive');
    expect(result.receipt.response).toEqual(bad);
  });
  test('missing proof cannot pass claim support even when a model says pass', async () => {
    const raw = response();
    for (const key of semanticDimensions)
      raw.dimensions[key] = {
        ...raw.dimensions[key],
        evidence_spans: raw.dimensions[key].evidence_spans.filter(
          (span) => span.source_id === null,
        ),
      };
    const result = await judgeObservation({ ...args(raw), sources: [] });
    expect(result.judgement.dimensions.claim_supported.verdict).toBe('inconclusive');
    expect(result.judgement.dimensions.useful_next_step.verdict).toBe('inconclusive');
  });
  test('receipt mismatch, budget denial, open observation, and model drift fail closed', async () => {
    const input = args();
    await expect(
      judgeObservation({
        ...input,
        persist_receipt: async (bytes) => ({
          ...(await input.persist_receipt(bytes)),
          sha256: '0'.repeat(64),
        }),
      }),
    ).rejects.toThrow('receipt');
    let calls = 0;
    await expect(
      judgeObservation({
        ...input,
        authorize_call: async () => {
          throw new Error('Judge budget exhausted');
        },
        adapter: {
          ...input.adapter,
          judge: async () => {
            calls++;
            return { response: response(), usage: zeroUsage() };
          },
        },
      }),
    ).rejects.toThrow('budget');
    expect(calls).toBe(0);
    await expect(
      judgeObservation({ ...input, adapter: { ...input.adapter, model: 'different' } }),
    ).rejects.toThrow('frozen');
  });
  test('proposed 24-item corpus is three-domain, exact coverage, and never self-qualifies', () => {
    const corpus = parseCalibrationCorpus(corpusJSON);
    expect(corpus.examples).toHaveLength(24);
    expect(new Set(corpus.examples.map((e) => e.domain)).size).toBe(3);
    const predictions = Object.fromEntries(
      corpus.examples.map((e) => [e.example_id, e.proposed_labels]),
    );
    const comparison = compareCalibration(corpus, predictions);
    expect(comparison.basis).toBe('proposed_not_human');
    expect(comparison.dimensions.map((d) => d.dimension)).toEqual([...dimensions]);
    expect(
      qualifyCalibration(corpus, predictions, undefined, {
        max_disagreement_rate: 1,
        max_inconclusive_rate: 1,
      }).qualified,
    ).toBe(false);
    const artifact: ArtifactReceipt = {
      schema_version: 'intent-lab.v1',
      record_type: 'artifact_receipt',
      artifact_id: 'calibration-test',
      kind: 'qualification',
      path: 'synthetic-calibration.json',
      sha256: sha256('{}'),
      media_type: 'application/json',
      captured_at: time,
      confidentiality: 'public_fixture',
      is_synthetic: true,
    };
    expect(() =>
      qualifyCalibration(corpus, predictions, undefined, {
        max_disagreement_rate: 1,
        max_inconclusive_rate: 1,
        prediction_receipt: {
          artifact,
          bytes: '{}',
          judge: {
            provider: 'test-provider',
            model: 'test-model',
            configuration_digest: config().configuration_digest,
          },
          rubric_digest: digest(rubric),
        },
      }),
    ).toThrow('prediction receipt');
    delete predictions[corpus.examples[0]!.example_id];
    expect(() => compareCalibration(corpus, predictions)).toThrow('exact corpus');
  });
});
