/** Minimal structural views of the MCP editor, so the module stays testable without the runtime. */
export interface ServerView {
  type?: string
  command?: string[]
  cwd?: string
  disabled?: boolean
}

export interface LocalServer {
  type: "local"
  command: string[]
  cwd?: string
  disabled?: boolean
}

export interface McpEditorLike {
  get(name: string): ServerView | undefined
  set(name: string, config: LocalServer): void
  update(name: string, update: (config: ServerView) => void): void
}

export function codegraphServer(command: string[], projectRoot: string): LocalServer {
  return { type: "local", command: [...command, "serve", "--mcp"], cwd: projectRoot, disabled: false }
}

/**
 * Keeps the MCP entry pointed at the project that is being indexed, and at the configured command.
 * A stale command is the reason a leftover `npx` or shell wrapper keeps spawning a console window
 * on Windows hosts: the wrapper survives every reconciliation and the host spawns it per directory.
 */
export function applyCodegraphServer(
  editor: McpEditorLike,
  input: { name: string; command: string[]; projectRoot: string; enabled: boolean },
): "created" | "updated" | "removed" | "disabled" {
  const existing = editor.get(input.name)
  if (!input.enabled) {
    if (!existing) return "removed"
    editor.update(input.name, (config) => {
      config.disabled = true
    })
    return "disabled"
  }
  if (!existing) {
    editor.set(input.name, codegraphServer(input.command, input.projectRoot))
    return "created"
  }
  editor.update(input.name, (config) => {
    config.command = [...input.command, "serve", "--mcp"]
    config.cwd = input.projectRoot
    config.disabled = false
  })
  return "updated"
}
