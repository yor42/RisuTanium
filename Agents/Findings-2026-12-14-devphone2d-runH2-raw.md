# Run H2 result (#2040, phone 2 serial 2ac80128013f7ece), device-tester

STATUS: COMPLETE (5/5 reps ran, 0 INVALID, 0 refusals)

## Summary
HOME hide, 5 reps, arm order ON,OFF,ON,OFF,ON. In all 5 reps the chat DOM marker count was +1 at the +8 s hidden sample (reply already applied while hidden), regardless of arm. Per-rep raw files: rep1-ON.txt, rep2-OFF.txt, rep3-ON.txt, rep4-OFF.txt, rep5-ON.txt (full logcat, keep-alive reads, all samples), plus repN-ARM-setting.png and repN-ARM-return.png.

## Preflight
- apk (reference, not reinstalled): signed.apk sha256 F732A2CBF0BDF0C1131419664DCD785CC990D244441FED010DE34DF76455676A (Get-FileHash). Reset helper NOT run (per brief); app state as left by H1.
- net-status start: wifi_enabled=off associated=no validated=no. Before every rep: same (in each rep file).
- `reverse --list` at start: empty, exit 0. Ports 6315/6316 free on host before use.
- `pm list packages -3`: includes io.github.yor42.risutanium (plus standing packages), exit 0.
- Mock: node mock-openai.mjs --port 6315 --delay-ms 3000 --chunk-delay-ms 1000, node pid 56548 (pids.txt), one mock for whole run. reverse tcp:6315 exit 0. DevTools forward tcp:6316 to webview_devtools_remote_11448 (pid taken from the chromium logcat line, as H1), exit 0; CDP page http://tauri.localhost/, textarea present.
- Model URL read back (DOM, Settings > Chat Bot): http://127.0.0.1:6315/v1/chat/completions, model mock-model. Response Streaming checkbox: true. Scene chat C664 N30 present.
- Lease: lease-renew exit 0 before every rep (token not logged). (The "ok=False" text in rep files is only a failed text match of the script; exit=0.)
- Script: copy of H1 rep.ps1 with folder/mock log renamed (only change); files in runH2.

## Rep table (hide = KEYCODE_HOME, screen stays on, wakefulness Awake in all reads)
Marker = count of "[mock-reply]" in chat DOM text. CDP answer times are within ~0.2-0.35 s of the sample time in every case; no "no answer" occurred.

| rep | arm (DOM readback) | start wall | send->hide | pre markers | +8 s | +20 s | +30 s | +45 s | mock reqs (cum) | applied before return | after return +1/+4/+8 s | screenshot |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | ON (true) | 14:49:26 | 721 ms | 5 | 6 hidden | 6 | 6 | 6 | 1 | yes (+1) | 6/6/6 | new reply once |
| 2 | OFF (false) | 14:50:57 | 757 ms | 6 | 7 hidden | 7 | 7 | 7 | 2 | yes (+1) | 7/7/7 | new reply once |
| 3 | ON (true) | 14:52:24 | 749 ms | 7 | 8 hidden | 8 | 8 | 8 | 3 | yes (+1) | 7/7/7 | new reply once |
| 4 | OFF (false) | 14:53:51 | 781 ms | 7 | 8 hidden | 8 | 8 | 8 | 4 | yes (+1) | 7/7/7 | new reply once |
| 5 | ON (true) | 14:55:18 | 707 ms | 7 | 8 hidden | 8 | 8 | 8 | 5 | yes (+1) | 7/7/7 | new reply once |

Hide times (wall): rep1 14:49:58.585, rep2 14:51:29.462, rep3 14:52:56.236, rep4 14:54:23.711, rep5 14:55:50.467. visibilityState was "hidden" at every hidden sample and "visible" at every after-return sample.
Run elapsed from first rep start to last rep end: about 7.5 min (14:49:26 to 14:56:44).

### Keep-alive reads (identical pattern in all 5 reps)
- Before send: no KeepAliveService record (only SandboxedProcessService0); mWakefulness=Awake; no risutanium wake-lock lines; deviceidle mState=ACTIVE mLightState=ACTIVE; standby bucket 10.
- +8 s and +30 s: KeepAliveService record present with isForeground=true foregroundId=7421 (channel keepalive); no risutanium wake-lock lines in the filtered dumpsys power output; deviceidle ACTIVE/ACTIVE; standby bucket 10. foregroundServiceType not shown in the filtered lines (not captured).
- Mock request count: 1 per send, 5 total, same before and after return (mock-H2.log, 5 "request" events).

### Logcat per rep (tags KeepAliveService KeepAliveBridge NativeReplyNotices ReplyNotifier MainActivity RendererLoss RendererStall; identical at +45 s and after return)
- rep1 ON: 14:49:52.665 KeepAliveService Start accepted; 14:49:55.852 Page notice generating; 14:50:14.111 Page notice savePending; 14:50:14.439 NativeReplyNotices Reply notice posted natively; 14:50:24.301 Instance gone.
- rep2 OFF: 14:51:23.493 Start accepted; 14:51:26.760 generating; 14:51:47.945 savePending; 14:51:58.105 Instance gone. No NativeReplyNotices line.
- rep3 ON: 14:52:50.289 Start accepted; 14:52:53.426 generating; 14:53:11.596 NativeReplyNotices posted natively; 14:53:11.655 savePending; 14:53:21.854 Instance gone.
- rep4 OFF: 14:54:17.752 Start accepted; 14:54:20.967 generating; 14:54:41.254 savePending; 14:54:51.431 Instance gone. No NativeReplyNotices line.
- rep5 ON: 14:55:44.559 Start accepted; 14:55:47.728 generating; 14:56:05.874 NativeReplyNotices posted natively; 14:56:06.045 savePending; 14:56:16.220 Instance gone.
- No RendererLoss, RendererStall, ReplyNotifier or MainActivity lines in any rep.

### Screenshots (read, chat area)
rep1..5 return screenshots each show the "ping H2 repN ARM" user message followed by exactly one [mock-reply] answer, composer empty, no dialog. OK-button count after return: 0 in all reps.

## Observations kept separate from interpretation
- Observed: the reply was applied (marker +1 at +8 s, hidden, WebView answering CDP) in all 5 reps, ON and OFF alike. The +8 s sample is before the stream end (logcat savePending at about +16 to +20 s after hide) and the marker was already +1 then, so the count includes in-progress streamed text; the hidden samples alone cannot tell "applied at end" from "applied during stream". Screenshots after return show the complete reply once.
- Observed: after return, the marker count was unchanged from the last hidden sample in reps 1 (6) and 2 (7) and fell from 8 to 7 in reps 3, 4 and 5; screenshots show the new reply exactly once. Observed only; cause not investigated (the DOM count may reflect which older messages are rendered).
- Observed: NativeReplyNotices "Reply notice posted natively" appeared only in the ON reps (1, 3, 5), never in OFF reps (2, 4).
- Observed: KeepAliveService started (Start accepted, isForeground=true) in OFF reps too, ending with Instance gone.
- Not observed: any case where the reply failed to apply while hidden (earlier window 2 OFF case did not recur in 2 OFF reps here). No "applied about 4 s after return" case.
- Interpretation left to the orchestrator.

## Refusals / incidents
None. No guard refusal (exit 89/92/93/95/97/99 count in adb-commands.log: 0), no PICK-LOCK, no unexpected package, no input into another app, no lease lapse. Notification shade never opened. Dropped signals: none; foregroundServiceType not visible in the filtered output (only the isForeground line recorded).

## Teardown
- reverse --remove tcp:6315 exit 0; forward --remove tcp:6316 exit 0; reverse --list empty (exit 0).
- mock pid 56548 stopped (pids.txt); ports 6315/6316 free on host.
- net-status at end: wifi_enabled=off associated=no validated=no.
- Lease not released, not stop-renewed. App left in front on the chat, Reply notifications ON (rep 5 arm).
- Files: adb-commands.log, mock-H2.log, pids.txt in the run folder.
