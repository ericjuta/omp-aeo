#!/usr/bin/env bun
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { join, resolve } from 'node:path';
import { canonicalJSON, digest, parseJSON } from '../../core/src/contracts/json.ts';
import {
  initProject,
  loadProject,
  validateProject,
  previewProject,
  freezeProject,
} from './project/index.ts';
import { startWizard, loadWizard, answerWizard, compileWizard } from './wizard/index.ts';
import { replayRun, reportRun, runExperiment, recoverRun, regradeRun } from './runner.ts';
import { compareRuns, previewExport, exportRun } from './release.ts';
import { prepareJudge, inspectJudge, finishJudge, replayJudge } from './judge.ts';
import {
  makeExecutors,
  importCaptures,
  importOutcomeFile,
  outcomeReport,
  doctor,
  checkContent,
  evaluateRecipe,
} from './commands.ts';
import { exists, readJSON, writeJSON } from './io.ts';

const help = `Intent Lab — private, evidence-bound intent experiments

No-key demo:
  bun run intent-lab init --example maple-docs --project .intent-lab/projects/demo
  bun run intent-lab project validate --project .intent-lab/projects/demo
  bun run intent-lab experiment preview --project .intent-lab/projects/demo
  bun run intent-lab experiment freeze --project .intent-lab/projects/demo
  bun run intent-lab run --experiment <returned-path>
  bun run intent-lab report --run <returned-directory>

Other commands:
  wizard start|resume|compile|interview --project PATH [--input expert-config.json]
  wizard answer --project PATH --question ID --value 'JSON or plain text'
  doctor [--target omp|gemini] [--runtime pin.json]
  replay --run PATH                         Offline, no inference
  recover --run PATH --action cancel --output NEW_DIRECTORY
  grade --run PATH --output NEW_DIRECTORY [--judgements captured.jsonl]
  judge prepare --run SEALED_RUN --output NEW_DIRECTORY --max-judge-calls N --authorize
  judge inspect|finish|replay --input JUDGE_DIRECTORY   Offline; host calls run only in tools/omp-judge.py
  compare --baseline RUN --candidate RUN [--intervention sources]
  export --run PATH --preview [--output review.json]
  export --run PATH --reviewed-manifest review.json --output NEW_DIRECTORY
  import --surface CONSUMER --input captures.json --experiment FROZEN [--output RUN]
  import --surface production_outcomes --input events.jsonl --project PROJECT --output NEW_DIRECTORY [--predicates rules.json] [--existing PREVIOUS_IMPORT] [--run VERIFIED_RUN]
  content-check --manifest pages.json --results results.json
  recipe --project PROJECT --recipe-id ID --path direct_entry|discovered [--observation observation.json]

Fixture reports are synthetic. They do not measure your site's live visibility.
Live run configuration and authorization are frozen in the experiment. No mode override.
No command publishes results, installs global skills, or performs production writes.
`;

export async function main(argv: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      example: { type: 'string' },
      project: { type: 'string' },
      experiment: { type: 'string' },
      run: { type: 'string' },
      output: { type: 'string' },
      input: { type: 'string' },
      question: { type: 'string' },
      value: { type: 'string' },
      target: { type: 'string' },
      runtime: { type: 'string' },
      baseline: { type: 'string' },
      candidate: { type: 'string' },
      intervention: { type: 'string' },
      preview: { type: 'boolean' },
      'reviewed-manifest': { type: 'string' },
      judgements: { type: 'string' },
      rubric: { type: 'string' },
      surface: { type: 'string' },
      manifest: { type: 'string' },
      results: { type: 'string' },
      'recipe-id': { type: 'string' },
      path: { type: 'string' },
      observation: { type: 'string' },
      action: { type: 'string' },
      predicates: { type: 'string' },
      prerequisites: { type: 'string' },
      witness: { type: 'string' },
      existing: { type: 'string' },
      judgement: { type: 'string' },
      outcomes: { type: 'string' },
      'max-judge-calls': { type: 'string' },
      authorize: { type: 'boolean' },
    },
  });
  const [command, subcommand, ...extra] = positionals;
  if (values.help || !command) {
    console.log(help);
    return;
  }
  if (extra.length) throw new Error('Unexpected positional arguments');
  const need = (name: keyof typeof values): string => {
    const value = values[name];
    if (typeof value !== 'string' || !value) throw new Error(`Required --${name}`);
    return value;
  };
  const print = (value: unknown) => console.log(canonicalJSON(value));
  switch (command) {
    case 'init':
      print({ project: await initProject(values.example ?? 'maple-docs', need('project')) });
      return;
    case 'project':
      if (subcommand !== 'validate') throw new Error('Use project validate');
      print(await validateProject(need('project')));
      return;
    case 'experiment':
      if (subcommand === 'preview') {
        print(await previewProject(need('project')));
        return;
      }
      if (subcommand === 'freeze') {
        print({ experiment: await freezeProject(need('project')) });
        return;
      }
      throw new Error('Use experiment preview or freeze');
    case 'wizard': {
      const root = need('project');
      if (subcommand === 'start') {
        const input = values.input ? await readJSON(values.input) : {};
        if (!input || typeof input !== 'object' || Array.isArray(input))
          throw new Error('Expert config must be an object');
        print(await startWizard(root, input));
        return;
      }
      if (subcommand === 'resume') {
        print(await loadWizard(root));
        return;
      }
      if (subcommand === 'answer') {
        const q = need('question');
        if (!['scope', 'audience', 'evidence', 'outcome', 'protocol'].includes(q))
          throw new Error('Unknown question ID');
        const raw = need('value');
        const trimmed = raw.trim();
        const structured =
          /^[{["\d-]/u.test(trimmed) || ['true', 'false', 'null'].includes(trimmed);
        const value = structured ? parseJSON(raw) : raw;
        print(
          await answerWizard(
            root,
            q as 'scope' | 'audience' | 'evidence' | 'outcome' | 'protocol',
            value,
          ),
        );
        return;
      }
      if (subcommand === 'compile') {
        const compiled = await compileWizard(root);
        print({ project: compiled.root, validation: await validateProject(root) });
        return;
      }
      if (subcommand === 'interview') {
        if (!stdin.isTTY)
          throw new Error(
            'Interactive interview requires a terminal; use wizard start/answer with JSON inputs',
          );
        const rl = createInterface({ input: stdin, output: stdout });
        try {
          let state = (await exists(join(root, 'wizard-state.json')))
            ? await loadWizard(root)
            : await startWizard(root);
          while (state.next_question) {
            console.log(state.next_question);
            const answer = await rl.question('> ');
            if (answer.trim() === '/pause') {
              print({ project: resolve(root), paused: true });
              return;
            }
            const q = ['scope', 'audience', 'evidence', 'outcome', 'protocol'].find(
              (q) => !state.answered_question_ids.includes(q),
            );
            if (!q) break;
            state = await answerWizard(
              root,
              q as 'scope' | 'audience' | 'evidence' | 'outcome' | 'protocol',
              answer,
            );
          }
          const compiled = await compileWizard(root);
          print({ project: compiled.root, validation: await validateProject(root) });
        } finally {
          rl.close();
        }
        return;
      }
      throw new Error('Unknown wizard operation');
    }
    case 'doctor':
      print(await doctor(values.target, values.runtime));
      return;
    case 'run': {
      const controller = new AbortController();
      const abort = () => controller.abort();
      process.once('SIGINT', abort);
      process.once('SIGTERM', abort);
      try {
        const experiment = need('experiment');
        const executors = await makeExecutors(experiment, values.runtime);
        const result = await runExperiment(experiment, {
          output: values.output,
          executors,
          signal: controller.signal,
        });
        print(result);
      } finally {
        process.removeListener('SIGINT', abort);
        process.removeListener('SIGTERM', abort);
      }
      return;
    }
    case 'replay':
      print(await replayRun(need('run')));
      return;
    case 'report':
      if (values.run) console.log(await reportRun(values.run));
      if (values.outcomes) console.log(await outcomeReport(values.outcomes));
      if (!values.run && !values.outcomes) throw new Error('Report requires --run or --outcomes');
      return;
    case 'recover':
      if (values.action !== 'cancel')
        throw new Error('Recovery requires --action cancel and never redispatches');
      print(await recoverRun(need('run'), need('output')));
      return;
    case 'grade':
      if (values.rubric) {
        const current = await loadProject(need('run'));
        if (digest(await readJSON(values.rubric)) !== current.experiment.grader.rubric_digest)
          throw new Error('Rubric change requires a new frozen experiment');
      }
      print(await regradeRun(need('run'), need('output'), values.judgements));
      return;
    case 'judge': {
      if (subcommand === 'prepare') {
        const calls = need('max-judge-calls');
        if (!/^[1-9]\d{0,2}$/.test(calls))
          throw new Error('--max-judge-calls must be a positive integer');
        print(
          await prepareJudge(need('run'), need('output'), {
            authorize: values.authorize === true,
            maxJudgeCalls: Number(calls),
          }),
        );
        return;
      }
      // inspect prints the canonical plan itself: the host bridge parses stdout as the plan.
      if (subcommand === 'inspect') print(await inspectJudge(need('input')));
      else if (subcommand === 'finish') print(await finishJudge(need('input')));
      else if (subcommand === 'replay') print(await replayJudge(need('input')));
      else throw new Error('Use judge prepare, inspect, finish or replay');
      return;
    }
    case 'compare':
      print(await compareRuns(need('baseline'), need('candidate'), values.intervention));
      return;
    case 'export':
      if (values.preview) {
        const result = await previewExport(need('run'));
        if (values.output) await writeJSON(values.output, result.review);
        print(result);
        return;
      }
      print(await exportRun(need('run'), need('reviewed-manifest'), need('output')));
      return;
    case 'import':
      if (need('surface') === 'production_outcomes') {
        print(
          await importOutcomeFile(
            need('input'),
            need('project'),
            need('output'),
            values.predicates,
            values.existing,
            values.run,
          ),
        );
        return;
      }
      print(
        await importCaptures(need('input'), need('surface'), need('experiment'), values.output),
      );
      return;
    case 'content-check':
      print(await checkContent(need('manifest'), need('results')));
      return;
    case 'recipe':
      print(
        await evaluateRecipe(
          need('project'),
          need('recipe-id'),
          need('path'),
          values.observation,
          values.prerequisites,
          values.witness,
          values.judgement,
        ),
      );
      return;
    default:
      throw new Error(`Unknown command: ${command}`);
  }
}
if (import.meta.main)
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : 'Command failed');
    process.exitCode = 1;
  });
