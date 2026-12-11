# @rozsazoltan/opencode-codegraph

OpenCode V2 plugin that initializes **one CodeGraph index per Git worktree**.

The plugin initializes the index for the directory that is open and optionally prepares newly
reported worktrees. MCP registration and server lifecycle belong to OpenCode configuration.

## Install

```jsonc
{
  "plugins": [
    {
      "package": "github:rozsazoltan/dev#master::path:plugins/opencode-codegraph",
      "options": {
        "command": ["{env:CODEGRAPH_NODE}", "-e", "require(require('os').homedir()+'/.config/opencode/codegraph-launch.js')"],
        "autoInit": true,
        "worktreeIsolation": true,
        "localOnly": true,
        "failOpen": true,
        "debug": false
      }
    }
  ]
}
```

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `command` | `["npx", "-y", "@colbymchenry/codegraph"]` | Command prefix for the CLI; `init` is appended |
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
With `failOpen: false`, setup fails if initialization fails; otherwise setup continues.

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
        "command": [
          "{env:CODEGRAPH_NODE}",
          "-e",
          "require(require('os').homedir()+'/.config/opencode/codegraph-launch.js')",
          "serve",
          "--mcp"
        ],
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

- Run `npm run typecheck` and `npm test` to validate the plugin.

## Windows console windows

The plugin runs only `codegraph init`; it does not start or configure an MCP server. This command uses
a real Node executable and the existing `codegraph-launch.js` script to avoid Windows package-runner
shims. The wrapper is machine-local, not bundled, and installs no dependencies automatically.

## Limitations

- The readiness probe is a `stat` on `codegraph.db`; CodeGraph's deeper schema probe runs on its own
  MCP calls. A database file that was created but never filled counts as ready here.
- The plugin was not exercised inside a live OpenCode session in this change; worktree event delivery
  on a running host is unverified.
- The plugin never deletes an index; `codegraph uninit` stays a manual step.
