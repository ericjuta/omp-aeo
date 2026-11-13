import { chmod, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
/** Call only for a fresh mkdtemp-owned root. Never follow symlinks. */
export async function removeTemporary(root: string): Promise<void> {
  async function unlock(path: string): Promise<void> {
    await chmod(path, 0o700);
    for (const entry of await readdir(path, { withFileTypes: true }))
      if (entry.isDirectory()) await unlock(join(path, entry.name));
  }
  await unlock(root);
  await rm(root, { recursive: true, force: true });
}
