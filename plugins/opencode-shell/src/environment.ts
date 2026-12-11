import { execFile } from "node:child_process"
import { access } from "node:fs/promises"
import { constants } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { probeFailure, type ProbeFailure } from "./diagnostics"

export type Environment = Record<string, string | undefined>

// Windows environment names are case-insensitive; never leave Path and PATH
// competing for Node's case-insensitive child-process lookup.
export function mergeEnvironment(base: Environment, additions: Environment, windows = process.platform === "win32"): Environment {
  if (!windows) return { ...base, ...additions }

  const result: Environment = {}
  const names = new Map<string, string>()
  for (const [key, value] of [...Object.entries(base), ...Object.entries(additions)]) {
    const name = key.toLowerCase()
    const previous = names.get(name)
    if (previous !== undefined) delete result[previous]
    names.set(name, key)
    result[key] = value
  }
  return result
}

/** Apply a managed environment in place, keeping Windows names case-insensitive. */
export function applyEnvironment(target: Environment, managed: Environment, windows = process.platform === "win32"): void {
  const keys = new Set(Object.keys(managed).map((key) => windows ? key.toLowerCase() : key))
  for (const key of Object.keys(target)) if (keys.has(windows ? key.toLowerCase() : key)) delete target[key]
  for (const [key, value] of Object.entries(managed)) if (value !== undefined) target[key] = value
}

export async function setupServerEnvironment(cwd: string, enabled: boolean) {
  if (!enabled) return "disabled"
  const managed = await managedEnvironment(cwd, process.env)
  if (managed.status === "applied") applyEnvironment(process.env, managed.env)
  return managed.status
}

export async function managedEnvironment(cwd: string, inherited: Environment): Promise<{
  env: Environment; mise: string; status: ProbeFailure | "applied" | "invalid_environment"
}> {
  const probeEnv = mergeEnvironment(inherited, { MISE_AUTO_INSTALL: "0", MISE_EXEC_AUTO_INSTALL: "0", MISE_YES: "0" })
  const capture = (file: string): Promise<{ output: string } | { failure: ProbeFailure }> => new Promise((resolve) => {
    try {
      const child = execFile(file, ["env", "--json"], { cwd, env: probeEnv, timeout: 5000, maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout) => {
        resolve(error ? { failure: probeFailure(error) } : { output: stdout })
      })
      child.stdin?.on("error", () => {})
      child.stdin?.end()
    } catch { resolve({ failure: "failed" }) }
  })
  let mise = "mise"
  let result = await capture(mise)
  // Official Unix and PowerShell installers use this fixed location. Do not
  // search package-manager directories or execute shell profiles for discovery.
  if ("failure" in result && result.failure === "not_found") {
    const candidate = join(homedir(), ".local", "bin", process.platform === "win32" ? "mise.exe" : "mise")
    try {
      await access(candidate, constants.X_OK)
      mise = candidate
      result = await capture(mise)
    } catch { /* Optional installation absent. */ }
  }
  if ("failure" in result) return { env: mergeEnvironment(inherited, {}), mise, status: result.failure }
  try {
    const value: unknown = JSON.parse(result.output)
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.values(value).some((entry) => typeof entry !== "string")) throw new Error()
    const managed = value as Environment
    for (const key of Object.keys(managed)) if (key.toUpperCase() === "MISE_YES") delete managed[key]
    return { env: mergeEnvironment(mergeEnvironment(inherited, managed), { MISE_AUTO_INSTALL: "0", MISE_EXEC_AUTO_INSTALL: "0" }), mise, status: "applied" }
  } catch { return { env: mergeEnvironment(inherited, {}), mise, status: "invalid_environment" } }
}
