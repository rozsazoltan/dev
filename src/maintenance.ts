import { randomBytes } from 'node:crypto';
import {
  chmodSync, constants, copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync,
  readlinkSync, realpathSync, renameSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { rejectLinks } from './install.ts';

const privateDir = { mode: 0o700 };
const secret = (name: string) => name.toLowerCase() === '.secrets';
const ignored = (name: string) => ['node_modules', '.install-backups', '.git'].includes(name.toLowerCase()) ||
  /^\..+\.rzdev-[a-f0-9]{32}$/i.test(name);

function configRoot(directory: string): string {
  const root = resolve(directory);
  if (root === dirname(root)) throw new Error('Refusing to migrate a filesystem root.');
  rejectLinks(dirname(root), dirname(dirname(root)));
  if (secret(basename(root)) || !statSync(root).isDirectory()) throw new Error('Expected an OpenCode configuration directory.');
  return root;
}

export function inspectLinks(directory: string): string[] {
  const root = configRoot(directory);
  const links: string[] = [];
  function visit(path: string) {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) {
      if (relative(root, path).split(sep).some(secret)) console.log('Link inside .secrets (target hidden)');
      else console.log(`Link: ${path} -> ${readlinkSync(path)}`);
      links.push(path);
    } else if (stat.isDirectory()) {
      for (const name of readdirSync(path)) {
        if (!ignored(name)) visit(join(path, name));
      }
    }
  }
  visit(root);
  if (!links.length) console.log(`No configuration links found: ${root}`);
  return links;
}

function stage(source: string, destination: string, dryRun: boolean, copySecrets: boolean, parents: Set<string>) {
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

function backupPath(root: string, id: string): string {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid migration ID.');
  return join(dirname(root), `.${basename(root)}.rzdev-${id}`);
}

// Keep both versions. Undo successful renames in reverse order if any swap fails.
function swap(paths: string[], backup: string, restoring: boolean) {
  const moves: [string, string][] = [];
  function move(from: string, to: string) {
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

export function migrate(directory: string, dryRun: boolean, copySecrets: boolean) {
  const root = configRoot(directory);
  const paths = inspectLinks(root).filter(path => {
    if (copySecrets || !relative(root, path).split(sep).some(secret)) return true;
    console.log('Leaving .secrets linked; use --copy-secrets to detach it.');
    return false;
  });
  if (!paths.length) return;
  const id = randomBytes(16).toString('hex');
  const backup = backupPath(root, id);
  if (!dryRun) {
    mkdirSync(backup, privateDir);
    console.log(`Migration backup: ${backup}`);
  }
  const parents = new Set<string>();
  for (let dir = dirname(root); ; dir = dirname(dir)) {
    parents.add(realpathSync(dir));
    if (dir === dirname(dir)) break;
  }
  paths.forEach((path, i) => {
    console.log(`${dryRun ? '[dry-run] ' : ''}Local copy: ${path}`);
    stage(path, join(backup, `stage-${i}`), dryRun, copySecrets, parents);
  });
  if (dryRun) return;
  writeFileSync(join(backup, 'paths.json'), JSON.stringify(paths.map(path => relative(root, path))), { flag: 'wx' });
  swap(paths, backup, false);
  console.log(`Restore with: rzdev restore ${id}`);
  console.log('Review host-specific paths, then run rzdev update and rzdev doctor.');
}

export function restore(directory: string, id: string, dryRun: boolean) {
  const root = configRoot(directory);
  const backup = backupPath(root, id);
  const manifest = join(backup, 'paths.json');
  rejectLinks(manifest, backup);
  const entries: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
  if (!Array.isArray(entries) || !entries.length) throw new Error('Invalid migration backup.');
  const paths = entries.map((entry, i) => {
    if (typeof entry !== 'string' || isAbsolute(entry) || entry.split(/[\\/]/).includes('..') || relative(root, resolve(root, entry)) !== entry) {
      throw new Error('Invalid migration path.');
    }
    const path = resolve(root, entry);
    rejectLinks(path, root);
    if (!lstatSync(join(backup, `link-${i}`)).isSymbolicLink()) throw new Error('Missing original link.');
    console.log(`${dryRun ? '[dry-run] ' : ''}Restore link: ${path}`);
    return path;
  });
  if (dryRun) return;
  swap(paths, backup, true);
  console.log(`Local copies retained in ${backup}`);
}
