# @rozsazoltan/gwt

Cross-platform helper commands around [Worktrunk](https://worktrunk.dev) for the workflow where agents work in linked worktrees and the main worktree stays the developer's home base.

## Install

Requires Node.js 22.6+ and Worktrunk (`git-wt` on `PATH`).

```bash
mise use -g npm:@rozsazoltan/gwt@latest worktrunk@latest
```

Or define a mise tool alias so the package is installed under the short name `gwt` together with Worktrunk:

```bash
mise tool-alias set gwt npm:@rozsazoltan/gwt
mise use -g gwt@latest worktrunk@latest
```

For a project `mise.toml`, declare the alias and both tools together, then run `mise install` (on Windows, use the Worktrunk postinstall hook shown below):

```toml
[tool_alias]
gwt = "npm:@rozsazoltan/gwt"

[tools]
gwt = "latest"
worktrunk = { version = "latest", workflow = "release.yaml" }
# Windows: add postinstall = "git-wt config plugins opencode install --yes"
# so the OpenCode Worktrunk plugin updates automatically on every upgrade.
```

Or install the `gwt` CLI with npm (Worktrunk still needs to be installed separately):

```bash
npm install -g @rozsazoltan/gwt
```

If `git-wt` is not on `PATH`, commands print the platform-specific mise setup instructions.

Windows:

```toml
worktrunk = { version = "latest", workflow = "release.yaml", postinstall = "git-wt config plugins opencode install --yes" }
```

WSL/Linux:

```toml
worktrunk = { version = "latest", workflow = "release.yaml" }
```

Then run `mise install worktrunk`. The Windows postinstall hook keeps the OpenCode Worktrunk plugin installed and updates it automatically on every Worktrunk upgrade.

## Commands

Run any helper command with `--help` (or `-h`) for its usage. `gwt --help` (or `gwt -h`) prints the helper overview followed by Worktrunk help. `gwt --version` (or `gwt -V`) prints the `@rozsazoltan/gwt` version followed by the Worktrunk version.

| Command | Runs | Purpose |
| --- | --- | --- |
| `gwt [args...]` | `git-wt [args...]` | Pass-through to Worktrunk; `--help` and `--version` prepend the helper or package output. |
| `gwts [args...]` | `gwt switch [args...]` | Enter the selected worktree after [shell setup](#directory-switching). |
| `gwtc [args...]` | `git-wt switch --no-cd [args...] -x code(.cmd) -- --reuse-window .` | Open the selected worktree in the current VS Code window. |
| `gwtn [args...]` | `git-wt switch --no-cd [args...] -x code(.cmd) -- --new-window .` | Open the selected worktree in a new VS Code window. |
| `gwtp [branch]` | `git-wt switch --no-cd -x git -- wt step promote` or `git-wt step promote <branch>` | Promote the picked or named branch into the main worktree. |
| `gwtr [args...]` | `git-wt step promote [args...]` | Run `promote` directly, e.g. restore the default branch from the main worktree. |
| `gwtl [args...]` | `git-wt list [args...]` | List worktrees. |

`gwtc` and `gwtn` keep the shell in its current directory (`--no-cd`) and open the selected worktree in VS Code. On Windows they invoke `code.cmd`; on Linux they invoke `code`.

`gwtp` requires both affected worktrees to be clean because `promote` swaps branches and gitignored files.

## Directory switching

**`gwts`: you go to the worktree.** Run `gwts` or `gwt switch` to pick one, or `gwts desktop` to enter it directly.

**`gwtp`: the branch comes to you.** From the main directory, run `gwtp desktop` to swap branches without moving your shell. Treat the original linked directory as read-only afterward: it now holds the previous main branch. Worktrunk does not enforce file permissions.

Only the calling shell can change its directory. Integration for `git-wt` alone does not wrap `gwt`. Run the matching line now, then add it to your profile after mise activation for future sessions.

```powershell
# PowerShell ($PROFILE)
gwt init powershell | Out-String | Invoke-Expression
```

```bash
# Bash (~/.bashrc)
eval "$(gwt init bash)"
# Zsh (~/.zshrc)
eval "$(gwt init zsh)"
```

Use `gwts --no-cd desktop` to stay put without promoting the branch.

If Worktrunk is older than the version reported by `mise latest worktrunk`, commands print a warning with the `mise upgrade worktrunk` hint to stderr. Help, version, shell initialization and completion skip the check.

## Publishing

Publishing is handled by `.github/workflows/publish-gwt.yml` with npm trusted publishing (OIDC), so no `NPM_TOKEN` secret is needed. Configure the package's trusted publisher on npm for repository `rozsazoltan/dev` and workflow `.github/workflows/publish-gwt.yml` (leave environment empty).

Run the workflow manually from `master` and choose `patch`, `minor`, or `major`. It bumps `packages/gwt/package.json`, commits `chore(gwt): release vX.Y.Z`, pushes the `gwt-vX.Y.Z` tag, and publishes to npm. Use **Re-run jobs** after a failed publish. The workflow reuses a bumped release only when its run ID, parent commit and tree match. A fresh `current` run uses the version on `master` and refuses to move an existing tag. Published npm versions are skipped; registry lookup failures stop the run. Pushing a matching `gwt-vX.Y.Z` tag manually publishes without bumping the version.

The workflow pushes the version commit to `master`, so the repository must allow `GITHUB_TOKEN` writes to `master` (no branch protection blocking the Actions bot).
