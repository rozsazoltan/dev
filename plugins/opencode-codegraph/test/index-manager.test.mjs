import assert from "node:assert/strict"
import test from "node:test"
import { join } from "node:path"
import { resolveConfig } from "../src/config.ts"
import { dataDirectoryName, IndexManager, readIndexState } from "../src/index-manager.ts"

const root = "/work/project"

function files(initial = []) {
  const set = new Set(initial)
  return { add: (path) => set.add(path), exists: (path) => set.has(path) }
}

test("an ordinary project uses .codegraph and CODEGRAPH_DIR overrides it", () => {
  assert.equal(dataDirectoryName(root, { env: {}, exists: () => false }), ".codegraph")
  assert.equal(dataDirectoryName(root, { env: { CODEGRAPH_DIR: ".index" }, exists: () => false }), ".index")
})

test("a Windows drive under WSL prefers a private index unless one already exists", () => {
  const wsl = "/mnt/c/work/project"
  assert.equal(dataDirectoryName(wsl, { env: {}, exists: () => false }), ".codegraph-wsl")
  assert.equal(dataDirectoryName(wsl, { env: {}, exists: (path) => path === join(wsl, ".codegraph", "codegraph.db") }), ".codegraph")
  assert.equal(dataDirectoryName(wsl, { env: {}, exists: (path) => path === join(wsl, ".codegraph-wsl", "codegraph.db") }), ".codegraph-wsl")
  assert.equal(dataDirectoryName("C:\\work\\project", { env: {}, exists: () => false }), ".codegraph-wsl")
})

test("readIndexState reports the database path and whether it exists", () => {
  const store = files()
  assert.deepEqual(readIndexState(root, { env: {}, exists: store.exists }), {
    directory: join(root, ".codegraph"),
    databasePath: join(root, ".codegraph", "codegraph.db"),
    initialized: false,
  })
  store.add(join(root, ".codegraph", "codegraph.db"))
  assert.equal(readIndexState(root, { env: {}, exists: store.exists }).initialized, true)
})

test("ensure initializes a missing index once and reports it ready", async () => {
  const store = files()
  const calls = []
  const runner = async (command) => {
    calls.push(command)
    store.add(join(root, ".codegraph", "codegraph.db"))
    return { code: 0, output: "indexed" }
  }
  const manager = new IndexManager(resolveConfig({ command: ["codegraph"] }), runner, { env: {}, exists: store.exists })
  const result = await manager.ensure(root)
  assert.equal(result.initialized, true)
  assert.equal(result.created, true)
  assert.deepEqual(calls, [["codegraph", "init", root, "--local-only"]])
})

test("a present index is never re-initialized", async () => {
  const store = files([join(root, ".codegraph", "codegraph.db")])
  let calls = 0
  const manager = new IndexManager(resolveConfig(undefined), async () => (calls++, { code: 0, output: "" }), { env: {}, exists: store.exists })
  const result = await manager.ensure(root)
  assert.equal(result.initialized, true)
  assert.equal(result.created, false)
  assert.equal(calls, 0)
})

test("concurrent ensure calls share one initialization", async () => {
  const store = files()
  let calls = 0
  const runner = async () => {
    calls += 1
    await new Promise((resolve) => setTimeout(resolve, 10))
    store.add(join(root, ".codegraph", "codegraph.db"))
    return { code: 0, output: "" }
  }
  const manager = new IndexManager(resolveConfig({ command: ["codegraph"] }), runner, { env: {}, exists: store.exists })
  const [first, second] = await Promise.all([manager.ensure(root), manager.ensure(root)])
  assert.equal(calls, 1)
  assert.equal(first.initialized, true)
  assert.equal(second.initialized, true)
})

test("a failed initialization keeps the index unavailable and explains why", async () => {
  const store = files()
  const manager = new IndexManager(resolveConfig({ command: ["codegraph"] }), async () => ({ code: 2, output: "boom\nno such file" }), { env: {}, exists: store.exists })
  const result = await manager.ensure(root)
  assert.equal(result.initialized, false)
  assert.match(result.error, /exited 2: boom \| no such file/)
})

test("a thrown runner error is reported instead of escaping", async () => {
  const store = files()
  const manager = new IndexManager(resolveConfig({ command: ["codegraph"] }), async () => {
    throw new Error("CodeGraph command timed out after 1 ms")
  }, { env: {}, exists: store.exists })
  const result = await manager.ensure(root)
  assert.equal(result.initialized, false)
  assert.match(result.error, /timed out/)
})

test("missing CodeGraph reports an error without starting a process", async () => {
  const manager = new IndexManager(resolveConfig(), assert.fail, { env: { npm_config_cache: "relative" }, exists: () => false })
  assert.match((await manager.ensure(root)).error, /CodeGraph not found/)
})

test("autoInit off leaves a missing index alone", async () => {
  const store = files()
  let calls = 0
  const manager = new IndexManager(resolveConfig({ autoInit: false }), async () => (calls++, { code: 0, output: "" }), { env: {}, exists: store.exists })
  const result = await manager.ensure(root)
  assert.equal(result.initialized, false)
  assert.equal(calls, 0)
  assert.match(result.error, /autoInit/)
})
