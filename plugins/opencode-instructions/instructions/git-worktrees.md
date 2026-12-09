# Git Worktrees

- Create and switch worktrees with `wt switch --create <name> --base <ref>` when Worktrunk is available.
- The configured `worktree-path` decides where the worktree is created; it may be outside the repository. Do not assume `<repo>/.worktrees/<name>`.
- Do not override `worktree-path` with `--path` unless the user asks.
- Inspect `git worktree list --porcelain` before creating, removing, or reusing worktrees.
- Add `.worktrees/` to the repository `.gitignore` only when the repo deliberately keeps worktrees inside the checkout.
- Never remove or overwrite worktrees, branches, or uncommitted changes without explicit approval.
- Never run `wt merge` or `wt remove` without explicit approval: `wt merge` squashes and removes the worktree; `wt remove` deletes the branch if merged.
- Prefer Worktrunk or OpenCode built-in worktree tools. Use `git worktree` commands only as a fallback.
