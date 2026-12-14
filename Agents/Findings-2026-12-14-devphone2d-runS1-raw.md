# Run S1 result (#2040, phone 2 serial 2ac80128013f7ece), device-tester

STATUS: COMPLETE (5 valid SLEEP reps ran; 1 INVALID attempt repeated once)

## Preflight
- apk (reference, not reinstalled, reset helper not run): signed.apk sha256 F732A2CBF0BDF0C1131419664DCD785CC990D244441FED010DE34DF76455676A (Get-FileHash).
- net-status start: wifi_enabled=off associated=no validated=no; same before every rep (in repN files) and at end.
- reverse --list at start: empty. Ports 6315/6316 free. pm list packages -3 includes io.github.yor42.risutanium. App already running, scene chat C664 N30 present.
- reverse tcp:6315 exit 0; forward tcp:6316 to webview_devtools_remote_11448 (pid from H2 KeepAliveService logcat pid, same process still running); CDP page http://tauri.localhost/.
- Model URL read back from DOM (Settings > Chat Bot): http://127.0.0.1:6315/v1/chat/completions; Response Streaming checkbox true.
- Lease-renew exit 0 before every rep (token not logged; "ok=False" in rep files is only a script text match).
- Scripts: copies of H2 helpers (folder renamed; mock log renamed; mock request count counts POST only; hide = KEYCODE_SLEEP; KEYCODE_WAKEUP before am start; unfiltered services dump saved per rep as repN-ARM-services-{before,t8,t30}.txt).

## INVALID attempt (superseded, files kept as INVALID-attempt1-rep1-ON*)
- Rep 1 ON first attempt: send failed, error dialog "client error (SendRequest): connection closed before message completed", mock requests 0. Cause observed: the first mock had been started as a PowerShell Start-Job and was no longer running (port 6315 refused). Dialog dismissed with OK, mock restarted as hidden process (pid 48904; first node pid 47588 already gone), rep 1 repeated once. The failed attempt left an extra "ping S1 rep1 ON" user message in the chat (visible in screenshots).
- One host-side GET /ping to the restarted mock (my check) is in the mock log; it is not a POST and not counted.

## Rep table (hide = KEYCODE_SLEEP, screen off; mWakefulness Awake before, Dozing at +8 s and +30 s in all 5 reps)
Marker = count of "[mock-reply]" in chat DOM text. CDP answered within about 0.2-0.4 s of each sample time in every sample; no "no answer" occurred. visibilityState hidden at all hidden samples, visible after return.

| rep | arm (DOM readback) | start wall | send->hide | pre | +8 s | +20 s | +30 s | +45 s | POSTs to mock (cum) | after return +1/+4/+8 s | screenshot |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 ON | true | 15:02:xx (attempt start 15:01:xx; rerun send 15:02:22) | 763 ms | 7 | 7 | 7 | 7 | 7 | 1 | 7/7/7 | new reply once, no dialog |
| 2 OFF | false | 15:03:50 | 727 ms | 7 | 8 | 8 | 8 | 8 | 2 | 7/7/7 | new reply once |
| 3 ON | true | 15:05:42 | 757 ms | 7 | 8 | 8 | 8 | 8 | 3 | 7/7/7 | new reply once |
| 4 OFF | false | 15:07:38 | 752 ms | 7 | 8 | 8 | 8 | 8 | 4 | 7/7/7 | new reply once |
| 5 ON | true | 15:09:31 | 725 ms | 7 | 8 | 8 | 8 | 8 | 5 | 7/7/7 | new reply once |

Hide wall times: rep1 15:02:23.209, rep2 15:04:22.334, rep3 15:06:13.977, rep4 15:08:11.854, rep5 15:10:03.951. Sends at 15:02:22, 15:04:21, 15:06:13, 15:08:11, 15:10:03. Gaps between reps 25 s sleep plus the arm-setting step (app in front, screen on). Run elapsed from first valid rep to last: about 9 min; first-attempt start about 14:59:52.
Battery once: level 100, temperature 302 (tenths C).

### Per-rep logcat (tags KeepAliveService KeepAliveBridge NativeReplyNotices ReplyNotifier MainActivity RendererLoss RendererStall; read at +45 s, identical after return)
- rep1 ON: 15:02:17.244 Start accepted; 15:02:38.743 Page notice savePending; 15:02:38.908 NativeReplyNotices Reply notice posted natively; 15:02:49.012 Instance gone. (No "Page notice generating" line in any rep this run.)
- rep2 OFF: 15:04:16.387 Start accepted; 15:04:40.896 savePending; 15:04:51.050 Instance gone. No NativeReplyNotices line.
- rep3 ON: 15:06:08.030 Start accepted; 15:06:29.500 savePending; 15:06:29.627 posted natively; 15:06:39.691 Instance gone.
- rep4 OFF: 15:08:05.885 Start accepted; 15:08:29.410 savePending; 15:08:39.581 Instance gone. No NativeReplyNotices line.
- rep5 ON: 15:09:58.062 Start accepted; 15:10:19.489 savePending; 15:10:19.624 posted natively; 15:10:29.747 Instance gone.
- No RendererLoss, RendererStall, ReplyNotifier or MainActivity lines in any rep. savePending occurred about 15-25 s after hide, i.e. while the screen was off, in all 5 reps.

### Keep-alive reads
- Before send: only SandboxedProcessService0 record; Awake; no risutanium wake-lock lines; deviceidle ACTIVE/ACTIVE; standby bucket 10.
- +8 s and +30 s (all 5 reps): KeepAliveService record present, isForeground=true, foregroundId=7421 (channel keepalive); unfiltered dump (45 lines) contains no foregroundServiceType line (searched ServiceType/fgsType, none); mWakefulness=Dozing; no risutanium wake-lock lines; deviceidle ACTIVE/ACTIVE; standby bucket 10.
- Screen-off CDP: answered at every hidden sample in all reps.

## Observations (separate from interpretation)
- Marker counts: rep 1 stayed 7 at every sample including after return (pre 7); reps 2-5 read 8 at hidden samples and 7 after return (pre 7). The DOM marker count is not a monotone measure here (rendered-message window), so for rep 1 the marker delta was 0 although the screenshot shows the new reply once; for reps 2-5 delta at last hidden sample was +1. Screenshots after return show the new reply exactly once in all 5 reps.
- Observed: savePending (page handled reply end) logged while hidden/screen off in all 5 reps, ON and OFF. "Reply notice posted natively" only in ON reps (1, 3, 5).
- Observed: KeepAliveService started and ended cleanly in OFF reps too.
- Observed: mock saw exactly 1 POST per valid send (5 total).
- Not observed: any rep where the page failed to apply the reply before return.
- Interpretation left to the orchestrator.

## Refusals / incidents
- None from the guard (count of exit 89/92-99 in adb-commands.log: 0), no PICK-LOCK, no unexpected package, no input into another app, no lease lapse; notification shade never opened.
- Own error: first mock died with its PowerShell job (INVALID attempt above).

## Teardown
- Mock pid 48904 killed (pids.txt). reverse --remove tcp:6315 exit 0; forward --remove tcp:6316 exit 0; reverse --list empty (exit 0); net-status wifi_enabled=off associated=no validated=no. Lease not released.
