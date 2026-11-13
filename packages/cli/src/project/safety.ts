import { lstat, mkdir, rename, unlink } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { canonicalJSON } from '../../../core/src/contracts/json.ts';
import { writeExclusive } from '../io.ts';

/** Reject, rather than persist or echo, accidental credential material. */
export function assertNoSecrets(value: unknown): void {
  canonicalJSON(value); // Reject unsupported objects, undefined and non-JSON values before inspecting text.
  const patterns = [
    /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/i,
    /\b(?:sk-[a-zA-Z0-9_-]{12,}|gh[pousr]_[a-zA-Z0-9]{16,}|github_pat_[a-zA-Z0-9_]{16,}|AKIA[A-Z0-9]{16})\b/,
    /\bBearer\s+[a-zA-Z0-9+/_.=-]{8,}/i,
    /https?:\/\/[^\s"/]+:[^\s"/]+@/i,
    /(?:[?&])(?:access_token|api_key|token|secret|password)=[^\s"&#]+/i,
    /\b(?:[a-z0-9]+[_-])*(?:api[_-]?key|secret[_-]?key|access[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|password|authorization|cookie|token)\s*(?:\\?"|')?\s*[:=]\s*(?:\\?"|')?[^\s"'\\,}]+/i,
  ];
  const reject = () => {
    throw new Error(
      'Credential material rejected; use credential references and remove secrets before saving',
    );
  };
  const walk = (entry: unknown, key = ''): void => {
    if (key === 'credential_refs') {
      if (
        !entry ||
        typeof entry !== 'object' ||
        Array.isArray(entry) ||
        Object.values(entry).some(
          (ref) => typeof ref !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(ref),
        )
      )
        reject();
      return;
    }
    if (typeof entry === 'string') {
      if (patterns.some((pattern) => pattern.test(entry))) reject();
      for (const match of entry.matchAll(/\bBasic\s+([A-Za-z0-9+/]+={0,2})/gi)) {
        const token = match[1]!;
        const decoded = Buffer.from(token, 'base64');
        if (decoded.includes(58) && decoded.toString('base64') === token) reject();
      }
      if (
        /^(?:[a-z0-9]+[_-])*(?:api[_-]?key|password|token|secret|cookie|authorization|private[_-]?key)$/i.test(
          key,
        )
      )
        reject();
    } else if (Array.isArray(entry)) {
      for (const item of entry) walk(item);
    } else if (entry && typeof entry === 'object') {
      for (const [name, child] of Object.entries(entry)) walk(child, name);
    }
  };
  walk(value);
}

export function assertSlug(slug: string): void {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(slug))
    throw new Error(
      'Project slug must contain lowercase letters, digits and internal hyphens only (1–64 characters)',
    );
}

/** Reject lexical traversal and symlinked write ancestors, including nonexistent destinations. */
export async function writableRoot(path: string): Promise<string> {
  if (path.includes('\\') || path.split('/').includes('..'))
    throw new Error('Project destination traversal rejected');
  const root = resolve(path);
  if (root.split(sep).includes('.omp') || root.split(sep).includes('frozen'))
    throw new Error('Project drafts cannot be written to skill or frozen directories');
  let cursor = root;
  for (;;) {
    try {
      const info = await lstat(cursor);
      if (info.isSymbolicLink() || !info.isDirectory())
        throw new Error('Project destination must use real directories');
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  await mkdir(root, { recursive: true, mode: 0o700 });
  return root;
}

export async function atomicText(path: string, text: string): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeExclusive(temporary, text);
  try {
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

export const jsonText = (value: unknown): string => canonicalJSON(value) + '\n';
export const jsonLines = (values: readonly unknown[]): string => values.map(jsonText).join('');
