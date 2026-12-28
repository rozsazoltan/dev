import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { openCodeSpawnOptions, parseJsonc } from './diagnostics.ts';
import { resolveConfigDir } from './paths.ts';

const MCP_LIST_TIMEOUT_MS = 60_000;

type Log = (message: string) => void;

interface McpServer {
  name: string;
  disabled: boolean;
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
  const result = spawnSync(
    process.platform === 'win32' ? 'opencode.exe' : 'opencode',
    ['mcp', 'list', '--standalone', '--log-level', 'error'],
    {
      ...openCodeSpawnOptions(configDir, MCP_LIST_TIMEOUT_MS),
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
