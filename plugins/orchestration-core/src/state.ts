import type { DelegationRecord, OperationState, OutboxEntry } from "./types.ts"
import type { HindsightClient } from "./hindsight.ts"

export interface StorageLike {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

export interface SessionState {
  captured: Record<string, string>
  outbox: OutboxEntry[]
  delegations: DelegationRecord[]
  context: { anchorTokens?: number; anchorAt?: string; estimatedChars?: number; nudgedAnchor?: string; nudgedAt?: string }
  lastRequestID?: string
  /** Journal entries evicted by the size bound; reported instead of disappearing silently. */
  outboxDropped?: number
}

/** Bounded so a long outage cannot grow local storage without limit. */
export const OUTBOX_LIMIT = 100

/** Discards the oldest entries past the cap and records the count, so nothing disappears silently. */
export function boundOutbox(state: SessionState): void {
  if (state.outbox.length <= OUTBOX_LIMIT) return
  const dropped = state.outbox.length - OUTBOX_LIMIT
  state.outbox.splice(0, dropped)
  state.outboxDropped = (state.outboxDropped ?? 0) + dropped
}

const EMPTY: SessionState = { captured: {}, outbox: [], delegations: [], context: {} }

/** Per-session durable state. Hindsight holds authoritative records; this journal survives write failures. */
export class StateStore {
  readonly #storage: StorageLike
  readonly #prefix: string
  readonly #queues = new Map<string, Promise<unknown>>()

  constructor(storage: StorageLike, prefix = "orchestration-core.state") {
    this.#storage = storage
    this.#prefix = prefix
  }

  async read(sessionID: string): Promise<SessionState> {
    const value = await this.#storage.get(this.#key(sessionID))
    if (!value || typeof value !== "object" || Array.isArray(value)) return structuredClone(EMPTY)
    const state = structuredClone(value as SessionState)
    return {
      captured: state.captured ?? {},
      outbox: state.outbox ?? [],
      outboxDropped: state.outboxDropped,
      delegations: state.delegations ?? [],
      context: state.context ?? {},
      lastRequestID: state.lastRequestID,
    }
  }

  /** Serialized read-modify-write per session, so two hooks cannot clobber each other's state. */
  async update<T>(sessionID: string, change: (state: SessionState) => Promise<T> | T): Promise<T> {
    const previous = this.#queues.get(sessionID) ?? Promise.resolve()
    const next = previous.then(async () => {
      const state = await this.read(sessionID)
      const result = await change(state)
      await this.#storage.set(this.#key(sessionID), state)
      return result
    })
    this.#queues.set(sessionID, next.catch(() => undefined))
    return next
  }

  #key(sessionID: string): string {
    return `${this.#prefix}.${sessionID}`
  }
}

/**
 * Retries journaled Hindsight writes. A failed attempt never drops the record, and an entry retires
 * only once its async retain operation completes: submission is not the same as extraction.
 */
export async function flushOutbox(client: HindsightClient, state: SessionState): Promise<void> {
  if (state.outbox.length === 0) return
  const remaining: OutboxEntry[] = []
  for (const entry of state.outbox) {
    if (entry.operationID) {
      let status: OperationState
      try {
        status = await client.operationStatus(entry.operationID)
      } catch {
        // The status could not be read; resubmitting now could duplicate the write, so wait a turn.
        remaining.push(entry)
        continue
      }
      if (status === "completed") continue
      if (status === "pending" || status === "processing") {
        remaining.push(entry)
        continue
      }
      // The accepted operation died before extracting the current text: resubmit under a fresh id.
      // A pruned operation record (`not_found`) is not proof of failure — the document may already
      // hold the text — so the stored copy is checked before anything is re-extracted.
      let stored: string | undefined
      try {
        stored = (await client.getDocument(entry.documentID))?.original_text ?? undefined
      } catch {
        remaining.push(entry)
        continue
      }
      if (stored !== undefined && stored.trim() === entry.text.trim()) continue
      entry.attempts += 1
      entry.lastError = `retain operation ${status}`
      entry.operationID = undefined
      entry.submittedAt = undefined
    }
    try {
      const accepted = await client.retainDocument({
        documentID: entry.documentID,
        text: entry.text,
        tags: entry.tags,
        metadata: entry.metadata,
        replace: true,
        ...(entry.operationID ? { operationID: entry.operationID } : {}),
      })
      if (accepted.operationID) {
        entry.operationID = accepted.operationID
        entry.submittedAt = new Date().toISOString()
      }
      remaining.push(entry)
    } catch (error) {
      entry.attempts += 1
      entry.lastError = error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 200) : "unknown error"
      // Hard failures after five attempts stay in the journal and stay reportable; they are never hidden.
      remaining.push(entry)
    }
  }
  state.outbox = remaining
  boundOutbox(state)
}
