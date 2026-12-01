import assert from "node:assert/strict"
import test from "node:test"
import { resolveConfig } from "../src/config.ts"

test("defaults keep every project, protect subagents and archive after three days", () => {
  const { config, errors } = resolveConfig(undefined)
  assert.deepEqual(errors, [])
  assert.equal(config.enabled, true)
  assert.equal(config.archiveAfterMs, 259_200_000)
  assert.equal(config.checkIntervalMs, 86_400_000)
  assert.equal(config.runOnStartup, true)
  assert.equal(config.startupDelayMs, 10_000)
  assert.equal(config.allProjects, true)
  assert.equal(config.includeSubagents, true)
  assert.equal(config.dryRun, false)
  assert.equal(config.debug, false)
  assert.deepEqual(config.protectedSessionIds, [])
  assert.deepEqual(config.excludedProjectIds, [])
})

test("an unreadable duration disables retention instead of substituting a window", () => {
  const { config, errors } = resolveConfig({ archiveAfter: "3 days" })
  assert.equal(config.enabled, false)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /archiveAfter/)
})

test("an interval below the minimum and an out-of-range delay are rejected", () => {
  const short = resolveConfig({ checkInterval: "5s" })
  assert.equal(short.config.enabled, false)
  assert.match(short.errors[0], /checkInterval/)
  const delay = resolveConfig({ startupDelayMs: -1 })
  assert.equal(delay.config.enabled, false)
  assert.match(delay.errors[0], /startupDelayMs/)
})

test("explicit switches and id lists are honoured", () => {
  const { config } = resolveConfig({
    enabled: true,
    archiveAfter: "72h",
    checkInterval: "30m",
    dryRun: true,
    allProjects: false,
    includeSubagents: false,
    protectedSessionIds: ["ses_a", 3, " ses_b "],
    excludedProjectIds: ["prj_x"],
  })
  assert.equal(config.archiveAfterMs, 259_200_000)
  assert.equal(config.checkIntervalMs, 1_800_000)
  assert.equal(config.dryRun, true)
  assert.equal(config.allProjects, false)
  assert.equal(config.includeSubagents, false)
  assert.deepEqual(config.protectedSessionIds, ["ses_a", "ses_b"])
  assert.deepEqual(config.excludedProjectIds, ["prj_x"])
})

test("dryRun and debug are strictly boolean", () => {
  const { config } = resolveConfig({ dryRun: "true", debug: 1 })
  assert.equal(config.dryRun, false)
  assert.equal(config.debug, false)
})
