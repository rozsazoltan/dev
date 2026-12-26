---
description: Print the worktree, command and VS Code help card
---
Print the help card below. Do not inspect files, run commands, or ask questions. Keep commands, paths and option names verbatim. Translate headings and explanations into the user's language.

# Worktree help

## Model

- Main checkout: `/github/{owner}/{repo}` on WSL, `D:\github\{owner}\{repo}` on Windows. Keep it on its current branch.
- Linked worktrees: `/github/.worktrees/{owner}/{repo}/{branch}` on WSL, `D:\github\.worktrees\{owner}\{repo}\{branch}` on Windows.
- Agents work in their own linked worktree. The user tests from the main checkout.

## Short commands

`@rozsazoltan/gwt` provides these commands on WSL and Windows. Run `<command> --help` for usage.

- `gwt ...` - pass-through to `git-wt ...`
- `gwtc [args...]` - open the selected worktree in the current VS Code window; keeps the shell where it is
- `gwtn [args...]` - open the selected worktree in a new VS Code window; keeps the shell where it is
- `gwtp [branch]` - promote the picked or named branch into the main worktree; keeps the shell where it is
- `gwtr [args...]` - run `git-wt step promote [args...]` directly; restores the default branch when run from the main worktree
- `gwtl [args...]` - list worktrees

With `gwts [branch]` (`gwt switch`), you go to the worktree. With `gwtp [branch]`, the branch comes to you in the main directory. Treat the original linked directory as read-only after promotion: it now holds the previous main branch. This is a workflow rule, not a permission change.

`gwtc` and `gwtn` pass extra options to `git-wt switch --no-cd`, so `gwtc --create <branch> --base origin/master` creates a worktree and opens it in VS Code without changing the shell directory. On Windows they invoke `code.cmd`; on Linux they invoke `code`.

`gwtp` requires both affected worktrees to be clean because promote swaps branches and gitignored files.

## Directory switching

Enable directory changes for `gwt switch` and `gwts` in the current shell and its profile after mise activation. Integration for `git-wt` alone does not wrap `gwt`.

- PowerShell: `gwt init powershell | Out-String | Invoke-Expression`
- Bash: `eval "$(gwt init bash)"`
- Zsh: `eval "$(gwt init zsh)"`

After a switch, confirm `pwd` and `git rev-parse --show-toplevel`. If the shell stayed in the main checkout, use `git -C <worktree> ...` or `(cd <worktree> && ...)`; otherwise tests may run on the wrong tree.

## Worktrunk navigation

- `gwt switch` - interactive picker
- `gwt switch <branch>` - switch to a branch or worktree
- `gwt switch -` - previous worktree
- `gwt switch --no-cd <branch>` - switch without changing directory
- `gwt list` - list worktrees

## Create and remove

- `gwt switch --create <branch> --base origin/master` - create and switch to a new worktree
- `git-wt remove --foreground --yes --force-delete <branch>` - remove a clean worktree and its branch
- Never remove the main worktree, the current worktree, or a worktree with uncommitted changes.

## VS Code

- A VS Code window opened on the main checkout does not follow `gwt switch` or `cd` shell directory changes; its Explorer, search, Git panel and tasks stay on the main checkout.
- Open the main checkout in one window.
- `gwtc` opens the picked worktree in the current VS Code window.
- `gwtn` opens the picked worktree in a new VS Code window.
- `code --add <worktree-path>` - add the worktree to the active window
- `code --remove <worktree-path>` - remove it
- Use one multi-root workspace; do not open a separate window for every worktree.

## Test from the main checkout

- `git -C <worktree> ...`
- `npm --prefix <worktree> ...`
- `(cd <worktree> && ...)`
- Run the project's documented test, typecheck, lint and build commands against the worktree path.

## Slash commands

- `/worktrees` - add active worktrees to VS Code and remove merged or closed PR worktrees
- `/teach-me` - print this help card
