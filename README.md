# dev

My OpenCode setup for Windows and WSL: configuration, first-party plugins, APM skills and commands, and helper CLI tools. Review changes before applying them; keep credentials in a local `.secrets/` folder, never in Git.

## Package

This repository is packaged as the `@rozsazoltan/dev` npm package with the `rzdev` binary. It bundles configuration templates, the eight first-party plugins, APM presets, CLI helpers, and scripts.

`rzdev install` copies the configuration templates and bundled plugin sources into the OpenCode configuration directory, registers the enabled first-party plugins through the copied config templates, and installs all bundled plugin dependencies under `<config>/bundled-plugins` with npm. `--dry-run` previews file and dependency actions without writing.

Run from the repository with Node.js 22+ and pnpm (npm installs bundled plugin dependencies):

```sh
pnpm test
node bin/rzdev.mjs plugins list
node bin/rzdev.mjs install --dry-run
```

After publication, the same commands are available through a package runner:

```sh
pnpx @rozsazoltan/dev install --dry-run
pnpx @rozsazoltan/dev install
```

For a local archive, pack the repository and run `rzdev` with `npx` or `pnpm dlx`:

```sh
pnpm pack
npx --package ./rozsazoltan-dev-0.0.1.tgz rzdev install --dry-run
```

`rzdev plugins list` prints bundled package versions, not loaded plugins. `rzdev --help` lists the available options.

## Install

With the published package, run the Windows install first and then the same command from WSL:

```sh
pnpx @rozsazoltan/dev install --dry-run
pnpx @rozsazoltan/dev install
```

When running from the repository use `node bin/rzdev.mjs install`; from a local archive use `npx --package ./rozsazoltan-dev-0.0.1.tgz rzdev install`.

On Windows, `rzdev install` copies the OpenCode, DCP, and OMO-Slim configuration into `%USERPROFILE%\.config\opencode`, copies the bundled first-party plugins into `bundled-plugins/` where the configuration templates register them, and installs their npm dependencies in `bundled-plugins/` with npm. It also links the Worktrunk config into AppData when the source exists, copies the OpenCode Desktop helper, and adds it to the PowerShell profile. Existing differing files are backed up under `.install-backups/<timestamp>/`; differing symlinks are preserved and reported as conflicts. `--profile PATH` overrides the PowerShell profile when it cannot be detected. `config/snapshots/` remains repository-only and is not copied. Creating the Worktrunk symlink may require Windows Developer Mode or an elevated shell.

On WSL, it links `opencode.jsonc` to the Windows `opencode-wsl.jsonc` and shares existing common entries from the Windows config directory, including `AGENTS.md`, Slim config, prompts, first-party plugins in `bundled-plugins/` with their installed dependencies, and optional plugin/command paths. Existing different targets are moved to `.install-backups/<timestamp>/` before linking. It uses `--win-home PATH` or `DEV_WIN_HOME` when auto-detection is not available; `OPENCODE_CONFIG_DIR` overrides the WSL config directory.

`rzdev install` uses APM 1.0 or later on `PATH` to install and verify the [global skills and commands](#skills-and-commands). OpenCode resolves external packages listed in the templates (OMO-Slim, DCP, planning-with-files). Install the Caveman runtime separately. `--dry-run` previews changes without writing files or running APM or OpenCode.

Keep credentials in a local `.secrets/` folder, never in Git. Adjust the Windows skills path in `opencode-wsl.jsonc` if your username or location differs, and check version-specific keys against your installed OpenCode build.

### MCP connection check

After installation, `rzdev` checks the servers in `opencode.jsonc` with `opencode mcp list --standalone` (60-second timeout). This can start local servers and contact remote services. Only server names and statuses are printed. Disabled servers are skipped. A failed or unverifiable enabled connection sets exit code 1 without rolling back files. `--dry-run` makes no connection. A connected status does not test individual tools.

## Publishing

Publishing is handled by `.github/workflows/publish-dev.yml` with npm trusted publishing (OIDC), so no `NPM_TOKEN` secret is needed. Configure the package's trusted publisher on npm for repository `rozsazoltan/dev` and workflow `.github/workflows/publish-dev.yml` (leave environment empty). The package is not available on npm until that workflow succeeds for the first time.

Run the workflow manually from `master` and choose `patch`, `minor`, or `major`. It bumps the root `package.json`, commits `chore(dev): release vX.Y.Z`, pushes the `dev-vX.Y.Z` tag, and publishes to npm. Choose `current` to retry the version already in the root `package.json`; an existing tag pointing to an older commit is moved to `HEAD`, and a tag already on `HEAD` is reused, so a failed publish does not bump the version again. Pushing a matching `dev-vX.Y.Z` tag manually publishes without bumping the version.

The workflow pushes the version commit to `master`, so the repository must allow `GITHUB_TOKEN` writes to `master` (no branch protection blocking the Actions bot).

### Release flow

1. Land package or installer fixes on `master`; keep the root `package.json` version at the intended release version (`0.0.1` for the first release).
2. Run `npm test`, `npm pack --dry-run --json`, and a local archive smoke check with `npx --package ./rozsazoltan-dev-<version>.tgz rzdev install --dry-run`.
3. Configure the npm trusted publisher and confirm the repository allows workflow commits to `master`.
4. Run the `Publish @rozsazoltan/dev` workflow from `master`; choose `current` to publish the prepared `0.0.1`, or `patch`, `minor`, or `major` to bump it.
5. Check the resulting `dev-vX.Y.Z` tag and npm version (`npm view @rozsazoltan/dev version`), then test `pnpx @rozsazoltan/dev install --dry-run`.

### First-release checks

Before running the first publish, verify the remaining release gates:

- [ ] End-to-end `rzdev install` on a real Windows host and then from WSL; the automated tests simulate these paths on Linux.
- [ ] Confirm that `config/snapshots/` is not copied, `opencode-mariadb` stays disabled until configured, and APM verifies all ten global skills and both commands.
- [ ] Set up required local secrets (`.secrets/github-key`, `.secrets/unsloth-key`) and adjust the Windows-specific skills path in `config/opencode-wsl.jsonc`.
- [ ] Configure the npm trusted publisher for repository `rozsazoltan/dev` and workflow `.github/workflows/publish-dev.yml`.

## Layout

| Path | Contents |
| --- | --- |
| `bin/` / `src/` | `rzdev` CLI and cross-platform installer logic |
| `config/` | OpenCode setup, OpenCode Desktop config, AGENTS instructions, DCP and OMO-Slim configuration |
| `plugins/` | First-party OpenCode plugins, copied to `bundled-plugins/` and registered by `rzdev install` |
| `presets/*/apm.yml` | Global and project APM presets |
| `packages/` | CLI packages (currently `gwt`) |
| `scripts/` | Local helpers, including the OpenCode Desktop PowerShell helper |
| `.apm/` | Snapshots of user-level APM settings |
| `.github/workflows/update-apm-skills.yml` | Manual APM update workflow that opens a pull request |

Third-party skills come from their own repositories. First-party skills live in [`rozsazoltan/skills`](https://github.com/rozsazoltan/skills).

## Plugins

`rzdev install` checks configured plugins against the running OpenCode service using `opencode service status` and `opencode api plugin.list`. Only `active` and `loaded` count as success. Disabled configuration entries are skipped. A stopped service, missing entry, or unverified load sets exit code 1 without rolling back files. Start or restart OpenCode after configuration changes and rerun the installer to check the refreshed service. The check reports runtime state, not the behavior of every plugin tool. `--dry-run` skips both calls.

The package bundles all eight first-party plugins:

- [`@rozsazoltan/opencode-instructions`](plugins/opencode-instructions/README.md)
- [`@rozsazoltan/opencode-codegraph`](plugins/opencode-codegraph/README.md)
- [`@rozsazoltan/opencode-mariadb`](plugins/opencode-mariadb/README.md) (optional local Guard and MCP/LSP launchers; skills come from APM)
- [`@rozsazoltan/opencode-session-retention`](plugins/opencode-session-retention/README.md)
- [`@rozsazoltan/opencode-orchestration-core`](plugins/orchestration-core/README.md)
- [`@rozsazoltan/opencode-hindsight-memory-auditor`](plugins/hindsight-memory-auditor/README.md)
- [`@rozsazoltan/opencode-plugin-doctor`](plugins/plugin-doctor/README.md)
- [`@rozsazoltan/opencode-shell`](plugins/opencode-shell/README.md)

`opencode-mariadb` is copied with the other plugins but stays disabled in the templates until the MariaDB MCP/LSP environment is configured. External packages referenced by the templates, the separately installed Caveman runtime, and APM skills/commands remain outside the bundle.

CLI package: [`@rozsazoltan/gwt`](packages/gwt/README.md), installed with mise.

## Skills and commands

`rzdev install` requires APM 1.0 or later on `PATH`. After the configuration step, it runs the following command on Windows or WSL. To install the preset separately, run:

```bash
apm install rozsazoltan/dev/presets/global -g --target opencode
```

`-g` uses the APM user home (default `~/.apm`). APM 1.0 deploys skills under `~/.agents/skills/` and commands under `~/.config/opencode/commands/`. `rzdev` checks `apm list -g --target opencode --format json` for all ten managed skills and both commands. Missing or unverified items fail the install without rolling back earlier configuration changes. `--dry-run` only previews the APM step.

On WSL, check where `~/.config/opencode/commands/` points before installing. If it links to Windows, both systems share the command files.

For a project, run from its root and install only what it needs:

```bash
apm install rozsazoltan/dev/presets/<preset> --target opencode
```

| Preset | Contents |
| --- | --- |
| `global` | `general` + `anti-slop` + `hindsight` |
| `general` | writing-for-agents, instruction-writing, planning-with-files, skill-creator, mcp-builder, `/worktrees`, `/teach-me` |
| `anti-slop` | deslop, humanizer, hallmark |
| `javascript` | antfu, Vite, Vitest, pnpm |
| `vue` | `javascript` + Vue |
| `gsap` | GSAP core, frameworks, performance, plugins, React, ScrollTrigger, timelines, utilities |
| `php` / `laravel` | Pest 4 only; no general PHP or Laravel skill yet |
| `mariadb` | MariaDB SQL, schema, migration, REST, and Laravel skills from `rozsazoltan/primitives` |
| `rust` / `tauri` | Apollo Rust best practices; no Cargo or Tauri skill yet |
| `oxc-migration` | migrate-oxlint, migrate-oxfmt |
| `marketing` | 20 marketing subagents from `rozsazoltan/primitives` |
| `design` | MengTo web design, UI, and SVG illustration skills |
| `video` | MengTo video, procedural film, and media skills |
| `3d` | MengTo Three.js and 3D scene skills |
| `game` | MengTo game development and combat skills |
| `hindsight` | article memory and recall skills |

Presets are self-contained; APM deduplicates overlaps and pins the result in `apm.lock.yaml`. Run `apm update` in a consuming project to pick up preset changes. Generated output such as `.agents/skills/` stays out of Git; third-party skills keep their licenses.

## Extra CLI tools

[bin](https://github.com/marcosnils/bin) installs standalone release binaries. Run it on the OS that needs them:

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

`lazywslc` and `usbipd-win` are Windows-only. For `usbipd-win`, install the service and driver separately using the [upstream installer](https://github.com/dorssel/usbipd-win#how-to-install). Keep `snip` on the OpenCode server's `PATH` or in `~/bin` for `@rozsazoltan/opencode-shell`; the plugin works without it, but shell-output wrapping stays off.

## mise

On Windows, download the matching `windows-x64` or `windows-arm64` binary from [mise releases](https://github.com/jdx/mise/releases/latest), rename it to `mise.exe`, and put it on `PATH` (for example in `D:\program\bin`). Update a standalone binary with `mise self-update`.

On Fedora/RHEL:

```bash
sudo dnf copr enable jdxcode/mise
sudo dnf install -y mise
sudo dnf upgrade --refresh mise
```

On Debian/Ubuntu:

```bash
sudo apt install -y extrepo
sudo extrepo enable mise
sudo apt update
sudo apt install -y mise
```

Package-manager installs update through DNF or APT, not `mise self-update`. Check with `mise --version` and `mise doctor`; see the [official guide](https://mise.jdx.dev/installing-mise.html) for distribution-specific requirements.

## License

[MIT](LICENSE)
