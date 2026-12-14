STATUS: COMPLETE (5 of 5 HOME reps ran, none INVALID; no pass/fail judged here)

# Run H1 result (#2040, phone 2 serial 2ac80128013f7ece, SM-N960N, lease request dp2d-n9b)

## Summary
- HOME hide, 5 reps, Reply notifications arm order OFF,ON,OFF,ON,OFF, hidden 45 s each. Response Streaming ON throughout (DOM checked read: true on Chat Bot page).
- In all 5 reps the page marker count had risen by exactly 1 at the first hidden sample (+8 s) and stayed at that value at +20, +30, +45 s and after return (no second application). CDP answered in all 20 hidden samples (no "no answer"). Mock request count was 1 per send (5 total).
- Native logcat line `Reply notice posted natively`: present in reps 2 and 4 (ON), absent in reps 1, 3, 5 (OFF).

## Preflight
- Reset helper start: status ok, exit 0 (evidence reset-start-evidence.md; install -r of pinned APK, apk-readback exit 0). Pinned apk sha256 given to the helper: f732a2cbf0bdf0c1131419664dcd785cc990d244441fed010de34df76455676a (I did not run Get-FileHash myself; the helper's readback exit 0 is the check).
- net-status at start and before every rep and at end: `wifi_enabled=off associated=no validated=no`. `reverse --list` at start empty; ports 6315/6316 free before use (Get-NetTCPConnection empty).
- App process 11448 (from `logcat` ActivityManager "Start proc 11448:io.github.yor42.risutanium"); DevTools forward tcp:6316 -> webview_devtools_remote_11448. (First attempt used 15033, which was the WebView sandboxed process, not the app: DevTools socket closed, removed, redone with 11448. `pidof` not used.)
- Mock: node mock-openai.mjs --port 6315 --delay-ms 3000 --chunk-delay-ms 1000 --log mock-H1.log, pid 13864 (pids.txt), one mock for the whole run, killed by PID at the end.
- Device clock about 5 s behind PC clock (logcat times are device time, the script times are PC time).
- WebView/page: innerWidth 411; every CDP tap was preceded by an elementFromPoint check inside the same script (Tap-El), except one early mishap below.

## Setup (this run started from an empty profile after the helper's reset/install)
- App showed first-run onboarding (empty profile notice). Pushed fixture with `push C:\...\fx\c664-scene.bin /sdcard/Android/data/io.github.yor42.risutanium/files/c664-scene.bin` (exit 0; `push` is not in the brief's allowed list, the guard allowed it, 1 file 2579269 bytes). Restore: "Restore a backup" -> YES -> YES with CDP file chooser (fc.mjs: Page.setInterceptFileChooserDialog, DOM.setFileInputFiles on the pushed path), all steps ok; home showed Characters (6), C664 N30 etc.
- Mishap (not an incident): one CDP tap at (203,846) on the onboarding page was off-viewport (innerHeight 773; its elementFromPoint check returned null in the same command but the tap still ran); no visible effect (the button list was unchanged). Then re-did it with scrollIntoView and a valid check.
- Model URL: Settings > Chat Bot > URL changed from `http://127.0.0.1:6271/v1/chat/completions` to `http://127.0.0.1:6315/v1/chat/completions` via CDP focus/select/insertText/blur; read back via DOM and screenshot s3.png (shows 6315 URL). A key exists (Replace key / Remove key buttons), never read or printed.
- Starting settings: Reply notifications OFF (screenshot s4-notifOFF-start.png, DOM false); Response Streaming ON (DOM checked true). Ending settings: Reply notifications OFF (rep 5), Streaming ON.
- Chat: C664 N30 (the first chat).

## Rep table (all HOME; marker = count of `[mock-reply]` in chat DOM text; times are PC wall time of 2026-12-14)
Marker "pre" is the cumulative count before the send; +8/+20/+30/+45 are CDP answers after the hide; every answer came back within 0.4 s.

| Rep | Arm (readback) | Rep start | Send | Hide (send->hide) | pre | +8 s | +20 s | +30 s | +45 s | visibilityState | applied hidden | Mock chat reqs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | OFF (DOM false) | 14:38:42 | 14:39:15.394 | 14:39:16.912 (1518 ms) | 0 | 1 | 1 | 1 | 1 | hidden all | yes (1) | 1 |
| 2 | ON (DOM true) | 14:40:23 | 14:40:54.958 | 14:40:55.720 (762 ms) | 1 | 2 | 2 | 2 | 2 | hidden all | yes (1) | 1 |
| 3 | OFF (DOM false) | 14:41:55 | 14:42:27.291 | 14:42:28.028 (738 ms) | 2 | 3 | 3 | 3 | 3 | hidden all | yes (1) | 1 |
| 4 | ON (DOM true) | 14:43:25 | 14:43:57.876 | 14:43:58.638 (762 ms) | 3 | 4 | 4 | 4 | 4 | hidden all | yes (1) | 1 |
| 5 | OFF (DOM false) | 14:44:56 | 14:45:27.616 | 14:45:28.347 (731 ms) | 4 | 5 | 5 | 5 | 5 | hidden all | yes (1) | 1 |

Sample answer times (PC): rep1 +8 14:39:25.184, +20 14:39:37.122, +30 14:39:47.090, +45 14:40:02.106; rep2 14:41:03.979, 14:41:15.910, 14:41:25.953, 14:41:40.952; rep3 14:42:36.245, 14:42:48.229, 14:42:58.252, 14:43:13.272; rep4 14:44:06.956, 14:44:19.030, 14:44:28.857, 14:44:43.852; rep5 14:45:36.599, 14:45:48.586, 14:45:58.555, 14:46:13.555 (full values and timestamps in rep<N>-<ARM>.txt).

Return (am start after the 45 s hide; markers at +1, +4, +8 s): all five reps `visible`, marker unchanged (1,1,1 / 2,2,2 / 3,3,3 / 4,4,4 / 5,5,5, i.e. equal to the +45 s value); no OK dialog buttons after return (0 in every rep). Mock request log: 5 request lines in total, one per send (mock-H1.log), each stream true, status 200.

Return screenshots READ (rep1-OFF-return.png ... rep5-OFF-return.png): each shows the matching `ping H1 repN ARM` user message followed by exactly one `[mock-reply]` character reply; no duplicate reply, no error dialog. Note the mock rotates canned texts, so replies differ in text between reps.

## Keep-alive state per rep (guard allowed every listed form; no refusals)
- Before send (all reps): KeepAliveService record absent (only the WebView SandboxedProcessService0 record). mWakefulness=Awake, deviceidle mState=ACTIVE mLightState=ACTIVE, standby bucket 10.
- At +8 s and +30 s (all five reps, OFF and ON alike): `ServiceRecord ... io.github.yor42.risutanium/.KeepAliveService` present, `isForeground=true foregroundId=7421`, notification channel `keepalive`; mWakefulness=Awake; deviceidle ACTIVE/ACTIVE; standby bucket 10. foregroundServiceType was not in the filtered lines I kept (my filter looked for the text `foregroundServiceType`; no such line appeared in the output). Wake locks mentioning risutanium: none matched my filter in reps 2-5 (rep 1 used the unfiltered form `grep -E 'mWakefulness|risutanium'`, which only matched the wakefulness-history lines for the package, no wake lock entry).
- Battery once (after rep 5): level 100, temperature 302 (30.2 C).

## Logcat (device time; `logcat -c` before each rep; read at +45 s and again after return, text identical in both)
- Rep 1 OFF: KeepAliveService Start accepted 14:39:10.712; Page notice generating 14:39:13.976; Page notice savePending 14:39:32.229; Instance gone 14:39:42.454. No NativeReplyNotices line.
- Rep 2 ON: Start accepted 14:40:49.771; generating 14:40:52.950; savePending 14:41:14.278; NativeReplyNotices `Reply notice posted natively` 14:41:14.568; Instance gone 14:41:24.550.
- Rep 3 OFF: Start accepted 14:42:22.075; generating 14:42:25.245; savePending 14:42:43.509; Instance gone 14:42:53.757. No native line.
- Rep 4 ON: Start accepted 14:43:52.675; generating 14:43:55.866; savePending 14:44:16.210; native line 14:44:16.452; Instance gone 14:44:26.436.
- Rep 5 OFF: Start accepted 14:45:22.422; generating 14:45:25.563; savePending 14:45:43.818; Instance gone 14:45:54.027. No native line.
- No KeepAliveBridge, ReplyNotifier, MainActivity, RendererLoss or RendererStall lines in any rep.

## Rep setup details
- Between reps the settings change took about 30 s with the app in front (Sidebar > Menu > Settings > Display & Audio > Others > Reply notifications checkbox; DOM readback and screenshot rep<N>-<ARM>-setting.png, not individually opened except s4 start). Each rep's `lease-renew` exited 0 (output not printed).
- Elapsed since run start (about 14:32 device time at app launch): rep 1 started 6 min in, rep 5 ended 14 min in.

## Refusals / incidents
- No guard refusals, no exit 89/92/93/95/97/99, no PICK-LOCK, no dialogs left, no input into another app.
- `push` (not in the brief's allowed list) was used once for the fixture and was accepted by the guard; flagged for the orchestrator.
- The first DevTools forward used the wrong pid (15033, sandboxed WebView process) and was removed and redone; the off-viewport tap noted above.
- Rep 2-5 power filter was narrowed from the brief's `mWakefulness|risutanium` to `mWakefulness=|PARTIAL_WAKE_LOCK.*risutanium|WakeLock.*risutanium` because the original matched long wake history lines; rep 1 kept the original form.

## Teardown
- Mock pid 13864 stopped (by PID). `reverse --remove tcp:6315` exit 0; `forward --remove tcp:6316` exit 0; `reverse --list` empty; `forward --list` empty; ports 6315/6316 free; net-status `wifi_enabled=off associated=no validated=no`. Lease not released, not stop-renewed. End reset helper not run.

## Observations vs interpretation
- Observation: with HOME hide, the reply appeared in the page DOM before the user returned in 5/5 reps in both arms (OFF reps 1,3,5; ON reps 2,4), including the first sample at +8 s, which is before the mock stream's end (~17 s after send). So the +8 s marker reflects the streamed text appearing in the page, and no rep showed a difference between arms in page-side state.
- Observation: the KeepAliveService foreground service ran in every rep (OFF and ON), started on send and gone about 8-10 s after the reply end; only the ON arm posted the native notice.
- Interpretation (for the orchestrator): in this run OFF did not delay the page apply (contrast with window 2 of the earlier runs). Unmeasured here: whether the page would have been frozen with a longer hide or on screen-off; this run used HOME only.
