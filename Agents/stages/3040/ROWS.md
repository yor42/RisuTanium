# #3040: Windows rows (2026-12-27)

Build: desktop debug build of ff1871644 plus a scratch probe that hands page modules to the test script. The later fix commit 5c5b38128 changes test files only. exe sha256 `75c43c0b574f501b5a1467ee50c5f8ee3de49a9b4c62c944eca2714002ab9de9`.
Setup: test identifier `io.github.yor42.notices` with its own data folder (checked before the first start: no profile, shortcut or link type existed), synthetic characters Alfa, Bravo and Charlie, a loopback reply server, Windows 11, Korean UI.
Clicks are real mouse clicks. "Front" is the window state read after the click.

| Row | Clicked | Result |
|---|---|---|
| Character chat, window minimized | on screen | PASS: "Alfa two" open (it was not the current chat), window restored. The one reading after the click said not in front |
| Character chat, window minimized | in the list | PASS: "Alfa two" open, window in front |
| Character chat, window covered by another | on screen | PASS: "Alfa two" open, window in front |
| Character chat, app in the tray | on screen | PASS: window shown and in front, "Alfa two" open |
| Covered window, another chat's reply running, unsent text, open dialog | in the list | PASS: the running reply finished with 90 of 90 parts, the text was still there, the dialog stayed open |
| Deleted chat, minimized | in the list | PASS: the character's current chat opened, no error, window came forward |
| Deleted character, minimized | in the list | PASS: the screen stayed as it was, no error, window in front |
| Hybrid reply, app in the tray | in the list | PASS: window shown, the conversation open with its reply |
| Utility reply, Settings open, minimized | in the list | PASS: Settings left, the conversation shown |
| Deleted Utility conversation, minimized | in the list | PASS: the screen stayed as it was, no error, window in front |

The page logged no window error and no unhandled rejection in any row.

Notes
- Windows shows one notice at a time. Ours sometimes came up more than a minute late, while the list already held it. Two attempts (one covered, one tray) ran out of waiting time and were clicked when the notice came up.
- One attempt at the deleted-conversation row looked for the wrong title and clicked nothing; it was repeated.
- A script that I took for read-only wrote and removed the `Enabled` value in the notification settings of the test identifier only. The value is gone.

Cleanup: the test shortcut and the test link type are removed; the installed app's link type and the startup lists are the same as before. The test left no Run entry. Left in place: the two synthetic data folders of `io.github.yor42.notices` under %APPDATA% and %LOCALAPPDATA%.

Not tested by hand: the Node page in a browser (unit tests only).
