import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { buildJudgeQuestions, hostResponse } from '../../src/judge.ts';
import type { SemanticRequest } from '../../../core/src/grading/semantic.ts';

const request: SemanticRequest = {
  version: 'intent-lab-semantic-v1',
  observation_id: 'o',
  answer: 'Use Maple.',
  prompt: 'How?',
  constraints: [],
  expected_fit: 'supported',
  cohort: 'task_first',
  target: null,
  rubric: {},
  instruction: '',
  sources: [],
};
const answers = (p: number) =>
  Object.fromEntries(
    Object.keys(buildJudgeQuestions()).map((k) => [
      k,
      {
        choice: 'pass',
        probabilities: { pass: p, fail: 1 - p, inconclusive: 0, not_applicable: 0 },
        confidence: p,
      },
    ]),
  );

test('uncertain host classifications abstain and malformed probabilities are refused', () => {
  expect(hostResponse(request, answers(0.6)).dimensions.user_task_satisfied.verdict).toBe(
    'inconclusive',
  );
  const bad = answers(0.9);
  bad.claim_supported.probabilities.fail = 0.9;
  expect(() => hostResponse(request, bad)).toThrow('Unnormalized');
  const missing = answers(0.9);
  delete missing.useful_next_step;
  expect(() => hostResponse(request, missing)).toThrow('coverage');
});

test('OMP bridge captures host failure without retry and fences duplicate dispatch', () => {
  const result = spawnSync(
    'python3',
    [
      '-c',
      `
import asyncio, importlib.util, json, tempfile
from pathlib import Path
from types import SimpleNamespace
spec=importlib.util.spec_from_file_location('bridge','tools/omp-judge.py')
m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
calls=[]
plan={'states':{'o':{'answer':'synthetic'}},'questions':{},'max_judge_calls':1,'plan_digest':'d'}
class Batch:
 id='b'
 async def drain(self, timeout=None): return [('o',SimpleNamespace(ok=False,error='SECRET_PROVIDER_DIAGNOSTIC'))]
 def status(self): return {'running':False,'done':1,'total':1,'cost':None}
 def cancel(self): pass
def judge(*args,**kw):
 calls.append(kw); return Batch()
m.judge_batch=judge
m.subprocess.run=lambda args,**kw: SimpleNamespace(returncode=0,stdout=json.dumps(plan if 'inspect' in args else {'sealed':True}))
with tempfile.TemporaryDirectory() as directory:
 first=asyncio.run(m.run_intent_lab_judge(directory))
 assert first['sealed']
 try: asyncio.run(m.run_intent_lab_judge(directory)); raise AssertionError('redispatched')
 except FileExistsError: pass
 saved=(Path(directory)/'host-results.json').read_text()
 assert 'SECRET_PROVIDER_DIAGNOSTIC' not in saved
 assert json.loads(saved)['items']['o']['ok'] is False
 assert len(calls)==1 and calls[0]['retries']==0 and calls[0]['concurrency']==1
class BrokenBatch(Batch):
 async def drain(self, timeout=None): raise RuntimeError('SECRET_TRANSPORT_DETAIL')
 def cancel(self): raise RuntimeError('SECRET_CANCEL_DETAIL')
m.judge_batch=lambda *a,**kw: BrokenBatch()
with tempfile.TemporaryDirectory() as directory:
 try: asyncio.run(m.run_intent_lab_judge(directory)); raise AssertionError('reported success')
 except RuntimeError as e: assert 'interrupted' in str(e)
 saved=(Path(directory)/'host-results.json').read_text()
 assert 'SECRET' not in saved
 value=json.loads(saved)
 assert value['items']['o']['ok'] is False
 assert value['status']['cancellation_unconfirmed'] is True
class CanceledBatch(Batch):
 async def drain(self, timeout=None): raise asyncio.CancelledError()
m.judge_batch=lambda *a,**kw: CanceledBatch()
with tempfile.TemporaryDirectory() as directory:
 try: asyncio.run(m.run_intent_lab_judge(directory)); raise AssertionError('swallowed cancellation')
 except asyncio.CancelledError: pass
 assert json.loads((Path(directory)/'host-results.json').read_text())['items']['o']['ok'] is False
`,
    ],
    { encoding: 'utf8' },
  );
  expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
});
