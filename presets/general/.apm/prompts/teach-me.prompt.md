---
description: Print the worktree, testing and VS Code help card
---
Print the help card below. Do not inspect files, run commands, or ask questions. Keep commands, paths and option names verbatim. Translate headings and explanations into the user's language.

# Worktree help

## Model

- Main checkout: `/github/{owner}/{repo}` on WSL, `D:\github\{owner}\{repo}` on Windows. Keep it on its current branch.
- Linked worktrees: `/github/.worktrees/{owner}/{repo}/{branch}` on WSL, `D:\github\.worktrees\{owner}\{repo}\{branch}` on Windows.
- Agents work in their own linked worktree. The user tests from the main checkout.

## Navigate

- `gwt switch` - interactive picker
- `gwt switch <branch>` - switch to a branch or worktree
- `gwt switch -` - previous worktree
- `gwt list` - list worktrees
- `gwt switch --no-cd <branch>` - print the path without changing directory

Use `gwt`, not `git wt`: the Git subcommand cannot change the shell directory. `gwt` is the WSL alias and the Windows PowerShell function for `git-wt`.

Directory switching changes the current shell only when `gwt` resolves to Worktrunk's shell integration function/alias (`eval "$(command git-wt config shell init bash)"`, or the PowerShell equivalent). The standalone npm `gwt` CLI (`@rozsazoltan/gwt`) runs `git-wt` in a child process and cannot change the parent shell directory. After a switch, confirm `pwd` / `git rev-parse --show-toplevel`; if the shell stayed in the main checkout, use `(cd <worktree> && ...)` or `git -C <worktree> ...`, or `pnpm test` will test the wrong tree.

## Create and remove

- `gwt switch --create <branch> --base origin/master` - create and switch to a new worktree
- `git-wt remove --foreground --yes --force-delete <branch>` - remove a clean worktree and its branch
- Never remove the main worktree, the current worktree, or a worktree with uncommitted changes.

## VS Code

- A VS Code window opened on the main checkout does not follow `gwt switch`/`cd` shell directory changes; its Explorer, search, Git panel and tasks stay on the main checkout.
- Open the main checkout in one window.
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
