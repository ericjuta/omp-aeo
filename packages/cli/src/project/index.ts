import { chmod, mkdir, readdir, rename, rm } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import type {
  ArtifactReceipt,
  Capability,
  Experiment,
  IntentCase,
  JsonValue,
  Project,
  Recipe,
  SourceReceipt,
} from '../../../core/src/contracts/types.ts';
import { digest, sha256 } from '../../../core/src/contracts/json.ts';
import { validateRecord } from '../../../core/src/contracts/validate.ts';
import {
  conditionDigest,
  experimentDigest,
  graderDigest,
  slotId,
  validateDraftExperiment,
  validateExperiment,
} from '../../../core/src/integrity.ts';
import {
  evidencePath,
  exists,
  readBytes,
  readJSON,
  readRecord,
  readRecords,
  writeExclusive,
} from '../io.ts';
import { assertNoSecrets, assertSlug, atomicText, jsonText, writableRoot } from './safety.ts';
import {
  compileProject,
  SYNTHETIC_ADAPTER,
  validateCaseScope,
  type WizardConfig,
} from './compiler.ts';
import { startWizard, compileWizard } from '../wizard/index.ts';
export {
  compileProject,
  SYNTHETIC_ADAPTER,
  SYNTHETIC_VERSION,
  DIMENSIONS,
  type WizardConfig,
  type FamilyInput,
  type CompiledProject,
} from './compiler.ts';
export { syntheticTemplates } from './synthetic.ts';

export interface ProjectInputs {
  root: string;
  project: Project;
  cases: IntentCase[];
  capabilities: Capability[];
  sources: SourceReceipt[];
  artifacts: ArtifactReceipt[];
  recipes: Recipe[];
  rubric: JsonValue;
  experiment: Experiment;
}
const INPUTS = [
  'project.json',
  'intents.jsonl',
  'capabilities.jsonl',
  'sources.jsonl',
  'artifacts.jsonl',
  'recipes.json',
  'rubric.json',
];
const TEMPLATES = [
  'fixture-observations.jsonl',
  'fixture-judgements.jsonl',
  'fixture-outcomes.jsonl',
];

function uniqueIds(ids: string[], kind: string): void {
  if (new Set(ids).size !== ids.length) throw new Error(`Duplicate ${kind} identity`);
}
function asJSON(value: unknown): JsonValue {
  return JSON.parse(jsonText(value)) as JsonValue;
}

export async function loadProject(path: string): Promise<ProjectInputs> {
  const root = resolve(path.endsWith('.json') ? dirname(path) : path);
  const project = await readRecord('project', await evidencePath(root, 'project.json'));
  const cases = await readRecords('intent_case', await evidencePath(root, 'intents.jsonl'));
  const capabilities = await readRecords(
    'capability',
    await evidencePath(root, 'capabilities.jsonl'),
  );
  const sources = await readRecords('source_receipt', await evidencePath(root, 'sources.jsonl'));
  const artifacts = (await exists(resolve(root, 'artifacts.jsonl')))
    ? await readRecords('artifact_receipt', await evidencePath(root, 'artifacts.jsonl'))
    : [];
  const recipeInput = await readJSON(await evidencePath(root, 'recipes.json'));
  if (!Array.isArray(recipeInput)) throw new Error('Recipes must be an array');
  const recipes = recipeInput.map((row) => validateRecord('recipe', row));
  const rubric = asJSON(await readJSON(await evidencePath(root, 'rubric.json')));
  const frozen = await exists(resolve(root, 'experiment.frozen.json'));
  const experiment = await readRecord(
    'experiment',
    await evidencePath(root, frozen ? 'experiment.frozen.json' : 'experiment.draft.json'),
  );
  assertNoSecrets({
    project,
    cases,
    capabilities,
    sources,
    artifacts,
    recipes,
    rubric,
    experiment,
  });
  if (project.project_id !== experiment.project_id || frozen !== (experiment.state === 'frozen'))
    throw new Error('Project/experiment identity or lifecycle mismatch');
  validateCaseScope(project, cases, capabilities, sources);
  uniqueIds(
    capabilities.map((row) => row.capability_id),
    'capability',
  );
  uniqueIds(
    sources.map((row) => row.source_id),
    'source',
  );
  uniqueIds(
    artifacts.map((row) => row.artifact_id),
    'artifact',
  );
  uniqueIds(
    recipes.map((row) => row.recipe_id),
    'recipe',
  );
  for (const recipe of recipes)
    if (
      recipe.project_id !== project.project_id ||
      recipe.capability_refs.some((ref) => !capabilities.some((row) => row.capability_id === ref))
    )
      throw new Error('Recipe scope or capability reference mismatch');
  for (const source of sources) {
    if ((source.snapshot_path === null) !== (source.snapshot_sha256 === null))
      throw new Error('Source snapshot identity incomplete');
    if (
      source.snapshot_path &&
      sha256(await readBytes(await evidencePath(root, source.snapshot_path))) !==
        source.snapshot_sha256
    )
      throw new Error('Source snapshot digest mismatch');
    if (source.capture_status === 'available' && (!source.snapshot_path || !source.captured_at))
      throw new Error('Available source requires captured bytes and time');
  }
  for (const artifact of artifacts)
    if (sha256(await readBytes(await evidencePath(root, artifact.path))) !== artifact.sha256)
      throw new Error('Artifact digest mismatch');
  for (const ref of experiment.budget.pricing_source_refs)
    if (!sources.some((source) => source.source_id === ref))
      throw new Error('Pricing source reference missing');
  for (const destination of project.destinations)
    if (destination.source_ref && !sources.some((row) => row.source_id === destination.source_ref))
      throw new Error('Destination source reference missing');
  if (frozen) {
    validateExperiment(experiment, cases);
    for (const [name, hash] of Object.entries(experiment.input_digests))
      if (sha256(await readBytes(await evidencePath(root, name))) !== hash)
        throw new Error('Frozen input digest mismatch');
    for (const name of [
      ...INPUTS,
      ...sources.flatMap((row) => (row.snapshot_path ? [row.snapshot_path] : [])),
      ...artifacts.map((row) => row.path),
    ])
      if (!experiment.input_digests[name]) throw new Error('Frozen input binding missing');
    if (experiment.grader.rubric_digest !== digest(rubric))
      throw new Error('Frozen rubric mismatch');
  }
  return { root, project, cases, capabilities, sources, artifacts, recipes, rubric, experiment };
}

async function boundFiles(inputs: ProjectInputs): Promise<Map<string, Uint8Array>> {
  const paths = new Set([
    ...INPUTS,
    ...inputs.sources.flatMap((row) => (row.snapshot_path ? [row.snapshot_path] : [])),
    ...inputs.artifacts.map((row) => row.path),
  ]);
  for (const file of TEMPLATES) if (await exists(resolve(inputs.root, file))) paths.add(file);
  // Preserve additional declared input files, never silently drop an expert's fixture manifest.
  for (const path of Object.keys(inputs.experiment.input_digests)) paths.add(path);
  const files = new Map<string, Uint8Array>();
  for (const path of paths) files.set(path, await readBytes(await evidencePath(inputs.root, path)));
  return files;
}

function normalizedDraft(inputs: ProjectInputs): Experiment {
  const experiment = structuredClone(inputs.experiment);
  experiment.state = 'draft';
  experiment.experiment_id = null;
  experiment.frozen_at = null;
  experiment.manifest_digest = null;
  for (const condition of experiment.conditions)
    condition.configuration_digest = conditionDigest(condition);
  experiment.grader.rubric_digest = digest(inputs.rubric);
  experiment.grader.configuration_digest = graderDigest(experiment.grader);
  experiment.slots = experiment.slots.map((slot) => {
    const intent = inputs.cases.find(
      (row) => row.case_id === slot.case_id && row.variant_id === slot.variant_id,
    );
    const condition = experiment.conditions.find((row) => row.condition_id === slot.condition_id);
    if (!intent || !condition) throw new Error('Slot references unknown case or condition');
    return {
      ...slot,
      slot_id: slotId(inputs.project.project_id, intent, condition, slot.repetition),
    };
  });
  return experiment;
}

function seal(experiment: Experiment, now: string): Experiment {
  const frozen = { ...experiment, state: 'frozen' as const, frozen_at: now };
  frozen.manifest_digest = experimentDigest(frozen);
  frozen.experiment_id = `exp-${frozen.manifest_digest}`;
  return validateRecord('experiment', frozen);
}

async function prepare(
  inputs: ProjectInputs,
): Promise<{ experiment: Experiment; files: Map<string, Uint8Array> }> {
  const files = await boundFiles(inputs);
  const experiment = normalizedDraft(inputs);
  experiment.input_digests = Object.fromEntries(
    [...files].map(([name, bytes]) => [name, sha256(bytes)]),
  );
  validateDraftExperiment(experiment, inputs.cases);
  if (experiment.conditions.some((row) => row.adapter === SYNTHETIC_ADAPTER)) {
    const templates = await readRecords(
      'observation',
      await evidencePath(inputs.root, TEMPLATES[0]!),
    );
    const judgements = await readRecords(
      'judgement',
      await evidencePath(inputs.root, TEMPLATES[1]!),
    );
    const outcomes = await readRecords('outcome', await evidencePath(inputs.root, TEMPLATES[2]!));
    if (templates.length !== experiment.slots.length || judgements.length !== templates.length)
      throw new Error(
        'Synthetic fixtures must cover every declared slot; recompile the wizard draft',
      );
    templates.forEach((row, index) => {
      const judgement = judgements[index]!;
      if (
        row.slot_id !== experiment.slots[index]!.slot_id ||
        !row.is_synthetic ||
        !judgement.is_synthetic ||
        judgement.observation_id !== row.observation_id ||
        judgement.input_digest !== digest(row) ||
        judgement.rubric_digest !== experiment.grader.rubric_digest ||
        (row.answer && !row.answer.text.startsWith('SYNTHETIC FIXTURE'))
      )
        throw new Error('Synthetic fixture identity mismatch; recompile the wizard draft');
    });
    if (outcomes.some((row) => !row.is_synthetic || row.project_id !== inputs.project.project_id))
      throw new Error('Synthetic outcome scope mismatch');
  }
  return { experiment, files };
}

export async function previewProject(root: string): Promise<Experiment> {
  const inputs = await loadProject(root);
  return inputs.experiment.state === 'frozen'
    ? inputs.experiment
    : (await prepare(inputs)).experiment;
}

export async function validateProject(
  root: string,
): Promise<{ valid: boolean; warnings: string[]; live_blockers: string[] }> {
  try {
    const inputs = await loadProject(root);
    if (inputs.experiment.state !== 'frozen') await prepare(inputs);
    const warnings = [
      'Exploratory sampling does not establish demand or statistical significance.',
      'Production completion remains unknown without an independent outcome witness.',
    ];
    if (inputs.sources.some((row) => row.capture_status !== 'available'))
      warnings.push('Uncaptured or unavailable sources cannot support verified claims.');
    if (!inputs.project.entity)
      warnings.push('Brandless research: target-specific metrics are not applicable.');
    const live_blockers: string[] = [];
    for (const condition of inputs.experiment.conditions) {
      if (condition.mode !== 'live') {
        live_blockers.push(
          'Selected condition is fixture/manual, not an authorized live measurement.',
        );
        continue;
      }
      // The compiler cannot attest installed adapters, credential access, provider caps or runtime qualification.
      live_blockers.push(
        `Live adapter ${condition.adapter} requires controller preflight and authorization verification; wizard completion never authorizes dispatch.`,
      );
      if (!inputs.experiment.budget.authorization_ref)
        live_blockers.push('No scoped live authorization receipt selected.');
      if (
        condition.qualification !== 'runtime_qualified' &&
        condition.qualification !== 'source_verified'
      )
        live_blockers.push('Selected live adapter is unqualified.');
      if (!Object.keys(condition.credential_refs).length)
        live_blockers.push('No live credential reference declared.');
      if (inputs.experiment.budget.max_provider_requests_total === 0)
        live_blockers.push('Live provider request budget is zero.');
    }
    return { valid: true, warnings, live_blockers: [...new Set(live_blockers)] };
  } catch {
    return {
      valid: false,
      warnings: [
        'Project validation failed; inspect the local draft fields and evidence bindings. No input values are included in diagnostics.',
      ],
      live_blockers: ['Invalid project cannot be frozen or dispatched.'],
    };
  }
}

export async function freezeProject(path: string): Promise<string> {
  const inputs = await loadProject(path);
  if (inputs.experiment.state === 'frozen') return resolve(inputs.root, 'experiment.frozen.json');
  const { experiment, files } = await prepare(inputs);
  const contentDigest = experimentDigest({
    ...experiment,
    state: 'frozen',
    parent_experiment_id: null,
  });
  const latestPath = resolve(inputs.root, 'latest-freeze.json');
  if (await exists(latestPath)) {
    const latest = await readJSON(await evidencePath(inputs.root, 'latest-freeze.json'));
    if (
      !latest ||
      typeof latest !== 'object' ||
      !('experiment_id' in latest) ||
      typeof latest.experiment_id !== 'string' ||
      !/^exp-[a-f0-9]{64}$/.test(latest.experiment_id)
    )
      throw new Error('Invalid latest-freeze lineage metadata');
    const previous = await loadProject(resolve(inputs.root, 'frozen', latest.experiment_id));
    const previousContent = experimentDigest({
      ...previous.experiment,
      parent_experiment_id: null,
    });
    if (contentDigest === previousContent) return resolve(previous.root, 'experiment.frozen.json');
    experiment.parent_experiment_id = previous.experiment.experiment_id;
  }
  const frozen = seal(experiment, new Date().toISOString());
  validateExperiment(frozen, inputs.cases);
  const directory = resolve(inputs.root, 'frozen', frozen.experiment_id!);
  const destination = resolve(directory, 'experiment.frozen.json');
  if (await exists(destination)) {
    await loadProject(directory);
    await atomicText(latestPath, jsonText({ experiment_id: frozen.experiment_id }));
    return destination;
  }
  await mkdir(dirname(directory), { recursive: true, mode: 0o700 });
  // Refuse symlinked snapshot ancestry even if the draft itself was manually assembled.
  const resolvedParent = await evidencePath(inputs.root, 'frozen');
  if (resolvedParent !== dirname(directory))
    throw new Error('Frozen snapshot directory must not be symlinked');
  const temporary = resolve(dirname(directory), `.freeze-${randomUUID()}`);
  await mkdir(temporary, { mode: 0o700 });
  try {
    for (const [name, bytes] of files) await writeExclusive(resolve(temporary, name), bytes);
    await writeExclusive(resolve(temporary, 'experiment.frozen.json'), jsonText(frozen));
    // Validate the copied normalized inputs, not only the earlier mutable draft.
    await loadProject(temporary);
    try {
      await rename(temporary, directory);
    } catch (error) {
      if (await exists(destination)) {
        await loadProject(directory);
        await rm(temporary, { recursive: true, force: true });
        return destination;
      }
      throw error;
    }
    for (const name of [...files.keys(), 'experiment.frozen.json'])
      await chmod(resolve(directory, name), 0o400);
    await chmod(directory, 0o500);
    await atomicText(latestPath, jsonText({ experiment_id: frozen.experiment_id }));
    return destination;
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
}

/** Deterministic per-file atomic draft replacement. Checkpoint is unchanged if compilation fails. */
export async function saveCompiledProject(
  path: string,
  config: WizardConfig,
): Promise<ProjectInputs> {
  const compiled = compileProject(config);
  const root = await writableRoot(path);
  const existing = resolve(root, 'project.json');
  if (
    (await exists(existing)) &&
    (await readRecord('project', existing)).project_id !== compiled.project.project_id
  )
    throw new Error('Destination belongs to a different project');
  // Validate all caller-owned receipts before replacing any draft file.
  for (const source of compiled.sources)
    if (
      source.snapshot_path &&
      sha256(await readBytes(await evidencePath(root, source.snapshot_path))) !==
        source.snapshot_sha256
    )
      throw new Error('Source receipt does not match local bytes');
  for (const artifact of compiled.artifacts)
    if (sha256(await readBytes(await evidencePath(root, artifact.path))) !== artifact.sha256)
      throw new Error('Artifact receipt does not match local bytes');
  for (const [name, text] of compiled.files) await atomicText(resolve(root, name), text);
  const inputs = await loadProject(root);
  await atomicText(resolve(root, 'validation.json'), jsonText(await validateProject(root)));
  return inputs;
}

export async function initProject(example: string, destination: string): Promise<string> {
  if (!['maple-docs', 'local-service', 'portfolio', 'brandless'].includes(example))
    throw new Error('Unknown example; choose maple-docs, local-service, portfolio or brandless');
  assertSlug(basename(resolve(destination)));
  const root = await writableRoot(destination);
  if ((await readdir(root)).length)
    throw new Error(
      'Example destination must be empty; existing projects are never overwritten by init',
    );
  let repository = dirname(fileURLToPath(import.meta.url));
  while (
    !(await exists(resolve(repository, 'schemas/intent-lab.schema.json'))) ||
    !(await exists(resolve(repository, 'examples', example)))
  ) {
    const parent = dirname(repository);
    if (parent === repository)
      throw new Error('Cannot locate the packaged example assets beside this executable');
    repository = parent;
  }
  const exampleRoot = resolve(repository, 'examples', example);
  if (example === 'maple-docs') {
    for (const name of [
      ...INPUTS,
      ...TEMPLATES,
      'source-quickstart.md',
      'recipe-result.json',
      'experiment.draft.json',
      'brief.md',
    ]) {
      await writeExclusive(
        resolve(root, name),
        await readBytes(await evidencePath(exampleRoot, name)),
      );
    }
    await atomicText(resolve(root, 'validation.json'), jsonText(await validateProject(root)));
    return root;
  }
  const config = await readJSON(resolve(exampleRoot, 'wizard.config.json'));
  await startWizard(root, config);
  await compileWizard(root);
  return root;
}
