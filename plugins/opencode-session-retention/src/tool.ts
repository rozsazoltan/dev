import { formatDuration } from "./duration.ts"
import { formatReport } from "./report.ts"
import type { RetentionReport } from "./types.ts"

export interface TimedReport {
  at: string
  report: RetentionReport
}

export interface TimedError {
  at: string
  error: string
}

export interface RetentionToolDeps {
  archiveAfterMs: number
  checkIntervalMs: number
  dryRun: boolean
  allProjects: boolean
  lastReport: () => Promise<TimedReport | undefined>
  lastError: () => Promise<TimedError | undefined>
  /** `undefined` means another cycle was already running. */
  run: (dryRun: boolean) => Promise<RetentionReport | undefined>
}

/**
 * The scheduled cycle reports into the host log, which a session never sees. This tool makes the
 * policy visible and lets an operator run the same cycle on demand — a dry run unless asked otherwise.
 */
export function createRetentionTool(deps: RetentionToolDeps) {
  return {
    name: "session_retention",
    options: { codemode: false },
    description: "Report the last session retention cycle, or run one now (a dry run unless dryRun is false).",
    input: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["status", "run"], description: "status reads the last cycle; run starts one" },
        dryRun: { type: "boolean", description: "For run: report candidates without archiving; defaults to true" },
      },
      required: ["action"],
      additionalProperties: false,
    },
    async execute(input: unknown) {
      const action = (input as { action?: unknown } | null)?.action
      if (action === "run") {
        const dryRun = (input as { dryRun?: unknown } | null)?.dryRun !== false
        const report = await deps.run(dryRun)
        if (!report) return { content: "A retention cycle is already running." }
        return { content: formatReport(report) }
      }
      if (action !== "status") return { content: "action must be status or run." }
      const [last, failure] = await Promise.all([deps.lastReport(), deps.lastError()])
      return {
        content: [
          `config: archive after ${formatDuration(deps.archiveAfterMs)}, every ${formatDuration(deps.checkIntervalMs)}, ` +
            `dry run: ${deps.dryRun ? "yes" : "no"}, all projects: ${deps.allProjects ? "yes" : "no"}`,
          last ? `last cycle: ${last.at}\n${formatReport(last.report)}` : "last cycle: none recorded in this storage",
          ...(failure ? [`last error: ${failure.at} ${failure.error}`] : []),
        ].join("\n"),
      }
    },
  }
}
