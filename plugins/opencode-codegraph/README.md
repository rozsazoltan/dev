# @rozsazoltan/opencode-codegraph

OpenCode V2 plugin that keeps **one CodeGraph index per Git worktree** and registers the CodeGraph
MCP server pointed at it.

Without it, a worktree under `<repo>/.worktrees/<name>` walks up to the repository root and answers
from the wrong index, or a missing index silently degrades to plain file tools. The plugin checks the
index that belongs to the directory, initializes it when it is missing, and keeps the MCP entry in
step with the worktree that is open.

## Install

```jsonc
{
  "plugins": [
    {
      "package": "github:rozsazoltan/dev#main::path:plugins/opencode-codegraph",
      "options": {
        "command": ["mise", "exec", "--", "npx", "-y", "@colbymchenry/codegraph"],
        "autoInit": true,
        "worktreeIsolation": true,
        "localOnly": true,
        "verifyBeforeToolCall": true,
        "failOpen": true,
        "debug": false
      }
    }
  ]
}
```

A global `mcp.codegraph` entry is not needed: the plugin manages it. If one already exists, its
command is preserved and only `cwd` and `disabled` are corrected.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `command` | `["npx", "-y", "@colbymchenry/codegraph"]` | Command prefix for the CLI; `init`/`serve --mcp` are appended. A package-runner prefix is rewritten to the bundled CLI |
| `serverName` | `codegraph` | MCP entry name; tools appear as `<serverName>_<tool>` |
| `toolPrefix` | `codegraph` | Tool-name prefix the verification hook reacts to |
| `autoInit` | `true` | Initialize a missing index |
| `worktreeIsolation` | `true` | Prepare every worktree the runtime reports |
| `localOnly` | `true` | Pass `--local-only`, so the index stays out of version control |
| `verifyBeforeToolCall` | `true` | Re-check the index before a CodeGraph tool call |
| `initTimeoutMs` | `600000` | Hard limit for one `codegraph init` (1 s – 1 h) |
| `statusTtlMs` | `30000` | Reuse a positive index check for this long |
| `failOpen` | `true` | Let other work continue when indexing fails |
| `debug` | `false` | Log index and MCP decisions |

## Behaviour

1. **Setup** — resolves the project root (`location.project.canonical`), starts `codegraph init`
   when the database is missing, and writes the MCP entry with `cwd` set to that root.
2. **Worktrees** — `worktree.updated` carries no path, so the plugin re-lists the project's
   worktrees through `ctx.worktree.list` and prepares each one.
3. **Tool calls** — a tool whose name starts with `toolPrefix` waits for the same single-flight
   initialization before it runs. Failures are thrown when `failOpen` is off, and only logged
   otherwise.

Every directory has at most one initialization in flight, and a present index is never rebuilt.

## Where the index lives

| Situation | Directory |
| --- | --- |
| Any project, no override | `<root>/.codegraph` |
| `CODEGRAPH_DIR` set | that name, unchanged |
| Windows drive opened from WSL (`/mnt/c/...`, `C:\...`) | `.codegraph` when it already exists, otherwise `.codegraph-wsl` |

The WSL rule mirrors CodeGraph's own: Windows CodeGraph opens `.codegraph` in the same tree, and
SQLite locking does not survive the 9p/DrvFs bridge, so WSL gets a private index.

## Verification

- `npm run typecheck` clean.
- `npm test` 25/25: configuration defaults and validation, data-directory rules (including both WSL
  branches), initialization (single-flight, failure, timeout, `autoInit` off), and MCP entry
  create/update/disable behaviour.

## Windows console windows

The plugin spawns its own `codegraph init` with `windowsHide`, so init never opens a console window.
The MCP server itself is spawned by OpenCode from the registered entry; if the host does not hide it,
each project directory can still show one window per connection. With the plugin registering the entry,
the manual `mcp.servers.codegraph` block in the global configuration is redundant and should be removed
to avoid a second, unmanaged launch.

The plugin also rewrites the entry's command to the configured one on every load. A leftover wrapper
(`npx -y @colbymchenry/codegraph`, a shell script or `mise exec --`) therefore cannot survive: it was
re-spawned per project directory and opened one console window each time.

The plugin ships `@colbymchenry/codegraph` as a dependency and, when the configured command starts with
a package runner (`npx`, `npm`, `pnpm`, `yarn`, `bunx`), registers `node <bundled cli> serve --mcp`
instead. On Windows an `npx` is often a mise shim that re-executes itself as `mise x -- npx`, and that
intermediate console process is the window. A command that is not a runner, or that names another
package, is left untouched.

## Limitations

- The readiness probe is a `stat` on `codegraph.db`; CodeGraph's deeper schema probe runs on its own
  MCP calls. A database file that was created but never filled counts as ready here.
- The plugin was not exercised inside a live OpenCode session in this change: the runtime API is
  used as typed by `@opencode/plugin` 2.2.7, but event delivery and MCP reload behaviour on a running
  host are unverified.
- MCP configuration is process-wide. When several sessions run in different worktrees of the same
  project, the entry points at the worktree that loaded last.
- The plugin never deletes an index; `codegraph uninit` stays a manual step.
