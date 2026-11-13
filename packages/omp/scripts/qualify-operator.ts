import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseJSON } from '../../core/src/contracts/json.ts';
import { qualifyOperatorOMP } from '../src/operator-qualification.ts';
import { validatePin } from '../src/launch.ts';
import type { RuntimePin } from '../src/types.ts';
const [pinPath, outputDir, skillDirectory = '.omp/skills/aeo-wizard'] = process.argv.slice(2);
if (!pinPath || !outputDir)
  throw new Error(
    'Usage: bun packages/omp/scripts/qualify-operator.ts <pin.json> <new-output-directory> [skill-directory]',
  );
const runtime = parseJSON(await readFile(resolve(pinPath))) as RuntimePin;
validatePin(runtime);
const receipt = await qualifyOperatorOMP({
  runtime,
  outputDir: resolve(outputDir),
  skillDirectory: resolve(skillDirectory),
});
console.log(JSON.stringify(receipt, null, 2));
if (!receipt.passed) process.exitCode = 1;
