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

## Commands

| Command | Runs | Purpose |
| --- | --- | --- |
| `gwtc [args...]` | `git-wt switch --no-cd [args...] -x code(.cmd) -- --reuse-window .` | Open the selected worktree in the current VS Code window. |
| `gwtn [args...]` | `git-wt switch --no-cd [args...] -x code(.cmd) -- --new-window .` | Open the selected worktree in a new VS Code window. |
| `gwtp [branch]` | `git-wt switch --no-cd -x git -- wt step promote` or `git-wt step promote <branch>` | Promote the picked or named branch into the main worktree. |
| `gwtr [args...]` | `git-wt step promote [args...]` | Run `promote` directly, e.g. restore the default branch from the main worktree. |
| `gwtl [args...]` | `git-wt list [args...]` | List worktrees. |

`gwtc` and `gwtn` keep the shell in its current directory (`--no-cd`) and open the selected worktree in VS Code. On Windows they invoke `code.cmd`; on Linux they invoke `code`.

`gwtp` requires both affected worktrees to be clean because `promote` swaps branches and gitignored files.

## Not included

`gwt` and `gwts` are intentionally not shipped as standalone commands: changing the parent shell's working directory requires Worktrunk's shell integration (`git-wt config shell init bash` or `powershell`). Use `git-wt switch <branch>` with that integration, or stay in the main worktree and switch branches with `gwtp`.
