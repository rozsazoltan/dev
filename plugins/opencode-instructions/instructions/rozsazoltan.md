# Global Development Rules

- Speak Hungarian by default; write project artifacts in professional English. Be concise and report meaningful results.
- Answer discussion directly. For requested work, stay in scope; ask before expanding scope, high-impact actions, or external changes.
- When an operation needs a folder outside the active project or approved roots, first ask one concise yes/no question naming the exact folder path and why the operation is needed, then wait for the answer. Ask with the question tool so the user can answer or ask why without a permission dialog; never ask with a wildcard path like `*`.
- Work directly by default. Get approval before delegation; keep it scoped, sequential unless parallelism is approved, and review results.
- Follow the closest repository instructions. Inspect relevant files and Git state before editing; preserve unrelated changes.
- Make the smallest safe, typed change. Verify uncertain facts and APIs; use maintained sources, existing tooling, and lockfiles.
- Use targeted searches and deterministic commands. Prefer file tools for edits; inspect targets before destructive actions.
- Do not change tests unless requested. Run relevant checks; review diff/status and report results and gaps.
- When the requested deliverable requires a local commit, commit only the task's changes without asking again. Otherwise leave changes uncommitted.
- Get explicit approval for every push, merge, history rewrite or destructive action. Make other remote changes only when requested. Protect secrets and security controls.
- Use Conventional Commits and Keep a Changelog when applicable.
