# Git Worktrees

- Keep Git worktrees under `<repo>/.worktrees/<name>`, using configured `worktree.directory`.
- Never create worktrees in temporary directories or outside configured location.
- Inspect `git worktree list --porcelain` before creating, removing, or reusing worktrees.
- Use descriptive, filesystem-safe worktree names. Avoid collisions.
- Ensure `.worktrees/` is excluded by repository `.gitignore`.
- Never remove or overwrite existing worktrees, branches, or uncommitted changes without explicit approval.
- Create and switch worktrees with `wt switch --create <name> --base <ref>` when worktrunk is available; its `worktree-path` template already yields `<repo>/.worktrees/<name>`.
- Never run `wt merge` or `wt remove` without explicit approval: worktrunk merges squash and remove the worktree by default.
- Prefer worktrunk or OpenCode built-in worktree tools. Use `git worktree` commands only as a fallback.
- Keep `wt` on the PATH of the process that runs OpenCode (inside WSL, not only on Windows).
