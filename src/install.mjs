import {
  appendFileSync,
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { homedir } from 'node:os';

const CONFIG_ITEMS = [
  'AGENTS.md',
  'dcp.jsonc',
  'oh-my-opencode-slim.jsonc',
  'prompts',
  'oh-my-opencode-slim',
];

function lstatOrNull(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function warnMissingSecrets(configPath, configDir, warn) {
  let config;
  try {
    config = readFileSync(configPath, 'utf8');
  } catch {
    warn(`Cannot check secret references in ${configPath}`);
    return;
  }

  const names = new Set();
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
      if (error.code !== 'ENOENT') {
        warn(`Warning: cannot check secret file: ${path}`);
        continue;
      }
    }
    warn(`Warning: missing or empty secret file: ${path}`);
  }
}

function isSameContent(source, destination) {
  const digest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
  return digest(source) === digest(destination);
}

function stampNow(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function writeAction(log, dryRun, action, value) {
  log(`${dryRun ? '[dry-run] ' : ''}${action}: ${value}`);
}

function walkFiles(directory, base = directory) {
  const files = [];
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

export function resolveConfigDir(homeDir = homedir(), env = process.env) {
  return env.OPENCODE_CONFIG_DIR || join(env.XDG_CONFIG_HOME || join(homeDir, '.config'), 'opencode');
}

function resolveWindowsProfile(homeDir, env = process.env) {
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

function rejectLinks(path, root) {
  for (let current = resolve(path); ; current = dirname(current)) {
    if (lstatOrNull(current)?.isSymbolicLink()) {
      throw new Error(`Preserving existing symlink: ${current}. Migrate it manually before installing.`);
    }
    if (current === resolve(root) || current === dirname(current)) return;
  }
}

function installFile(source, destination, relativePath, context) {
  const { backupRoot, dryRun, log, warn, stats } = context;
  rejectLinks(dirname(destination), context.targetDir);
  const destinationStat = lstatOrNull(destination);

  if (destinationStat && !destinationStat.isFile()) {
    warn(`Preserving symlink or non-file target: ${destination}`);
    stats.conflicts++;
    return;
  }

  if (destinationStat?.isFile()) {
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

function installConfigItem(source, destination, relativePath, context) {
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

function updateWindowsProfile(context, { sourceDir, configDir, profilePath, dryRun, log, warn, stats, stamp }) {
  const helperSource = join(sourceDir, 'scripts', 'opencode-desktop.ps1');
  if (!isFile(helperSource)) {
    warn(`Missing Desktop CLI helper: ${helperSource}`);
    stats.skipped++;
    return;
  }

  const helperTarget = join(configDir, 'opencode-desktop.ps1');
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

function installPlugins(sourceRoot, targetDir, context) {
  const pluginsRoot = join(sourceRoot, 'plugins');
  if (!existsSync(pluginsRoot)) {
    context.warn(`Missing package plugins directory: ${pluginsRoot}`);
    context.stats.skipped++;
    return;
  }
  const plugins = readdirSync(pluginsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isFile(join(pluginsRoot, entry.name, 'package.json')))
    .map((entry) => entry.name)
    .sort();
  for (const plugin of plugins) {
    installConfigItem(
      join(pluginsRoot, plugin),
      join(targetDir, 'bundled-plugins', plugin),
      join('bundled-plugins', plugin),
      context,
    );
  }
}

export function installConfig(options = {}) {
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
  const stats = { added: 0, updated: 0, unchanged: 0, conflicts: 0, skipped: 0, backups: 0 };
  const context = { targetDir, backupRoot, dryRun, log, warn, stats };
  const template = platform === 'win32' ? 'opencode.jsonc' : 'opencode-wsl.jsonc';
  const configSource = join(sourceRoot, 'config', template);
  for (const directory of [
    join(targetDir, 'commands'),
    join(targetDir, 'bundled-plugins'),
    join(targetDir, '.install-backups'),
    join(homeDir, '.config', 'opencode', 'commands'),
    join(homeDir, '.agents', 'skills'),
  ]) {
    rejectLinks(directory, dirname(dirname(directory)));
  }

  installConfigItem(configSource, join(targetDir, 'opencode.jsonc'), 'opencode.jsonc', context);
  for (const item of CONFIG_ITEMS) {
    const source = join(sourceRoot, 'config', item);
    const destination = join(targetDir, item);
    installConfigItem(source, destination, item, context);
  }
  installPlugins(sourceRoot, targetDir, context);
  warnMissingSecrets(configSource, targetDir, warn);

  if (platform === 'win32') {
    const worktrunk = join(homeDir, '.config', 'worktrunk', 'config.toml');
    if (isFile(worktrunk)) {
      installFile(worktrunk, join(appDataDir, 'worktrunk', 'config.toml'), 'worktrunk/config.toml',
        { ...context, targetDir: appDataDir });
    }
    updateWindowsProfile(context, {
      sourceDir: sourceRoot, configDir: targetDir, profilePath: profile, dryRun, log, warn, stats, stamp,
    });
  }

  log(`Config: ${targetDir}`);
  log(
    `Summary: ${stats.added} added, ${stats.updated} updated, ${stats.unchanged} unchanged, ${stats.conflicts} conflicts, ${stats.skipped} skipped`,
  );
  return stats;
}

function readCommand(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.error || result.status !== 0) return null;
  return result.stdout;
}

function isExactVersion(version) {
  return !/^[\^~<>=*]/.test(version);
}

export function collectPluginDependencies(sourceDir) {
  const pluginsRoot = join(resolve(sourceDir), 'plugins');
  if (!existsSync(pluginsRoot)) return {};
  const dependencies = {};
  const manifests = readdirSync(pluginsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isFile(join(pluginsRoot, entry.name, 'package.json')))
    .map((entry) => entry.name)
    .sort();
  for (const name of manifests) {
    const manifest = JSON.parse(readFileSync(join(pluginsRoot, name, 'package.json'), 'utf8'));
    for (const [dependency, version] of Object.entries(manifest.dependencies || {})) {
      const current = dependencies[dependency];
      if (!current) {
        dependencies[dependency] = version;
      } else if (current !== version && isExactVersion(version) && !isExactVersion(current)) {
        dependencies[dependency] = version;
      } else if (current !== version && isExactVersion(version) && isExactVersion(current)) {
        throw new Error(`Conflicting plugin dependency versions for ${dependency}: ${current} and ${version}`);
      }
    }
  }
  return Object.fromEntries(Object.entries(dependencies).sort(([left], [right]) => left.localeCompare(right)));
}

function runNpmInstall(directory) {
  const args = ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'];
  const options = { cwd: directory, encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024 };
  if (process.platform === 'win32') {
    const command = process.env.ComSpec || 'cmd.exe';
    return spawnSync(command, ['/d', '/s', '/c', `npm ${args.join(' ')}`], options);
  }
  return spawnSync('npm', args, options);
}

export function installPluginDependencies(options = {}) {
  const {
    sourceDir,
    homeDir = homedir(),
    configDir = resolveConfigDir(homeDir),
    dryRun = false,
    log = console.log,
  } = options;
  if (!sourceDir) throw new Error('sourceDir is required');

  const dependencies = collectPluginDependencies(sourceDir);
  const dependencyNames = Object.keys(dependencies);
  if (dependencyNames.length === 0) {
    log('Plugin dependencies: none');
    return { manifestChanged: false, installed: false };
  }

  const pluginsDir = join(resolve(configDir), 'bundled-plugins');
  const manifestPath = join(pluginsDir, 'package.json');
  for (const item of ['package.json', 'package-lock.json', 'node_modules']) {
    rejectLinks(join(pluginsDir, item), configDir);
  }
  const desiredManifest = `${JSON.stringify(
    {
      name: '@rozsazoltan/dev-plugins',
      private: true,
      dependencies,
    },
    null,
    2,
  )}\n`;
  const existingManifest = isFile(manifestPath) ? readFileSync(manifestPath, 'utf8') : null;
  const manifestChanged = existingManifest !== desiredManifest;
  const missing = dependencyNames.filter((dependency) => {
    const path = join(pluginsDir, 'node_modules', ...dependency.split('/'), 'package.json');
    rejectLinks(path, pluginsDir);
    if (!isFile(path)) return true;
    return isExactVersion(dependencies[dependency]) &&
      JSON.parse(readFileSync(path, 'utf8')).version !== dependencies[dependency];
  });
  const label = dependencyNames.map((name) => `${name}@${dependencies[name]}`).join(', ');

  if (!manifestChanged && missing.length === 0) {
    log(`Plugin dependencies up to date: ${label}`);
    return { manifestChanged: false, installed: false };
  }
  if (dryRun) {
    writeAction(log, true, 'install plugin dependencies', `${label} in ${pluginsDir}`);
    return { manifestChanged, installed: false };
  }

  mkdirSync(pluginsDir, { recursive: true });
  if (manifestChanged) writeFileSync(manifestPath, desiredManifest);
  log(`Installing plugin dependencies: ${label}`);
  const result = runNpmInstall(pluginsDir);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`npm install failed for plugin dependencies (exit ${result.status})`);
  }
  log(`Installed plugin dependencies: ${label}`);
  return { manifestChanged, installed: true };
}
