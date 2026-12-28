import assert from "node:assert/strict"
import test from "node:test"
import { classify } from "../src/retention.ts"

const NOW = Date.parse("2026-12-01T12:00:00Z")
const DAY = 86_400_000
const ARCHIVE_AFTER = 3 * DAY

function session(id, overrides = {}) {
  return { id, projectID: "prj_a", updatedAt: NOW - 4 * DAY, ...overrides }
}

function run(sessions, overrides = {}) {
  return classify({ sessions, now: NOW, archiveAfterMs: ARCHIVE_AFTER, ...overrides })
}

test("the threshold is inclusive: exactly archiveAfter old is eligible", () => {
  const boundary = run([session("ses_edge", { updatedAt: NOW - ARCHIVE_AFTER })])
  assert.deepEqual(boundary.eligible.map((item) => item.id), ["ses_edge"])
  const inside = run([session("ses_inside", { updatedAt: NOW - ARCHIVE_AFTER + 1 })])
  assert.equal(inside.eligible.length, 0)
  assert.equal(inside.blocked.get("ses_inside"), "recent")
})

test("a running session and its parent stay unarchived", () => {
  const { eligible, blocked } = run([
    session("ses_parent"),
    session("ses_child", { parentID: "ses_parent", busyAt: NOW - 1_000, idleAt: NOW - 10 * DAY }),
  ])
  assert.deepEqual(eligible, [])
  assert.equal(blocked.get("ses_child"), "active")
  assert.equal(blocked.get("ses_parent"), "protected")
})

test("a recent descendant protects its ancestors", () => {
  const { eligible, blocked } = run([
    session("ses_parent"),
    session("ses_old_child", { parentID: "ses_parent" }),
    session("ses_fresh_grandchild", { parentID: "ses_old_child", updatedAt: NOW - 1_000 }),
  ])
  assert.deepEqual(eligible, [])
  assert.equal(blocked.get("ses_parent"), "protected")
  assert.equal(blocked.get("ses_old_child"), "protected")
  assert.equal(blocked.get("ses_fresh_grandchild"), "recent")
})

test("an unknown parent reference protects the child instead of orphaning it", () => {
  const { eligible, blocked } = run([session("ses_orphan", { parentID: "ses_missing" })])
  assert.deepEqual(eligible, [])
  assert.equal(blocked.get("ses_orphan"), "protected")
})

test("an explicit protection keeps the whole lineage", () => {
  const { eligible, blocked } = run(
    [session("ses_parent"), session("ses_protected", { parentID: "ses_parent" })],
    { protectedIds: ["ses_protected"] },
  )
  assert.deepEqual(eligible, [])
  assert.equal(blocked.get("ses_protected"), "protected")
  assert.equal(blocked.get("ses_parent"), "protected")
})

test("archived and excluded sessions are skipped by their own reason", () => {
  const { eligible, blocked } = run([
    session("ses_done", { archivedAt: NOW - DAY }),
    session("ses_foreign", { projectID: "prj_b" }),
    session("ses_local"),
  ], { excludedProjectIds: ["prj_b"] })
  assert.deepEqual(eligible.map((item) => item.id), ["ses_local"])
  assert.equal(blocked.get("ses_done"), "archived")
  assert.equal(blocked.get("ses_foreign"), "excluded-project")
})

test("includeSubagents=false skips children but still archives the parent", () => {
  const { eligible, blocked } = run([
    session("ses_parent"),
    session("ses_child", { parentID: "ses_parent" }),
  ], { includeSubagents: false })
  assert.deepEqual(eligible.map((item) => item.id), ["ses_parent"])
  assert.equal(blocked.get("ses_child"), "subagent")
})

test("a whole idle hierarchy is ordered descendants first", () => {
  const { eligible } = run([
    session("ses_parent", { updatedAt: NOW - 9 * DAY }),
    session("ses_child", { parentID: "ses_parent", updatedAt: NOW - 8 * DAY }),
    session("ses_grandchild", { parentID: "ses_child", updatedAt: NOW - 7 * DAY }),
  ])
  assert.deepEqual(eligible.map((item) => item.id), ["ses_grandchild", "ses_child", "ses_parent"])
})

test("an idle child does not protect itself through a blocked ancestor that is active", () => {
  const { eligible, blocked } = run([
    session("ses_parent", { busyAt: NOW - 5_000, idleAt: NOW - DAY }),
    session("ses_child", { parentID: "ses_parent" }),
  ])
  assert.deepEqual(eligible, [])
  assert.equal(blocked.get("ses_parent"), "active")
})
