import { Plugin } from "@opencode/plugin"
import { resolveConfig, type CodegraphConfig } from "./config.ts"
import { IndexManager } from "./index-manager.ts"

interface WorktreeSessions {
  readonly location: { readonly project: { readonly id: string } }
  readonly worktree: {
    list(input: { projectID: string }): Promise<readonly { readonly directory: string }[]>
  }
  readonly event: {
    subscribe(options: { types: ["worktree.updated"]; signal: AbortSignal }): AsyncIterable<unknown>
  }
}

/**
 * OpenCode V2 plugin: one CodeGraph index per Git worktree.
 *
 * Setup initializes the current worktree's index; new worktrees are optionally prepared when reported.
 */
export default Plugin.define({
  id: "rozsazoltan.opencode-codegraph",
  async setup(ctx) {
    const config = resolveConfig(ctx.options)
    const projectRoot = ctx.location.directory
    const manager = new IndexManager(config)
    const abort = new AbortController()

    const initialization = manager.ensure(projectRoot, { signal: abort.signal }).then((result) => {
      log(config, `index ${result.initialized ? "ready" : "unavailable"} for ${projectRoot}${result.error ? `: ${result.error}` : ""}`)
      return result
    })
    if (config.failOpen) {
      void initialization.catch((error: unknown) => {
        if (!abort.signal.aborted) log(config, `index unavailable for ${projectRoot}: ${String(error)}`)
      })
    } else {
      const result = await initialization
      if (!result.initialized) {
        abort.abort()
        throw new Error(`CodeGraph index is not ready for ${projectRoot}: ${result.error ?? "the database is missing"}`)
      }
    }

    if (config.worktreeIsolation) {
      void prepareWorktrees(ctx, manager, config, abort.signal)
    }

    return () => {
      abort.abort()
    }
  },
})

/** A new worktree appears as `worktree.updated` without a path, so the list is re-read. */
async function prepareWorktrees(ctx: WorktreeSessions, manager: IndexManager, config: CodegraphConfig, signal: AbortSignal): Promise<void> {
  try {
    for await (const _event of ctx.event.subscribe({ types: ["worktree.updated"], signal })) {
      if (signal.aborted) return
      const entries = await ctx.worktree.list({ projectID: ctx.location.project.id })
      for (const entry of entries) {
        const result = await manager.ensure(entry.directory, { signal })
        log(config, `worktree ${entry.directory}: ${result.initialized ? "index ready" : `index unavailable${result.error ? ` (${result.error})` : ""}`}`)
      }
    }
  } catch (error) {
    if (!signal.aborted) log(config, `worktree watcher stopped: ${error instanceof Error ? error.message : "unknown error"}`)
  }
}

function log(config: CodegraphConfig, message: string): void {
  if (config.debug) console.log(`opencode-codegraph: ${message}`)
}
