# Git Worktrees

## Workspace and write boundaries

- For read-only work, inspect the current checkout without creating or switching worktrees.
- For edits, inspect `git worktree list --porcelain`, the branch and `git status --short --branch`. Keep the developer's main checkout and branch unchanged except for the initial setup below or an explicitly requested Worktrunk promotion.
- For requested setup of a new repository, work directly in the main checkout through the first commit. Verify that HEAD is unborn, there are no local or remote branches, and no existing files or staged changes would be overwritten. If a configured remote cannot be verified, ask before initializing. After the first commit, use a linked worktree for further changes.
- For the active repository only, treat `<base>/.worktrees/<owner>/<repo>/` as an approved workspace root. Derive it from the main checkout `<base>/<owner>/<repo>` and verify the resolved destination stays inside that root.
- Without asking, continue in the task's linked worktree, reuse a clean worktree for the requested branch, or create a fresh one from the intended base. Move only the agent session. Verify the repository, branch and status before writing.
- Leave unrelated work untouched. If the intended base is unclear, the requested branch has unrelated edits, or the destination is outside the approved root, ask once with the exact path and reason.
- If the session path already matches `.worktrees/<owner>/<repo>/<worktree>` but the directory is empty, missing `.git`, or reported as `prunable`, treat it as a broken linked worktree, not as the wrong directory. Do not fall back to the main worktree: check `git worktree list --porcelain`, repair it in place with `git worktree repair <path>`, verify the branch and status, and restore its files only after confirming there are no local changes. If its worktree metadata cannot be repaired, use Worktrunk to switch to or recreate the branch worktree. Wait for confirmation before switching elsewhere.

## Worktree operations

- Create worktrees with `git-wt switch --create <name> --base <ref>` and select existing ones with `git-wt switch <name>`. If Worktrunk is unavailable, stop and report instead of using raw `git worktree add`. `gwt` is the user's alias; use `git-wt` in commands that must work without shell aliases.
- Create worktrees only in the centralized location, grouped by owner, remote repository, and sanitized branch; keep `.worktrees/` out of `.gitignore`.
- Use filesystem-safe branch names; the worktree path is derived from the sanitized branch.
- Use the configured `worktree-path`; pass `--path` only when the user asks.
- Inspect `git worktree list --porcelain` before removing a worktree.
- Get explicit approval before removing or overwriting worktrees, branches, or uncommitted changes.
- Get explicit approval before `git-wt merge` or `git-wt remove`: `merge` squashes and removes the worktree; `remove` deletes the branch if merged.
- Keep each worktree on the host that created it; repair or move it only from that host.
- Run `git-wt step relocate` with explicit branches after `--dry-run`; it can move the main worktree.

## Testing guidance

- When the user asks how to test, name the exact branch and worktree path, give commands that run from the main worktree, and explain the reason in one short sentence.
- The user tests from the main worktree without changing its branch or directory.
- Run commands against the worktree path: `git -C <worktree> ...`, `npm --prefix <worktree> ...`, or a subshell `(cd <worktree> && ...)`. The main terminal stays in the main worktree.
- In VS Code, add the worktree under test as a folder to the existing workspace; keep one window.
