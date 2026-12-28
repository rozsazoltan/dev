import assert from "node:assert/strict"
import test from "node:test"
import { resolveConfig } from "../src/config.ts"
import { Registry } from "../src/registry.ts"
import { boundOutbox, OUTBOX_LIMIT, StateStore, flushOutbox } from "../src/state.ts"

function entry(id, extra = {}) {
  return { id, kind: "retain", documentID: `user-prompt:s:${id}`, text: `text-${id}`, tags: [], metadata: {}, attempts: 0, createdAt: "2026-01-01T00:00:00.000Z", ...extra }
}

function state(outbox) {
  return { captured: {}, delegations: [], context: {}, outbox }
}

function memoryStore() {
  const values = new Map()
  const store = new StateStore({ get: async (key) => values.get(key), set: async (key, value) => void values.set(key, value) }, "test.state")
  return { store, values }
}

test("flushOutbox retires a pruned operation whose document already holds the text", async () => {
  const calls = { retain: 0 }
  const client = {
    operationStatus: async () => "not_found",
    getDocument: async () => ({ original_text: "text-a" }),
    retainDocument: async () => {
      calls.retain += 1
      return { operationID: "op-new" }
    },
  }
  const session = state([entry("a", { operationID: "op-pruned" })])
  await flushOutbox(client, session)
  assert.equal(calls.retain, 0, "an already stored text must not be extracted again")
  assert.equal(session.outbox.length, 0)
})

test("flushOutbox resubmits when the stored text is older than the journal", async () => {
  const client = {
    operationStatus: async () => "not_found",
    getDocument: async () => ({ original_text: "stale" }),
    retainDocument: async () => ({ operationID: "op-new" }),
  }
  const session = state([entry("a", { operationID: "op-pruned" })])
  await flushOutbox(client, session)
  assert.equal(session.outbox.length, 1)
  assert.equal(session.outbox[0].operationID, "op-new")
})

test("flushOutbox keeps the entry when the stored text cannot be read", async () => {
  let retainCalls = 0
  const client = {
    operationStatus: async () => "failed",
    getDocument: async () => {
      throw new Error("offline")
    },
    retainDocument: async () => {
      retainCalls += 1
      return { operationID: "op-new" }
    },
  }
  const session = state([entry("a", { operationID: "op-1" })])
  await flushOutbox(client, session)
  assert.equal(retainCalls, 0)
  assert.equal(session.outbox.length, 1)
})

test("capture journals the record even when the submit fails", async () => {
  const client = {
    bank: "bank::test",
    retainDocument: async () => {
      throw new Error("offline")
    },
    getDocument: async () => undefined,
    listDocuments: async () => ({ items: [] }),
  }
  const { store, values } = memoryStore()
  const registry = new Registry(client, store, "/project")
  await registry.capture({ sessionID: "s", messageID: "m", text: "hello" })
  const saved = values.get("test.state.s")
  assert.equal(saved.captured.m, "user-prompt:s:m")
  assert.equal(saved.outbox.length, 1, "an accepted-then-failed write stays journaled")
  assert.match(saved.outbox[0].lastError, /offline/)
})

test("capture truncates an oversized prompt and marks the cut", async () => {
  const client = { bank: "bank::test", retainDocument: async () => ({ operationID: "op-1" }), getDocument: async () => undefined }
  const { store, values } = memoryStore()
  const registry = new Registry(client, store, "/project", 50)
  await registry.capture({ sessionID: "s", messageID: "m", text: "x".repeat(200) })
  const saved = values.get("test.state.s")
  const record = JSON.parse(saved.outbox[0].text)
  assert.equal(record.prompt.startsWith("x".repeat(50)), true)
  assert.match(record.prompt, /prompt truncated at 50 characters/)
})

test("list reports the stored total and never exceeds the requested limit", async () => {
  const record = (id) => ({ id, version: 1, type: "user-prompt", sessionID: "s", messageID: id, project: "/p", bank: "b", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", prompt: "p", redactions: [], status: "pending", requirements: [], relatedIDs: [], history: [] })
  const client = {
    listDocuments: async () => ({ items: [{ id: "a" }, { id: "b" }, { id: "c" }], total: 9 }),
    getDocument: async (id) => ({ original_text: JSON.stringify(record(id)) }),
  }
  const { store } = memoryStore()
  const page = await new Registry(client, store, "/p").list({ limit: 2 })
  assert.equal(page.total, 9)
  assert.equal(page.records.length, 2)
})

test("get prefers the stored document over the local copy", async () => {
  const base = (status) => ({ id: "user-prompt:s:m", version: 1, type: "user-prompt", sessionID: "s", messageID: "m", project: "/p", bank: "b", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", prompt: "p", redactions: [], status, requirements: [], relatedIDs: [], history: [] })
  const client = {
    bank: "b",
    retainDocument: async () => ({ operationID: "op-1" }),
    getDocument: async () => ({ original_text: JSON.stringify(base("completed")) }),
  }
  const { store } = memoryStore()
  const registry = new Registry(client, store, "/p")
  const { id } = await registry.capture({ sessionID: "s", messageID: "m", text: "hello" })
  assert.equal((await registry.get(id)).status, "completed")
})

test("boundOutbox caps the journal and counts what it dropped", () => {
  const session = state(Array.from({ length: OUTBOX_LIMIT + 7 }, (_, index) => entry(String(index))))
  boundOutbox(session)
  assert.equal(session.outbox.length, OUTBOX_LIMIT)
  assert.equal(session.outboxDropped, 7)
  assert.equal(session.outbox[0].id, "7", "the oldest entries are the ones dropped")
})

test("resolveConfig degrades instead of throwing when no bank is configured", () => {
  const config = resolveConfig({}, {}, "/tmp/project", "/nonexistent/coding-agent.json")
  assert.equal(config.bank, "")
  assert.match(config.bankError, /No Hindsight bank/)

  const explicit = resolveConfig({ bank: "bank::test" }, {}, "/tmp/project", "/nonexistent/coding-agent.json")
  assert.equal(explicit.bank, "bank::test")
  assert.equal(explicit.bankError, undefined)
})
