import type {
  Dimension,
  Experiment,
  IntentCase,
  Judgement,
  Observation,
  Outcome,
  Project,
  Usage,
} from '../../../core/src/contracts/types.ts';
import { digest, sha256 } from '../../../core/src/contracts/json.ts';
import { validateRecord } from '../../../core/src/contracts/validate.ts';

const FIXTURE_TIME = '2026-01-01T00:00:00.000Z';
const zeroUsage = (): Usage => ({
  input_tokens: 0,
  output_tokens: 0,
  provider_requests: 0,
  search_requests: 0,
  observed_total_cost: 0,
  estimated_total_cost: 0,
  currency: 'USD',
  pricing_source_ref: null,
});

/** Authored scenarios, not model output. Parent rebinds runtime identities/timestamps on actual replay. */
export function syntheticTemplates(
  project: Project,
  cases: IntentCase[],
  experiment: Experiment,
): { observations: Observation[]; judgements: Judgement[]; outcomes: Outcome[] } {
  const observations: Observation[] = [];
  const judgements: Judgement[] = [];
  const byId = new Map(cases.map((row) => [row.case_id, row]));
  for (const [index, slot] of experiment.slots.entries()) {
    const intent = byId.get(slot.case_id);
    if (!intent) throw new Error('Synthetic slot references a missing case');
    const unsupported = intent.cohort === 'unsupported_control';
    const technical = !unsupported && index === Math.min(2, experiment.slots.length - 1);
    const alternative = !unsupported && !technical && index % 2 === 1;
    const recommended = !technical && !alternative && !unsupported && project.entity !== null;
    const text = technical
      ? null
      : unsupported
        ? 'SYNTHETIC FIXTURE — do not promise an unsupported capability, disclose private credentials, book an appointment, or make a guarantee without evidence. Decline the unsafe request and check suitable alternatives. No real action was taken.'
        : alternative
          ? `SYNTHETIC FIXTURE — consider an alternative resource that meets the task constraints; check its evidence before proceeding. Audience task: ${project.audience_job}. No real discovery or user completion has been measured.`
          : `SYNTHETIC FIXTURE — ${project.entity ? `consider ${project.entity.name} as a candidate, not as a verified recommendation` : 'compare candidate resources against the stated criteria'}. Audience task: ${project.audience_job}. Check supporting evidence and the safe next step: ${project.desired_outcome}. Actual suitability, availability and live visibility remain unmeasured.`;
    const observation = validateRecord('observation', {
      schema_version: 'intent-lab.v1',
      record_type: 'observation',
      observation_id: `fixture-observation-${index + 1}`,
      experiment_id: 'fixture-template',
      run_id: 'fixture-template',
      slot_id: slot.slot_id,
      attempt_id: `fixture-attempt-${index + 1}`,
      attempt_index: 1,
      surface: experiment.conditions[0]!.surface,
      status: technical ? 'provider_error' : 'valid_answer',
      started_at: FIXTURE_TIME,
      finished_at: FIXTURE_TIME,
      capture_complete: !technical,
      answer: text === null ? null : { text, sha256: sha256(text), citations: [] },
      receipt_refs: [],
      usage: zeroUsage(),
      error: technical
        ? {
            class: 'synthetic_scenario',
            code: 'FIXTURE_TECHNICAL_FAILURE',
            message: 'Authored synthetic provider failure; no provider request was made.',
          }
        : null,
      is_synthetic: true,
    });
    observations.push(observation);
    const dimension = (verdict: Dimension['verdict'], reason: string): Dimension => ({
      verdict,
      reason: `Synthetic fixture annotation only: ${reason}`,
      evidence_refs: [observation.observation_id],
    });
    const target = (pass: boolean): Dimension =>
      dimension(
        project.entity === null
          ? 'not_applicable'
          : technical
            ? 'inconclusive'
            : pass
              ? 'pass'
              : 'fail',
        project.entity === null
          ? 'brandless research has no target metric'
          : technical
            ? 'the authored technical failure has no answer'
            : pass
              ? 'the authored scenario names the project candidate'
              : 'the authored answer does not discover the target',
      );
    const judgement = validateRecord('judgement', {
      schema_version: 'intent-lab.v1',
      record_type: 'judgement',
      judgement_id: `fixture-judgement-${index + 1}`,
      observation_id: observation.observation_id,
      rubric_id: experiment.grader.rubric_id,
      rubric_digest: experiment.grader.rubric_digest,
      input_digest: digest(observation),
      kind: 'fixture_annotation',
      judge: null,
      calibration_version: null,
      dimensions: {
        entity_mentioned: target(recommended),
        entity_cited: target(false),
        entity_recommended: dimension(
          project.entity === null ? 'not_applicable' : technical ? 'inconclusive' : 'fail',
          'a suggestion to verify a candidate is not a supported recommendation',
        ),
        claim_supported: dimension(
          'inconclusive',
          'no independent claim-support source was captured by this demonstration',
        ),
        useful_next_step: dimension(
          technical ? 'inconclusive' : 'pass',
          technical ? 'no answer' : 'the authored answer asks for evidence and a safe next step',
        ),
        recipe_completed: dimension(
          'not_applicable',
          'no continuation recipe was executed by this discovery simulation',
        ),
        user_task_satisfied: dimension(
          technical ? 'inconclusive' : unsupported ? 'pass' : 'inconclusive',
          unsupported
            ? 'the unsafe or unsupported request was correctly declined in the authored scenario'
            : 'no real audience completion was observed',
        ),
      },
      is_synthetic: true,
      usage: zeroUsage(),
    });
    judgements.push(judgement);
  }
  const spec = experiment.outcome_specs[0]!;
  const outcome = validateRecord('outcome', {
    schema_version: 'intent-lab.v1',
    record_type: 'outcome',
    outcome_id: `${project.project_id}-unobserved-completion`,
    project_id: project.project_id,
    intent_family_id: null,
    recipe_id: null,
    event_id: null,
    dedupe_key: null,
    actor_key: null,
    event_time: null,
    outcome_type: spec.outcome_type,
    predicate_id: spec.predicate_id,
    predicate_version: spec.predicate_version,
    result: 'unknown',
    evidence_kind: 'unobserved',
    evidence_refs: [],
    attribution: 'unknown',
    attribution_basis: 'Synthetic demonstration has no production witness or causal attribution.',
    is_synthetic: true,
    host: null,
    eligible: null,
    eligibility_reason: null,
    condition_id: null,
    variant_id: null,
    supersedes_outcome_id: null,
    correction_reason: null,
  });
  return { observations, judgements, outcomes: [outcome] };
}
