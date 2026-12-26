# Windows rows of the notices batch (2026-12-26, evening)

PC sandbox profile `io.github.yor42.notices`, synthetic data, no debugging tool attached. Test build of commit 973ab3728 with the probe page and both constants on (debug, sha256 `fd201980...`). Temporary Start menu shortcut and link type `risutaniumnoticestest` (MC-16823). "Seen" means: the notice was found on the screen with our text, its pixels were saved, and the click was a real mouse click on it. "Open conversation" was read from the page before and after.

Another program on the PC posted notices every few seconds during the test. Windows shows one notice at a time, so ours sometimes waited behind them. Those tries are listed as "queued"; each row was repeated until our notice was on the screen.

| Row | Result | Observed |
|---|---|---|
| W1 permission | PASS | Empty profile and refused profile both read `granted` with no prompt. Camera, microphone and location stay `prompt` |
| W2 minimized | PASS | Seen with name, icon and text. Window in front, its conversation open, one click event, ledger `notified`. Two earlier tries queued |
| W3 covered | PASS | Another window in front and covering the app; then as W2 |
| W4 tray | PASS | Window not visible before; then as W2 |
| W4b waiting and reply | PASS | (a) A chat at its token limit with no question screen open: seen, the click showed the question. (b) Answered in the app: gone from the screen and from the list at once. (c) Reply of a chat that is not open: seen, the window comes forward, no chat opens (MC-16827) |
| W5 notification list | PASS | A listed notice clicked with the mouse opened its conversation, one click event. After a page reload: the window comes forward, no dialog, no page error |
| W6 (a) no shortcut | PASS | The web view's popup was seen minimized, covered and in the tray; nothing in Windows' list; each click reached the page |
| W6 (b) switched off while the app runs | PASS | Window visible: in-app toast, `notified`. Minimized and tray: no toast, `missed`, "notifications off". Waiting chat: no Windows notice. Switched on again: seen, clicked, `notified`. No restart needed |
| W7 quit | PASS | See below |
| W8 long text | PASS | The longest reminder the app accepts was used (1971 characters; 4000 are refused): 500 characters shown, the markup is text, no button. A 4000-character notice posted by the page itself was cut to 1174 characters (3500 bytes) and accepted |
| W9 after Quit | PASS | Reminder and reply stay listed, the waiting notice is gone. A click starts the app, which opens no conversation and asks nothing. A notice of an older run clicked while the app runs: the window comes forward, nothing else |
| P7 login entry | PASS | See below |
| H1 hidden start | PASS | See `../2667/H1.md` |

## W7

Control: the older scratch build that keeps notice objects hung in its first run; the saved stack shows a `ToastNotifier` released while the process was ending.

| Runs of the final build | Time until the process was gone |
|---|---|
| 3 without notices | 136 to 201 ms |
| 5 with a notice posted just before (3 on the screen, 2 queued) | 129 to 164 ms |
| 3 with one timed out or queued and one waiting | 143 to 270 ms |
| 3 after a click | 148 to 157 ms |
| 1 end of the Windows session (`WM_ENDSESSION`), 1 restart | 149 ms, 129 ms |

No run hung. Each start followed the end of the run before it. The limit was 5 s and 2 s more than the slowest run without notices.

## P7 (MC-16821)

The app wrote one entry, for the current user only: the path of the test build and `--autostart`. Its stored command line was run as it stands.

| Setting | Result |
|---|---|
| Tray on | Hidden; `atBoot` true, no token and no flag left in the app |
| Tray on, full screen saved | Hidden |
| Tray off | Shown (MC-13305) |
| Tray icon forced to fail (separate scratch build) | Shown |

**Flash.** In each of the six hidden starts the main window was visible before it was hidden: 0.46 to 0.52 s in five of them, 1.57 s in one (debug build, 1 ms polling).

Switching the entry off removes it from the Run list, but Windows' `StartupApproved` list keeps a value named `RisuTanium`. The test removed that value. Afterwards all three startup lists were identical to before (checksums).

## Observed, not part of this change

A chat that is open when the app goes to the tray still counts as on the screen, because the page stays `visible` there. Its finished reply posts no notice. This is the known gap of #2580.
