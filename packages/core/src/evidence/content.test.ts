import { describe, expect, test } from 'bun:test';
import {
  buildContentManifest,
  checkContentCoverage,
  compareContentSweeps,
  migrateContentManifest,
  type ContentResult,
  type ContentRubric,
} from './content.ts';
import { parseContentCheckInput, parseContentManifest } from './content-input.ts';
import { source } from '../grading/test-fixtures.ts';

const rubric: ContentRubric = {
  rubric_id: 'pages-v1',
  version: 1,
  roles: {
    tutorial: { criteria: ['purpose', 'steps', 'outcome'], pass_threshold: 0.8 },
    conceptual: { criteria: ['purpose', 'claims'], pass_threshold: 0.8 },
  },
};
function sweep(count = 68) {
  const pages = Array.from({ length: count }, (_, i) => {
    const captured = source(`Page ${i}`, { source_id: `source-${i}` });
    return {
      page_id: `page-${i}`,
      role: 'conceptual' as const,
      receipt: captured.receipt,
      bytes: captured.bytes!,
    };
  });
  const manifest = buildContentManifest({ rubric, pages });
  const results: ContentResult[] = manifest.pages.map((page) => ({
    page_id: page.page_id,
    source_id: page.source_id,
    source_sha256: page.source_sha256,
    source_receipt_digest: page.source_receipt_digest,
    rubric_digest: manifest.rubric_digest,
    status: 'ok',
    scores: { purpose: 1, claims: 1 },
    error: null,
  }));
  return { manifest, results };
}
describe('complete content coverage before quality', () => {
  test('six of 68 fails with 62 omissions before any quality comparison', () => {
    const { manifest, results } = sweep();
    const partial = checkContentCoverage(manifest, results.slice(0, 6), rubric);
    expect(partial.valid).toBe(false);
    expect(partial.quality).toBeNull();
    expect(partial.issues.filter((i) => i.code === 'missing')).toHaveLength(62);
    expect(
      compareContentSweeps({
        baseline: manifest,
        candidate: manifest,
        baseline_results: results,
        candidate_results: results.slice(0, 6),
        rubric,
      }).comparable,
    ).toBe(false);
    expect(checkContentCoverage(manifest, results, rubric).quality).toEqual({
      passed: 68,
      failed: 0,
    });
  });
  test('distinguishes source mutation, rubric mismatch, duplicate, unknown, and judge error', () => {
    const { manifest, results } = sweep(2),
      first = results[0]!;
    const cases: [unknown[], string][] = [
      [[{ ...first, source_sha256: 'a'.repeat(64) }, results[1]], 'source'],
      [[{ ...first, source_receipt_digest: 'b'.repeat(64) }, results[1]], 'source'],
      [[{ ...first, rubric_digest: 'b'.repeat(64) }, results[1]], 'rubric'],
      [[...results, first], 'duplicate'],
      [[...results, { ...first, page_id: 'surprise' }], 'unknown'],
      [
        [{ ...first, status: 'error', scores: null, error: 'Judge unavailable' }, results[1]],
        'judge_error',
      ],
      [[{ ...first, scores: { claims: Number.NaN, purpose: 1 } }, results[1]], 'schema'],
    ];
    for (const [rows, code] of cases)
      expect(checkContentCoverage(manifest, rows, rubric).issues.some((i) => i.code === code)).toBe(
        true,
      );
  });
  test('conceptual pages do not inherit tutorial steps and approved removals are explicit', () => {
    const { manifest, results } = sweep(2);
    expect(checkContentCoverage(manifest, results, rubric).valid).toBe(true);
    const removal = {
      additions: [],
      removals: [manifest.pages[0]!.page_id],
      reason: 'Reviewed duplicate page removal',
      approved: true,
    };
    expect(() =>
      migrateContentManifest(manifest, rubric, { ...removal, approved: false }),
    ).toThrow();
    const next = migrateContentManifest(manifest, rubric, removal);
    expect(
      compareContentSweeps({
        baseline: manifest,
        candidate: next,
        baseline_results: results,
        candidate_results: results.slice(1),
        rubric,
      }).comparable,
    ).toBe(true);
    expect(checkContentCoverage(manifest, results.slice(1), rubric).valid).toBe(false);
    expect(manifest.pages).toHaveLength(2);
  });
  test('CLI parsers reject schema extras and altered manifest identity', () => {
    const { manifest, results } = sweep(1);
    expect(parseContentCheckInput({ manifest, results, rubric }).manifest.manifest_id).toBe(
      manifest.manifest_id,
    );
    expect(() => parseContentManifest({ ...manifest, pages: [] })).toThrow();
    expect(() => parseContentCheckInput({ manifest, results, rubric, hidden: true })).toThrow();
  });
});
