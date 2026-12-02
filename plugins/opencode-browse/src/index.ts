import { existsSync } from "node:fs"
import { Plugin } from "@opencode/plugin"
import { resolveConfig, resolveExecutable, type BrowseConfig } from "./config.ts"
import { applyBrowseServer } from "./mcp.ts"

/**
 * OpenCode V2 plugin: register the browse MCP server with the Windows `browse.exe`.
 *
 * The host spawns local MCP servers itself, so the plugin can only shape the command. A direct
 * executable avoids the `powershell -Command …` wrapper that opened a console window per project.
 */
export default Plugin.define({
  id: "rozsazoltan.opencode-browse",
  async setup(ctx) {
    const config = resolveConfig(ctx.options)
    const executable = resolveExecutable(config.executable)
    const available = existsSync(executable)
    if (!available) {
      console.warn(`opencode-browse: ${executable} not found; set "executable" or OPENCODE_BROWSE_EXE. The MCP entry stays disabled.`)
    }

    await ctx.mcp.transform((editor) => {
      const action = applyBrowseServer(editor, {
        name: config.serverName,
        command: [executable, ...config.args],
        environment: config.environment,
        codemode: config.codemode,
        pool: config.pool,
        available,
      })
      log(config, `MCP server ${config.serverName} ${action} -> ${executable}`)
    })
  },
})

function log(config: BrowseConfig, message: string): void {
  if (config.debug) console.log(`opencode-browse: ${message}`)
}
