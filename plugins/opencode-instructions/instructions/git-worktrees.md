# Git Worktrees

- Create and switch worktrees with `wt switch --create <name> --base <ref>` when Worktrunk is available.
- Worktrees live outside the repository in a centralized location, grouped by owner, remote repository, and sanitized branch. Do not assume `<repo>/.worktrees/<name>` and do not add `.worktrees/` to `.gitignore`.
- Use filesystem-safe branch names; the worktree path is derived from the sanitized branch.
- Do not override `worktree-path` with `--path` unless the user asks.
- Inspect `git worktree list --porcelain` before creating, removing, or reusing worktrees.
- Never remove or overwrite worktrees, branches, or uncommitted changes without explicit approval.
- Never run `wt merge` or `wt remove` without explicit approval: `wt merge` squashes and removes the worktree; `wt remove` deletes the branch if merged.
- Prefer Worktrunk or OpenCode built-in worktree tools. Use `git worktree` commands only as a fallback.
