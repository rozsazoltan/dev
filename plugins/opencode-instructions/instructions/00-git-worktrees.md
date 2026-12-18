# Git Worktrees

## Workspace and write boundaries

- The main worktree is the developer's home base and must stay read-only for agents. Never directly edit, create, delete, or commit files in the main worktree, and do not run checkout, reset, clean, or other Git writes in it. Only an explicit developer-requested Worktrunk promotion may change the main worktree.
- The developer works from the main worktree and uses `gwt` commands to collaborate with agents. Agents work in their own linked worktrees and leave the main worktree on its current branch.
- All agent changes belong in the agent's linked worktree at `<base>/.worktrees/<owner>/<repo>/<worktree>`. Make every file modification and commit there.
- If you believe you are in the wrong Git directory, stop and offer to switch to the correct one before continuing. A path containing `.worktrees/<owner>/<repo>/<worktree>` is a linked worktree, not the main worktree; it is the intended agent workspace. The main worktree is `<base>/<owner>/<repo>`, where `<base>` is the parent directory of `.worktrees`. Derive `<base>` from the current path and do not hardcode `/github` or `D:\github` (WSL example: `/github/.worktrees/owner/repo/feature` -> `/github/owner/repo`; Windows example: `D:\github\.worktrees\owner\repo\feature` -> `D:\github\owner\repo`).
- When offering a directory switch, name the full target path explicitly. Switch directly to `<base>/.worktrees/<owner>/<repo>/<worktree>` when the agent's linked worktree is known, not merely to its main repository `<base>/<owner>/<repo>`. Do not move to the main worktree unless the developer explicitly chooses it. Wait for confirmation once, then move to that full linked-worktree path.
- If the session path already matches `.worktrees/<owner>/<repo>/<worktree>` but the directory is empty, missing `.git`, or reported as `prunable`, treat it as a broken linked worktree, not as the wrong directory. Do not fall back to the main worktree: check `git worktree list --porcelain`, repair it in place with `git worktree repair <path>`, verify the branch and status, and restore its files only after confirming there are no local changes. If its worktree metadata cannot be repaired, use Worktrunk to switch to or recreate the branch worktree. Wait for confirmation before switching elsewhere.

## Worktree operations

- Create and switch worktrees with `git-wt switch --create <name> --base <ref>`. If Worktrunk is unavailable, stop and report instead of using raw `git worktree add`. `gwt` is the user's alias; use `git-wt` in commands that must work without shell aliases.
- Create worktrees only in the centralized location, grouped by owner, remote repository, and sanitized branch; keep `.worktrees/` out of `.gitignore`.
- Use filesystem-safe branch names; the worktree path is derived from the sanitized branch.
- Use the configured `worktree-path`; pass `--path` only when the user asks.
- Inspect `git worktree list --porcelain` before creating, removing, or reusing worktrees.
- Get explicit approval before removing or overwriting worktrees, branches, or uncommitted changes.
- Get explicit approval before `git-wt merge` or `git-wt remove`: `merge` squashes and removes the worktree; `remove` deletes the branch if merged.
- Keep each worktree on the host that created it; repair or move it only from that host.
- Run `git-wt step relocate` with explicit branches after `--dry-run`; it can move the main worktree.

## Testing guidance

- When the user asks how to test, name the exact branch and worktree path, give commands that run from the main worktree, and explain the reason in one short sentence.
- The user tests from the main worktree without changing its branch or directory.
- Run commands against the worktree path: `git -C <worktree> ...`, `npm --prefix <worktree> ...`, or a subshell `(cd <worktree> && ...)`. The main terminal stays in the main worktree.
- In VS Code, add the worktree under test as a folder to the existing workspace; keep one window.
