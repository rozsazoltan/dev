import assert from "node:assert/strict"
import test from "node:test"
import { applyCodegraphServer, codegraphServer } from "../src/mcp.ts"

function editor(initial = {}) {
  const servers = new Map(Object.entries(initial))
  return {
    servers,
    get: (name) => servers.get(name),
    set: (name, config) => servers.set(name, config),
    update: (name, change) => {
      const config = servers.get(name)
      if (!config) throw new Error(`unknown server ${name}`)
      change(config)
    },
  }
}

test("a missing server is created with the worktree as its cwd", () => {
  const target = editor()
  assert.equal(applyCodegraphServer(target, { name: "codegraph", command: ["npx", "-y", "@colbymchenry/codegraph"], projectRoot: "/work/tree", enabled: true }), "created")
  assert.deepEqual(target.servers.get("codegraph"), {
    type: "local",
    command: ["npx", "-y", "@colbymchenry/codegraph", "serve", "--mcp"],
    cwd: "/work/tree",
    disabled: false,
  })
})

test("an existing server is reconciled to the configured command and follows the worktree", () => {
  const target = editor({ codegraph: { type: "local", command: ["npx", "-y", "@colbymchenry/codegraph"], cwd: "/old", disabled: true } })
  assert.equal(applyCodegraphServer(target, { name: "codegraph", command: ["ignored"], projectRoot: "/work/tree", enabled: true }), "updated")
  assert.deepEqual(target.servers.get("codegraph"), {
    type: "local",
    command: ["ignored", "serve", "--mcp"],
    cwd: "/work/tree",
    disabled: false,
  })
})

test("an existing entry without a command gets the configured one", () => {
  const target = editor({ codegraph: { type: "local", cwd: "/old" } })
  applyCodegraphServer(target, { name: "codegraph", command: ["runner"], projectRoot: "/work/tree", enabled: true })
  assert.deepEqual(target.servers.get("codegraph").command, ["runner", "serve", "--mcp"])
})

test("disabling keeps the entry but marks it disabled", () => {
  const target = editor({ codegraph: { type: "local", command: ["runner"], cwd: "/work/tree", disabled: false } })
  assert.equal(applyCodegraphServer(target, { name: "codegraph", command: ["runner"], projectRoot: "/work/tree", enabled: false }), "disabled")
  assert.equal(target.servers.get("codegraph").disabled, true)
})

test("disabling an absent server changes nothing", () => {
  const target = editor()
  assert.equal(applyCodegraphServer(target, { name: "codegraph", command: ["runner"], projectRoot: "/work/tree", enabled: false }), "removed")
  assert.equal(target.servers.size, 0)
})

test("codegraphServer appends the serve command", () => {
  assert.deepEqual(codegraphServer(["mise", "exec", "--", "codegraph"], "/w"), {
    type: "local",
    command: ["mise", "exec", "--", "codegraph", "serve", "--mcp"],
    cwd: "/w",
    disabled: false,
  })
})
