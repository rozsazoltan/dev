import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

/** Package runners that may resolve through a shim instead of a real executable. */
const RUNNERS = new Set([
  "npx",
  "npx.cmd",
  "npx.exe",
  "npm",
  "npm.cmd",
  "npm.exe",
  "pnpm",
  "pnpm.cmd",
  "pnpm.exe",
  "pnpx",
  "yarn",
  "yarn.cmd",
  "yarn.exe",
  "bunx",
  "bunx.exe",
])

export interface LauncherDeps {
  resolve?: (specifier: string) => string
  execPath?: string
}

/**
 * Rewrites a package-runner prefix to the bundled CodeGraph CLI, so the host spawns Node directly.
 *
 * On Windows `npx` is frequently a mise shim: the shim re-executes itself as `mise x -- npx`, and
 * that intermediate console-subsystem process is what opens a terminal window on every MCP start.
 * Resolving the CLI once removes the shim from the chain. Anything that is not a runner, or that
 * names another package, is left untouched.
 */
export function resolveLauncher(command: string[], deps: LauncherDeps = {}): string[] {
  const [file] = command
  if (!file || !RUNNERS.has(file.toLowerCase())) return command
  if (!command.some((argument) => argument.includes("@colbymchenry/codegraph"))) return command

  const resolve =
    deps.resolve ?? ((specifier: string) => createRequire(import.meta.url).resolve(specifier))
  const execPath = deps.execPath ?? process.execPath

  try {
    return [execPath, resolve("@colbymchenry/codegraph/npm-shim.js")]
  } catch {
    // A restricted "exports" map rejects the subpath; the manifest still names the bin.
  }
  try {
    const manifest = resolve("@colbymchenry/codegraph/package.json")
    const bin = (JSON.parse(readFileSync(manifest, "utf8")) as { bin?: string | Record<string, string> })
      .bin
    const entry = typeof bin === "string" ? bin : bin?.codegraph
    if (entry) return [execPath, join(dirname(manifest), entry)]
  } catch {
    // Not installed here: keep the configured command rather than breaking server registration.
  }
  return command
}
