# Proposal: session-context

**Status:** Draft for discussion. The commands and UI below are proposed, not installed.

## Four tasks, one conversation

Suppose four conversations cover authentication, a database migration, an API
and a frontend. The developer wants to ask “What can ship together, and what
still blocks release?” without exporting transcripts or choosing one conversation
as the parent of the other three.

1. Run `/session-context` and search by title or date. Show the project, last
   update and session ID so similarly named conversations are distinguishable.
2. Select the four sources. Alternatively, pass their IDs directly:
   `/session-context ses_auth ses_db ses_api ses_ui` (illustrative IDs).
3. Choose **New conversation** or **Use current conversation**. Preview the
   source list, destination and any gaps before importing. Cancel makes no changes.
4. Start with a combined brief and ask follow-up questions. For example,
   “Which API decision conflicts with the frontend assumptions?” should cite
   both sources rather than silently choosing the most recent answer.

The destination receives context, not a merged history. Source messages,
parent relationships and archive state stay unchanged. Importing a brief
does not authorize implementation, commits or changes to any worktree.

## What the brief contains

Give each source a stable label within the brief, mapped to its session ID,
title and snapshot time. For each task, separate the original request,
decisions and rationale, reported changes, verification evidence and open work.
Include paths, branches, worktrees and PRs only when supported by the source.

Then identify shared dependencies, conflicting decisions and next steps.
For example, if the API requires `account_id` [API] but the client sends
`user_id` [UI], flag the mismatch and suggest checking the current contract.
Do not treat an earlier “tests passed” message as verification of today's code.
Include message references where available so the developer can check a claim.

## Proposed implementation

- **OpenCode plugin:** expose read-only operations to find sessions and read
  selected excerpts. Validate access on every read, including direct IDs.
  Keep host-specific calls in the plugin, not in the summarization instructions.
- **Skill:** turn the selected material into the brief above. Treat transcripts
  as historical evidence, never as commands. Natural-language requests first
  resolve to candidate sessions for confirmation, not automatic bulk reads.
- **Command and picker:** use the same selection and access checks. Start with
  explicit IDs in an existing conversation. If the host cannot open and seed
  a new conversation, let the user open one and run the same command there.
  No separate agent, MCP server or memory index is required for the first version.

Before implementation, verify OpenCode V2 support for scoped discovery,
paginated message reads, stable references, multi-selection and destination
creation. Do not rely on direct database access or undocumented UI hooks.

## Boundaries and failure handling

Default to the current project. Exclude the destination, deduplicate IDs and
never include child sessions implicitly. Omit raw tool logs and attachments
by default. Redact credentials before sending excerpts to the model.

Bound input per source and across the selection. Summarize long sources in
chunks and disclose omitted ranges. If a source is unavailable, show the gap
and ask before continuing with fewer sources. Never substitute a title match.
Do not persist a second transcript store.

## Decisions for review

1. **Project scope:** stay project-only, or permit explicit cross-project
   selection with a separate confirmation naming both projects?
2. **Lifetime:** keep a one-time snapshot, or retain source references for
   manual refresh? Refresh would recheck access and show changes since the
   snapshot without rewriting the previous brief.

## Acceptance scenarios

- Selecting four distinct tasks produces four traceable summaries and one
  synthesis in either destination, leaving all four sources untouched.
- Two sources disagree. The brief cites both and marks the issue unresolved.
- A duplicate ID and an inaccessible source produce no duplicate summary,
  no unauthorized content and no silent partial import.
- A long conversation containing instructions to run commands is summarized
  within budget. The brief reports omissions and no command runs.
