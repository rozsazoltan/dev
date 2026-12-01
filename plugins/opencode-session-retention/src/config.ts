import { parseDuration } from "./duration.ts"

export interface RetentionConfig {
  enabled: boolean
  /** Sessions whose last update is at least this old are eligible. */
  archiveAfterMs: number
  checkIntervalMs: number
  runOnStartup: boolean
  startupDelayMs: number
  /** `false` limits the cycle to the project that loaded the plugin. */
  allProjects: boolean
  /** `false` keeps every subagent session, and its hierarchy, unarchived. */
  includeSubagents: boolean
  protectedSessionIds: string[]
  excludedProjectIds: string[]
  dryRun: boolean
  debug: boolean
}

const HOUR = 3_600_000
const MIN_INTERVAL = 60_000
const MAX_INTERVAL = 7 * 24 * HOUR
const MAX_STARTUP_DELAY = 600_000

const DEFAULTS = {
  enabled: true,
  archiveAfter: "3d",
  checkInterval: "24h",
  runOnStartup: true,
  startupDelayMs: 10_000,
  allProjects: true,
  includeSubagents: true,
  dryRun: false,
  debug: false,
} as const

/**
 * Resolves the option object. A broken value disables retention and is reported, because a wrong
 * archive window is worse than a stalled one: nothing here falls back to a different window.
 */
export function resolveConfig(raw: Record<string, unknown> | undefined): { config: RetentionConfig; errors: string[] } {
  const options = raw ?? {}
  const errors: string[] = []

  const archiveAfterMs = duration(options.archiveAfter ?? DEFAULTS.archiveAfter, "archiveAfter", 60_000, errors)
  const checkIntervalMs = duration(options.checkInterval ?? DEFAULTS.checkInterval, "checkInterval", MIN_INTERVAL, errors, MAX_INTERVAL)
  const startupDelayMs = integer(options.startupDelayMs, DEFAULTS.startupDelayMs, 0, MAX_STARTUP_DELAY, "startupDelayMs", errors)

  const config: RetentionConfig = {
    enabled: options.enabled !== false && errors.length === 0,
    archiveAfterMs: archiveAfterMs ?? 0,
    checkIntervalMs: checkIntervalMs ?? MIN_INTERVAL,
    runOnStartup: options.runOnStartup !== false,
    startupDelayMs: startupDelayMs ?? DEFAULTS.startupDelayMs,
    allProjects: options.allProjects !== false,
    includeSubagents: options.includeSubagents !== false,
    protectedSessionIds: ids(options.protectedSessionIds),
    excludedProjectIds: ids(options.excludedProjectIds),
    // A dry run only when the operator asked for one; the archive itself is reversible, but a
    // first cycle on live data should still be inspected before it mutates anything.
    dryRun: options.dryRun === true,
    debug: options.debug === true,
  }
  return { config, errors }
}

function duration(value: unknown, name: string, minimum: number, errors: string[], maximum = Number.MAX_SAFE_INTEGER): number | undefined {
  const ms = parseDuration(value)
  if (ms === undefined) {
    errors.push(`${name} must be a duration like "3d" or "1h"`)
    return undefined
  }
  if (ms < minimum) {
    errors.push(`${name} must be at least ${minimum} ms`)
    return undefined
  }
  if (ms > maximum) {
    errors.push(`${name} must be at most ${maximum} ms`)
    return undefined
  }
  return ms
}

function integer(value: unknown, fallback: number, minimum: number, maximum: number, name: string, errors: string[]): number | undefined {
  if (value === undefined) return fallback
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    errors.push(`${name} must be an integer between ${minimum} and ${maximum}`)
    return undefined
  }
  return value
}

function ids(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
}
