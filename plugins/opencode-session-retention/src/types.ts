/** Records shared by the session adapter, the retention policy and the scheduler. */

/** One session as this plugin sees it: the fields the policy is allowed to rely on. */
export interface SessionView {
  id: string
  parentID?: string
  projectID: string
  /** `session.time.updated` in epoch milliseconds; the only inactivity source. */
  updatedAt: number
  archivedAt?: number
  busyAt?: number
  idleAt?: number
}

export type SkipReason = "archived" | "active" | "recent" | "protected" | "excluded-project" | "subagent"

export interface RetentionReport {
  scanned: number
  unreadable: number
  eligible: number
  archived: number
  failed: number
  recheckSkipped: number
  skipped: Record<SkipReason, number>
  durationMs: number
  dryRun: boolean
}
