---
description: Add active worktrees to VS Code and remove merged or closed PR worktrees
---
Manage this repository's linked worktrees.

Safety:
- Never delete the main worktree or the worktree containing the current directory.
- Never delete a worktree with uncommitted changes.
- Keep worktrees with an open PR, no PR, or a detached HEAD.
- Ask for explicit confirmation before deleting. Skip the prompt only with `--yes`.
- Never use raw `git worktree remove`; use `git-wt remove`.
- Do not use `--force`; if removal refuses because of untracked or ignored files, keep it and report.
- If `gh` is unavailable, do not delete; report it. If `code` is unavailable, skip adding and report it.
- If no VS Code window is active, open the main worktree first with `code <main-worktree>`.

Steps:
1. Resolve the current worktree and list all worktrees:
   - `git rev-parse --show-toplevel`
   - `git worktree list --porcelain`
   Skip the main entry and entries marked `prunable`; report skipped prunable entries.
2. For each remaining linked worktree on this host:
   - Read `worktree <path>` and `branch refs/heads/<branch>`.
   - `git -C <path> status --porcelain` -> uncommitted when non-empty.
   - `gh pr list --head <branch> --state all --json number,state,mergedAt,url,headRefName` -> PR list.
   - If the `.git` file points to the other host's path style, skip and report.
3. Classify:
   - `KEEP`: current worktree, uncommitted changes, open PR, no PR, detached HEAD, or unreadable state.
   - `DELETE`: no uncommitted changes and a PR with state `MERGED` or `CLOSED`.
   - For a `CLOSED` PR, check `git log --oneline origin/master..<branch>`; if commits exist, mark `DELETE (closed, unmerged commits)` so the confirmation is explicit.
4. Print a compact plan with `ADD`, `KEEP`, `DELETE`, and `SKIP` lines. Include the PR URL for delete candidates.
5. Ask: `Delete these N worktrees and branches? [y/N]`. Proceed only on `y` or when `$ARGUMENTS` contains `--yes`.
6. Delete with:
   - `git-wt remove --foreground --yes --force-delete <branch>`
   If a removal fails, stop and report the exact error; do not continue blindly.
7. Add the remaining linked worktrees to the active VS Code window:
   - WSL: `code --add <path>`
   - Windows: `code --add <path>`
   One command per path; skip the main worktree and anything already removed.
8. Report added, kept, deleted, skipped, and failed counts. Answer in the user's language.
9. Always print a short navigation block, including with `--dry-run`:
   - `gwt switch` - interactive picker
   - `gwt switch <branch>` - direct switch
   - `gwt switch -` - previous worktree
   - `gwt list` - list worktrees
   Use `gwt`, not `git wt`; the Git subcommand cannot change the shell directory.

Arguments:
- `--yes`: skip the confirmation prompt.
- `--dry-run`: print the plan only; do not add or delete.
- Branch or path arguments: limit the operation to those worktrees.

$ARGUMENTS
