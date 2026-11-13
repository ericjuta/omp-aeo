import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { canonicalJSON, sha256 } from '../../core/src/contracts/json.ts';
import { doctorOMP } from './launch.ts';
import { runWorker, type RawRun } from './worker.ts';
import type { RuntimePin } from './types.ts';

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}
/** Separate operator probe. It cannot produce a cold-subject compatibility receipt. */
export async function qualifyOperatorOMP(input: {
  runtime: RuntimePin;
  skillDirectory: string;
  outputDir: string;
}) {
  const output = resolve(input.outputDir);
  await mkdir(output, { recursive: false });
  const skillDirectory = resolve(input.skillDirectory);
  const skill = await readFile(join(skillDirectory, 'SKILL.md'), 'utf8');
  if (!skill.startsWith('---\n') || !skill.includes('\nname: aeo-wizard\n'))
    throw new Error('Expected the repository aeo-wizard skill');
  const boundary = skill.indexOf('\n---', 4);
  if (boundary < 0) throw new Error('Missing skill frontmatter boundary');
  const skillBody = skill.slice(boundary + 4).trim();
  let invocationObserved = false;
  let run: RawRun | undefined;
  let error: string | null = null;
  try {
    const doctor = await doctorOMP(input.runtime);
    if (!doctor.available) throw new Error(doctor.blockers.join('; '));
    run = await runWorker({
      runtime: input.runtime,
      provider: 'intent-lab-fixture',
      model: 'intent-lab-operator-model',
      thinking: 'off',
      prompt:
        '/skill:aeo-wizard Draft a synthetic brandless documentation experiment. Do not access external services.',
      tools: {
        search_web: async () => {
          throw new Error('Operator probe must not search');
        },
        fetch_url: async () => {
          throw new Error('Operator probe must not fetch');
        },
      },
      wallMs: 60000,
      cost: 0.01,
      maxRequests: 1,
      maxTools: 0,
      qualified: false,
      operatorSkill: skillDirectory,
      infer: async ({ body }) => {
        invocationObserved = strings(body.messages).some((text) => text.includes(skillBody));
        if (!invocationObserved)
          return new Response(
            JSON.stringify({ error: { message: 'Skill slash expansion was not observed' } }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          );
        const chunk = {
          id: 'operator-fixture',
          object: 'chat.completion.chunk',
          created: 1,
          model: 'intent-lab-operator-model',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                content:
                  'Operator skill invocation observed. No project was created by this synthetic probe.',
              },
              finish_reason: null,
            },
          ],
        };
        const end = {
          ...chunk,
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
        };
        return new Response(
          `data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(end)}\n\ndata: [DONE]\n\n`,
          { headers: { 'content-type': 'text/event-stream' } },
        );
      },
    });
  } catch (e) {
    error = e instanceof Error ? e.message : 'Operator qualification failed';
  }
  const artifacts: { path: string; sha256: string }[] = [];
  if (run)
    for (const [name, bytes] of [
      ['operator.stdout.jsonl', run.stdout],
      ['operator.stderr.txt', run.stderr],
      [
        'operator-events.json',
        Buffer.from(
          canonicalJSON({
            frames: run.frames,
            attestation: run.attestation,
            requests: run.requests,
            fault: run.fault?.code ?? null,
          }),
        ),
      ],
    ] as const) {
      await writeFile(join(output, name), bytes, { flag: 'wx', mode: 0o600 });
      artifacts.push({ path: name, sha256: sha256(bytes) });
    }
  const receipt = {
    schema: 'intent-lab.operator-skill-qualification.v1',
    passed:
      !error && !run?.fault && run?.exitCode === 0 && run.lifecycle.complete && invocationObserved,
    proofBoundary: 'operator-skill-discovery-and-slash-expansion-only',
    coldWorkerQualified: false,
    paidCalls: 0,
    release: input.runtime.release,
    imageDigest: input.runtime.imageDigest,
    executableSha256: input.runtime.executableSha256,
    skillSha256: sha256(skill),
    discovered: !!run?.attestation,
    invocationObserved,
    providerRequests: run?.requests.length ?? 0,
    error: error ?? run?.fault?.code ?? null,
    executedAt: new Date().toISOString(),
    artifacts,
  };
  await writeFile(join(output, 'operator-qualification.json'), canonicalJSON(receipt) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  return receipt;
}
