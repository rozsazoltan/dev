import test from "node:test"
import assert from "node:assert/strict"
import { candidates, resolveConfig, resolveExecutable } from "../src/config.ts"

test("defaults resolve the args, environment and server name", () => {
  const config = resolveConfig(undefined)
  assert.equal(config.serverName, "browse")
  assert.equal(config.executable, "")
  assert.deepEqual(config.args, ["mcp"])
  assert.deepEqual(config.environment, { OPENCODE_BROWSER_RUNTIME: "auto-update" })
  assert.equal(config.codemode, undefined)
  assert.equal(config.pool, true)
  assert.equal(config.debug, false)
})

test("options override the executable, args and environment", () => {
  const config = resolveConfig({
    serverName: "browser-mcp",
    executable: " C:\\tools\\browse.exe ",
    args: [" mcp ", "", 7],
    environment: { OPENCODE_BROWSER_RUNTIME: "never", EXTRA: "1", BAD: 2 },
    codemode: false,
    debug: true,
  })
  assert.equal(config.serverName, "browser-mcp")
  assert.equal(config.executable, "C:\\tools\\browse.exe")
  assert.deepEqual(config.args, ["mcp"])
  assert.deepEqual(config.environment, { OPENCODE_BROWSER_RUNTIME: "never", EXTRA: "1" })
  assert.equal(config.codemode, false)
  assert.equal(config.debug, true)
})

test("invalid values fall back instead of throwing", () => {
  const config = resolveConfig({ serverName: "bad name!", args: [], environment: "nope", codemode: "yes" })
  assert.equal(config.serverName, "browse")
  assert.deepEqual(config.args, ["mcp"])
  assert.deepEqual(config.environment, { OPENCODE_BROWSER_RUNTIME: "auto-update" })
  assert.equal(config.codemode, undefined)
})

test("candidates put the explicit path first, then the environment, then Windows profiles", () => {
  const list = candidates("C:\\a\\browse.exe", {
    platform: "linux",
    env: { OPENCODE_BROWSE_EXE: "/opt/browse.exe" },
    listProfiles: () => ["dev", "other"],
  })
  assert.equal(list[0], "C:\\a\\browse.exe")
  assert.equal(list[1], "/opt/browse.exe")
  assert.ok(list.includes("/mnt/c/Users/dev/.local/bin/browse.exe"))
  assert.ok(list.includes("/mnt/c/Users/other/.local/bin/browse.exe"))
})

test("a Windows host gets the bare executable, without WSL paths", () => {
  const list = candidates("", { platform: "win32", env: {}, listProfiles: () => ["dev"] })
  assert.deepEqual(list, ["browse.exe"])
})

test("resolveExecutable takes the first existing candidate", () => {
  const picked = resolveExecutable("", {
    platform: "linux",
    env: {},
    listProfiles: () => ["dev", "other"],
    exists: (path) => path === "/mnt/c/Users/other/.local/bin/browse.exe",
  })
  assert.equal(picked, "/mnt/c/Users/other/.local/bin/browse.exe")
})

test("resolveExecutable falls back to the first candidate when nothing exists", () => {
  const picked = resolveExecutable("/missing/browse.exe", {
    platform: "linux",
    env: {},
    listProfiles: () => [],
    exists: () => false,
  })
  assert.equal(picked, "/missing/browse.exe")
})
