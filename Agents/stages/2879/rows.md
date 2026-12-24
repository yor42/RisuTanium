# #2879 live PC rows, 2026-12-25

Setup: the real `server.cjs` on 127.0.0.1:6612 and Vite on 6312, both from the worktree (plan of `util/devServerNode.mjs`), started separately so that a server restart does not reload the page. Data folders under the session's scratch folder. Chrome through `launch-chrome.mjs` (loopback only), driven over CDP, not a device. Two synthetic assistants, Alpha and Beta, with their workspace folders switched on.

Not real in these rows: no model and no schedule runner. The changes went through the app's own `journaledWrite`, called over CDP, one replaced file per change. The approval card was the real component, mounted in the running page with a synthetic request. No production build was used.
Real: the server and its log, `/api/caps`, the workspace files, the journal and its copies, the page load work, the Undo list function and Undo.

| Row | Observed | Result |
|---|---|---|
| L1 changes `60`; Alpha 55 changes, Beta 30 | Start line with 60; lists of 55 and 30; 85 copies, none missing | pass |
| L1b undo Alpha's oldest change | `a00.md` on disk is back to its first content | pass |
| L1c approval card, English, 390 px | The new sentence, no overflow | pass |
| L2 typo `2OO` on a copy of the L1 data | The invalid-value line, then the start line with 50 | pass |
| L3 load a page after L2 | Alpha 50 (oldest `a05.md`), Beta 30, 80 copies, none missing | pass |
| L4 changes `20` on a copy of the L1 data, one page load | Both at their newest 20, 40 copies; every workspace file unchanged; undo of Beta's newest restores the file | pass |
| L5 control, no variable, on a copy of the L1 data | One log line with the defaults; Alpha 50, Beta 30 | pass |
| L6 page open at `60` with 60 changes, server restarted at `100` | One change on the open page: still 60, the oldest gone. After a reload, one more change: 61 | pass (the accepted limitation MC-16206, as the readme says) |
| L7 misspelled `RISU_WORKSPACE_UNDO_MAX_CHANGE=200` | Only the start line, with 50 | pass |
| L8 bytes set to sixteen nines | No invalid-value line; start line with 9007199254740991 bytes | pass |

Not seen: the card in the seven other languages (the harness did not switch the page's language), the limit in days, a schedule runner, 100 full assistants.
