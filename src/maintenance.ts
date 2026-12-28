import { randomBytes } from 'node:crypto';
import {
  chmodSync, constants, copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync,
  readlinkSync, realpathSync, renameSync, statSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { rejectLinks } from './install.ts';

const privateDir = { mode: 0o700 };
const secret = (name: string) => name.toLowerCase() === '.secrets';
const ignored = (name: string) => ['node_modules', '.install-backups', '.git'].includes(name.toLowerCase()) ||
  /^\..+\.rzdev-[a-f0-9]{32}$/i.test(name);

type LinkBase = 'config' | 'home';

interface LinkEntry {
  base: LinkBase;
  root: string;
  path: string;
}

function lstatOrNull(path: string): ReturnType<typeof lstatSync> | null {
  try {
    return lstatSync(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}

function isWithin(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

function configRoot(directory: string): string {
  const root = resolve(directory);
  if (root === dirname(root)) throw new Error('Refusing to migrate a filesystem root.');
  rejectLinks(dirname(root), dirname(dirname(root)));
  if (secret(basename(root)) || !statSync(root).isDirectory()) throw new Error('Expected an OpenCode configuration directory.');
  return root;
}

function reportLink(entry: LinkEntry): void {
  if (relative(entry.root, entry.path).split(sep).some(secret)) console.log('Link inside .secrets (target hidden)');
  else console.log(`Link: ${entry.path} -> ${readlinkSync(entry.path)}`);
}

function discoverLinks(directory: string, homeDir: string): { root: string; links: LinkEntry[] } {
  const root = configRoot(directory);
  const home = resolve(homeDir);
  const links: LinkEntry[] = [];
  const seen = new Set<string>();

  function visit(base: LinkBase, anchor: string, path: string): void {
    const stat = lstatOrNull(path);
    if (!stat) return;
    if (stat.isSymbolicLink()) {
      const key = resolve(path);
      if (seen.has(key)) return;
      seen.add(key);
      const entry: LinkEntry = { base, root: anchor, path: key };
      reportLink(entry);
      links.push(entry);
    } else if (stat.isDirectory()) {
      for (const name of readdirSync(path)) {
        if (!ignored(name)) visit(base, anchor, join(path, name));
      }
    }
  }

  function inspectProtected(path: string, stop: string): void {
    if (isWithin(root, path)) return;
    const chain: string[] = [];
    for (let current = resolve(path); current !== resolve(stop) && current !== dirname(current); current = dirname(current)) {
      chain.unshift(current);
    }
    for (const candidate of chain) {
      if (lstatOrNull(candidate)?.isSymbolicLink()) {
        visit('home', home, candidate);
        return;
      }
    }
    const stat = lstatOrNull(path);
    if (stat?.isDirectory()) visit('home', home, path);
  }

  visit('config', root, root);
  inspectProtected(join(home, '.agents', 'skills'), home);
  inspectProtected(join(home, '.config', 'opencode', 'commands'), join(home, '.config'));
  return { root, links };
}

export function inspectLinks(directory: string, homeDir: string = homedir()): string[] {
  const { root, links } = discoverLinks(directory, homeDir);
  if (!links.length) console.log(`No configuration links found: ${root}`);
  return links.map((link) => link.path);
}

function stage(source: string, destination: string, dryRun: boolean, copySecrets: boolean, parents: Set<string>): void {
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
function swap(paths: string[], backup: string, restoring: boolean): void {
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

export function migrate(directory: string, dryRun: boolean, copySecrets: boolean, homeDir: string = homedir()): void {
  const { root, links } = discoverLinks(directory, homeDir);
  if (!links.length) {
    console.log(`No configuration links found: ${root}`);
    return;
  }
  const targets = links.filter((link) => {
    if (copySecrets || !relative(link.root, link.path).split(sep).some(secret)) return true;
    console.log('Leaving .secrets linked; use --copy-secrets to detach it.');
    return false;
  });
  if (!targets.length) return;

  const id = randomBytes(16).toString('hex');
  const backup = backupPath(root, id);
  if (!dryRun) {
    mkdirSync(backup, privateDir);
    console.log(`Migration backup: ${backup}`);
  }
  const parents = new Set<string>();
  for (const start of [dirname(root), resolve(homeDir)]) {
    for (let dir = start; ; dir = dirname(dir)) {
      parents.add(realpathSync(dir));
      if (dir === dirname(dir)) break;
    }
  }
  targets.forEach((target, i) => {
    console.log(`${dryRun ? '[dry-run] ' : ''}Local copy: ${target.path}`);
    stage(target.path, join(backup, `stage-${i}`), dryRun, copySecrets, parents);
  });
  if (dryRun) return;
  writeFileSync(
    join(backup, 'paths.json'),
    JSON.stringify(targets.map((target) => ({ base: target.base, path: relative(target.root, target.path) }))),
    { flag: 'wx' },
  );
  swap(targets.map((target) => target.path), backup, false);
  console.log(`Restore with: rzdev restore ${id}`);
  console.log('Review host-specific paths, then run rzdev update and rzdev doctor.');
}

function allowedHomePath(relPath: string): boolean {
  const normalized = relPath.split(/[\\/]/).join('/');
  return normalized === '.agents' || normalized.startsWith('.agents/') ||
    normalized === '.config/opencode' || normalized.startsWith('.config/opencode/');
}

export function restore(directory: string, id: string, dryRun: boolean, homeDir: string = homedir()): void {
  const root = configRoot(directory);
  const home = resolve(homeDir);
  const backup = backupPath(root, id);
  const manifest = join(backup, 'paths.json');
  rejectLinks(manifest, backup);
  const entries: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
  if (!Array.isArray(entries) || !entries.length) throw new Error('Invalid migration backup.');
  const paths = entries.map((raw, i) => {
    let base: LinkBase = 'config';
    let relPath: string;
    if (typeof raw === 'string') {
      relPath = raw;
    } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const entry = raw as Record<string, unknown>;
      if ((entry.base === 'config' || entry.base === 'home') && typeof entry.path === 'string') {
        base = entry.base;
        relPath = entry.path;
      } else {
        throw new Error('Invalid migration path.');
      }
    } else {
      throw new Error('Invalid migration path.');
    }
    const anchor = base === 'home' ? home : root;
    if (isAbsolute(relPath) || relPath.split(/[\\/]/).includes('..') || relative(anchor, resolve(anchor, relPath)) !== relPath) {
      throw new Error('Invalid migration path.');
    }
    if (base === 'home' && !allowedHomePath(relPath)) throw new Error('Invalid migration path.');
    const path = resolve(anchor, relPath);
    const sepPos = relPath.split(/[\\/]/);
    const stop = base === 'home' ? (sepPos[0] === '.agents' ? home : join(home, '.config')) : root;
    rejectLinks(path, stop);
    if (!lstatSync(join(backup, `link-${i}`)).isSymbolicLink()) throw new Error('Missing original link.');
    console.log(`${dryRun ? '[dry-run] ' : ''}Restore link: ${path}`);
    return path;
  });
  if (dryRun) return;
  swap(paths, backup, true);
  console.log(`Local copies retained in ${backup}`);
}
