# #2823 live PC rows, 2026-12-24

Setup: worktree `claude/nodeundo` on 34f043794 plus the uncommitted diff; `util/devServer.mjs` (real `server.cjs` on 127.0.0.1:6603, Vite on 6293, scratch data and workspace root under `%TEMP%\nodeundo-run`); Chrome through `launch-chrome.mjs` (loopback-only proxy); desktop CDP, not a device. English UI; the locales were not looked at live.

Not real in these rows: no runner was paired. The `scheduleRunner` field of the `/api/caps` answer was rewritten to `true` over CDP so that the page offers Utility. The journal entries were written by the real `journaledWrite` with run ids from the real `schedRunId`, not by a scheduled run. In N5 the failed run was reported by calling `holdRun`, not by a runner.
Real: the server, the file writes, the journal, the settings screen, the Undo controller, the conflict panel and the notice.

| Row | Observed | Result |
|---|---|---|
| N1 labels | Two-file scheduled run: "Scheduled run" once and "Undo this run". One-file run: the label and its step Undo. Attended two-file reply: "Undo this reply", no label | pass |
| N2 undo a run | Both files on disk went from v1 to v0, the attended files stayed v1, "Restored 2 of 2 files.", the rows then read Undone | pass |
| N3 conflict | A file edited after the run opened the panel (Restore anyway, Skip changed files, Cancel). Skip restored the other file; the edited one was untouched | pass |
| N4 two pages | After page A undid the run, page B still showed the button. Its press answered "Nothing was restored.", no file changed, and its list refreshed to Undone | pass |
| N5 open list and notice | A run written by the other page was absent from the open list until it was reported, then appeared. The notice wrapped without clipping at 1100 and 390 px. After closing the notice the run was still listed, and Undo restored both files | pass |
