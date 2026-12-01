import assert from "node:assert/strict"
import test from "node:test"
import { resolveConfig } from "../src/config.ts"

test("defaults point at the npx runner and enable the guarded behaviour", () => {
  const config = resolveConfig(undefined)
  assert.deepEqual(config.command, ["npx", "-y", "@colbymchenry/codegraph"])
  assert.equal(config.serverName, "codegraph")
  assert.equal(config.toolPrefix, "codegraph")
  assert.equal(config.autoInit, true)
  assert.equal(config.worktreeIsolation, true)
  assert.equal(config.localOnly, true)
  assert.equal(config.verifyBeforeToolCall, true)
  assert.equal(config.failOpen, true)
  assert.equal(config.debug, false)
  assert.equal(config.initTimeoutMs, 600_000)
})

test("a custom command keeps only non-empty strings", () => {
  const config = resolveConfig({ command: ["mise", "exec", "--", "npx", "-y", "@colbymchenry/codegraph", "", 42] })
  assert.deepEqual(config.command, ["mise", "exec", "--", "npx", "-y", "@colbymchenry/codegraph"])
})

test("an empty or invalid command falls back to the default", () => {
  assert.deepEqual(resolveConfig({ command: [] }).command, ["npx", "-y", "@colbymchenry/codegraph"])
  assert.deepEqual(resolveConfig({ command: "codegraph" }).command, ["npx", "-y", "@colbymchenry/codegraph"])
})

test("unsafe names fall back, and switches only turn off on an explicit false", () => {
  const config = resolveConfig({ serverName: "bad name", toolPrefix: "a/b", autoInit: false, failOpen: false, debug: true })
  assert.equal(config.serverName, "codegraph")
  assert.equal(config.toolPrefix, "codegraph")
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
