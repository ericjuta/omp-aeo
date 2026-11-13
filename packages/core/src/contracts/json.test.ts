import { describe, expect, test } from 'bun:test';
import {
  canonicalJSON,
  digest,
  JSON_LIMITS,
  parseJSON,
  SERIALIZATION_VERSION,
  sha256,
} from './json.ts';

describe('intent-lab-json-v1', () => {
  test('uses lexical key ordering, preserves arrays and exact Unicode bytes', () => {
    expect(SERIALIZATION_VERSION).toBe('intent-lab-json-v1');
    expect(
      canonicalJSON({ z: 2, a: { '2': 'two', '10': 'ten', é: '雪' }, list: [true, null, -0] }),
    ).toBe('{"a":{"10":"ten","2":"two","é":"雪"},"list":[true,null,0],"z":2}');
    expect(digest({ b: 2, a: 1 })).toBe(digest({ a: 1, b: 2 }));
    expect(digest([1, 2])).not.toBe(digest([2, 1]));
    expect(digest('é')).not.toBe(digest('e\u0301'));
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256('{"a":1}')).not.toBe(sha256('{ "a": 1 }'));
    expect(digest(parseJSON('{ "a": 1 }'))).toBe(digest(parseJSON('{"a":1}')));
  });
  test('round-trips prototype-shaped keys without prototype mutation', () => {
    const value = parseJSON('{"__proto__":{"polluted":true},"constructor":1}');
    expect(canonicalJSON(value)).toBe('{"__proto__":{"polluted":true},"constructor":1}');
    expect(Object.getPrototypeOf(value)).toBeNull();
    expect(Object.hasOwn({}, 'polluted')).toBeFalse();
  });
  test.each(['{"x":1,"x":2}', '{"outer":{"x":1,"\\u0078":2}}', '{"__proto__":1,"__proto__":2}'])(
    'rejects duplicate keys: %s',
    (text) => {
      expect(() => parseJSON(text)).toThrow('duplicate object key');
    },
  );
  test.each([
    '[1,]',
    '{"a":1,}',
    '01',
    '1e400',
    'NaN',
    'Infinity',
    '{"a":undefined}',
    'true false',
    '\ufeff{}',
    '"\\ud800"',
    '"\\udc00"',
    '"\n"',
  ])('rejects non-JSON text: %s', (text) => {
    expect(() => parseJSON(text)).toThrow('INVALID_JSON');
  });
  test('rejects invalid UTF-8 instead of replacement decoding', () => {
    expect(() => parseJSON(new Uint8Array([0x22, 0xc0, 0x80, 0x22]))).toThrow('invalid UTF-8');
    expect(parseJSON(new TextEncoder().encode('"雪😀"'))).toBe('雪😀');
  });
  test.each([
    undefined,
    NaN,
    Infinity,
    -Infinity,
    1n,
    Symbol('x'),
    () => 1,
    new Date(),
    new Map(),
    new Uint8Array(1),
    /x/,
    [undefined],
    { x: undefined },
    '\ud800',
  ])('rejects unsupported runtime values', (value) => {
    expect(() => canonicalJSON(value)).toThrow('INVALID_JSON');
  });
  test('rejects sparse, accessor, symbol, hidden and extended properties without invoking code', () => {
    let invoked = false;
    const getter = Object.defineProperty({}, 'x', {
      enumerable: true,
      get() {
        invoked = true;
        return 1;
      },
    });
    const toJSON = {
      toJSON() {
        invoked = true;
        return 1;
      },
    };
    const hidden = Object.defineProperty({}, 'x', { value: 1 });
    const proxy = new Proxy(
      {},
      {
        ownKeys() {
          invoked = true;
          return [];
        },
      },
    );
    const extended = Object.assign([1], { other: 2 });
    for (const value of [
      getter,
      toJSON,
      hidden,
      proxy,
      extended,
      new Array(2),
      { [Symbol('x')]: 1 },
    ])
      expect(() => canonicalJSON(value)).toThrow();
    expect(invoked).toBeFalse();
  });
  test('allows shared JSON subtrees but rejects cycles and bounded-input exhaustion', () => {
    const shared = { ok: true };
    expect(canonicalJSON([shared, shared])).toBe('[{"ok":true},{"ok":true}]');
    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    expect(() => canonicalJSON(cyclic)).toThrow('circular');
    expect(() => parseJSON('['.repeat(66) + '0' + ']'.repeat(66))).toThrow('structure limit');
    expect(() => canonicalJSON(Array.from({ length: JSON_LIMITS.items + 1 }, () => 1))).toThrow(
      'array',
    );
    expect(() => parseJSON(' '.repeat(JSON_LIMITS.bytes + 1))).toThrow('byte limit');
  });
});
