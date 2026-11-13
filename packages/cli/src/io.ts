import { constants } from 'node:fs';
import { open, mkdir, realpath, stat, rename, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { canonicalJSON, parseJSON, sha256 } from '../../core/src/contracts/json.ts';
import { validateRecord, type RecordMap } from '../../core/src/contracts/validate.ts';

export const MAX_FILE_BYTES = 16 * 1024 * 1024;
export async function readBytes(path: string, max = MAX_FILE_BYTES): Promise<Uint8Array> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > max) throw new Error('Input is not a bounded regular file');
    const bytes = new Uint8Array(info.size + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await file.read(bytes, used, bytes.length - used);
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (used > info.size) throw new Error('Input changed while reading');
    return bytes.subarray(0, used);
  } finally {
    await file.close();
  }
}
export async function readJSON(path: string): Promise<unknown> {
  return parseJSON(await readBytes(path));
}
export async function readRecord<K extends keyof RecordMap>(
  kind: K,
  path: string,
): Promise<RecordMap[K]> {
  return validateRecord(kind, await readJSON(path));
}
export async function readRecords<K extends keyof RecordMap>(
  kind: K,
  path: string,
): Promise<RecordMap[K][]> {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await readBytes(path));
  return text
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => validateRecord(kind, parseJSON(line)));
}
export async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}
/** Only paths beneath the evidence root, including after symlink resolution, may be read. */
export async function evidencePath(root: string, path: string): Promise<string> {
  if (
    isAbsolute(path) ||
    !path ||
    path.includes('\\') ||
    path.split('/').some((p) => p === '..' || p === '.')
  )
    throw new Error('Evidence path escapes root');
  const base = await realpath(root);
  const target = await realpath(resolve(base, path));
  const rel = relative(base, target);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    throw new Error('Evidence symlink escapes root');
  return target;
}
export async function privateDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 });
}
export async function writeExclusive(path: string, bytes: string | Uint8Array): Promise<void> {
  await privateDirectory(dirname(path));
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(bytes);
    await file.sync();
  } finally {
    await file.close();
  }
}
export async function writeJSON(path: string, value: unknown): Promise<void> {
  await writeExclusive(path, canonicalJSON(value) + '\n');
}
export async function replaceJSON(path: string, value: unknown): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeJSON(temp, value);
  try {
    await rename(temp, path);
  } catch (error) {
    await unlink(temp);
    throw error;
  }
}
export async function copyEvidence(
  root: string,
  destination: string,
  paths: Iterable<string>,
): Promise<void> {
  for (const path of new Set(paths)) {
    const bytes = await readBytes(await evidencePath(root, path));
    await writeExclusive(resolve(destination, path), bytes);
  }
}
export async function checkFileDigest(root: string, path: string, expected: string): Promise<void> {
  if (sha256(await readBytes(await evidencePath(root, path))) !== expected)
    throw new Error(`Evidence digest mismatch: ${path}`);
}
