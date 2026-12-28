import assert from "node:assert/strict"
import test from "node:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveConfig } from "../src/config.ts"
import { findCodegraph } from "../src/command.ts"

test("defaults configure setup indexing", () => {
  const config = resolveConfig(undefined)
  assert.deepEqual(config.command, [])
  assert.equal(config.autoInit, true)
  assert.equal(config.worktreeIsolation, true)
  assert.equal(config.localOnly, true)
  assert.equal(config.failOpen, true)
  assert.equal(config.debug, false)
  assert.equal(config.initTimeoutMs, 600_000)
})

test("a custom command keeps only non-empty strings", () => {
  const config = resolveConfig({ command: ["mise", "exec", "--", "npx", "-y", "@colbymchenry/codegraph", "", 42] })
  assert.deepEqual(config.command, ["mise", "exec", "--", "npx", "-y", "@colbymchenry/codegraph"])
})

test("an empty or invalid command falls back to the default", () => {
  assert.deepEqual(resolveConfig({ command: [] }).command, [])
  assert.deepEqual(resolveConfig({ command: "codegraph" }).command, [])
})

test("native PATH wins over a complete host bundle; no shell or installer fallback", (t) => {
  const root = mkdtempSync(join(tmpdir(), "codegraph discovery "))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const env = { PATH: root, npm_config_cache: root }
  const win = process.platform === "win32"
  const bundle = join(root, "_npx", "febab48ff478372d", "node_modules", "@colbymchenry", `codegraph-${process.platform}-${process.arch}`)
  const node = join(bundle, win ? "node.exe" : "node")
  const entry = join(bundle, "lib", "dist", "bin", "codegraph.js")
  mkdirSync(join(bundle, "lib", "dist", "bin"), { recursive: true })
  writeFileSync(node, "", { mode: 0o755 })
  writeFileSync(join(root, "codegraph.cmd"), "")
  assert.deepEqual(findCodegraph(env), [])
  writeFileSync(entry, "")
  const command = findCodegraph(env)
  assert.equal(command[0], node)
  assert.equal(command.at(-1), entry)
  const cli = join(root, win ? "codegraph.exe" : "codegraph")
  writeFileSync(cli, "", { mode: 0o755 })
  assert.deepEqual(findCodegraph(env), [cli])
})

test("a global npm shim resolves to the installed native bundle, not the downloader", (t) => {
  const root = mkdtempSync(join(tmpdir(), "codegraph global "))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const win = process.platform === "win32"
  const scope = join(root, "node_modules", "@colbymchenry")
  const bundle = join(scope, `codegraph-${process.platform}-${process.arch}`)
  const node = join(bundle, win ? "node.exe" : "node")
  mkdirSync(join(bundle, "lib", "dist", "bin"), { recursive: true })
  writeFileSync(node, "", { mode: 0o755 })
  writeFileSync(join(bundle, "lib", "dist", "bin", "codegraph.js"), "")
  if (win) {
    writeFileSync(join(root, "codegraph.cmd"), "")
  } else {
    const shim = join(scope, "codegraph", "npm-shim.js")
    mkdirSync(join(scope, "codegraph"))
    writeFileSync(shim, "", { mode: 0o755 })
    symlinkSync(shim, join(root, "codegraph"))
  }
  assert.equal(findCodegraph({ PATH: root, npm_config_cache: root })[0], node)
})

test("switches only turn off on an explicit false", () => {
  const config = resolveConfig({ autoInit: false, failOpen: false, debug: true })
  assert.equal(config.autoInit, false)
  assert.equal(config.failOpen, false)
  assert.equal(config.debug, true)
  assert.equal(resolveConfig({ autoInit: 0 }).autoInit, true)
})

test("numbers outside the allowed range fall back", () => {
  const config = resolveConfig({ initTimeoutMs: 10, statusTtlMs: 5_000_000 })
  assert.equal(config.initTimeoutMs, 600_000)
  assert.equal(config.statusTtlMs, 30_000)
})
