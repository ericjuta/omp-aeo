import assert from 'node:assert/strict';
import { canonicalJSON } from '../../core/src/contracts/json.ts';
import { RPCDecoder, Lifecycle, HostCallRegistry, type Frame } from './protocol.ts';
import { LIMITS } from './constants.ts';
import { attestState, validateToolArguments, requireCredential } from './worker.ts';

export interface ProtocolCheck {
  id: string;
  passed: boolean;
  detail: string;
}
/** Executed only by the test/qualification entry points; never at import time. */
export function checkProtocol(): ProtocolCheck[] {
  const checks: ProtocolCheck[] = [];
  const check = (id: string, fn: () => void) => {
    try {
      fn();
      checks.push({ id, passed: true, detail: 'Executed assertion matrix.' });
    } catch (e) {
      checks.push({
        id,
        passed: false,
        detail: e instanceof Error ? e.message : 'Assertion failed',
      });
    }
  };
  const wire = (value: unknown) => Buffer.from(JSON.stringify(value) + '\n');
  const admit = (l: Lifecycle) =>
    l.accept({ type: 'response', command: 'prompt', id: 'p', success: true });
  check('utf8-fragmentation', () => {
    const observed: Frame[] = [];
    const d = new RPCDecoder((f) => observed.push(f));
    const input = wire({ type: 'notice', text: 'café 🧪' });
    for (const byte of input) d.push(Uint8Array.of(byte));
    d.finish();
    assert.equal(observed[0]?.text, 'café 🧪');
  });
  check('strict-json-and-bounds', () => {
    for (const input of [
      Buffer.from('{"type":"x","type":"y"}\n'),
      Buffer.from([123, 34, 120, 34, 58, 34, 0xff, 34, 125, 10]),
      Buffer.alloc(LIMITS.lineBytes, 65),
    ])
      assert.throws(() => new RPCDecoder(() => {}).push(input));
    assert.throws(() => new RPCDecoder(() => {}, 10).push(wire({ type: 'too-long' })));
    const d = new RPCDecoder(() => {});
    d.push(Buffer.from('{'));
    assert.throws(() => d.finish());
  });
  const logical = Buffer.from(
    JSON.stringify({
      type: 'message_end',
      message: { role: 'assistant', content: [{ type: 'text', text: 'α'.repeat(550000) }] },
    }),
  );
  const chunks = Array.from({ length: Math.ceil(logical.length / 262144) }, (_, index) => ({
    type: 'rpc_chunk',
    chunkId: 'rpc-1',
    index,
    count: Math.ceil(logical.length / 262144),
    byteLength: logical.length,
    data: logical.subarray(index * 262144, (index + 1) * 262144).toString('base64'),
  }));
  check('lossless-v2-reassembly', () => {
    const observed: Frame[] = [];
    const d = new RPCDecoder((f) => observed.push(f));
    for (const c of chunks) d.push(wire(c));
    d.finish();
    assert.equal(canonicalJSON(observed), canonicalJSON([JSON.parse(logical.toString())]));
  });
  check('corrupt-missing-interleaved-chunks', () => {
    const first = chunks[0]!;
    for (const corrupt of [
      { ...first, index: 1 },
      { ...first, count: 257 },
      { ...first, data: '!!!!' },
      { ...first, byteLength: LIMITS.frameBytes + 1 },
      { ...first, data: 'Zh==' },
    ])
      assert.throws(() => new RPCDecoder(() => {}).push(wire(corrupt)));
    for (const second of [
      { ...chunks[1], chunkId: 'interleaved' },
      { type: 'notice' },
      { ...chunks[1], index: 0 },
    ]) {
      const d = new RPCDecoder(() => {});
      d.push(wire(first));
      assert.throws(() => d.push(wire(second)));
    }
    const missing = new RPCDecoder(() => {});
    missing.push(wire(first));
    assert.throws(() => missing.finish());
    assert.throws(() => new RPCDecoder(() => {}).push(wire({ type: 'rpc_frame_error' })));
  });
  check('admission-error-not-success', () => {
    const l = new Lifecycle('p');
    admit(l);
    assert.equal(l.complete, false);
    l.accept({
      type: 'prompt_result',
      id: 'p',
      agentInvoked: true,
      status: 'error',
      error: { message: 'provider error', retryable: false },
      sessionSettled: true,
    });
    assert.equal(l.complete, true);
    assert.equal(l.terminal?.status, 'error');
  });
  check('yield-settlement-continuation', () => {
    const l = new Lifecycle('p');
    admit(l);
    l.accept({ type: 'agent_start' });
    l.accept({
      type: 'prompt_result',
      id: 'p',
      agentInvoked: true,
      status: 'completed',
      sessionSettled: false,
    });
    assert.equal(l.complete, false);
    assert.throws(() => l.accept({ type: 'agent_start' }));
    l.accept({ type: 'session_settled' });
    assert.equal(l.complete, true);
  });
  check('terminal-history-retention', () => {
    const l = new Lifecycle('p');
    admit(l);
    const m = { role: 'assistant', content: [{ type: 'text', text: 'answer' }] };
    l.accept({ type: 'message_end', message: m });
    l.accept({ type: 'agent_end', messageCount: 1, messages: [] });
    assert.deepEqual(l.messages, [m]);
    assert.throws(() => l.accept({ type: 'agent_end', messageCount: 2, messages: [] }));
  });
  check('host-completion-metadata-not-answer-content', () => {
    const l = new Lifecycle('p');
    admit(l);
    const answer = { role: 'assistant', content: [{ type: 'text', text: 'exact answer' }] };
    l.accept({ type: 'message_end', message: { ...answer, completedAt: 123 } });
    l.accept({
      type: 'agent_end',
      messages: [
        {
          ...answer,
          errorId: 0,
          contextSnapshot: {
            promptTokens: 30,
            nonMessageTokens: 280,
            toolSchemaTokens: 128,
            compactionEpoch: 0,
          },
        },
      ],
    });
    assert.equal(l.messages[0]?.completedAt, 123);
    assert.throws(() =>
      l.accept({
        type: 'agent_end',
        messages: [{ ...answer, content: [{ type: 'text', text: 'different answer' }] }],
      }),
    );
  });
  check('operator-skill-message-not-cold-subject', () => {
    const message = {
      role: 'custom',
      customType: 'skill-prompt',
      attribution: 'user',
      content: 'operator instructions',
      details: { name: 'aeo-wizard' },
    };
    assert.throws(() => new Lifecycle('p').accept({ type: 'message_end', message }));
    const operator = new Lifecycle('p', true);
    operator.accept({ type: 'message_end', message });
    assert.equal(operator.messages[0]?.content, 'operator instructions');
    assert.throws(() =>
      operator.accept({ type: 'message_end', message: { ...message, customType: 'other' } }),
    );
  });
  check('duplicate-terminal-local-command-eof', () => {
    const l = new Lifecycle('p');
    admit(l);
    assert.throws(() => l.finish());
    assert.throws(() =>
      l.accept({
        type: 'prompt_result',
        id: 'wrong',
        agentInvoked: true,
        status: 'completed',
        sessionSettled: true,
      }),
    );
    const local = new Lifecycle('p');
    assert.throws(() =>
      local.accept({
        type: 'response',
        id: 'p',
        command: 'prompt',
        success: true,
        data: { agentInvoked: false },
      }),
    );
    l.accept({
      type: 'prompt_result',
      id: 'p',
      agentInvoked: true,
      status: 'completed',
      sessionSettled: true,
    });
    assert.throws(() =>
      l.accept({
        type: 'prompt_result',
        id: 'p',
        agentInvoked: true,
        status: 'completed',
        sessionSettled: true,
      }),
    );
  });
  check('strict-host-inputs-startup', () => {
    assert.throws(() => validateToolArguments('bash', { command: 'id' }));
    assert.throws(() => validateToolArguments('search_web', { query: 'x', extra: true }));
    assert.throws(() => validateToolArguments('search_web', { query: 'x', offset: 10 }));
    assert.throws(() => validateToolArguments('fetch_url', { url: 'file:///etc/passwd' }));
    assert.throws(() => attestState({}, 'p', 'm', 'off'));
  });
  check('duplicate-late-tool-and-missing-credential', () => {
    const ledger = new HostCallRegistry();
    assert.throws(() => ledger.admit('r', 'c'));
    ledger.begin();
    ledger.admit('r', 'c');
    assert.throws(() => ledger.admit('r', 'other'));
    assert.throws(() => ledger.admit('other', 'c'));
    ledger.close();
    assert.throws(() => ledger.admit('new', 'new'));
    const name = 'INTENT_LAB_ABSENT_CREDENTIAL_49FD';
    const previous = process.env[name];
    try {
      delete process.env[name];
      assert.throws(() => requireCredential(name));
      process.env[name] = '';
      assert.throws(() => requireCredential(name));
    } finally {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    }
  });
  return checks;
}
