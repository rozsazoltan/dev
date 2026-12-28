import { chmodSync, constants, copyFileSync, lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const privateDir = { mode: 0o700 };
export const secret = (name: string) => name.toLowerCase() === '.secrets';
export const ignored = (name: string) => ['node_modules', '.install-backups', '.git'].includes(name.toLowerCase()) ||
  /^\..+\.rzdev-[a-f0-9]{32}$/i.test(name);

export function stage(source: string, destination: string, dryRun: boolean, copySecrets: boolean, parents: Set<string>): void {
  if (secret(basename(source)) && !copySecrets) {
    console.log('Skipping .secrets; provision credentials locally or use --copy-secrets.');
    return;
  }
  const target = realpathSync(source);
  if (!copySecrets && target.split(/[\\/]/).some(secret)) throw new Error('Secret target requires --copy-secrets.');
  const stat = statSync(target);
  if (stat.isFile()) {
    if (!dryRun) {
      copyFileSync(target, destination, constants.COPYFILE_EXCL);
      chmodSync(destination, stat.mode & 0o700);
    }
    return;
  }
  if (!stat.isDirectory() || parents.has(target)) throw new Error(`Unsupported or cyclic link: ${source}`);
  if (!dryRun) mkdirSync(destination, privateDir);
  parents.add(target);
  for (const name of readdirSync(target)) {
    if (!ignored(name)) stage(join(target, name), join(destination, name), dryRun, copySecrets, parents);
  }
  parents.delete(target);
}

export function backupPath(root: string, id: string): string {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid migration ID.');
  return join(dirname(root), `.${basename(root)}.rzdev-${id}`);
}

// Keep both versions. Undo successful renames in reverse order if any swap fails.
export function swap(paths: string[], backup: string, restoring: boolean): void {
  const moves: [string, string][] = [];
  function move(from: string, to: string): void {
    if (lstatSync(to, { throwIfNoEntry: false })) throw new Error(`Destination already exists: ${to}`);
    renameSync(from, to);
    moves.push([to, from]);
  }
  try {
    paths.forEach((path, i) => {
      move(path, join(backup, `${restoring ? 'local' : 'link'}-${i}`));
      move(join(backup, `${restoring ? 'link' : 'stage'}-${i}`), path);
    });
  } catch (error) {
    for (const [from, to] of moves.reverse()) renameSync(from, to);
    throw error;
  }
}
