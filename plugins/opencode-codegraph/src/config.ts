/**
 * Plugin options. Every default is safe for a machine where CodeGraph is not installed yet:
 * the plugin then fails open and the file tools keep working.
 */
export interface CodegraphConfig {
  /** Command prefix that runs the CodeGraph CLI; `init` is appended. */
  command: string[]
  /** Initialize a missing index on setup. */
  autoInit: boolean
  /** Keep one index per Git worktree and prepare new worktrees. */
  worktreeIsolation: boolean
  /** Pass `--local-only` to `codegraph init`, so the index never enters version control. */
  localOnly: boolean
  /** Hard limit for one `codegraph init`. */
  initTimeoutMs: number
  /** How long a positive index check is reused before a fresh stat. */
  statusTtlMs: number
  /** Let file tools and non-CodeGraph work continue when indexing fails. */
  failOpen: boolean
  debug: boolean
}

const DEFAULT_COMMAND = ["npx", "-y", "@colbymchenry/codegraph"]

export function resolveConfig(raw: Record<string, unknown> | undefined): CodegraphConfig {
  const options = raw ?? {}
  const command = Array.isArray(options.command)
    ? options.command.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
    : []
  return {
    command: command.length > 0 ? command : [...DEFAULT_COMMAND],
    autoInit: options.autoInit !== false,
    worktreeIsolation: options.worktreeIsolation !== false,
    localOnly: options.localOnly !== false,
    initTimeoutMs: positive(options.initTimeoutMs, 600_000, 3_600_000, 1_000),
    statusTtlMs: positive(options.statusTtlMs, 30_000, 600_000, 1_000),
    failOpen: options.failOpen !== false,
    debug: options.debug === true,
  }
}

function positive(value: unknown, fallback: number, maximum: number, minimum = 1): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : fallback
}
