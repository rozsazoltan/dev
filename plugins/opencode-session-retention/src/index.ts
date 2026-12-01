import { Plugin } from "@opencode/plugin"
import { resolveConfig, type RetentionConfig } from "./config.ts"
import { classify } from "./retention.ts"
import { Scheduler, storageLease, type KeyValueStore } from "./scheduler.ts"
import { archiveSession, isActive, listSessions, toView, type SessionApiLike } from "./sessions.ts"
import type { RetentionReport, SkipReason } from "./types.ts"

const NAMESPACE = "opencode-session-retention"
const SKIP_REASONS: SkipReason[] = ["archived", "active", "recent", "protected", "excluded-project", "subagent"]

/**
 * Archives sessions that have been idle past `archiveAfter`. Archiving is the only mutation, it goes
 * through OpenCode's own session update, and every result is verified; nothing is deleted.
 */
export default Plugin.define({
  id: "rozsazoltan.opencode-session-retention",
  async setup(ctx) {
    const { config, errors } = resolveConfig(ctx.options as Record<string, unknown> | undefined)
    if (errors.length > 0) {
      console.warn(`[${NAMESPACE}] retention disabled: ${errors.join("; ")}`)
      return
    }
    if (!config.enabled) return
    const projectID = ctx.location.project?.id
    if (!config.allProjects && !projectID) {
      console.warn(`[${NAMESPACE}] retention disabled: allProjects is off and the project has no id`)
      return
    }

    const api = ctx.session as unknown as SessionApiLike
    const runCycle = (signal: AbortSignal) => runRetention(api, config, projectID, signal)
    const scheduler = new Scheduler({
      intervalMs: config.checkIntervalMs,
      startupDelayMs: config.startupDelayMs,
      runOnStartup: config.runOnStartup,
      lease: storageLease(ctx.storage as unknown as KeyValueStore, {
        owner: `${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
        ttlMs: Math.max(60_000, config.checkIntervalMs),
      }),
      run: async (signal) => {
        const report = await runCycle(signal)
        logReport(report, config)
      },
      onError: (error) => console.warn(`[${NAMESPACE}] retention cycle failed: ${message(error)}`),
    })
    scheduler.start()
    return () => scheduler.stop()
  },
})

async function runRetention(api: SessionApiLike, config: RetentionConfig, projectID: string | undefined, signal?: AbortSignal): Promise<RetentionReport> {
  const started = Date.now()
  const listing = await listSessions(api, {
    archived: false,
    ...(config.allProjects || !projectID ? {} : { project: projectID }),
  })
  const sessions = listing.views.filter((view) => view.archivedAt === undefined)
  const { eligible, blocked } = classify({
    sessions,
    now: started,
    archiveAfterMs: config.archiveAfterMs,
    protectedIds: config.protectedSessionIds,
    excludedProjectIds: config.excludedProjectIds,
    includeSubagents: config.includeSubagents,
  })

  const skipped = Object.fromEntries(SKIP_REASONS.map((reason) => [reason, 0])) as Record<SkipReason, number>
  for (const reason of blocked.values()) skipped[reason] += 1

  let archived = 0
  let failed = 0
  let recheckSkipped = 0
  if (!config.dryRun) {
    for (const view of eligible) {
      // Disposal stops the cycle between sessions, never in the middle of one archive.
      if (signal?.aborted) break
      // The list is a snapshot; the state is re-read immediately before the only mutation.
      const fresh = await readSession(api, view.id)
      if (!fresh || fresh.archivedAt !== undefined || isActive(fresh) || Date.now() - fresh.updatedAt < config.archiveAfterMs) {
        recheckSkipped += 1
        continue
      }
      const result = await archiveSession(api, view.id)
      if (result.archived) archived += 1
      else {
        failed += 1
        if (config.debug) console.warn(`[${NAMESPACE}] could not archive ${view.id}: ${result.error ?? "unknown error"}`)
      }
    }
  }

  return {
    scanned: sessions.length,
    unreadable: listing.unreadable,
    eligible: eligible.length,
    archived,
    failed,
    recheckSkipped,
    skipped,
    durationMs: Date.now() - started,
    dryRun: config.dryRun,
  }
}

async function readSession(api: SessionApiLike, id: string) {
  try {
    return toView(await api.get({ sessionID: id }))
  } catch {
    return undefined
  }
}

function logReport(report: RetentionReport, config: RetentionConfig): void {
  const skippedTotal = SKIP_REASONS.reduce((sum, reason) => sum + report.skipped[reason], 0) + report.recheckSkipped
  console.log(
    `[${NAMESPACE}] ${report.dryRun ? "dry run " : ""}retention cycle: scanned ${report.scanned}` +
      `${report.unreadable ? ` (${report.unreadable} unreadable skipped)` : ""}, eligible ${report.eligible}, ` +
      `archived ${report.archived}, failed ${report.failed}, skipped ${skippedTotal}, duration ${report.durationMs}ms`,
  )
  if (config.debug) {
    console.log(`[${NAMESPACE}] skipped by reason: ${SKIP_REASONS.map((reason) => `${reason}=${report.skipped[reason]}`).join(", ")}; recheck=${report.recheckSkipped}`)
  }
}

function message(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 200) : "unknown error"
}

export const _internal = { classify, toView }
