import { Plugin } from "@opencode/plugin"
import { resolveConfig, type RetentionConfig } from "./config.ts"
import { classify } from "./retention.ts"
import { formatReport, SKIP_REASONS } from "./report.ts"
import { Scheduler, storageLease, type KeyValueStore } from "./scheduler.ts"
import { archiveSession, isActive, listSessions, toView, type SessionApiLike } from "./sessions.ts"
import { createRetentionTool, type TimedError, type TimedReport } from "./tool.ts"
import type { RetentionReport, SkipReason } from "./types.ts"

const NAMESPACE = "opencode-session-retention"
const LAST_REPORT_KEY = "opencode-session-retention.last-report"
const LAST_ERROR_KEY = "opencode-session-retention.last-error"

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
    const storage = ctx.storage as unknown as KeyValueStore
    const remember = async (key: string, value: unknown): Promise<void> => {
      try {
        await storage.set(key, value)
      } catch {
        // The host log still carries the outcome; a storage failure must not stop the cycle.
      }
    }
    const read = async <T>(key: string): Promise<T | undefined> => {
      try {
        return (await storage.get(key)) as T | undefined
      } catch {
        return undefined
      }
    }
    /** A manual run sets the override once; the cycle consumes it before it archives anything. */
    let nextDryRun: boolean | undefined
    let lastCycle: RetentionReport | undefined
    const executeCycle = async (signal: AbortSignal, dryRun: boolean): Promise<RetentionReport> => {
      const report = await runRetention(api, config, projectID, signal, dryRun)
      lastCycle = report
      logReport(report, config)
      await remember(LAST_REPORT_KEY, { at: new Date().toISOString(), report } satisfies TimedReport)
      return report
    }
    const scheduler = new Scheduler({
      intervalMs: config.checkIntervalMs,
      startupDelayMs: config.startupDelayMs,
      runOnStartup: config.runOnStartup,
      lease: storageLease(ctx.storage as unknown as KeyValueStore, {
        owner: `${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
        ttlMs: Math.max(60_000, config.checkIntervalMs),
      }),
      run: async (signal) => {
        const dryRun = nextDryRun ?? config.dryRun
        nextDryRun = undefined
        await executeCycle(signal, dryRun)
      },
      onError: (error) => {
        const text = message(error)
        console.warn(`[${NAMESPACE}] retention cycle failed: ${text}`)
        void remember(LAST_ERROR_KEY, { at: new Date().toISOString(), error: text } satisfies TimedError)
      },
    })
    scheduler.start()
    await ctx.tool.transform((editor) => {
      editor.add(
        createRetentionTool({
          archiveAfterMs: config.archiveAfterMs,
          checkIntervalMs: config.checkIntervalMs,
          dryRun: config.dryRun,
          allProjects: config.allProjects,
          lastReport: () => read<TimedReport>(LAST_REPORT_KEY),
          lastError: () => read<TimedError>(LAST_ERROR_KEY),
          run: async (dryRun) => {
            nextDryRun = dryRun
            lastCycle = undefined
            const ran = await scheduler.trigger()
            if (!ran) {
              nextDryRun = undefined
              return undefined
            }
            return lastCycle
          },
        }),
      )
    })
    return () => scheduler.stop()
  },
})

async function runRetention(
  api: SessionApiLike,
  config: RetentionConfig,
  projectID: string | undefined,
  signal?: AbortSignal,
  dryRun = config.dryRun,
): Promise<RetentionReport> {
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
  if (!dryRun) {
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
    dryRun,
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
  const [summary, reasons] = formatReport(report).split("\n")
  console.log(`[${NAMESPACE}] ${summary}`)
  if (config.debug) console.log(`[${NAMESPACE}] ${reasons}`)
}

function message(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 200) : "unknown error"
}

export const _internal = { classify, toView }
