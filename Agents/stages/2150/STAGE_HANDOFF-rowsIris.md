# Stage handoff: rowsIris (Note 9 rows owed from PR #2818)

## Completed
- Debug APK of origin/main cb4424984 (SHA-256 5D60ABFE...83500F) built and run on Note 9 phone 1 with synthetic data; findings in `Agents/Findings-2026-12-24-iris-batch-rows.md`. Docs-only PR from `claude/rowsIris`.
- N9-1 (#2789) PASS, N9-2 (#2766) PASS, N9-3 (#2770) BLOCKED (no allowed route to a format-read-only conversation). No FAIL, no issue filed, no MC entry needed.

## Owed
- N9-3 read-only line look (needs a fixture generator or seeded conversation), N9-1 TalkBack note, novel-view delete, Quick Chat compact toast (desktop PC CDP row).
- Stale `node mock2.mjs 6280` (PID 4408, from 2026-12-21) still holds host port 6280, the lease's first CDP port; its owner should stop it.

## Next
- Lane A merges (docs-only; CI skips Agents/**). Scratch evidence stays under `%TEMP%\risu-b715\rowsIris`.
