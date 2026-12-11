import { existsSync } from "node:fs"
import { join } from "node:path"
import type { CodegraphConfig } from "./config.ts"
import { findCodegraph } from "./command.ts"
import { runCommand, type CommandResult, type RunOptions } from "./process.ts"

export const DATABASE_FILE = "codegraph.db"
export const DEFAULT_DIRECTORY = ".codegraph"
export const WSL_DIRECTORY = ".codegraph-wsl"

export interface IndexDependencies {
  env?: NodeJS.ProcessEnv
  exists?: (path: string) => boolean
}

export interface IndexState {
  /** Absolute directory holding the database, e.g. `<root>/.codegraph`. */
  directory: string
  databasePath: string
  initialized: boolean
}

export type Runner = (command: string[], options: RunOptions) => Promise<CommandResult>

export interface EnsureResult extends IndexState {
  projectRoot: string
  /** True when this call created the index. */
  created: boolean
  error?: string
}

/**
 * CodeGraph's own data-directory rule, repeated here so the plugin can locate the index to initialize.
 * A project on a Windows drive opened from WSL gets a private `.codegraph-wsl`
 * index: Windows CodeGraph opens `.codegraph` in the same tree, and SQLite locking does not hold
 * across the 9p/DrvFs bridge. An index that already exists under either name is kept as it is.
 */
export function dataDirectoryName(projectRoot: string, deps: IndexDependencies = {}): string {
  const env = deps.env ?? process.env
  const exists = deps.exists ?? existsSync
  const override = env.CODEGRAPH_DIR?.trim()
  if (override) return override
  if (!isWindowsDrivePath(projectRoot)) return DEFAULT_DIRECTORY
  if (exists(join(projectRoot, WSL_DIRECTORY, DATABASE_FILE))) return WSL_DIRECTORY
  if (exists(join(projectRoot, DEFAULT_DIRECTORY, DATABASE_FILE))) return DEFAULT_DIRECTORY
  return WSL_DIRECTORY
}

export function readIndexState(projectRoot: string, deps: IndexDependencies = {}): IndexState {
  const exists = deps.exists ?? existsSync
  const directory = join(projectRoot, dataDirectoryName(projectRoot, deps))
  const databasePath = join(directory, DATABASE_FILE)
  return { directory, databasePath, initialized: exists(databasePath) }
}

/** `/mnt/c/...` or `C:\...` — the two shapes a WSL session sees for a Windows drive. */
function isWindowsDrivePath(path: string): boolean {
  if (/^[A-Za-z]:[\\/]/.test(path)) return true
  return /^\/mnt\/[a-z]\//i.test(path)
}

/**
 * Answers "is the CodeGraph index ready for this directory", initializes it when it is missing,
 * and never runs two initializations for one directory at once.
 *
 * The readiness probe is a `stat` on the database file. CodeGraph performs a deeper schema probe
 * on every MCP call; this plugin only needs to know whether running `init` is still worthwhile.
 */
export class IndexManager {
  readonly #config: CodegraphConfig
  readonly #runner: Runner
  readonly #deps: IndexDependencies
  readonly #inflight = new Map<string, Promise<EnsureResult>>()
  readonly #states = new Map<string, { at: number; state: IndexState }>()

  constructor(config: CodegraphConfig, runner: Runner = runCommand, deps: IndexDependencies = {}) {
    this.#config = config
    this.#runner = runner
    this.#deps = deps
  }

  /** Cached positive/negative reading; a fresh read happens when the TTL expired. */
  state(projectRoot: string, fresh = false): IndexState {
    const cached = this.#states.get(projectRoot)
    if (!fresh && cached && Date.now() - cached.at < this.#config.statusTtlMs) return cached.state
    const state = readIndexState(projectRoot, this.#deps)
    this.#states.set(projectRoot, { at: Date.now(), state })
    return state
  }

  ensure(projectRoot: string, options: { signal?: AbortSignal } = {}): Promise<EnsureResult> {
    const root = projectRoot
    const current = this.state(root)
    if (current.initialized) return Promise.resolve({ ...current, projectRoot: root, created: false })
    if (!this.#config.autoInit) {
      return Promise.resolve({ ...current, projectRoot: root, created: false, error: "index missing and autoInit is off" })
    }
    const running = this.#inflight.get(root)
    if (running) return running

    const work = this.#initialize(root, options.signal).finally(() => this.#inflight.delete(root))
    this.#inflight.set(root, work)
    return work
  }

  async #initialize(root: string, signal?: AbortSignal): Promise<EnsureResult> {
    try {
      const prefix = this.#config.command.length ? this.#config.command : findCodegraph(this.#deps.env)
      if (!prefix.length) throw new Error("CodeGraph not found; install it on PATH or set options.command")
      const command = [...prefix, "init", root]
      if (this.#config.localOnly) command.push("--local-only")
      const result = await this.#runner(command, { cwd: root, timeoutMs: this.#config.initTimeoutMs, signal })
      const after = this.state(root, true)
      if (result.code !== 0) {
        return { ...after, projectRoot: root, created: false, error: `codegraph init exited ${result.code}: ${tail(result.output)}` }
      }
      return { ...after, projectRoot: root, created: after.initialized }
    } catch (error) {
      const state = this.state(root, true)
      return { ...state, projectRoot: root, created: false, error: error instanceof Error ? error.message : "unknown error" }
    }
  }
}

function tail(output: string): string {
  return output.trim().split("\n").slice(-3).join(" | ").slice(0, 300) || "no output"
}
