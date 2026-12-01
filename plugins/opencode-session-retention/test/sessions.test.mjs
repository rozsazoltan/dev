import assert from "node:assert/strict"
import test from "node:test"
import { archiveSession, isActive, listSessions, toView } from "../src/sessions.ts"

function record(id, time = {}) {
  return { id, projectID: "prj_a", time: { updated: 1_000, ...time } }
}

function api(overrides = {}) {
  return {
    list: async () => ({ data: [], cursor: { next: null } }),
    get: async () => undefined,
    update: async () => undefined,
    ...overrides,
  }
}

test("maps a record and keeps only the fields the policy may use", () => {
  const view = toView(record("ses_a", { archived: 2_000, busy: 3_000, idle: 2_500 }))
  assert.deepEqual(view, { id: "ses_a", projectID: "prj_a", updatedAt: 1_000, archivedAt: 2_000, busyAt: 3_000, idleAt: 2_500 })
  assert.equal(toView({ id: "ses_a" }), undefined, "no update timestamp means unreadable")
  assert.equal(toView({ id: "ses_a", time: { updated: "yesterday" } }), undefined)
  assert.equal(toView({ time: { updated: 1_000 } }), undefined, "no id means unreadable")
  assert.equal(toView(null), undefined)
})

test("activity is a busy time with no later idle time", () => {
  assert.equal(isActive({ id: "a", projectID: "p", updatedAt: 1, busyAt: 10 }), true)
  assert.equal(isActive({ id: "a", projectID: "p", updatedAt: 1, busyAt: 10, idleAt: 5 }), true)
  assert.equal(isActive({ id: "a", projectID: "p", updatedAt: 1, busyAt: 10, idleAt: 20 }), false)
  assert.equal(isActive({ id: "a", projectID: "p", updatedAt: 1, idleAt: 20 }), false)
})

test("lists every page and counts what it cannot read", async () => {
  const pages = [
    { data: [record("ses_a"), { id: "ses_broken" }], cursor: { next: "page-2" } },
    { data: [record("ses_b")], cursor: { next: null } },
  ]
  const calls = []
  const client = api({
    list: async (input) => {
      calls.push(input)
      return pages.shift()
    },
  })
  const result = await listSessions(client, { archived: false, project: "prj_a" })
  assert.equal(result.pages, 2)
  assert.deepEqual(result.views.map((view) => view.id), ["ses_a", "ses_b"])
  assert.equal(result.unreadable, 1)
  assert.deepEqual(calls[0], { limit: 200, archived: false, project: "prj_a" })
  assert.equal(calls[1].cursor, "page-2")
})

test("a malformed page cancels the cycle instead of shrinking it", async () => {
  await assert.rejects(() => listSessions(api({ list: async () => ({}) })), /data array/)
})

test("archiving is only successful when the read-back shows the archive time", async () => {
  const updates = []
  const confirmed = await archiveSession(api({
    update: async (input) => void updates.push(input),
    get: async () => record("ses_a", { archived: 9_000 }),
  }), "ses_a")
  assert.deepEqual(confirmed, { archived: true })
  assert.deepEqual(updates, [{ sessionID: "ses_a", archived: true }])

  const unconfirmed = await archiveSession(api({ get: async () => record("ses_a") }), "ses_a")
  assert.equal(unconfirmed.archived, false)
  assert.match(unconfirmed.error, /did not report an archived time/)

  const failed = await archiveSession(api({ update: async () => { throw new Error("409 conflict") } }), "ses_a")
  assert.equal(failed.archived, false)
  assert.match(failed.error, /409 conflict/)
})
