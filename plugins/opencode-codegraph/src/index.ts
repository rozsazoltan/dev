import { Plugin } from "@opencode/plugin"
import { resolveConfig, type CodegraphConfig } from "./config.ts"
import { IndexManager } from "./index-manager.ts"
import { applyCodegraphServer } from "./mcp.ts"
import { resolveLauncher } from "./launcher.ts"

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
 * Setup registers the MCP server with the worktree as its `cwd` and starts the index; new
 * worktrees are prepared when the runtime reports them; a CodeGraph tool call re-checks the index
 * so a deleted or half-built database cannot answer from a stale one.
 */
export default Plugin.define({
  id: "rozsazoltan.opencode-codegraph",
  async setup(ctx) {
    const config = resolveConfig(ctx.options)
    // The bundled CLI replaces an `npx` prefix, so no package-runner shim sits between the host
    // and the server. See launcher.ts for why that matters on Windows.
    const command = resolveLauncher(config.command)
    const projectRoot = ctx.location.project?.canonical || ctx.location.directory
    const manager = new IndexManager({ ...config, command })
    const abort = new AbortController()

    // Start indexing immediately; every consumer below shares this promise through the manager.
    void manager.ensure(projectRoot, { signal: abort.signal })
      .then((result) => log(config, `index ${result.initialized ? "ready" : "unavailable"} for ${projectRoot}${result.error ? `: ${result.error}` : ""}`))
      .catch(() => undefined)

    await ctx.mcp.transform((editor) => {
      const action = applyCodegraphServer(editor, {
        name: config.serverName,
        command,
        projectRoot,
        enabled: true,
      })
      log(config, `MCP server ${config.serverName} ${action} for ${projectRoot}`)
    })

    if (config.worktreeIsolation) {
      void prepareWorktrees(ctx, manager, config, abort.signal)
    }

    await ctx.tool.hook("execute.before", async (input) => {
      if (!config.verifyBeforeToolCall) return
      if (!input.tool.startsWith(config.toolPrefix)) return
      const result = await manager.ensure(projectRoot, { signal: abort.signal })
      if (result.initialized) return
      const message = `CodeGraph index is not ready for ${projectRoot}: ${result.error ?? "the database is missing"}`
      if (!config.failOpen) throw new Error(message)
      log(config, message)
    })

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
