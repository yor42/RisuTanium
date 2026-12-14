STATUS: COMPLETE (legs 1, 2 run; leg 3 three attempts run, race lost/unclear). Observations only; orchestrator judges.

# R3e (Note 9 phone 2, 2ac80128013f7ece), run folder C:\Users\yor42\AppData\Local\Temp\risu-devphone2c\R3e
Tools: tools\a.ps1 (guard wrapper), shot.ps1, c.mjs, ins.mjs (copies of R3d, paths changed to R3e). Guard log adb-commands.log. Device clock ~5 s behind host/mock clock (logcat 13:42:49 vs mock response 13:42:54 host).

## Start
- net-status: `wifi_enabled=off associated=no validated=no`. apk-readback: `base_apk_sha256=2a48...d6ab match=yes` exit 0. `reverse --list`: empty. `reverse tcp:6317 tcp:6317` -> 6317. App pid 30895; `forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_30895` -> 6318.
- Mock leg1: Bash run_in_background, `--delay-ms 60000`, pid 25364 (pids.txt), `GET /__ping` -> {"ok":true,"mock":"openai"}. `logcat -c` via guard: exit 0.
- s01.png (read): phone on launcher home screen (no other app). Launched `am start -n .../.MainActivity`; s02.png (read): chat "Synthetic 1" open, empty message box. Typed text by finger tap in box + CDP Input.insertText; send by finger tap on the send arrow (855,1148 with keyboard up); HOME via `input keyevent KEYCODE_HOME`.

## LEG 1 (DV5b, delay 60 s)
- Typed "stop-me" (s03.png read). Send tap 13:39:35.9 host, HOME 13:39:36.5. Shade expanded 13:39:42 (5 s wait). s04.png (read, shot ~13:39:44): our card "RisuTanium 00:06 / Synthetic 1 / Generating a reply..." collapsed, chevron at (1007,832); no Stop.
- Tap 1: (1007,832) at 13:39:49.3 = chevron at the right of our own card (read s04 first). s05.png (read): card expanded, timer 00:14, chevron now up, "Stop" action at (540,1060).
- Tap 2: Stop (540,1060) at 13:39:56.9. s06.png (read): our card now "RisuTanium / Synthetic 1 / Stopped" (no timer).
- `statusbar collapse`, waited. At 13:40:52.9 (send +77 s) expanded shade, s07.png (read): no RisuTanium card at all (only Samsung account, Silent notifications cards); no "Replied".
- Logcat since `logcat -c` (2718 lines total, filtered to tag NativeReplyNotices; also grep of 'Reply notice'): 0 NativeReplyNotices lines. No "Reply notice skipped after Stop" line and no "posted natively" line in this leg.
- Mock log (mock-leg1.log): connect 04:39:36.747Z, POST /v1/chat/completions status 200 at 04:40:36.761Z (bodyBytes 10775, messages 6): the mock completed its 60 s reply and a request count of 1 POST, about 40 s after the Stop tap.
- Return: `am start` ("current task brought to front"), s08.png (read): chat shows user "stop-me" as the last message; the new "stop-me" turn has no bot reply below it. CDP DOM text tail: "...Synthetic 1\n\nHello there." (the DOM also holds earlier text; screenshot shows the last visible message is the user "stop-me"). No toast or dialog visible.
- Observation only: no post after Stop; the app's request still reached the mock and the mock answered.

## LEG 2 (new send after the Stop, delay 3 s)
- Leg-1 mock killed by PID 25364 (gone). Mock leg2 pid 8108, delay 3000, ping ok. `logcat -c` exit 0 (count before = 0 after clear).
- "again" typed (s09.png read), send 13:41:41.0, HOME, 12 s wait, expand 13:41:54.1. s10.png (read): exactly one RisuTanium card "1:41 PM / Synthetic 1 / Replied". Logcat: one line `13:41:39.437 NativeReplyNotices: Reply notice posted natively` (count 1 for this leg). Mock leg2: POST 200 at 04:41:44.737Z (messages 7).
- Return, s11.png (read): chat shows user "stop-me", bot "[mock-reply] Hello from the mock endpoint...", user "stop-me", user "again", bot "[mock-reply]...". CDP tail text same hidden tail as leg 1.

## LEG 3 (DV5a race, delay 15 s, mock pid 24584, 3 attempts)
Notes on my deviations: attempt 2 waited 10 s (brief: 12 s) and attempt 3 waited 4 s, to try to be earlier; attempt 1 waited 11 s. Each attempt I read the shade shot before tapping the chevron, then read the next shot before Stop (screenshot capture takes ~2 s).
Attempt 1 ("race1"): send 13:42:38.9; expand 13:42:51.1; r1a.png (read, timer 00:12, Generating, chevron). Mock responded 04:42:54.762Z (host 13:42:54.76). Chevron tap at 13:42:59.3 (after the mock responded, point (1007,832) is the header of our own card, by then "Replied"; nothing opened, shade stayed open); r1b.png (read): "Replied" card plus a second RisuTanium card "Finishing up..." (no action). No Stop tap. r1c.png (read, 13:43:15): one RisuTanium "1:42 PM Replied" card only. Logcat: `13:42:49.445 Reply notice posted natively` (1 line). Result: race lost, no Stop tap.
Attempt 2 ("race2"): send 13:43:35.6; expand 13:43:46.8; r2a.png (read, timer 00:10, Generating, chevron). Chevron tap 13:43:53.6 (after mock responded at 04:43:51.427Z). r2b.png (read): "1:43 PM Replied" + "Finishing up..." card; no Stop on screen. No Stop tap. r2c.png (read): "1:43 PM Replied" only. Logcat: `13:43:46.562 Reply notice posted natively` (1 line). Race lost.
Attempt 3 ("race3"): send 13:44:22.2; expand 13:44:27.5; r3a.png (read, timer 00:04, Generating, chevron). Chevron tap 13:44:34.5; r3b.png (read, shot ~13:44:35.9): card expanded, mid-animation (timer 00:12, Stop faded at (540,1058)). Stop tap (540,1060) at 13:44:41.3 (about 3 s after mock responded at 04:44:38.092Z; I did not read a fresh screenshot between r3b and this tap). r3c.png (read, shot ~13:44:42.8): "1:44 PM Replied" card plus "Finishing up..." card; shade still open, no app opened; the tap point (540,1060) at that moment is the gap/top edge of the "Finishing up..." card. I cannot tell from the frames whether the tap hit Stop, nothing, or the card top. r3d.png (read, 13:44:54): single "1:44 PM Replied" card. Logcat: `13:44:32.787 Reply notice posted natively` (1 line, before the tap). Race lost.
Overall leg 3: in all 3 attempts the mock reply (and the native "Replied" post) happened before any Stop tap landed; no Stop observed to take effect (no "Stopping..."/"Stopped" card). Replied card appeared once per attempt.

## End state
- Mock pid 24584 killed (gone); earlier mocks 25364, 8108 killed. `reverse --remove tcp:6317` and `forward --remove tcp:6318` done; `reverse --list` empty. net-status end: `wifi_enabled=off associated=no validated=no`. Last command relaunched the app to front (`am start`, task brought to front). A "Replied" RisuTanium card (1:44 PM) is left in the shade. Pushed fixtures: none made. Nothing hand-edited, no pm clear/install. Lease untouched.

## Taps in the shade (all by `input tap`)
(1007,832) chevron of own card, (540,1060) Stop of own card (leg 1, effective), then in leg 3: chevron taps at (1007,832) x3 (attempts 1 and 2 landed after the card had turned into "Replied"; no visible effect) and one (540,1060) in attempt 3 with unclear target. No tap on other cards, Clear, settings or tiles. No shade swipes.

## Evidence files
s01-s11.png, r1a-r1c, r2pre, r2typed, r2a-r2c, r3typed, r3a-r3d .png; mock-leg1/2/3.log; logcat-leg1.txt (empty), logcat-leg2.txt, logcat-leg3-a1/a2/a3.txt; pids.txt; adb-commands.log.

## Caveats
Finger taps via adb input; no CDP touch. Shade screenshots show Samsung system cards.
