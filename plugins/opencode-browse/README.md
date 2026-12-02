# opencode-browse

OpenCode V2 plugin that registers the `browse` MCP server with the Windows `browse.exe` directly.

The browse extension only exists for Windows Chrome-family browsers, so an agent must always drive
the Windows binary. Registering it from the configuration with a shell wrapper opens a console
window on every project:

```json
"browse": {
  "type": "local",
  "command": ["powershell", "-NoProfile", "-Command", "& 'C:\\Users\\dev\\.local\\bin\\browse.exe' mcp"]
}
```

This plugin replaces that entry with the executable itself, so the host spawns one process without
a shell:

```
<mnt/c/Users/dev/.local/bin/browse.exe> mcp
```

## Install

```json
{
  "plugins": [
    "github:rozsazoltan/dev#<commit>::path:plugins/opencode-browse"
  ]
}
```

Remove the hand-written `mcp.servers.browse` entry, or leave it: the plugin rewrites it on setup.
A `disabled` entry is re-enabled once the binary is found.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `serverName` | `browse` | MCP entry name; the tools appear as `<serverName>_<tool>`. |
| `executable` | resolved | Explicit path. Empty means "find the Windows binary". |
| `args` | `["mcp"]` | Arguments appended after the executable. |
| `environment` | `{ OPENCODE_BROWSER_RUNTIME: "auto-update" }` | Merged over the entry's existing environment. |
| `codemode` | unset | Leave the host default (code-mode tools). Set `false` for direct tools. |
| `pool` | `true` | Share one MCP connection across directories, so `browse.exe` runs once instead of once per project. |
| `debug` | `false` | Log the resolved command. |

## Executable resolution

1. `executable` option
2. `OPENCODE_BROWSE_EXE`
3. On WSL: `/mnt/c/Users/<profile>/.local/bin/browse.exe` for every Windows profile, alphabetically
4. `browse.exe` from `PATH` (native Windows)

The first path that exists wins. Execution from WSL goes through interop, so the very same Windows
binary is used; there is no Linux build fallback by design.

When nothing is found the plugin logs a warning and disables the MCP entry instead of leaving the
host to spawn a missing command for every project.

## Behaviour

- The command is **replaced**, not preserved, so an existing `powershell`/`cmd` wrapper disappears.
- The environment is merged, so unrelated keys an operator set are kept.
- `disabled: false` is written when the binary exists; the plugin does not manage a separate gate.
- `pool: true` is written, so the host keeps one `browse.exe` for every open directory instead of
  one per project.

## Limits

- The plugin cannot choose the host's spawn flags (`windowsHide`, `stdio`). It removes the shell
  wrapper and pools the connection: what remains is at most one console window for the whole server,
  created by the host's own `CreateProcess` call and outside plugin control.
- The Windows profile list comes from `/mnt/c/Users`; a machine without WSL or without that mount
  falls back to `executable`, `OPENCODE_BROWSE_EXE` or `PATH`.
- Verified with unit tests only. The live MCP connection after replacement was not exercised here.

## Development

```bash
npm install
npm run typecheck
npm test
```
