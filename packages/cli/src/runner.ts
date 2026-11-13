import { join, dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { canonicalJSON, digest, sha256 } from '../../core/src/contracts/json.ts';
import { validateRecord } from '../../core/src/contracts/validate.ts';
import type {
  ArtifactReceipt,
  Condition,
  Experiment,
  GradeSet,
  IntentCase,
  Judgement,
  Observation,
  Outcome,
  Slot,
  SlotDisposition,
  SourceReceipt,
  Usage,
} from '../../core/src/contracts/types.ts';
import { validateExperiment, verifyBundle, type Bundle } from '../../core/src/integrity.ts';
import { buildReport, renderReport, type Report } from '../../core/src/report.ts';
import { gradeBundle } from '../../core/src/grading/index.ts';
import { loadProject } from './project/index.ts';
import { Journal, readJournal } from './journal.ts';
import {
  checkFileDigest,
  copyEvidence,
  evidencePath,
  exists,
  privateDirectory,
  readBytes,
  readJSON,
  readRecord,
  readRecords,
  writeExclusive,
  writeJSON,
} from './io.ts';

export interface CapturedFile {
  receipt: ArtifactReceipt;
  bytes: Uint8Array;
}
export interface ExecutionContext {
  experiment: Experiment;
  condition: Condition;
  intent: IntentCase;
  slot: Slot;
  runId: string;
  attemptId: string;
  attemptIndex: number;
  startedAt: string;
  signal: AbortSignal;
}
export interface ExecutionResult {
  observation: Observation;
  artifacts?: CapturedFile[];
  sources?: SourceReceipt[];
}
export type Executor = (context: ExecutionContext) => Promise<ExecutionResult>;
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
export const unknownUsage = (): Usage => ({
  input_tokens: null,
  output_tokens: null,
  provider_requests: null,
  search_requests: null,
  observed_total_cost: null,
  estimated_total_cost: null,
  currency: 'USD',
  pricing_source_ref: null,
});
const technical = new Set(['provider_error', 'capture_error', 'runner_error']);
const jsonl = (rows: unknown[]) => rows.map(canonicalJSON).join('\n') + (rows.length ? '\n' : '');

async function optionalRecords<
  K extends 'observation' | 'judgement' | 'outcome' | 'source_receipt' | 'artifact_receipt',
>(kind: K, root: string, name: string) {
  return (await exists(join(root, name))) ? readRecords(kind, join(root, name)) : [];
}
async function persistCaptured(root: string, files: CapturedFile[]): Promise<void> {
  for (const { receipt, bytes } of files) {
    validateRecord('artifact_receipt', receipt);
    if (
      receipt.sha256 !== sha256(bytes) ||
      receipt.path.startsWith('/') ||
      receipt.path.split('/').some((p) => p === '..' || p === '.') ||
      receipt.path.includes('\\')
    )
      throw new Error('Adapter artifact integrity failure');
    const target = join(root, receipt.path);
    if (await exists(target)) await checkFileDigest(root, receipt.path, receipt.sha256);
    else await writeExclusive(target, bytes);
  }
}
export async function loadBundle(root: string): Promise<Bundle> {
  const inputs = await loadProject(root);
  const journal = await readJournal(root);
  if (!journal.closed)
    throw new Error('Run is not closed; explicit cancellation recovery required');
  const first = journal.rows[0];
  if (
    first.type !== 'run_opened' ||
    first.data.manifest_digest !== inputs.experiment.manifest_digest
  )
    throw new Error('Journal manifest mismatch');
  return {
    project: inputs.project,
    cases: inputs.cases,
    sources: [
      ...inputs.sources,
      ...(await optionalRecords('source_receipt', root, 'runtime-sources.jsonl')),
    ],
    artifacts: [
      ...inputs.artifacts,
      ...(await optionalRecords('artifact_receipt', root, 'runtime-artifacts.jsonl')),
    ],
    recipes: inputs.recipes,
    experiment: inputs.experiment,
    observations: journal.observations,
    dispositions: journal.dispositions,
    judgements: await optionalRecords('judgement', root, 'judgements.jsonl'),
    gradeSet: (await exists(join(root, 'grade-set.json')))
      ? await readRecord('grade_set', join(root, 'grade-set.json'))
      : null,
    outcomes: await optionalRecords('outcome', root, 'outcomes.jsonl'),
  };
}
interface Seal {
  version: 'intent-lab.run-seal.v1';
  files: Record<string, string>;
  digest: string;
}
async function sealRun(root: string, additional: string[] = []): Promise<void> {
  const inputs = await loadProject(root);
  const names = [
    'experiment.frozen.json',
    'journal.jsonl',
    'judgements.jsonl',
    'grade-set.json',
    'outcomes.jsonl',
    'runtime-sources.jsonl',
    'runtime-artifacts.jsonl',
    ...Object.keys(inputs.experiment.input_digests),
    ...inputs.sources.flatMap((s) => (s.snapshot_path ? [s.snapshot_path] : [])),
    ...inputs.artifacts.map((a) => a.path),
    ...additional,
  ];
  const files: Record<string, string> = {};
  for (const name of [...new Set(names)].sort())
    files[name] = sha256(await readBytes(await evidencePath(root, name)));
  await writeJSON(join(root, 'run-seal.json'), {
    version: 'intent-lab.run-seal.v1',
    files,
    digest: digest(files),
  } satisfies Seal);
}
async function verifySeal(root: string): Promise<void> {
  const value = await readJSON(join(root, 'run-seal.json'));
  if (
    !value ||
    typeof value !== 'object' ||
    !('version' in value) ||
    value.version !== 'intent-lab.run-seal.v1' ||
    !('files' in value) ||
    !value.files ||
    typeof value.files !== 'object' ||
    Array.isArray(value.files) ||
    !('digest' in value) ||
    digest(value.files) !== value.digest
  )
    throw new Error('Invalid run seal');
  const files = value.files as Record<string, unknown>;
  for (const name of [
    'experiment.frozen.json',
    'journal.jsonl',
    'judgements.jsonl',
    'grade-set.json',
    'outcomes.jsonl',
    'runtime-sources.jsonl',
    'runtime-artifacts.jsonl',
  ])
    if (typeof files[name] !== 'string') throw new Error('Incomplete run seal');
  for (const [name, hash] of Object.entries(files)) {
    if (typeof hash !== 'string') throw new Error('Invalid sealed digest');
    await checkFileDigest(root, name, hash);
  }
}
export async function replayRun(root: string): Promise<Report> {
  await verifySeal(root);
  const bundle = await loadBundle(root);
  await verifyBundle(bundle, root);
  return buildReport(bundle);
}
export async function reportRun(root: string): Promise<string> {
  return renderReport(await replayRun(root));
}
export async function regradeRun(
  root: string,
  output: string,
  judgementFile?: string,
): Promise<{ path: string; report: Report }> {
  await replayRun(root);
  const bundle = await loadBundle(root);
  const parent = bundle.gradeSet;
  const judgements = judgementFile
    ? await readRecords('judgement', judgementFile)
    : bundle.experiment.grader.mode === 'deterministic'
      ? gradeBundle(bundle)
      : bundle.judgements;
  if (!judgementFile && bundle.experiment.grader.mode === 'model')
    throw new Error(
      'Model rejudging requires an explicit captured judge result with its bound receipts',
    );
  bundle.judgements = judgements;
  bundle.gradeSet = {
    schema_version: 'intent-lab.v1',
    record_type: 'grade_set',
    grade_set_id: `grades-${randomUUID()}`,
    experiment_id: bundle.experiment.experiment_id!,
    run_id: parent?.run_id ?? bundle.dispositions[0].run_id,
    rubric_id: bundle.experiment.grader.rubric_id,
    rubric_digest: bundle.experiment.grader.rubric_digest,
    selected_judgements: Object.fromEntries(
      judgements.map((j) => [j.observation_id, j.judgement_id]),
    ),
    state: 'complete',
    created_at: new Date().toISOString(),
    parent_grade_set_id: parent?.grade_set_id ?? null,
  };
  await verifyBundle(bundle, root);
  const destination = resolve(output);
  await privateDirectory(dirname(destination));
  await mkdir(destination, { recursive: false, mode: 0o700 });
  await writeJSON(join(destination, 'grade-set.json'), bundle.gradeSet);
  await writeExclusive(join(destination, 'judgements.jsonl'), jsonl(judgements));
  await writeJSON(join(destination, 'grade-seal.json'), {
    base_run_seal: sha256(await readBytes(join(root, 'run-seal.json'))),
    grade_set_sha256: sha256(await readBytes(join(destination, 'grade-set.json'))),
    judgements_sha256: sha256(await readBytes(join(destination, 'judgements.jsonl'))),
  });
  const report = buildReport(bundle);
  await writeJSON(join(destination, 'report.json'), report);
  await writeExclusive(join(destination, 'report.md'), renderReport(report));
  return { path: destination, report };
}

/** Recovery only closes uncertainty; it never dispatches or edits the original journal. */
export async function recoverRun(
  original: string,
  output: string,
): Promise<{ run: string; report: Report }> {
  if (await exists(join(original, 'writer.lease.json'))) {
    const lease = await readJSON(join(original, 'writer.lease.json'));
    if (!lease || typeof lease !== 'object' || !('pid' in lease) || typeof lease.pid !== 'number')
      throw new Error('Unverifiable writer lease');
    try {
      process.kill(lease.pid, 0);
      throw new Error('Writer is still active; recovery refused');
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error;
    }
  }
  const inputs = await loadProject(original);
  const exp = inputs.experiment;
  validateExperiment(exp, inputs.cases);
  for (const [name, hash] of Object.entries(exp.input_digests))
    await checkFileDigest(original, name, hash);
  const view = await readJournal(original, true);
  if (view.closed && (await exists(join(original, 'run-seal.json'))))
    throw new Error('Run already sealed; use replay');
  const first = view.rows[0];
  if (first.type !== 'run_opened' || first.data.manifest_digest !== exp.manifest_digest)
    throw new Error('Recovery manifest mismatch');
  const root = resolve(output);
  await privateDirectory(dirname(root));
  await mkdir(root, { mode: 0o700 });
  const runtimeArtifacts = view.rows.flatMap((r) =>
    r.type === 'artifact_captured' ? [r.data] : [],
  );
  const runtimeSources = view.rows.flatMap((r) => (r.type === 'source_captured' ? [r.data] : []));
  await copyEvidence(original, root, [
    ...Object.keys(exp.input_digests),
    ...inputs.sources.flatMap((s) => (s.snapshot_path ? [s.snapshot_path] : [])),
    ...inputs.artifacts.map((a) => a.path),
    ...runtimeArtifacts.map((a) => a.path),
    ...runtimeSources.flatMap((s) => (s.snapshot_path ? [s.snapshot_path] : [])),
  ]);
  await writeJSON(join(root, 'experiment.frozen.json'), exp);
  const raw = await readBytes(join(original, 'journal.jsonl'), 64 * 1024 * 1024);
  await writeExclusive(join(root, 'recovery-original.jsonl'), raw);
  await writeJSON(join(root, 'recovery.json'), {
    action: view.closed ? 'seal_closed_without_redispatch' : 'cancel_uncertain_without_redispatch',
    source_sha256: sha256(raw),
    incomplete_tail: view.incompleteTail,
    created_at: new Date().toISOString(),
  });
  const journal = await Journal.create(root, first.data);
  try {
    for (const row of view.rows.slice(1)) {
      if (row.type === 'run_closed') continue;
      const { sequence, previous, hash, ...event } = row;
      await journal.append(event);
    }
    for (const start of view.starts.filter(
      (s) => !view.observations.some((o) => o.attempt_id === s.attempt_id),
    )) {
      const slot = exp.slots.find((s) => s.slot_id === start.slot_id);
      if (!slot) throw new Error('Recovery found undeclared slot');
      const condition = exp.conditions.find((c) => c.condition_id === slot.condition_id)!;
      const observation: Observation = {
        schema_version: 'intent-lab.v1',
        record_type: 'observation',
        observation_id: `obs-${randomUUID()}`,
        experiment_id: exp.experiment_id!,
        run_id: first.data.run_id,
        slot_id: start.slot_id,
        attempt_id: start.attempt_id,
        attempt_index: start.attempt_index,
        started_at: start.started_at,
        finished_at: new Date().toISOString(),
        surface: condition.surface,
        status: 'canceled',
        capture_complete: false,
        answer: null,
        receipt_refs: [],
        usage: condition.mode === 'fixture' ? zeroUsage() : unknownUsage(),
        error: {
          class: 'interruption',
          code: 'DISPATCH_UNCERTAIN',
          message: 'Interrupted dispatch; canceled without retry. External effects remain unknown.',
        },
        is_synthetic: condition.mode === 'fixture',
      };
      await journal.append({ type: 'attempt_finished', data: observation });
      view.observations.push(observation);
    }
    for (const slot of exp.slots.filter(
      (s) => !view.dispositions.some((d) => d.slot_id === s.slot_id),
    )) {
      const attempts = view.observations.filter((o) => o.slot_id === slot.slot_id);
      const selected = attempts.find((o) => !technical.has(o.status)) ?? attempts.at(-1);
      const disposition: SlotDisposition = {
        schema_version: 'intent-lab.v1',
        record_type: 'slot_disposition',
        experiment_id: exp.experiment_id!,
        run_id: first.data.run_id,
        slot_id: slot.slot_id,
        attempt_ids: attempts.map((o) => o.attempt_id),
        selected_observation_id: selected?.observation_id ?? null,
        status: selected?.status ?? 'canceled',
        closed_at: new Date().toISOString(),
        reason: 'Explicit cancellation recovery; original journal retained; no redispatch.',
      };
      await journal.append({ type: 'slot_closed', data: disposition });
      view.dispositions.push(disposition);
    }
    await journal.finish(exp.manifest_digest!);
  } finally {
    await journal.release();
  }
  const bundle: Bundle = {
    project: inputs.project,
    cases: inputs.cases,
    sources: [...inputs.sources, ...runtimeSources],
    artifacts: [...inputs.artifacts, ...runtimeArtifacts],
    recipes: inputs.recipes,
    experiment: exp,
    observations: view.observations,
    dispositions: view.dispositions,
    judgements: [],
    gradeSet: null,
    outcomes: [],
  };
  const templates = await optionalRecords('observation', root, 'fixture-observations.jsonl');
  const labels = await optionalRecords('judgement', root, 'fixture-judgements.jsonl');
  const bindings = new Map(
    templates.map((o) => [
      o.observation_id,
      view.observations.find(
        (actual) => actual.slot_id === o.slot_id && actual.attempt_index === o.attempt_index,
      )?.observation_id,
    ]),
  );
  bundle.judgements = gradeBundle(bundle).map((fallback) => {
    const observation = view.observations.find(
      (o) => o.observation_id === fallback.observation_id,
    )!;
    const template = templates.find(
      (o) => o.slot_id === observation.slot_id && o.attempt_index === observation.attempt_index,
    );
    const label = labels.find((j) => j.observation_id === template?.observation_id);
    if (
      !label ||
      !template ||
      observation.status !== template.status ||
      observation.answer?.sha256 !== template.answer?.sha256
    )
      return fallback;
    return {
      ...label,
      judgement_id: `judgement-${randomUUID()}`,
      observation_id: observation.observation_id,
      input_digest: digest(observation),
      dimensions: Object.fromEntries(
        Object.entries(label.dimensions).map(([k, v]) => [
          k,
          {
            ...v,
            evidence_refs: v.evidence_refs.map((id) => bindings.get(id) ?? id),
          },
        ]),
      ),
    } as Judgement;
  });
  bundle.gradeSet = {
    schema_version: 'intent-lab.v1',
    record_type: 'grade_set',
    grade_set_id: `grades-${randomUUID()}`,
    experiment_id: exp.experiment_id!,
    run_id: first.data.run_id,
    rubric_id: exp.grader.rubric_id,
    rubric_digest: exp.grader.rubric_digest,
    selected_judgements: Object.fromEntries(
      bundle.judgements.map((j) => [j.observation_id, j.judgement_id]),
    ),
    state: 'complete',
    created_at: new Date().toISOString(),
    parent_grade_set_id: null,
  };
  await writeExclusive(join(root, 'runtime-artifacts.jsonl'), jsonl(runtimeArtifacts));
  await writeExclusive(join(root, 'runtime-sources.jsonl'), jsonl(runtimeSources));
  await writeExclusive(join(root, 'judgements.jsonl'), jsonl(bundle.judgements));
  await writeJSON(join(root, 'grade-set.json'), bundle.gradeSet);
  await writeExclusive(join(root, 'outcomes.jsonl'), '');
  await verifyBundle(bundle, root);
  await sealRun(root, [
    'recovery-original.jsonl',
    'recovery.json',
    ...runtimeArtifacts.map((a) => a.path),
    ...runtimeSources.flatMap((s) => (s.snapshot_path ? [s.snapshot_path] : [])),
  ]);
  const report = buildReport(bundle);
  await writeJSON(join(root, 'report.json'), report);
  await writeExclusive(join(root, 'report.md'), renderReport(report));
  return { run: root, report };
}

async function authorize(
  root: string,
  experiment: Experiment,
  condition: Condition,
): Promise<void> {
  if (condition.mode === 'fixture' || condition.mode === 'manual') return;
  const ref = experiment.budget.authorization_ref;
  const inputs = await loadProject(root);
  const receipt = inputs.artifacts.find((a) => a.artifact_id === ref && a.kind === 'authorization');
  if (!receipt) throw new Error('Live/manual dispatch requires a frozen authorization receipt');
  await checkFileDigest(root, receipt.path, receipt.sha256);
  const value = await readJSON(await evidencePath(root, receipt.path));
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid authorization');
  const a = value as Record<string, unknown>;
  if (
    a.version !== 'intent-lab.authorization.v1' ||
    typeof a.expires_at !== 'string' ||
    Date.parse(a.expires_at) <= Date.now() ||
    !Number.isFinite(Date.parse(a.expires_at)) ||
    !Array.isArray(a.condition_digests) ||
    !a.condition_digests.includes(condition.configuration_digest) ||
    !Array.isArray(a.providers) ||
    !a.providers.includes(condition.provider) ||
    !Array.isArray(a.privileges) ||
    !a.privileges.includes('read_only') ||
    typeof a.max_attempts !== 'number' ||
    a.max_attempts < experiment.budget.max_total_attempts ||
    typeof a.max_cost_usd !== 'number' ||
    experiment.budget.max_total_cost === null ||
    a.max_cost_usd < experiment.budget.max_total_cost ||
    !Array.isArray(a.destinations) ||
    !a.destinations.length
  )
    throw new Error(
      'Authorization does not cover frozen condition, destinations, budget or privileges',
    );
  if ((a.cost_scope ?? 'all_services') !== (experiment.budget.cost_scope ?? 'all_services'))
    throw new Error('Authorization does not cover cost scope');
  if (
    experiment.budget.cost_scope === 'inference_only' &&
    (condition.adapter !== 'omp_rpc' ||
      condition.mode !== 'live' ||
      condition.settings.search_provider !== 'exa_public_mcp' ||
      experiment.budget.max_judge_calls !== 0 ||
      typeof condition.settings.max_attempt_cost_usd !== 'number' ||
      typeof condition.settings.max_cost_usd !== 'number' ||
      condition.settings.max_cost_usd <= 0 ||
      condition.settings.max_cost_usd > condition.settings.max_attempt_cost_usd)
  )
    throw new Error('Inference-only budget requires bounded OMP and keyless Exa without judges');
  if (
    a.cost_limit_kind !== experiment.budget.cost_limit_kind ||
    typeof a.max_provider_requests !== 'number' ||
    a.max_provider_requests < experiment.budget.max_provider_requests_total ||
    typeof a.max_search_requests !== 'number' ||
    a.max_search_requests < experiment.budget.max_search_requests ||
    typeof a.max_judge_calls !== 'number' ||
    a.max_judge_calls < experiment.budget.max_judge_calls
  )
    throw new Error('Authorization does not cover request caps and cost uncertainty');
  if (
    condition.mode === 'live' &&
    (experiment.budget.cost_limit_kind === 'unknown' ||
      experiment.budget.max_concurrency !== 1 ||
      experiment.budget.max_total_cost === null ||
      experiment.budget.max_total_cost <= 0)
  )
    throw new Error('Live dispatch requires bounded single-flight budget');
}

export async function runExperiment(
  path: string,
  options: {
    output?: string;
    executors?: Record<string, Executor>;
    signal?: AbortSignal;
  } = {},
): Promise<{ run: string; report: Report }> {
  const inputRoot = dirname(resolve(path));
  const inputs = await loadProject(inputRoot);
  const exp = await readRecord('experiment', path);
  validateExperiment(exp, inputs.cases);
  if (exp.experiment_id !== inputs.experiment.experiment_id)
    throw new Error('Experiment path does not match project snapshot');
  for (const [name, hash] of Object.entries(exp.input_digests))
    await checkFileDigest(inputRoot, name, hash);
  for (const condition of exp.conditions) {
    await authorize(inputRoot, exp, condition);
    if (condition.mode !== 'fixture' && !options.executors?.[condition.adapter])
      throw new Error(`No configured executor for ${condition.adapter}`);
  }
  const runId = `run-${randomUUID()}`;
  const root = resolve(options.output ?? join('.intent-lab', 'runs', runId));
  await mkdir(root, { recursive: false, mode: 0o700 }).catch(async (e) => {
    if (e?.code === 'ENOENT') {
      await mkdir(dirname(root), { recursive: true, mode: 0o700 });
      await mkdir(root, { mode: 0o700 });
    } else throw e;
  });
  await copyEvidence(inputRoot, root, [
    ...Object.keys(exp.input_digests),
    ...inputs.sources.flatMap((s) => (s.snapshot_path ? [s.snapshot_path] : [])),
    ...inputs.artifacts.map((a) => a.path),
  ]);
  await writeJSON(join(root, 'experiment.frozen.json'), exp);
  const fixtureName = (await exists(join(inputRoot, 'fixture-observations.jsonl')))
    ? 'fixture-observations.jsonl'
    : 'observations.jsonl';
  const templates = await optionalRecords('observation', inputRoot, fixtureName);
  const templateGrades = await optionalRecords(
    'judgement',
    inputRoot,
    fixtureName === 'observations.jsonl' ? 'judgements.jsonl' : 'fixture-judgements.jsonl',
  );
  const templateOutcomes = await optionalRecords(
    'outcome',
    inputRoot,
    fixtureName === 'observations.jsonl' ? 'outcomes.jsonl' : 'fixture-outcomes.jsonl',
  );
  const fixtureSlots = exp.slots.filter(
    (s) => exp.conditions.find((c) => c.condition_id === s.condition_id)?.mode === 'fixture',
  );
  for (const slot of fixtureSlots) {
    const attempts = templates
      .filter((o) => o.slot_id === slot.slot_id)
      .sort((a, b) => a.attempt_index - b.attempt_index);
    if (
      !attempts.length ||
      attempts.length > exp.retry_policy.max_attempts_per_slot ||
      attempts.some((o, i) => o.attempt_index !== i + 1)
    )
      throw new Error('Frozen fixture attempt coverage differs from manifest');
  }
  if (
    fixtureSlots.length &&
    templates.some((o) => !fixtureSlots.some((s) => s.slot_id === o.slot_id))
  )
    throw new Error('Fixture contains an undeclared slot');
  const journal = await Journal.create(root, {
    run_id: runId,
    experiment_id: exp.experiment_id!,
    manifest_digest: exp.manifest_digest!,
  });
  const observations: Observation[] = [];
  const dispositions: SlotDisposition[] = [];
  const runtimeArtifacts: ArtifactReceipt[] = [];
  const runtimeSources: SourceReceipt[] = [];
  const mapping = new Map<string, string>();
  let dispatched = 0,
    providerRequests = 0,
    searchRequests = 0,
    cost = 0,
    unknownExposure = false;
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) controller.abort();
  const timer = setTimeout(abort, exp.budget.max_wall_time_ms);
  const deadline = Date.now() + exp.budget.max_wall_time_ms;
  try {
    for (let index = 0; index < exp.slots.length; index++) {
      const slot = exp.slots[index];
      const condition = exp.conditions.find((c) => c.condition_id === slot.condition_id)!;
      const intent = inputs.cases.find(
        (c) => c.case_id === slot.case_id && c.variant_id === slot.variant_id,
      )!;
      const attempts: Observation[] = [];
      for (
        let attemptIndex = 1;
        attemptIndex <= exp.retry_policy.max_attempts_per_slot;
        attemptIndex++
      ) {
        const bound = condition.settings.max_attempt_cost_usd;
        const blocked =
          dispatched >= exp.budget.max_total_attempts ||
          Date.now() >= deadline ||
          (condition.mode === 'live' &&
            (unknownExposure ||
              providerRequests >= exp.budget.max_provider_requests_total ||
              (searchRequests >= exp.budget.max_search_requests &&
                condition.retrieval_mode === 'live_web') ||
              typeof bound !== 'number' ||
              bound < 0 ||
              cost + bound > exp.budget.max_total_cost!));
        if (controller.signal.aborted || blocked) break;
        const attemptId = `attempt-${randomUUID()}`;
        const startedAt = new Date().toISOString();
        await journal.append({
          type: 'attempt_started',
          data: {
            slot_id: slot.slot_id,
            attempt_id: attemptId,
            attempt_index: attemptIndex,
            started_at: startedAt,
          },
        });
        dispatched++;
        // Retain the full inference reservation, including failed/uncertain attempts.
        // Unknown search billing is not a dollar charge and is never substituted with zero.
        if (exp.budget.cost_scope === 'inference_only') cost += Number(bound);
        let result: ExecutionResult;
        if (condition.mode === 'fixture') {
          const template = templates.find(
            (o) => o.slot_id === slot.slot_id && o.attempt_index === attemptIndex,
          );
          if (!template) throw new Error('Declared retry has no frozen fixture evidence');
          const observation: Observation = {
            ...structuredClone(template),
            experiment_id: exp.experiment_id!,
            run_id: runId,
            slot_id: slot.slot_id,
            attempt_id: attemptId,
            attempt_index: attemptIndex,
            observation_id: `obs-${randomUUID()}`,
            started_at: startedAt,
            finished_at: new Date().toISOString(),
            surface: condition.surface,
            is_synthetic: true,
          };
          mapping.set(template.observation_id, observation.observation_id);
          result = { observation };
        } else {
          try {
            result = await options.executors![condition.adapter]({
              experiment: exp,
              condition,
              intent,
              slot,
              runId,
              attemptId,
              attemptIndex,
              startedAt,
              signal: controller.signal,
            });
          } catch {
            result = {
              observation: {
                schema_version: 'intent-lab.v1',
                record_type: 'observation',
                observation_id: `obs-${randomUUID()}`,
                experiment_id: exp.experiment_id!,
                run_id: runId,
                slot_id: slot.slot_id,
                attempt_id: attemptId,
                attempt_index: attemptIndex,
                started_at: startedAt,
                finished_at: new Date().toISOString(),
                surface: condition.surface,
                status: controller.signal.aborted ? 'canceled' : 'runner_error',
                capture_complete: false,
                answer: null,
                receipt_refs: [],
                usage: unknownUsage(),
                error: {
                  class: 'execution_failure',
                  code: 'EXECUTION_FAILED',
                  message: 'Adapter failed; external request state and spend may be unknown.',
                },
                is_synthetic: false,
              },
            };
          }
        }
        const observation = validateRecord('observation', result.observation);
        if (
          observation.experiment_id !== exp.experiment_id ||
          observation.run_id !== runId ||
          observation.slot_id !== slot.slot_id ||
          observation.attempt_id !== attemptId ||
          observation.attempt_index !== attemptIndex ||
          observation.started_at !== startedAt ||
          observation.surface !== condition.surface ||
          observation.is_synthetic !== (condition.mode === 'fixture')
        )
          throw new Error('Executor crossed frozen identity boundary');
        await persistCaptured(root, result.artifacts ?? []);
        for (const { receipt } of result.artifacts ?? []) {
          const existing = runtimeArtifacts.find((a) => a.artifact_id === receipt.artifact_id);
          if (existing) {
            if (digest(existing) !== digest(receipt))
              throw new Error('Artifact identity collision');
          } else {
            await journal.append({ type: 'artifact_captured', data: receipt });
            runtimeArtifacts.push(receipt);
          }
        }
        for (const source of result.sources ?? []) {
          const existing = runtimeSources.find((s) => s.source_id === source.source_id);
          if (existing) {
            if (digest(existing) !== digest(source)) throw new Error('Source identity collision');
          } else {
            await journal.append({ type: 'source_captured', data: source });
            runtimeSources.push(source);
          }
        }
        await journal.append({ type: 'attempt_finished', data: observation });
        observations.push(observation);
        attempts.push(observation);
        providerRequests += observation.usage.provider_requests ?? 0;
        searchRequests += observation.usage.search_requests ?? 0;
        if (exp.budget.cost_scope !== 'inference_only')
          cost +=
            observation.usage.observed_total_cost ?? observation.usage.estimated_total_cost ?? 0;
        if (
          condition.mode === 'live' &&
          (observation.usage.provider_requests === null ||
            observation.usage.search_requests === null ||
            (exp.budget.cost_scope !== 'inference_only' &&
              observation.usage.observed_total_cost === null &&
              observation.usage.estimated_total_cost === null))
        )
          unknownExposure = true;
        if (!technical.has(observation.status) || exp.retry_policy.selection === 'single_attempt')
          break;
      }
      const selected = attempts.find((o) => !technical.has(o.status)) ?? attempts.at(-1);
      const disposition: SlotDisposition = {
        schema_version: 'intent-lab.v1',
        record_type: 'slot_disposition',
        experiment_id: exp.experiment_id!,
        run_id: runId,
        slot_id: slot.slot_id,
        attempt_ids: attempts.map((a) => a.attempt_id),
        selected_observation_id: selected?.observation_id ?? null,
        status: selected?.status ?? (controller.signal.aborted ? 'canceled' : 'skipped_budget'),
        closed_at: new Date().toISOString(),
        reason: selected
          ? 'Selected by frozen attempt rule; all attempts retained.'
          : 'No dispatch: cancellation or insufficient known budget.',
      };
      await journal.append({ type: 'slot_closed', data: disposition });
      dispositions.push(disposition);
    }
    await journal.finish(exp.manifest_digest!);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
    await journal.release();
  }
  const outcomes = templateOutcomes.map((o) => ({
    ...o,
    project_id: exp.project_id,
    evidence_refs: o.evidence_refs.map((id) => mapping.get(id) ?? id),
  }));
  const bundle: Bundle = {
    project: inputs.project,
    cases: inputs.cases,
    sources: [...inputs.sources, ...runtimeSources],
    artifacts: [...inputs.artifacts, ...runtimeArtifacts],
    recipes: inputs.recipes,
    experiment: exp,
    observations,
    dispositions,
    judgements: [],
    gradeSet: null,
    outcomes,
  };
  const selectedIds = new Set(
    dispositions.flatMap((d) => (d.selected_observation_id ? [d.selected_observation_id] : [])),
  );
  const deterministic = gradeBundle(bundle);
  bundle.judgements = observations
    .filter((o) => selectedIds.has(o.observation_id))
    .map((o) => {
      const original = [...mapping.entries()].find(([, id]) => id === o.observation_id)?.[0];
      const template = templateGrades.find((j) => j.observation_id === original);
      if (exp.grader.mode === 'fixture_annotation' && o.is_synthetic && template)
        return {
          ...structuredClone(template),
          judgement_id: `judgement-${randomUUID()}`,
          observation_id: o.observation_id,
          input_digest: digest(o),
          rubric_id: exp.grader.rubric_id,
          rubric_digest: exp.grader.rubric_digest,
          dimensions: Object.fromEntries(
            Object.entries(template.dimensions).map(([k, v]) => [
              k,
              {
                ...v,
                evidence_refs: v.evidence_refs.map((id) => mapping.get(id) ?? id),
              },
            ]),
          ),
        } as Judgement;
      const grade = deterministic.find((j) => j.observation_id === o.observation_id);
      if (!grade) throw new Error('Missing deterministic judgement');
      return grade;
    });
  bundle.gradeSet = {
    schema_version: 'intent-lab.v1',
    record_type: 'grade_set',
    grade_set_id: `grades-${randomUUID()}`,
    experiment_id: exp.experiment_id!,
    run_id: runId,
    rubric_id: exp.grader.rubric_id,
    rubric_digest: exp.grader.rubric_digest,
    selected_judgements: Object.fromEntries(
      bundle.judgements.map((j) => [j.observation_id, j.judgement_id]),
    ),
    state: 'complete',
    created_at: new Date().toISOString(),
    parent_grade_set_id: null,
  };
  await writeExclusive(join(root, 'runtime-artifacts.jsonl'), jsonl(runtimeArtifacts));
  await writeExclusive(join(root, 'runtime-sources.jsonl'), jsonl(runtimeSources));
  await writeExclusive(join(root, 'judgements.jsonl'), jsonl(bundle.judgements));
  await writeJSON(join(root, 'grade-set.json'), bundle.gradeSet);
  await writeExclusive(join(root, 'outcomes.jsonl'), jsonl(outcomes));
  await verifyBundle(bundle, root);
  await sealRun(root, [
    ...runtimeArtifacts.map((a) => a.path),
    ...runtimeSources.flatMap((s) => (s.snapshot_path ? [s.snapshot_path] : [])),
  ]);
  const report = buildReport(bundle);
  await writeJSON(join(root, 'report.json'), report);
  await writeExclusive(join(root, 'report.md'), renderReport(report));
  return { run: root, report };
}
