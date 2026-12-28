import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { resolveConfigDir } from './install.ts';

const MCP_LIST_TIMEOUT_MS = 60_000;
const MCP_LIST_MAX_BUFFER = 256 * 1024;

type Log = (message: string) => void;

interface McpServer {
  name: string;
  disabled: boolean;
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

function nextJsoncToken(source: string, index: number): number {
  while (index < source.length) {
    if (/\s/.test(source[index])) {
      index++;
    } else if (source.startsWith('//', index)) {
      while (index < source.length && source[index] !== '\n' && source[index] !== '\r') index++;
    } else if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2);
      if (end < 0) return source.length;
      index = end + 2;
    } else {
      return index;
    }
  }
  return index;
}

function parseJsonc(source: string): unknown {
  let output = '';
  let inString = false;
  let escaped = false;

  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    const next = source[index + 1];

    if (inString) {
      output += character;
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }

    if (character === '/' && (next === '/' || next === '*')) {
      if (next === '/') {
        while (index < source.length && source[index] !== '\n' && source[index] !== '\r') index++;
        if (source[index] === '\r') {
          output += '\r';
          if (source[index + 1] === '\n') {
            output += '\n';
            index++;
          }
        } else if (source[index] === '\n') {
          output += '\n';
        }
      } else {
        const end = source.indexOf('*/', index + 2);
        if (end < 0) throw new SyntaxError('Unterminated JSONC comment');
        for (let commentIndex = index; commentIndex < end + 2; commentIndex++) {
          const current = source[commentIndex];
          output += current === '\n' || current === '\r' ? current : ' ';
        }
        index = end + 1;
      }
      continue;
    }

    if (character === '"') {
      inString = true;
      output += character;
    } else if (character === ',') {
      const nextIndex = nextJsoncToken(source, index + 1);
      if (source[nextIndex] !== '}' && source[nextIndex] !== ']') output += character;
    } else {
      output += character;
    }
  }

  return JSON.parse(output.replace(/^\uFEFF/, ''));
}

function isRecord(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readConfiguredServers(configDir: string): McpServer[] {
  const configPath = join(configDir, 'opencode.jsonc');
  const config = parseJsonc(readFileSync(configPath, 'utf8')) as Record<string, any> | null;
  const mcp = config?.mcp;
  if (!isRecord(mcp)) return [];

  const servers = isRecord(mcp.servers) && !('type' in mcp.servers) ? mcp.servers : mcp;
  return Object.entries(servers)
    .filter(([, server]) => isRecord(server) && (
      server.type === 'local' ||
      server.type === 'remote' ||
      Array.isArray(server.command) ||
      typeof server.url === 'string'
    ))
    .map(([name, server]) => ({
      name,
      disabled: server.disabled === true || server.enabled === false,
    }));
}

function safeName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 100);
}

function parseStatus(output: string, name: string): string {
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '').replace(/^\s*[✓✗●○◌×!]\s*/u, '').trim();
    const separator = line[name.length];
    if (!name || !line.startsWith(name) || !separator || !/\s/.test(separator)) continue;
    const statusText = line.slice(name.length).trim().toLowerCase();
    if (!statusText) continue;
    if (/^connected\b/.test(statusText)) return 'connected';
    if (/^(?:failed|error|disconnected|unavailable)\b/.test(statusText)) return 'failed';
    if (/^disabled\b/.test(statusText)) return 'disabled';
  }
  return 'unverifiable';
}

function listStatuses(configDir: string): string | null {
  const env: NodeJS.ProcessEnv = { ...process.env, OPENCODE_CONFIG_DIR: configDir };
  delete env.OPENCODE_CONFIG;
  delete env.OPENCODE_CONFIG_CONTENT;
  const result = spawnSync(
    process.platform === 'win32' ? 'opencode.exe' : 'opencode',
    ['mcp', 'list', '--standalone', '--log-level', 'error'],
    {
      cwd: configDir,
      encoding: 'utf8',
      env,
      timeout: MCP_LIST_TIMEOUT_MS,
      maxBuffer: MCP_LIST_MAX_BUFFER,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  if (result.error || result.signal || result.status !== 0) return null;
  return result.stdout ?? '';
}

export function checkMcp({ configDir = resolveConfigDir(), dryRun = false, log = console.log }: {
  configDir?: string;
  dryRun?: boolean;
  log?: Log;
} = {}): boolean {
  if (dryRun) {
    log('MCP verification preview: enabled servers would be checked after installation; no connection attempted.');
    return true;
  }

  const resolvedConfigDir = resolve(configDir);
  let servers;
  try {
    servers = readConfiguredServers(resolvedConfigDir);
  } catch {
    log('MCP configuration: unverifiable');
    return false;
  }

  if (servers.length === 0) {
    log('MCP servers: none configured');
    return true;
  }

  const enabled = servers.filter((server) => !server.disabled);
  const output = enabled.length > 0 ? listStatuses(resolvedConfigDir) : '';
  let successful = true;

  for (const server of servers) {
    const status = server.disabled
      ? 'disabled'
      : output === null
        ? 'unverifiable'
        : parseStatus(output, server.name);
    log(`MCP ${safeName(server.name)}: ${status}`);
    if (!server.disabled && status !== 'connected') successful = false;
  }

  return successful;
}
