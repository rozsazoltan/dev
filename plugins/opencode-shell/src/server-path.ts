import { execFile } from "node:child_process"
import { win32 } from "node:path"
import type { Environment } from "./environment"

/** Mise shims are console executables; a GUI parent gets a new console window for every spawn. */
const SHIM = /[\\/]mise[\\/](?:data[\\/])?shims(?:[\\/;]|$)/i

export type ToolResolver = (tool: string) => Promise<string | undefined>

/**
 * Put resolved tool directories before the inherited PATH. Existing entries
 * keep their order, and duplicates are dropped case-insensitively because
 * Windows paths are case-insensitive.
 */
export function prependToolDirs(current: string, resolved: readonly string[], delimiter = ";"): string {
  const seen = new Set<string>()
  const entries: string[] = []
  for (const entry of [...resolved.map((path) => win32.dirname(path)), ...current.split(delimiter)]) {
    if (!entry) continue
    const key = entry.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    entries.push(entry)
  }
  return entries.join(delimiter)
}

/** Resolve the binary behind a mise shim without starting the shim. */
export function resolveTool(tool: string, env: Environment = process.env): Promise<string | undefined> {
  return new Promise((resolve) => {
    try {
      execFile("mise", ["which", tool], { env, timeout: 5000, windowsHide: true }, (error, stdout) => {
        resolve(error ? undefined : stdout.trim().split(/\r?\n/, 1)[0])
      })
    } catch { resolve(undefined) }
  })
}

/**
 * OpenCode-only PATH preparation: the server process inherits the user PATH,
 * where git, RTK and node may resolve to mise shims. Prepend the real binaries
 * so snapshots, shell hooks and plugin subprocesses do not spawn a console
 * window through the shim. Only this process environment is changed; the
 * machine PATH stays untouched.
 */
export async function prepareServerPath(env: Environment, platform = process.platform, resolve: ToolResolver = (tool) => resolveTool(tool, env)): Promise<boolean> {
  if (platform !== "win32") return false
  const key = Object.keys(env).find((name) => name.toUpperCase() === "PATH")
  if (!key) return false
  const current = env[key] ?? ""
  if (!SHIM.test(current)) return false
  const resolved = (await Promise.all(["git", "rtk", "node"].map((tool) => resolve(tool))))
    .filter((path): path is string => Boolean(path && win32.isAbsolute(path) && !SHIM.test(path)))
  if (!resolved.length) return false
  env[key] = prependToolDirs(current, resolved)
  return true
}
