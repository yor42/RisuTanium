# Live rows of #2888, 2026-12-25

Two runs on this PC with synthetic files. Real `server.cjs`, the app's Vite page and Chrome behind a loopback-only proxy, one scratch save folder. Changes were written with the app's own `journaledWrite`; the disk was read after each step. The surfaces are the real components, mounted in the running page with real mouse and key input; they were not reached through the app's menus.

- **Run 1**, on the code Gate 2 round 1 read: 13 of 16 rows passed. Two failures were the script (Korean page, English patterns), one a wrong expectation (the single Undo before it takes a place in the history). A row that passed showed a defect: after Cancel in a 52-row list the focused button was 3,000 px off screen. Fixed as L1 in the fix round.
- **Run 2**, on the fixed code: 16 of 16 passed.

| Row | Seen in run 2 |
|---|---|
| R1 limit 2, reply with 4 changes | The press restores nothing and shows the notice. Cancel changes nothing. "Undo the rest" restores the 2 kept files; the result repeats the notice |
| R7a the same by keyboard | Enter opens the panel and it has focus, Tab reaches "Undo the rest", Enter restores, the result has focus |
| R2 a kept file edited by hand, 1100 and 360 px | Notice, then the changed-files panel with the notice. Skip keeps the edit. No overflow, buttons 44 px high |
| R2b notice left open, next reply makes 2 changes at limit 2 | Both keep their Undo. "Undo the rest" then says "Nothing was restored." and changes no file |
| R8b another conversation with a scheduled reply | The panel is gone |
| R4 one change of a trimmed reply left | Reply button and step button; the reply button asks first |
| R5 failed scheduled run | "at least 2 files", and the notice says "run" |
| R6a a 0.1.4 server and page (5c72b686f) on the same save folder | Lists the new entries as undoable; its own reply Undo works |
| R6b a reply written and trimmed by 0.1.4 | No notice, as documented |
| R6c a new-build reply trimmed by 0.1.4 | Notice |
| R3 limit 52, reply with 55 changes | Panel on screen with focus; after Cancel the button is. After "Undo the rest" and the reload the result was still on screen |
| R7b a single Undo near the top | Focus and scroll stay. The result line is below the visible part, as before #2888 |
| R8a steps replaced at once by another reply's | No panel, no result |

Not run: the desktop app window (R8a used the same step list on the Node page), a folder grant, a screen reader, the menus that lead to these surfaces, 0.1.4 and the new build open at the same time.
