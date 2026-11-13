import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { canonicalJSON, digest, parseJSON, sha256 } from './contracts/json.ts';
import { DIMENSIONS, validateRecord, type RecordMap } from './contracts/validate.ts';
import {
  conditionDigest,
  experimentDigest,
  graderDigest,
  slotId,
  validateBundleRecords,
  validateDraftExperiment,
  validateExperiment,
  verifyBundle,
  type Bundle,
} from './integrity.ts';
import { buildReport, renderReport } from './report.ts';

const fixtureRoot = fileURLToPath(
  new URL('../../../docs/references/intent-lab-spec/examples/maple-docs/', import.meta.url),
);
const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});
function rebind(bundle: Bundle): void {
  const exp = bundle.experiment;
  exp.manifest_digest = experimentDigest(exp);
  exp.experiment_id = `exp-${exp.manifest_digest}`;
  for (const observation of bundle.observations) observation.experiment_id = exp.experiment_id;
  for (const disposition of bundle.dispositions) disposition.experiment_id = exp.experiment_id;
  if (bundle.gradeSet) bundle.gradeSet.experiment_id = exp.experiment_id;
  for (const judgement of bundle.judgements)
    judgement.input_digest = digest(
      bundle.observations.find((o) => o.observation_id === judgement.observation_id)!,
    );
}
async function fixture(): Promise<{ bundle: Bundle; root: string }> {
  const root = await mkdtemp(join(tmpdir(), 'intent-core-'));
  temps.push(root);
  const one = async <K extends keyof RecordMap>(file: string, kind: K) =>
    validateRecord(kind, parseJSON(await readFile(join(fixtureRoot, file))));
  const rows = async <K extends keyof RecordMap>(file: string, kind: K) =>
    (await readFile(join(fixtureRoot, file), 'utf8'))
      .trimEnd()
      .split('\n')
      .map((line) => validateRecord(kind, parseJSON(line)));
  const bundle: Bundle = {
    project: await one('project.json', 'project'),
    cases: await rows('intents.jsonl', 'intent_case'),
    sources: await rows('sources.jsonl', 'source_receipt'),
    artifacts: await rows('artifacts.jsonl', 'artifact_receipt'),
    recipes: (parseJSON(await readFile(join(fixtureRoot, 'recipes.json'))) as unknown[]).map(
      (row) => validateRecord('recipe', row),
    ),
    experiment: await one('experiment.frozen.json', 'experiment'),
    observations: await rows('observations.jsonl', 'observation'),
    dispositions: await rows('dispositions.jsonl', 'slot_disposition'),
    judgements: await rows('judgements.jsonl', 'judgement'),
    gradeSet: await one('grade-set.json', 'grade_set'),
    outcomes: await rows('outcomes.jsonl', 'outcome'),
  };
  // The archived handoff omits snapshot hashes and contradicts its unknown-outcome recipe binding.
  // The runnable example fixes both; this test derives a successor without changing the archive.
  for (const outcome of bundle.outcomes)
    if (outcome.predicate_id === 'real-developer-import') outcome.recipe_id = null;
  for (const file of [
    ...Object.keys(bundle.experiment.input_digests),
    'source-quickstart.md',
    'recipe-result.json',
  ]) {
    const bytes = await readFile(join(fixtureRoot, file));
    await writeFile(join(root, file), bytes);
    bundle.experiment.input_digests[file] = sha256(bytes);
  }
  rebind(bundle);
  return { bundle, root };
}

describe('frozen content and strict schema', () => {
  test('binds condition, case, slot, grader and experiment while excluding only first-freeze time', async () => {
    const { bundle } = await fixture();
    const exp = bundle.experiment;
    validateExperiment(exp, bundle.cases);
    const baseline = experimentDigest(exp);
    exp.frozen_at = '2026-11-12T00:00:00Z';
    expect(experimentDigest(exp)).toBe(baseline);
    expect(graderDigest(exp.grader)).toBe(exp.grader.configuration_digest);
    const condition = exp.conditions[0]!;
    expect(conditionDigest(condition)).toBe(condition.configuration_digest);
    expect(slotId(exp.project_id, bundle.cases[0]!, condition, 1)).toBe(exp.slots[0]!.slot_id);
    bundle.cases[0]!.prompt += ' changed';
    expect(() => validateExperiment(exp, bundle.cases)).toThrow('slot digest');
  });
  test('draft readiness is distinct from valid frozen execution identity', async () => {
    const { bundle } = await fixture();
    const draft = bundle.experiment;
    draft.state = 'draft';
    draft.experiment_id = null;
    draft.manifest_digest = null;
    draft.frozen_at = null;
    const condition = draft.conditions[0]!;
    condition.mode = 'live';
    condition.qualification = 'unqualified';
    condition.retrieval_mode = 'live_web';
    condition.configuration_digest = conditionDigest(condition);
    draft.budget.cost_limit_kind = 'controller_dispatch_cap';
    for (const slot of draft.slots)
      slot.slot_id = slotId(
        draft.project_id,
        bundle.cases.find((c) => c.case_id === slot.case_id)!,
        condition,
        slot.repetition,
      );
    expect(() => validateDraftExperiment(draft, bundle.cases)).not.toThrow();
    expect(() => validateExperiment(draft, bundle.cases)).toThrow('not frozen');
    draft.state = 'frozen';
    draft.frozen_at = '2026-11-12T00:00:00Z';
    draft.manifest_digest = experimentDigest(draft);
    draft.experiment_id = `exp-${draft.manifest_digest}`;
    expect(() => validateExperiment(draft, bundle.cases)).toThrow('unqualified live');
  });
  test('rejects unknown keys, invalid domains, malformed dates and non-JSON values', async () => {
    const { bundle } = await fixture();
    expect(() => validateRecord('project', { ...bundle.project, typo: true })).toThrow(
      'INVALID_RECORD',
    );
    for (const domain of [
      'https://maple.example',
      'maple.example/secret',
      'user@maple.example',
      '*.example',
      'bad_name.example',
      '-bad.example',
      'maple.example:443',
      'a..example',
      'a'.repeat(64) + '.example',
    ]) {
      expect(() =>
        validateRecord('project', {
          ...bundle.project,
          entity: { ...bundle.project.entity!, domains: [domain] },
        }),
      ).toThrow('INVALID_RECORD');
    }
    expect(() =>
      validateRecord('source_receipt', {
        ...bundle.sources[0]!,
        captured_at: '2026-02-30T00:00:00Z',
      }),
    ).toThrow();
    expect(() =>
      validateRecord('observation', {
        ...bundle.observations[0]!,
        usage: { ...bundle.observations[0]!.usage, observed_total_cost: NaN },
      }),
    ).toThrow('INVALID_JSON');
    expect(() =>
      validateRecord('project', { ...bundle.project, data_provenance: 'measured' }),
    ).toThrow();
  });
});

describe('complete evidence accounting', () => {
  test('Maple yields exact denominators and preserves alternative success and real-outcome unknown', async () => {
    const { bundle, root } = await fixture();
    await verifyBundle(bundle, root);
    const report = buildReport(bundle);
    const c = report.overall.counts;
    expect([c.planned, c.valid_answers, c.budget_failures, c.technical_failures]).toEqual([
      4, 2, 1, 1,
    ]);
    expect(report.overall.capture_coverage).toMatchObject({
      numerator: 3,
      denominator: 4,
      value: 0.75,
    });
    expect(report.overall.mention_rate).toMatchObject({ numerator: 1, denominator: 2, value: 0.5 });
    expect(report.overall.discovery_yield).toMatchObject({
      numerator: 1,
      denominator: 4,
      value: 0.25,
    });
    expect(report.overall.answer_dimensions.user_task_satisfied.pass).toBe(2);
    expect(report.overall.selected_dimensions.user_task_satisfied.fail).toBe(1);
    expect(report.outcomes.unknown).toBe(1);
    expect(report.costs.actual_total).toBe(0);
    expect(buildReport(bundle).report_digest).toBe(report.report_digest);
    expect(renderReport(report)).toContain('Synthetic fixture');
    expect(renderReport(report)).toContain('3/4');
    expect(canonicalJSON(report)).not.toContain('recipe-result.json');
    expect(canonicalJSON(report)).not.toContain(root);
  });
  test('missing, duplicate, undeclared and wrong-run records cannot produce reports', async () => {
    const { bundle } = await fixture();
    const mutations: ((b: Bundle) => void)[] = [
      (b) => {
        b.dispositions.pop();
      },
      (b) => {
        b.dispositions.push(structuredClone(b.dispositions[0]!));
      },
      (b) => {
        b.observations.pop();
      },
      (b) => {
        b.observations.push(structuredClone(b.observations[0]!));
      },
      (b) => {
        b.observations[0]!.slot_id = 'undeclared';
      },
      (b) => {
        b.observations[0]!.run_id = 'other-run';
      },
      (b) => {
        b.dispositions[0]!.attempt_ids = [];
      },
      (b) => {
        b.dispositions[0]!.selected_observation_id = b.observations[1]!.observation_id;
      },
      (b) => {
        b.observations[0]!.answer!.text += ' tampered';
      },
      (b) => {
        b.observations[0]!.receipt_refs.push('unknown-source');
      },
      (b) => {
        b.sources.push(structuredClone(b.sources[0]!));
      },
      (b) => {
        b.artifacts.push(structuredClone(b.artifacts[0]!));
      },
      (b) => {
        b.experiment.conditions[0]!.settings.bad = true;
      },
      (b) => {
        b.experiment.budget.max_total_cost = 50;
      },
    ];
    for (const mutate of mutations) {
      const changed = structuredClone(bundle);
      mutate(changed);
      expect(() => buildReport(changed)).toThrow();
    }
  });
  test('seven dimensions and exactly selected grades cannot be omitted or cherry-picked implicitly', async () => {
    const { bundle } = await fixture();
    const mutations: ((b: Bundle) => void)[] = [
      (b) => {
        b.gradeSet = null;
      },
      (b) => {
        b.gradeSet!.state = 'partial';
      },
      (b) => {
        b.judgements.pop();
      },
      (b) => {
        b.judgements.push(structuredClone(b.judgements[0]!));
      },
      (b) => {
        delete b.gradeSet!.selected_judgements[b.observations[0]!.observation_id];
      },
      (b) => {
        b.gradeSet!.selected_judgements['nonexistent'] = b.judgements[0]!.judgement_id;
      },
      (b) => {
        b.judgements[0]!.input_digest = '0'.repeat(64);
      },
      (b) => {
        b.judgements[0]!.rubric_digest = '0'.repeat(64);
      },
      (b) => {
        delete (b.judgements[0]!.dimensions as Partial<(typeof b.judgements)[0]['dimensions']>)
          .entity_cited;
      },
      (b) => {
        b.judgements[0]!.dimensions.claim_supported.evidence_refs = ['missing'];
      },
      (b) => {
        b.judgements[0]!.dimensions.claim_supported.evidence_refs = [
          b.observations[1]!.observation_id,
        ];
      },
      (b) => {
        b.judgements[2]!.dimensions.entity_mentioned.verdict = 'pass';
      },
      (b) => {
        b.judgements[3]!.dimensions.user_task_satisfied.verdict = 'pass';
      },
    ];
    for (const mutate of mutations) {
      const changed = structuredClone(bundle);
      mutate(changed);
      expect(() => validateBundleRecords(changed)).toThrow();
    }
    const successor = structuredClone(bundle.judgements[0]!);
    successor.judgement_id = 'explicit-successor';
    bundle.judgements.push(successor);
    bundle.gradeSet!.selected_judgements[successor.observation_id] = successor.judgement_id;
    expect(() => validateBundleRecords(bundle)).not.toThrow();
  });
  test('undispatched slots need no invented observation or judgement and remain denominator losses', async () => {
    const { bundle } = await fixture();
    const removed = bundle.observations.pop()!;
    const disposition = bundle.dispositions.find((d) => d.slot_id === removed.slot_id)!;
    disposition.attempt_ids = [];
    disposition.selected_observation_id = null;
    disposition.status = 'skipped_budget';
    bundle.judgements = bundle.judgements.filter(
      (j) => j.observation_id !== removed.observation_id,
    );
    delete bundle.gradeSet!.selected_judgements[removed.observation_id];
    const report = buildReport(bundle);
    expect(report.overall.capture_coverage.value).toBe(0.5);
    expect(report.overall.counts.skipped_budget).toBe(1);
    expect(report.overall.counts.planned).toBe(4);
  });
  test('retry selects dispatch-first technically valid evidence, keeps failure costs and forbids quality retries', async () => {
    const { bundle } = await fixture();
    const failed = bundle.observations[2]!;
    bundle.experiment.retry_policy = {
      max_attempts_per_slot: 2,
      selection: 'first_technically_valid',
    };
    bundle.experiment.budget.max_total_attempts = 5;
    const retry = structuredClone(bundle.observations[1]!);
    retry.observation_id = 'recovery-observation';
    retry.attempt_id = 'recovery-attempt';
    retry.slot_id = failed.slot_id;
    retry.attempt_index = 2;
    retry.started_at = '2026-11-11T00:00:03Z';
    retry.finished_at = '2026-11-11T00:00:04Z';
    bundle.observations.push(retry);
    const disposition = bundle.dispositions[2]!;
    disposition.attempt_ids.push(retry.attempt_id);
    disposition.selected_observation_id = retry.observation_id;
    disposition.status = retry.status;
    disposition.closed_at = '2026-11-11T00:00:05Z';
    const judgement = structuredClone(bundle.judgements[1]!);
    judgement.judgement_id = 'recovery-judgement';
    judgement.observation_id = retry.observation_id;
    for (const dimension of DIMENSIONS)
      judgement.dimensions[dimension].evidence_refs = [retry.observation_id];
    bundle.judgements.push(judgement);
    delete bundle.gradeSet!.selected_judgements[failed.observation_id];
    bundle.gradeSet!.selected_judgements[retry.observation_id] = judgement.judgement_id;
    rebind(bundle);
    const report = buildReport(bundle);
    expect(report.overall.first_attempt_coverage.value).toBe(0.75);
    expect(report.overall.recovered_coverage.value).toBe(0.25);
    expect(report.costs.subject.records).toBe(5);
    expect(report.overall.capture_coverage.value).toBe(1);
    disposition.selected_observation_id = failed.observation_id;
    expect(() => buildReport(bundle)).toThrow('selection');
    disposition.selected_observation_id = retry.observation_id;
    failed.status = 'task_budget_exhausted';
    failed.error = null;
    rebind(bundle);
    expect(() => buildReport(bundle)).toThrow('retry of nontechnical');
  });
  test('public reporting withholds raw paths, answers and credentials', async () => {
    const { bundle } = await fixture();
    bundle.project.operator_objective =
      'Fix /unusual-private-root/notes.txt using API_KEY=private-value Bearer private-bearer';
    const report = buildReport(bundle);
    const text = canonicalJSON(report) + renderReport(report);
    for (const secret of [
      '/unusual-private-root/',
      'private-value',
      'private-bearer',
      bundle.observations[0]!.answer!.text,
    ])
      expect(text).not.toContain(secret);
  });
  test('unknown charges stay null and estimates never inflate known actual totals', async () => {
    const { bundle } = await fixture();
    bundle.observations[0]!.usage.observed_total_cost = null;
    bundle.observations[0]!.usage.estimated_total_cost = 1.25;
    rebind(bundle);
    const report = buildReport(bundle);
    expect(report.costs.actual_total).toBeNull();
    expect(report.costs.known_actual_total).toBe(0);
    expect(report.costs.estimated_only_total).toBe(1.25);
  });
});

describe('receipt and frozen-file integrity', () => {
  test('changed source bytes or recipe result invalidate replay even if all grades remain', async () => {
    const { bundle, root } = await fixture();
    await writeFile(join(root, 'source-quickstart.md'), 'tampered content');
    await expect(verifyBundle(bundle, root)).rejects.toThrow('digest mismatch');
  });
  test('missing evidence and changed frozen recipe cannot be hidden behind unchanged hashes', async () => {
    const { bundle, root } = await fixture();
    await rm(join(root, 'recipe-result.json'));
    await expect(verifyBundle(bundle, root)).rejects.toThrow();
    const changed = structuredClone(bundle);
    changed.recipes[0]!.success_predicate.expected = 'forged';
    expect(() => validateBundleRecords(changed)).not.toThrow(); // Cross-record IDs alone are insufficient; disk binding is mandatory.
    await expect(verifyBundle(changed, root)).rejects.toThrow();
  });
  test('appended runtime receipts still reject traversal and symlinks', async () => {
    const { bundle, root } = await fixture();
    const extra = structuredClone(bundle.artifacts[0]!);
    extra.artifact_id = 'runtime-malicious';
    extra.path = '../outside.json';
    bundle.artifacts.push(extra);
    await expect(verifyBundle(bundle, root)).rejects.toThrow('unsafe evidence path');
    await symlink(join(root, 'recipe-result.json'), join(root, 'alias.json'));
    extra.path = 'alias.json';
    await expect(verifyBundle(bundle, root)).rejects.toThrow('symlink evidence path');
  });
  test('duplicate JSON artifact keys are invalid even when byte hash matches', async () => {
    const { bundle, root } = await fixture();
    const bytes = '{"success":true,"success":false}';
    await writeFile(join(root, 'malicious.json'), bytes);
    bundle.artifacts.push({
      ...bundle.artifacts[0]!,
      artifact_id: 'duplicate-key-artifact',
      path: 'malicious.json',
      sha256: sha256(bytes),
    });
    await expect(verifyBundle(bundle, root)).rejects.toThrow('duplicate object key');
  });
  test('a false semantic envelope cannot witness recipe success', async () => {
    const { bundle, root } = await fixture();
    const bytes = '{"success":false}';
    await writeFile(join(root, 'failed.json'), bytes);
    bundle.artifacts.push({
      ...bundle.artifacts[0]!,
      artifact_id: 'failed-result',
      path: 'failed.json',
      sha256: sha256(bytes),
    });
    bundle.judgements[0]!.dimensions.recipe_completed.evidence_refs = ['failed-result'];
    await expect(verifyBundle(bundle, root)).rejects.toThrow('failed recipe envelope');
  });
  test('same-byte hashes do not authorize different normalized frozen inputs', async () => {
    const { bundle, root } = await fixture();
    bundle.project.operator_objective = 'changed';
    await expect(verifyBundle(bundle, root)).rejects.toThrow('frozen project changed');
  });
});
