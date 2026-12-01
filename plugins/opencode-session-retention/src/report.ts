import type { RetentionReport, SkipReason } from "./types.ts"

export const SKIP_REASONS: SkipReason[] = ["archived", "active", "recent", "protected", "excluded-project", "subagent"]

export function skippedTotal(report: RetentionReport): number {
  return SKIP_REASONS.reduce((sum, reason) => sum + report.skipped[reason], 0) + report.recheckSkipped
}

/** One human-readable block; the same text goes to the host log and the `session_retention` tool. */
export function formatReport(report: RetentionReport): string {
  return (
    `${report.dryRun ? "dry run " : ""}retention cycle: scanned ${report.scanned}` +
    `${report.unreadable ? ` (${report.unreadable} unreadable skipped)` : ""}, eligible ${report.eligible}, ` +
    `archived ${report.archived}, failed ${report.failed}, skipped ${skippedTotal(report)}, ` +
    `duration ${report.durationMs}ms\n` +
    `skipped by reason: ${SKIP_REASONS.map((reason) => `${reason}=${report.skipped[reason]}`).join(", ")}; recheck=${report.recheckSkipped}`
  )
}
