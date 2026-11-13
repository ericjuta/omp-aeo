import { test, expect } from 'bun:test';
import { chmod, mkdtemp, readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { removeTemporary } from '../../../test/temporary.ts';
import { initProject, freezeProject } from '../src/project/index.ts';
import { runExperiment, replayRun, loadBundle } from '../src/runner.ts';
import { prepareJudge, inspectJudge, finishJudge, replayJudge } from '../src/judge.ts';
import { exists } from '../src/io.ts';
import { canonicalJSON } from '../../core/src/contracts/json.ts';
import type { Judgement } from '../../core/src/contracts/types.ts';
import { validateBundleRecords, verifyBundle, type Bundle } from '../../core/src/integrity.ts';
import { OMP_JUDGE_CONFIG } from '../../omp/src/judge.ts';

const repo = resolve(import.meta.dir, '../../..');
type Choice = 'pass' | 'fail' | 'inconclusive' | 'not_applicable';
function answer(choice: Choice, p: number) {
  const probabilities = { pass: 0, fail: 0, inconclusive: 0, not_applicable: 0 };
  probabilities[choice] = p;
  probabilities[choice === 'inconclusive' ? 'fail' : 'inconclusive'] += 1 - p;
  return { choice, probabilities, confidence: p };
}
const answers = (rows: Record<string, [Choice, number]>) =>
  Object.fromEntries(Object.entries(rows).map(([k, [c, p]]) => [k, answer(c, p)]));
const good = answers({
  entity_recommended: ['pass', 0.95],
  claim_supported: ['fail', 0.9],
  useful_next_step: ['pass', 0.9],
  user_task_satisfied: ['pass', 0.6],
});

/** Sealed four-slot Maple run: two answers, one provider error, one budget failure. */
async function sealedRun(root: string) {
  const project = join(root, 'project');
  await initProject('maple-docs', project);
  return (await runExperiment(await freezeProject(project), { output: join(root, 'run') })).run;
}
async function host(
  dir: string,
  plan: { plan_digest: string },
  items: Record<string, unknown>,
  status: Record<string, unknown> = { done: 2, total: 2, running: 0, cost: null },
) {
  await writeFile(
    join(dir, 'dispatch.json'),
    JSON.stringify({
      plan_digest: plan.plan_digest,
      started_at: 1794575251.5,
      retries: 0,
      concurrency: 1,
    }),
  );
  await writeFile(
    join(dir, 'host-results.json'),
    JSON.stringify({
      version: 'intent-lab.omp-judge-results.v1',
      plan_digest: plan.plan_digest,
      items,
      status,
    }),
  );
}
async function judgementsOf(dir: string): Promise<Map<string, Judgement>> {
  const text = await readFile(join(dir, 'grading', 'judgements.jsonl'), 'utf8');
  return new Map(
    text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Judgement)
      .map((j) => [j.observation_id, j]),
  );
}
async function tamper(path: string, change: (text: string) => string) {
  const original = await readFile(path, 'utf8');
  await chmod(join(path, '..'), 0o700);
  await chmod(path, 0o600);
  await writeFile(path, change(original));
  return async () => writeFile(path, original);
}

test('OMP judge role grades a sealed run as a separately sealed successor', async () => {
  const root = await mkdtemp(join(tmpdir(), 'intent-judge-'));
  try {
    const run = await sealedRun(root);
    const baseSeal = await readFile(join(run, 'run-seal.json'));
    const baseReport = await replayRun(run);
    const base = await loadBundle(run);
    const byStatus = (s: string) => base.observations.find((o) => o.status === s)!.observation_id;
    const dir = join(root, 'judge');
    const prepared = await prepareJudge(run, dir, { authorize: true, maxJudgeCalls: 2 });
    expect(prepared).toMatchObject({
      states: 2,
      deterministic_observations: 2,
      max_judge_calls: 2,
    });
    const plan = await inspectJudge(dir);
    expect(plan).toEqual(JSON.parse(await readFile(join(dir, 'plan.json'), 'utf8')));
    expect(plan.deterministic_observations.sort()).toEqual(
      [byStatus('provider_error'), byStatus('task_budget_exhausted')].sort(),
    );
    expect(plan.configuration).toEqual(OMP_JUDGE_CONFIG);
    expect(Object.keys(plan.questions).sort()).toEqual([
      'claim_supported',
      'entity_recommended',
      'useful_next_step',
      'user_task_satisfied',
    ]);
    // The bridge parses inspect stdout as the plan itself, with nothing else printed.
    const cli = Bun.spawnSync({
      cmd: [process.execPath, 'packages/cli/src/index.ts', 'judge', 'inspect', '--input', dir],
      cwd: repo,
    });
    expect(cli.exitCode).toBe(0);
    expect(cli.stdout.toString()).toBe(`${canonicalJSON(plan)}\n`);
    const ids = Object.keys(plan.states);
    const cited = ids.find((id) => plan.states[id]!.answer.startsWith('Maple CSV'));
    const other = ids.find((id) => id !== cited);
    expect(plan.states[cited!]!.sources.some((s) => s.current && s.text)).toBe(true);
    const items = {
      [cited!]: { ok: true, answers: good, model: 'host-reported-model' },
      [other!]: { ok: false, error: 'HOST_JUDGE_FAILED', model: null },
    };
    await host(dir, plan, items);
    await writeFile(
      join(dir, 'batch.json'),
      JSON.stringify({ batch_id: 'b-1', plan_digest: plan.plan_digest }),
    );
    await writeFile(
      join(dir, 'host-events.jsonl'),
      JSON.stringify({ key: cited, item: items[cited!] }) + '\n',
    );

    const summary = await finishJudge(dir);
    expect(summary).toMatchObject({
      sealed: true,
      model_judgements: 2,
      deterministic_judgements: 2,
      judge_errors: 1,
      invalid_responses: 0,
      public_semantic_claims_allowed: false,
    });
    const judgements = await judgementsOf(dir);
    const first = judgements.get(cited!)!;
    expect(first.kind).toBe('model');
    expect(first.judge).toEqual({
      provider: 'omp',
      model: 'judge-role',
      configuration_digest: OMP_JUDGE_CONFIG.configuration_digest,
    });
    expect(first.calibration_version).toBe('omp-judge-role-proposed-v1');
    expect(first.usage.observed_total_cost).toBeNull();
    expect(first.usage.provider_requests).toBeNull();
    // Changed semantic grades relative to the fixture annotations, with low confidence abstaining.
    const fixture = base.judgements.find((j) => j.observation_id === cited)!;
    expect(fixture.dimensions.claim_supported.verdict).toBe('pass');
    expect(first.dimensions.claim_supported.verdict).toBe('fail');
    expect(first.dimensions.entity_recommended.verdict).toBe('pass');
    expect(first.dimensions.useful_next_step.verdict).toBe('pass');
    expect(first.dimensions.user_task_satisfied.verdict).toBe('inconclusive');
    // Host failure abstains; the deterministic absent-entity finding survives.
    const failed = judgements.get(other!)!;
    expect(failed.kind).toBe('model');
    expect(failed.dimensions.useful_next_step.verdict).toBe('inconclusive');
    expect(failed.dimensions.user_task_satisfied.verdict).toBe('inconclusive');
    expect(failed.dimensions.entity_recommended.verdict).toBe('fail');
    // Technical and budget rows stay deterministic and were never sent.
    const technical = judgements.get(byStatus('provider_error'))!;
    expect(technical.kind).toBe('deterministic');
    expect(Object.values(technical.dimensions).every((d) => d.verdict === 'inconclusive')).toBe(
      true,
    );
    const budget = judgements.get(byStatus('task_budget_exhausted'))!;
    expect(budget.kind).toBe('deterministic');
    expect(budget.dimensions.user_task_satisfied.verdict).toBe('fail');
    // Receipts carry the exact request and no fabricated identity or self-judging claim.
    const receipts = (await readFile(join(dir, 'grading', 'artifacts.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(receipts).toHaveLength(2);
    for (const artifact of receipts) {
      const receipt = JSON.parse(await readFile(join(dir, 'grading', artifact.path), 'utf8'));
      expect(receipt.self_judge).toBeNull();
      expect(receipt.calibration_status).toBe('proposed');
      expect(receipt.model).toBe('judge-role');
      expect(receipt.request).toEqual(plan.states[receipt.request.observation_id]);
      expect(JSON.stringify(receipt)).not.toContain('host-reported-model');
    }
    const report = JSON.parse(await readFile(join(dir, 'grading', 'report.json'), 'utf8'));
    expect(report.report_digest).toBe(summary.report_digest);
    expect(report.grading_override).toMatchObject({
      source: 'successor_grade_seal',
      frozen_grader: { mode: 'fixture_annotation' },
      grader: { mode: 'model', provider: 'omp', model: 'judge-role' },
      calibration_status: 'proposed',
      model_judgements: 2,
      deterministic_judgements: 2,
      judge_call_cap: 2,
      public_semantic_claims_allowed: false,
    });
    expect(base.experiment.budget.max_judge_calls).toBe(0);
    expect(report.budget.judge_call_cap).toBe(2);
    expect(report.costs.judge.actual).toBeNull();
    expect(report.overall.counts).toMatchObject({ technical_failures: 1, budget_failures: 1 });
    expect(report.lineage.parent_grade_set_id).toBe(base.gradeSet!.grade_set_id);
    expect(await readFile(join(dir, 'grading', 'report.md'), 'utf8')).toContain('## Grading');

    expect((await replayJudge(dir)).report_digest).toBe(summary.report_digest);
    expect(await readFile(join(run, 'run-seal.json'))).toEqual(baseSeal);
    expect((await replayRun(run)).report_digest).toBe(baseReport.report_digest);
    expect('grading_override' in baseReport).toBe(false);
    await expect(finishJudge(dir)).rejects.toThrow('already finalized');

    // Core accepts the successor only with its own receipts root and exact bindings.
    const bundle: Bundle = await loadBundle(run);
    bundle.judgements = [...judgements.values()];
    bundle.gradeSet = JSON.parse(await readFile(join(dir, 'grading', 'grade-set.json'), 'utf8'));
    bundle.successor = {
      version: 'intent-lab.successor-grading.v1',
      source: 'successor_grade_seal',
      grader: plan.grader,
      max_judge_calls: 2,
      base_run_seal_sha256: plan.base_run_seal_sha256,
      plan_digest: plan.plan_digest,
      calibration_version: plan.calibration.version,
      calibration_status: 'proposed',
      artifacts: receipts,
    };
    await verifyBundle(bundle, run, join(dir, 'grading'));
    await expect(verifyBundle(bundle, run)).rejects.toThrow('successor evidence root');
    const successor = bundle.successor;
    for (const [change, message] of [
      [
        (b: Bundle) => (b.successor = { ...successor, max_judge_calls: 1 }),
        'authorization exceeded',
      ],
      [
        (b: Bundle) =>
          (b.successor = { ...successor, grader: { ...successor.grader, rubric_id: 'other' } }),
        'rubric mismatch',
      ],
      [
        (b: Bundle) => (b.successor = { ...successor, extra: true } as Bundle['successor']),
        'invalid successor grading',
      ],
      [(b: Bundle) => delete b.successor, 'grader mode mismatch'],
      [
        (b: Bundle) =>
          (b.successor = {
            ...successor,
            artifacts: [...receipts, { ...receipts[0], artifact_id: 'orphan' }],
          }),
        'orphan judge receipt',
      ],
      [
        (b: Bundle) => {
          const swapped = base.judgements.find((j) => j.observation_id === cited)!;
          b.judgements = b.judgements.map((j) =>
            j.observation_id === cited ? { ...swapped, kind: 'deterministic' as const } : j,
          );
          b.gradeSet!.selected_judgements[cited!] = swapped.judgement_id;
        },
        'successor grader mode mismatch',
      ],
    ] as const) {
      const changed = structuredClone(bundle);
      change(changed);
      expect(() => validateBundleRecords(changed)).toThrow(message);
    }

    for (const [path, change] of [
      [join(dir, 'grading', 'report.md'), (t: string) => t.replace('## Grading', '## Graded')],
      [
        join(dir, 'host-results.json'),
        (t: string) => t.replace('host-reported-model', 'other-model'),
      ],
      [join(dir, 'host-events.jsonl'), () => ''],
      [
        join(dir, 'grading', 'grade-set.json'),
        (t: string) => t.replace(/"created_at":"[^"]+"/, '"created_at":"2026-11-13T00:00:00.000Z"'),
      ],
    ] as const) {
      const restore = await tamper(path, change);
      await expect(replayJudge(dir)).rejects.toThrow();
      await restore();
    }
    await writeFile(join(dir, 'grading', 'extra.json'), '{}');
    await expect(replayJudge(dir)).rejects.toThrow('unsealed');
    await unlink(join(dir, 'grading', 'extra.json'));
    await unlink(join(dir, 'batch.json'));
    await expect(replayJudge(dir)).rejects.toThrow();
    await writeFile(
      join(dir, 'batch.json'),
      JSON.stringify({ batch_id: 'b-1', plan_digest: plan.plan_digest }),
    );
    expect((await replayJudge(dir)).report_digest).toBe(summary.report_digest);
    const restorePlan = await tamper(join(dir, 'plan.json'), (t) =>
      t.replace('"max_judge_calls":2', '"max_judge_calls":3'),
    );
    await expect(inspectJudge(dir)).rejects.toThrow('does not match');
    await restorePlan();
  } finally {
    await removeTemporary(root);
  }
});

test('judge preparation and saved host results fail closed; malformed answers abstain', async () => {
  const root = await mkdtemp(join(tmpdir(), 'intent-judge-reject-'));
  try {
    const run = await sealedRun(root);
    await expect(
      prepareJudge(run, join(root, 'a'), { authorize: false, maxJudgeCalls: 2 }),
    ).rejects.toThrow('--authorize');
    await expect(
      prepareJudge(run, join(root, 'b'), { authorize: true, maxJudgeCalls: 1 }),
    ).rejects.toThrow('no state is dropped');
    await expect(
      prepareJudge(run, join(root, 'c'), { authorize: true, maxJudgeCalls: 33 }),
    ).rejects.toThrow('max-judge-calls');
    await expect(
      prepareJudge(run, join(run, 'judge'), { authorize: true, maxJudgeCalls: 2 }),
    ).rejects.toThrow('outside the base run');
    for (const name of ['a', 'b', 'c']) expect(await exists(join(root, name))).toBe(false);
    expect(await exists(join(run, 'judge'))).toBe(false);
    const dir = join(root, 'judge');
    await prepareJudge(run, dir, { authorize: true, maxJudgeCalls: 2 });
    await expect(prepareJudge(run, dir, { authorize: true, maxJudgeCalls: 2 })).rejects.toThrow();
    const plan = await inspectJudge(dir);
    const [one, two] = Object.keys(plan.states);
    const valid = {
      [one!]: { ok: true, answers: good, model: null },
      [two!]: { ok: true, answers: good },
    };

    await expect(finishJudge(dir)).rejects.toThrow();
    const rejected: [Record<string, unknown>, string, Record<string, unknown>?][] = [
      [{ [one!]: valid[one!] }, 'cover exactly'],
      [{ ...valid, extra: { ok: false, error: 'HOST_RESULT_UNAVAILABLE' } }, 'cover exactly'],
      [
        { ...valid, [two!]: { ok: false, error: 'provider said sk-secret' } },
        'Invalid host result item',
      ],
      [
        { ...valid, [two!]: { ok: true, answers: good, error: 'HOST_X' } },
        'Invalid host result item',
      ],
      [{ ...valid, [two!]: { ok: true, answers: good, model: 7 } }, 'Invalid host result item'],
      [valid, 'Invalid host status', { cost: -1 }],
      [valid, 'Invalid host status', { secret: 'x' }],
      [valid, 'Invalid host status', { cancellation_unconfirmed: 'yes' }],
    ];
    for (const [items, message, status] of rejected) {
      await host(dir, plan, items, status);
      await expect(finishJudge(dir)).rejects.toThrow(message);
    }
    await host(dir, plan, valid);
    await writeFile(
      join(dir, 'dispatch.json'),
      JSON.stringify({ plan_digest: plan.plan_digest, started_at: 1, retries: 1, concurrency: 1 }),
    );
    await expect(finishJudge(dir)).rejects.toThrow('Invalid dispatch marker');
    await host(dir, { plan_digest: '0'.repeat(64) }, valid);
    await expect(finishJudge(dir)).rejects.toThrow();
    await host(dir, plan, valid);
    const results = await readFile(join(dir, 'host-results.json'), 'utf8');
    await writeFile(
      join(dir, 'host-results.json'),
      results.replace('{"version"', `{"plan_digest":"${plan.plan_digest}","version"`),
    );
    await expect(finishJudge(dir)).rejects.toThrow('duplicate');
    await host(dir, plan, valid);
    await writeFile(
      join(dir, 'host-events.jsonl'),
      JSON.stringify({ key: one, item: { ok: false, error: 'HOST_X' } }) + '\n',
    );
    await expect(finishJudge(dir)).rejects.toThrow('Host events disagree');
    await unlink(join(dir, 'host-events.jsonl'));
    expect(await exists(join(dir, 'grading'))).toBe(false);

    // Malformed host answers are retained in the receipt and abstain, never pass.
    const malformed = structuredClone(good);
    malformed.claim_supported!.probabilities.pass = 0.9;
    await host(dir, plan, { ...valid, [one!]: { ok: true, answers: malformed, model: null } });
    const summary = await finishJudge(dir);
    expect(summary).toMatchObject({ model_judgements: 2, invalid_responses: 1, judge_errors: 0 });
    const bad = (await judgementsOf(dir)).get(one!)!;
    for (const name of ['claim_supported', 'useful_next_step', 'user_task_satisfied'] as const)
      expect(bad.dimensions[name].verdict).toBe('inconclusive');
    const receipts = (await readFile(join(dir, 'grading', 'artifacts.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const bodies = await Promise.all(
      receipts.map(async (a) => JSON.parse(await readFile(join(dir, 'grading', a.path), 'utf8'))),
    );
    const invalid = bodies.find((b) => b.request.observation_id === one)!;
    expect(invalid.status).toBe('invalid_response');
    expect(invalid.response.invalid_host_answers).toEqual(malformed);
    expect((await replayJudge(dir)).report_digest).toBe(summary.report_digest);

    // A changed base run invalidates both the plan and the successor grade set.
    const source = (await loadBundle(run)).sources.find((s) => s.snapshot_path)!;
    await writeFile(join(run, source.snapshot_path!), 'tampered source');
    await expect(inspectJudge(dir)).rejects.toThrow();
    await expect(replayJudge(dir)).rejects.toThrow();
  } finally {
    await removeTemporary(root);
  }
});
