import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { backupPath, ignored, privateDir, secret, stage, swap } from './migration-backup.ts';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { apmDirectories, lstatOrNull, rejectLinks } from './paths.ts';

type LinkBase = 'config' | 'home';

interface LinkEntry {
  base: LinkBase;
  root: string;
  path: string;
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
  const { skills, commands } = apmDirectories(home);
  inspectProtected(skills, home);
  inspectProtected(commands, dirname(dirname(commands)));
  return { root, links };
}

export function inspectLinks(directory: string, homeDir: string = homedir()): string[] {
  const { root, links } = discoverLinks(directory, homeDir);
  if (!links.length) console.log(`No configuration links found: ${root}`);
  return links.map((link) => link.path);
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

function restorePath(raw: unknown, root: string, home: string): string {
  // Legacy backups stored plain paths relative to the configuration directory.
  const entry = typeof raw === 'string' ? { base: 'config', path: raw } : raw;
  if (!entry || typeof entry !== 'object' || !('base' in entry) || !('path' in entry) ||
      (entry.base !== 'config' && entry.base !== 'home') || typeof entry.path !== 'string') {
    throw new Error('Invalid migration path.');
  }
  const anchor = entry.base === 'home' ? home : root;
  const path = resolve(anchor, entry.path);
  if (isAbsolute(entry.path) || entry.path.split(/[\\/]/).includes('..') || relative(anchor, path) !== entry.path) {
    throw new Error('Invalid migration path.');
  }
  let stop = root;
  if (entry.base === 'home') {
    const directory = Object.values(apmDirectories(home)).find((dir) => isWithin(dirname(dir), path));
    if (!directory) throw new Error('Invalid migration path.');
    stop = dirname(dirname(directory));
  }
  rejectLinks(path, stop);
  return path;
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
    const path = restorePath(raw, root, home);
    if (!lstatSync(join(backup, `link-${i}`)).isSymbolicLink()) throw new Error('Missing original link.');
    console.log(`${dryRun ? '[dry-run] ' : ''}Restore link: ${path}`);
    return path;
  });
  if (dryRun) return;
  swap(paths, backup, true);
  console.log(`Local copies retained in ${backup}`);
}
