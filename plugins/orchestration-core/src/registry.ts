import type { HindsightClient } from "./hindsight.ts"
import { boundOutbox, type StateStore, type SessionState } from "./state.ts"
import type { DocumentSummary, Requirement, RequestRecord, RequestStatus, StatusEvent } from "./types.ts"
import { REQUEST_STATUSES } from "./types.ts"

export const REGISTRY_TAG = "type:user-prompt"
export const REGISTRY_SCOPE_TAG = "orchestration:registry"
const TERMINAL: ReadonlySet<RequestStatus> = new Set(["completed", "cancelled", "superseded", "not_applicable"])

const SECRET_PATTERNS: Array<{ kind: string; pattern: RegExp }> = [
  { kind: "private-key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { kind: "github-token", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { kind: "github-token", pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { kind: "aws-key", pattern: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: "slack-token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { kind: "api-key", pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { kind: "bearer-token", pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi },
  { kind: "credential", pattern: /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["']?[^\s"',;]{6,}/gi },
]

/** Removes obvious secrets before a prompt leaves the process; the redaction kinds are recorded. */
export function redact(text: string): { text: string; redactions: string[] } {
  let output = text
  const kinds = new Set<string>()
  for (const { kind, pattern } of SECRET_PATTERNS) {
    output = output.replace(pattern, () => {
      kinds.add(kind)
      return `[REDACTED:${kind}]`
    })
  }
  return { text: output, redactions: [...kinds].sort() }
}

/** Our own synthetic injections must never be registered as user prompts. */
export function isSyntheticPrompt(text: string, metadata?: Record<string, unknown>): boolean {
  if (metadata?.synthetic === true || metadata?.orchestration === "synthetic") return true
  return /^(?:\[Hindsight memory\]|Context budget:|Orchestration (?:notice|status):)/.test(text.trimStart())
}

export function documentID(sessionID: string, messageID: string): string {
  return `user-prompt:${safePart(sessionID)}:${safePart(messageID)}`
}

function safePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 120) || "unknown"
}

export function requirementStatus(requirements: Requirement[]): RequestStatus {
  if (requirements.length === 0) return "pending"
  const statuses = requirements.map((requirement) => requirement.status)
  if (statuses.every((status) => status === "completed")) return "completed"
  if (statuses.every((status) => status === "cancelled")) return "cancelled"
  if (statuses.every((status) => status === "not_applicable")) return "not_applicable"
  if (statuses.some((status) => status === "failed")) return "failed"
  if (statuses.some((status) => status === "blocked")) return "blocked"
  if (statuses.some((status) => status === "awaiting_verification")) return "awaiting_verification"
  if (statuses.some((status) => status === "in_progress")) return "in_progress"
  if (statuses.some((status) => status === "completed")) return "partially_completed"
  return "pending"
}

export interface TransitionInput {
  status?: RequestStatus
  note: string
  evidence?: string[]
  replacementID?: string
  userWithdrawal?: boolean
  reopen?: boolean
}

export type TransitionArgs = TransitionInput & {
  requirements?: Array<{ id: string; text?: string; status?: RequestStatus; note?: string; evidence?: string[] }>
}

/** Enforces the brief's transition rules instead of trusting a caller's status string. */
export function assertTransition(from: RequestStatus, input: TransitionInput & { status: RequestStatus }): void {
  if (!REQUEST_STATUSES.includes(input.status)) throw new Error(`Unknown request status: ${input.status}`)
  if (!input.note.trim()) throw new Error("Every status transition needs a rationale note.")
  if (TERMINAL.has(from) && !input.reopen && input.status !== from) {
    throw new Error(`Request is ${from}; reopening requires reopen=true and a rationale.`)
  }
  const needsEvidence = ["completed", "partially_completed", "blocked", "failed", "not_applicable"]
  if (needsEvidence.includes(input.status) && !(input.evidence ?? []).length) {
    throw new Error(`Status ${input.status} requires requirement-level evidence.`)
  }
  if (input.status === "cancelled" && input.userWithdrawal !== true) {
    throw new Error("Cancellation requires explicit user withdrawal.")
  }
  if (input.status === "superseded" && !input.replacementID) {
    throw new Error("Supersession requires the replacing request ID.")
  }
}

export function parseRecord(id: string, text: string | null | undefined): RequestRecord {
  if (!text) throw new Error(`Registry document ${id} has no original text.`)
  const value = JSON.parse(text) as RequestRecord
  if (!value || value.type !== "user-prompt" || value.id !== id || !Array.isArray(value.requirements)) {
    throw new Error(`Registry document ${id} is not a valid user-prompt record.`)
  }
  return value
}

export function tagsFor(record: RequestRecord): string[] {
  return [REGISTRY_TAG, REGISTRY_SCOPE_TAG, `status:${record.status}`]
}

export function metadataFor(record: RequestRecord): Record<string, string> {
  return {
    type: "user-prompt",
    request_id: record.id,
    session_id: record.sessionID,
    message_id: record.messageID,
    status: record.status,
    updated_at: record.updatedAt,
  }
}

export class Registry {
  readonly #client: HindsightClient
  readonly #state: StateStore
  readonly #project: string
  readonly #maxPromptChars: number
  readonly #locks: Map<string, Promise<unknown>>
  /** Last record written per request, so reads see it before Hindsight materialises the document. */
  readonly #recent: Map<string, string>

  constructor(
    client: HindsightClient,
    state: StateStore,
    project: string,
    maxPromptChars = 16_000,
    shared?: { locks: Map<string, Promise<unknown>>; recent: Map<string, string> },
  ) {
    this.#client = client
    this.#state = state
    this.#project = project
    this.#maxPromptChars = maxPromptChars
    this.#locks = shared?.locks ?? new Map()
    this.#recent = shared?.recent ?? new Map()
  }

  /** Bound to one tool call's abort signal; locks and the local copy stay shared with the parent. */
  withSignal(signal?: AbortSignal): Registry {
    return new Registry(this.#client.withSignal(signal), this.#state, this.#project, this.#maxPromptChars, {
      locks: this.#locks,
      recent: this.#recent,
    })
  }

  /**
   * Records the prompt before execution. The captured marker and the journal entry are written in one
   * state update, so an interrupted call cannot leave a prompt marked as captured but never queued.
   * Text above maxPromptChars is cut, redacted before the cut so a secret is never half-stored.
   */
  async capture(input: {
    sessionID: string
    messageID: string
    text: string
    metadata?: Record<string, unknown>
    createdAt?: string
  }): Promise<{ id: string; duplicate: boolean }> {
    const id = documentID(input.sessionID, input.messageID)
    const clean = redact(input.text)
    const prompt =
      clean.text.length > this.#maxPromptChars
        ? `${clean.text.slice(0, this.#maxPromptChars)}\n\n[prompt truncated at ${this.#maxPromptChars} characters]`
        : clean.text
    const at = input.createdAt ?? new Date().toISOString()
    const record: RequestRecord = {
      id,
      version: 1,
      type: "user-prompt",
      sessionID: input.sessionID,
      messageID: input.messageID,
      project: this.#project,
      bank: this.#client.bank,
      createdAt: at,
      updatedAt: at,
      prompt,
      redactions: clean.redactions,
      status: "pending",
      requirements: [{ id: "r1", text: prompt, status: "pending", history: [{ at, status: "pending", note: "Captured before execution" }] }],
      relatedIDs: [],
      history: [{ at, status: "pending", note: "Captured before execution" }],
    }
    const text = JSON.stringify(record, null, 2)
    const duplicate = await this.#state.update(input.sessionID, (state) => {
      if (state.captured[input.messageID]) return true
      state.captured[input.messageID] = id
      this.#journal(state, record, text)
      return false
    })
    if (duplicate) return { id, duplicate: true }
    this.#remember(id, text)
    await this.#submit(input.sessionID, record, text)
    return { id, duplicate: false }
  }

  /**
   * Reads the stored record. The server copy wins once it exists, so another process' update is not
   * masked; the local copy answers only while a first write is still unmaterialised.
   */
  async get(id: string): Promise<RequestRecord> {
    const document = await this.#client.getDocument(id)
    if (document?.original_text) return parseRecord(id, document.original_text)
    const cached = this.#recent.get(id)
    if (!cached) throw new Error(`Registry document ${id} is not stored yet.`)
    return parseRecord(id, cached)
  }

  /**
   * While a retain is still pending, the journal entry is newer than the stored document, so a state
   * change must build on it; reading the server copy would overwrite the unsynchronized change.
   */
  async #load(sessionID: string, id: string): Promise<RequestRecord> {
    const pending = await this.#state.update(sessionID, (state) => state.outbox.find((entry) => entry.documentID === id)?.text)
    return pending ? parseRecord(id, pending) : this.get(id)
  }

  async list(input: { status?: RequestStatus; limit?: number; offset?: number } = {}): Promise<{ records: RequestRecord[]; unreadable: number; total?: number }> {
    const limit = input.limit ?? 50
    const page = await this.#client.listDocuments({ tags: [REGISTRY_TAG], limit, offset: input.offset ?? 0 })
    const summaries = (page.items ?? []).filter((summary) => summary.id)
    // The list route omits the record text, so details are fetched concurrently instead of in series.
    const documents = await Promise.all(summaries.map((summary) => this.#client.getDocument(summary.id).catch(() => undefined)))
    const records: RequestRecord[] = []
    let unreadable = 0
    const seen = new Set<string>()
    summaries.forEach((summary, index) => {
      try {
        const record = parseRecord(summary.id, documents[index]?.original_text)
        if (!input.status || record.status === input.status) records.push(record)
        seen.add(summary.id)
      } catch {
        unreadable += 1
      }
    })
    // Records retained here but not yet materialised are served from the local copy.
    for (const [id, text] of this.#recent) {
      if (seen.has(id)) continue
      try {
        const record = parseRecord(id, text)
        if (!input.status || record.status === input.status) records.push(record)
      } catch {
        unreadable += 1
      }
    }
    records.sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    // Local records are added on top of the server page, so the caller's limit still holds.
    return { records: records.slice(0, limit), unreadable, total: page.total }
  }

  /**
   * Serialises the whole read-modify-write per request ID, so two transitions of the same record
   * cannot both start from one base and overwrite each other. The per-session journal queue does not
   * cover this: different sessions may update the same record. A concurrent writer in another process
   * is still last-write-wins, because Hindsight has no conditional write.
   */
  async #exclusive<T>(id: string, work: () => Promise<T>): Promise<T> {
    const previous = this.#locks.get(id) ?? Promise.resolve()
    const next = previous.then(work, work)
    this.#locks.set(id, next.catch(() => undefined))
    return next
  }

  async transition(sessionID: string, id: string, input: TransitionArgs): Promise<RequestRecord> {
    return this.#exclusive(id, () => this.#applyTransition(sessionID, id, input))
  }

  async #applyTransition(sessionID: string, id: string, input: TransitionArgs): Promise<RequestRecord> {
    const record = await this.#load(sessionID, id)
    const at = new Date().toISOString()
    // The caller's consent and supersession controls apply to a requirement patch as well, otherwise a
    // requirement could never be cancelled, superseded or reopened.
    const callerControls = {
      ...(input.userWithdrawal ? { userWithdrawal: true } : {}),
      ...(input.replacementID ? { replacementID: input.replacementID } : {}),
      ...(input.reopen ? { reopen: true } : {}),
    }
    if (input.requirements?.length) {
      for (const patch of input.requirements) {
        const requirement = record.requirements.find((item) => item.id === patch.id)
        if (!requirement) {
          if (!patch.text?.trim()) throw new Error(`New requirement ${patch.id} needs text.`)
          const status = patch.status ?? "pending"
          const note = patch.note ?? input.note
          const evidence = patch.evidence ?? input.evidence
          // No previous state exists, so the policy runs from the neutral `pending` start.
          assertTransition("pending", { status, note, ...(evidence ? { evidence } : {}), ...callerControls })
          record.requirements.push({ id: patch.id, text: patch.text, status, history: [{ at, status, note, ...(evidence ? { evidence } : {}) }] })
          continue
        }
        if (patch.text) requirement.text = patch.text
        if (patch.status && patch.status !== requirement.status) {
          const note = patch.note ?? input.note
          const evidence = patch.evidence ?? input.evidence
          assertTransition(requirement.status, { status: patch.status, note, ...(evidence ? { evidence } : {}), ...callerControls })
          const event: StatusEvent = { at, status: patch.status, note, ...(evidence ? { evidence } : {}) }
          requirement.status = patch.status
          requirement.history.push(event)
        }
      }
    }
    const derived = requirementStatus(record.requirements)
    const target = input.status ?? derived
    // The aggregate cannot express every ending, but it must never be overridden into a success.
    if ((target === "completed" || target === "not_applicable") && derived !== target) {
      throw new Error(`Request cannot be ${target.replace("_", " ")} while its requirements are ${derived}; update the requirements first.`)
    }
    if (target !== record.status) {
      assertTransition(record.status, { ...input, status: target })
      record.status = target
      record.history.push({ at, status: target, note: input.note, ...(input.evidence ? { evidence: input.evidence } : {}) })
    }
    if (input.replacementID && !record.relatedIDs.includes(input.replacementID)) record.relatedIDs.push(input.replacementID)
    record.updatedAt = at
    await this.#persist(sessionID, record)
    return record
  }

  /**
   * Writes the authoritative document. The journal entry is written before the network call and kept
   * until the accepted retain operation completes, so an interrupted or slow extraction stays
   * retryable. Unchanged text keeps the same operation id, so a resubmit cannot duplicate the write;
   * changed text takes a new one, because the server supersedes the older pending retain.
   */
  async #persist(sessionID: string, record: RequestRecord): Promise<void> {
    const text = JSON.stringify(record, null, 2)
    const operationID = await this.#state.update(sessionID, (state) => this.#journal(state, record, text))
    this.#remember(record.id, text)
    await this.#submit(sessionID, record, text, operationID)
  }

  /** Adds or refreshes the journal entry and returns the operation id it already holds. */
  #journal(state: SessionState, record: RequestRecord, text: string): string | undefined {
    const tags = tagsFor(record)
    const metadata = metadataFor(record)
    const existing = state.outbox.find((entry) => entry.documentID === record.id)
    if (!existing) {
      state.outbox.push({
        id: `outbox-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        kind: "retain",
        documentID: record.id,
        text,
        tags,
        metadata,
        attempts: 0,
        createdAt: new Date().toISOString(),
      })
    } else {
      if (existing.text !== text) {
        existing.operationID = undefined
        existing.submittedAt = undefined
      }
      existing.text = text
      existing.tags = tags
      existing.metadata = metadata
    }
    state.lastRequestID = record.id
    boundOutbox(state)
    return state.outbox.find((entry) => entry.documentID === record.id)?.operationID
  }

  async #submit(sessionID: string, record: RequestRecord, text: string, operationID?: string): Promise<void> {
    try {
      const accepted = await this.#client.retainDocument({
        documentID: record.id,
        text,
        tags: tagsFor(record),
        metadata: metadataFor(record),
        replace: true,
        ...(operationID ? { operationID } : {}),
      })
      await this.#state.update(sessionID, (state) => {
        const entry = state.outbox.find((item) => item.documentID === record.id)
        // A newer text may have replaced the entry while this call was in flight; do not bind it.
        if (!entry || entry.text !== text) return
        if (!accepted.operationID) {
          // Synchronous or unspecified outcome: nothing left to poll.
          state.outbox = state.outbox.filter((item) => item.documentID !== record.id)
          return
        }
        entry.operationID = accepted.operationID
        entry.submittedAt = new Date().toISOString()
      })
    } catch (error) {
      const message = error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 200) : "unknown error"
      await this.#state.update(sessionID, (state) => {
        const entry = state.outbox.find((item) => item.documentID === record.id)
        if (entry) {
          entry.attempts += 1
          entry.lastError = message
        }
      })
    }
  }

  /** Bounded so a long session cannot grow the local copy without limit. */
  #remember(id: string, text: string): void {
    this.#recent.delete(id)
    this.#recent.set(id, text)
    if (this.#recent.size > 200) {
      const oldest = this.#recent.keys().next()
      if (!oldest.done) this.#recent.delete(oldest.value)
    }
  }
}

export function pendingCount(state: SessionState): number {
  return state.outbox.length
}
