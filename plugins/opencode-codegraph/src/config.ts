/**
 * Plugin options. Every default is safe for a machine where CodeGraph is not installed yet:
 * the plugin then fails open and the file tools keep working.
 */
export interface CodegraphConfig {
  /** Command prefix that runs the CodeGraph CLI; `init`/`serve --mcp` are appended. */
  command: string[]
  /** MCP server entry name; the tools appear as `<serverName>_<tool>`. */
  serverName: string
  /** Tool-name prefix the verification hook reacts to. */
  toolPrefix: string
  /** Initialize a missing index on setup and before a CodeGraph tool call. */
  autoInit: boolean
  /** Keep one index per Git worktree and prepare new worktrees. */
  worktreeIsolation: boolean
  /** Pass `--local-only` to `codegraph init`, so the index never enters version control. */
  localOnly: boolean
  /** Check the index before a CodeGraph tool call instead of trusting the setup check. */
  verifyBeforeToolCall: boolean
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
    serverName: name(options.serverName, "codegraph"),
    toolPrefix: name(options.toolPrefix, "codegraph"),
    autoInit: options.autoInit !== false,
    worktreeIsolation: options.worktreeIsolation !== false,
    localOnly: options.localOnly !== false,
    verifyBeforeToolCall: options.verifyBeforeToolCall !== false,
    initTimeoutMs: positive(options.initTimeoutMs, 600_000, 3_600_000, 1_000),
    statusTtlMs: positive(options.statusTtlMs, 30_000, 600_000, 1_000),
    failOpen: options.failOpen !== false,
    debug: options.debug === true,
  }
}

function name(value: unknown, fallback: string): string {
  return typeof value === "string" && /^[A-Za-z0-9._-]+$/.test(value.trim()) ? value.trim() : fallback
}

function positive(value: unknown, fallback: number, maximum: number, minimum = 1): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum ? value : fallback
}
