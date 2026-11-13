import { canonicalJSON, digest, sha256 } from '../contracts/json.ts';
import type { SourceReceipt } from '../contracts/types.ts';
import { validateRecord } from '../contracts/validate.ts';

export type PageRole = 'tutorial' | 'conceptual' | 'reference' | 'service' | 'portfolio';
export interface ContentRubric {
  rubric_id: string;
  version: number;
  roles: Partial<Record<PageRole, { criteria: string[]; pass_threshold: number }>>;
}
export interface ContentPage {
  page_id: string;
  role: PageRole;
  source_id: string;
  source_sha256: string;
  source_receipt_digest: string;
}
export interface ContentManifest {
  manifest_id: string;
  rubric_digest: string;
  pages: ContentPage[];
  parent_manifest_id: string | null;
  migration_reason: string | null;
}
export interface ContentResult {
  page_id: string;
  source_id: string;
  source_sha256: string;
  source_receipt_digest: string;
  rubric_digest: string;
  status: 'ok' | 'error';
  scores: Record<string, number> | null;
  error: string | null;
}
export interface CoverageIssue {
  code: 'schema' | 'duplicate' | 'unknown' | 'missing' | 'rubric' | 'source' | 'judge_error';
  page_id: string | null;
  message: string;
}
export interface CoverageResult {
  valid: boolean;
  expected: number;
  received: number;
  issues: CoverageIssue[];
  quality: { passed: number; failed: number } | null;
}
export interface ManifestMigration {
  additions: ContentPage[];
  removals: string[];
  reason: string;
  approved: boolean;
}

function validateRubric(rubric: ContentRubric): void {
  if (
    !rubric.rubric_id ||
    !Number.isSafeInteger(rubric.version) ||
    rubric.version < 1 ||
    !rubric.roles ||
    Object.keys(rubric.roles).length === 0
  )
    throw new Error('Invalid content rubric');
  for (const [role, rule] of Object.entries(rubric.roles)) {
    if (
      !['tutorial', 'conceptual', 'reference', 'service', 'portfolio'].includes(role) ||
      !rule ||
      !Array.isArray(rule.criteria) ||
      !rule.criteria.length ||
      rule.criteria.some((c) => typeof c !== 'string' || !c.trim()) ||
      new Set(rule.criteria).size !== rule.criteria.length ||
      !Number.isFinite(rule.pass_threshold) ||
      rule.pass_threshold < 0 ||
      rule.pass_threshold > 1
    )
      throw new Error('Invalid role-specific rubric');
  }
}
function validatePages(pages: ContentPage[], rubric: ContentRubric): void {
  if (!Array.isArray(pages) || pages.length === 0)
    throw new Error('An explicit nonempty page manifest is required');
  const ids = new Set<string>();
  for (const page of pages) {
    if (
      !page.page_id ||
      ids.has(page.page_id) ||
      !rubric.roles[page.role] ||
      !page.source_id ||
      ![page.source_sha256, page.source_receipt_digest].every((h) => /^[a-f0-9]{64}$/.test(h))
    )
      throw new Error('Invalid or duplicate manifest page');
    ids.add(page.page_id);
  }
}
function sealManifest(body: Omit<ContentManifest, 'manifest_id'>): ContentManifest {
  return { manifest_id: `content-${digest(body)}`, ...body };
}
function validateManifest(manifest: ContentManifest, rubric: ContentRubric): void {
  validateRubric(rubric);
  validatePages(manifest.pages, rubric);
  const { manifest_id, ...body } = manifest;
  if (manifest_id !== `content-${digest(body)}` || manifest.rubric_digest !== digest(rubric))
    throw new Error('Content manifest or rubric digest mismatch');
}
export function buildContentManifest(input: {
  rubric: ContentRubric;
  pages: { page_id: string; role: PageRole; receipt: SourceReceipt; bytes: Uint8Array | string }[];
}): ContentManifest {
  validateRubric(input.rubric);
  const pages = input.pages
    .map((page) => {
      const receipt = validateRecord('source_receipt', page.receipt);
      const hash = sha256(page.bytes);
      if (receipt.capture_status !== 'available' || hash !== receipt.snapshot_sha256)
        throw new Error('Content source bytes do not match available receipt');
      return {
        page_id: page.page_id,
        role: page.role,
        source_id: receipt.source_id,
        source_sha256: hash,
        source_receipt_digest: digest(receipt),
      };
    })
    .sort((a, b) => a.page_id.localeCompare(b.page_id, 'en'));
  validatePages(pages, input.rubric);
  return sealManifest({
    rubric_digest: digest(input.rubric),
    pages,
    parent_manifest_id: null,
    migration_reason: null,
  });
}

/** No directory scan can change the declared baseline. Approval must come from the caller's reviewed migration. */
export function migrateContentManifest(
  manifest: ContentManifest,
  rubric: ContentRubric,
  migration: ManifestMigration,
): ContentManifest {
  validateManifest(manifest, rubric);
  if (!migration.approved || !migration.reason.trim())
    throw new Error('Explicit approved manifest migration required');
  const removed = new Set(migration.removals);
  if (
    removed.size !== migration.removals.length ||
    [...removed].some((id) => !manifest.pages.some((p) => p.page_id === id))
  )
    throw new Error('Unknown or duplicate migration removal');
  if (migration.additions.some((page) => manifest.pages.some((p) => p.page_id === page.page_id)))
    throw new Error('Page additions must have new identities');
  const pages = [
    ...manifest.pages.filter((p) => !removed.has(p.page_id)),
    ...migration.additions,
  ].sort((a, b) => a.page_id.localeCompare(b.page_id, 'en'));
  validatePages(pages, rubric);
  return sealManifest({
    rubric_digest: manifest.rubric_digest,
    pages,
    parent_manifest_id: manifest.manifest_id,
    migration_reason: migration.reason,
  });
}
function resultShape(value: unknown): value is ContentResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const o = value as Record<string, unknown>;
  const keys = [
    'page_id',
    'source_id',
    'source_sha256',
    'source_receipt_digest',
    'rubric_digest',
    'status',
    'scores',
    'error',
  ];
  if (Object.keys(o).length !== keys.length || keys.some((key) => !Object.hasOwn(o, key)))
    return false;
  if (
    ['page_id', 'source_id'].some((k) => typeof o[k] !== 'string' || !o[k]) ||
    ['source_sha256', 'source_receipt_digest', 'rubric_digest'].some(
      (k) => typeof o[k] !== 'string' || !/^[a-f0-9]{64}$/.test(o[k]),
    )
  )
    return false;
  if (o.status === 'error')
    return o.scores === null && typeof o.error === 'string' && o.error.length > 0;
  return (
    o.status === 'ok' &&
    o.error === null &&
    o.scores !== null &&
    typeof o.scores === 'object' &&
    !Array.isArray(o.scores) &&
    Object.values(o.scores).every(
      (score) => typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 1,
    )
  );
}
export function checkContentCoverage(
  manifest: ContentManifest,
  results: readonly unknown[],
  rubric: ContentRubric,
): CoverageResult {
  validateManifest(manifest, rubric);
  const issues: CoverageIssue[] = [],
    seen = new Set<string>(),
    valid: ContentResult[] = [];
  const expected = new Map(manifest.pages.map((p) => [p.page_id, p]));
  for (const result of results) {
    if (!resultShape(result)) {
      issues.push({ code: 'schema', page_id: null, message: 'Invalid content result schema' });
      continue;
    }
    const id = result.page_id;
    if (seen.has(id)) issues.push({ code: 'duplicate', page_id: id, message: 'Duplicate result' });
    seen.add(id);
    const page = expected.get(id);
    if (!page) {
      issues.push({ code: 'unknown', page_id: id, message: 'Page is not in the frozen manifest' });
      continue;
    }
    if (result.rubric_digest !== manifest.rubric_digest)
      issues.push({ code: 'rubric', page_id: id, message: 'Stale or different rubric' });
    if (
      result.source_id !== page.source_id ||
      result.source_sha256 !== page.source_sha256 ||
      result.source_receipt_digest !== page.source_receipt_digest
    )
      issues.push({ code: 'source', page_id: id, message: 'Source bytes or receipt changed' });
    if (result.status === 'error')
      issues.push({ code: 'judge_error', page_id: id, message: result.error! });
    else if (
      canonicalJSON(Object.keys(result.scores!).sort()) !==
      canonicalJSON([...rubric.roles[page.role]!.criteria].sort())
    )
      issues.push({
        code: 'schema',
        page_id: id,
        message: 'Scores must cover exactly the role criteria',
      });
    valid.push(result);
  }
  for (const id of expected.keys())
    if (!seen.has(id))
      issues.push({ code: 'missing', page_id: id, message: 'Missing manifest page' });
  if (issues.length)
    return {
      valid: false,
      expected: expected.size,
      received: results.length,
      issues,
      quality: null,
    };
  const passed = valid.filter((result) =>
    Object.values(result.scores!).every(
      (score) => score >= rubric.roles[expected.get(result.page_id)!.role]!.pass_threshold,
    ),
  ).length;
  return {
    valid: true,
    expected: expected.size,
    received: results.length,
    issues: [],
    quality: { passed, failed: valid.length - passed },
  };
}
export function compareContentSweeps(input: {
  baseline: ContentManifest;
  candidate: ContentManifest;
  baseline_results: readonly unknown[];
  candidate_results: readonly unknown[];
  rubric: ContentRubric;
}) {
  const before = checkContentCoverage(input.baseline, input.baseline_results, input.rubric);
  const after = checkContentCoverage(input.candidate, input.candidate_results, input.rubric);
  if (!before.valid || !after.valid)
    return { comparable: false as const, before, after, changes: null };
  const oldIds = new Set(input.baseline.pages.map((p) => p.page_id)),
    newIds = new Set(input.candidate.pages.map((p) => p.page_id));
  const added = [...newIds].filter((id) => !oldIds.has(id)),
    removed = [...oldIds].filter((id) => !newIds.has(id));
  if (
    (added.length || removed.length) &&
    (input.candidate.parent_manifest_id !== input.baseline.manifest_id ||
      !input.candidate.migration_reason)
  )
    throw new Error('Unapproved page-set change');
  return {
    comparable: true as const,
    before,
    after,
    changes: { added, removed, retained: [...oldIds].filter((id) => newIds.has(id)) },
  };
}
