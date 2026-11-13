import { mkdir, copyFile, chmod, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const directory = resolve(dirname(fileURLToPath(import.meta.url)), '../.runtime');
const runtime = resolve(directory, '../runtime');
const expected = '942a0c59a13a2eccffceab551e73ca9a5a148d69ae6320b7bfa1a7a130aafad3';
await mkdir(directory, { recursive: true });
const binary = resolve(directory, 'omp');
let data: Buffer;
try {
  data = await readFile(binary);
} catch {
  const response = await fetch(
    'https://github.com/can1357/oh-my-pi/releases/download/v18.18.9/omp-linux-x64',
  );
  if (!response.ok) throw new Error(`Download failed: ${response.status}`);
  data = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(data).digest('hex') !== expected)
    throw new Error('Release SHA-256 mismatch');
  await writeFile(binary, data, { flag: 'wx', mode: 0o555 });
}
if (createHash('sha256').update(data).digest('hex') !== expected)
  throw new Error('Cached executable SHA-256 mismatch');
await chmod(binary, 0o555);
for (const name of ['Dockerfile', 'bootstrap.mjs'])
  await copyFile(resolve(runtime, name), resolve(directory, name));
const build = spawnSync(
  'docker',
  [
    'build',
    '--network=none',
    '--pull=false',
    '--iidfile',
    resolve(directory, 'image-id'),
    '--tag',
    'intent-lab-omp:18.18.9',
    directory,
  ],
  { stdio: 'inherit' },
);
if (build.status !== 0) throw new Error('Pinned runtime image build failed');
const imageDigest = (await readFile(resolve(directory, 'image-id'), 'utf8')).trim();
if (!/^sha256:[a-f0-9]{64}$/.test(imageDigest)) throw new Error('Invalid image digest');
await writeFile(
  resolve(directory, 'pin.json'),
  JSON.stringify(
    {
      release: '18.18.9',
      sourceCommit: '50da2d357039404a81d7c64622740ce13e4c54b4',
      executablePath: '/opt/omp',
      executableSha256: expected,
      imageDigest,
      dependencyLockSha256: 'b373f6f25523ebf61dde2831307ecdf3fbf965a49974f0357f9d40ee247f8b31',
    },
    null,
    2,
  ) + '\n',
);
console.log(resolve(directory, 'pin.json'));
