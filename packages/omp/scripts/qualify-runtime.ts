import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseJSON } from '../../core/src/contracts/json.ts';
import { qualifyOMP } from '../src/qualification.ts';
import { validatePin } from '../src/launch.ts';
import type { RuntimePin } from '../src/types.ts';
const [pinPath, outputDir] = process.argv.slice(2);
if (!pinPath || !outputDir)
  throw new Error(
    'Usage: bun packages/omp/scripts/qualify-runtime.ts <pin.json> <new-output-directory>',
  );
const runtime = parseJSON(await readFile(resolve(pinPath))) as RuntimePin;
validatePin(runtime);
const receipt = await qualifyOMP({ runtime, outputDir: resolve(outputDir) });
console.log(
  JSON.stringify(
    {
      qualified: receipt.qualified,
      receipt: resolve(outputDir, 'qualification.json'),
      tests: receipt.tests.map((t) => ({ id: t.id, passed: t.passed, detail: t.detail })),
    },
    null,
    2,
  ),
);
if (!receipt.qualified) process.exitCode = 1;
