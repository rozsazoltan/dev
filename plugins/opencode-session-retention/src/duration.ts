const UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
}

/**
 * Parses `"90m"`, `"3d"`, `"1h"` and friends into milliseconds. A bare number is taken as
 * milliseconds. Anything else is invalid and returns `undefined`, so the caller can report it
 * instead of silently substituting a different retention window.
 */
export function parseDuration(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isSafeInteger(value) && value > 0 ? value : undefined
  if (typeof value !== "string") return undefined
  const match = /^(\d+)\s*(ms|s|m|h|d|w)$/i.exec(value.trim())
  if (!match) return undefined
  const amount = Number(match[1])
  const unit = UNIT_MS[match[2].toLowerCase()]
  const ms = amount * unit
  return Number.isSafeInteger(ms) && ms > 0 ? ms : undefined
}

/** Human form used in logs: the largest unit that keeps the value whole. */
export function formatDuration(ms: number): string {
  const units: Array<[string, number]> = [
    ["w", UNIT_MS.w],
    ["d", UNIT_MS.d],
    ["h", UNIT_MS.h],
    ["m", UNIT_MS.m],
    ["s", UNIT_MS.s],
  ]
  for (const [name, size] of units) {
    if (ms >= size && ms % size === 0) return `${ms / size}${name}`
  }
  return `${ms}ms`
}
