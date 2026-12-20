import type { Context } from "@opencode/plugin/promise/plugin"
import {
  blockReason,
  findClient,
  guardDisabled,
  SYSTEM_PROMPT_RULE,
} from "./vendor/cli-guard.ts"

const ALIASED_SHELL = /(^|[;&|(){}\n]\s*)opencode-mariadb(?:\.(?:cmd|exe|ps1))?\s+shell(?=$|[\s;&|(){}\n])/gi
const NODE_SHELL = /(^|[;&|(){}\n]\s*)node(?:\.exe)?\s+("[^"]*"|'[^']*'|[^\s;&|(){}]+)\s+shell(?=$|[\s;&|(){}\n])/gi

function packageDirectory(cwd: string): boolean {
  const parts = cwd.replaceAll("\\", "/").split("/").filter(Boolean)
  return parts.at(-1)?.toLowerCase() === "opencode-mariadb"
}

function packageCli(script: string, cwd: string): boolean {
  const quoted = script.length > 1 && script[0] === script.at(-1) && ["'", '"'].includes(script[0])
    ? script.slice(1, -1)
    : script
  const path = quoted.replaceAll("\\", "/")
  return path.endsWith("/opencode-mariadb/cli.mjs")
    || path === "opencode-mariadb/cli.mjs"
    || path === "$OPENCODE_MARIADB_DIR/cli.mjs"
    || path === "$env:OPENCODE_MARIADB_DIR/cli.mjs"
    || path === "${OPENCODE_MARIADB_DIR}/cli.mjs"
    || (packageDirectory(cwd) && (path === "./cli.mjs" || path === "cli.mjs"))
}

/** Match package CLI wrappers as the MariaDB Shell client without changing the command. */
export function findGuardedClient(command: string, cwd = "") {
  const shellCommand = command.trimStart()
    .replace(ALIASED_SHELL, "$1mariadb-shell")
    .replace(NODE_SHELL, (match, boundary: string, script: string) =>
      packageCli(script, cwd) ? `${boundary}mariadb-shell` : match,
    )
  return findClient(shellCommand)
}

export async function setupGuard(ctx: Context): Promise<void> {
  if (guardDisabled()) return

  await ctx.permission.hook("evaluate", (event) => {
    if (event.action !== "shell" || event.effect === "deny") return
    const metadataCommand = event.metadata?.command
    const cwd = typeof event.metadata?.cwd === "string" ? event.metadata.cwd : ""
    const commands = typeof metadataCommand === "string"
      ? [...event.resources, metadataCommand]
      : event.resources
    const finding = commands
      .map((command) => findGuardedClient(command, cwd))
      .find((candidate) => candidate !== null)
    if (!finding) return
    event.effect = "deny"
    event.message = blockReason(finding)
  })

  await ctx.session.hook("context", (event) => {
    event.system.push({ type: "text", text: SYSTEM_PROMPT_RULE })
  })
}
