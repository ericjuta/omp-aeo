import { mkdtemp } from 'node:fs/promises';
import { removeTemporary } from '../test/temporary.ts';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const temp = await mkdtemp(join(tmpdir(), 'intent-lab-smoke-'));
const entry = resolve(process.argv[2] ?? 'packages/cli/src/index.ts');
function command(...args: string[]): unknown {
  const result = spawnSync(process.execPath, [entry, ...args], {
    encoding: 'utf8',
    timeout: 30000,
    env: { PATH: process.env.PATH, HOME: temp },
  });
  if (result.status !== 0) throw new Error(`CLI ${args[0]} failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}
try {
  const project = join(temp, 'demo');
  command('init', '--example', 'maple-docs', '--project', project);
  const validation = command('project', 'validate', '--project', project) as { valid: boolean };
  if (!validation.valid) throw new Error('Example invalid');
  const freeze = command('experiment', 'freeze', '--project', project) as { experiment: string };
  const result = command(
    'run',
    '--experiment',
    freeze.experiment,
    '--output',
    join(temp, 'run'),
  ) as {
    run: string;
    report: {
      report_digest: string;
      overall: {
        counts: {
          planned: number;
          valid_answers: number;
          budget_failures: number;
          technical_failures: number;
        };
        capture_coverage: { value: number };
        mention_rate: { value: number };
        discovery_yield: { value: number };
      };
    };
  };
  const metrics = result.report.overall;
  if (
    metrics.counts.planned !== 4 ||
    metrics.counts.valid_answers !== 2 ||
    metrics.counts.budget_failures !== 1 ||
    metrics.counts.technical_failures !== 1 ||
    metrics.capture_coverage.value !== 0.75 ||
    metrics.mention_rate.value !== 0.5 ||
    metrics.discovery_yield.value !== 0.25
  )
    throw new Error('Four-slot demonstration accounting failed');
  const replay = command('replay', '--run', result.run) as { report_digest: string };
  if (replay.report_digest !== result.report.report_digest)
    throw new Error('Offline replay changed report');
  const report = spawnSync(process.execPath, [entry, 'report', '--run', result.run], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: temp },
  });
  if (report.status !== 0 || !report.stdout.toLowerCase().includes('synthetic'))
    throw new Error('Report lost synthetic boundary');
  command('export', '--run', result.run, '--preview', '--output', join(temp, 'review.json'));
  const exported = command(
    'export',
    '--run',
    result.run,
    '--reviewed-manifest',
    join(temp, 'review.json'),
    '--output',
    join(temp, 'export'),
  );
  console.log(
    JSON.stringify(
      {
        cli: entry,
        checks: ['init', 'validate', 'freeze', 'run', 'replay', 'report', 'reviewed-export'],
        metrics,
        report_digest: replay.report_digest,
        export: exported,
        paid_requests: 0,
      },
      null,
      2,
    ),
  );
} finally {
  await removeTemporary(temp);
}
