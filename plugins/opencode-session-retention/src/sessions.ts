import type { SessionView } from "./types.ts"

/** The subset of the OpenCode session API this plugin uses; `ctx.session` satisfies it. */
export interface SessionApiLike {
  list(input: { limit?: number; cursor?: string; archived?: boolean; project?: string }): Promise<{
    data?: unknown[]
    cursor?: { next?: string | null } | null
  }>
  get(input: { sessionID: string }): Promise<unknown>
  update(input: { sessionID: string; archived?: boolean }): Promise<void>
}

/**
 * Maps a session record onto the fields the policy may use. A record without a usable
 * `time.updated` returns `undefined`, so an unreadable timestamp can never become an archive.
 */
export function toView(record: unknown): SessionView | undefined {
  if (!record || typeof record !== "object") return undefined
  const value = record as Record<string, unknown>
  const time = (value.time ?? {}) as Record<string, unknown>
  const id = typeof value.id === "string" && value.id.length > 0 ? value.id : undefined
  const updatedAt = epoch(time.updated)
  if (!id || updatedAt === undefined) return undefined
  const parentID = typeof value.parentID === "string" && value.parentID.length > 0 ? value.parentID : undefined
  const archivedAt = epoch(time.archived)
  const busyAt = epoch(time.busy)
  const idleAt = epoch(time.idle)
  return {
    id,
    ...(parentID ? { parentID } : {}),
    projectID: typeof value.projectID === "string" ? value.projectID : "",
    updatedAt,
    ...(archivedAt ? { archivedAt } : {}),
    ...(busyAt ? { busyAt } : {}),
    ...(idleAt ? { idleAt } : {}),
  }
}

/** `time.busy` is the start of the latest execution; while it runs, `time.idle` still holds the previous end. */
export function isActive(view: SessionView): boolean {
  return view.busyAt !== undefined && (view.idleAt === undefined || view.busyAt > view.idleAt)
}

/** Walks every page of `session.list`; a malformed page cancels the cycle instead of shrinking it. */
export async function listSessions(
  api: SessionApiLike,
  options: { archived?: boolean; project?: string; pageSize?: number; maxPages?: number } = {},
): Promise<{ views: SessionView[]; unreadable: number; pages: number }> {
  const pageSize = options.pageSize ?? 200
  const maxPages = options.maxPages ?? 200
  const views: SessionView[] = []
  let unreadable = 0
  let pages = 0
  let cursor: string | undefined
  do {
    const page = await api.list({
      limit: pageSize,
      ...(cursor ? { cursor } : {}),
      ...(options.archived === undefined ? {} : { archived: options.archived }),
      ...(options.project ? { project: options.project } : {}),
    })
    if (!page || !Array.isArray(page.data)) throw new Error("session.list returned no data array")
    for (const record of page.data) {
      const view = toView(record)
      if (view) views.push(view)
      else unreadable += 1
    }
    const next = page.cursor?.next
    cursor = typeof next === "string" && next.length > 0 ? next : undefined
    pages += 1
  } while (cursor && pages < maxPages)
  return { views, unreadable, pages }
}

/**
 * Archives one session and verifies the result by reading it back: a successful HTTP call is not
 * proof, and there is no destructive fallback when the state cannot be confirmed.
 */
export async function archiveSession(api: SessionApiLike, id: string): Promise<{ archived: boolean; error?: string }> {
  try {
    await api.update({ sessionID: id, archived: true })
  } catch (error) {
    return { archived: false, error: message(error) }
  }
  try {
    const after = toView(await api.get({ sessionID: id }))
    if (after?.archivedAt) return { archived: true }
    return { archived: false, error: "session.get did not report an archived time" }
  } catch (error) {
    return { archived: false, error: message(error) }
  }
}

function epoch(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
}

function message(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 200) : "unknown error"
}
