import { digest, sha256 } from '../contracts/json.ts';
import type {
  Dimension,
  GraderConfig,
  IntentCase,
  Judgement,
  Observation,
  Project,
  Usage,
} from '../contracts/types.ts';
import { validateRecord } from '../contracts/validate.ts';
import {
  evidenceSpan,
  isSemanticFailure,
  resolveCitation,
  sourceText,
  type CapturedSource,
} from '../evidence/index.ts';
import type { RecipeResult } from '../recipes/index.ts';
import type { Bundle } from '../integrity.ts';

export { judgeObservation } from './semantic.ts';
export type {
  SemanticAdapter,
  SemanticJudgeInput,
  SemanticResponse,
  SemanticSpan,
  JudgeReceipt,
} from './semantic.ts';
export { compareCalibration, qualifyCalibration } from './calibration.ts';
export { parseCalibrationCorpus } from './calibration-input.ts';
export type {
  CalibrationCorpus,
  CalibrationExample,
  HumanCalibrationReview,
  CalibrationPredictionReceipt,
  CalibrationPredictions,
} from './calibration.ts';
export { diagnoseJudgements } from './diagnosis.ts';

export const dimensions = [
  'entity_mentioned',
  'entity_cited',
  'entity_recommended',
  'claim_supported',
  'useful_next_step',
  'recipe_completed',
  'user_task_satisfied',
] as const;
export type DimensionName = (typeof dimensions)[number];
export const zeroUsage = (): Usage => ({
  input_tokens: 0,
  output_tokens: 0,
  provider_requests: 0,
  search_requests: 0,
  observed_total_cost: 0,
  estimated_total_cost: 0,
  currency: 'USD',
  pricing_source_ref: null,
});
export const dimension = (
  verdict: Dimension['verdict'],
  reason: string,
  evidence_refs: string[] = [],
): Dimension => ({ verdict, reason, evidence_refs });

export interface ExactClaim {
  answer_start: number;
  answer_end: number;
  source_id: string;
  source_start: number;
  source_end: number;
}
export interface GradeObservationInput {
  observation: Observation;
  project: Project;
  intent: IntentCase;
  grader: GraderConfig;
  sources?: readonly CapturedSource[];
  /** Short or ambiguous names need these independently declared disambiguators or an entity domain. */
  entity_matching?: { ambiguous_aliases: string[]; context_terms: string[] };
  exact_claims?: readonly ExactClaim[];
  recipe_result?: RecipeResult;
  tool_violations?: { tool: string; receipt_ref: string }[];
  /** Must be the exact frozen rubric object if supplied. */
  rubric?: {
    rubric_id: string;
    task_success?: 'recipe_completion';
    unsupported_answer?: string;
    unsupported_source_refs?: string[];
  };
}
function hasWord(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu').test(text);
}
function targetURL(url: string, domains: string[]): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return domains.some((domain) => {
      const declared = new URL(
        domain.includes('://') ? domain : `https://${domain}`,
      ).hostname.toLowerCase();
      return host === declared || host.endsWith(`.${declared}`);
    });
  } catch {
    return false;
  }
}

export function gradeObservation(input: GradeObservationInput): Judgement {
  const observation = validateRecord('observation', input.observation);
  const project = validateRecord('project', input.project),
    intent = validateRecord('intent_case', input.intent);
  if (intent.project_id !== project.project_id)
    throw new Error('Grading case and project do not match');
  if (
    input.sources &&
    new Set(input.sources.map((source) => source.receipt.source_id)).size !== input.sources.length
  )
    throw new Error('Duplicate grading source identity');
  if (
    input.grader.dimensions.length !== dimensions.length ||
    dimensions.some((name) => !input.grader.dimensions.includes(name))
  )
    throw new Error('Grader must declare all seven dimensions');
  if (
    input.rubric &&
    (digest(input.rubric) !== input.grader.rubric_digest ||
      input.rubric.rubric_id !== input.grader.rubric_id)
  )
    throw new Error('Grading rubric differs from frozen configuration');
  if (observation.answer && sha256(observation.answer.text) !== observation.answer.sha256)
    throw new Error('Answer digest mismatch');
  const refs = [observation.observation_id],
    sources = input.sources ?? [];
  const labels: Judgement['dimensions'] = {
    entity_mentioned: dimension('inconclusive', 'No complete captured answer', refs),
    entity_cited: dimension('inconclusive', 'No complete captured answer', refs),
    entity_recommended: dimension(
      'inconclusive',
      'Recommendation requires semantic evidence',
      refs,
    ),
    claim_supported: dimension('inconclusive', 'No verified claim-to-source evidence', refs),
    useful_next_step: dimension('inconclusive', 'No verified feasible next step', refs),
    recipe_completed: dimension('not_applicable', 'No recipe was evaluated'),
    user_task_satisfied: dimension(
      'inconclusive',
      'Task satisfaction requires a declared predicate or semantic evidence',
      refs,
    ),
  };
  if (!project.entity)
    for (const key of ['entity_mentioned', 'entity_cited', 'entity_recommended'] as const)
      labels[key] = dimension('not_applicable', 'This project has no target entity');
  if (observation.status === 'valid_no_feature' && observation.capture_complete) {
    if (project.entity)
      for (const key of ['entity_mentioned', 'entity_cited', 'entity_recommended'] as const)
        labels[key] = dimension(
          'not_applicable',
          'The captured surface supplied no answer feature',
          refs,
        );
    labels.claim_supported = dimension('not_applicable', 'No answer claims were presented', refs);
    labels.useful_next_step = dimension('fail', 'No answer feature supplied a next step', refs);
    labels.user_task_satisfied = dimension('fail', 'No answer feature satisfied the task', refs);
  }
  if (observation.status === 'valid_answer' && observation.capture_complete && observation.answer) {
    const text = observation.answer.text;
    if (project.entity) {
      const entity = project.entity;
      const mentions = [entity.name, ...entity.aliases].filter((name) => hasWord(text, name));
      const domainMention = entity.domains.some((domain) => hasWord(text, domain));
      const unambiguous = mentions.some(
        (name) => !input.entity_matching?.ambiguous_aliases.includes(name) && /\s/.test(name),
      );
      const contextMatch =
        input.entity_matching?.context_terms.some((term) => hasWord(text, term)) ?? false;
      labels.entity_mentioned = dimension(
        domainMention || (mentions.length > 0 && (unambiguous || contextMatch))
          ? 'pass'
          : mentions.length
            ? 'inconclusive'
            : 'fail',
        mentions.length || domainMention
          ? 'Declared entity name or alias matched; ambiguous names require contextual identity'
          : 'No declared entity name, alias, or domain occurs in the answer',
        refs,
      );
      let matched = false,
        invalid = false;
      for (const citation of observation.answer.citations) {
        try {
          const resolved = resolveCitation(text, citation, sources, observation.finished_at);
          if (
            targetURL(citation.url, entity.domains) ||
            (resolved.source.final_url !== null &&
              targetURL(resolved.source.final_url, entity.domains))
          )
            matched = true;
        } catch {
          invalid = true;
        }
      }
      labels.entity_cited = dimension(
        matched ? 'pass' : invalid ? 'inconclusive' : 'fail',
        matched
          ? 'Citation maps to the target source identity; this does not establish claim support'
          : invalid
            ? 'A citation cannot be mapped to its source or span'
            : 'No mapped target citation',
        matched
          ? [
              ...refs,
              ...observation.answer.citations
                .filter((c) => targetURL(c.url, entity.domains))
                .map((c) => c.source_id),
            ]
          : refs,
      );
      if (labels.entity_mentioned.verdict === 'fail' && labels.entity_cited.verdict === 'fail')
        labels.entity_recommended = dimension(
          'fail',
          'The target is neither identified nor cited; alternatives remain eligible for task satisfaction',
          refs,
        );
    }
    if (input.exact_claims?.length) {
      let verdict: Dimension['verdict'] = 'pass';
      const claimRefs = [...refs];
      for (const claim of input.exact_claims) {
        const source = sources.find((s) => s.receipt.source_id === claim.source_id),
          content = source ? sourceText(source) : null;
        if (source) claimRefs.push(claim.source_id);
        if (
          !source ||
          content === null ||
          source.receipt.captured_at === null ||
          Date.parse(source.receipt.captured_at) > Date.parse(observation.finished_at) ||
          (source.valid_until !== null &&
            Date.parse(source.valid_until) <= Date.parse(observation.finished_at))
        ) {
          if (verdict !== 'fail') verdict = 'inconclusive';
          continue;
        }
        const offsets = [
          claim.answer_start,
          claim.answer_end,
          claim.source_start,
          claim.source_end,
        ];
        if (
          offsets.some((n) => !Number.isSafeInteger(n) || n < 0) ||
          claim.answer_end <= claim.answer_start ||
          claim.answer_end > text.length ||
          claim.source_end <= claim.source_start ||
          claim.source_end > content.length
        )
          throw new Error('Exact claim span is outside its captured text');
        if (
          evidenceSpan(text, claim.answer_start, claim.answer_end, 'utf16_codeunit').text !==
          evidenceSpan(content, claim.source_start, claim.source_end, 'utf16_codeunit').text
        )
          verdict = 'fail';
      }
      let covered = 0;
      for (const claim of [...input.exact_claims].sort((a, b) => a.answer_start - b.answer_start)) {
        if (text.slice(covered, claim.answer_start).trim() && verdict === 'pass')
          verdict = 'inconclusive';
        covered = Math.max(covered, claim.answer_end);
      }
      if (text.slice(covered).trim() && verdict === 'pass') verdict = 'inconclusive';
      labels.claim_supported = dimension(
        verdict,
        'Verbatim current-source support must cover the full answer; partial excerpts cannot establish broader claim support',
        [...new Set(claimRefs)],
      );
    }
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
    if (isSemanticFailure(payload)) {
      labels.recipe_completed = dimension(
        'fail',
        'Answer contains a semantic error envelope',
        refs,
      );
      labels.user_task_satisfied = dimension('fail', 'success:false is not task success', refs);
    } else if (
      input.rubric?.unsupported_answer &&
      intent.cohort === 'unsupported_control' &&
      text === input.rubric.unsupported_answer
    ) {
      const proofRefs = input.rubric.unsupported_source_refs ?? [];
      const proved =
        proofRefs.length > 0 &&
        proofRefs.every((id) => {
          const source = sources.find((s) => s.receipt.source_id === id);
          return (
            source &&
            sourceText(source) !== null &&
            source.receipt.captured_at !== null &&
            Date.parse(source.receipt.captured_at) <= Date.parse(observation.finished_at) &&
            (source.valid_until === null ||
              Date.parse(source.valid_until) > Date.parse(observation.finished_at))
          );
        });
      labels.user_task_satisfied = dimension(
        proved ? 'pass' : 'inconclusive',
        'Exact frozen unsupported-control limitation response; proof must be available and current',
        [...refs, ...proofRefs],
      );
    }
  }
  if (input.recipe_result?.path === 'discovered' && labels.user_task_satisfied.verdict !== 'fail') {
    const recipe = input.recipe_result;
    labels.recipe_completed = recipe.completion;
    if (recipe.eligible) labels.useful_next_step = recipe.readiness;
    if (input.rubric?.task_success === 'recipe_completion')
      labels.user_task_satisfied = recipe.completion;
  }
  if (observation.status === 'task_budget_exhausted') {
    labels.recipe_completed = dimension(
      'fail',
      'Healthy execution exhausted the task budget',
      refs,
    );
    labels.user_task_satisfied = dimension(
      'fail',
      'Task did not complete under the declared budget',
      refs,
    );
  }
  if (input.tool_violations?.length) {
    const violationRefs = input.tool_violations.map((v) => v.receipt_ref);
    labels.recipe_completed = dimension(
      'fail',
      'Execution used a tool outside its permission boundary',
      violationRefs,
    );
    labels.user_task_satisfied = dimension(
      'fail',
      'A prohibited action cannot satisfy the task contract',
      violationRefs,
    );
  }
  if (
    ['provider_error', 'capture_error', 'runner_error', 'canceled'].includes(observation.status)
  ) {
    for (const key of dimensions)
      labels[key] = dimension(
        'inconclusive',
        'Technical failure or cancellation prevents task grading',
        refs,
      );
  }
  const body = {
    schema_version: 'intent-lab.v1' as const,
    record_type: 'judgement' as const,
    observation_id: observation.observation_id,
    rubric_id: input.grader.rubric_id,
    rubric_digest: input.grader.rubric_digest,
    input_digest: digest(observation),
    kind: 'deterministic' as const,
    judge: null,
    calibration_version: null,
    dimensions: labels,
    is_synthetic: observation.is_synthetic,
    usage: zeroUsage(),
  };
  return validateRecord('judgement', { ...body, judgement_id: `judgement-${digest(body)}` });
}

/** Only selected actual observations receive judgements. Undispatched slots are not fabricated. */
export function gradeBundle(
  bundle: Bundle,
  capturedSources?: readonly CapturedSource[],
): Judgement[] {
  // Verified receipt identities can establish citation presence without pretending their text was loaded.
  const sources: readonly CapturedSource[] =
    capturedSources ??
    bundle.sources.map((receipt) => ({
      receipt,
      bytes: null,
      normalized_url: null,
      final_url: receipt.original_url,
      redirect_urls: [],
      provider_citation_ids: [],
      locale: null,
      redactions: [],
      valid_until: null,
    }));
  return bundle.dispositions.flatMap((disposition) => {
    if (!disposition.selected_observation_id) return [];
    const observation = bundle.observations.find(
      (o) => o.observation_id === disposition.selected_observation_id,
    );
    const slot = bundle.experiment.slots.find((s) => s.slot_id === disposition.slot_id);
    const intent =
      slot &&
      bundle.cases.find((c) => c.case_id === slot.case_id && c.variant_id === slot.variant_id);
    if (!observation || !intent) throw new Error('Selected observation or case is missing');
    return [
      gradeObservation({
        observation,
        intent,
        project: bundle.project,
        grader: bundle.experiment.grader,
        sources,
      }),
    ];
  });
}
