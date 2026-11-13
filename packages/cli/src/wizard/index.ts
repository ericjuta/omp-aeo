import { basename, resolve } from 'node:path';
import type { JsonValue, WizardState } from '../../../core/src/contracts/types.ts';
import { canonicalJSON } from '../../../core/src/contracts/json.ts';
import { validateRecord } from '../../../core/src/contracts/validate.ts';
import { exists, readRecord } from '../io.ts';
import {
  compileProject,
  saveCompiledProject,
  type ProjectInputs,
  type WizardConfig,
} from '../project/index.ts';
import {
  assertNoSecrets,
  assertSlug,
  atomicText,
  jsonText,
  writableRoot,
} from '../project/safety.ts';

export type QuestionId = 'scope' | 'audience' | 'evidence' | 'outcome' | 'protocol';
export const QUESTIONS: readonly {
  id: QuestionId;
  text: string;
  fields: readonly string[];
  primary: string;
}[] = [
  {
    id: 'scope',
    text: 'What should people discover or understand, and why does that matter to you? A named project is optional; category research is welcome.',
    fields: ['operator_objective', 'name', 'entity', 'goal_mode', 'project_type', 'operator_role'],
    primary: 'operator_objective',
  },
  {
    id: 'audience',
    text: 'Who has the problem, and what are they trying to do before knowing any target name? Include important location or accessibility constraints.',
    fields: ['audience_job', 'audience', 'locale', 'geography', 'families', 'cases'],
    primary: 'audience_job',
  },
  {
    id: 'evidence',
    text: 'What makes a candidate suitable, and where can that be checked? A declaration or “I don’t know” is fine; a URL alone is not verified proof.',
    fields: ['evidence', 'sources', 'capabilities', 'artifacts', 'destinations'],
    primary: 'evidence',
  },
  {
    id: 'outcome',
    text: 'What useful next step would count? For example, checking documentation or finding a relevant contact route—not an unobserved booking or sale.',
    fields: ['desired_outcome', 'recipes'],
    primary: 'desired_outcome',
  },
  {
    id: 'protocol',
    text: 'Start with the no-key synthetic fixture (two repetitions), or an explicit quick smoke (one)? Live conditions need separately specified access and limits.',
    fields: ['condition', 'budget', 'quick', 'repetitions', 'rubric'],
    primary: 'quick',
  },
];
const CONFIG_KEYS = new Set([
  'slug',
  'name',
  'goal_mode',
  'project_type',
  'entity',
  'operator_objective',
  'audience_job',
  'audience',
  'locale',
  'geography',
  'desired_outcome',
  'assumptions',
  'data_provenance',
  'destinations',
  'operator_role',
  'families',
  'cases',
  'capabilities',
  'sources',
  'artifacts',
  'recipes',
  'rubric',
  'condition',
  'budget',
  'quick',
  'repetitions',
  'evidence',
]);

function object(value: unknown): value is Record<string, JsonValue> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  );
}
function configFrom(values: Record<string, JsonValue>, slug: string): WizardConfig {
  const input = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));
  // Null entity/geography/evidence are meaningful; null answers to string questions remain explicit checkpoint unknowns.
  for (const key of ['entity', 'geography', 'evidence'])
    if (values[key] === null) input[key] = null;
  if (typeof input.quick !== 'undefined' && typeof input.quick !== 'boolean')
    throw new Error('quick must be a boolean');
  if (
    typeof input.evidence !== 'undefined' &&
    input.evidence !== null &&
    typeof input.evidence !== 'string'
  )
    throw new Error('evidence must be a declaration string or null');
  if (
    input.families !== undefined &&
    (!Array.isArray(input.families) ||
      input.families.some(
        (row) =>
          !object(row) ||
          typeof row.id !== 'string' ||
          !Array.isArray(row.prompts) ||
          row.prompts.some((prompt) => typeof prompt !== 'string'),
      ))
  )
    throw new Error('families requires IDs and prompt arrays');
  // The convenience request is not another durable schema. Every projected record is validated by core below.
  const config = { ...input, slug } as WizardConfig;
  compileProject(config);
  return config;
}

function stateFor(
  projectId: string,
  values: Record<string, JsonValue>,
  answered: string[],
): WizardState {
  const answeredSet = new Set(answered);
  for (const question of QUESTIONS) {
    const decisive =
      question.id === 'evidence'
        ? ['evidence', 'sources', 'capabilities']
        : question.id === 'protocol'
          ? ['condition', 'quick', 'repetitions']
          : [question.primary];
    if (decisive.some((field) => Object.hasOwn(values, field))) answeredSet.add(question.id);
  }
  const next = QUESTIONS.find((question) => !answeredSet.has(question.id));
  const unknowns = Object.entries(values)
    .filter(([, value]) => value === null)
    .map(([field]) => field);
  const assumptions: WizardState['assumptions'] = Object.entries(values).map(([field, value]) => ({
    field,
    value,
    basis: value === null ? 'unknown' : 'operator_declared',
    evidence_refs: [],
  }));
  const state = validateRecord('wizard_state', {
    schema_version: 'intent-lab.v1',
    record_type: 'wizard_state',
    project_id: projectId,
    stage: next?.id ?? 'review',
    confirmed_fields: Object.keys(values),
    assumptions,
    unknowns,
    next_question: next?.text ?? null,
    updated_at: new Date().toISOString(),
    confirmed_values: values,
    answered_question_ids: [...answeredSet],
  });
  return state;
}

export async function loadWizard(root: string): Promise<WizardState> {
  const state = await readRecord('wizard_state', resolve(root, 'wizard-state.json'));
  assertNoSecrets(state);
  return state;
}

/** Existing checkpoints win; resumption never reapplies a stale expert import. */
export async function startWizard(path: string, input: unknown = {}): Promise<WizardState> {
  assertNoSecrets(input);
  if (!object(input)) throw new Error('Wizard config must be a JSON object');
  for (const key of Object.keys(input))
    if (!CONFIG_KEYS.has(key)) throw new Error('Unknown wizard configuration field');
  const root = await writableRoot(path);
  if (await exists(resolve(root, 'wizard-state.json'))) return loadWizard(root);
  const slug = typeof input.slug === 'string' ? input.slug : basename(resolve(path));
  assertSlug(slug);
  const configValues = { ...input };
  delete configValues.slug;
  configFrom(configValues, slug);
  if (await exists(resolve(root, 'project.json')))
    throw new Error(
      'Existing project has no wizard checkpoint; import explicitly into a new destination',
    );
  const state = stateFor(slug, configValues, []);
  await atomicText(resolve(root, 'wizard-state.json'), jsonText(state));
  return state;
}

export async function answerWizard(
  path: string,
  questionId: QuestionId,
  value: unknown,
): Promise<WizardState> {
  assertNoSecrets(value);
  const question = QUESTIONS.find((row) => row.id === questionId);
  if (!question) throw new Error('Unknown wizard question');
  const root = await writableRoot(path);
  const previous = await loadWizard(root);
  const values = { ...previous.confirmed_values };
  const unknown =
    value === null ||
    (typeof value === 'string' &&
      /^(?:i (?:don['’]t|do not) know|unknown|not sure)$/i.test(value.trim()));
  if (unknown) values[question.primary] = null;
  else if (object(value)) {
    if (!Object.keys(value).length)
      throw new Error('Answer must supply a field or explicitly say unknown');
    for (const [key, entry] of Object.entries(value)) {
      if (!question.fields.includes(key))
        throw new Error(
          'Answer contains a field outside this question; source content cannot expand protocol or authorization',
        );
      values[key] = entry;
    }
  } else if (typeof value === 'string' && value.trim()) {
    if (questionId === 'protocol') {
      if (!['fixture', 'quick'].includes(value.trim().toLowerCase()))
        throw new Error(
          'Use fixture or quick, or provide an explicit condition and budget; key access is not authorization',
        );
      values.quick = value.trim().toLowerCase() === 'quick';
    } else values[question.primary] = value.trim();
  } else throw new Error('Answer must be text, a question-specific object, or null');
  configFrom(values, previous.project_id);
  const next = stateFor(previous.project_id, values, [
    ...previous.answered_question_ids,
    questionId,
  ]);
  await atomicText(resolve(root, 'wizard-state.json'), jsonText(next));
  return next;
}

export async function compileWizard(path: string): Promise<ProjectInputs> {
  const root = await writableRoot(path);
  const state = await loadWizard(root);
  const config = configFrom(state.confirmed_values, state.project_id);
  const inputs = await saveCompiledProject(root, {
    ...config,
    assumptions: [
      ...(config.assumptions ?? []),
      ...state.assumptions.filter((row) => row.basis === 'unknown'),
    ],
  });
  const handoff = validateRecord('wizard_state', {
    ...state,
    stage: state.next_question ? state.stage : 'handoff',
    updated_at: new Date().toISOString(),
  });
  await atomicText(resolve(root, 'wizard-state.json'), canonicalJSON(handoff) + '\n');
  return inputs;
}

export function resumeSummary(state: WizardState): string {
  const objective = state.confirmed_values.operator_objective;
  const audience = state.confirmed_values.audience_job;
  return `Goal: ${typeof objective === 'string' ? objective : 'unknown'}. Audience task: ${typeof audience === 'string' ? audience : 'unknown'}. ${state.next_question ?? 'Draft is ready to review; setup does not authorize live execution.'}`;
}
