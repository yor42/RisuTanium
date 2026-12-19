BLOCKED NEEDS GRANT

## Summary
The first repository Write (SchedJson.kt) was denied by the PreToolUse hook: "invalid or ungranted request; role=sonnet-coder; session=69ece2a7-d7a9-56cc-851e-cdf83aedcb77; agent=a1c13e12bdff64d5f; path=...\.claude\worktrees\b2a\...\SchedJson.kt; cwd=C:\Projects\RisuAI; worktree=none". The hook sees checkout C:\Projects\RisuAI and does not treat the b2a worktree as this session's own worktree. No repository file was written; no retry, no shell workaround.

## Identity to register
session=69ece2a7-d7a9-56cc-851e-cdf83aedcb77; agent=a1c13e12bdff64d5f; role=sonnet-coder; hook repository root=C:\Projects\RisuAI.

## Exact files needing a grant (all new, under C:\Projects\RisuAI\.claude\worktrees\b2a\src-tauri\gen\android\app\src\)
- main\java\io\github\yor42\risutanium\SchedJson.kt
- main\java\io\github\yor42\risutanium\SchedFiles.kt
- main\java\io\github\yor42\risutanium\SchedDue.kt
- test\java\io\github\yor42\risutanium\SchedJsonTest.kt
- test\java\io\github\yor42\risutanium\SchedFilesTest.kt
- test\java\io\github\yor42\risutanium\SchedDueTest.kt
- test\resources\sched\json-vectors.json
- test\resources\sched\gen-json-vectors.mjs

## State
- Plan, g1 context and MC-13600..13605 read; design settled (SchedJson tree codec; SchedStore with FsOps/lock/install rules in SchedFiles; SchedDue with validator, sync, clear, read and a minimal ClaimMarks interface for the claims-side marks).
- cargo fetch --locked for the android target finished (exit 0); android-prepare.mjs not yet run (gitignored outputs only).
- Resume the SAME instance after registering the grant.
