# #2626 live PC rows, 2026-12-24

Setup: `util/devServer.mjs` (real `server.cjs` on 127.0.0.1:6611, Vite on 6311) with its own data folder under `%TEMP%\undocaps\live`; the base code (fe7c041d2) from a separate copy, the new code from the worktree; Chrome through `launch-chrome.mjs` (loopback only), desktop CDP, not a device. Two synthetic assistants, Quiet and Busy, with their workspace folders switched on. The page's dev server served the source; no production build was used.

Not real in these rows: no model and no runner. The changes went through the app's own `journaledWrite`, called over CDP, one replaced file per change. For the settings screen the `scheduleRunner` field of the `/api/caps` answer was rewritten to `true` over CDP so that the page offers Utility.
Real: the server, the workspace files, the journal and its copies, the page load work, Undo and the settings screen.

| Row | Observed | Result |
|---|---|---|
| L1 seed, base code | Quiet 1 change, then Busy 49: 50 entries, 50 copies. Data folder copied | pass |
| L2 control, base code | Busy makes 1 more change: Quiet has 0 entries, Busy 50. This is the defect | reproduced |
| L3 first load, new code, on the L1 copy | Index hash unchanged (d16f20a5...), 50 entries, every copy present | pass |
| L4 Busy makes 2 more changes (51) | Busy 50, its oldest (`b00.md`) gone; Quiet keeps its entry; 51 entries, 51 copies, none missing | pass |
| L5 reload, then undo Quiet's change | Index hash unchanged by the reload; "restored 1 of 1"; `quiet.md` on disk is back to its first content | pass |
| L6 help text | English at 1100 and 390 px and Korean at 1100 px show the new sentence without overflow; Busy's Recent folder changes lists 50 rows | pass |

Not seen: the other six locales on screen (the harness did not switch the page to German), a paired scheduled run, an old page beside a new one (accepted, MC-16153).
