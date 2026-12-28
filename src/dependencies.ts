import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { bundledPlugins, isFile, rejectLinks, resolveConfigDir, stampNow } from './paths.ts';

interface PluginDependencyOptions {
  sourceDir?: string;
  homeDir?: string;
  configDir?: string;
  dryRun?: boolean;
  log?: (message: string) => void;
}

function isExactVersion(version: string): boolean {
  return !/^[\^~<>=*]/.test(version);
}

export function collectPluginDependencies(sourceDir: string): Record<string, string> {
  const pluginsRoot = join(resolve(sourceDir), 'plugins');
  if (!existsSync(pluginsRoot)) return {};
  const dependencies: Record<string, string> = {};
  for (const name of bundledPlugins(pluginsRoot)) {
    const manifest: { dependencies?: Record<string, string> } = JSON.parse(
      readFileSync(join(pluginsRoot, name, 'package.json'), 'utf8'),
    );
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

function runNpmInstall(directory: string): ReturnType<typeof spawnSync> {
  const args = ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'];
  const options = { cwd: directory, encoding: 'utf8' as const, windowsHide: true, maxBuffer: 4 * 1024 * 1024 };
  if (process.platform === 'win32') {
    const command = process.env.ComSpec || 'cmd.exe';
    return spawnSync(command, ['/d', '/s', '/c', `npm ${args.join(' ')}`], options);
  }
  return spawnSync('npm', args, options);
}

export function installPluginDependencies(options: PluginDependencyOptions = {}): { manifestChanged: boolean; installed: boolean } {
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
    const installed = JSON.parse(readFileSync(path, 'utf8')) as { version?: string };
    return isExactVersion(dependencies[dependency]) &&
      installed.version !== dependencies[dependency];
  });
  const label = dependencyNames.map((name) => `${name}@${dependencies[name]}`).join(', ');

  if (!manifestChanged && missing.length === 0) {
    log(`Plugin dependencies up to date: ${label}`);
    return { manifestChanged: false, installed: false };
  }
  if (dryRun) {
    log(`[dry-run] install plugin dependencies: ${label} in ${pluginsDir}`);
    return { manifestChanged, installed: false };
  }

  mkdirSync(pluginsDir, { recursive: true });
  if (manifestChanged && existingManifest !== null) {
    const backup = join(configDir, '.install-backups', stampNow(), 'bundled-plugins', 'package.json');
    rejectLinks(backup, configDir);
    mkdirSync(dirname(backup), { recursive: true });
    copyFileSync(manifestPath, backup, constants.COPYFILE_EXCL);
    log(`Backed up plugin manifest: ${backup}`);
  }
  if (manifestChanged) writeFileSync(manifestPath, desiredManifest);
  log(`Installing plugin dependencies: ${label}`);
  const result = runNpmInstall(pluginsDir);
  if (result.error || result.status !== 0) {
    if (manifestChanged) {
      if (existingManifest === null) unlinkSync(manifestPath);
      else writeFileSync(manifestPath, existingManifest);
    }
    if (result.error) throw result.error;
    throw new Error(`npm install failed for plugin dependencies (exit ${result.status})`);
  }
  log(`Installed plugin dependencies: ${label}`);
  return { manifestChanged, installed: true };
}
