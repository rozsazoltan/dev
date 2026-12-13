# Git Worktrees

- Create and switch worktrees with `git-wt switch --create <name> --base <ref>`. If Worktrunk is unavailable, stop and report instead of using raw `git worktree add`. `gwt` is the user's alias; use `git-wt` in commands that must work without shell aliases.
- Create worktrees only in the centralized location, grouped by owner, remote repository, and sanitized branch; keep `.worktrees/` out of `.gitignore`.
- Use filesystem-safe branch names; the worktree path is derived from the sanitized branch.
- Use the configured `worktree-path`; pass `--path` only when the user asks.
- Inspect `git worktree list --porcelain` before creating, removing, or reusing worktrees.
- Get explicit approval before removing or overwriting worktrees, branches, or uncommitted changes.
- Get explicit approval before `git-wt merge` or `git-wt remove`: `merge` squashes and removes the worktree; `remove` deletes the branch if merged.
- The main worktree is the user's home base. Leave it on its current branch; the user selects the test worktree with `gwt switch <branch>`.
- Keep each worktree on the host that created it; repair or move it only from that host.
- Run `git-wt step relocate` with explicit branches after `--dry-run`; it can move the main worktree.

## Testing guidance

- When the user asks how to test, name the exact branch or worktree, give the commands, and explain the reason in one short sentence.
- The agent may run its own commands inside its worktree. The user's session stays in the main worktree; the user enters the test worktree with `gwt switch <branch>`.
- To run a command against another worktree without entering it, use `git -C <worktree> ...`, bash `(cd <worktree> && ...)`, or PowerShell `Push-Location <worktree>; <command>; Pop-Location`.
