# opencode-session-retention

OpenCode V2 plugin that archives sessions that have been idle for longer than a configured window.
Archiving uses OpenCode's own session update, is reversible from the session list, and never deletes a
session, a message or a tool output.

Wire it into `opencode.json`:

```json
{
  "plugins": [
    {
      "package": "github:rozsazoltan/dev#main::path:plugins/opencode-session-retention",
      "options": {
        "enabled": true,
        "archiveAfter": "3d",
        "checkInterval": "24h",
        "runOnStartup": true,
        "startupDelayMs": 10000,
        "allProjects": true,
        "includeSubagents": true,
        "protectedSessionIds": [],
        "excludedProjectIds": [],
        "dryRun": true,
        "debug": false
      }
    }
  ]
}
```

Start with `dryRun: true`: the first cycle reports what it would archive and changes nothing.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Master switch |
| `archiveAfter` | `"3d"` | Inactivity window; `ms`, `s`, `m`, `h`, `d`, `w` suffixes, or a number of milliseconds |
| `checkInterval` | `"24h"` | Time between cycles; at least `1m`, at most `7d`. One startup cycle plus one per day covers a host that runs for days |
| `runOnStartup` | `true` | Run one cycle after the plugin loads |
| `startupDelayMs` | `10000` | Delay before that first cycle, `0`–`600000` |
| `allProjects` | `true` | `false` limits cycles to the project that loaded the plugin |
| `includeSubagents` | `true` | `false` keeps every subagent session, and its lineage, unarchived |
| `protectedSessionIds` | `[]` | Sessions that must never be archived, along with their lineage |
| `excludedProjectIds` | `[]` | Projects whose sessions are skipped |
| `dryRun` | `false` | Report only; no session is modified |
| `debug` | `false` | Per-reason counts and per-session archive failures |

An unreadable option disables retention and logs why. Nothing falls back to a different window.

## Retention policy

A session becomes eligible when **all** of these hold:

- `session.time.updated` is at least `archiveAfter` old (the boundary itself is eligible),
- `time.archived` is absent,
- it is not running: `time.busy` is absent, or `time.idle` is later than it,
- it is not excluded by project or explicit id,
- its lineage is quiet: no ancestor or descendant is running, recently updated, explicitly protected,
  or reachable through a missing parent reference.

A missing or unusable `time.updated` makes the session unreadable, and unreadable sessions are never
archived. When an entire idle lineage is eligible, descendants are archived before their ancestors.

## How a cycle runs

1. List the sessions page by page (`session.list`, `archived: false`).
2. Classify them with the policy above.
3. Re-read each candidate with `session.get` immediately before touching it.
4. Archive with `session.update({ archived: true })`.
5. Verify by reading the session again; only an `archived` time counts as success.
6. Log one summary line: scanned, eligible, archived, failed, skipped, duration.

Cycles never overlap. A storage lease (`ctx.storage`) keeps two plugin instances from running at the
same time, and a stopped plugin aborts the cycle between sessions.

## Reading and triggering a cycle

Plugin log output does not reach `opencode.log`, so the plugin ships a tool:

- `session_retention({ action: "status" })` — the configuration, the last cycle (stored in
  `ctx.storage`), and the last error if one was recorded.
- `session_retention({ action: "run", dryRun: true })` — runs the same cycle now and returns its
  report. `dryRun` defaults to `true`; pass `false` to archive for real. A manual run shares the
  scheduler's single-flight lock and the storage lease, so it cannot overlap a scheduled cycle.

## Failure behaviour

- Listing or activity detection fails: the cycle is cancelled, nothing is archived.
- A single archive fails: it is reported and the cycle continues with the next verified candidate.
- Archive verification fails: the failure is reported; there is no destructive fallback.
- The plugin is disposed: timers are cleared and the running cycle is aborted.

## Verification

From the repository root:

```bash
pnpm install
pnpm --filter @rozsazoltan/opencode-session-retention typecheck
pnpm --filter @rozsazoltan/opencode-session-retention test
```

34 tests cover duration parsing, option validation, the exact inactivity boundary, UTC-independent
arithmetic, active-session and hierarchy protection, orphan handling, idle-hierarchy ordering,
pagination, archive verification, lease exclusivity, scheduler lifecycle, report formatting and the
tool's status/run/dry-run behaviour.

## Limitations

- Not exercised against a live OpenCode host in this change; the API shapes are taken from the
  installed `@opencode/plugin` 2.2.7 typings (`session.list`/`get`/`update`, `time.updated`,
  `time.busy`, `time.idle`, `time.archived`).
- Pending user input and permission requests are not inspected; protection relies on the session being
  busy or recently updated. A session that stays busy forever is never archived.
- The lease coordinates plugin instances that share one storage; separate hosts with their own storage
  are not coordinated. Run automatic retention from one host only.
- Only `session.update` is used. There is no unarchive command, no deletion path and no direct database
  access.
- The scheduled cycle's report lives in the host log and in `ctx.storage`; the tool is the only place a
  session can read it.
