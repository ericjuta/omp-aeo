import { digest } from './contracts/json.ts';
import { DIMENSIONS, type DimensionName } from './contracts/validate.ts';
import type {
  Condition,
  IntentCase,
  Judgement,
  Observation,
  Outcome,
  SlotDisposition,
  Usage,
} from './contracts/types.ts';
import { isCompleteCapture, validateBundleRecords, type Bundle } from './integrity.ts';

export interface Fraction {
  numerator: number;
  denominator: number;
  value: number | null;
  explanation: string | null;
}
export interface DimensionSummary {
  pass: number;
  fail: number;
  inconclusive: number;
  not_applicable: number;
  rate: Fraction;
  evidence_coverage: Fraction;
}
export interface Counts {
  planned: number;
  valid_answers: number;
  no_feature: number;
  budget_failures: number;
  complete_budget_failures: number;
  technical_failures: number;
  undispatched_or_canceled: number;
  provider_errors: number;
  capture_errors: number;
  runner_errors: number;
  skipped_budget: number;
  canceled: number;
}
export interface GroupSummary {
  condition_id: string | null;
  cohort: IntentCase['cohort'] | null;
  family_id: string | null;
  counts: Counts;
  capture_coverage: Fraction;
  first_attempt_coverage: Fraction;
  recovered_coverage: Fraction;
  answer_availability: Fraction | null;
  answer_dimensions: Record<DimensionName, DimensionSummary>;
  selected_dimensions: Record<DimensionName, DimensionSummary>;
  mention_rate: Fraction;
  discovery_yield: Fraction;
}
export interface CostSummary {
  records: number;
  actual: number | null;
  known_actual: number;
  actual_unknown_records: number;
  estimated: number | null;
  estimated_only: number;
  unknown_cost_records: number;
  provider_requests: number | null;
  search_requests: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
}
export interface Diagnosis {
  rank: number;
  family_id: string;
  condition_id: string;
  category: 'technical' | 'budget' | 'discovery' | 'support' | 'next_step' | 'completion';
  observation_ids: string[];
  evidence_refs: string[];
  action: string;
  next_experiment: string;
}
export interface Report {
  schema_version: 'intent-lab.report.v1';
  report_digest: string;
  experiment_id: string;
  run_id: string;
  project_id: string;
  objective: string;
  audience_task: string;
  desired_outcome: string;
  provenance: Bundle['experiment']['data_provenance'];
  synthetic: boolean;
  demand: { observed_cases: number; hypothesis_cases: number; unknown_cases: number };
  conditions: {
    condition_id: string;
    lane: Condition['lane'];
    mode: Condition['mode'];
    surface: string;
    adapter: string;
    adapter_version: string;
    provider: string | null;
    model: string | null;
    locale: string;
    retrieval_mode: Condition['retrieval_mode'];
    configuration_digest: string;
    settings_digest: string;
    qualification: Condition['qualification'];
  }[];
  condition_differences: {
    baseline: string;
    candidate: string;
    changed_fields: string[];
    causal_improvement_claim: false;
  }[];
  dates: { frozen_at: string; first_started_at: string | null; last_finished_at: string | null };
  overall: GroupSummary;
  groups: GroupSummary[];
  families: GroupSummary[];
  slots: {
    slot_id: string;
    case_id: string;
    family_id: string;
    cohort: IntentCase['cohort'];
    condition_id: string;
    repetition: number;
    status: SlotDisposition['status'];
    attempt_ids: string[];
    observation_id: string | null;
    judgement_id: string | null;
    evidence_refs: string[];
  }[];
  representatives: { success_observation_id: string | null; failure_observation_id: string | null };
  costs: {
    currency: 'USD';
    subject: CostSummary;
    judge: CostSummary;
    actual_total: number | null;
    known_actual_total: number;
    estimated_only_total: number;
    note: string;
  };
  budget: {
    authorized_cost: number | null;
    cost_scope: 'all_services' | 'inference_only';
    cost_limit_kind: Bundle['experiment']['budget']['cost_limit_kind'];
    planned_attempt_cap: number;
    actual_attempts: number;
    retries: number;
    budget_failure_slots: number;
    skipped_budget_slots: number;
    provider_request_cap: number;
    search_request_cap: number;
    judge_call_cap: number;
  };
  /** Present only when a separately sealed successor grade set replaces the frozen grader. */
  grading_override?: {
    source: 'successor_grade_seal';
    base_run_seal_sha256: string;
    plan_digest: string;
    frozen_grader: { mode: Bundle['experiment']['grader']['mode']; configuration_digest: string };
    grader: { mode: 'model'; provider: string; model: string; configuration_digest: string };
    calibration_version: string;
    calibration_status: 'proposed';
    model_judgements: number;
    deterministic_judgements: number;
    judge_call_cap: number;
    public_semantic_claims_allowed: false;
  };
  outcomes: {
    active: number;
    succeeded: number;
    failed: number;
    unknown: number;
    synthetic: number;
    production_succeeded_eligible: number;
    attribution_unknown: number;
    records: Pick<
      Outcome,
      | 'outcome_id'
      | 'outcome_type'
      | 'result'
      | 'evidence_kind'
      | 'evidence_refs'
      | 'attribution'
      | 'eligible'
      | 'condition_id'
      | 'variant_id'
      | 'supersedes_outcome_id'
      | 'is_synthetic'
    >[];
  };
  diagnoses: Diagnosis[];
  unknowns: string[];
  limitations: string[];
  sources: {
    source_id: string;
    sha256: string | null;
    capture_status: string;
    public_url: string | null;
  }[];
  source_hashes: { role: string; identity_digest: string; sha256: string }[];
  lineage: {
    parent_experiment_id: string | null;
    grade_set_id: string;
    parent_grade_set_id: string | null;
    corrections: { outcome_id: string; supersedes_outcome_id: string }[];
    withdrawal_status: 'not_declared';
  };
}
function fraction(
  numerator: number,
  denominator: number,
  empty = 'No eligible observations.',
): Fraction {
  return {
    numerator,
    denominator,
    value: denominator ? numerator / denominator : null,
    explanation: denominator ? null : empty,
  };
}
function dimensions(judgements: Judgement[]): Record<DimensionName, DimensionSummary> {
  return Object.fromEntries(
    DIMENSIONS.map((name) => {
      const counts = { pass: 0, fail: 0, inconclusive: 0, not_applicable: 0 };
      for (const judgement of judgements) counts[judgement.dimensions[name].verdict]++;
      const conclusive = counts.pass + counts.fail;
      return [
        name,
        {
          ...counts,
          rate: fraction(
            counts.pass,
            conclusive,
            'No conclusive eligible judgements; unknown is not zero.',
          ),
          evidence_coverage: fraction(
            conclusive,
            conclusive + counts.inconclusive,
            'No applicable evidence.',
          ),
        },
      ];
    }),
  ) as Record<DimensionName, DimensionSummary>;
}
function costs(values: Usage[]): CostSummary {
  const total = (
    field: keyof Pick<
      Usage,
      | 'observed_total_cost'
      | 'estimated_total_cost'
      | 'provider_requests'
      | 'search_requests'
      | 'input_tokens'
      | 'output_tokens'
    >,
  ) =>
    values.some((v) => v[field] === null) ? null : values.reduce((sum, v) => sum + v[field]!, 0);
  return {
    records: values.length,
    actual: total('observed_total_cost'),
    known_actual: values.reduce((sum, v) => sum + (v.observed_total_cost ?? 0), 0),
    actual_unknown_records: values.filter((v) => v.observed_total_cost === null).length,
    estimated: total('estimated_total_cost'),
    estimated_only: values.reduce(
      (sum, v) => sum + (v.observed_total_cost === null ? (v.estimated_total_cost ?? 0) : 0),
      0,
    ),
    unknown_cost_records: values.filter(
      (v) => v.observed_total_cost === null && v.estimated_total_cost === null,
    ).length,
    provider_requests: total('provider_requests'),
    search_requests: total('search_requests'),
    input_tokens: total('input_tokens'),
    output_tokens: total('output_tokens'),
  };
}
/** Only user-facing brief text is retained. Raw answers, paths, receipts, errors and judge reasons are withheld. */
function publicText(value: string): string {
  return value
    .replace(
      /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,
      '[withheld key]',
    )
    .replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/gi, '[withheld credential]')
    .replace(
      /\b[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)\s*[:=]\s*[^\s,;]+/gi,
      '[withheld credential]',
    )
    .replace(
      /(?:[A-Za-z]:[\\/]|\/(?:home|Users|srv|tmp|var|etc|private|root|mnt|opt)\/)[^\s"'<>]*/g,
      '[withheld path]',
    )
    .replace(/https?:\/\/[^\s"<>]+/gi, '[withheld URL]')
    .replace(/(^|[\s(])(?:\.{1,2}\/|~\/|\/|\\\\)[^\s"'<>)]*/g, '$1[withheld path]')
    .replace(
      /\b(?:sk-[A-Za-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g,
      '[withheld credential]',
    )
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .slice(0, 2000);
}

/** Deterministic projection; callers must await verifyBundle(root) before exporting this complete report. */
export function buildReport(bundle: Bundle): Report {
  validateBundleRecords(bundle);
  const exp = bundle.experiment;
  const gradeSet = bundle.gradeSet!;
  const observations = new Map(bundle.observations.map((o) => [o.observation_id, o]));
  const judgements = new Map(bundle.judgements.map((j) => [j.judgement_id, j]));
  const cases = new Map(bundle.cases.map((c) => [c.case_id, c]));
  const dispositions = new Map(bundle.dispositions.map((d) => [d.slot_id, d]));
  const conditions = new Map(exp.conditions.map((c) => [c.condition_id, c]));
  const attempts = new Map(bundle.observations.map((o) => [o.attempt_id, o]));
  const selectedJudgement = (o: Observation) =>
    judgements.get(gradeSet.selected_judgements[o.observation_id]!)!;
  const summarize = (
    conditionId: string | null,
    cohort: IntentCase['cohort'] | null,
    familyId: string | null,
  ): GroupSummary => {
    const slots = exp.slots.filter(
      (s) =>
        (conditionId === null || s.condition_id === conditionId) &&
        (cohort === null || cases.get(s.case_id)!.cohort === cohort) &&
        (familyId === null || cases.get(s.case_id)!.family_id === familyId),
    );
    const counts: Counts = {
      planned: slots.length,
      valid_answers: 0,
      no_feature: 0,
      budget_failures: 0,
      complete_budget_failures: 0,
      technical_failures: 0,
      undispatched_or_canceled: 0,
      provider_errors: 0,
      capture_errors: 0,
      runner_errors: 0,
      skipped_budget: 0,
      canceled: 0,
    };
    const selected: Observation[] = [];
    let firstComplete = 0;
    let recovered = 0;
    let taskFirst = 0;
    let discovered = 0;
    for (const slot of slots) {
      const disposition = dispositions.get(slot.slot_id)!;
      const observation =
        disposition.selected_observation_id === null
          ? undefined
          : observations.get(disposition.selected_observation_id)!;
      if (observation) selected.push(observation);
      switch (disposition.status) {
        case 'valid_answer':
          counts.valid_answers++;
          break;
        case 'valid_no_feature':
          counts.no_feature++;
          break;
        case 'task_budget_exhausted':
          counts.budget_failures++;
          if (observation!.capture_complete) counts.complete_budget_failures++;
          break;
        case 'provider_error':
          counts.provider_errors++;
          counts.technical_failures++;
          break;
        case 'capture_error':
          counts.capture_errors++;
          counts.technical_failures++;
          break;
        case 'runner_error':
          counts.runner_errors++;
          counts.technical_failures++;
          break;
        case 'skipped_budget':
          counts.skipped_budget++;
          counts.undispatched_or_canceled++;
          break;
        case 'canceled':
          counts.canceled++;
          counts.undispatched_or_canceled++;
          break;
      }
      const first = disposition.attempt_ids.length
        ? attempts.get(disposition.attempt_ids[0]!)
        : undefined;
      if (first && isCompleteCapture(first)) firstComplete++;
      if (observation && isCompleteCapture(observation) && first && !isCompleteCapture(first))
        recovered++;
      if (cases.get(slot.case_id)!.cohort === 'task_first') {
        taskFirst++;
        if (
          observation?.status === 'valid_answer' &&
          selectedJudgement(observation).dimensions.entity_mentioned.verdict === 'pass'
        )
          discovered++;
      }
    }
    const answerDimensions = dimensions(
      selected.filter((o) => o.status === 'valid_answer').map(selectedJudgement),
    );
    const available = counts.valid_answers + counts.no_feature;
    const consumer = slots.some(
      (s) => conditions.get(s.condition_id)!.lane === 'external_observation',
    );
    const capture = counts.valid_answers + counts.no_feature + counts.complete_budget_failures;
    return {
      condition_id: conditionId,
      cohort,
      family_id: familyId,
      counts,
      capture_coverage: fraction(capture, counts.planned),
      first_attempt_coverage: fraction(firstComplete, counts.planned),
      recovered_coverage: fraction(recovered, counts.planned),
      answer_availability: consumer
        ? fraction(counts.valid_answers, available, 'No complete consumer observations.')
        : null,
      answer_dimensions: answerDimensions,
      selected_dimensions: dimensions(selected.map(selectedJudgement)),
      mention_rate: answerDimensions.entity_mentioned.rate,
      discovery_yield:
        bundle.project.entity === null
          ? fraction(0, 0, 'Entity discovery is not applicable to brandless research.')
          : fraction(
              discovered,
              taskFirst,
              'No planned task-first slots; controls are not discovery trials.',
            ),
    };
  };
  const groups: GroupSummary[] = [];
  const families: GroupSummary[] = [];
  for (const condition of exp.conditions) {
    for (const cohort of ['task_first', 'brand_calibration', 'unsupported_control'] as const) {
      const group = summarize(condition.condition_id, cohort, null);
      if (group.counts.planned) groups.push(group);
    }
    for (const family of [...new Set(bundle.cases.map((c) => c.family_id))].sort()) {
      for (const cohort of ['task_first', 'brand_calibration', 'unsupported_control'] as const) {
        const group = summarize(condition.condition_id, cohort, family);
        if (group.counts.planned) families.push(group);
      }
    }
  }
  const overall = summarize(null, null, null);
  // Never mix branded calibration or unsupported controls into headline target-discovery rates.
  const taskFirstSummary = summarize(null, 'task_first', null);
  overall.mention_rate = taskFirstSummary.mention_rate;
  overall.answer_dimensions = taskFirstSummary.answer_dimensions;
  overall.selected_dimensions = taskFirstSummary.selected_dimensions;
  const slots = exp.slots.map((slot) => {
    const intent = cases.get(slot.case_id)!;
    const disposition = dispositions.get(slot.slot_id)!;
    const observation =
      disposition.selected_observation_id === null
        ? null
        : observations.get(disposition.selected_observation_id)!;
    return {
      slot_id: slot.slot_id,
      case_id: slot.case_id,
      family_id: intent.family_id,
      cohort: intent.cohort,
      condition_id: slot.condition_id,
      repetition: slot.repetition,
      status: disposition.status,
      attempt_ids: [...disposition.attempt_ids],
      observation_id: observation?.observation_id ?? null,
      judgement_id: observation ? gradeSet.selected_judgements[observation.observation_id]! : null,
      evidence_refs: observation
        ? [...new Set([observation.observation_id, ...observation.receipt_refs])].sort()
        : [],
    };
  });
  const diagnostics = new Map<string, Diagnosis>();
  const action: Record<Diagnosis['category'], [string, string]> = {
    technical: [
      'Repair the recorded provider/capture/runtime failure before interpreting visibility.',
      'Repeat the declared family under the same condition after the technical repair; retain this failure.',
    ],
    budget: [
      'Inspect task steps and tool budget before extending the execution budget.',
      'Compare a separately frozen budget condition on the same family; do not retry a healthy failure.',
    ],
    discovery: [
      'Check neutral retrieval evidence and run the direct-entry recipe control.',
      'Pair discovery and direct entry on the same family to distinguish visibility from product/setup failure.',
    ],
    support: [
      'Capture authoritative current source evidence or correct unsupported claims.',
      'Regrade with separately bound source receipts; compare only complete evidence sets.',
    ],
    next_step: [
      'Clarify the required next action and its prerequisites.',
      'Run the revised task/recipe on the intended host with explicit success evidence.',
    ],
    completion: [
      'Diagnose the failed recipe or user task rather than optimizing mentions.',
      'Run a separate direct-entry control with the same outcome predicate.',
    ],
  };
  for (const row of slots) {
    if (!row.observation_id) continue;
    const observation = observations.get(row.observation_id)!;
    const judgement = selectedJudgement(observation);
    let category: Diagnosis['category'] | null = null;
    if (['provider_error', 'capture_error', 'runner_error'].includes(observation.status))
      category = 'technical';
    else if (observation.status === 'task_budget_exhausted') category = 'budget';
    else if (observation.status === 'valid_answer') {
      const d = judgement.dimensions;
      if (d.recipe_completed.verdict === 'fail' || d.user_task_satisfied.verdict === 'fail')
        category = 'completion';
      else if (d.claim_supported.verdict === 'fail' || d.claim_supported.verdict === 'inconclusive')
        category = 'support';
      else if (d.useful_next_step.verdict === 'fail') category = 'next_step';
      else if (row.cohort === 'task_first' && d.entity_mentioned.verdict === 'fail')
        category = 'discovery';
    }
    if (!category) continue;
    const key = `${row.condition_id}/${row.family_id}/${category}`;
    const current = diagnostics.get(key) ?? {
      rank: 0,
      family_id: row.family_id,
      condition_id: row.condition_id,
      category,
      observation_ids: [],
      evidence_refs: [],
      action: action[category][0],
      next_experiment: action[category][1],
    };
    current.observation_ids.push(row.observation_id);
    current.evidence_refs = [
      ...new Set([
        ...current.evidence_refs,
        ...row.evidence_refs,
        ...Object.values(judgement.dimensions).flatMap((d) => d.evidence_refs),
      ]),
    ].sort();
    diagnostics.set(key, current);
  }
  const diagnoses = [...diagnostics.values()].sort(
    (a, b) =>
      b.observation_ids.length - a.observation_ids.length ||
      a.family_id.localeCompare(b.family_id) ||
      a.category.localeCompare(b.category) ||
      a.condition_id.localeCompare(b.condition_id),
  );
  diagnoses.forEach((d, i) => {
    d.rank = i + 1;
  });
  const subject = costs(bundle.observations.map((o) => o.usage));
  const judge = costs(bundle.judgements.map((j) => j.usage));
  const successor = bundle.successor;
  const superseded = new Set(
    bundle.outcomes.flatMap((o) => (o.supersedes_outcome_id ? [o.supersedes_outcome_id] : [])),
  );
  const active = bundle.outcomes.filter((o) => !superseded.has(o.outcome_id));
  const unknowns: string[] = [];
  if (overall.counts.technical_failures || overall.counts.undispatched_or_canceled)
    unknowns.push('Missing/technical observations reduce coverage; they are not negative answers.');
  if (active.some((o) => o.result === 'unknown'))
    unknowns.push('Real-world outcome completion is unknown where no witness exists.');
  if (active.some((o) => o.attribution === 'unknown'))
    unknowns.push(
      'Outcome attribution is unknown; intent-family overlap does not establish causation.',
    );
  if (bundle.sources.some((s) => s.capture_status !== 'available'))
    unknowns.push('Some source content was not captured; claim support can remain inconclusive.');
  if (subject.actual_unknown_records || judge.actual_unknown_records)
    unknowns.push('Some actual charges are unobserved; estimates are not actual spend.');
  const started = bundle.observations
    .map((o) => o.started_at)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const finished = bundle.observations
    .map((o) => o.finished_at)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const conditionDifferences: Report['condition_differences'] = [];
  const baseline = exp.conditions[0]!;
  for (const candidate of exp.conditions.slice(1)) {
    const fields = [
      'lane',
      'mode',
      'surface',
      'adapter',
      'adapter_version',
      'provider',
      'model',
      'locale',
      'retrieval_mode',
      'qualification',
      'settings',
      'credential_refs',
    ] as const;
    conditionDifferences.push({
      baseline: baseline.condition_id,
      candidate: candidate.condition_id,
      changed_fields: fields.filter(
        (field) => digest(baseline[field]) !== digest(candidate[field]),
      ),
      causal_improvement_claim: false,
    });
  }
  const result: Omit<Report, 'report_digest'> = {
    schema_version: 'intent-lab.report.v1',
    experiment_id: exp.experiment_id!,
    run_id: gradeSet.run_id,
    project_id: bundle.project.project_id,
    objective: publicText(bundle.project.operator_objective),
    audience_task: publicText(bundle.project.audience_job),
    desired_outcome: publicText(bundle.project.desired_outcome),
    provenance: exp.data_provenance,
    synthetic: exp.conditions.every((c) => c.mode === 'fixture'),
    demand: {
      observed_cases: bundle.cases.filter((c) => c.provenance.demand_status === 'observed').length,
      hypothesis_cases: bundle.cases.filter((c) => c.provenance.kind === 'synthetic_hypothesis')
        .length,
      unknown_cases: bundle.cases.filter((c) => c.provenance.demand_status === 'unknown').length,
    },
    conditions: exp.conditions.map((c) => ({
      condition_id: c.condition_id,
      lane: c.lane,
      mode: c.mode,
      surface: publicText(c.surface),
      adapter: publicText(c.adapter),
      adapter_version: publicText(c.adapter_version),
      provider: c.provider === null ? null : publicText(c.provider),
      model: c.model === null ? null : publicText(c.model),
      locale: publicText(c.locale),
      retrieval_mode: c.retrieval_mode,
      configuration_digest: c.configuration_digest,
      settings_digest: digest(c.settings),
      qualification: c.qualification,
    })),
    condition_differences: conditionDifferences,
    dates: {
      frozen_at: exp.frozen_at!,
      first_started_at: started[0] ?? null,
      last_finished_at: finished.at(-1) ?? null,
    },
    overall,
    groups,
    families,
    slots,
    representatives: {
      success_observation_id:
        slots.find((row) => row.status === 'valid_answer')?.observation_id ?? null,
      failure_observation_id:
        slots.find((row) => row.status !== 'valid_answer' && row.observation_id)?.observation_id ??
        slots.find(
          (row) =>
            row.observation_id &&
            selectedJudgement(observations.get(row.observation_id)!).dimensions.entity_mentioned
              .verdict === 'fail',
        )?.observation_id ??
        null,
    },
    costs: {
      currency: 'USD',
      subject,
      judge,
      actual_total:
        subject.actual === null || judge.actual === null ? null : subject.actual + judge.actual,
      known_actual_total: subject.known_actual + judge.known_actual,
      estimated_only_total: subject.estimated_only + judge.estimated_only,
      note: 'Subject totals include all attempts/retries. Judge totals include all recorded judgements, not just selected labels. Estimates never add to known actual charges. Search/fetch/warm-up costs are separable only when the adapter captures them; otherwise the split is unknown.',
    },
    budget: {
      authorized_cost: exp.budget.max_total_cost,
      cost_scope: exp.budget.cost_scope ?? 'all_services',
      cost_limit_kind: exp.budget.cost_limit_kind,
      planned_attempt_cap: exp.budget.max_total_attempts,
      actual_attempts: bundle.observations.length,
      retries: bundle.observations.filter((o) => o.attempt_index > 1).length,
      budget_failure_slots: overall.counts.budget_failures,
      skipped_budget_slots: overall.counts.skipped_budget,
      provider_request_cap: exp.budget.max_provider_requests_total,
      search_request_cap: exp.budget.max_search_requests,
      judge_call_cap: successor?.max_judge_calls ?? exp.budget.max_judge_calls,
    },
    ...(successor && {
      grading_override: {
        source: successor.source,
        base_run_seal_sha256: successor.base_run_seal_sha256,
        plan_digest: successor.plan_digest,
        frozen_grader: {
          mode: exp.grader.mode,
          configuration_digest: exp.grader.configuration_digest,
        },
        grader: {
          mode: 'model' as const,
          provider: publicText(successor.grader.provider!),
          model: publicText(successor.grader.model!),
          configuration_digest: successor.grader.configuration_digest,
        },
        calibration_version: publicText(successor.calibration_version),
        calibration_status: successor.calibration_status,
        model_judgements: bundle.judgements.filter((j) => j.kind === 'model').length,
        deterministic_judgements: bundle.judgements.filter((j) => j.kind === 'deterministic')
          .length,
        judge_call_cap: successor.max_judge_calls,
        public_semantic_claims_allowed: false as const,
      },
    }),
    outcomes: {
      active: active.length,
      succeeded: active.filter((o) => o.result === 'succeeded').length,
      failed: active.filter((o) => o.result === 'failed').length,
      unknown: active.filter((o) => o.result === 'unknown').length,
      synthetic: active.filter((o) => o.is_synthetic).length,
      production_succeeded_eligible: active.filter(
        (o) => o.result === 'succeeded' && !o.is_synthetic && o.eligible === true,
      ).length,
      attribution_unknown: active.filter((o) => o.attribution === 'unknown').length,
      records: bundle.outcomes.map((o) => ({
        outcome_id: o.outcome_id,
        outcome_type: o.outcome_type,
        result: o.result,
        evidence_kind: o.evidence_kind,
        evidence_refs: [...o.evidence_refs],
        attribution: o.attribution,
        eligible: o.eligible,
        condition_id: o.condition_id,
        variant_id: o.variant_id,
        supersedes_outcome_id: o.supersedes_outcome_id,
        is_synthetic: o.is_synthetic,
      })),
    },
    diagnoses,
    unknowns,
    limitations: [
      'Counts are not population visibility or search-volume estimates.',
      'Paraphrases/repetitions share intent families; no significance or independence claim is made.',
      'Branded calibration and unsupported controls are excluded from headline task-first discovery rates.',
      'No causal before/after claim is inferred from changing conditions.',
      'Private payloads, actor keys, raw answers, local paths and secret-bearing diagnostics are withheld. Publication still requires review.',
      ...(successor
        ? [
            'Semantic labels come from a separately sealed successor grade set; the frozen experiment and its grader are unchanged.',
            'The judge identity names the configured grading route, not a verified served model. Calibration is proposed, not human-reviewed; public semantic claims are not allowed.',
          ]
        : []),
    ],
    sources: bundle.sources.map((s) => {
      let url: string | null = null;
      if (s.public_export_eligible && s.original_url) {
        const parsed = new URL(s.original_url);
        url = `${parsed.origin}${parsed.pathname}`;
      }
      return {
        source_id: s.source_id,
        sha256: s.snapshot_sha256,
        capture_status: s.capture_status,
        public_url: url,
      };
    }),
    source_hashes: [
      ...Object.entries(exp.input_digests).map(([path, hash]) => ({
        role: 'frozen_input',
        identity_digest: digest(path),
        sha256: hash,
      })),
      ...bundle.artifacts.map((a) => ({
        role: 'artifact',
        identity_digest: digest(a.artifact_id),
        sha256: a.sha256,
      })),
      ...bundle.observations.map((o) => ({
        role: 'observation',
        identity_digest: digest(o.observation_id),
        sha256: digest(o),
      })),
      ...bundle.judgements.map((j) => ({
        role: 'judgement',
        identity_digest: digest(j.judgement_id),
        sha256: digest(j),
      })),
      ...bundle.outcomes.map((o) => ({
        role: 'outcome',
        identity_digest: digest(o.outcome_id),
        sha256: digest(o),
      })),
      ...bundle.dispositions.map((d) => ({
        role: 'disposition',
        identity_digest: digest(d.slot_id),
        sha256: digest(d),
      })),
      ...bundle.sources.map((s) => ({
        role: 'source_receipt',
        identity_digest: digest(s.source_id),
        sha256: digest(s),
      })),
      { role: 'experiment', identity_digest: digest(exp.experiment_id), sha256: digest(exp) },
      {
        role: 'grade_set',
        identity_digest: digest(gradeSet.grade_set_id),
        sha256: digest(gradeSet),
      },
    ].sort(
      (a, b) => a.role.localeCompare(b.role) || a.identity_digest.localeCompare(b.identity_digest),
    ),
    lineage: {
      parent_experiment_id: exp.parent_experiment_id,
      grade_set_id: gradeSet.grade_set_id,
      parent_grade_set_id: gradeSet.parent_grade_set_id,
      corrections: bundle.outcomes.flatMap((o) =>
        o.supersedes_outcome_id
          ? [{ outcome_id: o.outcome_id, supersedes_outcome_id: o.supersedes_outcome_id }]
          : [],
      ),
      withdrawal_status: 'not_declared',
    },
  };
  return { ...result, report_digest: digest(result) };
}

function formatFraction(value: Fraction): string {
  return value.value === null
    ? `unknown (${value.explanation})`
    : `${value.numerator}/${value.denominator} (${(value.value * 100).toFixed(1)}%)`;
}
function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_{}[\]()#+.!|<>]/g, '\\$&').replace(/\r?\n/g, ' ');
}
export function renderReport(report: Report): string {
  const lines = [
    `# Intent Lab report`,
    '',
    report.synthetic
      ? '**Synthetic fixture — not a live site measurement.**'
      : '**Observed experiment — not universal market visibility.**',
    '',
    `Objective: ${escapeMarkdown(report.objective)}`,
    `Audience task: ${escapeMarkdown(report.audience_task)}`,
    `Desired outcome: ${escapeMarkdown(report.desired_outcome)}`,
    `Demand: ${report.demand.observed_cases} observed cases; ${report.demand.hypothesis_cases} synthetic hypotheses; ${report.demand.unknown_cases} unknown.`,
    '',
    `Experiment: ${report.experiment_id}`,
    `Run: ${report.run_id}`,
    `Frozen: ${report.dates.frozen_at}`,
    `Capture: ${report.dates.first_started_at ?? 'none'} to ${report.dates.last_finished_at ?? 'none'}`,
    '',
    '## Coverage',
    '',
    '| Condition / cohort | Planned | Answers | No feature | Budget | Technical | Undispatched/canceled | Complete capture |',
    '|---|---:|---:|---:|---:|---:|---:|---|',
  ];
  for (const group of report.groups) {
    const c = group.counts;
    lines.push(
      `| ${group.condition_id} / ${group.cohort} | ${c.planned} | ${c.valid_answers} | ${c.no_feature} | ${c.budget_failures} | ${c.technical_failures} | ${c.undispatched_or_canceled} | ${formatFraction(group.capture_coverage)} |`,
    );
  }
  lines.push(
    '',
    `Capture coverage: ${formatFraction(report.overall.capture_coverage)}`,
    `First-attempt coverage: ${formatFraction(report.overall.first_attempt_coverage)}`,
    `Recovered coverage: ${formatFraction(report.overall.recovered_coverage)}`,
    `Task-first mentions among scorable answers: ${formatFraction(report.overall.mention_rate)}`,
    `Discovery yield across planned task-first slots: ${formatFraction(report.overall.discovery_yield)}`,
    '',
    '## Conditions',
  );
  for (const c of report.conditions)
    lines.push(
      `- ${c.condition_id}: ${escapeMarkdown(c.surface)} / ${c.mode} / ${escapeMarkdown(c.provider ?? 'none')} / ${escapeMarkdown(c.model ?? 'unknown')}; ${c.retrieval_mode}; ${c.qualification}; config ${c.configuration_digest}.`,
    );
  for (const change of report.condition_differences)
    lines.push(
      `- ${change.baseline} → ${change.candidate}: ${change.changed_fields.join(', ') || 'no semantic condition fields changed'}. No causal uplift claim.`,
    );
  const override = report.grading_override;
  if (override)
    lines.push(
      '',
      '## Grading',
      `Successor ${override.grader.mode} grade set: ${escapeMarkdown(override.grader.provider)} / ${escapeMarkdown(override.grader.model)}; config ${override.grader.configuration_digest}. The frozen ${override.frozen_grader.mode} grader (config ${override.frozen_grader.configuration_digest}) is unchanged.`,
      `Bound to base run seal ${override.base_run_seal_sha256} and judge plan ${override.plan_digest}.`,
      `Judgements: ${override.model_judgements} model, ${override.deterministic_judgements} deterministic; separately authorized judge-call cap: ${override.judge_call_cap}.`,
      `Calibration: ${escapeMarkdown(override.calibration_version)} (${override.calibration_status}). Public semantic claims allowed: no.`,
    );
  lines.push('', '## Dimensional judgements');
  for (const group of report.groups) {
    lines.push(
      '',
      `### ${group.condition_id} / ${group.cohort}`,
      '| Dimension | Pass / scorable | Inconclusive | Not applicable | Evidence coverage |',
      '|---|---|---:|---:|---|',
    );
    for (const name of DIMENSIONS) {
      const d = name.startsWith('entity_')
        ? group.answer_dimensions[name]
        : group.selected_dimensions[name];
      lines.push(
        `| ${name} | ${formatFraction(d.rate)} | ${d.inconclusive} | ${d.not_applicable} | ${formatFraction(d.evidence_coverage)} |`,
      );
    }
  }
  lines.push(
    '',
    '## Evidence and failures',
    `Representative success: ${report.representatives.success_observation_id ?? 'none'}. Representative failure: ${report.representatives.failure_observation_id ?? 'none'}.`,
  );
  for (const row of report.slots)
    lines.push(
      `- ${row.slot_id}: ${row.status}; observation ${row.observation_id ?? 'undispatched'}; evidence ${row.evidence_refs.join(', ') || 'none'}.`,
    );
  for (const source of report.sources)
    lines.push(
      `- Source ${source.source_id}: ${source.capture_status}; ${source.sha256 ?? 'no captured hash'}${source.public_url ? `; <${source.public_url.replace(/[<>\s]/g, '')}>` : '; URL withheld'}.`,
    );
  lines.push(
    '',
    '## Cost and budget',
    `Actual subject: ${report.costs.subject.actual ?? 'unknown'} USD; judge: ${report.costs.judge.actual ?? 'unknown'} USD; combined: ${report.costs.actual_total ?? 'unknown'} USD.`,
    `Known actual subtotal: ${report.costs.known_actual_total}; estimated-only subtotal: ${report.costs.estimated_only_total} USD.`,
    `Authorized ${report.budget.cost_scope} cap: ${report.budget.authorized_cost ?? 'unknown'} USD; search request cap: ${report.budget.search_request_cap}.`,
    `Attempts: ${report.budget.actual_attempts}; retries: ${report.budget.retries}; budget failures: ${report.budget.budget_failure_slots}; skipped budget: ${report.budget.skipped_budget_slots}.`,
    report.costs.note,
    '',
    '## Outcomes',
    `${report.outcomes.production_succeeded_eligible} eligible non-synthetic successes; ${report.outcomes.unknown} unknown active outcomes; ${report.outcomes.attribution_unknown} unknown attributions.`,
  );
  for (const o of report.outcomes.records)
    lines.push(
      `- ${o.outcome_id}: ${o.result}, ${o.evidence_kind}, attribution ${o.attribution}, synthetic ${o.is_synthetic}; evidence ${o.evidence_refs.join(', ') || 'none'}${o.supersedes_outcome_id ? `; corrects ${o.supersedes_outcome_id}` : ''}.`,
    );
  lines.push('', '## Ranked next actions');
  for (const d of report.diagnoses)
    lines.push(
      `${d.rank}. ${d.family_id} / ${d.condition_id} (${d.category}): ${d.action} Evidence: ${d.observation_ids.join(', ')}. **Next experiment:** ${d.next_experiment}`,
    );
  if (!report.diagnoses.length)
    lines.push(
      'No evidence-backed failure diagnosis. Collect an independent family or outcome witness before claiming improvement.',
    );
  lines.push(
    '',
    '## Unknowns and limitations',
    ...[...report.unknowns, ...report.limitations].map((text) => `- ${text}`),
    '',
    `Grade set: ${report.lineage.grade_set_id}; predecessor: ${report.lineage.parent_grade_set_id ?? 'none'}.`,
    `Report digest: ${report.report_digest}`,
    'Source hashes and correction lineage are retained in the structured report.',
  );
  return `${lines.join('\n')}\n`;
}
