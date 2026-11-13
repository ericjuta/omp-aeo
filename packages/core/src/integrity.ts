import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { canonicalJSON, digest, JSON_LIMITS, parseJSON, sha256 } from './contracts/json.ts';
import { DIMENSIONS, validateRecord, type RecordMap } from './contracts/validate.ts';
import type {
  Project,
  IntentCase,
  SourceReceipt,
  ArtifactReceipt,
  Recipe,
  Experiment,
  Condition,
  Observation,
  SlotDisposition,
  Judgement,
  GradeSet,
  GraderConfig,
  Outcome,
  Usage,
} from './contracts/types.ts';

export interface Bundle {
  project: Project;
  cases: IntentCase[];
  sources: SourceReceipt[];
  artifacts: ArtifactReceipt[];
  recipes: Recipe[];
  experiment: Experiment;
  observations: Observation[];
  dispositions: SlotDisposition[];
  judgements: Judgement[];
  gradeSet: GradeSet | null;
  outcomes: Outcome[];
  /** Successor model grading bound by a separate grade seal. The frozen experiment is never changed. */
  successor?: SuccessorGrading;
}
/**
 * Replaces the frozen grader for one sealed grade set only. Its judge calls are authorized
 * separately from the frozen experiment budget; its receipts live under their own evidence root.
 */
export interface SuccessorGrading {
  version: 'intent-lab.successor-grading.v1';
  source: 'successor_grade_seal';
  grader: GraderConfig;
  max_judge_calls: number;
  base_run_seal_sha256: string;
  plan_digest: string;
  calibration_version: string;
  calibration_status: 'proposed';
  artifacts: ArtifactReceipt[];
}
const SHA256 = /^[0-9a-f]{64}$/;
function validateSuccessor(successor: SuccessorGrading, frozen: GraderConfig): void {
  requireIntegrity(
    Object.keys(successor).sort().join() ===
      'artifacts,base_run_seal_sha256,calibration_status,calibration_version,grader,max_judge_calls,plan_digest,source,version' &&
      successor.version === 'intent-lab.successor-grading.v1' &&
      successor.source === 'successor_grade_seal',
    'invalid successor grading',
  );
  const grader = successor.grader;
  requireIntegrity(
    Object.keys(grader).sort().join() ===
      'configuration_digest,dimensions,mode,model,provider,rubric_digest,rubric_id' &&
      grader.mode === 'model' &&
      typeof grader.provider === 'string' &&
      grader.provider.length > 0 &&
      grader.provider.length <= 200 &&
      typeof grader.model === 'string' &&
      grader.model.length > 0 &&
      grader.model.length <= 200 &&
      SHA256.test(grader.configuration_digest),
    'invalid successor grader identity',
  );
  requireIntegrity(
    grader.rubric_id === frozen.rubric_id &&
      grader.rubric_digest === frozen.rubric_digest &&
      equal(grader.dimensions, frozen.dimensions),
    'successor grader rubric mismatch',
  );
  requireIntegrity(
    Number.isSafeInteger(successor.max_judge_calls) && successor.max_judge_calls > 0,
    'successor judge calls not authorized',
  );
  requireIntegrity(
    SHA256.test(successor.base_run_seal_sha256) && SHA256.test(successor.plan_digest),
    'invalid successor binding',
  );
  requireIntegrity(
    typeof successor.calibration_version === 'string' &&
      successor.calibration_version.trim().length > 0 &&
      successor.calibration_version.length <= 200 &&
      successor.calibration_status === 'proposed',
    'invalid successor calibration',
  );
  requireIntegrity(Array.isArray(successor.artifacts), 'invalid successor receipts');
  for (const artifact of successor.artifacts) {
    validateRecord('artifact_receipt', artifact);
    requireIntegrity(
      artifact.kind === 'tool_result' &&
        artifact.confidentiality === 'private' &&
        artifact.media_type === 'application/json',
      'invalid successor receipt',
    );
  }
}
/** A judgeable observation is a complete captured answer; everything else stays deterministic. */
export function judgeable(observation: Observation): boolean {
  return (
    observation.status === 'valid_answer' &&
    observation.capture_complete &&
    observation.answer !== null
  );
}
function requireIntegrity(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Error(`INTEGRITY: ${code}`);
}
function index<T>(items: readonly T[], key: (item: T) => string, kind: string): Map<string, T> {
  const result = new Map<string, T>();
  for (const item of items) {
    const id = key(item);
    requireIntegrity(!result.has(id), `duplicate ${kind}`);
    result.set(id, item);
  }
  return result;
}
function distinct(values: readonly string[], label: string): void {
  requireIntegrity(new Set(values).size === values.length, `duplicate ${label}`);
}
function equal(a: unknown, b: unknown): boolean {
  return canonicalJSON(a) === canonicalJSON(b);
}
export function conditionDigest(condition: Condition): string {
  const { configuration_digest: _, ...content } = condition;
  return digest(content);
}
export function graderDigest(grader: Experiment['grader']): string {
  const { configuration_digest: _, ...content } = grader;
  return digest(content);
}
export function experimentDigest(experiment: Experiment): string {
  const { experiment_id: _, manifest_digest: __, frozen_at: ___, ...content } = experiment;
  return digest(content);
}
export function slotId(
  projectId: string,
  intent: IntentCase,
  condition: Condition,
  repetition: number,
): string {
  return `slot-${digest({ schema_version: intent.schema_version, project_id: projectId, case_id: intent.case_id, case_digest: digest(intent), variant_id: intent.variant_id, condition_id: condition.condition_id, condition_digest: conditionDigest(condition), repetition })}`;
}

/** Validates an already-frozen manifest, including all exact v1 hash recipes. */
export function validateExperiment(experiment: Experiment, cases: IntentCase[]): void {
  validateManifest(experiment, cases, true);
}

/** Drafts retain strict semantics without claiming frozen identity or live qualification. */
export function validateDraftExperiment(experiment: Experiment, cases: IntentCase[]): void {
  validateManifest(experiment, cases, false);
}

function validateManifest(experiment: Experiment, cases: IntentCase[], frozen: boolean): void {
  validateRecord('experiment', experiment);
  if (frozen) {
    requireIntegrity(
      experiment.state === 'frozen' && experiment.frozen_at !== null,
      'experiment is not frozen',
    );
    const hash = experimentDigest(experiment);
    requireIntegrity(
      experiment.manifest_digest === hash && experiment.experiment_id === `exp-${hash}`,
      'experiment digest mismatch',
    );
    requireIntegrity(
      experiment.parent_experiment_id !== experiment.experiment_id,
      'self-referencing experiment lineage',
    );
  } else {
    requireIntegrity(
      experiment.state === 'draft' &&
        experiment.frozen_at === null &&
        experiment.experiment_id === null &&
        experiment.manifest_digest === null,
      'draft claims frozen identity',
    );
  }
  requireIntegrity(
    experiment.conditions.length > 0 && experiment.slots.length > 0,
    'empty manifest',
  );
  requireIntegrity(
    experiment.grader.configuration_digest === graderDigest(experiment.grader),
    'grader digest mismatch',
  );
  requireIntegrity(
    equal([...experiment.grader.dimensions].sort(), [...DIMENSIONS].sort()),
    'grader dimension inventory',
  );
  requireIntegrity(
    experiment.grader.mode !== 'model' ||
      (experiment.grader.provider !== null && experiment.grader.model !== null),
    'missing semantic grader identity',
  );
  const intents = index(cases, (c) => c.case_id, 'case');
  const partitions = new Map<string, string>();
  for (const intent of cases) {
    validateRecord('intent_case', intent);
    requireIntegrity(intent.project_id === experiment.project_id, 'case project mismatch');
    requireIntegrity(
      !partitions.has(intent.family_id) || partitions.get(intent.family_id) === intent.partition,
      'intent family partition leakage',
    );
    partitions.set(intent.family_id, intent.partition);
    requireIntegrity(
      intent.provenance.kind !== 'synthetic_hypothesis' ||
        intent.provenance.demand_status === 'unknown',
      'synthetic demand claim',
    );
  }
  const conditions = index(experiment.conditions, (c) => c.condition_id, 'condition');
  for (const condition of conditions.values()) {
    requireIntegrity(
      condition.configuration_digest === conditionDigest(condition),
      'condition digest mismatch',
    );
    if (condition.mode === 'fixture')
      requireIntegrity(
        condition.retrieval_mode === 'fixture' || condition.retrieval_mode === 'direct_entry',
        'fixture live retrieval',
      );
    if (frozen && condition.mode === 'live')
      requireIntegrity(
        condition.qualification !== 'fixture_only' && condition.qualification !== 'unqualified',
        'unqualified live condition',
      );
    if (condition.mode === 'manual')
      requireIntegrity(
        condition.lane === 'external_observation' && condition.retrieval_mode === 'manual_capture',
        'manual condition mismatch',
      );
  }
  index(experiment.slots, (s) => s.slot_id, 'slot');
  const rows = new Set<string>();
  const repetitions = new Map<string, number[]>();
  for (const slot of experiment.slots) {
    const intent = intents.get(slot.case_id);
    const condition = conditions.get(slot.condition_id);
    requireIntegrity(intent && condition, 'unknown slot case or condition');
    requireIntegrity(slot.variant_id === intent.variant_id, 'slot variant mismatch');
    requireIntegrity(
      slot.slot_id === slotId(experiment.project_id, intent, condition, slot.repetition),
      'slot digest mismatch',
    );
    const row = canonicalJSON([slot.case_id, slot.condition_id, slot.repetition]);
    requireIntegrity(!rows.has(row), 'duplicate sample row');
    rows.add(row);
    const key = canonicalJSON([slot.case_id, slot.condition_id]);
    const reps = repetitions.get(key) ?? [];
    reps.push(slot.repetition);
    repetitions.set(key, reps);
  }
  // All conditions compare the same explicit rows, with contiguous repetition numbers.
  for (const intent of cases) {
    let expected: number[] | undefined;
    for (const condition of conditions.values()) {
      const reps = repetitions.get(canonicalJSON([intent.case_id, condition.condition_id]));
      requireIntegrity(reps && reps.length > 0, 'incomplete sample expansion');
      reps.sort((a, b) => a - b);
      requireIntegrity(
        reps.every((rep, i) => rep === i + 1),
        'noncontiguous repetitions',
      );
      if (expected) requireIntegrity(equal(reps, expected), 'unequal condition samples');
      else expected = reps;
    }
  }
  const retry = experiment.retry_policy;
  requireIntegrity(
    retry.selection !== 'single_attempt' || retry.max_attempts_per_slot === 1,
    'single-attempt policy mismatch',
  );
  requireIntegrity(
    experiment.budget.cost_limit_kind !== 'fixture_zero' ||
      (experiment.conditions.every((c) => c.mode === 'fixture') &&
        experiment.budget.max_total_cost === 0),
    'invalid zero-cost fixture claim',
  );
}

function webURL(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('INTEGRITY: invalid evidence URL');
  }
  requireIntegrity(
    (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password,
    'unsafe evidence URL',
  );
  return url.href;
}
export function isCompleteCapture(observation: Observation): boolean {
  return (
    observation.status === 'valid_answer' ||
    observation.status === 'valid_no_feature' ||
    (observation.status === 'task_budget_exhausted' && observation.capture_complete)
  );
}
const technical: Partial<Record<Observation['status'], true>> = {
  provider_error: true,
  capture_error: true,
  runner_error: true,
};

/** Pure structural/semantic validation. Disk identity additionally requires verifyBundle. */
export function validateBundleRecords(bundle: Bundle): void {
  validateRecord('project', bundle.project);
  validateExperiment(bundle.experiment, bundle.cases);
  const exp = bundle.experiment;
  const successor = bundle.successor;
  if (successor !== undefined) validateSuccessor(successor, exp.grader);
  const grader = successor?.grader ?? exp.grader;
  requireIntegrity(bundle.project.project_id === exp.project_id, 'project mismatch');
  const cases = index(bundle.cases, (c) => c.case_id, 'case');
  const conditions = index(exp.conditions, (c) => c.condition_id, 'condition');
  const slots = index(exp.slots, (s) => s.slot_id, 'slot');
  for (const s of bundle.sources) validateRecord('source_receipt', s);
  for (const a of bundle.artifacts) validateRecord('artifact_receipt', a);
  for (const r of bundle.recipes) validateRecord('recipe', r);
  for (const o of bundle.observations) validateRecord('observation', o);
  for (const d of bundle.dispositions) validateRecord('slot_disposition', d);
  for (const j of bundle.judgements) validateRecord('judgement', j);
  for (const o of bundle.outcomes) validateRecord('outcome', o);
  const sources = index(bundle.sources, (s) => s.source_id, 'source');
  const artifacts = index(bundle.artifacts, (a) => a.artifact_id, 'artifact');
  const recipes = index(bundle.recipes, (r) => r.recipe_id, 'recipe');
  const observations = index(bundle.observations, (o) => o.observation_id, 'observation');
  const attempts = index(bundle.observations, (o) => o.attempt_id, 'attempt');
  const dispositions = index(bundle.dispositions, (d) => d.slot_id, 'disposition');
  const judgements = index(bundle.judgements, (j) => j.judgement_id, 'judgement');
  const outcomes = index(bundle.outcomes, (o) => o.outcome_id, 'outcome');
  const judgeReceipts = index(successor?.artifacts ?? [], (a) => a.artifact_id, 'judge receipt');
  distinct(
    [
      ...sources.keys(),
      ...artifacts.keys(),
      ...recipes.keys(),
      ...observations.keys(),
      ...judgeReceipts.keys(),
    ],
    'evidence identity',
  );
  const receiptExists = (ref: string) => sources.has(ref) || artifacts.has(ref);
  const evidenceExists = (ref: string) =>
    receiptExists(ref) || recipes.has(ref) || observations.has(ref);
  const judgementEvidence = (ref: string) => evidenceExists(ref) || judgeReceipts.has(ref);
  const usedReceipts = new Set<string>();
  const refs = (values: string[], exists: (id: string) => boolean) => {
    distinct(values, 'evidence reference');
    for (const ref of values) requireIntegrity(exists(ref), 'unresolved evidence reference');
  };
  const usage = (value: Usage) => {
    if (value.pricing_source_ref !== null)
      requireIntegrity(sources.has(value.pricing_source_ref), 'missing pricing source');
  };
  for (const source of sources.values()) {
    if (source.original_url !== null) webURL(source.original_url);
    if (source.capture_status === 'available')
      requireIntegrity(
        source.snapshot_path !== null &&
          source.snapshot_sha256 !== null &&
          source.captured_at !== null,
        'available source lacks snapshot',
      );
    else
      requireIntegrity(
        source.snapshot_path === null && source.snapshot_sha256 === null,
        'uncaptured source claims snapshot',
      );
  }
  for (const destination of bundle.project.destinations) {
    webURL(destination.url);
    if (destination.source_ref !== null)
      requireIntegrity(sources.has(destination.source_ref), 'destination source missing');
  }
  for (const assumption of bundle.project.assumptions)
    refs(assumption.evidence_refs, receiptExists);
  for (const intent of cases.values()) refs(intent.provenance.evidence_refs, receiptExists);
  refs(exp.budget.pricing_source_refs, (ref) => sources.has(ref));
  if (exp.budget.authorization_ref !== null)
    requireIntegrity(
      artifacts.get(exp.budget.authorization_ref)?.kind === 'authorization',
      'authorization receipt missing',
    );
  for (const recipe of recipes.values()) {
    requireIntegrity(recipe.project_id === exp.project_id, 'recipe project mismatch');
    requireIntegrity(
      recipe.mode !== 'live_write' || recipe.requires_authorization,
      'write recipe lacks authorization requirement',
    );
  }
  for (const spec of exp.outcome_specs)
    if (spec.recipe_id !== null)
      requireIntegrity(recipes.has(spec.recipe_id), 'outcome spec recipe missing');
  requireIntegrity(dispositions.size === slots.size, 'incomplete slot accounting');
  const runIds = new Set([
    ...bundle.observations.map((o) => o.run_id),
    ...bundle.dispositions.map((d) => d.run_id),
  ]);
  requireIntegrity(runIds.size === 1, 'mixed or missing run identity');
  requireIntegrity(observations.size <= exp.budget.max_total_attempts, 'attempt budget exceeded');
  const grouped = new Map<string, Observation[]>();
  for (const observation of observations.values()) {
    requireIntegrity(
      observation.experiment_id === exp.experiment_id,
      'observation experiment mismatch',
    );
    const slot = slots.get(observation.slot_id);
    requireIntegrity(slot, 'undeclared observation slot');
    const condition = conditions.get(slot.condition_id)!;
    requireIntegrity(observation.surface === condition.surface, 'surface identity mismatch');
    requireIntegrity(
      observation.is_synthetic === (condition.mode === 'fixture'),
      'synthetic surface mismatch',
    );
    requireIntegrity(
      Date.parse(observation.finished_at) >= Date.parse(observation.started_at),
      'reversed attempt timestamps',
    );
    requireIntegrity(
      observation.status !== 'valid_no_feature' || condition.lane === 'external_observation',
      'no-feature on controlled surface',
    );
    requireIntegrity(
      !technical[observation.status] || observation.error !== null,
      'technical failure lacks error',
    );
    requireIntegrity(
      !(observation.status === 'valid_answer' || observation.status === 'valid_no_feature') ||
        observation.error === null,
      'successful status has execution error',
    );
    refs(observation.receipt_refs, receiptExists);
    usage(observation.usage);
    if (observation.answer !== null) {
      requireIntegrity(
        observation.answer.sha256 === sha256(observation.answer.text),
        'answer byte digest mismatch',
      );
      for (const citation of observation.answer.citations) {
        const source = sources.get(citation.source_id);
        requireIntegrity(source, 'missing citation source');
        webURL(citation.url);
        if (source.original_url !== null)
          requireIntegrity(
            webURL(source.original_url) === webURL(citation.url),
            'citation source URL mismatch',
          );
        const text = observation.answer.text;
        const limit =
          citation.offset_unit === 'utf8_byte'
            ? Buffer.byteLength(text)
            : citation.offset_unit === 'utf16_codeunit'
              ? text.length
              : [...text].length;
        requireIntegrity(
          citation.span_start >= 0 &&
            citation.span_end > citation.span_start &&
            citation.span_end <= limit,
          'citation span outside answer',
        );
        if (citation.offset_unit === 'utf8_byte') {
          const bytes = Buffer.from(text);
          const boundary = (n: number) => n === bytes.length || (bytes[n]! & 0xc0) !== 0x80;
          requireIntegrity(
            boundary(citation.span_start) && boundary(citation.span_end),
            'citation splits UTF-8 character',
          );
        } else if (citation.offset_unit === 'utf16_codeunit') {
          const boundary = (n: number) =>
            n === text.length || !(text.charCodeAt(n) >= 0xdc00 && text.charCodeAt(n) <= 0xdfff);
          requireIntegrity(
            boundary(citation.span_start) && boundary(citation.span_end),
            'citation splits surrogate pair',
          );
        }
      }
    }
    const list = grouped.get(observation.slot_id) ?? [];
    list.push(observation);
    grouped.set(observation.slot_id, list);
  }
  const selected = new Set<string>();
  for (const disposition of dispositions.values()) {
    requireIntegrity(
      slots.has(disposition.slot_id) && disposition.experiment_id === exp.experiment_id,
      'undeclared disposition',
    );
    distinct(disposition.attempt_ids, 'disposition attempt');
    const list = (grouped.get(disposition.slot_id) ?? []).sort(
      (a, b) => a.attempt_index - b.attempt_index,
    );
    requireIntegrity(list.length <= exp.retry_policy.max_attempts_per_slot, 'retry limit exceeded');
    requireIntegrity(
      equal(
        disposition.attempt_ids,
        list.map((o) => o.attempt_id),
      ),
      'missing or misordered attempt references',
    );
    for (let i = 0; i < list.length; i++) {
      const observation = list[i]!;
      requireIntegrity(observation.attempt_index === i + 1, 'noncontiguous attempt indexes');
      requireIntegrity(
        Date.parse(disposition.closed_at) >= Date.parse(observation.finished_at),
        'slot closed before attempt',
      );
      if (i > 0) {
        const previous = list[i - 1]!;
        requireIntegrity(
          exp.retry_policy.selection === 'first_technically_valid' && technical[previous.status],
          'retry of nontechnical result',
        );
        requireIntegrity(
          Date.parse(observation.started_at) >= Date.parse(previous.finished_at),
          'overlapping slot attempts',
        );
      }
    }
    if (!list.length)
      requireIntegrity(
        disposition.selected_observation_id === null &&
          (disposition.status === 'canceled' || disposition.status === 'skipped_budget'),
        'fabricated undispatched result',
      );
    else {
      const choice = list.find((o) => !technical[o.status]) ?? list[list.length - 1]!;
      requireIntegrity(
        disposition.selected_observation_id === choice.observation_id &&
          disposition.status === choice.status,
        'attempt selection policy mismatch',
      );
      selected.add(choice.observation_id);
    }
  }
  requireIntegrity(attempts.size === bundle.observations.length, 'attempt accounting mismatch');
  const gradeSet = bundle.gradeSet;
  requireIntegrity(gradeSet, 'missing grade set');
  validateRecord('grade_set', gradeSet);
  requireIntegrity(gradeSet.state === 'complete', 'partial grade set');
  requireIntegrity(
    gradeSet.experiment_id === exp.experiment_id && runIds.has(gradeSet.run_id),
    'grade set identity mismatch',
  );
  requireIntegrity(
    gradeSet.rubric_id === exp.grader.rubric_id &&
      gradeSet.rubric_digest === exp.grader.rubric_digest,
    'grade set rubric mismatch',
  );
  requireIntegrity(
    gradeSet.parent_grade_set_id !== gradeSet.grade_set_id,
    'self-referencing grade lineage',
  );
  requireIntegrity(
    equal(Object.keys(gradeSet.selected_judgements).sort(), [...selected].sort()),
    'selected judgement coverage',
  );
  distinct(Object.values(gradeSet.selected_judgements), 'selected judgement');
  for (const [observationId, judgementId] of Object.entries(gradeSet.selected_judgements))
    requireIntegrity(
      judgements.get(judgementId)?.observation_id === observationId,
      'missing or mismatched selected judgement',
    );
  for (const judgement of judgements.values()) {
    const observation = observations.get(judgement.observation_id);
    requireIntegrity(observation, 'orphan judgement');
    requireIntegrity(
      judgement.input_digest === digest(observation),
      'judgement input digest mismatch',
    );
    requireIntegrity(
      judgement.rubric_id === exp.grader.rubric_id &&
        judgement.rubric_digest === exp.grader.rubric_digest,
      'judgement rubric mismatch',
    );
    if (successor)
      // A successor grader judges every complete answer; other rows keep deterministic labels.
      requireIntegrity(
        judgement.kind === (judgeable(observation) ? 'model' : 'deterministic'),
        'successor grader mode mismatch',
      );
    else {
      const abstention =
        judgement.kind === 'deterministic' &&
        (technical[observation.status] || observation.status === 'canceled');
      requireIntegrity(judgement.kind === exp.grader.mode || abstention, 'grader mode mismatch');
    }
    requireIntegrity(
      judgement.is_synthetic === observation.is_synthetic,
      'judgement provenance mismatch',
    );
    requireIntegrity(
      judgement.kind !== 'fixture_annotation' || judgement.is_synthetic,
      'live fixture annotation',
    );
    usage(judgement.usage);
    if (judgement.kind === 'model') {
      requireIntegrity(
        judgement.judge && judgement.calibration_version !== null,
        'missing semantic judge identity',
      );
      requireIntegrity(
        judgement.judge.configuration_digest === grader.configuration_digest &&
          judgement.judge.provider === grader.provider &&
          judgement.judge.model === grader.model,
        'semantic judge configuration mismatch',
      );
      if (successor) {
        const receipts = new Set(
          Object.values(judgement.dimensions).flatMap((d) =>
            d.evidence_refs.filter((ref) => judgeReceipts.has(ref)),
          ),
        );
        requireIntegrity(receipts.size === 1, 'semantic response receipt missing');
        const [receipt] = receipts;
        requireIntegrity(!usedReceipts.has(receipt!), 'shared judge receipt');
        usedReceipts.add(receipt!);
        requireIntegrity(
          judgeReceipts.get(receipt!)!.is_synthetic === judgement.is_synthetic,
          'judge receipt provenance mismatch',
        );
        requireIntegrity(
          judgement.calibration_version === successor.calibration_version,
          'successor calibration mismatch',
        );
      } else
        requireIntegrity(
          Object.values(judgement.dimensions).some((d) =>
            d.evidence_refs.some((ref) => artifacts.has(ref)),
          ),
          'semantic response receipt missing',
        );
    } else requireIntegrity(judgement.judge === null, 'unexpected model judge identity');
    for (const dimension of DIMENSIONS) {
      const value = judgement.dimensions[dimension];
      refs(value.evidence_refs, judgementEvidence);
      if (judgement.kind !== 'model')
        requireIntegrity(
          value.evidence_refs.every((ref) => !judgeReceipts.has(ref)),
          'deterministic judgement cites judge receipt',
        );
      requireIntegrity(
        (value.verdict !== 'pass' && value.verdict !== 'fail') || value.evidence_refs.length > 0,
        'unsupported conclusive judgement',
      );
      for (const ref of value.evidence_refs)
        if (observations.has(ref))
          requireIntegrity(ref === observation.observation_id, 'cross-observation evidence');
      if (
        bundle.project.entity === null &&
        dimension.startsWith('entity_') &&
        !technical[observation.status] &&
        observation.status !== 'canceled'
      )
        requireIntegrity(value.verdict === 'not_applicable', 'brandless entity judgement');
      if (technical[observation.status] || observation.status === 'canceled')
        requireIntegrity(
          value.verdict === 'inconclusive' || value.verdict === 'not_applicable',
          'scoring technical failure',
        );
      if (observation.status === 'task_budget_exhausted' && dimension === 'user_task_satisfied')
        requireIntegrity(value.verdict === 'fail', 'budget exhaustion is completion failure');
    }
  }
  if (successor) {
    requireIntegrity(usedReceipts.size === judgeReceipts.size, 'orphan judge receipt');
    requireIntegrity(
      usedReceipts.size <= successor.max_judge_calls,
      'successor judge call authorization exceeded',
    );
  }
  const correctionTargets = new Set<string>();
  const eventKeys = new Map<string, string>();
  const dedupeKeys = new Map<string, string>();
  for (const outcome of outcomes.values()) {
    requireIntegrity(outcome.project_id === exp.project_id, 'outcome project mismatch');
    refs(outcome.evidence_refs, evidenceExists);
    if (outcome.recipe_id !== null)
      requireIntegrity(recipes.has(outcome.recipe_id), 'outcome recipe missing');
    if (outcome.intent_family_id !== null)
      requireIntegrity(
        bundle.cases.some((c) => c.family_id === outcome.intent_family_id),
        'outcome family missing',
      );
    if (outcome.condition_id !== null)
      requireIntegrity(conditions.has(outcome.condition_id), 'outcome condition missing');
    if (outcome.variant_id !== null)
      requireIntegrity(
        bundle.cases.some((c) => c.variant_id === outcome.variant_id),
        'outcome variant missing',
      );
    requireIntegrity(
      exp.outcome_specs.some(
        (s) =>
          s.outcome_type === outcome.outcome_type &&
          s.predicate_id === outcome.predicate_id &&
          s.predicate_version === outcome.predicate_version &&
          s.recipe_id === outcome.recipe_id &&
          s.witness === outcome.evidence_kind,
      ),
      'outcome predicate not declared',
    );
    requireIntegrity(
      outcome.attribution === 'unknown' || outcome.attribution_basis !== null,
      'missing attribution basis',
    );
    if (outcome.evidence_kind === 'unobserved')
      requireIntegrity(
        outcome.result === 'unknown' && outcome.evidence_refs.length === 0,
        'unobserved success claim',
      );
    if (outcome.result === 'succeeded')
      requireIntegrity(
        outcome.evidence_refs.length > 0 &&
          outcome.event_id !== null &&
          outcome.dedupe_key !== null,
        'success lacks event witness',
      );
    if (outcome.supersedes_outcome_id !== null) {
      const previous = outcomes.get(outcome.supersedes_outcome_id);
      requireIntegrity(
        previous &&
          previous.outcome_id !== outcome.outcome_id &&
          outcome.correction_reason !== null,
        'invalid correction lineage',
      );
      requireIntegrity(!correctionTargets.has(previous.outcome_id), 'forked correction lineage');
      correctionTargets.add(previous.outcome_id);
      requireIntegrity(
        previous.event_id === outcome.event_id && previous.dedupe_key === outcome.dedupe_key,
        'correction changed event identity',
      );
    } else
      requireIntegrity(outcome.correction_reason === null, 'correction reason without predecessor');
  }
  for (const outcome of outcomes.values()) {
    const ancestry = new Set<string>();
    let cursor: Outcome | undefined = outcome;
    while (cursor) {
      requireIntegrity(!ancestry.has(cursor.outcome_id), 'cyclic correction lineage');
      ancestry.add(cursor.outcome_id);
      cursor =
        cursor.supersedes_outcome_id === null
          ? undefined
          : outcomes.get(cursor.supersedes_outcome_id);
    }
    if (correctionTargets.has(outcome.outcome_id)) continue;
    for (const [key, keys] of [
      [outcome.event_id, eventKeys],
      [outcome.dedupe_key, dedupeKeys],
    ] as const) {
      if (key !== null) {
        requireIntegrity(!keys.has(key), 'duplicate outcome event');
        keys.set(key, outcome.outcome_id);
      }
    }
  }
}

/** Confines every receipt to a regular non-symlink file beneath root. Never follows URL/path aliases. */
async function openEvidence(root: string, path: string) {
  requireIntegrity(
    path.length > 0 &&
      !isAbsolute(path) &&
      !path.includes('\\') &&
      !path.includes('\0') &&
      !/^[A-Za-z]:/.test(path),
    'unsafe evidence path',
  );
  const parts = path.split('/');
  requireIntegrity(
    parts.every((p) => p !== '' && p !== '.' && p !== '..'),
    'unsafe evidence path',
  );
  const target = resolve(root, path);
  const rel = relative(root, target);
  requireIntegrity(
    rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel),
    'evidence outside root',
  );
  let current = root;
  for (const part of parts) {
    current = resolve(current, part);
    requireIntegrity(!(await lstat(current)).isSymbolicLink(), 'symlink evidence path');
  }
  requireIntegrity((await realpath(target)) === target, 'evidence path alias');
  const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    requireIntegrity(stat.isFile(), 'non-file evidence');
    // Bind the opened inode, not only a pathname checked before open. Linux fd links
    // close the ancestor-symlink race; other hosts additionally compare inode identity.
    if (process.platform === 'linux')
      requireIntegrity(
        (await realpath(`/proc/self/fd/${handle.fd}`)) === target,
        'opened evidence path changed',
      );
    const currentStat = await lstat(target);
    requireIntegrity(
      !currentStat.isSymbolicLink() &&
        currentStat.dev === stat.dev &&
        currentStat.ino === stat.ino &&
        (await realpath(target)) === target,
      'opened evidence identity changed',
    );
    requireIntegrity(stat.size <= 128 * 1024 * 1024, 'receipt file byte limit');
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}
async function verifyFile(
  root: string,
  path: string,
  expected: string,
  capture = false,
): Promise<Uint8Array | null> {
  const handle = await openEvidence(root, path);
  try {
    if (capture) {
      requireIntegrity((await handle.stat()).size <= JSON_LIMITS.bytes, 'input byte limit');
      const bytes = await handle.readFile();
      requireIntegrity(sha256(bytes) === expected, 'file byte digest mismatch');
      return bytes;
    }
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let total = 0;
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      total += bytesRead;
      requireIntegrity(total <= 128 * 1024 * 1024, 'receipt file byte limit');
      hash.update(buffer.subarray(0, bytesRead));
    }
    requireIntegrity(hash.digest('hex') === expected, 'file byte digest mismatch');
    return null;
  } finally {
    await handle.close();
  }
}
function jsonLines(bytes: Uint8Array): unknown[] {
  const text = new TextDecoder('utf-8', {
    fatal: true,
    ignoreBOM: true,
  }).decode(bytes);
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines.map((line) => parseJSON(line));
}
function recordRows<K extends keyof RecordMap>(kind: K, value: unknown): RecordMap[K][] {
  requireIntegrity(Array.isArray(value), 'record list must be an array');
  return value.map((row) => validateRecord(kind, row));
}
function failedEnvelope(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    record.success === false ||
    record.isError === true ||
    failedEnvelope(record.structuredContent) ||
    failedEnvelope(record.result)
  );
}

/**
 * Complete report gate. The journal/controller separately authenticates run seals and dispatch history.
 * A successor grade set's receipts are verified beneath their own `successorRoot`, never the base run.
 */
export async function verifyBundle(
  bundle: Bundle,
  root: string,
  successorRoot?: string,
): Promise<void> {
  validateBundleRecords(bundle);
  requireIntegrity(
    (bundle.successor === undefined) === (successorRoot === undefined),
    'successor evidence root mismatch',
  );
  const canonicalRoot = await realpath(root);
  const inputs = new Map<string, Uint8Array>();
  for (const [path, expected] of Object.entries(bundle.experiment.input_digests)) {
    const capture = [
      'project.json',
      'intents.jsonl',
      'sources.jsonl',
      'artifacts.jsonl',
      'capabilities.jsonl',
      'recipes.json',
      'rubric.json',
    ].includes(path);
    const bytes = await verifyFile(canonicalRoot, path, expected, capture);
    if (bytes) inputs.set(path, bytes);
  }
  const input = (path: string): Uint8Array => {
    const bytes = inputs.get(path);
    requireIntegrity(bytes, 'missing required frozen input');
    return bytes;
  };
  requireIntegrity(
    equal(validateRecord('project', parseJSON(input('project.json'))), bundle.project),
    'frozen project changed',
  );
  requireIntegrity(
    equal(recordRows('intent_case', jsonLines(input('intents.jsonl'))), bundle.cases),
    'frozen cases changed',
  );
  requireIntegrity(
    equal(recordRows('recipe', parseJSON(input('recipes.json'))), bundle.recipes),
    'frozen recipes changed',
  );
  requireIntegrity(
    digest(parseJSON(input('rubric.json'))) === bundle.experiment.grader.rubric_digest,
    'rubric semantic digest mismatch',
  );
  const frozenSources = recordRows('source_receipt', jsonLines(input('sources.jsonl')));
  const frozenArtifacts = recordRows('artifact_receipt', jsonLines(input('artifacts.jsonl')));
  const sources = index(bundle.sources, (s) => s.source_id, 'source');
  const artifacts = index(bundle.artifacts, (a) => a.artifact_id, 'artifact');
  index(frozenSources, (s) => s.source_id, 'frozen source');
  index(frozenArtifacts, (a) => a.artifact_id, 'frozen artifact');
  for (const source of frozenSources) {
    requireIntegrity(equal(source, sources.get(source.source_id) ?? null), 'frozen source changed');
    if (source.snapshot_path !== null)
      requireIntegrity(
        bundle.experiment.input_digests[source.snapshot_path] === source.snapshot_sha256,
        'source not frozen',
      );
  }
  for (const artifact of frozenArtifacts) {
    requireIntegrity(
      equal(artifact, artifacts.get(artifact.artifact_id) ?? null),
      'frozen artifact changed',
    );
    requireIntegrity(
      bundle.experiment.input_digests[artifact.path] === artifact.sha256,
      'artifact not frozen',
    );
  }
  const capabilities = recordRows('capability', jsonLines(input('capabilities.jsonl')));
  const capabilityMap = index(capabilities, (c) => c.capability_id, 'capability');
  for (const cap of capabilities) {
    requireIntegrity(
      cap.project_id === bundle.project.project_id &&
        cap.entity_id === (bundle.project.entity?.entity_id ?? null),
      'capability project or entity mismatch',
    );
    distinct(cap.source_refs, 'capability source');
    for (const ref of cap.source_refs)
      requireIntegrity(sources.has(ref), 'missing capability source');
    if (cap.valid_from && cap.valid_until)
      requireIntegrity(
        Date.parse(cap.valid_until) >= Date.parse(cap.valid_from),
        'reversed capability validity',
      );
    if (cap.evidence_status === 'evidenced')
      requireIntegrity(
        cap.source_refs.some((ref) => sources.get(ref)?.capture_status === 'available'),
        'evidenced capability lacks captured source',
      );
  }
  for (const row of [...bundle.cases, ...bundle.recipes])
    for (const ref of row.capability_refs)
      requireIntegrity(capabilityMap.has(ref), 'missing capability reference');
  const files = new Map<string, string>();
  const artifactBodies = new Map<string, unknown>();
  for (const source of bundle.sources)
    if (source.snapshot_path !== null && source.snapshot_sha256 !== null) {
      const existing = files.get(source.snapshot_path);
      requireIntegrity(
        existing === undefined || existing === source.snapshot_sha256,
        'conflicting file receipts',
      );
      if (!existing) await verifyFile(canonicalRoot, source.snapshot_path, source.snapshot_sha256);
      files.set(source.snapshot_path, source.snapshot_sha256);
    }
  for (const artifact of bundle.artifacts) {
    const existing = files.get(artifact.path);
    requireIntegrity(
      existing === undefined || existing === artifact.sha256,
      'conflicting file receipts',
    );
    const json = artifact.media_type.split(';')[0] === 'application/json';
    const bytes = await verifyFile(canonicalRoot, artifact.path, artifact.sha256, json);
    if (json && bytes) artifactBodies.set(artifact.artifact_id, parseJSON(bytes));
    files.set(artifact.path, artifact.sha256);
  }
  for (const outcome of bundle.outcomes)
    if (outcome.result === 'succeeded')
      for (const ref of outcome.evidence_refs)
        requireIntegrity(
          !failedEnvelope(artifactBodies.get(ref)),
          'failed result envelope counted as success',
        );
  for (const judgement of bundle.judgements)
    if (judgement.dimensions.recipe_completed.verdict === 'pass')
      for (const ref of judgement.dimensions.recipe_completed.evidence_refs)
        requireIntegrity(
          !failedEnvelope(artifactBodies.get(ref)),
          'failed recipe envelope counted as success',
        );
  const successor = bundle.successor;
  if (!successor || successorRoot === undefined) return;
  const judgeRoot = await realpath(successorRoot);
  const receipts = new Map<string, unknown>();
  for (const artifact of successor.artifacts)
    receipts.set(
      artifact.artifact_id,
      parseJSON((await verifyFile(judgeRoot, artifact.path, artifact.sha256, true))!),
    );
  // Each receipt must be the exact request/response record of the judgement that cites it.
  for (const judgement of bundle.judgements) {
    if (judgement.kind !== 'model') continue;
    const ref = Object.values(judgement.dimensions)
      .flatMap((d) => d.evidence_refs)
      .find((id) => receipts.has(id))!;
    const body = receipts.get(ref);
    requireIntegrity(
      body && typeof body === 'object' && !Array.isArray(body),
      'judge receipt mismatch',
    );
    const receipt = body as Record<string, unknown>;
    const request = receipt.request as Record<string, unknown> | null | undefined;
    requireIntegrity(
      receipt.version === 'intent-lab-semantic-receipt-v1' &&
        receipt.judgement_id === judgement.judgement_id &&
        receipt.provider === successor.grader.provider &&
        receipt.model === successor.grader.model &&
        receipt.configuration_digest === successor.grader.configuration_digest &&
        receipt.rubric_digest === successor.grader.rubric_digest &&
        receipt.calibration_version === successor.calibration_version &&
        receipt.calibration_status === successor.calibration_status &&
        request !== null &&
        typeof request === 'object' &&
        request.observation_id === judgement.observation_id &&
        receipt.request_digest === digest(request) &&
        equal(receipt.usage, judgement.usage),
      'judge receipt mismatch',
    );
  }
}
