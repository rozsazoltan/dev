# @rozsazoltan/opencode-codegraph

OpenCode V2 plugin that initializes **one CodeGraph index per Git worktree**.

The plugin initializes the index for the directory that is open and optionally prepares newly
reported worktrees. MCP registration and server lifecycle belong to OpenCode configuration.

## Install

Install CodeGraph on each host and verify `codegraph --version` in the OpenCode server environment.
Windows and WSL can share this configuration without sharing executables:

```jsonc
{
  "plugins": [
    "github:rozsazoltan/dev#master::path:plugins/opencode-codegraph"
  ]
}
```

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `command` | Automatic | Optional CLI prefix, e.g. `["/opt/bin/codegraph"]`; `init` is appended |
| `autoInit` | `true` | Initialize a missing index |
| `worktreeIsolation` | `true` | Prepare every worktree the runtime reports |
| `localOnly` | `true` | Pass `--local-only`, so the index stays out of version control |
| `initTimeoutMs` | `600000` | Hard limit for one `codegraph init` (1 s – 1 h) |
| `statusTtlMs` | `30000` | Reuse a positive index check for this long |
| `failOpen` | `true` | Let other work continue when indexing fails |
| `debug` | `false` | Log index and worktree decisions |

## Behaviour

1. **Setup** — initializes the current directory when its database is missing.
2. **Worktrees** — `worktree.updated` carries no path, so the plugin re-lists the project's
   worktrees through `ctx.worktree.list` and prepares each one.
Every directory has at most one initialization in flight, and a present index is never rebuilt.
With `failOpen: true` (the default), indexing runs in the background without blocking plugin
setup. With `failOpen: false`, setup waits and fails if the index is not ready.

## Where the index lives

| Situation | Directory |
| --- | --- |
| Any project, no override | `<root>/.codegraph` |
| `CODEGRAPH_DIR` set | that name, unchanged |
| Windows drive opened from WSL (`/mnt/c/...`, `C:\...`) | `.codegraph` when it already exists, otherwise `.codegraph-wsl` |

The WSL rule mirrors CodeGraph's own: Windows CodeGraph opens `.codegraph` in the same tree, and
SQLite locking does not survive the 9p/DrvFs bridge, so WSL gets a private index.

## MCP configuration

The plugin deliberately does not register an MCP server. The previous behaviour added one `codegraph`
entry per worktree and started it eagerly, so a server with 24 open projects ran 26 MCP servers and
about 50 Node processes even when no CodeGraph tool was called. Register one global entry and keep it
disabled; connect it from `/mcps` only when you need `codegraph_explore`.

```jsonc
{
  "mcp": {
    "servers": {
      "codegraph": {
        "type": "local",
        "command": ["codegraph", "serve", "--mcp"],
        "cwd": "~",
        "disabled": true
      }
    }
  }
}
```

`disabled: true` prevents a process from starting for every open directory. OpenCode keeps one stdio
connection per directory (CodeGraph 1.6.7 advertises MCP 2024-11-05, which the pool cannot share), so
pass `projectPath` explicitly in `codegraph_explore` calls. With the entry disabled, nothing starts
until you connect it.

## Verification

- From the repository root, run `pnpm --filter @rozsazoltan/opencode-codegraph typecheck` and `pnpm --filter @rozsazoltan/opencode-codegraph test` to validate the plugin.

## CLI discovery

An explicit `options.command` takes priority. Otherwise the plugin checks absolute directories on
the server's `PATH` for `codegraph` (`codegraph.exe` on Windows) or a global npm installation.
It can also reuse the existing npm exec cache for the unversioned `@colbymchenry/codegraph`
package. Cache layouts can change; prefer a PATH installation for long-term use.

For npm installations the plugin runs the matching platform bundle's own Node and CLI directly.
It does not run `npx`, install missing tools, or require mise, `CODEGRAPH_NODE`, or a launcher script.
If discovery fails, indexing stays unavailable and setup continues by default.
The separate MCP example requires a directly executable command; on Windows, replace a `.cmd`
shim with `node.exe` and the CLI entry point followed by `"serve", "--mcp"`.

## Limitations

- The readiness probe is a `stat` on `codegraph.db`; CodeGraph's deeper schema probe runs on its own
  MCP calls. A database file that was created but never filled counts as ready here.
- The plugin was not exercised inside a live OpenCode session in this change; worktree event delivery
  on a running host is unverified.
- The plugin never deletes an index; `codegraph uninit` stays a manual step.
