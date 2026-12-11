import assert from "node:assert/strict"
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

const { default: plugin } = await import(process.env.CODEGRAPH_MODULE ?? "../src/index.ts")

function directory() {
  return mkdtempSync(join(tmpdir(), "opencode-codegraph-"))
}

function command(script) {
  return [process.execPath, "-e", script]
}

function createIndexScript() {
  return "const fs=require('node:fs');const p=require('node:path');fs.mkdirSync(p.join(process.argv[2],'.codegraph'),{recursive:true});fs.writeFileSync(p.join(process.argv[2],'.codegraph','codegraph.db'),'ready')"
}

test("setup initializes ctx.location.directory without MCP or tool APIs", async () => {
  const root = directory()
  const canonical = join(root, "canonical")
  mkdirSync(canonical)
  try {
    const cleanup = await plugin.setup({
      options: { command: command(createIndexScript()), failOpen: false, worktreeIsolation: false },
      location: { directory: root, project: { canonical } },
    })
    assert.equal(typeof cleanup, "function")
    assert.equal(requireIndex(root), true)
    assert.equal(requireIndex(canonical), false)
    cleanup()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("fail-open setup returns while the indexer is still running", async () => {
  const root = directory()
  const release = join(root, "release-indexer")
  const script = `const timer=setInterval(() => {
    if (!require('node:fs').existsSync(${JSON.stringify(release)})) return
    clearInterval(timer)
    ${createIndexScript()}
  }, 10)`
  let cleanup
  try {
    cleanup = await plugin.setup({
      options: { command: command(script), initTimeoutMs: 2000, worktreeIsolation: false },
      location: { directory: root },
    })
    assert.equal(requireIndex(root), false)
    writeFileSync(release, "")
    for (let attempt = 0; attempt < 100 && !requireIndex(root); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(requireIndex(root), true)
  } finally {
    cleanup?.()
    rmSync(root, { recursive: true, force: true })
  }
})

test("setup skips initialization when index already exists", async () => {
  const root = directory()
  const marker = join(root, "command-ran")
  mkdirSync(join(root, ".codegraph"))
  writeFileSync(join(root, ".codegraph", "codegraph.db"), "ready")
  try {
    const cleanup = await plugin.setup({
      options: {
        command: command(`require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran')`),
        worktreeIsolation: false,
      },
      location: { directory: root },
    })
    cleanup()
    assert.equal(existsSync(marker), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("setup fails or continues according to failOpen", async () => {
  const root = directory()
  try {
    await assert.rejects(
      plugin.setup({
        options: { command: command("process.exit(41)"), failOpen: false, worktreeIsolation: false },
        location: { directory: root },
      }),
      /CodeGraph index is not ready/,
    )
    const cleanup = await plugin.setup({
      options: { command: command("process.exit(41)"), failOpen: true, worktreeIsolation: false },
      location: { directory: root },
    })
    cleanup()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("setup disposal aborts its controller", async () => {
  const NativeAbortController = globalThis.AbortController
  let controller
  globalThis.AbortController = class extends NativeAbortController {
    constructor() {
      super()
      controller = this
    }
  }
  const root = directory()
  try {
    const cleanup = await plugin.setup({
      options: { command: command(createIndexScript()), failOpen: false, worktreeIsolation: false },
      location: { directory: root },
    })
    cleanup()
    assert.equal(controller.signal.aborted, true)
  } finally {
    globalThis.AbortController = NativeAbortController
    rmSync(root, { recursive: true, force: true })
  }
})

test("worktree.updated initializes the reported directory and disposal aborts subscription", async () => {
  const root = directory()
  const worktree = join(root, "new-worktree")
  mkdirSync(worktree)
  let observedSignal
  let listed = false
  let cleanup
  try {
    cleanup = await plugin.setup({
      options: { command: command(createIndexScript()) },
      location: { directory: root, project: { id: "project" } },
      worktree: {
        async list({ projectID }) {
          assert.equal(projectID, "project")
          listed = true
          return [{ directory: worktree }]
        },
      },
      event: {
        subscribe({ signal }) {
          observedSignal = signal
          return {
            async *[Symbol.asyncIterator]() {
              yield { type: "worktree.updated" }
              await new Promise((resolve) => {
                if (signal.aborted) resolve()
                else signal.addEventListener("abort", resolve, { once: true })
              })
            },
          }
        },
      },
    })
    for (let attempt = 0; attempt < 100 && !existsSync(join(worktree, ".codegraph", "codegraph.db")); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(listed, true)
    assert.equal(existsSync(join(worktree, ".codegraph", "codegraph.db")), true)
    assert.equal(observedSignal.aborted, false)
    cleanup()
    assert.equal(observedSignal.aborted, true)
  } finally {
    cleanup?.()
    rmSync(root, { recursive: true, force: true })
  }
})

function requireIndex(root) {
  try {
    return Boolean(readFileSync(join(root, ".codegraph", "codegraph.db")))
  } catch {
    return false
  }
}
