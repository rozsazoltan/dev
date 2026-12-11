import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join, normalize } from "node:path"
import { expect, it } from "vitest"
import { managedEnvironment } from "./environment"

it("resolves host-native tools through a linked project with real mise", async ({ skip, onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), "opencode-shell-"))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const shared = join(root, "shared")
  const project = join(root, "project")
  const tools = join(root, "host tools")
  mkdirSync(shared)
  // Junctions work without Windows symlink privileges.
  symlinkSync(shared, project, "junction")
  symlinkSync(dirname(process.execPath), tools, "junction")
  writeFileSync(join(shared, "mise.toml"), '[env]\n_.path = ["../host tools"]\n')

  const { status, env } = await managedEnvironment(project, {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    HOME: root,
    USERPROFILE: root,
    MISE_CONFIG_DIR: root,
    MISE_DATA_DIR: root,
    MISE_CACHE_DIR: root,
    MISE_STATE_DIR: root,
    MISE_TRUSTED_CONFIG_PATHS: root,
  })
  if (status === "not_found") return skip("mise is not installed")
  expect(status).toBe("applied")
  const first = env.PATH?.split(delimiter)[0] ?? ""
  expect(normalize(first)).toBe(tools)
  // Exclude the inherited PATH so it cannot hide a broken tool directory.
  const node = execFileSync("node", ["-p", "process.execPath"], {
    cwd: project, env: { ...env, PATH: first }, encoding: "utf8", windowsHide: true,
  })
  expect(realpathSync(node.trim())).toBe(realpathSync(process.execPath))
})
