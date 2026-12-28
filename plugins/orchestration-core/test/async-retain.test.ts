import assert from "node:assert/strict"
import test from "node:test"
import { HindsightClient } from "../src/hindsight.ts"
import { Registry } from "../src/registry.ts"
import { StateStore, flushOutbox } from "../src/state.ts"

const config = { apiUrl: "http://hindsight.test", bank: "bank::test", requestTimeoutMs: 5_000, token: undefined }

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

/** Routes each request and records it, so bodies and paths can be asserted. */
function fakeFetch(route) {
  const calls = []
  const impl = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined
    const call = { method: init.method, url, body }
    calls.push(call)
    return route(call)
  }
  impl.calls = calls
  return impl
}

test("retain submits asynchronously and returns the accepted operation id", async () => {
  const fetchImpl = fakeFetch(() => json({ success: true, async: true, operation_id: "op-1" }))
  const accepted = await new HindsightClient(config, fetchImpl).retainDocument({ documentID: "d", text: "t", tags: [], metadata: {}, replace: true })
  assert.equal(accepted.operationID, "op-1")
  assert.equal(fetchImpl.calls[0].method, "POST")
  assert.equal(fetchImpl.calls[0].body.async, true)
  assert.equal(fetchImpl.calls[0].body.operation_id, undefined)
})

test("retain replays a caller-supplied operation id", async () => {
  const fetchImpl = fakeFetch(() => json({ success: true, async: true, operation_id: "op-1" }))
  await new HindsightClient(config, fetchImpl).retainDocument({ documentID: "d", text: "t", tags: [], metadata: {}, replace: true, operationID: "op-1" })
  assert.equal(fetchImpl.calls[0].body.operation_id, "op-1")
})

test("operationStatus reports a vanished operation as not_found", async () => {
  const client = new HindsightClient(config, fakeFetch(() => json({ detail: "missing" }, 404)))
  assert.equal(await client.operationStatus("op-x"), "not_found")
})

test("waitForOperation polls until the operation settles", async () => {
  const states = ["pending", "processing", "completed"]
  const fetchImpl = fakeFetch(() => json({ status: states.shift() ?? "completed" }))
  assert.equal(await new HindsightClient(config, fetchImpl).waitForOperation("op-1", 5_000), "completed")
  assert.equal(fetchImpl.calls.length, 3)
})

test("flushOutbox retires a completed operation and keeps a pending one", async () => {
  const entry = (id, operationID) => ({ id, kind: "retain", documentID: `doc-${id}`, text: "t", tags: [], metadata: {}, attempts: 0, createdAt: "2026-01-01T00:00:00.000Z", operationID })
  const fetchImpl = fakeFetch((call) => json({ status: call.url.includes("op-done") ? "completed" : "pending" }))
  const state = { captured: {}, delegations: [], context: {}, outbox: [entry("a", "op-done"), entry("b", "op-busy")] }
  await flushOutbox(new HindsightClient(config, fetchImpl), state)
  assert.deepEqual(state.outbox.map((item) => item.id), ["b"])
  assert.equal(fetchImpl.calls.length, 2, "pending entries must not be resubmitted")
})

test("flushOutbox resubmits a failed operation under a fresh id", async () => {
  const fetchImpl = fakeFetch((call) =>
    call.method === "GET" ? json({ status: "failed" }) : json({ success: true, async: true, operation_id: "op-2" }),
  )
  const state = {
    captured: {},
    delegations: [],
    context: {},
    outbox: [{ id: "a", kind: "retain", documentID: "doc-a", text: "t", tags: [], metadata: {}, attempts: 0, createdAt: "2026-01-01T00:00:00.000Z", operationID: "op-1" }],
  }
  await flushOutbox(new HindsightClient(config, fetchImpl), state)
  const retain = fetchImpl.calls.find((call) => call.method === "POST")
  assert.equal(retain.body.operation_id, undefined)
  assert.equal(state.outbox.length, 1)
  assert.equal(state.outbox[0].operationID, "op-2")
})

test("registry keeps the journal entry until the operation finishes and rotates the id on new text", async () => {
  const retains = []
  const client = {
    bank: "bank::test",
    retainDocument: async (input) => {
      retains.push(input)
      return { operationID: `op-${retains.length}` }
    },
    getDocument: async () => undefined,
  }
  const storage = new Map()
  const store = new StateStore({ get: async (key) => storage.get(key), set: async (key, value) => void storage.set(key, value) }, "test.state")
  const registry = new Registry(client, store, "/project")

  const { id } = await registry.capture({ sessionID: "s", messageID: "m", text: "hello" })
  assert.equal(retains[0].operationID, undefined)
  let state = await store.read("s")
  assert.equal(state.outbox.length, 1, "an accepted retain stays journaled")
  assert.equal(state.outbox[0].operationID, "op-1")

  const record = await registry.get(id)
  await registry.transition("s", id, { status: "in_progress", note: "started" })
  assert.equal(retains[1].operationID, undefined, "changed text takes a fresh operation id")
  state = await store.read("s")
  assert.equal(state.outbox[0].operationID, "op-2")

  // The local copy is readable before Hindsight materialises the document.
  assert.equal((await registry.get(id)).status, "in_progress")
  assert.equal(state.outbox[0].text.includes("started"), true)
  assert.equal(record.status, "pending")
})
