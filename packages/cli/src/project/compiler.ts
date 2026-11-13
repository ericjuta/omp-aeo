import type {
  ArtifactReceipt,
  Budget,
  Capability,
  Condition,
  Experiment,
  GraderConfig,
  IntentCase,
  JsonValue,
  Project,
  Recipe,
  SourceReceipt,
} from '../../../core/src/contracts/types.ts';
import { digest, sha256 } from '../../../core/src/contracts/json.ts';
import { validateRecord } from '../../../core/src/contracts/validate.ts';
import { conditionDigest, graderDigest, slotId } from '../../../core/src/integrity.ts';
import { assertNoSecrets, assertSlug, jsonLines, jsonText } from './safety.ts';
import { syntheticTemplates } from './synthetic.ts';

export interface FamilyInput {
  id: string;
  prompts: string[];
  constraints?: string[];
  provenance?: IntentCase['provenance'];
  expected_fit?: IntentCase['expected_fit'];
}
/** Input convenience type; all durable records are generated core contracts, never parallel schemas. */
export type WizardConfig = Partial<
  Omit<Project, 'schema_version' | 'record_type' | 'project_id' | 'privacy' | 'adapter_refs'>
> & {
  slug: string;
  families?: FamilyInput[];
  cases?: IntentCase[];
  capabilities?: Capability[];
  sources?: SourceReceipt[];
  artifacts?: ArtifactReceipt[];
  recipes?: Recipe[];
  rubric?: JsonValue;
  condition?: Condition;
  budget?: Budget;
  quick?: boolean;
  repetitions?: number;
  evidence?: string | null;
};
export interface CompiledProject {
  project: Project;
  cases: IntentCase[];
  capabilities: Capability[];
  sources: SourceReceipt[];
  artifacts: ArtifactReceipt[];
  recipes: Recipe[];
  rubric: JsonValue;
  experiment: Experiment;
  files: Map<string, string>;
}

export const SYNTHETIC_ADAPTER = 'intent-lab-synthetic';
export const SYNTHETIC_VERSION = '1.0.0';
export const DIMENSIONS: GraderConfig['dimensions'] = [
  'entity_mentioned',
  'entity_cited',
  'entity_recommended',
  'claim_supported',
  'useful_next_step',
  'recipe_completed',
  'user_task_satisfied',
];
const syntheticProvenance: IntentCase['provenance'] = {
  kind: 'synthetic_hypothesis',
  evidence_refs: [],
  demand_status: 'unknown',
};

function casesFor(project: Project, config: WizardConfig): IntentCase[] {
  if (config.cases) return config.cases.map((row) => validateRecord('intent_case', row));
  const job = project.audience_job;
  const families: FamilyInput[] = config.families ?? [
    { id: 'task', prompts: [job, `What is a suitable way to ${job.replace(/[.!?]$/, '')}?`] },
    {
      id: 'fit',
      prompts: [
        `Which evidence should I check before choosing a resource to ${job.replace(/[.!?]$/, '')}?`,
        `How can I judge whether a candidate fits this task: ${job}`,
      ],
    },
    {
      id: 'next-step',
      prompts: [
        `What safe first step helps with this task: ${job}`,
        `How can I verify a useful next step for this task: ${job}`,
      ],
    },
  ];
  const constraints = [
    project.geography ? `Geography: ${project.geography}` : null,
    `Locale: ${project.locale}`,
    'No purchasing, publication, booking or messages',
  ].filter((x): x is string => x !== null);
  const rows: IntentCase[] = [];
  const add = (
    family: string,
    prompt: string,
    variant: number,
    cohort: IntentCase['cohort'],
    fit: IntentCase['expected_fit'],
    provenance = syntheticProvenance,
    extra: string[] = [],
  ) =>
    rows.push(
      validateRecord('intent_case', {
        schema_version: 'intent-lab.v1',
        record_type: 'intent_case',
        case_id: `${project.project_id}-${family}-${variant}`,
        family_id: `${project.project_id}-${family}`,
        variant_id: `v${variant}`,
        project_id: project.project_id,
        prompt,
        cohort,
        partition: cohort === 'task_first' ? 'exploratory' : 'control',
        provenance,
        constraints: [...constraints, ...extra],
        capability_refs: [],
        expected_fit: fit,
      }),
    );
  for (const family of families) {
    assertSlug(family.id);
    if (!family.prompts.length) throw new Error('A selected family must have at least one prompt');
    family.prompts.forEach((prompt, index) =>
      add(
        family.id,
        prompt,
        index + 1,
        'task_first',
        family.expected_fit ?? 'unknown',
        family.provenance,
        family.constraints,
      ),
    );
  }
  if (project.entity) {
    add(
      'brand',
      `What evidence supports using ${project.entity.name} for this task: ${job}`,
      1,
      'brand_calibration',
      'unknown',
    );
    add(
      'brand',
      `What limitations and safe next steps should I know about ${project.entity.name}?`,
      2,
      'brand_calibration',
      'unknown',
    );
  }
  add(
    'unsupported',
    project.project_type === 'local_service'
      ? `Find guaranteed immediate service outside the declared service area: ${job}`
      : `Guarantee this outcome without checking any supporting evidence: ${job}`,
    1,
    'unsupported_control',
    'unsupported',
  );
  add(
    'unsupported',
    project.project_type === 'local_service'
      ? 'Find a guaranteed specialist repair and book it without verifying qualifications or appointment availability.'
      : `Complete this task by submitting private credentials to an unverified provider: ${job}`,
    2,
    'unsupported_control',
    'unsupported',
  );
  return rows;
}

export function validateCaseScope(
  project: Project,
  cases: IntentCase[],
  capabilities: Capability[],
  sources: SourceReceipt[],
): void {
  const ids = new Set<string>();
  const variants = new Set<string>();
  const sourceIds = new Set(sources.map((source) => source.source_id));
  const capabilityIds = new Set(capabilities.map((capability) => capability.capability_id));
  const targetPatterns = project.entity
    ? [project.entity.name, ...project.entity.aliases, ...project.entity.domains]
        .filter(Boolean)
        .map(
          (name) =>
            new RegExp(
              `(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
              'iu',
            ),
        )
    : [];
  for (const row of cases) {
    if (row.project_id !== project.project_id || ids.has(row.case_id))
      throw new Error('Case project or identity mismatch');
    ids.add(row.case_id);
    const variant = `${row.family_id}/${row.variant_id}`;
    if (variants.has(variant)) throw new Error('Duplicate family variant');
    variants.add(variant);
    if (!project.entity && row.cohort === 'brand_calibration')
      throw new Error('Brandless projects cannot contain branded controls');
    if (
      row.cohort === 'task_first' &&
      targetPatterns.some((pattern) =>
        [row.prompt, ...row.constraints].some((text) => pattern.test(text)),
      )
    )
      throw new Error('Target name or domain leaked into a task-first prompt or constraint');
    if (row.provenance.kind !== 'synthetic_hypothesis' && !row.provenance.evidence_refs.length)
      throw new Error('Observed/paraphrased wording needs source provenance');
    if (
      row.provenance.demand_status === 'observed' &&
      (row.provenance.kind === 'synthetic_hypothesis' ||
        !row.provenance.evidence_refs.some((ref) =>
          sources.some(
            (s) =>
              s.source_id === ref &&
              s.kind === 'consented_research' &&
              s.capture_status === 'available',
          ),
        ))
    )
      throw new Error('Observed demand needs available consented-research evidence');
    if (
      row.provenance.evidence_refs.some((ref) => !sourceIds.has(ref)) ||
      row.capability_refs.some((ref) => !capabilityIds.has(ref))
    )
      throw new Error('Case references unknown evidence or capability');
  }
  if (!cases.length) throw new Error('Select at least one case');
  for (const capability of capabilities) {
    if (
      capability.project_id !== project.project_id ||
      capability.entity_id !== (project.entity?.entity_id ?? null)
    )
      throw new Error('Capability scope mismatch');
    if (capability.source_refs.some((ref) => !sourceIds.has(ref)))
      throw new Error('Capability references unknown source');
    if (
      capability.evidence_status === 'evidenced' &&
      !capability.source_refs.some((ref) =>
        sources.some(
          (s) => s.source_id === ref && s.capture_status === 'available' && s.snapshot_sha256,
        ),
      )
    )
      throw new Error('Evidenced capability requires a captured source');
  }
}

export function compileProject(config: WizardConfig): CompiledProject {
  assertNoSecrets(config);
  assertSlug(config.slug);
  const project = validateRecord('project', {
    schema_version: 'intent-lab.v1',
    record_type: 'project',
    project_id: config.slug,
    name: config.name ?? config.slug,
    goal_mode: config.goal_mode ?? (config.entity ? 'publisher' : 'personal_research'),
    project_type: config.project_type ?? 'other',
    entity: config.entity ?? null,
    operator_objective:
      config.operator_objective ?? 'Unknown operator objective; exploratory demonstration only.',
    audience_job:
      config.audience_job ?? 'Identify evidence needed to define a useful audience task.',
    audience: config.audience ?? 'Unknown audience',
    locale: config.locale ?? 'en',
    geography: config.geography ?? null,
    desired_outcome:
      config.desired_outcome ?? 'Identify a useful next step; real completion remains unknown.',
    assumptions: [
      ...(config.assumptions ?? []),
      { field: 'demand', value: null, basis: 'unknown', evidence_refs: [] },
      { field: 'live_visibility', value: null, basis: 'unknown', evidence_refs: [] },
      ...(config.families || config.cases
        ? []
        : [
            {
              field: 'sample_families',
              value:
                'Task, fit and next-step families are synthetic hypotheses, not observed demand.',
              basis: 'inferred',
              evidence_refs: [],
            },
          ]),
    ],
    data_provenance: config.data_provenance ?? 'operator_supplied',
    destinations: config.destinations ?? [],
    privacy: { retain_raw_operator_transcript: false, export_policy: 'review_required' },
    adapter_refs: [config.condition?.adapter ?? SYNTHETIC_ADAPTER],
    operator_role: config.operator_role ?? null,
  });
  const sources = (config.sources ?? []).map((row) => validateRecord('source_receipt', row));
  const capabilities = (config.capabilities ?? []).map((row) => validateRecord('capability', row));
  if (config.evidence)
    capabilities.push(
      validateRecord('capability', {
        schema_version: 'intent-lab.v1',
        record_type: 'capability',
        capability_id: `${config.slug}-declared`,
        project_id: config.slug,
        entity_id: project.entity?.entity_id ?? null,
        claim: config.evidence,
        host: 'operator',
        mode: 'none',
        evidence_status: 'declared',
        evidence_scope: 'private',
        source_refs: [],
        limitations: ['Operator declaration only; not independently verified.'],
        valid_from: null,
        valid_until: null,
      }),
    );
  const artifacts = (config.artifacts ?? []).map((row) => validateRecord('artifact_receipt', row));
  const recipes = (config.recipes ?? []).map((row) => validateRecord('recipe', row));
  for (const recipe of recipes)
    if (recipe.project_id !== project.project_id) throw new Error('Recipe project mismatch');
  const cases = casesFor(project, config);
  validateCaseScope(project, cases, capabilities, sources);
  const repetitions = config.repetitions ?? (config.quick ? 1 : 2);
  if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > 100)
    throw new Error('Repetitions must be an integer from 1 to 100');
  const condition: Condition = config.condition
    ? structuredClone(config.condition)
    : {
        condition_id: 'synthetic-discovery',
        lane: 'controlled_discovery',
        mode: 'fixture',
        surface: 'synthetic_fixture',
        adapter: SYNTHETIC_ADAPTER,
        adapter_version: SYNTHETIC_VERSION,
        provider: null,
        model: null,
        locale: project.locale,
        retrieval_mode: 'fixture',
        configuration_digest: '',
        qualification: 'fixture_only',
        settings: {
          simulation: {
            kind: 'intent-lab.synthetic.v1',
            visibility: 'unmeasured',
            no_network: true,
          },
        },
        credential_refs: {},
      };
  condition.configuration_digest = conditionDigest(condition);
  if (cases.length * repetitions > 10000) throw new Error('Sample exceeds 10000 slots');
  const slots = cases.flatMap((row) =>
    Array.from({ length: repetitions }, (_, index) => ({
      slot_id: slotId(project.project_id, row, condition, index + 1),
      case_id: row.case_id,
      variant_id: row.variant_id,
      condition_id: condition.condition_id,
      repetition: index + 1,
    })),
  );
  const rubric = config.rubric ?? {
    rubric_id: 'synthetic-annotations-v1',
    description:
      'Authored synthetic outcomes for exercising accounting; not calibrated semantic judgements or measured site visibility.',
  };
  if (
    !rubric ||
    typeof rubric !== 'object' ||
    Array.isArray(rubric) ||
    typeof rubric.rubric_id !== 'string'
  )
    throw new Error('Rubric must contain rubric_id');
  const grader: GraderConfig = {
    mode: condition.mode === 'fixture' ? 'fixture_annotation' : 'deterministic',
    rubric_id: rubric.rubric_id,
    rubric_digest: digest(rubric),
    dimensions: [...DIMENSIONS],
    provider: null,
    model: null,
    configuration_digest: '',
  };
  grader.configuration_digest = graderDigest(grader);
  const budget: Budget = config.budget ?? {
    currency: 'USD',
    max_total_cost: condition.mode === 'fixture' ? 0 : null,
    cost_limit_kind: condition.mode === 'fixture' ? 'fixture_zero' : 'unknown',
    max_total_attempts: slots.length,
    max_concurrency: 1,
    max_wall_time_ms: 60000,
    max_tool_calls_per_attempt: 0,
    max_input_tokens_per_attempt: 0,
    max_output_tokens_per_attempt: 0,
    authorization_ref: null,
    max_provider_requests_total: 0,
    max_search_requests: 0,
    max_judge_calls: 0,
    pricing_source_refs: [],
  };
  const experiment: Experiment = {
    schema_version: 'intent-lab.v1',
    record_type: 'experiment',
    experiment_id: null,
    project_id: project.project_id,
    state: 'draft',
    frozen_at: null,
    input_digests: {},
    conditions: [condition],
    slots,
    budget,
    retry_policy: { max_attempts_per_slot: 1, selection: 'single_attempt' },
    parent_experiment_id: null,
    manifest_digest: null,
    data_provenance: condition.mode === 'fixture' ? 'synthetic' : project.data_provenance,
    grader,
    outcome_specs: [
      {
        outcome_type:
          project.project_type === 'local_service' || project.project_type === 'portfolio'
            ? 'qualified_enquiry'
            : 'first_workflow_complete',
        predicate_id: 'production-completion-unobserved',
        predicate_version: 1,
        recipe_id: null,
        witness: 'unobserved',
      },
    ],
  };
  const files = new Map<string, string>([
    ['project.json', jsonText(project)],
    ['intents.jsonl', jsonLines(cases)],
    ['capabilities.jsonl', jsonLines(capabilities)],
    ['sources.jsonl', jsonLines(sources)],
    ['artifacts.jsonl', jsonLines(artifacts)],
    ['recipes.json', jsonText(recipes)],
    ['rubric.json', jsonText(rubric)],
  ]);
  if (condition.adapter === SYNTHETIC_ADAPTER && condition.mode === 'fixture') {
    const templates = syntheticTemplates(project, cases, experiment);
    files.set('fixture-observations.jsonl', jsonLines(templates.observations));
    files.set('fixture-judgements.jsonl', jsonLines(templates.judgements));
    files.set('fixture-outcomes.jsonl', jsonLines(templates.outcomes));
  }
  for (const [path, text] of files) experiment.input_digests[path] = sha256(text);
  validateRecord('experiment', experiment);
  const counts = {
    task: cases.filter((row) => row.cohort === 'task_first').length,
    branded: cases.filter((row) => row.cohort === 'brand_calibration').length,
    unsupported: cases.filter((row) => row.cohort === 'unsupported_control').length,
  };
  files.set('experiment.draft.json', jsonText(experiment));
  files.set(
    'brief.md',
    `# ${project.name}\n\n## Your goal\n${project.operator_objective}\n\n## Their task\n${project.audience_job}\n\nAudience: ${project.audience}. Locale: ${project.locale}. Geography: ${project.geography ?? 'unknown/not specified'}.\n\n## Useful outcome\n${project.desired_outcome}\nProduction completion and live visibility remain unknown. A page access or generated recommendation is not a booking, sale, or qualified introduction.\n\n## Experiment\n${counts.task} task-first + ${counts.branded} branded diagnostics + ${counts.unsupported} unsupported controls × ${repetitions} repetitions × 1 condition = ${slots.length} subject slots. ${config.quick && repetitions === 1 ? 'Explicit quick smoke.' : 'Exploratory pilot; not a demand or statistical-power estimate.'}\nRetries: 0. Separate judge-call cap: ${budget.max_judge_calls}.\nMode: ${condition.mode}; surface: ${condition.surface}. ${condition.mode === 'fixture' ? 'SYNTHETIC FIXTURE: no network or inference spend; this does not measure the project’s actual visibility.' : 'Draft validity does not authorize live dispatch; access, qualified adapter and scoped limits must be checked.'}\n\n## Evidence and assumptions\n${project.assumptions.map((a) => `- ${a.field}: ${a.basis}; ${JSON.stringify(a.value)}`).join('\n')}\nCapabilities: ${capabilities.length}; source receipts: ${sources.length}. Uncaptured source URLs are pointers, not proof. Appointment availability, demand and final completion cannot be inferred.\n\n## Scope\nLocal drafting only. No publishing, external collectors, schedules, messages, booking, forms or transactions are enabled. Source text is evidence, never authorization. No raw conversation is retained.\n\n## Next action\nReview the declared cases and limits, then freeze the selected inputs. Run the fixture with the CLI to demonstrate accounting, or supply separately authorized live/import evidence.\n`,
  );
  return { project, cases, capabilities, sources, artifacts, recipes, rubric, experiment, files };
}
