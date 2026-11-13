import { chmod, mkdir, readdir, realpath, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { canonicalJSON, digest, parseJSON, sha256 } from '../../core/src/contracts/json.ts';
import { validateRecord } from '../../core/src/contracts/validate.ts';
import type {
  ArtifactReceipt,
  GradeSet,
  GraderConfig,
  IntentCase,
  Judgement,
  Observation,
} from '../../core/src/contracts/types.ts';
import { captureSource, type CapturedSource } from '../../core/src/evidence/index.ts';
import { gradeBundle } from '../../core/src/grading/index.ts';
import {
  judgeObservation,
  semanticRequest,
  type JudgeReceipt,
  type SemanticJudgeInput,
  type SemanticRequest,
} from '../../core/src/grading/semantic.ts';
import { judgeable, verifyBundle, type Bundle } from '../../core/src/integrity.ts';
import { buildReport, renderReport, type Report } from '../../core/src/report.ts';
import { OMP_JUDGE_CONFIG, buildJudgeQuestions, hostResponse } from '../../omp/src/judge.ts';
import { loadProject } from './project/index.ts';
import { loadBundle, replayRun, unknownUsage } from './runner.ts';
import {
  evidencePath,
  exists,
  privateDirectory,
  readBytes,
  readJSON,
  readRecord,
  writeExclusive,
  writeJSON,
} from './io.ts';

/** Host-side bounds; the parent Python bridge refuses the same limits before sending anything. */
const MAX_JUDGE_STATES = 32;
const MAX_JUDGE_STATE_BYTES = 128 * 1024;
const PLAN_VERSION = 'intent-lab.omp-judge-plan.v1';
const RESULTS_VERSION = 'intent-lab.omp-judge-results.v1';
const SEAL_VERSION = 'intent-lab.omp-judge-seal.v1';
const CALIBRATION_VERSION = 'omp-judge-role-proposed-v1';
const HOST_ERROR = /^HOST_[A-Z0-9_]{1,60}$/;
const STATUS_KEYS: Record<string, true> = {
  id: true,
  done: true,
  total: true,
  failed: true,
  cost: true,
  model: true,
  running: true,
  cancellation_unconfirmed: true,
};

export interface JudgePlan {
  version: typeof PLAN_VERSION;
  base_run: string;
  base_run_seal_sha256: string;
  experiment_id: string;
  run_id: string;
  parent_grade_set_id: string;
  configuration: typeof OMP_JUDGE_CONFIG;
  grader: GraderConfig;
  calibration: { version: string; status: 'proposed'; receipt_ref: null };
  questions: Record<string, unknown>;
  /** Exact SemanticRequest for each complete answer, keyed by observation ID. */
  states: Record<string, SemanticRequest>;
  /** Selected technical, budget, no-feature and incomplete rows: graded deterministically, never sent. */
  deterministic_observations: string[];
  /** Explicitly authorized four-question states; not a dollar guarantee. */
  max_judge_calls: number;
  limits: {
    max_states: number;
    max_state_bytes: number;
    retries: 0;
    concurrency: 1;
    cost: 'unknown';
  };
  public_semantic_claims_allowed: false;
  created_at: string;
  plan_digest: string;
}
interface HostItem {
  ok: boolean;
  answers?: unknown;
  error?: string;
  model?: string | null;
}
interface HostCapture {
  items: Record<string, HostItem>;
  status: Record<string, unknown>;
  /** SHA-256 of the exact bytes read for the plan and each raw host file present; all are sealed. */
  files: Record<string, string>;
}
interface Derived {
  bundle: Bundle;
  /** Receipt bytes keyed by path beneath the grading directory. */
  receipts: Map<string, string>;
  statuses: JudgeReceipt['status'][];
}
interface GradeSeal {
  version: typeof SEAL_VERSION;
  base_run_seal_sha256: string;
  plan_digest: string;
  report_digest: string;
  files: Record<string, string>;
  digest: string;
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`Invalid ${label}`);
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>): string {
  return Object.keys(value).sort().join();
}
const jsonl = (rows: unknown[]) => rows.map(canonicalJSON).join('\n') + (rows.length ? '\n' : '');

/** Selected observations in disposition order; unselected retry attempts are never graded. */
function selectedRows(bundle: Bundle): { observation: Observation; intent: IntentCase }[] {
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
    return [{ observation, intent }];
  });
}
/** Exact bytes of the sources an answer references; the base replay already verified them. */
async function answerSources(
  bundle: Bundle,
  base: string,
  observation: Observation,
): Promise<CapturedSource[]> {
  const refs = new Set([
    ...observation.receipt_refs,
    ...(observation.answer?.citations.map((c) => c.source_id) ?? []),
  ]);
  const sources: CapturedSource[] = [];
  for (const receipt of bundle.sources)
    if (refs.has(receipt.source_id))
      sources.push(
        captureSource({
          receipt,
          bytes:
            receipt.capture_status === 'available' && receipt.snapshot_path
              ? await readBytes(await evidencePath(base, receipt.snapshot_path))
              : null,
        }),
      );
  return sources;
}

/** The plan is a pure function of the sealed base run, the authorized cap and its creation time. */
async function derivePlan(
  base: string,
  maxJudgeCalls: number,
  createdAt: string,
): Promise<JudgePlan> {
  if (!Number.isSafeInteger(maxJudgeCalls) || maxJudgeCalls < 1 || maxJudgeCalls > MAX_JUDGE_STATES)
    throw new Error(`--max-judge-calls must be an integer from 1 to ${MAX_JUDGE_STATES}`);
  if (!Number.isFinite(Date.parse(createdAt)) || new Date(createdAt).toISOString() !== createdAt)
    throw new Error('Invalid judge plan time');
  await replayRun(base);
  const baseSeal = sha256(await readBytes(join(base, 'run-seal.json')));
  const bundle = await loadBundle(base);
  const { rubric } = await loadProject(base);
  const exp = bundle.experiment;
  const states: Record<string, SemanticRequest> = {};
  const deterministic: string[] = [];
  for (const { observation, intent } of selectedRows(bundle)) {
    if (!judgeable(observation)) {
      deterministic.push(observation.observation_id);
      continue;
    }
    const state = semanticRequest({
      observation,
      intent,
      project: bundle.project,
      sources: await answerSources(bundle, base, observation),
      independent_rubric: rubric,
    });
    if (Buffer.byteLength(canonicalJSON(state), 'utf8') > MAX_JUDGE_STATE_BYTES)
      throw new Error(
        `A judge state exceeds ${MAX_JUDGE_STATE_BYTES} bytes; nothing is truncated or sent`,
      );
    states[observation.observation_id] = state;
  }
  const count = Object.keys(states).length;
  if (!count) throw new Error('The run has no complete captured answers to judge');
  if (count > MAX_JUDGE_STATES)
    throw new Error(
      `${count} judge states exceed the ${MAX_JUDGE_STATES}-state bound; none dropped`,
    );
  if (count > maxJudgeCalls)
    throw new Error(
      `${count} judge states exceed --max-judge-calls ${maxJudgeCalls}; no state is dropped`,
    );
  const body: Omit<JudgePlan, 'plan_digest'> = {
    version: PLAN_VERSION,
    base_run: base,
    base_run_seal_sha256: baseSeal,
    experiment_id: exp.experiment_id!,
    run_id: bundle.gradeSet!.run_id,
    parent_grade_set_id: bundle.gradeSet!.grade_set_id,
    configuration: OMP_JUDGE_CONFIG,
    grader: {
      mode: 'model',
      rubric_id: exp.grader.rubric_id,
      rubric_digest: exp.grader.rubric_digest,
      dimensions: exp.grader.dimensions,
      provider: OMP_JUDGE_CONFIG.provider,
      model: OMP_JUDGE_CONFIG.model,
      configuration_digest: OMP_JUDGE_CONFIG.configuration_digest,
    },
    calibration: { version: CALIBRATION_VERSION, status: 'proposed', receipt_ref: null },
    questions: buildJudgeQuestions(),
    states,
    deterministic_observations: deterministic.sort(),
    max_judge_calls: maxJudgeCalls,
    limits: {
      max_states: MAX_JUDGE_STATES,
      max_state_bytes: MAX_JUDGE_STATE_BYTES,
      retries: 0,
      concurrency: 1,
      cost: 'unknown',
    },
    public_semantic_claims_allowed: false,
    created_at: createdAt,
  };
  return { ...body, plan_digest: digest(body) };
}

/** Offline. Freezes the exact judge input; no host or network call happens here. */
export async function prepareJudge(
  run: string,
  output: string,
  options: { authorize: boolean; maxJudgeCalls: number },
): Promise<{
  directory: string;
  plan_digest: string;
  states: number;
  deterministic_observations: number;
  max_judge_calls: number;
}> {
  if (options.authorize !== true)
    throw new Error('Judge preparation requires --authorize; it permits host judge calls');
  const base = await realpath(resolve(run));
  const requested = resolve(output);
  const outside = (root: string, path: string) => {
    const rel = relative(root, path);
    if (!rel || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)))
      throw new Error('Judge output must be a new directory outside the base run');
  };
  // Check before creating any parent so the base run never gains a directory.
  outside(resolve(run), requested);
  outside(base, requested);
  const plan = await derivePlan(base, options.maxJudgeCalls, new Date().toISOString());
  await privateDirectory(dirname(requested));
  const destination = join(await realpath(dirname(requested)), basename(requested));
  outside(base, destination);
  await mkdir(destination, { recursive: false, mode: 0o700 });
  await writeJSON(join(destination, 'plan.json'), plan);
  // The directory stays writable for the host bridge's dispatch marker and results.
  await chmod(join(destination, 'plan.json'), 0o400);
  return {
    directory: destination,
    plan_digest: plan.plan_digest,
    states: Object.keys(plan.states).length,
    deterministic_observations: plan.deterministic_observations.length,
    max_judge_calls: plan.max_judge_calls,
  };
}

/** Offline. Returns the stored plan only when it is exactly re-derivable from its sealed base run. */
export async function inspectJudge(input: string): Promise<JudgePlan> {
  const stored = object(await readJSON(join(resolve(input), 'plan.json')), 'judge plan');
  if (
    stored.version !== PLAN_VERSION ||
    typeof stored.base_run !== 'string' ||
    !isAbsolute(stored.base_run) ||
    typeof stored.created_at !== 'string' ||
    typeof stored.max_judge_calls !== 'number'
  )
    throw new Error('Invalid judge plan');
  const plan = await derivePlan(stored.base_run, stored.max_judge_calls, stored.created_at);
  if (canonicalJSON(stored) !== canonicalJSON(plan))
    throw new Error('Judge plan does not match its sealed base run');
  return plan;
}

async function readHost(directory: string, plan: JudgePlan): Promise<HostCapture> {
  const files: Record<string, string> = {};
  const read = async (name: string) => {
    const bytes = await readBytes(join(directory, name));
    files[name] = sha256(bytes);
    return bytes;
  };
  if (canonicalJSON(parseJSON(await read('plan.json'))) !== canonicalJSON(plan))
    throw new Error('Judge plan changed during finalization');
  const dispatch = object(parseJSON(await read('dispatch.json')), 'dispatch marker');
  if (
    keys(dispatch) !== 'concurrency,plan_digest,retries,started_at' ||
    dispatch.plan_digest !== plan.plan_digest ||
    dispatch.retries !== 0 ||
    dispatch.concurrency !== 1 ||
    typeof dispatch.started_at !== 'number' ||
    !Number.isFinite(dispatch.started_at) ||
    dispatch.started_at < 0
  )
    throw new Error('Invalid dispatch marker');
  const results = object(parseJSON(await read('host-results.json')), 'host results');
  if (
    keys(results) !== 'items,plan_digest,status,version' ||
    results.version !== RESULTS_VERSION ||
    results.plan_digest !== plan.plan_digest
  )
    throw new Error('Host results do not match this plan');
  const items = object(results.items, 'host result items');
  if (
    Object.keys(items).length !== Object.keys(plan.states).length ||
    Object.keys(plan.states).some((id) => !Object.hasOwn(items, id))
  )
    throw new Error('Host results must cover exactly the prepared states');
  for (const value of Object.values(items)) {
    const item = object(value, 'host result item');
    const model = item.model;
    if (
      typeof item.ok !== 'boolean' ||
      (model !== undefined &&
        model !== null &&
        (typeof model !== 'string' || model.length > 200)) ||
      Object.keys(item).some((key) => !['ok', 'answers', 'error', 'model'].includes(key)) ||
      (item.ok
        ? !('answers' in item) || 'error' in item
        : 'answers' in item || typeof item.error !== 'string' || !HOST_ERROR.test(item.error))
    )
      throw new Error('Invalid host result item');
  }
  const status = object(results.status, 'host status');
  for (const [key, value] of Object.entries(status))
    if (
      !Object.hasOwn(STATUS_KEYS, key) ||
      (key === 'cancellation_unconfirmed' && typeof value !== 'boolean') ||
      (key === 'cost' &&
        value !== null &&
        (typeof value !== 'number' || !Number.isFinite(value) || value < 0))
    )
      throw new Error('Invalid host status');
  if (await exists(join(directory, 'batch.json'))) {
    const batch = object(parseJSON(await read('batch.json')), 'batch marker');
    if (
      keys(batch) !== 'batch_id,plan_digest' ||
      batch.plan_digest !== plan.plan_digest ||
      !['string', 'number'].includes(typeof batch.batch_id)
    )
      throw new Error('Invalid batch marker');
  }
  if (await exists(join(directory, 'host-events.jsonl'))) {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await read('host-events.jsonl'));
    const seen = new Set<string>();
    for (const line of text.split('\n').filter((row) => row.trim())) {
      const event = object(parseJSON(line), 'host event');
      if (
        keys(event) !== 'item,key' ||
        typeof event.key !== 'string' ||
        !Object.hasOwn(items, event.key) ||
        seen.has(event.key) ||
        canonicalJSON(event.item) !== canonicalJSON(items[event.key])
      )
        throw new Error('Host events disagree with host results');
      seen.add(event.key);
    }
  }
  return { items: items as Record<string, HostItem>, status, files };
}

/** Pure offline derivation from the plan and saved host answers; finish and replay share it. */
async function deriveGrades(
  plan: JudgePlan,
  host: HostCapture,
  createdAt: string,
): Promise<Derived> {
  const base = plan.base_run;
  const bundle = await loadBundle(base);
  const { rubric } = await loadProject(base);
  const parent = bundle.gradeSet!;
  const deterministic = new Map(gradeBundle(bundle).map((j) => [j.observation_id, j]));
  const judgements: Judgement[] = [];
  const artifacts: ArtifactReceipt[] = [];
  const receipts = new Map<string, string>();
  const statuses: JudgeReceipt['status'][] = [];
  let calls = 0;
  for (const { observation, intent } of selectedRows(bundle)) {
    const id = observation.observation_id;
    const state = plan.states[id];
    if (!state) {
      judgements.push(deterministic.get(id)!);
      continue;
    }
    const item = host.items[id]!;
    const judgementId = `judgement-${digest({ plan_digest: plan.plan_digest, observation_id: id, item })}`;
    let drift = false;
    const adapter: SemanticJudgeInput['adapter'] = {
      provider: plan.grader.provider!,
      model: plan.grader.model!,
      configuration_digest: plan.grader.configuration_digest,
      // Replays the saved host answer; nothing is dispatched from here.
      judge: async (request) => {
        if (canonicalJSON(request) !== canonicalJSON(state)) {
          drift = true;
          throw new Error('Judge request differs from the prepared plan');
        }
        if (!item.ok) throw new Error(item.error);
        let response: unknown;
        try {
          response = hostResponse(request, item.answers);
        } catch {
          // Keep the raw answers in the receipt; core rejects the shape and abstains.
          response = { invalid_host_answers: item.answers ?? null };
        }
        return { response, usage: unknownUsage() };
      },
    };
    const result = await judgeObservation({
      observation,
      intent,
      project: bundle.project,
      grader: plan.grader,
      sources: await answerSources(bundle, base, observation),
      adapter,
      judgement_id: judgementId,
      independent_rubric: rubric,
      calibration: plan.calibration,
      authorize_call: async () => {
        if (++calls > plan.max_judge_calls) throw new Error('Judge call authorization exceeded');
      },
      signal: new AbortController().signal,
      persist_receipt: async (bytes) => {
        const path = `receipts/${judgementId}.json`;
        receipts.set(path, bytes);
        return validateRecord('artifact_receipt', {
          schema_version: 'intent-lab.v1',
          record_type: 'artifact_receipt',
          artifact_id: `judge-receipt-${sha256(bytes)}`,
          kind: 'tool_result',
          path,
          sha256: sha256(bytes),
          media_type: 'application/json',
          captured_at: createdAt,
          confidentiality: 'private',
          is_synthetic: observation.is_synthetic,
        });
      },
    });
    if (drift) throw new Error('Judge request differs from the prepared plan');
    judgements.push(result.judgement);
    artifacts.push(result.artifact);
    statuses.push(result.receipt.status);
  }
  const selected = Object.fromEntries(judgements.map((j) => [j.observation_id, j.judgement_id]));
  const gradeSet: GradeSet = {
    schema_version: 'intent-lab.v1',
    record_type: 'grade_set',
    grade_set_id: `grades-${digest({ plan_digest: plan.plan_digest, created_at: createdAt, selected })}`,
    experiment_id: plan.experiment_id,
    run_id: parent.run_id,
    rubric_id: plan.grader.rubric_id,
    rubric_digest: plan.grader.rubric_digest,
    selected_judgements: selected,
    state: 'complete',
    created_at: createdAt,
    parent_grade_set_id: parent.grade_set_id,
  };
  bundle.judgements = judgements;
  bundle.gradeSet = validateRecord('grade_set', gradeSet);
  bundle.successor = {
    version: 'intent-lab.successor-grading.v1',
    source: 'successor_grade_seal',
    grader: plan.grader,
    max_judge_calls: plan.max_judge_calls,
    base_run_seal_sha256: plan.base_run_seal_sha256,
    plan_digest: plan.plan_digest,
    calibration_version: plan.calibration.version,
    calibration_status: plan.calibration.status,
    artifacts,
  };
  return { bundle, receipts, statuses };
}
/** Every grading output keyed by its path relative to the judge directory. */
function gradingFiles(derived: Derived, report: Report): Map<string, string> {
  const files = new Map<string, string>();
  for (const [path, bytes] of derived.receipts) files.set(`grading/${path}`, bytes);
  files.set('grading/judgements.jsonl', jsonl(derived.bundle.judgements));
  files.set('grading/artifacts.jsonl', jsonl(derived.bundle.successor!.artifacts));
  files.set('grading/grade-set.json', canonicalJSON(derived.bundle.gradeSet) + '\n');
  files.set('grading/report.json', canonicalJSON(report) + '\n');
  files.set('grading/report.md', renderReport(report));
  return files;
}
async function listFiles(root: string, prefix: string): Promise<string[]> {
  const names: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const name = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) names.push(...(await listFiles(join(root, entry.name), name)));
    else if (entry.isFile()) names.push(name);
    else throw new Error('Judge grading output contains a non-file entry');
  }
  return names;
}

/**
 * Offline. Turns the saved host answers into a new sealed successor grade set and report
 * under DIR/grading. The base run is never written. Repeatable only until grading/ exists.
 */
export async function finishJudge(input: string): Promise<{
  sealed: true;
  grading: string;
  report_digest: string;
  grade_set_id: string;
  model_judgements: number;
  deterministic_judgements: number;
  judge_errors: number;
  invalid_responses: number;
  host_status: Record<string, unknown>;
  public_semantic_claims_allowed: false;
}> {
  const directory = await realpath(resolve(input));
  const target = join(directory, 'grading');
  if (await exists(target))
    throw new Error('Judge results are already finalized; use judge replay');
  const plan = await inspectJudge(directory);
  const host = await readHost(directory, plan);
  const derived = await deriveGrades(plan, host, new Date().toISOString());
  const staging = join(directory, `.grading-${randomUUID()}.tmp`);
  await mkdir(staging, { recursive: false, mode: 0o700 });
  try {
    for (const [path, bytes] of derived.receipts) await writeExclusive(join(staging, path), bytes);
    await verifyBundle(derived.bundle, plan.base_run, staging);
    const report = buildReport(derived.bundle);
    const outputs = gradingFiles(derived, report);
    for (const [name, bytes] of outputs)
      if (!derived.receipts.has(name.slice('grading/'.length)))
        await writeExclusive(join(staging, name.slice('grading/'.length)), bytes);
    const files: Record<string, string> = { ...host.files };
    for (const [name, bytes] of outputs) files[name] = sha256(bytes);
    await writeJSON(join(staging, 'grade-seal.json'), {
      version: SEAL_VERSION,
      base_run_seal_sha256: plan.base_run_seal_sha256,
      plan_digest: plan.plan_digest,
      report_digest: report.report_digest,
      files,
      digest: digest(files),
    } satisfies GradeSeal);
    await rename(staging, target);
    for (const name of await listFiles(target, 'grading'))
      await chmod(join(directory, name), 0o400);
    await chmod(join(target, 'receipts'), 0o500);
    await chmod(target, 0o500);
    return {
      sealed: true,
      grading: target,
      report_digest: report.report_digest,
      grade_set_id: derived.bundle.gradeSet!.grade_set_id,
      model_judgements: derived.statuses.length,
      deterministic_judgements: derived.bundle.judgements.length - derived.statuses.length,
      judge_errors: derived.statuses.filter((s) => s === 'judge_error').length,
      invalid_responses: derived.statuses.filter((s) => s === 'invalid_response').length,
      host_status: host.status,
      public_semantic_claims_allowed: false,
    };
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

/** Offline. Proves base and grade seals, then recomputes every grading output without host calls. */
export async function replayJudge(input: string): Promise<Report> {
  const directory = await realpath(resolve(input));
  const plan = await inspectJudge(directory);
  const seal = object(await readJSON(join(directory, 'grading', 'grade-seal.json')), 'grade seal');
  const files = object(seal.files, 'grade seal files');
  if (
    keys(seal) !== 'base_run_seal_sha256,digest,files,plan_digest,report_digest,version' ||
    seal.version !== SEAL_VERSION ||
    seal.base_run_seal_sha256 !== plan.base_run_seal_sha256 ||
    seal.plan_digest !== plan.plan_digest ||
    seal.digest !== digest(files)
  )
    throw new Error('Invalid judge grade seal');
  for (const [name, hash] of Object.entries(files))
    if (
      typeof hash !== 'string' ||
      sha256(await readBytes(await evidencePath(directory, name))) !== hash
    )
      throw new Error(`Judge evidence digest mismatch: ${name}`);
  const host = await readHost(directory, plan);
  // Optional raw host files must exist exactly when sealed; a later addition is tampering.
  const sealedHost = Object.keys(files).filter((name) => !name.startsWith('grading/'));
  if (
    sealedHost.length !== Object.keys(host.files).length ||
    sealedHost.some((name) => files[name] !== host.files[name])
  )
    throw new Error('Judge host evidence inventory mismatch');
  const gradeSet = await readRecord('grade_set', join(directory, 'grading', 'grade-set.json'));
  const derived = await deriveGrades(plan, host, gradeSet.created_at);
  await verifyBundle(derived.bundle, plan.base_run, join(directory, 'grading'));
  const report = buildReport(derived.bundle);
  const expected = gradingFiles(derived, report);
  const sealedGrading = Object.keys(files).filter((name) => name.startsWith('grading/'));
  if (
    sealedGrading.length !== expected.size ||
    [...expected].some(([name, bytes]) => files[name] !== sha256(bytes))
  )
    throw new Error('Judge grading outputs do not reproduce');
  const present = (await listFiles(join(directory, 'grading'), 'grading')).sort();
  if (present.join('\n') !== [...sealedGrading, 'grading/grade-seal.json'].sort().join('\n'))
    throw new Error('Judge grading directory contains unsealed files');
  if (report.report_digest !== seal.report_digest)
    throw new Error('Judge report does not reproduce');
  return report;
}
