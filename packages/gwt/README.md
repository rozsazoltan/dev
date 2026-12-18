# @rozsazoltan/gwt

Cross-platform helper commands around [Worktrunk](https://worktrunk.dev) for the workflow where agents work in linked worktrees and the main worktree stays the developer's home base.

## Install

Requires Node.js 22+ and Worktrunk (`git-wt` on `PATH`).

```bash
mise use -g npm:@rozsazoltan/gwt@latest
```

Or with npm:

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

Then run `mise install worktrunk`. The Windows postinstall hook keeps the OpenCode Worktrunk plugin installed on upgrade.

## Commands

Run any command with `--help` (or `-h`) for its usage.

| Command | Runs | Purpose |
| --- | --- | --- |
| `gwt [args...]` | `git-wt [args...]` | Pass-through to Worktrunk. |
| `gwtc [args...]` | `git-wt switch --no-cd [args...] -x code(.cmd) -- --reuse-window .` | Open the selected worktree in the current VS Code window. |
| `gwtn [args...]` | `git-wt switch --no-cd [args...] -x code(.cmd) -- --new-window .` | Open the selected worktree in a new VS Code window. |
| `gwtp [branch]` | `git-wt switch --no-cd -x git -- wt step promote` or `git-wt step promote <branch>` | Promote the picked or named branch into the main worktree. |
| `gwtr [args...]` | `git-wt step promote [args...]` | Run `promote` directly, e.g. restore the default branch from the main worktree. |
| `gwtl [args...]` | `git-wt list [args...]` | List worktrees. |

`gwtc` and `gwtn` keep the shell in its current directory (`--no-cd`) and open the selected worktree in VS Code. On Windows they invoke `code.cmd`; on Linux they invoke `code`.

`gwtp` requires both affected worktrees to be clean because `promote` swaps branches and gitignored files.

## Directory switching

`gwt` runs the Worktrunk binary as a standalone process, so `gwt switch <branch>` cannot change the parent shell's working directory; that requires Worktrunk's shell integration (`git-wt config shell init bash` or `powershell`). `gwt` still works for commands that do not need a directory change, such as `gwt list`, `gwt step promote`, or `gwt switch --no-cd`. Stay in the main worktree and switch branches with `gwtp`, or keep the Worktrunk shell integration if you need `switch` to enter a linked worktree.

If Worktrunk is older than the version reported by `mise latest worktrunk`, commands print a warning with the `mise upgrade worktrunk` hint to stderr. `--help` and `--version` skip the check.

`gwts` is not shipped separately; use `gwt switch`.

## Publishing

Publishing is handled by `.github/workflows/publish-gwt.yml` with npm trusted publishing (OIDC), so no `NPM_TOKEN` secret is needed. Configure the package's trusted publisher on npm with the GitHub Actions provider:

- Organization or user: `rozsazoltan`
- Repository: `dev`
- Workflow filename: `publish-gwt.yml` (only the filename, not `.github/workflows/publish-gwt.yml`)
- Environment name: leave empty
- Allowed actions: enable `npm publish` (add `npm stage publish` too if you use staged publishing)

Existing trusted publisher connections cannot be edited; delete the connection and create a new one if the workflow filename is wrong. A publish failing with `404 Not Found` usually means the trusted publisher connection is missing or does not match the workflow filename or allowed actions. With npm 11.15 or newer you can manage the connection from the CLI:

```bash
npm trust list @rozsazoltan/gwt
npm trust github @rozsazoltan/gwt --repo rozsazoltan/dev --file publish-gwt.yml --allow-publish
```

Run the workflow manually from `master` and choose `patch`, `minor`, or `major`. It bumps `packages/gwt/package.json`, commits `chore(gwt): release vX.Y.Z`, pushes the `gwt-vX.Y.Z` tag, and publishes to npm. Choose `current` to retry the version already in `packages/gwt/package.json`; an existing tag pointing to an older commit is moved to `HEAD`, and a tag already on `HEAD` is reused, so a failed publish does not bump the version again. Pushing a matching `gwt-vX.Y.Z` tag manually publishes without bumping the version.

The workflow pushes the version commit to `master`, so the repository must allow `GITHUB_TOKEN` writes to `master` (no branch protection blocking the Actions bot).
