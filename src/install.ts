import {
  appendFileSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { apmDirectories, bundledPlugins, errorCode, isFile, lstatOrNull, rejectLinks, resolveConfigDir, stampNow } from './paths.ts';

export { rejectLinks, resolveConfigDir } from './paths.ts';
export { collectPluginDependencies, installPluginDependencies } from './dependencies.ts';

const CONFIG_ITEMS = [
  'AGENTS.md',
  'dcp.jsonc',
  'oh-my-opencode-slim.jsonc',
  'prompts',
  'oh-my-opencode-slim',
];

type Log = (message: string) => void;

interface InstallStats {
  added: number;
  updated: number;
  unchanged: number;
  conflicts: number;
  skipped: number;
  backups: number;
}

interface InstallContext {
  preserveConfig?: boolean;
  targetDir: string;
  backupRoot: string;
  dryRun: boolean;
  log: Log;
  warn: Log;
  stats: InstallStats;
}

interface InstallOptions {
  sourceDir?: string;
  platform?: string;
  homeDir?: string;
  configDir?: string;
  appDataDir?: string;
  profilePath?: string | null;
  preserveConfig?: boolean;
  dryRun?: boolean;
  log?: Log;
  warn?: Log;
  now?: Date;
}

interface WalkedFile {
  source: string;
  relative: string;
}

function warnMissingSecrets(configPath: string, configDir: string, warn: Log): void {
  let config: string;
  try {
    config = readFileSync(configPath, 'utf8');
  } catch {
    warn(`Cannot check secret references in ${configPath}`);
    return;
  }

  const names = new Set<string>();
  // Match JSON strings before comments so URLs and commented-out settings are handled correctly.
  for (const [token] of config.matchAll(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g)) {
    if (!token.startsWith('"')) continue;
    for (const [, name] of token.matchAll(/\{file:\.\/\.secrets\/([\w.-]+(?:\/[\w.-]+)*)\}/g)) {
      if (!name.split('/').includes('..')) names.add(name);
    }
  }
  for (const name of names) {
    const path = join(configDir, '.secrets', name);
    try {
      const file = statSync(path);
      if (file.isFile() && file.size > 0) continue;
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') {
        warn(`Warning: cannot check secret file: ${path}`);
        continue;
      }
    }
    warn(`Warning: missing or empty secret file: ${path}`);
  }
}

function isSameContent(source: string, destination: string): boolean {
  const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
  return digest(source) === digest(destination);
}

function writeAction(log: Log, dryRun: boolean, action: string, value: string): void {
  log(`${dryRun ? '[dry-run] ' : ''}${action}: ${value}`);
}

function walkFiles(directory: string, base: string = directory): WalkedFile[] {
  const files: WalkedFile[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      files.push(...walkFiles(fullPath, base));
    } else {
      files.push({ source: fullPath, relative: relative(base, fullPath) });
    }
  }
  return files;
}

function resolveWindowsProfile(homeDir: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env.DEV_POWERSHELL_PROFILE) return env.DEV_POWERSHELL_PROFILE;
  const fromPowerShell = process.platform === 'win32'
    ? readCommand('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '[Environment]::GetFolderPath("MyDocuments")',
      ])
    : null;
  const documents = fromPowerShell?.trim() || join(homeDir, 'Documents');
  const candidates = [
    join(documents, 'PowerShell', 'Microsoft.PowerShell_profile.ps1'),
    join(documents, 'WindowsPowerShell', 'Microsoft.PowerShell_profile.ps1'),
  ];
  return candidates.find((path) => existsSync(path)) || candidates[0];
}

function installFile(source: string, destination: string, relativePath: string, context: InstallContext): void {
  const { backupRoot, dryRun, log, warn, stats } = context;
  rejectLinks(dirname(destination), context.targetDir);
  const destinationStat = lstatOrNull(destination);

  if (destinationStat && !destinationStat.isFile()) {
    warn(`Preserving symlink or non-file target: ${destination}`);
    stats.conflicts++;
    return;
  }

  if (destinationStat?.isFile()) {
    if (context.preserveConfig && !relativePath.startsWith('bundled-plugins' + sep)) {
      stats.unchanged++;
      return;
    }
    if (isSameContent(source, destination)) {
      stats.unchanged++;
      return;
    }
    if (!dryRun) {
      const backup = join(backupRoot, relativePath);
      rejectLinks(backup, dirname(backupRoot));
      mkdirSync(dirname(backup), { recursive: true });
      copyFileSync(destination, backup, constants.COPYFILE_EXCL);
      copyFileSync(source, destination);
    }
    writeAction(log, dryRun, 'update', destination);
    stats.updated++;
    return;
  }

  if (!dryRun) {
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(source, destination, constants.COPYFILE_EXCL);
  }
  writeAction(log, dryRun, 'create', destination);
  stats.added++;
}

function installConfigItem(source: string, destination: string, relativePath: string, context: InstallContext): void {
  const { log, warn, stats } = context;
  const sourceStat = lstatOrNull(source);
  if (!sourceStat) {
    warn(`Missing package config item: ${source}`);
    stats.skipped++;
    return;
  }
  if (sourceStat.isDirectory()) {
    for (const file of walkFiles(source)) {
      installFile(
        file.source,
        join(destination, file.relative),
        join(relativePath, file.relative),
        context,
      );
    }
    return;
  }
  installFile(source, destination, relativePath, context);
}

function updateWindowsProfile(context: InstallContext, sourceDir: string, profilePath: string | null, stamp: string): void {
  const { targetDir, dryRun, log, warn, stats } = context;
  const helperSource = join(sourceDir, 'scripts', 'opencode-desktop.ps1');
  if (!isFile(helperSource)) {
    warn(`Missing Desktop CLI helper: ${helperSource}`);
    stats.skipped++;
    return;
  }

  const helperTarget = join(targetDir, 'opencode-desktop.ps1');
  installFile(helperSource, helperTarget, 'opencode-desktop.ps1', context);
  if (!lstatOrNull(helperTarget)?.isFile() && !dryRun) return;

  if (!profilePath) {
    warn('PowerShell profile path is not available; skipping profile update.');
    stats.skipped++;
    return;
  }

  rejectLinks(profilePath, dirname(profilePath));
  let existing = '';
  if (isFile(profilePath)) existing = readFileSync(profilePath, 'utf8');
  if (/opencode-desktop\.ps1/.test(existing)) {
    stats.unchanged++;
    return;
  }

  if (!dryRun) {
    if (existsSync(profilePath)) copyFileSync(profilePath, `${profilePath}.bak-${stamp}`, constants.COPYFILE_EXCL);
    mkdirSync(dirname(profilePath), { recursive: true });
    const escaped = helperTarget.replaceAll("'", "''");
    const prefix = existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
    appendFileSync(
      profilePath,
      `${prefix}# >>> rozsazoltan/dev >>>\n. '${escaped}'\n# <<< rozsazoltan/dev <<<\n`,
    );
  }
  writeAction(log, dryRun, 'update profile', profilePath);
  stats.updated++;
}

function installPlugins(sourceRoot: string, context: InstallContext): void {
  const pluginsRoot = join(sourceRoot, 'plugins');
  if (!existsSync(pluginsRoot)) {
    context.warn(`Missing package plugins directory: ${pluginsRoot}`);
    context.stats.skipped++;
    return;
  }
  for (const plugin of bundledPlugins(pluginsRoot)) {
    installConfigItem(
      join(pluginsRoot, plugin),
      join(context.targetDir, 'bundled-plugins', plugin),
      join('bundled-plugins', plugin),
      context,
    );
  }
}

export function installConfig(options: InstallOptions = {}): InstallStats {
  const {
    sourceDir,
    platform = process.platform,
    homeDir = homedir(),
    configDir = resolveConfigDir(homeDir),
    appDataDir = process.env.APPDATA || join(homeDir, 'AppData', 'Roaming'),
    profilePath = platform === 'win32' ? resolveWindowsProfile(homeDir) : null,
    dryRun = false,
    log = console.log,
    warn = console.warn,
    now = new Date(),
  } = options;
  if (!sourceDir) throw new Error('sourceDir is required');

  const sourceRoot = resolve(sourceDir);
  const targetDir = resolve(configDir);
  const profile = profilePath ? resolve(profilePath) : profilePath;
  const stamp = stampNow(now);
  const backupRoot = join(targetDir, '.install-backups', stamp);
  const stats: InstallStats = { added: 0, updated: 0, unchanged: 0, conflicts: 0, skipped: 0, backups: 0 };
  const context: InstallContext = { targetDir, backupRoot, dryRun, log, warn, stats, preserveConfig: options.preserveConfig };
  const template = platform === 'win32' ? 'opencode.jsonc' : 'opencode-wsl.jsonc';
  const configSource = join(sourceRoot, 'config', template);
  for (const directory of [
    join(targetDir, 'commands'),
    join(targetDir, 'bundled-plugins'),
    join(targetDir, '.install-backups'),
    ...Object.values(apmDirectories(homeDir)),
  ]) {
    rejectLinks(directory, dirname(dirname(directory)));
  }

  installConfigItem(configSource, join(targetDir, 'opencode.jsonc'), 'opencode.jsonc', context);
  for (const item of CONFIG_ITEMS) {
    const source = join(sourceRoot, 'config', item);
    const destination = join(targetDir, item);
    installConfigItem(source, destination, item, context);
  }
  installPlugins(sourceRoot, context);
  warnMissingSecrets(configSource, targetDir, warn);

  if (platform === 'win32' && !options.preserveConfig) {
    const worktrunk = join(homeDir, '.config', 'worktrunk', 'config.toml');
    if (isFile(worktrunk)) {
      installFile(worktrunk, join(appDataDir, 'worktrunk', 'config.toml'), 'worktrunk/config.toml',
        { ...context, targetDir: appDataDir });
    }
    updateWindowsProfile(context, sourceRoot, profile, stamp);
  }

  log(`Config: ${targetDir}`);
  log(
    `Summary: ${stats.added} added, ${stats.updated} updated, ${stats.unchanged} unchanged, ${stats.conflicts} conflicts, ${stats.skipped} skipped`,
  );
  return stats;
}

function readCommand(command: string, args: string[]): string | null {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.error || result.status !== 0) return null;
  return result.stdout;
}
