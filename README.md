# dev

My OpenCode setup for Windows, WSL, Linux and macOS: configuration, first-party plugins, APM skills and commands, and helper CLI tools. Review changes before applying them; keep credentials in a local `.secrets/` folder, never in Git.

## Package

This repository is packaged as the `@rozsazoltan/dev` npm package with the `rzdev` binary. It bundles configuration templates, the eight first-party plugins, APM presets, CLI helpers, and scripts.

`rzdev install` copies the configuration templates and bundled compiled plugins into the OpenCode configuration directory, registers the enabled first-party plugins through the copied config templates, and installs all bundled plugin dependencies under `<config>/bundled-plugins` with npm. `--dry-run` previews file and dependency actions without writing.

Run from the repository with Node.js 22.6+ and pnpm (npm installs bundled plugin dependencies at install time). TypeScript sources are compiled by Rolldown:

```sh
pnpm install
pnpm build
pnpm test
node bin/rzdev.mjs plugins list
node bin/rzdev.mjs install --dry-run
```

For a local archive, pack the repository and run `rzdev` with `npx` or `pnpm dlx`:

```sh
pnpm pack
npx --package ./rozsazoltan-dev-0.0.1.tgz rzdev install --dry-run
```

`rzdev plugins list` prints bundled package versions, not loaded plugins. `rzdev --help` lists the available options.

## Install

After publication, run these commands independently on each system. Repeat to update from the published package. You need Node.js 22.6+, npm, pnpx, APM 1.0+ and OpenCode on `PATH`. WSL does not need a Windows installation.

```sh
pnpx @rozsazoltan/dev install --dry-run
pnpx @rozsazoltan/dev install
```

When running from the repository run `pnpm build` first and use `node bin/rzdev.mjs install`; from a local archive use `npx --package ./rozsazoltan-dev-0.0.1.tgz rzdev install`.

`rzdev` writes local copies to `OPENCODE_CONFIG_DIR`, otherwise `$XDG_CONFIG_HOME/opencode` or `~/.config/opencode`. It backs up changed configuration and plugin files under `.install-backups/<timestamp>/`. It does not remove unrelated files. APM uses its own global locations.

- **Windows:** `config/opencode.jsonc` includes GitHub MCP. Keep personal provider settings in your local `opencode.json`. The installer copies an existing Worktrunk config into AppData, installs the Desktop helper and updates the PowerShell profile (`--profile PATH` overrides detection).
- **WSL, Linux and macOS:** `config/opencode-wsl.jsonc` becomes the local `opencode.jsonc`. It registers the same plugins but omits GitHub MCP. MariaDB is disabled, so this template has no enabled MCP servers by default.

### Migrating from linked installs

Run these commands separately on Windows and WSL. Use separate host-local configuration directories. If both hosts point directly at the same physical directory, set `OPENCODE_CONFIG_DIR` to a local path first and transfer your configuration manually. `rzdev` cannot detect sharing without a link.

Close OpenCode and pause configuration sync before migration. Review link targets first: migration follows nested links in trusted configuration trees, including directory junctions. From this checkout use `node bin/rzdev.mjs` instead of `rzdev` after `pnpm build`.

```sh
rzdev migrate --dry-run
rzdev migrate
rzdev update --dry-run
rzdev update
# Restart OpenCode before checking the running service.
rzdev doctor
```

`migrate` replaces the configuration root link or individual links below it, plus links in the APM skill and command locations (`~/.agents/skills`, `~/.config/opencode/commands` and their linked parents), with local copies. It stages copies before moving the original links into a sibling `.<directory>.rzdev-<ID>` backup. It does not modify the source targets. It skips `.git`, `.install-backups` and `node_modules`. Broken links and cycles stop migration. A failed copy can leave a partial staging directory. Protect backups like the configuration itself.

By default, migration skips `.secrets/` inside copied directories and leaves standalone credential links in place. Provision credentials locally, or explicitly use `migrate --copy-secrets --dry-run` and then `migrate --copy-secrets` **before** detaching the parent link. Other files are copied verbatim, including any inline credentials. Review absolute paths, plugin references and MCP commands for the current host; migration does not rewrite JSON or JSONC.

`update` requires an existing configuration directory without remaining configuration or APM links. It adds missing templates, keeps existing personal configuration files, refreshes bundled plugins and their npm dependencies, and runs the global APM installer and runtime checks. It does not update the Windows profile or Worktrunk settings. `doctor` reports links in both locations and checks configured MCP servers and plugins through OpenCode. `doctor --dry-run` only scans links and previews runtime checks. Other APM internals are not migrated.

To undo a migration, close OpenCode and run `rzdev restore ID --dry-run`, then `rzdev restore ID` using the printed ID on the original host. Restore moves local copies into the same backup and puts the original links back. It does not undo unrelated updates or restore the contents of external targets. Keep the original targets available.

`rzdev install` uses APM 1.0 or later on `PATH` to install and verify the [global skills and commands](#skills-and-commands). OpenCode resolves external packages listed in the templates (OMO-Slim, DCP, planning-with-files). Install the Caveman runtime separately. `--dry-run` previews changes without writing files or running APM or OpenCode.

Missing or empty referenced files in `.secrets/` produce warnings. A missing credential can still cause an MCP check to fail. After a first install or an update, restart OpenCode and rerun the command if the running service has not loaded the new plugins.

### MCP connection check

After installation, `rzdev` checks the servers in `opencode.jsonc` with `opencode mcp list --standalone` (60-second timeout). This can start local servers and contact remote services. Only server names and statuses are printed. Disabled servers are skipped. A failed or unverifiable enabled connection sets exit code 1 without rolling back files. `--dry-run` makes no connection. A connected status does not test individual tools.

## Publishing

Publishing is handled by `.github/workflows/publish-dev.yml` with npm trusted publishing (OIDC), so no `NPM_TOKEN` secret is needed. Configure the package's trusted publisher on npm for repository `rozsazoltan/dev` and workflow `.github/workflows/publish-dev.yml` (leave environment empty). The package is not available on npm until that workflow succeeds for the first time.

Run the workflow manually from `master` and choose `patch`, `minor`, or `major`. It bumps the root `package.json`, commits `chore(dev): release vX.Y.Z`, pushes the `dev-vX.Y.Z` tag, and publishes to npm. Use **Re-run jobs** after a failed publish. The workflow reuses a bumped release only when its run ID, parent commit and tree match. A fresh `current` run uses the version on `master` and refuses to move an existing tag. Published npm versions are skipped; registry lookup failures stop the run. Pushing a matching `dev-vX.Y.Z` tag manually publishes without bumping the version.

The workflow pushes the version commit to `master`, so the repository must allow `GITHUB_TOKEN` writes to `master` (no branch protection blocking the Actions bot).

### Release flow

1. Land package or installer fixes on `master`; keep the root `package.json` version at the intended release version (`0.0.1` for the first release).
2. Run `pnpm test`, `npm pack --dry-run --json`, and a local archive smoke check with `npx --package ./rozsazoltan-dev-<version>.tgz rzdev install --dry-run`.
3. Configure the npm trusted publisher and confirm the repository allows workflow commits to `master`.
4. Run the `Publish @rozsazoltan/dev` workflow from `master`; choose `current` to publish the prepared `0.0.1`, or `patch`, `minor`, or `major` to bump it.
5. Check the resulting `dev-vX.Y.Z` tag and npm version (`npm view @rozsazoltan/dev version`), then test `pnpx @rozsazoltan/dev install --dry-run`.

### First-release checks

Before running the first publish, verify the remaining release gates:

- [ ] Run `rzdev install` on Windows, WSL, Linux and macOS with real APM and OpenCode services. Platform simulation alone does not verify native behavior.
- [ ] Confirm that `config/snapshots/` is not copied, `opencode-mariadb` stays disabled until configured, and APM verifies all ten global skills and both commands.
- [ ] Set up the local `.secrets/github-key` file for the Windows template.
- [ ] Configure the npm trusted publisher for repository `rozsazoltan/dev` and workflow `.github/workflows/publish-dev.yml`.

## Layout

| Path | Contents |
| --- | --- |
| `bin/` / `src/` | `rzdev` CLI build output and TypeScript installer sources |
| `config/` | OpenCode setup, OpenCode Desktop config, AGENTS instructions, DCP and OMO-Slim configuration |
| `plugins/` | First-party OpenCode plugins (TypeScript sources and Rolldown `dist/`), copied to `bundled-plugins/` and registered by `rzdev install` |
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

`rzdev install` requires APM 1.0 or later on `PATH`. After installing plugin dependencies, it runs the following command on each system. To install the preset separately, run:

```bash
apm install rozsazoltan/dev/presets/global -g --target opencode
```

`-g` uses the APM user home (default `~/.apm`). APM 1.0 deploys skills under `~/.agents/skills/` and commands under `~/.config/opencode/commands/`. `rzdev` checks `apm list -g --target opencode --format json` for all ten managed skills and both commands. Missing or unverified items fail the install without rolling back earlier configuration changes. `--dry-run` only previews the APM step.

For a project, run from its root and install only what it needs:

```bash
apm install rozsazoltan/dev/presets/<preset> --target opencode
```

| Preset | Contents |
| --- | --- |
| `global` | `general` + `anti-slop` + `hindsight` |
| `general` | writing-for-agents, instruction-writing, planning-with-files, project-recon, skill-creator, stack-skill-updater, mcp-builder, architecture-designer, caveman-skills, MengTo Codex workflows, MengTo workflows, `/worktrees`, `/teach-me` |
| `anti-slop` | deslop, humanizer, hallmark, unslop-anything |
| `javascript` | antfu, Vite, pnpm, JavaScript and TypeScript, Tailwind CSS, Vitest |
| `vue` | `javascript` + Vue, antfu Vue, Vue best practices |
| `gsap` | GSAP core, frameworks, performance, plugins, React, ScrollTrigger, timelines, utilities |
| `php` | Pest for PHP (primitives + Spatie) |
| `laravel` | Laravel application and Pest testing skills (primitives + Spatie) |
| `mariadb` | MariaDB SQL, schema, migration, REST, and Laravel skills from `rozsazoltan/primitives` |
| `rust` | Apollo Rust best practices, Rust and Rust testing |
| `tauri` | `rust` preset |
| `oxc-migration` | migrate-oxlint, migrate-oxfmt |
| `marketing` | 20 marketing subagents from `rozsazoltan/primitives` |
| `design` | MengTo web design, UI, and SVG illustration skills |
| `video` | MengTo video, procedural film, and media skills |
| `3d` | MengTo Three.js and 3D scene skills |
| `game` | MengTo game development and combat skills |
| `macos` | MengTo native Mac app development workflows |
| `hindsight` | article memory, recall, and knowledge bank read/write skills |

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
