import type { SessionView, SkipReason } from "./types.ts"
import { isActive } from "./sessions.ts"

export interface ClassificationInput {
  sessions: readonly SessionView[]
  /** Cutoff clock in epoch milliseconds; all comparisons are plain arithmetic, never local time. */
  now: number
  archiveAfterMs: number
  protectedIds?: readonly string[]
  excludedProjectIds?: readonly string[]
  includeSubagents?: boolean
}

export interface Classification {
  /** Archive order: descendants before their ancestors. */
  eligible: SessionView[]
  blocked: Map<string, SkipReason>
}

/**
 * Decides which sessions may be archived. Protection is derived from the hierarchy, not from a
 * switch: an active, recently updated or explicitly protected session protects its whole lineage,
 * and an inconsistent parent reference protects its child instead of orphaning it.
 */
export function classify(input: ClassificationInput): Classification {
  const { sessions, now, archiveAfterMs } = input
  const protectedIds = new Set(input.protectedIds ?? [])
  const excludedProjectIds = new Set(input.excludedProjectIds ?? [])
  const includeSubagents = input.includeSubagents !== false
  const byId = new Map(sessions.map((session) => [session.id, session]))

  const recent = (session: SessionView): boolean => now - session.updatedAt < archiveAfterMs
  const orphan = (session: SessionView): boolean => session.parentID !== undefined && !byId.has(session.parentID)

  // Everything that must not be archived and everything it touches.
  const anchors = new Set<string>()
  for (const session of sessions) {
    if (session.archivedAt !== undefined) continue
    if (isActive(session) || recent(session) || protectedIds.has(session.id) || orphan(session)) anchors.add(session.id)
  }

  const blocked = new Set(anchors)
  let changed = true
  while (changed) {
    changed = false
    for (const session of sessions) {
      if (blocked.has(session.id)) continue
      // A blocked ancestor protects its descendants.
      if (ancestors(session, byId).some((id) => blocked.has(id))) {
        blocked.add(session.id)
        changed = true
      }
    }
    for (const id of [...blocked]) {
      const session = byId.get(id)
      if (!session) continue
      for (const ancestor of ancestors(session, byId)) {
        if (!blocked.has(ancestor)) {
          blocked.add(ancestor)
          changed = true
        }
      }
    }
  }

  const blockedReasons = new Map<string, SkipReason>()
  const eligible: SessionView[] = []
  for (const session of sessions) {
    if (session.archivedAt !== undefined) blockedReasons.set(session.id, "archived")
    else if (!includeSubagents && session.parentID !== undefined) blockedReasons.set(session.id, "subagent")
    else if (session.projectID && excludedProjectIds.has(session.projectID)) blockedReasons.set(session.id, "excluded-project")
    else if (blocked.has(session.id)) {
      const reason: SkipReason = isActive(session) ? "active" : recent(session) ? "recent" : "protected"
      blockedReasons.set(session.id, reason)
    } else eligible.push(session)
  }

  eligible.sort((left, right) => depth(right, byId) - depth(left, byId) || left.updatedAt - right.updatedAt)
  return { eligible, blocked: blockedReasons }
}

function ancestors(session: SessionView, byId: Map<string, SessionView>): string[] {
  const chain: string[] = []
  let current = session.parentID
  const seen = new Set<string>([session.id])
  while (current && byId.has(current) && !seen.has(current)) {
    chain.push(current)
    seen.add(current)
    current = byId.get(current)?.parentID
  }
  return chain
}

function depth(session: SessionView, byId: Map<string, SessionView>): number {
  return ancestors(session, byId).length
}
