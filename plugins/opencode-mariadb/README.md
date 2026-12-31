# MariaDB for OpenCode V2

Use this unpublished package from a trusted, stable checkout. It provides a Guard plugin and a Node CLI, not a database server. No startup command installs software. For skills alone, install `apm install rozsazoltan/dev/presets/mariadb --target opencode` in the consuming project after the preset merges. The runtime does not depend on APM.

## Local setup

Use Node.js 22.6 or newer. Install a compatible MariaDB Shell distribution with MCP and `mariadb-lsp` support on each host. The classic `mariadb` SQL client is not sufficient. Make the native tools available on `PATH` or set `MARIADB_SHELL_BIN` and `MARIADB_LSP_BIN` to absolute executable paths.

The CLI uses only Node built-ins. From the repository root, run `pnpm install && pnpm build` to generate `cli.mjs` and install the pinned OpenCode SDK. From `plugins/opencode-mariadb`, run `pnpm typecheck` and `pnpm test`.

From the repository root, set the package directory for the process that starts OpenCode. Use the host's own paths, even when sharing a checkout.

Windows (PowerShell):

Use a native `mariadb-shell.exe` for `shell -- mcp setup` and general argument forwarding. Windows batch shims are restricted to fixed server and version commands. If only a `.cmd` shim is available, run `mariadb-shell.cmd -- mcp setup` directly in your terminal instead.

```powershell
$env:OPENCODE_MARIADB_DIR = (Resolve-Path ./plugins/opencode-mariadb).Path
node "$env:OPENCODE_MARIADB_DIR/cli.mjs" doctor
node "$env:OPENCODE_MARIADB_DIR/cli.mjs" shell -- mcp setup
```

WSL:

```sh
export OPENCODE_MARIADB_DIR="$PWD/plugins/opencode-mariadb"
node "$OPENCODE_MARIADB_DIR/cli.mjs" doctor
node "$OPENCODE_MARIADB_DIR/cli.mjs" shell -- mcp setup
```

Use trusted executables: `doctor` probes their versions. Review its output before setup. Grant only the database access needed. Keep credentials out of the repository. Shell arguments after `shell` pass through to the native executable, including the `--` before `mcp setup`.

## Enable in OpenCode

Use [the Windows template](../../config/opencode.jsonc) or [the WSL template](../../config/opencode-wsl.jsonc). Both leave MariaDB off by default. Ensure the environment above reaches the OpenCode server, not just an interactive terminal.

1. Set `mcp.servers.mariadb.disabled` to `false` for MCP over stdio. Restart OpenCode and verify the MariaDB tools are available.
2. Optionally set `lsp.mariadb.disabled` to `false` for `.sql` files.
3. Uncomment the `OPENCODE_MARIADB_DIR` entry in `plugins` to enable the Guard. Restart OpenCode after changes.

The Guard steers covered SQL commands toward MCP. It is not a security boundary and does not control external terminals. Set `MARIADB_PLUGIN_ALLOW_CLI=1` in the OpenCode process environment to bypass it. Disable the Guard before disabling MCP.

The templates invoke `node <package-directory>/cli.mjs mcp` and `node <package-directory>/cli.mjs lsp` directly. Neither requires npm publication or a network-dependent package runner.

## Updating the upstream Guard

From the repository root, run `pnpm build` once, then `node scripts/sync-mariadb.mjs --check` to compare against upstream without changing tracked files. The script uses Git to fetch a single revision into a temporary bare repository and reads the Guard without checking out upstream code. It retries failed fetches twice and does not use the GitHub REST API.

Omit `--check` to update `vendor/cli-guard.ts` and the commit and SHA-256 in `NOTICE`. Set `MARIADB_GUARD_REVISION` to a full commit SHA to reproduce a specific version. Unrelated upstream commits do not move the pin.

The **Sync MariaDB Guard** workflow runs daily at 05:17 UTC or manually on the default branch. It tests changed code with read-only permissions. A separate job proposes the verified revision for review; enable GitHub Actions pull request creation in repository settings. Local adapters, launchers and APM skills are outside this sync.
