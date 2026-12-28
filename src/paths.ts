import { lstatSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

export function lstatOrNull(path: string): ReturnType<typeof lstatSync> | null {
  try {
    return lstatSync(path);
  } catch (error) {
    if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR') return null;
    throw error;
  }
}

export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function resolveConfigDir(homeDir: string = homedir(), env: NodeJS.ProcessEnv = process.env): string {
  return env.OPENCODE_CONFIG_DIR || join(env.XDG_CONFIG_HOME || join(homeDir, '.config'), 'opencode');
}

export function stampNow(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function rejectLinks(path: string, root: string): void {
  for (let current = resolve(path); ; current = dirname(current)) {
    if (lstatOrNull(current)?.isSymbolicLink()) {
      throw new Error(`Preserving existing symlink: ${current}. Run rzdev migrate --dry-run before installing.`);
    }
    if (current === resolve(root) || current === dirname(current)) return;
  }
}

export function apmDirectories(home: string) {
  return {
    commands: join(home, '.config', 'opencode', 'commands'),
    skills: join(home, '.agents', 'skills'),
  };
}

export function bundledPlugins(pluginsRoot: string): string[] {
  return readdirSync(pluginsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isFile(join(pluginsRoot, entry.name, 'package.json')))
    .map((entry) => entry.name)
    .sort();
}
