# Git Worktrees

- Create and switch worktrees with `git-wt switch --create <name> --base <ref>` when Worktrunk is available. `gwt` is the user's alias; use `git-wt` in commands that must work without shell aliases.
- Worktrees live outside the repository in a centralized location, grouped by owner, remote repository, and sanitized branch. Do not create them under `<repo>/.worktrees/` and do not add `.worktrees/` to `.gitignore`.
- Use filesystem-safe branch names; the worktree path is derived from the sanitized branch.
- Do not override `worktree-path` with `--path` unless the user asks.
- Inspect `git worktree list --porcelain` before creating, removing, or reusing worktrees.
- Never remove or overwrite worktrees, branches, or uncommitted changes without explicit approval.
- Never run `git-wt merge` or `git-wt remove` without explicit approval: `merge` squashes and removes the worktree; `remove` deletes the branch if merged.
- Never run `git worktree add`. If Worktrunk is unavailable, stop and report; do not fall back to raw git.
- Do not switch, check out, or move the user's main worktree unless the user explicitly asks. The user selects the test worktree with `gwt switch <branch>`.
- A worktree belongs to the host that created it. Do not move or repair a Windows-owned worktree from WSL, or the reverse.
- `git-wt step relocate` can move the main worktree. Run it with explicit branches and `--dry-run` first; never run it bare.

## Testing guidance

- When the user asks how to test, name the exact branch or worktree, give the commands, and explain the reason in one short sentence.
- The user's home base is the main worktree. The user switches to the test worktree with `gwt switch <branch>`; do not switch the main checkout for them.
- The agent may run its own commands inside its worktree. Keep the user's session and main checkout unchanged.
- For a command that must run against another worktree without entering it, use `git -C <worktree> ...` or a subshell such as `(cd <worktree> && ...)` in bash. In PowerShell, use `Push-Location <worktree>; <command>; Pop-Location`.
