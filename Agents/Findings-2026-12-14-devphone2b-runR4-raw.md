STATUS: RAN (legs 1, 2, 3); observations below; orchestrator judges.

# R4 result: B4 #296 DV2b notification text after mid-body drop (phone 2, 2ac80128013f7ece)

## Setup
- net-status start: `wifi_enabled=off associated=no validated=no`. apk-readback with expected sha F732A2CB...455676A: `match=yes`.
- `reverse --list` at start printed an empty list (no foreign reverses). I created `reverse tcp:6317 tcp:6317` (exit 0) and `forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_22866` (app pid 22866, exit 0).
- Window: UI language English. Reply notifications ON per brief (not re-read; notices were posted natively, see logcat). No permission prompt appeared. Phone clock runs about 5 s behind the host clock (phone 10:01:15 = host 01:01:20Z); matched below.
- Chat C664 N30 (already contained earlier turns; chat is the "C664 N30 chat", not a fresh new-chat screen). Navigation: header Back button was scrolled off-screen, so I closed it with DOM `.click()` over CDP (page-level, not OS touch), then tapped the avatar "C664 N30" via CDP touch. CDP touch shows page pointer logic, not OS touch delivery.
- All CDP taps/typing: CDP `Input.dispatchTouchEvent`/`insertText` via helper scripts in R4\tools (copied from R1, RUN path changed). HOME/SLEEP/WAKEUP through the guard `shell input keyevent`.

## Incident-class note: mock killed between shell calls (leg 1 first attempt SUPERSEDED)
- First mock was started with `Start-Job` and died when that PowerShell call ended (job-scoped). Leg 1 first attempt (send at host 01:01:17Z) therefore hit a reverse tunnel with no listener: logcat `Reply notice posted natively` 10:01:15, in-app error "error sending request: client error (SendRequest): connection closed before message completed", mock.log (superseded: mock-leg1-superseded.log) has no chat request. Screenshots leg1-shade.png, leg1-return.png, s05-n30.png kept; treat as superseded, not a mock-drop observation (notification text there was also "C664 N30" / "Reply failed").
- Mock then started with the Bash tool run_in_background; `GET /__ping` -> `{"ok":true,"mock":"openai"}`; PID in pids.txt (mock-final 45308, mock-leg3 56132). Each stopped by `Stop-Process -Id <pid>` (mine only). The two "failed (exit 127)" background-task notices are just those mocks being stopped.

## Leg 1b (HOME, drop): `node mock-openai.mjs --port 6317 --delay-ms 6000 --drop-after-bytes 200`
- Commands: `node leg.mjs KEYCODE_HOME` (CDP tap in textarea, insertText "go", CDP tap Send at host 01:02:40.7Z, then `adbg ... -- shell input keyevent KEYCODE_HOME` exit 0 at 01:02:41.4Z), wait 11 s.
- logcat (host-filtered, tag NativeReplyNotices; leg1b-logcat.txt): `12-14 10:02:41.744 ... Reply notice posted natively` appears once new in this leg (earlier line 10:01:15.592 is the superseded attempt). Count of new lines this leg: 1.
- mock.log: connect 01:02:40.847Z; POST /v1/chat/completions 01:02:46.856Z (stream true, 23 messages, status 200); drop afterBytes 200 at 01:02:46.872Z. One chat POST.
- Route (a): `shell cmd statusbar expand-notifications` exit 0; `exec-out screencap -p --out leg1b-shade.png` exit 0; `shell cmd statusbar collapse` exit 0. No uiautomator with shade open.
- Observation (leg1b-shade.png, read): RisuTanium card, time 10:02 AM, title "C664 N30", text "Reply failed". The card sits above the "Silent notifications" header, i.e. in the alerting group, not in the Silent group (a Samsung account card above and a Samsung capture card in the silent group are other apps, present in the image only; image stays in run folder).
- Return (launch `shell am start -n .../.MainActivity`, "brought to front"): leg1b-return.png: in-app Error dialog "C664 N30: C664 N30 chat / error decoding response body: request or response body error: error reading a body from connection: unexpected EOF during chunk size line" with Show Error Details and OK. Chat shows the new user turn "go" 10:02 and an empty bot bubble "Custom-mock-model". mock.log POST count remained 1 after return and 15+ s more (no retry observed).

## Leg 2 first attempt (KEYCODE_SLEEP, drop) then screen wake before reading
- Send host 01:03:31.1Z, `shell input keyevent KEYCODE_SLEEP` exit 0, wait 11 s. logcat new line `10:03:32.048 Reply notice posted natively` (one). mock.log: POST 01:03:37.242Z, drop 01:03:37.258Z.
- Then `shell input keyevent KEYCODE_WAKEUP` (exit 0); screenshot leg2-wake.png (read): phone woke directly into the app (no lock screen), Error dialog (same decode/EOF text) already showing, status bar shows icons. Shade read afterwards (leg2-shade.png, read): no RisuTanium card in the shade (only Samsung account, Samsung capture, USB cards). Observation: after wake the app card was no longer present; I did not see the card with the screen off in this attempt.

## Leg 2b (KEYCODE_SLEEP, drop, route b read while asleep)
- Send host 01:04:17.8Z, SLEEP exit 0, wait 11 s. mock.log: POST 01:04:23.958Z, drop 01:04:23.975Z. logcat new line `10:04:18.658 Reply notice posted natively` (one; leg2b-logcat.txt lists 4 total lines over the run = legs 1(sup), 1b, 2, 2b, 3 -> 5 by the end).
- Route (b): `adbg ... -- shell dumpsys notification --noredact` exit 0 (not refused). Raw dump read only host-side and deleted; kept the filtered file `leg2b-ourblock.trim.txt` (first two pkg=io.github.yor42.risutanium records, trimmed). An earlier oversized filter output was renamed leg2b-ourblock.SUPERSEDED-oversized.txt (it contained the trailing other-package lines and post_frequency stats of our package; I did not re-open it; it should be deleted by the orchestrator if undesired; I do not delete raw run files).
- Observation from the dump (our package only):
  - Record id=7422, importance=3, channel `reply_chime_v1` (channel name "Replies", channel importance 3, channel sound `android.resource://io.github.yor42.risutanium/2131689472`, vibration null), Notification sound=null defaults=0x0, flags=0x10, category msg, groupKey=silent. android.title "C664 N30", android.text "Reply failed".
  - Record id=7421, importance=2 (LOW), channel `keepalive` ("Background work"), flags=0x6a, category service. android.title "C664 N30", android.text "Reply failed · Open the app to see why." (foreground-service style notice, present at the time of the dump while the screen was off).
- Wake (`KEYCODE_WAKEUP`) then leg2b-wake.png (read): app in foreground with the same Error dialog; mock POST count total for the leg 1b+2+2b log = 3 (one per send, no retries).

## Leg 3 (HOME, success): mock `--delay-ms 6000` (no drop), restarted in a new log (earlier log kept as mock-legs1b-2b.log)
- Send host 01:05:21.2Z, HOME exit 0, wait 11 s. logcat new line `10:05:22.594 Reply notice posted natively` (one). mock.log: connect 01:05:21.288Z, POST 01:05:27.310Z (26 messages, status 200), no drop.
- Route (a) shade read (leg3-shade.png, read): RisuTanium card 10:05 AM, title "C664 N30", text "Replied", shown above "Silent notifications" header (same alerting placement as the failed card). expand/screencap/collapse exit 0.
- Return (leg3-return.png, read): chat shows the bot reply "Custom-mock-model" with canned [mock-reply] text, 1/1 swipe counter, and two overlay toasts "C664 N30's reply failed / C664 N30 chat" over the chat (queued failure toasts from the earlier legs, not from this successful leg; I did not dismiss them or investigate their origin). Mock POST count for the leg: 1.

## Not done / notes
- The notification clear: not run. I left our cards (Replied and keepalive record states as they are); the "Clear" button was not tapped.
- Chat C664 N30 now has several appended "go" turns (synthetic) and one leg-3 reply; no app state hand-edited; no pm clear.
- Whether the earlier error dialogs are the ones the toasts refer to was not traced.

## Cleanup / end state
- `Stop-Process` of the mock PIDs from pids.txt (45308, 56132); port 6317 no longer listening. `reverse --remove tcp:6317` exit 0, `forward --remove tcp:6318` exit 0, `reverse --list` empty. net-status end: `wifi_enabled=off associated=no validated=no`. App left in foreground in chat C664 N30 with two toasts visible. Phone 1 not touched.

## Evidence files (all in R4)
s01-start.png, s02-back.png, s03.png, s04.png, s05-n30.png (navigation, read), leg1-shade.png, leg1-return.png (superseded attempt), leg1b-shade.png, leg1b-return.png, leg2-wake.png, leg2-shade.png, leg2b-wake.png, leg3-shade.png, leg3-return.png; leg*-logcat.txt; leg2b-ourblock.trim.txt; mock-leg1-superseded.log, mock-legs1b-2b.log, mock.log (leg 3); adb-commands.log; pids.txt.
