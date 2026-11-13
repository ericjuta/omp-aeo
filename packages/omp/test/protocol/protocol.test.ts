import { test, expect } from 'bun:test';
import { checkProtocol } from '../../src/protocol-checks.ts';
test('strict non-network fake-peer qualification matrix', () => {
  const results = checkProtocol();
  expect(results.filter((r) => !r.passed)).toEqual([]);
});
