/** Minimal structural views of the MCP editor, so the module stays testable without the runtime. */
export interface ServerView {
  type?: string
  command?: string[]
  environment?: Record<string, string>
  disabled?: boolean
  codemode?: boolean
  pool?: boolean
}

export interface McpEditorLike {
  get(name: string): ServerView | undefined
  set(name: string, config: LocalServer): void
  update(name: string, update: (config: ServerView) => void): void
}

export interface LocalServer extends ServerView {
  type: "local"
  command: string[]
  environment: Record<string, string>
  disabled: boolean
}

export function browseServer(
  command: string[],
  environment: Record<string, string>,
  codemode?: boolean,
  pool = true,
): LocalServer {
  return {
    type: "local",
    command: [...command],
    environment: { ...environment },
    disabled: false,
    ...(codemode === undefined ? {} : { codemode }),
    pool,
  }
}

/**
 * Points the MCP entry at the resolved executable.
 *
 * Unlike a per-project server, the command is replaced: a surviving `powershell -Command …` or
 * `cmd /c …` wrapper spawns a console window on every project, which is exactly what this plugin
 * removes. A missing binary disables the entry instead of leaving the host to spawn it and fail.
 */
export function applyBrowseServer(
  editor: McpEditorLike,
  input: {
    name: string
    command: string[]
    environment: Record<string, string>
    codemode?: boolean
    pool?: boolean
    available: boolean
  },
): "created" | "updated" | "disabled" | "absent" {
  const existing = editor.get(input.name)
  if (!input.available) {
    if (!existing) return "absent"
    editor.update(input.name, (config) => {
      config.disabled = true
    })
    return "disabled"
  }
  if (!existing) {
    editor.set(input.name, browseServer(input.command, input.environment, input.codemode, input.pool ?? true))
    return "created"
  }
  editor.update(input.name, (config) => {
    config.type = "local"
    config.command = [...input.command]
    config.environment = { ...(config.environment ?? {}), ...input.environment }
    config.disabled = false
    if (input.codemode !== undefined) config.codemode = input.codemode
    config.pool = input.pool ?? true
  })
  return "updated"
}
