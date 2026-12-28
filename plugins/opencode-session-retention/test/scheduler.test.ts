import assert from "node:assert/strict"
import test from "node:test"
import { Scheduler, storageLease } from "../src/scheduler.ts"

function store() {
  const data = new Map()
  return {
    data,
    get: async (key) => data.get(key),
    set: async (key, value) => void data.set(key, value),
    remove: async (key) => void data.delete(key),
  }
}

test("a lease is exclusive, expires and is released by its owner only", async () => {
  const kv = store()
  let now = 1_000
  const clock = () => now
  const first = storageLease(kv, { owner: "a", ttlMs: 500, clock })
  const second = storageLease(kv, { owner: "b", ttlMs: 500, clock })

  assert.equal(await first.acquire(), true)
  assert.equal(await second.acquire(), false)
  assert.equal(await second.release(), undefined)
  assert.equal(kv.data.size, 1, "a non-owner must not release the lease")

  now = 2_000
  assert.equal(await second.acquire(), true)
  await second.release()
  assert.equal(kv.data.size, 0)
})

test("one cycle runs at a time and start/stop controls the timers", async () => {
  let resolveRun
  let runs = 0
  const scheduler = new Scheduler({
    intervalMs: 60_000,
    startupDelayMs: 60_000,
    runOnStartup: false,
    run: async () => {
      runs += 1
      await new Promise((resolve) => (resolveRun = resolve))
    },
  })
  scheduler.start()
  const first = scheduler.trigger()
  await Promise.resolve()
  assert.equal(await scheduler.trigger(), false, "a second trigger during a run is refused")
  resolveRun()
  assert.equal(await first, true)
  assert.equal(runs, 1)
  scheduler.stop()
  assert.equal(await scheduler.trigger(), false, "a stopped scheduler never runs again")
})

test("a cycle without the lease does not run", async () => {
  let runs = 0
  const scheduler = new Scheduler({
    intervalMs: 60_000,
    startupDelayMs: 0,
    runOnStartup: false,
    lease: { acquire: async () => false, release: async () => undefined },
    run: async () => void (runs += 1),
  })
  assert.equal(await scheduler.trigger(), false)
  assert.equal(runs, 0)
})

test("a failing cycle reports the error and releases the scheduler", async () => {
  const seen = []
  let held = false
  const scheduler = new Scheduler({
    intervalMs: 60_000,
    startupDelayMs: 0,
    runOnStartup: false,
    lease: { acquire: async () => ((held = true), true), release: async () => void (held = false) },
    run: async () => {
      throw new Error("list failed")
    },
    onError: (error) => seen.push(error.message),
  })
  assert.equal(await scheduler.trigger(), false)
  assert.deepEqual(seen, ["list failed"])
  assert.equal(held, false)
  assert.equal(scheduler.running, false)
})

test("stop aborts the running cycle's signal", async () => {
  let observed
  const scheduler = new Scheduler({
    intervalMs: 60_000,
    startupDelayMs: 0,
    runOnStartup: false,
    run: (signal) =>
      new Promise((resolve) => {
        observed = signal
        signal.addEventListener("abort", resolve, { once: true })
      }),
  })
  const cycle = scheduler.trigger()
  scheduler.stop()
  assert.equal(observed.aborted, true)
  assert.equal(await cycle, true)
})
