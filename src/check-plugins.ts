import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CONFIG_NAMES = ['opencode.json', 'opencode.jsonc'];
const MAX_BUFFER = 256 * 1024;
const MAX_CONFIG_BYTES = 1024 * 1024;
const COMMAND_TIMEOUT_MS = 5000;

type Log = (message: string) => void;

interface PluginEntry {
  target: string;
  identity: string;
  label: string;
  disabled: boolean;
}

interface LoadedPlugin {
  identity: string;
  status: string;
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

function stripJsonc(text: string): string {
  let output = '';
  let inString = false;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    const next = text[index + 1];
    if (lineComment) {
      if (character === '\n') {
        lineComment = false;
        output += character;
      }
      continue;
    }
    if (blockComment) {
      if (character === '*' && next === '/') {
        blockComment = false;
        index++;
      } else if (character === '\n') {
        output += character;
      }
      continue;
    }
    if (inString) {
      output += character;
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      output += character;
    } else if (character === '/' && next === '/') {
      lineComment = true;
      index++;
    } else if (character === '/' && next === '*') {
      blockComment = true;
      index++;
    } else {
      output += character;
    }
  }

  return output.replace(/,(\s*[}\]])/g, '$1');
}

function packageName(target: string): string {
  const slash = target.startsWith('@') ? target.indexOf('/') : 0;
  const version = target.lastIndexOf('@');
  return version > slash ? target.slice(0, version) : target;
}

function pathIdentity(target: string, configDir: string): string {
  let path = resolve(configDir, target);
  try {
    path = realpathSync(path);
  } catch {}
  return process.platform === 'win32' ? path.toLowerCase() : path;
}

function identityOf(target: string, configDir: string): string {
  const value = target.trim();
  if (value.startsWith('file://')) {
    try {
      return `path:${pathIdentity(fileURLToPath(value), configDir)}`;
    } catch {}
  }
  if (isAbsolute(value) || value.startsWith('.') || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('\\\\')) {
    return `path:${pathIdentity(value, configDir)}`;
  }
  if (value.startsWith('github:') || value.startsWith('git+') || value.includes('::') || /^[a-z]+:\/\//i.test(value)) {
    return `reference:${value}`;
  }
  return `package:${packageName(value)}`;
}

function labelOf(target: string): string {
  const value = target.trim();
  if (value.startsWith('file://') || value.startsWith('github:') || value.startsWith('git+') || value.includes('::') || /^[a-z]+:\/\//i.test(value)) {
    return 'plugin';
  }
  if (!value.startsWith('.') && !isAbsolute(value) && !/^[A-Za-z]:[\\/]/.test(value) && !value.startsWith('\\\\')) {
    return packageName(value).replace(/[^A-Za-z0-9@._/-]/g, '-').slice(0, 96) || 'plugin';
  }
  const baseTarget = value.split(/[\\/]/).pop() ?? value;
  return baseTarget.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 64) || 'plugin';
}

function readPluginEntries(configDir: string): {
  entries: PluginEntry[];
  configFound: boolean;
  configInvalid: boolean;
} {
  const entries: PluginEntry[] = [];
  let configFound = false;
  let configInvalid = false;

  for (const name of CONFIG_NAMES) {
    const file = join(configDir, name);
    if (!existsSync(file)) continue;
    configFound = true;
    try {
      const stats = statSync(file);
      if (!stats.isFile() || stats.size > MAX_CONFIG_BYTES) {
        configInvalid = true;
        continue;
      }
      const config: any = JSON.parse(stripJsonc(readFileSync(file, 'utf8')));
      if (!Array.isArray(config?.plugins)) continue;
      for (const item of config.plugins as any[]) {
        const target = typeof item === 'string'
          ? item
          : [item?.package, item?.path, item?.target].find((value): value is string => typeof value === 'string' && Boolean(value.trim()));
        if (!target) continue;
        entries.push({
          target,
          identity: identityOf(target, configDir),
          label: labelOf(target),
          disabled: typeof item === 'object' && item !== null && (item.disabled === true || item.enabled === false),
        });
      }
    } catch {
      configInvalid = true;
    }
  }

  const labels = new Map<string, number>();
  for (const entry of entries) {
    const count = (labels.get(entry.label) ?? 0) + 1;
    labels.set(entry.label, count);
    if (count > 1) entry.label = `${entry.label} #${count}`;
  }
  return {
    entries,
    configFound,
    configInvalid,
  };
}

type OpenCodeRun = { ok: true; output: string } | { ok: false; reason: string };

function runOpenCode(args: string[], configDir: string): OpenCodeRun {
  const env: NodeJS.ProcessEnv = { ...process.env, OPENCODE_CONFIG_DIR: configDir };
  delete env.OPENCODE_CONFIG;
  delete env.OPENCODE_CONFIG_CONTENT;
  const result = spawnSync('opencode', args, {
    cwd: configDir,
    env,
    encoding: 'utf8',
    timeout: COMMAND_TIMEOUT_MS,
    maxBuffer: MAX_BUFFER,
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    const code = errorCode(result.error);
    const reason = code === 'ENOENT'
      ? 'OpenCode CLI unavailable'
      : code === 'ETIMEDOUT'
        ? 'OpenCode CLI timed out'
        : 'OpenCode CLI command failed';
    return { ok: false, reason };
  }
  return { ok: true, output: (result.stdout ?? '').trim() };
}

function normalizePluginList(output: string, configDir: string): LoadedPlugin[] | null {
  try {
    const value = JSON.parse(output);
    const list = Array.isArray(value) ? value : value?.data;
    if (!Array.isArray(list)) return null;
    return list.flatMap((item): LoadedPlugin[] => {
      if (!item || typeof item !== 'object') return [];
      const source: any = item.source && typeof item.source === 'object' ? item.source : {};
      const state: any = item.state && typeof item.state === 'object' ? item.state : {};
      const target = typeof source.target === 'string'
        ? source.target
        : typeof source.path === 'string'
          ? source.path
          : undefined;
      return target
        ? [{ identity: identityOf(target, configDir), status: typeof state.status === 'string' ? state.status.toLowerCase() : '' }]
        : [];
    });
  } catch {
    return null;
  }
}

function report(log: Log, entry: PluginEntry, status: string, reason?: string): void {
  log(`  ${entry.label}: ${status}${reason ? ` (${reason})` : ''}`);
}

export function checkPlugins({ configDir, dryRun = false, log = console.log }: {
  configDir?: string;
  dryRun?: boolean;
  log?: Log;
} = {}): { failed: boolean; checked: number } {
  if (dryRun) {
    log('Plugin loading check: preview only (dry-run; no OpenCode command ran).');
    return { failed: false, checked: 0 };
  }

  if (!configDir) {
    log('Plugin loading check: unverifiable (configuration directory unavailable).');
    return { failed: true, checked: 0 };
  }

  const installedConfigDir = resolve(configDir);
  const { entries, configFound, configInvalid } = readPluginEntries(installedConfigDir);
  if (!configFound || configInvalid || entries.length === 0) {
    log('Plugin loading check: failed (plugin configuration missing, unreadable, or empty).');
    return { failed: true, checked: entries.length };
  }

  log('Plugin loading check (read-only):');

  const enabled = entries.filter((entry) => !entry.disabled);
  let loaded: LoadedPlugin[] | null | undefined;
  let unverifiableReason: string | undefined;
  if (enabled.length > 0) {
    // shortcut: the status and API calls are not atomic; use a non-starting API mode if OpenCode exposes one.
    const service = runOpenCode(['service', 'status'], installedConfigDir);
    if (!service.ok) {
      unverifiableReason = service.reason;
    } else if (!service.output.toLowerCase().startsWith('running')) {
      unverifiableReason = 'OpenCode service not running';
    } else {
      const result = runOpenCode(['api', 'plugin.list'], installedConfigDir);
      loaded = result.ok ? normalizePluginList(result.output, installedConfigDir) : null;
      if (!loaded) unverifiableReason = result.ok ? 'plugin API response unavailable' : result.reason;
    }
  }

  let failed: boolean = configInvalid;
  for (const entry of entries) {
    if (entry.disabled) {
      report(log, entry, 'disabled', 'disabled in config');
      continue;
    }
    if (!loaded) {
      report(log, entry, 'unverifiable', unverifiableReason ?? 'not reported by plugin API');
      failed = true;
      continue;
    }
    const matches = loaded.filter((plugin) => plugin.identity === entry.identity);
    if (matches.length === 0) {
      report(log, entry, 'unverifiable', 'not reported by plugin API');
      failed = true;
      continue;
    }
    if (matches.length > 1) {
      report(log, entry, 'unverifiable', 'multiple runtime entries');
      failed = true;
      continue;
    }
    const [match] = matches;
    if (match.status === 'active' || match.status === 'loaded') {
      report(log, entry, 'loaded');
    } else if (match.status === 'failed' || match.status === 'error') {
      report(log, entry, 'failed');
      failed = true;
    } else if (match.status === 'disabled') {
      report(log, entry, 'disabled', 'enabled in config but disabled at runtime');
      failed = true;
    } else {
      report(log, entry, 'unverifiable', 'unknown runtime state');
      failed = true;
    }
  }

  return { failed, checked: entries.length };
}
