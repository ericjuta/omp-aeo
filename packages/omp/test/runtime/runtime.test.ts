import { test, expect } from 'bun:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseJSON } from '../../../core/src/contracts/json.ts';
import { qualifyOMP } from '../../src/qualification.ts';
import { validatePin } from '../../src/launch.ts';
import type { RuntimePin } from '../../src/types.ts';
const pinPath = process.env.INTENT_LAB_RUNTIME_PIN;
(pinPath ? test : test.skip)(
  'actual pinned OMP with local fake provider, never paid inference',
  async () => {
    const runtime = parseJSON(await readFile(pinPath!)) as RuntimePin;
    validatePin(runtime);
    const directory = await mkdtemp(join(tmpdir(), 'intent-runtime-qualification-'));
    const result = await qualifyOMP({ runtime, outputDir: join(directory, 'receipt') });
    expect(result.tests.filter((t) => !t.passed)).toEqual([]);
    expect(result.qualified).toBe(true);
  },
  600000,
);
