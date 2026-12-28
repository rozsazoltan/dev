import assert from "node:assert/strict"
import test from "node:test"
import { formatDuration, parseDuration } from "../src/duration.ts"

test("parses the accepted units", () => {
  assert.equal(parseDuration("3d"), 259_200_000)
  assert.equal(parseDuration("1h"), 3_600_000)
  assert.equal(parseDuration("90m"), 5_400_000)
  assert.equal(parseDuration("2 W"), 1_209_600_000)
  assert.equal(parseDuration("500ms"), 500)
  assert.equal(parseDuration(1_000), 1_000)
})

test("rejects what it cannot interpret", () => {
  for (const value of ["", "3 days", "d", "-1d", "1.5h", 0, -5, 1.5, null, undefined, {}]) {
    assert.equal(parseDuration(value), undefined, `expected ${String(value)} to be rejected`)
  }
})

test("formats back to the largest whole unit", () => {
  assert.equal(formatDuration(259_200_000), "3d")
  assert.equal(formatDuration(3_600_000), "1h")
  assert.equal(formatDuration(1_500), "1500ms")
})
