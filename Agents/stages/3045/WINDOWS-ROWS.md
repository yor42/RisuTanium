# #3045: checks on Windows, 2026-12-27

Windows 11 Pro 10.0.26300. Debug build of db96ff8a8 plus a measuring probe, own identifier `io.github.yor42.desktoolsa`, empty profile, exe sha256 `ffa2c26d8760c8d7faefa1a5b533f4f782cc7c53aae0a3666a3ba3458fcc0ecd`. Fake model on 127.0.0.1:18345 (custom endpoint, pinned to the preset) and fake MCP server on 127.0.0.1:18346 with one tool, `note_save`, ticked for the run. The window was hidden, minimised and quit through the app's own handlers, not by hand.

| Row | State of the window | Observed | Result |
|---|---|---|---|
| W1 | hidden in the tray (`visible=False` before and after) | Due 21:20:00. The server was connected at 21:20:00.09, the model asked at .17, `note_save` called once at .24, the answer asked at .25. The reply is stored with the step `note_save: ran` and the server `Synthetic notes`, 1 call, 0 failed | pass |
| W2 | minimised (`minimized=True` before and after) | Due 21:21:00. Same order, one tool call, the reply stored with the same step and server | pass |
| W3 | quit 10 s after the due time 21:22:00, after the tool call and before the answer | After the restart the run reads `failed`, reason `interrupted`, attempts 1. No reply was stored and nothing was called again. The staying notice holds the run with the server `Synthetic notes` and the tool `note_save`; the notice of the failed run shows as well | pass |

Also seen: the first two runs failed with `provider error`, because the synthetic setup had no endpoint selected; the request never reached the fake model. Both happened with the window in the background or the tray, and their notices ("ended without a reply", "failed") were still on screen several minutes later, after the window came back.

Not covered: hours in the tray, sleep and wake of the PC, a crash instead of a quit, a refused step in the real app, a private or http-by-name server in the real app, macOS and Linux.
