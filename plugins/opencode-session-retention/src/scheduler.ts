/** Small key/value surface `ctx.storage` satisfies; the scheduler never sees more than this. */
export interface KeyValueStore {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
  remove(key: string): Promise<void>
}

export interface Lease {
  acquire(): Promise<boolean>
  release(): Promise<void>
}

/**
 * A storage-backed lease, so two plugin instances sharing one store cannot run a cycle at the same
 * time. An expired lease is taken over; the holder is re-read after writing, which settles the
 * common race in favour of one owner.
 */
export function storageLease(
  store: KeyValueStore,
  options: { owner: string; ttlMs: number; key?: string; clock?: () => number },
): Lease {
  const key = options.key ?? "opencode-session-retention.lease"
  const clock = options.clock ?? (() => Date.now())
  const ownerOf = (value: unknown): string | undefined =>
    value && typeof value === "object" ? (typeof (value as { owner?: unknown }).owner === "string" ? (value as { owner: string }).owner : undefined) : undefined
  const expiryOf = (value: unknown): number =>
    value && typeof value === "object" && typeof (value as { expiresAt?: unknown }).expiresAt === "number"
      ? (value as { expiresAt: number }).expiresAt
      : 0

  return {
    async acquire() {
      const now = clock()
      const current = await store.get(key)
      if (expiryOf(current) > now && ownerOf(current) !== options.owner) return false
      await store.set(key, { owner: options.owner, expiresAt: now + options.ttlMs })
      return ownerOf(await store.get(key)) === options.owner
    },
    async release() {
      if (ownerOf(await store.get(key)) === options.owner) await store.remove(key)
    },
  }
}

export interface SchedulerOptions {
  intervalMs: number
  startupDelayMs: number
  runOnStartup: boolean
  run: (signal: AbortSignal) => Promise<unknown>
  lease?: Lease
  onError?: (error: unknown) => void
}

/** One check at a time per instance; the lease covers the other instances and the other host tabs. */
export class Scheduler {
  readonly #options: SchedulerOptions
  #timer?: ReturnType<typeof setInterval>
  #kick?: ReturnType<typeof setTimeout>
  #controller?: AbortController
  #running = false
  #stopped = false

  constructor(options: SchedulerOptions) {
    this.#options = options
  }

  get running(): boolean {
    return this.#running
  }

  start(): void {
    if (this.#stopped || this.#timer) return
    if (this.#options.runOnStartup) {
      this.#kick = setTimeout(() => void this.trigger(), this.#options.startupDelayMs)
      this.#kick.unref?.()
    }
    this.#timer = setInterval(() => void this.trigger(), this.#options.intervalMs)
    this.#timer.unref?.()
  }

  stop(): void {
    this.#stopped = true
    if (this.#timer) clearInterval(this.#timer)
    if (this.#kick) clearTimeout(this.#kick)
    this.#timer = undefined
    this.#kick = undefined
    this.#controller?.abort()
  }

  /** Runs one cycle unless one is already running or the plugin was disposed. Returns whether it ran. */
  async trigger(): Promise<boolean> {
    if (this.#stopped || this.#running) return false
    this.#running = true
    const controller = new AbortController()
    this.#controller = controller
    try {
      if (this.#options.lease && !(await this.#options.lease.acquire())) return false
      await this.#options.run(controller.signal)
      return true
    } catch (error) {
      this.#options.onError?.(error)
      return false
    } finally {
      await this.#options.lease?.release().catch(() => undefined)
      this.#running = false
      this.#controller = undefined
    }
  }
}
