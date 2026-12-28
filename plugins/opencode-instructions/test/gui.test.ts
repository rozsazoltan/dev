import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

test("Rune GUI manifest and entry register the dialog and session trigger", async () => {
  const manifest = await readFile(join(root, "gui", "plugin.toml"), "utf8")
  const source = await readFile(join(root, "gui", "init.js"), "utf8")
  assert.match(manifest, /^id = "opencode-instructions"$/m)
  assert.match(manifest, /^contract = "1\.20"$/m)
  assert.match(manifest, /^entry = "init\.js"$/m)

  const ui = new Proxy({}, { get: (_target, name) => (...args) => ({ name, args }) })
  const plugin = { defineWindow: (callback) => callback }
  const module = { exports: {} }
  const fakeRequire = (name) => {
    if (name === "@opencode/plugin") return plugin
    if (name === "@opencode/ui") return ui
    throw new Error("Unexpected require: " + name)
  }
  new Function("require", "module", "exports", source)(fakeRequire, module, module.exports)
  assert.equal(typeof module.exports, "function")

  const dialogs = []
  const slots = []
  const signal = {
    version: 0,
    Fire() {
      this.version++
    },
    Version() {
      return this.version
    },
    Connect() {
      return () => {}
    },
  }
  const session = { id: "session-1", serverId: "local", directory: "/project" }
  const services = {
    Dialog: { IsOpen: () => false, Open() {}, Close() {}, ConfirmAsync: async () => true, PromptAsync: async () => "rules" },
    Server: { RpcAsync: async () => ({ ok: true, json: { output: { files: [], builtin: true } } }) },
    Sessions: { Routed: () => session, Get: () => session, RoutedChanged: signal },
    System: { OpenPath: () => false },
    Links: { Open: () => false },
  }
  module.exports({
    GetService: (name) => services[name],
    CreateSignal: () => signal,
    AddDialog: (spec) => dialogs.push(spec),
    AddSlot: (spec) => slots.push(spec),
    Disposing: signal,
  })

  assert.equal(dialogs.length, 1)
  assert.equal(dialogs[0].id, "instructions")
  assert.equal(slots.length, 1)
  assert.equal(slots[0].at, "session.header")
  const view = { Memo: (_key, _version, build) => build() }
  const dialog = dialogs[0].render(view)
  const trigger = slots[0].render(view, { sessionId: session.id })
  assert.equal(trigger.name, "iconButton")
  assert.equal(trigger.args[0].icon, "open-file")
  assert.equal(trigger.args[0].variant, "ghost")
  assert.equal(trigger.args[0].label, "Instructions")
  const nodes = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== "object") return
    if (typeof node.name === "string") nodes.push(node)
    if (node.args) walk(node.args)
  }
  walk(dialog)
  const scrolling = nodes.filter((node) => node.args?.[0]?.scrollY === true)
  assert.equal(scrolling.length, 1)
  assert.equal(scrolling[0].args[1].key, "body")
  await Promise.resolve()
})
