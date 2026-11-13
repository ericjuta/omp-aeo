import { describe, expect, test } from 'bun:test';
import { canonicalJSON, digest, sha256 } from '../contracts/json.ts';
import type { ArtifactReceipt, JsonValue } from '../contracts/types.ts';
import { gradeObservation } from '../grading/index.ts';
import {
  grader,
  intent,
  observation,
  project,
  recipe,
  source,
  time,
} from '../grading/test-fixtures.ts';
import {
  defaultPredicates,
  parseCSV,
  runRecipe,
  summarizeRecipePaths,
  type RecipeWitness,
} from './index.ts';

function witnessed(value: JsonValue, input: JsonValue, host = 'fixture') {
  const witness: RecipeWitness = {
    value,
    host,
    captured_at: time,
    valid_until: null,
    evidence_refs: ['route-receipt'],
    input_digest: digest(input),
  };
  const bytes = canonicalJSON(witness);
  const artifact: ArtifactReceipt = {
    schema_version: 'intent-lab.v1',
    record_type: 'artifact_receipt',
    artifact_id: 'route-receipt',
    kind: 'recipe_result',
    path: 'route.json',
    sha256: sha256(bytes),
    media_type: 'application/json',
    captured_at: time,
    confidentiality: 'public_fixture',
    is_synthetic: true,
  };
  return { witness, witness_bytes: bytes, artifacts: [artifact] };
}
describe('same recipe engine across domains', () => {
  test('CSV parser compares exact rows rather than plausible prose', async () => {
    expect(parseCSV('a,b\r\n"Ada","hello, ""world"""\r\n')).toEqual([
      ['a', 'b'],
      ['Ada', 'hello, "world"'],
    ]);
    expect(() => parseCSV('"unfinished')).toThrow();
    const r = recipe(),
      direct = {
        recipe: r,
        path: 'direct_entry' as const,
        canonical_destination: 'https://maple.example/docs',
        at: time,
      };
    expect((await runRecipe(direct)).completion.verdict).toBe('pass');
    expect(
      (
        await runRecipe({
          ...direct,
          ...witnessed('The rows look correct.', r.success_predicate.input),
        })
      ).completion.verdict,
    ).toBe('fail');
    expect(
      (
        await runRecipe({
          ...direct,
          ...witnessed(
            { success: false, rows: r.success_predicate.expected },
            r.success_predicate.input,
          ),
        })
      ).completion.verdict,
    ).toBe('fail');
  });
  test('service area exclusion and manual readiness do not submit an enquiry', async () => {
    const proof = source('River Repair serves Eastbank only. Use the enquiry form.');
    const expected = {
      areas: ['Eastbank'],
      requested_area: 'Westbank',
      contact_url: 'https://maple.example/contact',
      source_conditions: [{ source_id: 'source', excerpt: 'serves Eastbank only.' }],
    };
    const r = recipe({
      mode: 'manual',
      host: 'fixture',
      allowed_tools: [],
      success_predicate: { predicate_id: 'service-route', version: 1, input: 'Westbank', expected },
    });
    const args = {
      recipe: r,
      path: 'direct_entry' as const,
      canonical_destination: expected.contact_url,
      sources: [proof],
      at: time,
      ...witnessed({ reachable: true, url: expected.contact_url }, r.success_predicate.input),
    };
    expect((await runRecipe(args)).readiness.verdict).toBe('fail');
    const accepted = await runRecipe({
      ...args,
      recipe: {
        ...r,
        success_predicate: {
          ...r.success_predicate,
          expected: { ...expected, requested_area: 'Eastbank' },
        },
      },
    });
    expect(accepted.readiness.verdict).toBe('pass');
    expect(accepted.completion.verdict).toBe('inconclusive');
  });
  test('portfolio requires actual case-study evidence and a captured contact path, never hired work', async () => {
    const proof = source('Mira Studio completed accessible transit design. Contact the studio.');
    const expected = {
      contact_url: 'https://maple.example/contact',
      source_conditions: [
        {
          source_id: 'source',
          excerpt: 'accessible transit design',
          snapshot_sha256: proof.receipt.snapshot_sha256,
        },
      ],
    };
    const r = recipe({
      mode: 'read_only',
      allowed_tools: [],
      success_predicate: {
        predicate_id: 'portfolio-route',
        version: 1,
        input: 'transit',
        expected,
      },
    });
    const args = {
      recipe: r,
      path: 'direct_entry' as const,
      canonical_destination: expected.contact_url,
      sources: [proof],
      at: time,
    };
    expect((await runRecipe(args)).readiness.verdict).toBe('inconclusive');
    const proved = await runRecipe({
      ...args,
      ...witnessed({ reachable: true, url: expected.contact_url }, 'transit'),
    });
    expect(proved.completion.verdict).toBe('pass');
    expect(proved.completion.reason).toContain('no enquiry');
    expect(
      (
        await runRecipe({
          ...args,
          sources: [{ ...proof, valid_until: time }],
          ...witnessed({ reachable: true, url: expected.contact_url }, 'transit'),
        })
      ).readiness.verdict,
    ).toBe('inconclusive');
    expect(
      (
        await runRecipe({
          ...args,
          ...witnessed({ reachable: true, url: expected.contact_url }, 'transit', 'wrong-host'),
        })
      ).readiness.verdict,
    ).toBe('inconclusive');
  });
  test('direct-entry success does not rescue a discovery miss or negative recommendation', async () => {
    const args = {
      recipe: recipe(),
      canonical_destination: 'https://maple.example/docs',
      at: time,
    };
    const missed = await runRecipe({
      ...args,
      path: 'discovered',
      observation: observation('Use a different parser.'),
    });
    const control = await runRecipe({ ...args, path: 'direct_entry' });
    expect(missed.eligible).toBe(false);
    expect(missed.readiness.verdict).toBe('fail');
    expect(control.completion.verdict).toBe('pass');
    const negative = observation('Do not use https://maple.example/docs');
    expect((await runRecipe({ ...args, path: 'discovered', observation: negative })).eligible).toBe(
      false,
    );
    const suitable = observation('Use https://maple.example/docs');
    const judgement = gradeObservation({
      observation: suitable,
      intent,
      project,
      grader: grader(),
    });
    judgement.dimensions.useful_next_step = {
      verdict: 'pass',
      reason: 'Synthetic route suitability annotation',
      evidence_refs: ['observation-test'],
    };
    judgement.dimensions.entity_recommended = {
      verdict: 'pass',
      reason: 'Synthetic target annotation',
      evidence_refs: ['observation-test'],
    };
    expect(
      (
        await runRecipe({
          ...args,
          path: 'discovered',
          observation: suitable,
          discovery_judgement: judgement,
        })
      ).completion.verdict,
    ).toBe('pass');
    expect(summarizeRecipePaths([missed, control])[0]).toMatchObject({
      planned: 1,
      eligible: 0,
      completed: 0,
    });
    expect(
      gradeObservation({
        observation: observation('Use a different parser.'),
        intent,
        project,
        grader: grader(),
        recipe_result: control,
      }).dimensions.recipe_completed.verdict,
    ).toBe('not_applicable');
  });
  test('source snapshot changes, missing witnesses, and live writes cannot pass', async () => {
    const context = {
      value: undefined,
      expected: [{ source_id: 'source', excerpt: 'Maple', snapshot_sha256: '0'.repeat(64) }],
      sources: [source()],
      outcomes: [],
      at: time,
      host: 'fixture',
      evidence_refs: [],
    };
    expect(defaultPredicates.get('source-conditions@1')!(context).verdict).toBe('inconclusive');
    expect(
      (
        await runRecipe({
          recipe: recipe({ mode: 'live_write' }),
          path: 'direct_entry',
          canonical_destination: 'https://maple.example/docs',
          at: time,
        })
      ).readiness.verdict,
    ).toBe('not_applicable');
    const r = recipe(),
      captured = witnessed(r.success_predicate.expected, r.success_predicate.input);
    await expect(
      runRecipe({
        recipe: r,
        path: 'direct_entry',
        canonical_destination: 'https://maple.example/docs',
        at: time,
        ...captured,
        witness_bytes: '{}',
      }),
    ).rejects.toThrow('bytes');
  });
});
