import { existsSync, readdirSync } from "node:fs"

/**
 * Plugin options. The default resolves the Windows `browse.exe`, because the extension only
 * exists for Windows browsers and a Linux build cannot drive them.
 */
export interface BrowseConfig {
  /** MCP server entry name; the tools appear as `<serverName>_<tool>`. */
  serverName: string
  /** Explicit executable. Empty means "resolve the Windows binary". */
  executable: string
  /** Arguments appended after the executable. */
  args: string[]
  /** Environment for the spawned server; merged over the plugin defaults. */
  environment: Record<string, string>
  /** Leave undefined to keep the host default (code mode) for the browse tools. */
  codemode?: boolean
  /**
   * Share one MCP connection across directories. `browse.exe` is a console binary, and the host
   * spawns a local server per project, so without this every open project gets its own process and
   * its own console window.
   */
  pool: boolean
  debug: boolean
}

const DEFAULT_ARGS = ["mcp"]
const DEFAULT_ENVIRONMENT = { OPENCODE_BROWSER_RUNTIME: "auto-update" }
const SKIP_PROFILES = new Set(["All Users", "Default", "Default User", "Public", "desktop.ini"])

export function resolveConfig(raw: Record<string, unknown> | undefined): BrowseConfig {
  const options = raw ?? {}
  const executable = typeof options.executable === "string" ? options.executable.trim() : ""
  return {
    serverName: name(options.serverName, "browse"),
    executable,
    args: strings(options.args) ?? [...DEFAULT_ARGS],
    environment: { ...DEFAULT_ENVIRONMENT, ...environment(options.environment) },
    codemode: typeof options.codemode === "boolean" ? options.codemode : undefined,
    pool: options.pool !== false,
    debug: options.debug === true,
  }
}

/**
 * Where the Windows binary can be, best first. An explicit option or `OPENCODE_BROWSE_EXE` wins;
 * on WSL the binary is reachable through interop, on Windows it is simply `browse.exe`.
 *
 * `shortcut:` a profile directory that cannot be read is skipped silently, and the first existing
 * candidate wins, so two users with different installs get the first one.
 */
export function candidates(
  explicit: string,
  input: { platform?: string; env?: Record<string, string | undefined>; listProfiles?: () => string[] } = {},
): string[] {
  const platform = input.platform ?? process.platform
  const env = input.env ?? process.env
  const listProfiles = input.listProfiles ?? windowsProfiles
  const out: string[] = []
  const fromEnv = env.OPENCODE_BROWSE_EXE?.trim()
  if (explicit) out.push(explicit)
  if (fromEnv && !out.includes(fromEnv)) out.push(fromEnv)
  if (platform === "win32") {
    out.push("browse.exe")
    return out
  }
  for (const profile of listProfiles()) {
    const path = `/mnt/c/Users/${profile}/.local/bin/browse.exe`
    if (!out.includes(path)) out.push(path)
  }
  out.push("browse.exe")
  return out
}

/** First candidate that exists, otherwise the first one, so the caller can report it as missing. */
export function resolveExecutable(
  explicit: string,
  options: { exists?: (path: string) => boolean } & Parameters<typeof candidates>[1] = {},
): string {
  const { exists = existsSync, ...rest } = options
  const list = candidates(explicit, rest)
  return list.find((path) => exists(path)) ?? list[0] ?? "browse.exe"
}

function windowsProfiles(): string[] {
  try {
    return readdirSync("/mnt/c/Users", { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !SKIP_PROFILES.has(entry.name))
      .map((entry) => entry.name)
      .sort()
  } catch {
    return []
  }
}

function name(value: unknown, fallback: string): string {
  return typeof value === "string" && /^[A-Za-z0-9._-]+$/.test(value.trim()) ? value.trim() : fallback
}

function strings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out = value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
  return out.length > 0 ? out : undefined
}

function environment(value: unknown): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {}
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") out[key] = item
  }
  return out
}
