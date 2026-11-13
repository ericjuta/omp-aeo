import { dirname, join, resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { canonicalJSON, digest } from '../../core/src/contracts/json.ts';
import type { Bundle } from '../../core/src/integrity.ts';
import type { Judgement } from '../../core/src/contracts/types.ts';
import { loadBundle, replayRun } from './runner.ts';
import { privateDirectory, readJSON, writeJSON } from './io.ts';

export async function compareRuns(baseline: string, candidate: string, intervention?: string) {
  await replayRun(baseline);
  await replayRun(candidate);
  const left = await loadBundle(baseline),
    right = await loadBundle(candidate);
  const changes: string[] = [];
  const compare = (name: string, a: unknown, b: unknown) => {
    if (digest(a) !== digest(b)) changes.push(name);
  };
  compare('cases', left.cases, right.cases);
  compare('budget', left.experiment.budget, right.experiment.budget);
  compare('retry', left.experiment.retry_policy, right.experiment.retry_policy);
  compare('grader', left.experiment.grader, right.experiment.grader);
  compare('sources', left.sources, right.sources);
  const conditionFactors = [
    'surface',
    'mode',
    'adapter',
    'adapter_version',
    'model',
    'provider',
    'locale',
    'retrieval_mode',
    'qualification',
    'settings',
  ] as const;
  for (const factor of conditionFactors)
    compare(
      `condition.${factor}`,
      left.experiment.conditions.map((c) => c[factor]),
      right.experiment.conditions.map((c) => c[factor]),
    );
  if (
    intervention &&
    !['sources', ...conditionFactors.map((f) => `condition.${f}`)].includes(intervention)
  )
    throw new Error('Unknown intervention factor');
  const unexpected = changes.filter((c) => c !== intervention);
  const key = (b: Bundle, slotId: string) => {
    const s = b.experiment.slots.find((s) => s.slot_id === slotId)!;
    const condition = b.experiment.conditions.findIndex((c) => c.condition_id === s.condition_id);
    return canonicalJSON({
      case_id: s.case_id,
      variant_id: s.variant_id,
      repetition: s.repetition,
      condition,
    });
  };
  const candidates = new Map(right.dispositions.map((d) => [key(right, d.slot_id), d]));
  const pairs = left.dispositions.flatMap((a) => {
    const k = key(left, a.slot_id),
      b = candidates.get(k);
    if (!b) return [];
    candidates.delete(k);
    return [
      {
        pair_id: digest(k),
        baseline_status: a.status,
        candidate_status: b.status,
        baseline_observation: a.selected_observation_id,
        candidate_observation: b.selected_observation_id,
      },
    ];
  });
  const sameSurface = left.experiment.conditions.every(
    (c, i) =>
      c.surface === right.experiment.conditions[i]?.surface &&
      c.mode === right.experiment.conditions[i]?.mode,
  );
  return {
    version: 'intent-lab.comparison.v1',
    baseline_experiment: left.experiment.experiment_id,
    candidate_experiment: right.experiment.experiment_id,
    candidate_parent: right.experiment.parent_experiment_id,
    declared_intervention: intervention ?? null,
    changed_factors: changes,
    unexpected_changes: unexpected,
    interpretation:
      unexpected.length || !sameSurface
        ? 'descriptive_only'
        : changes.length
          ? 'controlled_fixture_difference'
          : 'same_configuration_repeat',
    causal_claim: false,
    surfaces_pooled: false,
    sampling_unit: 'intent_family',
    uncertainty: 'Exploratory sample; no significance or population visibility claim.',
    pairs,
    unmatched_baseline: left.dispositions.length - pairs.length,
    unmatched_candidate: candidates.size,
  };
}
const fields = ['summary', 'coverage', 'dimensions', 'costs', 'outcomes'] as const;
type Field = (typeof fields)[number];
const dimensionNames = [
  'entity_mentioned',
  'entity_cited',
  'entity_recommended',
  'claim_supported',
  'useful_next_step',
  'recipe_completed',
  'user_task_satisfied',
] as const;
function publicData(bundle: Bundle) {
  const cohortRows = bundle.experiment.conditions
    .flatMap((condition) =>
      ['task_first', 'brand_calibration', 'unsupported_control'].map((cohort) => {
        const slots = bundle.experiment.slots.filter(
          (s) =>
            s.condition_id === condition.condition_id &&
            bundle.cases.some(
              (c) =>
                c.case_id === s.case_id && c.variant_id === s.variant_id && c.cohort === cohort,
            ),
        );
        const dispositions = bundle.dispositions.filter((d) =>
          slots.some((s) => s.slot_id === d.slot_id),
        );
        const observations = dispositions.flatMap((d) =>
          bundle.observations.filter((o) => o.observation_id === d.selected_observation_id),
        );
        const valid = observations.filter((o) => o.status === 'valid_answer');
        const dimensions = Object.fromEntries(
          dimensionNames.map((name) => {
            const values = valid.flatMap((o) => {
              const j = bundle.judgements.find(
                (j) => j.judgement_id === bundle.gradeSet?.selected_judgements[o.observation_id],
              );
              return j ? [j.dimensions[name].verdict] : [];
            });
            const pass = values.filter((v) => v === 'pass').length,
              fail = values.filter((v) => v === 'fail').length;
            return [
              name,
              {
                pass,
                fail,
                inconclusive: values.filter((v) => v === 'inconclusive').length,
                not_applicable: values.filter((v) => v === 'not_applicable').length,
                rate: pass + fail ? pass / (pass + fail) : null,
              },
            ];
          }),
        );
        return {
          condition_digest: condition.configuration_digest,
          mode: condition.mode,
          cohort,
          planned: slots.length,
          captured: observations.filter(
            (o) =>
              o.capture_complete &&
              ['valid_answer', 'valid_no_feature', 'task_budget_exhausted'].includes(o.status),
          ).length,
          status_counts: Object.fromEntries(
            [
              'valid_answer',
              'valid_no_feature',
              'task_budget_exhausted',
              'provider_error',
              'capture_error',
              'runner_error',
              'skipped_budget',
              'canceled',
            ].map((status) => [status, dispositions.filter((d) => d.status === status).length]),
          ),
          dimensions,
        };
      }),
    )
    .filter((r) => r.planned);
  const sum = (
    rows: Bundle['observations'] | Judgement[],
    key: 'observed_total_cost' | 'estimated_total_cost',
  ) =>
    rows.some((r) => r.usage[key] === null) ? null : rows.reduce((n, r) => n + r.usage[key]!, 0);
  return {
    summary: {
      experiment_digest: bundle.experiment.manifest_digest,
      synthetic: bundle.experiment.conditions.every((c) => c.mode === 'fixture'),
      live_visibility_claim: false,
      planned_slots: bundle.experiment.slots.length,
      semantic_calibration: 'not_established_by_export',
      provenance: bundle.experiment.data_provenance,
    },
    coverage: cohortRows.map(({ dimensions, ...coverage }) => coverage),
    dimensions: cohortRows.map(({ condition_digest, cohort, dimensions }) => ({
      condition_digest,
      cohort,
      dimensions,
    })),
    costs: {
      currency: 'USD',
      subject_observed: sum(bundle.observations, 'observed_total_cost'),
      subject_estimated: sum(bundle.observations, 'estimated_total_cost'),
      judge_observed: sum(bundle.judgements, 'observed_total_cost'),
      judge_estimated: sum(bundle.judgements, 'estimated_total_cost'),
    },
    outcomes: {
      succeeded: bundle.outcomes.filter((o) => o.result === 'succeeded').length,
      failed: bundle.outcomes.filter((o) => o.result === 'failed').length,
      unknown: bundle.outcomes.filter((o) => o.result === 'unknown').length,
      journey_attribution_claim: false,
    },
  };
}
interface Review {
  version: 'intent-lab.export-review.v1';
  report_digest: string;
  candidate_digest: string;
  fields: Field[];
  supersedes_export_id: string | null;
  withdrawal_reason: string | null;
}
function review(value: unknown): Review {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid export review');
  const r = value as Record<string, unknown>;
  if (
    Object.keys(r).sort().join(',') !==
      'candidate_digest,fields,report_digest,supersedes_export_id,version,withdrawal_reason' ||
    r.version !== 'intent-lab.export-review.v1' ||
    typeof r.report_digest !== 'string' ||
    typeof r.candidate_digest !== 'string' ||
    !Array.isArray(r.fields) ||
    !r.fields.length ||
    new Set(r.fields).size !== r.fields.length ||
    r.fields.some((f) => !fields.includes(f)) ||
    !(
      r.supersedes_export_id === null ||
      (typeof r.supersedes_export_id === 'string' &&
        /^export-[a-f0-9]{64}$/.test(r.supersedes_export_id))
    ) ||
    !(
      r.withdrawal_reason === null ||
      ['privacy', 'evidence_error', 'operator_withdrawal'].includes(String(r.withdrawal_reason))
    )
  )
    throw new Error('Invalid export review fields');
  return r as unknown as Review;
}
export async function previewExport(
  root: string,
  selection: readonly Field[] = fields,
  supersedes: string | null = null,
) {
  const report = await replayRun(root),
    data = publicData(await loadBundle(root));
  const candidate = Object.fromEntries(selection.map((field) => [field, data[field]]));
  return {
    candidate,
    review: {
      version: 'intent-lab.export-review.v1',
      report_digest: digest(report),
      candidate_digest: digest(candidate),
      fields: [...selection],
      supersedes_export_id: supersedes,
      withdrawal_reason: null,
    } satisfies Review,
  };
}
export async function exportRun(root: string, reviewedManifest: string, output: string) {
  const chosen = review(await readJSON(reviewedManifest));
  const { candidate, review: current } = await previewExport(
    root,
    chosen.fields,
    chosen.supersedes_export_id,
  );
  if (
    chosen.report_digest !== current.report_digest ||
    chosen.candidate_digest !== current.candidate_digest
  )
    throw new Error('Export review is stale or does not match this candidate');
  if (chosen.withdrawal_reason && !chosen.supersedes_export_id)
    throw new Error('Withdrawal requires preceding export identity');
  const body = {
    version: 'intent-lab.public-export.v1',
    source_report_digest: chosen.report_digest,
    source_candidate_digest: chosen.candidate_digest,
    supersedes_export_id: chosen.supersedes_export_id,
    withdrawal_reason: chosen.withdrawal_reason,
    state: chosen.withdrawal_reason ? 'withdrawn' : 'active',
    data: chosen.withdrawal_reason ? null : candidate,
  };
  const document = { export_id: `export-${digest(body)}`, ...body };
  const destination = resolve(output);
  await privateDirectory(dirname(destination));
  await mkdir(destination, { recursive: false, mode: 0o700 });
  await writeJSON(join(destination, 'export.json'), document);
  return {
    export_id: document.export_id,
    path: join(destination, 'export.json'),
    published: false,
  };
}
