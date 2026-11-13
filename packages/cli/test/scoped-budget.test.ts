import { test, expect } from 'bun:test';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initProject, freezeProject } from '../src/project/index.ts';
import { runExperiment, replayRun } from '../src/runner.ts';
import { conditionDigest } from '../../core/src/integrity.ts';
import { sha256 } from '../../core/src/contracts/json.ts';
import { removeTemporary } from '../../../test/temporary.ts';

for (const scenario of [
  {
    name: 'separate caps permit two unknown-cost attempts',
    scope: 'inference_only',
    cap: 1,
    search: 4,
    requests: 1,
    expected: 2,
  },
  {
    name: 'full reservations cannot exceed inference cap',
    scope: 'inference_only',
    cap: 0.7,
    search: 4,
    requests: 1,
    expected: 1,
  },
  {
    name: 'search cap stops further dispatch',
    scope: 'inference_only',
    cap: 1,
    search: 1,
    requests: 1,
    expected: 1,
  },
  {
    name: 'unknown provider requests still stop dispatch',
    scope: 'inference_only',
    cap: 1,
    search: 4,
    requests: null,
    expected: 1,
  },
  {
    name: 'aggregate policy still stops on unknown cost',
    scope: 'all_services',
    cap: 1,
    search: 4,
    requests: 1,
    expected: 1,
  },
  {
    name: 'scope requires explicit matching authorization',
    scope: 'inference_only',
    cap: 1,
    search: 4,
    requests: 1,
    expected: 0,
    wrongAuthority: true,
  },
])
  test(scenario.name, async () => {
    const root = await mkdtemp(join(tmpdir(), 'intent-scoped-'));
    try {
      const project = join(root, 'project');
      await initProject('brandless', project);
      const draftPath = join(project, 'experiment.draft.json');
      const draft = JSON.parse(await readFile(draftPath, 'utf8'));
      const condition = draft.conditions[0];
      Object.assign(condition, {
        adapter: 'omp_rpc',
        adapter_version: '1.0.0',
        lane: 'controlled_discovery',
        mode: 'live',
        surface: 'controlled_omp',
        provider: 'offline-test',
        model: 'offline-test',
        retrieval_mode: 'live_web',
        qualification: 'runtime_qualified',
        settings: {
          max_cost_usd: 0.4,
          max_attempt_cost_usd: 0.4,
          search_provider: 'exa_public_mcp',
        },
      });
      condition.configuration_digest = conditionDigest(condition);
      Object.assign(draft.budget, {
        cost_scope: scenario.scope,
        max_total_cost: scenario.cap,
        cost_limit_kind: 'controller_dispatch_cap',
        max_total_attempts: 2,
        max_provider_requests_total: 8,
        max_search_requests: scenario.search,
        max_judge_calls: 0,
        authorization_ref: 'authority',
      });
      draft.grader.mode = 'deterministic';
      const authority = JSON.stringify({
        version: 'intent-lab.authorization.v1',
        expires_at: '2099-01-01T00:00:00Z',
        condition_digests: [condition.configuration_digest],
        providers: ['offline-test'],
        privileges: ['read_only'],
        max_attempts: 2,
        max_cost_usd: scenario.cap,
        cost_scope: scenario.wrongAuthority ? 'all_services' : scenario.scope,
        cost_limit_kind: 'controller_dispatch_cap',
        max_provider_requests: 8,
        max_search_requests: scenario.search,
        max_judge_calls: 0,
        destinations: ['https://mcp.exa.ai/mcp'],
      });
      await writeFile(join(project, 'authority.json'), authority);
      await writeFile(
        join(project, 'artifacts.jsonl'),
        JSON.stringify({
          schema_version: 'intent-lab.v1',
          record_type: 'artifact_receipt',
          artifact_id: 'authority',
          kind: 'authorization',
          path: 'authority.json',
          sha256: sha256(authority),
          captured_at: '2026-11-13T00:00:00Z',
          media_type: 'application/json',
          confidentiality: 'private',
          is_synthetic: false,
        }) + '\n',
      );
      for (const name of [
        'fixture-observations.jsonl',
        'fixture-judgements.jsonl',
        'fixture-outcomes.jsonl',
      ])
        await writeFile(join(project, name), '');
      await writeFile(draftPath, JSON.stringify(draft));
      const frozen = await freezeProject(project);
      let calls = 0;
      const execution = runExperiment(frozen, {
        output: join(root, 'run'),
        executors: {
          omp_rpc: async (c) => {
            calls++;
            return {
              observation: {
                schema_version: 'intent-lab.v1',
                record_type: 'observation',
                observation_id: `obs-${calls}`,
                experiment_id: c.experiment.experiment_id!,
                run_id: c.runId,
                slot_id: c.slot.slot_id,
                attempt_id: c.attemptId,
                attempt_index: c.attemptIndex,
                started_at: c.startedAt,
                finished_at: c.startedAt,
                surface: c.condition.surface,
                status: 'provider_error',
                capture_complete: false,
                answer: null,
                receipt_refs: [],
                usage: {
                  input_tokens: null,
                  output_tokens: null,
                  provider_requests: scenario.requests,
                  search_requests: 1,
                  observed_total_cost: null,
                  estimated_total_cost: null,
                  currency: 'USD',
                  pricing_source_ref: null,
                },
                error: {
                  class: 'provider',
                  code: 'TEST',
                  message: 'Offline failure with known request counts',
                },
                is_synthetic: false,
              },
            };
          },
        },
      });
      if (scenario.wrongAuthority) await expect(execution).rejects.toThrow('cost scope');
      else {
        const result = await execution;
        expect(result.report.costs.subject.actual).toBeNull();
        expect(result.report.costs.subject.estimated).toBeNull();
        expect((await replayRun(result.run)).report_digest).toBe(result.report.report_digest);
      }
      expect(calls).toBe(scenario.expected);
    } finally {
      await removeTemporary(root);
    }
  });
