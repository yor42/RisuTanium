STATUS: COMPLETE (all five legs ran: L1 x3, L2, L3, L4, L1b; no pass/fail judged here)

# Run C1b result (phone 2, 2ac80128013f7ece, build 8ca3aeb8b)

## Summary
- Rows run: L1 rep1 (HOME), L1 rep2 and rep3 (screen OFF via KEYCODE_SLEEP/WAKEUP), L3, L2, L4, L1b. Order used: L1 x3, L3, L2, L4, L1b (reordered from the brief to avoid extra settings navigation: L3 needs Streaming ON, L2/L4 OFF, L1b ON with notifications OFF). Run C2 not in scope, not run.
- Every leg's send reached the mock on 6315 (fix worked). The native logcat line `Reply notice posted natively` appeared once per leg with notifications ON (6 lines for 6 legs), and zero lines for L1b (notifications OFF).
- Interpretation kept separate below.

## Preflight and setup
- net-status start `wifi_enabled=off associated=no validated=no`; `reverse --list` at start empty; apk-readback `match=yes` (sha f732a2cb...5676a), exit 0. App pid 25347, DevTools forward tcp:6316 -> webview_devtools_remote_25347 (mine). Mock on 6315 only (pids in `pids.txt`; each mock killed by its PID after its leg).
- WebView: innerWidth 411, DPR 2.625, page-to-screen vertical offset about 24 CSS px. All CDP taps are page-coordinate CDP touch (page pointer logic, not OS touch delivery); each tap had an `elementFromPoint` check in the same read beforehand (no misfires this run).
- Model URL FIX (UI edit): Settings > Chat Bot > Model URL field. Old value `http://127.0.0.1:6271/v1/chat/completions` -> new `http://127.0.0.1:6315/v1/chat/completions`. Done by CDP touch focus, select, `Input.insertText`, blur; read back via DOM and screenshot `s1.png` (shows 6315 URL, key shown masked, format OpenAI Compatible, request model mock-model).
- Reply notifications: start OFF (s4.png), set ON (s5.png, checked) for L1-L4; set OFF for L1b (s14.png, unchecked); end value OFF. Response Streaming: start ON; set OFF for L2 and L4 (s12.png unchecked, DOM false), set ON again before L1b (DOM true); end value ON. Both restored to start values.
- Device clock is about 6 s behind the PC clock (device `date +%s` vs PC); logcat times are device time, mock log times UTC (PC local = UTC+9).

## Method per leg
Scripts in this folder: `leg2.ps1` (send via DOM click on `Send`, HOME or SLEEP, wait, read, return with `am start`), `c.mjs` (CDP evaluate/tap), `h.ps1`. Per leg files: `leg-<leg>.txt` (full output), `mock-<L>.log`, `<leg>-hidden.png` (HOME legs), `<leg>-return.png`. Counts are `dumpsys notification | grep -c ...` via guard (counts only, no text read, shade never opened). Logcat read as `logcat -d -s NativeReplyNotices:I` (cumulative buffer, not cleared; each call printed the whole tag history). Chat marker = count of `[mock-reply]` in the chat DOM text (cumulative, includes earlier legs; deltas given).

## L1 (#1867 key row, Streaming ON, notifications ON, mock `--delay-ms 3000 --chunk-delay-ms 1000`)
Mock request received 3 s after connect, stream ended about 17 s after send (14-word reply).

| Rep | Hidden mode | Native logcat line (device time) | Marker before / while hidden (45 s) / after return | pkg count pre / hidden / after return | chime count pre / hidden / return | Mock chat requests |
|---|---|---|---|---|---|---|
| 1 | HOME | 08:21:38.027 (1 new line) | 0 / 1 / 1 | 9 / 11 / 9 | 2 / 3 / 2 | 1 |
| 2 | screen OFF (SLEEP, wake WAKEUP then am start) | 08:23:07.982 (1 new line) | 1 / 2 / 2 | 9 / 12 / 11 | 2 / 4 / 3 | 1 |
| 3 | screen OFF | 08:24:05.798 (1 new line) | 2 / 3 / 3 | 11 / 14 / 12 | 3 / 5 / 4 | 1 |

- Observed: CDP answered while hidden (`visibilityState=hidden`) in all three, also with the screen off. In each rep the marker count had already risen by exactly one BEFORE return (page applied the reply while hidden), and stayed exactly one higher after return. No second native line after return, no second chat request (mock count stayed at 1 per send, ping excluded).
- Observed: the native line time (device 08:21:38 = about 08:21:44 PC) is about 19 s after the request line (mock 23:21:25Z = 08:21:25 PC), consistent with the stream end about 17 s after send plus the 6 s clock offset noting about 1-2 s tolerance.
- Observed: the notification counts rose during the hidden phase by 2, 3, 3 package entries and 1, 2, 2 chime entries (cumulative baseline included stale entries from run C1) and dropped by 2, 1, 2 package entries on return (return count lower than hidden count).
- Screenshots read: `L1r1-hidden.png` (launcher, no app), `L1r1-return.png` (chat, one `[mock-reply] Hello from the mock endpoint...` reply, 1/1), `L1r2-return.png` (two replies from reps 1 and 2, each once). Not read: `L1r3-return.png` (taken by script, not opened); rep 2 and 3 produced no hidden screenshot (screen off).
- A stale "C664 N30's reply failed / C664 N30 chat" in-app notice from run C1 was on screen throughout (left from the failed attempt, dismissed only partly).

## L3 (#296 DV2b mid-body drop, Streaming ON, mock `--delay-ms 2000 --chunk-delay-ms 1000 --drop-after-bytes 200`)
- Mock log: request 23:25:02.936Z (stream true), drop line `{"event":"drop","afterBytes":200}` at 23:25:03.950Z.
- Hidden 30 s: native logcat line count +1 (08:24:58.623 device time, about 0.7 s after the drop in PC terms); pkg 12 -> 14, chime 4 -> 5; CDP `visibilityState=hidden`, markers 3 -> 3 (no reply applied).
- On return: pkg 12, chime 4 (dropped by 2 and 1). Screenshot `L3-return.png` (read): Error dialog "C664 N30: C664 N30 chat / error decoding response body: request or response body error: error reading a body from connection: unexpected EOF during chunk size line" with Show Error Details and OK; behind it a character message with an empty body (Custom-mock-model header, no text) from the dropped stream was visible earlier (`s8.png`, `L2-return.png`: the 08:24 message shows header only).
- Retry: mock chat request count stayed 1 at return, +12 s later, and about 60 s after the send (`mock-L3.log` shows one chat request). No page or native retry observed.
- After return a "C664 N30's reply failed / C664 N30 chat" in-app notice appeared (`s8.png`, `s10.png`, `s11.png`).
- Mishap (not an incident): my CDP tap on the dialog OK went to the page behind it (dialog had already closed by then), focusing the message textarea and opening the keyboard (`s8.png`); blurred via CDP, no send happened.

## L2 (#296 non-stream, Streaming OFF, mock `--delay-ms 15000`, HOME, 25 s)
- Mock log: request 23:27:40.611Z (stream false, status 200), connect 23:27:25.600Z.
- Native logcat line +1 at 08:27:35.368 (device time). Hidden: pkg 11 -> 12, chime 3 -> 4; CDP hidden, markers 3 -> 4 (page applied reply while hidden). Return: markers 4, pkg 10, chime 3, mock chat requests 1.
- Screenshots read: `L2-hidden.png` (launcher), `L2-return.png` (one reply `[mock-reply] Hello from the mock endpoint...` for ping L2, 1/1).
- Script note: the "pre mock requests" line errored (log file not yet created before the first request); that is pre-count 0, not a failure.

## L4 (#296 DV2 hide-then-fail, Streaming OFF, mock `--fail-every 1 --delay-ms 2000 --fail-delay-ms 6000`, HOME at once, 20 s)
- Mock log: request 23:28:24.077Z (stream false, status 500), a single chat request; count still 1 on return and 12 s later (about 45 s after send).
- Native logcat line +1 at 08:28:18.810 (device time, about 08:28:24.8 PC, roughly the failure time). Hidden: pkg 10 -> 12, chime 3 -> 4; markers 4 -> 4. Return: pkg 11, chime 3.
- Screenshot `L4-return.png` (read): Error dialog "C664 N30: C664 N30 chat / Error: error in request:mock failure" with OK. `L4-hidden.png` read (launcher).

## L1b (#1867 control, Streaming ON, notifications OFF, mock `--delay-ms 3000 --chunk-delay-ms 1000`, HOME, 45 s)
- Mock log: request 23:30:12.653Z (stream true, status 200).
- Native logcat: no new line (still the 7 earlier lines; total 7 over run C1b, last at 08:28:18.810).
- Hidden: pkg 11 -> 10, chime 3 -> 2 (counts fell, no rise); CDP `visibilityState=hidden`, markers 4 -> 4 (page had NOT applied the reply while hidden). After return (4 s): markers 5, pkg 10, chime 2, mock chat requests 1.
- Screenshots read: `L1b-hidden.png` (launcher), `L1b-return.png` (reply `[mock-reply]` present, once, chat after `ping L1b`; stale "reply failed" notice still shown).

## Native-line summary (all lines are device time; legs with notifications ON only)
08:21:38.027 (L1r1), 08:23:07.982 (L1r2), 08:24:05.798 (L1r3), 08:24:58.623 (L3 drop), 08:27:35.368 (L2), 08:28:18.810 (L4 failure); none for L1b. The first line in the buffer, 08:13:22.069, is from the earlier failed run C1 attempt (not this run).

## Teardown
- Mock killed by PID each time (see `pids.txt`); `reverse --remove tcp:6315` exit 0; `forward --remove tcp:6316` exit 0; `reverse --list` empty; net-status end `wifi_enabled=off associated=no validated=no`; ports 6315/6316 not listening on the PC.
- No installs, no pm clear, no lease verbs, no notification text read, no shade opened, no file chooser used. App left in chat C664 N30 with one stale in-app "reply failed" notice; it was not dismissed.
- Not read screenshots: `L1r3-return.png`, `s0`-`s3`, `s6`, `s7` were read; `s9`, `s13`, `L1r3-return` not read (s13 only confirmed by DOM).

## Evidence files
`result.md`, `adb-commands.log`, `pids.txt`, `leg-L1r1.txt`, `leg-L1r2.txt`, `leg-L1r3.txt`, `leg-L3.txt`, `leg-L2.txt`, `leg-L4.txt`, `leg-L1b.txt`, `mock-L1r1.log` (covers L1 reps 1-3), `mock-L3.log`, `mock-L2.log`, `mock-L4.log`, `mock-L1b.log`, screenshots `s0`-`s14`, `L1r1-hidden`, `L1r1-return`, `L1r2-return`, `L1r3-return`, `L3-hidden`, `L3-return`, `L2-hidden`, `L2-return`, `L4-hidden`, `L4-return`, `L1b-hidden`, `L1b-return`.
