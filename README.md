# dev

My OpenCode setup and the APM skills and commands I use: Windows desktop plus WSL, reviewed by hand before anything is applied.

## Portable package demo

The private `@rozsazoltan/dev` archive bundles the eight plugin source trees and the repository's OMO-Slim configuration. It does not install dependencies, register plugins or change your configuration.

Run from the repository root with Node.js and pnpm:

```sh
pnpm pack
node bin/rzdev.mjs plugins list
node bin/rzdev.mjs install --dry-run
```

The archive exposes the same commands as `rzdev`. The inventory lists bundled versions, not running plugins. The preview compares the Slim JSONC and Codex orchestrator prompt against `OPENCODE_CONFIG_DIR` or `${XDG_CONFIG_HOME:-$HOME/.config}/opencode`. It reports missing files, identical content and conflicts. `install` without `--dry-run` is intentionally unsupported.

## Layout

| Path | What it is |
| --- | --- |
| `config/` | OpenCode settings, agents, plugins, prompts |
| `presets/*/apm.yml` | Installable global and project skill and command sets |
| `packages/` | Installable CLI command packages |
| `.apm/` | Snapshots of user-level APM settings |
| `scripts/` | Local helpers |
| `.github/workflows/update-apm-skills.yml` | Manual APM update that opens a pull request |

Third-party skills come from their own repositories. First-party ones live in [`rozsazoltan/skills`](https://github.com/rozsazoltan/skills).

## OpenCode

Copy what you need from `config/` into `$HOME/.config/opencode/` (`%USERPROFILE%\.config\opencode\` on Windows). Back up the target first.

```powershell
$target = Join-Path $HOME '.config/opencode'
New-Item -ItemType Directory -Force -Path $target | Out-Null
Copy-Item ./config/opencode.jsonc, ./config/opencode-wsl.jsonc, ./config/AGENTS.md, ./config/dcp.jsonc, ./config/oh-my-opencode-slim.jsonc -Destination $target -Force
Copy-Item ./config/prompts, ./config/oh-my-opencode-slim -Destination $target -Recurse -Force
```

`opencode.jsonc` is the Windows config and `opencode-wsl.jsonc` the WSL one. Both sit in the Windows config directory; WSL gets a symlink to the WSL file:

```bash
win_home="$(wslpath -u "$(cmd.exe /C 'echo %USERPROFILE%' | tr -d '\r')")"
win_config="$win_home/.config/opencode/opencode-wsl.jsonc"
if [ -f "$win_config" ]; then
  mkdir -p "$HOME/.config/opencode"
  ln -s "$win_config" "$HOME/.config/opencode/opencode.jsonc"
else
  printf 'Missing Windows config: %s\n' "$win_config" >&2
fi
```

`ln -s` will not overwrite an existing file, so back up any WSL config first. Adjust the Windows skills path in `opencode-wsl.jsonc` if your username or location differs.

Credentials belong in a local `.secrets/` folder, never in Git. This is the config I actually run, not a neutral default, so check version-specific keys against your OpenCode build.

To get the Desktop CLI in PowerShell, dot-source [`scripts/opencode-desktop.ps1`](scripts/opencode-desktop.ps1) from `$PROFILE`:

```powershell
. 'C:\path\to\dev\scripts\opencode-desktop.ps1'
```

## Worktrunk

Worktrunk on Windows reads its user config from `%APPDATA%\worktrunk\config.toml`, not `%USERPROFILE%\.config\worktrunk\config.toml`. Keep the config at `%USERPROFILE%\.config\worktrunk\config.toml` and symlink the AppData path to it so the original file stays the single source:

```powershell
$config = Join-Path $HOME '.config\worktrunk\config.toml'
$link = Join-Path $env:APPDATA 'worktrunk\config.toml'
New-Item -ItemType Directory -Force -Path (Split-Path $link) | Out-Null
cmd /c mklink "$link" "$config"
```

If the AppData file already exists, back it up and remove it before creating the link. Use `cmd /c mklink`; PowerShell `New-Item -ItemType SymbolicLink` still asks for elevation even when Developer Mode is enabled. Verify with `git-wt config show`: it should report `USER CONFIG @ ...AppData/Roaming/worktrunk/config.toml` with the configured `worktree-path`. Without the link, `git-wt switch --create` creates sibling worktrees next to the main checkout instead of the centralized worktree directory.

## Plugins

- [`@rozsazoltan/opencode-instructions`](plugins/opencode-instructions/README.md)
- [`@rozsazoltan/opencode-codegraph`](plugins/opencode-codegraph/README.md)
- [`@rozsazoltan/opencode-mariadb`](plugins/opencode-mariadb/README.md) (optional local Guard and MCP/LSP launchers; skills installed separately via APM)
- [`@rozsazoltan/opencode-session-retention`](plugins/opencode-session-retention/README.md)
- [`@rozsazoltan/opencode-orchestration-core`](plugins/orchestration-core/README.md)
- [`@rozsazoltan/opencode-hindsight-memory-auditor`](plugins/hindsight-memory-auditor/README.md)
- [`@rozsazoltan/opencode-plugin-doctor`](plugins/plugin-doctor/README.md)
- [`@rozsazoltan/opencode-shell`](plugins/opencode-shell/README.md)

## CLI packages

- [`@rozsazoltan/gwt`](packages/gwt/README.md) — Worktrunk helper commands installed with mise.

## Skills and commands

Install the global preset once per user:

```bash
apm install rozsazoltan/dev/presets/global -g --target opencode
```

The `-g` flag writes `~/.apm/apm.yml`, deploys the skills to `~/.config/opencode/skills/`, and deploys the commands to `~/.config/opencode/commands/`.

For a project, run this from the project root and take only what that project needs:

```bash
apm install rozsazoltan/dev/presets/vue --target opencode
apm install rozsazoltan/dev/presets/gsap --target opencode
apm install rozsazoltan/dev/presets/laravel --target opencode
apm install rozsazoltan/dev/presets/mariadb --target opencode
apm install rozsazoltan/dev/presets/rust --target opencode
apm install rozsazoltan/dev/presets/tauri --target opencode
apm install rozsazoltan/dev/presets/marketing --target opencode
apm install rozsazoltan/dev/presets/design --target opencode
apm install rozsazoltan/dev/presets/video --target opencode
apm install rozsazoltan/dev/presets/3d --target opencode
apm install rozsazoltan/dev/presets/game --target opencode
apm install rozsazoltan/dev/presets/hindsight --target opencode
```

| Preset | Contents |
| --- | --- |
| `global` | `general` + `anti-slop` + `hindsight` |
| `general` | writing-for-agents, instruction-writing, planning-with-files, skill-creator, mcp-builder, `/worktrees` and `/teach-me` commands |
| `anti-slop` | deslop, humanizer, hallmark |
| `javascript` | antfu, Vite, Vitest, pnpm |
| `vue` | `javascript` + Vue, Vue best practices |
| `gsap` | GSAP core, frameworks, performance, plugins, React, ScrollTrigger, timelines, utilities |
| `php` / `laravel` | Pest 4 only; no general PHP or Laravel skill picked yet |
| `mariadb` | MariaDB SQL, schema management, migration, REST and Laravel skills from `rozsazoltan/primitives` |
| `rust` / `tauri` | Apollo Rust best practices; no Cargo or Tauri skill picked yet |
| `oxc-migration` | migrate-oxlint, migrate-oxfmt, for migration work |
| `marketing` | 20 marketing subagents from `rozsazoltan/primitives`: SEO, content, ecommerce, social media |
| `design` | MengTo web design, UI and SVG illustration skills from `rozsazoltan/primitives` |
| `video` | MengTo video editing, procedural film and media skills from `rozsazoltan/primitives` |
| `3d` | MengTo Three.js and 3D scene skills from `rozsazoltan/primitives` |
| `game` | MengTo game development and combat skills from `rozsazoltan/primitives` |
| `hindsight` | `hindsight-article-memory` and `hindsight-article-recall` from `rozsazoltan/primitives` |

The `general` preset also installs two commands. `/worktrees` adds the active worktrees to the VS Code workspace and removes clean worktrees whose pull request is merged or closed. Worktrees with uncommitted changes, an open PR, or no PR stay. `/teach-me` prints the worktree navigation, VS Code and testing help card without running anything.

Presets stay self-contained, so dependencies may overlap. APM deduplicates them and pins the result in the consuming project's `apm.lock.yaml`. Updating a preset here does not update projects that already installed it; run `apm update` there.

Neither the workflow nor this repository touches installed skills and commands. Generated output such as `.agents/skills/` stays out of Git, and third-party skills keep their own licenses.

## Extra CLI tools

[bin](https://github.com/marcosnils/bin) installs release binaries; run it on the OS that needs them.

```sh
bin install https://github.com/jesseduffield/lazygit
bin install https://github.com/jesseduffield/lazydocker
bin install https://github.com/craigloewen-msft/lazywslc
bin install https://github.com/dandavison/delta
bin install https://github.com/dorssel/usbipd-win
bin install https://github.com/edouard-claude/snip
bin install https://github.com/mutagen-io/mutagen

bin update
```

`lazywslc` and `usbipd-win` are Windows only. For `usbipd-win` the system service and driver are a separate step in the [upstream installer](https://github.com/dorssel/usbipd-win#how-to-install).

`snip` belongs on the same machine as [@rozsazoltan/opencode-shell](https://github.com/rozsazoltan/opencode-shell) if you want its shell-output filtering. The plugin runs without it, but the snip wrapping stays off. Keep `snip` on the OpenCode server's `PATH` or in `~/bin`.

## mise

**Windows:** download the matching `windows-x64` or `windows-arm64` executable from [jdx/mise releases](https://github.com/jdx/mise/releases/latest), rename it to `mise.exe`, and put it on `PATH`.

```powershell
New-Item -ItemType Directory -Force 'D:\program\bin' | Out-Null
Copy-Item '.\mise-v*-windows-x64.exe' 'D:\program\bin\mise.exe'
mise --version
mise self-update
```

A standalone binary updates with `mise self-update`, not `mise upgrade`, which upgrades the tools mise manages.

**Fedora and supported RHEL:**

```bash
sudo dnf copr enable jdxcode/mise
sudo dnf install -y mise
sudo dnf upgrade --refresh mise
```

**Debian and Ubuntu:**

```bash
sudo apt install -y extrepo
sudo extrepo enable mise
sudo apt update
sudo apt install -y mise
```

Package-manager installs update through DNF or APT, never `mise self-update`. Check with `mise --version` and `mise doctor`. The [official guide](https://mise.jdx.dev/installing-mise.html) covers distro-specific requirements.

## License

[MIT](LICENSE)
