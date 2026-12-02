import test from "node:test"
import assert from "node:assert/strict"
import { applyBrowseServer, browseServer } from "../src/mcp.ts"

function editor(initial = {}) {
  const servers = new Map(Object.entries(initial))
  return {
    servers,
    get: (name) => servers.get(name),
    set: (name, config) => void servers.set(name, config),
    update: (name, update) => {
      const current = servers.get(name)
      if (current) update(current)
    },
  }
}

test("browseServer keeps the command and environment", () => {
  const server = browseServer(["C:\\bin\\browse.exe", "mcp"], { OPENCODE_BROWSER_RUNTIME: "auto-update" })
  assert.deepEqual(server, {
    type: "local",
    command: ["C:\\bin\\browse.exe", "mcp"],
    environment: { OPENCODE_BROWSER_RUNTIME: "auto-update" },
    disabled: false,
    pool: true,
  })
})

test("pool can be turned off for a created entry", () => {
  const e = editor()
  applyBrowseServer(e, { name: "browse", command: ["b", "mcp"], environment: {}, pool: false, available: true })
  assert.equal(e.get("browse").pool, false)
})

test("pool is written on an existing entry and never dropped", () => {
  const e = editor({ browse: { type: "local", command: ["old", "mcp"], disabled: false, pool: false } })
  applyBrowseServer(e, { name: "browse", command: ["b", "mcp"], environment: {}, available: true })
  assert.equal(e.get("browse").pool, true)
})

test("an absent entry is created", () => {
  const e = editor()
  const action = applyBrowseServer(e, {
    name: "browse",
    command: ["/mnt/c/Users/dev/.local/bin/browse.exe", "mcp"],
    environment: { OPENCODE_BROWSER_RUNTIME: "auto-update" },
    available: true,
  })
  assert.equal(action, "created")
  assert.deepEqual(e.get("browse").command, ["/mnt/c/Users/dev/.local/bin/browse.exe", "mcp"])
})

test("an existing powershell wrapper is replaced", () => {
  const e = editor({
    browse: { type: "local", command: ["powershell", "-NoProfile", "-Command", "& 'C:\\browse.exe' mcp"], disabled: false },
  })
  const action = applyBrowseServer(e, {
    name: "browse",
    command: ["/mnt/c/Users/dev/.local/bin/browse.exe", "mcp"],
    environment: { OPENCODE_BROWSER_RUNTIME: "auto-update" },
    available: true,
  })
  assert.equal(action, "updated")
  assert.deepEqual(e.get("browse").command, ["/mnt/c/Users/dev/.local/bin/browse.exe", "mcp"])
})

test("an existing environment is merged, not discarded", () => {
  const e = editor({ browse: { type: "local", command: ["x"], environment: { KEEP: "1", OPENCODE_BROWSER_RUNTIME: "old" } } })
  applyBrowseServer(e, {
    name: "browse",
    command: ["/bin/browse.exe", "mcp"],
    environment: { OPENCODE_BROWSER_RUNTIME: "auto-update" },
    available: true,
  })
  assert.deepEqual(e.get("browse").environment, { KEEP: "1", OPENCODE_BROWSER_RUNTIME: "auto-update" })
})

test("codemode is only written when the option asks for it", () => {
  const e = editor({ browse: { type: "local", command: ["x"], codemode: true } })
  applyBrowseServer(e, { name: "browse", command: ["y", "mcp"], environment: {}, available: true })
  assert.equal(e.get("browse").codemode, true)
  applyBrowseServer(e, { name: "browse", command: ["y", "mcp"], environment: {}, codemode: false, available: true })
  assert.equal(e.get("browse").codemode, false)
})

test("a missing binary disables the entry instead of spawning it", () => {
  const e = editor({ browse: { type: "local", command: ["x"], disabled: false } })
  const action = applyBrowseServer(e, { name: "browse", command: ["/missing", "mcp"], environment: {}, available: false })
  assert.equal(action, "disabled")
  assert.equal(e.get("browse").disabled, true)
})

test("a missing binary with no entry reports absent", () => {
  const action = applyBrowseServer(editor(), { name: "browse", command: ["/missing", "mcp"], environment: {}, available: false })
  assert.equal(action, "absent")
})
