# Git Worktrees

- Keep worktrees at the configured location: OpenCode's `worktree.directory`, or Worktrunk's global `worktree-path` template. Worktrunk's global config is `~/.config/worktrunk/config.toml` (XDG); verify the effective `worktree-path` with `wt config show`.
- Worktrunk may place worktrees outside the repository, for example `.../.worktrees/<owner>/<remote-repo>/<branch>`. Do not assume `<repo>/.worktrees/<name>`.
- Windows and WSL have separate Worktrunk configs and `worktree-path` values, so do not reuse one side's absolute path on the other.
- Never create worktrees in temporary directories or outside the configured location.
- Inspect `git worktree list --porcelain` before creating, removing, or reusing worktrees.
- Use descriptive, filesystem-safe branch names. Avoid collisions.
- Add `.worktrees/` to the repository `.gitignore` only when a repo deliberately keeps worktrees inside the checkout; a global `worktree-path` outside the repo needs no ignore entry.
- Never remove or overwrite existing worktrees, branches, or uncommitted changes without explicit approval.
- Create and switch worktrees with `wt switch --create <name> --base <ref>` when Worktrunk is available. Do not assume the worktree will be at `<repo>/.worktrees/<name>`.
- Never run `wt merge` or `wt remove` without explicit approval: `wt merge` squashes and removes the worktree by default, and `wt remove` deletes the branch if merged.
- Prefer Worktrunk or OpenCode built-in worktree tools. Use `git worktree` commands only as a fallback.
- Keep `wt` on the PATH of the process that runs OpenCode. Worktrunk runs where it is installed: install and configure it inside WSL if OpenCode's shell runs there, not only on Windows.
