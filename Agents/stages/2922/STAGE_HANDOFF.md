# Stage handoff: #2922 (wiki statements wrong for 0.1.4), 2026-12-25

- Stage: PR #2946, content commit 7f46f47b170f1ebeeb4758f447926dacd9196f36. Tier 0, documentation only. Merging publishes the wiki.
- Decisions: no maintainer decision was needed and no MC entry was written. The pages describe 0.1.4 (5c72b686f). Statements already wrong before 0.1.4 were left to #2944.
- Changed: 14 pages under `docs/wiki`, listed in the PR diff.
- Checks: independent doc-verifier, three passes, last pass all correct. No builds or tests; CI skips these paths.
- Unresolved: #2942 (the bug-report export keeps Utility data; read from source, not run); #2944.
- Next stage: none. Lane A merges and removes the worktree.
