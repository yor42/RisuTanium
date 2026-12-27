# #2925: Windows and Note 9 rows

## Windows

Build: desktop debug build of ed4ad1192 plus a scratch probe that hands page modules to the test script. exe sha256 `34f1a8f22114a9f85f12ff98c2cfc3cb75468219f5454162f231bf661c17a85d`. The application code is the one Gate 2 read (596b36798) merged with main 02b3cda2b; after Gate 2 only two test files were changed.
Setup: test identifier `io.github.yor42.voiceindtest` with its own new data folder, synthetic assistant, texts and picture, one loopback server for the chat model and the voice (a quiet 2.5 s tone for each sentence, sent after 0.3 s), Windows 11, Korean UI, 2026-12-27, reading at After reply. The page was sampled every 25 ms; times are from the page and the server log on one clock. Driven by script, not by hand. The sound was not listened to.

| Row | Observed | Result |
|---|---|---|
| W1 server voice, no picture | Phase "playing" from the first request; an empty place beside the title until the sound arrived; the mark came with the first sound, gone at the end of the third sentence | PASS |
| W2 server voice with a picture | The mark sits on the lower right corner of the picture, is `aria-hidden`, its three bars run; the picture's text is unchanged (screenshot) | PASS |
| W3 style | "Calm" and own text arrive as `instructions`; with a blank own text or no style the request has no such member. The bodies hold input, model, response_format, voice and nothing of the persona | PASS |
| W4 movement during a reading | Switch off: the mark stays and stands still, the reading goes on; the same with the app's reduced motion setting; moves again after each. All 5 sentences requested, none twice | PASS |
| W5 slow server (2.5 s for each sentence) | No mark while waiting for the first sound; the mark goes between two sentences and comes back with the next | PASS |
| W5 server error (500) | No mark at any time; the usual error notice | PASS |
| W6 device voice (Web Speech) | The mark 0.3 s after the hand-over, off for 0.25 s between the sentences, gone at the end. So this engine reports its start | PASS |
| W7 Stop | The mark was gone at the next sample (12 ms) | PASS |
| W8 Quick Chat over the full chat | The mark is on the picture in Quick Chat; the copy in the full chat behind it is inert (screenshot) | PASS |
| W9 Voice section | Six styles, the own text field and the switch, nothing cut off (screenshot); with a device voice the style is hidden and the switch stays; Test voice sends the chosen style | PASS |
| W10 restart | Style, own text and the switch are read back from the voice file | PASS |

One earlier W1 run is void: the start message of a new profile covered the page.
Incident: before this build existed, the #2924 test app was started by mistake for under a minute. It came with a copied build folder and wrote a synthetic setup into its own test data folder (`io.github.yor42.speakerown`). Nothing was read from that run.

## Note 9 (2ac80128013f7ece, Android 10)

Debug APK of ed4ad1192 with the same scratch probe, sha256 `5999e1447210e8417f35cc80be35968b3117eb02d40cd9bce5f6663252cd0740`. Wi-Fi off, loopback server over USB, synthetic data, English UI, 2026-12-27. Run by a device agent; the server log and the screenshots of D2 and D6 were checked again.

| Row | Observed | Result |
|---|---|---|
| D1 device voice, no picture | The mark beside the title for each of 3 sentences, first 35 ms after the phone's engine took the text; the empty place between sentences (about 50 ms); gone at the end | PASS |
| D2 server voice with a picture | The mark on the lower right corner of the picture, after the first sound was sent; "calm" arrives as `instructions`, without a style there is none | PASS |
| D3 movement | Still with the switch off and with reduced motion, moving otherwise; all 5 sentences requested | PASS |
| D4 real tap on Stop reading | The mark went within about 0.5 s of the tap command and stayed away; no request after it (4 of 8) | PASS |
| D5 HOME during a device voice | The reading ended, no mark and no notice after the return; sentences 2 to 8 were never spoken | PASS |
| D6 Voice section | Style list and switch readable, nothing cut off; no style list with a device voice; a real tap turned the switch off, and it was still off after the app was killed and started again | PASS |

Limits: the sound was not listened to. logcat has no line for the engine's own start report, so D1 compares with the engine's work on the text. In D5 HOME came close to the end of the first sentence. Only the Stop of D4 and the switch of D6 were real taps.
A first run on the other Note 9 (29f3cde9193f7ece) stopped at setup and ran no row: the reset helper was started while the app was uninstalled after a signer mismatch. That phone was released as needing a reset; its old synthetic app data is gone.
