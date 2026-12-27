# #2924 + #2580: Windows and Note 9 rows

## Windows

Build: desktop debug build of 8b06ccfa1 (the commit Gate 2 read) plus a scratch probe that hands page modules to the test script. exe sha256 `a599265b6273504993255db1483f7ad51b2c560f2ded05f98a4306451268adf1`. The later commit 3afaeee06 changes a test file and documents only.
Setup: test identifier `io.github.yor42.speakerown` with its own new data folder, synthetic assistant and texts, one loopback server for the chat model and the voice (a quiet 2.5 s tone for each sentence), Windows 11, Korean UI, 2026-12-27. Both levels at After reply. "Requests" are those the voice server received; texts were compared for repeats.
Driven from the page through the app's own functions and buttons; close to tray through the measurement command, Quick Chat through its shortcut event, the way back through a second start of the app.

| Row | Observed | Result |
|---|---|---|
| P1 Quick Chat reply, "Open full chat" while playing | The reading went on in the full chat with one Stop bar; Stop ended it. 7 requests up to Stop, no repeat, none after it | PASS |
| P2 Quick Chat opens over a playing full chat | The reading went on; the bar shows in Quick Chat, the copy below is inert; focus in the Quick Chat input. 6 sentences, 6 requests | PASS |
| P3 Esc while playing | Stopped at once; 3 requests at Esc, 3 six seconds later and after reopening | PASS |
| P3 Esc before the reply ends | The reply was finished and saved, 0 requests, silent after reopening; Read aloud then worked | PASS |
| P4 close to tray while playing | Window hidden, page reports the tray, reading stopped; 3 requests at close, 3 after the return | PASS |
| P4 close to tray before the reply ends | Finished and saved, 0 requests, silent after the return; Read aloud then worked | PASS |
| P5 minimize while the full chat reads | Minimized is not the tray; requests went on (3, then 6, 7 at the end), no repeat | PASS |
| P6 (a) Settings while the voice is heard | Went on to the last sentence: 6 sentences, 6 requests, nothing after closing | PASS |
| P6 (b) Settings while the reply is written | 0 requests behind Settings; read once after closing (4 of 4), not again at a second visit | PASS |
| P7 finished reply in the tray | One notice for a Hybrid reply (and no voice), one for a roleplay reply | PASS |
| P7 token question in the tray | One notice, closed on return with the question open; one again when the window went back to the tray, closed on return; answering finished the send | PASS |
| P8 login start (`--autostart`) and a reload in the tray | The page reports the tray in both, and visible after the return | PASS |

Notices were observed as the page's `Notification` objects and their `show` and `close` events. Whether Windows drew a toast was not looked at.

### Reading while the reply is written

The app allows this only for known providers. These rows ran on a second desktop build of the same commit with one scratch line that lets the loopback server count as one; the product code has no such switch.

| Row | Observed | Result |
|---|---|---|
| P9 (a) Quick Chat at "As the reply is written", "Open full chat" while the reply is written | Reading began while the reply was written and went on in the full chat. 8 sentences, 8 requests | PASS |
| P9 (b) The full chat reads early, Quick Chat opens over it, Esc before the reply ends | Went on in Quick Chat; Esc stopped it (3 requests, none after); the reply was finished and saved | PASS |
| P9 (c) Quick Chat at "On demand" opens before the first sentence | 0 requests, also after the reply was finished | PASS |

Not run on the PC: the settings button of a notice, macOS and Linux.

## Note 9 (29f3cde9193f7ece, Android 10)

D1 to D4 are the open rows of #2923; D5 is new. Debug APK of 8b06ccfa1 with the same scratch probe and switch, sha256 `7cb6939a069ecd294a86379e6eeefd51d0f9fc2e8d1fe6280362da7f4625aeec`. Wi-Fi off, loopback server over USB, synthetic data. Run by a device agent; the server log was checked again for repeated sentences: none.

| Row | Observed | Result |
|---|---|---|
| D1 device voice while the reply is written | Reading from 4.8 s, the reply ended at 16.8 s, the reading at 39 s; 8 sentences given to the phone's speech engine; no notice | PASS |
| D1 cost, a reply of about 54,000 characters | Long tasks (over 50 ms) while it was written: 14, median 55 ms, longest 70 ms. With reading after the reply: 3, 77 ms. One reading pass by itself was not measured, so the 25 ms mark of #2923 is not confirmed | measured |
| D2 server voice while the reply is written | 6 of 8 requests came before the reply ended; each sentence once | PASS |
| D3 HOME during early device speech | Stopped within about 1 s, no notice, silent after the return, the reply was finished | PASS |
| D4 real tap on Stop while the reply is written | Stopped; the reply was finished and not read; no keyboard | PASS |
| D5 (a) Settings while the voice is heard | Went on to the last sentence, 6 of 6, none twice | PASS |
| D5 (b) a reply finishes behind Settings | No request there; read once after closing (4 of 4), not again at a second visit | PASS |

Two first sends of D1 are void: the conversation had no assistant. Settings was opened and closed by page script; only the Stop of D4 was a real tap. The sound itself was not listened to. The app with its synthetic data is still on the phone; the lease was released with the end state equal to the start.
