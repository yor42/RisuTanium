# Run S2 result (#2040, phone 2 serial 2ac80128013f7ece), device-tester

STATUS: COMPLETE (5 valid SLEEP reps, arm order OFF,ON,OFF,ON,OFF, no INVALID attempts)

## Preflight
- Pinned apk sha256 (Get-FileHash, reference only; not reinstalled, reset helper not run, no pm clear): F732A2CBF0BDF0C1131419664DCD785CC990D244441FED010DE34DF76455676A
- net-status start: wifi_enabled=off associated=no validated=no; same before every rep (in repN files) and at end.
- reverse --list at start: empty; ports 6315/6316 free (Get-NetTCPConnection empty). pm list packages -3 includes io.github.yor42.risutanium. App already running, scene chat C664 N30 present.
- Mock: spawned detached via child_process.spawn (spawn.cjs), pid 53728 (matches mock.pid), flags --delay-ms 3000 --chunk-delay-ms 1000; alive through all 5 reps, answered HTTP (404 JSON error body for GET /ping) before the run. Killed by PID at end.
- reverse tcp:6315 exit 0; forward tcp:6316 localabstract:webview_devtools_remote_11448 exit 0 (pid from earlier KeepAliveService logcat lines; same process still alive); CDP page http://tauri.localhost/.
- Model URL read back from DOM (Settings > Chat Bot): http://127.0.0.1:6315/v1/chat/completions; Response Streaming checkbox true.
- Lease-renew exit 0 before every rep (token never printed/written; "ok=False" in rep files is only a script text match). Rep 1 started with the arm left at ON by S1 (checkbox before: true), then set to OFF.
- Scripts: copies of S1 helpers with folder/mock-log renamed (rep.ps1, c.mjs, tap.ps1, h.ps1).

## Rep table (hide = KEYCODE_SLEEP; screen off; mWakefulness Awake before, Dozing at +8 s and +30 s in all 5 reps)
Marker = count of "[mock-reply]" in chat DOM text. CDP answered within about 0.2-0.4 s of every hidden sample; no "no answer" occurred. visibilityState hidden at all hidden samples, visible after return. Pre marker 7 in all reps.

| rep | arm (DOM readback) | start wall | send->hide | +8 s | +20 s | +30 s | +45 s | POSTs to mock (cum) | return +1/+4/+8 s | screenshot after return |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | OFF (false) | 15:12:53 (send 15:13:24.882) | 743 ms | 8 | 8 | 8 | 8 | 1 | 7/7/7 | new reply once, no dialog |
| 2 | ON (true) | 15:14:49 | 769 ms | 8 | 8 | 8 | 8 | 2 | 7/7/7 | new reply once |
| 3 | OFF (false) | 15:16:42 | 740 ms | 8 | 8 | 8 | 8 | 3 | 7/7/7 | new reply once |
| 4 | ON (true) | 15:18:38 | 729 ms | 8 | 8 | 8 | 8 | 4 | 7/7/7 | new reply once |
| 5 | OFF (false) | 15:20:31 | 742 ms | 8 | 8 | 8 | 8 | 5 | 7/7/7 | new reply once |

Hide wall times: rep1 15:13:25.624, rep2 15:15:22.036, rep3 15:17:14.330, rep4 15:19:11.027, rep5 15:21:05.454. Gaps between reps: 25 s sleep plus the arm-setting step with app in front, screen on. Run elapsed first rep start to last return about 9 min (all within the S1 session's device uptime; first S1 attempt about 14:59:52). Battery at end: level 100, temperature 301 (tenths C).
Applied before return (marker at last hidden sample minus pre = 8-7): 1 = yes in all 5 reps. Marker count falls back to 7 after return in all 5 reps (rendered-message window; the screenshot shows the new reply once each time).
Screenshots read: rep1-OFF-return.png .. rep5-OFF-return.png (chat area only; each shows "ping S2 repN ARM" followed by one new [mock-reply] answer; no error dialog; OK-button count 0 after return in all reps).

### Per-rep logcat (tags KeepAliveService KeepAliveBridge NativeReplyNotices ReplyNotifier MainActivity RendererLoss RendererStall; at +45 s, identical after return)
- rep1 OFF: 15:13:19.672 Start accepted; 15:13:40.936 Page notice savePending; 15:13:51.138 Instance gone. No NativeReplyNotices line.
- rep2 ON: 15:15:16.073 Start accepted; 15:15:40.515 savePending; 15:15:40.703 NativeReplyNotices Reply notice posted natively; 15:15:50.750 Instance gone.
- rep3 OFF: 15:17:08.392 Start accepted; 15:17:29.778 savePending; 15:17:39.913 Instance gone.
- rep4 ON: 15:19:05.141 Start accepted; 15:19:28.565 savePending; 15:19:28.693 posted natively; 15:19:38.812 Instance gone.
- rep5 OFF: 15:20:59.493 Start accepted; 15:21:20.881 savePending; 15:21:31.074 Instance gone.
- No RendererLoss, RendererStall, ReplyNotifier, MainActivity or KeepAliveBridge lines. savePending at about 15-25 s after hide (screen off) in all 5 reps.
Full raw text is in repN-ARM.txt (logcat sections), unfiltered services dumps in repN-ARM-services-{before,t8,t30}.txt.

### Keep-alive reads
- Before send (all reps): only SandboxedProcessService0 record; mWakefulness=Awake; no risutanium wake-lock lines; deviceidle ACTIVE/ACTIVE; standby bucket 10.
- +8 s and +30 s (all 5 reps): KeepAliveService record present, isForeground=true, foregroundId=7421 (channel keepalive); no foregroundServiceType line in the dumps (filtered by the script's pattern; only the saved unfiltered files hold the full text); mWakefulness=Dozing; no risutanium wake-lock lines; deviceidle ACTIVE/ACTIVE; standby bucket 10.

## Observations (kept separate from interpretation)
- Observed: in all 5 screen-off reps, ON and OFF, the page logged savePending while the screen was off and the DOM marker count was 8 (pre 7) at every hidden sample from +8 s on; CDP answered each time.
- Observed: "Reply notice posted natively" only in the ON reps (2, 4); absent in OFF reps (1, 3, 5).
- Observed: KeepAliveService started and ended cleanly in OFF reps too.
- Observed: mock saw exactly 1 POST per send (5 total; log count 5).
- Not observed: any rep where the reply was not applied before return; any RendererLoss/Stall; frozen CDP.
- Interpretation left to the orchestrator.

## Refusals / incidents
- None. Guard exit 89/92-99 count in adb-commands.log: 0. No PICK-LOCK, no unexpected package, no input into another app, no lease lapse, notification shade never opened. All 5 reps valid, none superseded.

## Teardown
- Mock pid 53728 killed (pids.txt). reverse --remove tcp:6315 exit 0; forward --remove tcp:6316 exit 0; reverse --list empty (exit 0); ports 6315/6316 free; net-status wifi_enabled=off associated=no validated=no. Lease not released, no stop-renew.
