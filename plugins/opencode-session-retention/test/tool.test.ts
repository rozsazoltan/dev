import assert from "node:assert/strict"
import test from "node:test"
import { formatReport, skippedTotal } from "../src/report.ts"
import { createRetentionTool } from "../src/tool.ts"

const report = (overrides = {}) => ({
  scanned: 10,
  unreadable: 1,
  eligible: 3,
  archived: 2,
  failed: 1,
  recheckSkipped: 1,
  skipped: { archived: 0, active: 4, recent: 2, protected: 0, "excluded-project": 0, subagent: 0 },
  durationMs: 420,
  dryRun: false,
  ...overrides,
})

const deps = (overrides = {}) => ({
  archiveAfterMs: 259_200_000,
  checkIntervalMs: 86_400_000,
  dryRun: false,
  allProjects: true,
  lastReport: async () => undefined,
  lastError: async () => undefined,
  run: async () => report(),
  ...overrides,
})

test("report counts include recheck skips", () => {
  assert.equal(skippedTotal(report()), 7)
  assert.equal(skippedTotal(report({ dryRun: true })), 7)
})

test("formatReport labels dry runs and every reason", () => {
  const text = formatReport(report({ dryRun: true }))
  assert.match(text, /^dry run retention cycle: scanned 10 \(1 unreadable skipped\), eligible 3, archived 2, failed 1, skipped 7, duration 420ms/)
  assert.match(text, /skipped by reason: archived=0, active=4, recent=2, protected=0, excluded-project=0, subagent=0; recheck=1/)
})

test("status reports configuration, the last cycle and the last error", async () => {
  const tool = createRetentionTool(
    deps({
      lastReport: async () => ({ at: "2026-12-01T10:00:00.000Z", report: report() }),
      lastError: async () => ({ at: "2026-12-01T11:00:00.000Z", error: "Error: list failed" }),
    }),
  )
  const { content } = await tool.execute({ action: "status" })
  assert.match(content, /config: archive after 3d, every 1d, dry run: no, all projects: yes/)
  assert.match(content, /last cycle: 2026-12-01T10:00:00.000Z/)
  assert.match(content, /archived 2/)
  assert.match(content, /last error: 2026-12-01T11:00:00.000Z Error: list failed/)
})

test("status says so when no cycle has been recorded", async () => {
  const { content } = await createRetentionTool(deps()).execute({ action: "status" })
  assert.match(content, /last cycle: none recorded/)
})

test("run defaults to a dry run", async () => {
  const seen = []
  const tool = createRetentionTool(
    deps({
      run: async (dryRun) => {
        seen.push(dryRun)
        return report({ dryRun })
      },
    }),
  )
  const { content } = await tool.execute({ action: "run" })
  assert.deepEqual(seen, [true])
  assert.match(content, /^dry run retention cycle/)
})

test("run archives only when dryRun is false", async () => {
  const seen = []
  const tool = createRetentionTool(
    deps({
      run: async (dryRun) => {
        seen.push(dryRun)
        return report({ dryRun })
      },
    }),
  )
  await tool.execute({ action: "run", dryRun: false })
  assert.deepEqual(seen, [false])
})

test("run reports a cycle already in progress and rejects unknown actions", async () => {
  const busy = createRetentionTool(deps({ run: async () => undefined }))
  assert.match((await busy.execute({ action: "run" })).content, /already running/)
  assert.match((await busy.execute({ action: "nope" })).content, /status or run/)
})
