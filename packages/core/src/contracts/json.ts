// Adapted from askgina/plugins canonical-json.ts at d42106bc4d2c23a5eb69bc44b473c255de04d2df.
// Apache-2.0; see upstream/LICENSE, upstream/NOTICE and upstream/extractions.json.
// Modified: strict JSON domain, lexical numeric keys, bounded parsing, duplicate-key rejection.
import { createHash } from 'node:crypto';
import { types } from 'node:util';

export const SERIALIZATION_VERSION = 'intent-lab-json-v1';
export const JSON_LIMITS = Object.freeze({
  bytes: 8 * 1024 * 1024,
  depth: 64,
  items: 10000,
  nodes: 200000,
});

function fail(reason: string): never {
  throw new Error(`INVALID_JSON: ${reason}`);
}
function validString(value: string): void {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) fail('unpaired Unicode surrogate');
    } else if (c >= 0xdc00 && c <= 0xdfff) fail('unpaired Unicode surrogate');
  }
}

/** The v1 UTF-8 serializer, not RFC 8785. No toJSON, getters, omissions or coercion. */
export function canonicalJSON(value: unknown): string {
  const ancestors = new WeakSet<object>();
  let nodes = 0;
  let bytes = 0;
  const count = (text: string): string => {
    bytes += Buffer.byteLength(text, 'utf8');
    if (bytes > JSON_LIMITS.bytes) fail('byte limit');
    return text;
  };
  const encode = (item: unknown, depth: number): string => {
    if (++nodes > JSON_LIMITS.nodes || depth > JSON_LIMITS.depth) fail('structure limit');
    if (item === null) return count('null');
    switch (typeof item) {
      case 'string':
        validString(item);
        return count(JSON.stringify(item));
      case 'boolean':
        return count(item ? 'true' : 'false');
      case 'number':
        if (!Number.isFinite(item)) fail('non-finite number');
        return count(JSON.stringify(item));
      case 'object':
        break;
      default:
        return fail('unsupported value');
    }
    if (types.isProxy(item)) fail('unsupported proxy object');
    if (ancestors.has(item)) fail('circular value');
    ancestors.add(item);
    const array = Array.isArray(item);
    const proto = Object.getPrototypeOf(item);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null)
      fail('unsupported object');
    const keys = Reflect.ownKeys(item);
    if (keys.some((key) => typeof key !== 'string')) fail('symbol property');
    let result: string;
    if (array) {
      if (item.length > JSON_LIMITS.items || keys.length !== item.length + 1)
        fail('sparse or extended array');
      const parts: string[] = [];
      count('[');
      count(']');
      for (let i = 0; i < item.length; i++) {
        const desc = Object.getOwnPropertyDescriptor(item, String(i));
        if (!desc || !('value' in desc) || !desc.enumerable) fail('sparse array or accessor');
        if (i) count(',');
        parts.push(encode(desc.value, depth + 1));
      }
      result = `[${parts.join(',')}]`;
    } else {
      if (keys.length > JSON_LIMITS.items) fail('object property limit');
      const parts: string[] = [];
      count('{');
      count('}');
      for (const key of (keys as string[]).sort()) {
        const desc = Object.getOwnPropertyDescriptor(item, key)!;
        if (!desc.enumerable || !('value' in desc)) fail('non-enumerable property or accessor');
        validString(key);
        if (parts.length) count(',');
        const encodedKey = count(JSON.stringify(key));
        count(':');
        parts.push(`${encodedKey}:${encode(desc.value, depth + 1)}`);
      }
      result = `{${parts.join(',')}}`;
    }
    ancestors.delete(item);
    return result;
  };
  return encode(value, 0);
}

/** Exact bytes, distinct from the canonical semantic digest. Hex without a prefix per v1 schema. */
export function sha256(value: string | Uint8Array): string {
  if (typeof value === 'string') validString(value);
  return createHash('sha256').update(value).digest('hex');
}
export function digest(value: unknown): string {
  return sha256(canonicalJSON(value));
}

/** Reject duplicates before native JSON parsing could discard them, including escaped key aliases. */
export function parseJSON(input: string | Uint8Array): unknown {
  let text: string;
  if (typeof input === 'string') {
    validString(input);
    text = input;
  } else {
    if (input.byteLength > JSON_LIMITS.bytes) fail('byte limit');
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input);
    } catch {
      return fail('invalid UTF-8');
    }
  }
  if (Buffer.byteLength(text, 'utf8') > JSON_LIMITS.bytes) fail('byte limit');
  let pos = 0;
  let nodes = 0;
  const ws = () => {
    while (pos < text.length && /[\x20\t\r\n]/.test(text[pos]!)) pos++;
  };
  const string = (): string => {
    const start = pos++;
    while (pos < text.length) {
      const c = text[pos++]!;
      if (c === '"') {
        let result: string;
        try {
          result = JSON.parse(text.slice(start, pos));
        } catch {
          return fail('invalid string escape');
        }
        validString(result);
        return result;
      }
      if (c.charCodeAt(0) < 0x20) fail('unescaped control character');
      if (c === '\\') pos++;
    }
    return fail('unterminated string');
  };
  const value = (depth: number): unknown => {
    if (++nodes > JSON_LIMITS.nodes || depth > JSON_LIMITS.depth) fail('structure limit');
    ws();
    const c = text[pos];
    if (c === '"') return string();
    if (c === '{') {
      pos++;
      ws();
      const result: Record<string, unknown> = Object.create(null);
      const keys = new Set<string>();
      if (text[pos] === '}') {
        pos++;
        return result;
      }
      while (true) {
        ws();
        if (text[pos] !== '"') fail('expected object key');
        const key = string();
        if (keys.has(key)) fail('duplicate object key');
        keys.add(key);
        if (keys.size > JSON_LIMITS.items) fail('object property limit');
        ws();
        if (text[pos++] !== ':') fail('expected colon');
        result[key] = value(depth + 1);
        ws();
        if (text[pos] === '}') {
          pos++;
          return result;
        }
        if (text[pos++] !== ',') fail('expected object separator');
      }
    }
    if (c === '[') {
      pos++;
      ws();
      const result: unknown[] = [];
      if (text[pos] === ']') {
        pos++;
        return result;
      }
      while (true) {
        if (result.length >= JSON_LIMITS.items) fail('array item limit');
        result.push(value(depth + 1));
        ws();
        if (text[pos] === ']') {
          pos++;
          return result;
        }
        if (text[pos++] !== ',') fail('expected array separator');
      }
    }
    for (const [literal, result] of [
      ['true', true],
      ['false', false],
      ['null', null],
    ] as const) {
      if (text.startsWith(literal, pos)) {
        pos += literal.length;
        return result;
      }
    }
    const number = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(text.slice(pos));
    if (number) {
      pos += number[0].length;
      const result = Number(number[0]);
      if (!Number.isFinite(result)) fail('non-finite number');
      return result;
    }
    return fail('unexpected token');
  };
  const result = value(0);
  ws();
  if (pos !== text.length) fail('trailing data');
  return result;
}
