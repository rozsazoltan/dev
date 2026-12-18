# Git Worktrees

- Create and switch worktrees with `git-wt switch --create <name> --base <ref>`. If Worktrunk is unavailable, stop and report instead of using raw `git worktree add`. `gwt` is the user's alias; use `git-wt` in commands that must work without shell aliases.
- Create worktrees only in the centralized location, grouped by owner, remote repository, and sanitized branch; keep `.worktrees/` out of `.gitignore`.
- Use filesystem-safe branch names; the worktree path is derived from the sanitized branch.
- Use the configured `worktree-path`; pass `--path` only when the user asks.
- Inspect `git worktree list --porcelain` before creating, removing, or reusing worktrees.
- Get explicit approval before removing or overwriting worktrees, branches, or uncommitted changes.
- Get explicit approval before `git-wt merge` or `git-wt remove`: `merge` squashes and removes the worktree; `remove` deletes the branch if merged.
- Agents work in their own worktrees. The main worktree is the user's home base; leave it on its current branch.
- If you believe you are in the wrong Git directory, stop and offer to switch to the correct one before continuing. A path containing a `.worktrees` segment followed by `<owner>/<repo>/<worktree>` is a linked worktree, not the main worktree. If the current session should use the main worktree, offer to switch to `<base>/<owner>/<repo>`, where `<base>` is the path before `.worktrees`. Derive `<base>` from the current path and do not hardcode `/github` or `D:\github` (WSL example: `/github/.worktrees/owner/repo/feature` -> `/github/owner/repo`; Windows example: `D:\github\.worktrees\owner\repo\feature` -> `D:\github\owner\repo`). Wait for confirmation before switching.
- Keep each worktree on the host that created it; repair or move it only from that host.
- Run `git-wt step relocate` with explicit branches after `--dry-run`; it can move the main worktree.

## Testing guidance

- When the user asks how to test, name the exact branch and worktree path, give commands that run from the main worktree, and explain the reason in one short sentence.
- The user tests from the main worktree without changing its branch or directory.
- Run commands against the worktree path: `git -C <worktree> ...`, `npm --prefix <worktree> ...`, or a subshell `(cd <worktree> && ...)`. The main terminal stays in the main worktree.
- In VS Code, add the worktree under test as a folder to the existing workspace; keep one window.
