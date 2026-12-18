STATUS: ALL ROWS RAN (N-A..N-H); observations only, no acceptance judgment

# N1 Note 9 device rows (ticket #2258), request n1feas-n9a

## Summary
Device SM-N960N (serial 29f3cde9193f7ece), Android 10, WebView com.google.android.webview/156.0.8078.47, probe dev.risu.n1probe (APK SHA-256 verified 4E6BC3B7...37B1F before install). Port 6280, PC server PID 68172 started and stopped by me. Wi-Fi off/associated=no at start, after N-F reboot, and at end. No reverse other than mine. Lease renewed at least every ~55 s, never refused. No stop condition, no guard refusal (no exit 89/95/97/99).
Rows that ran: N-A, N-B, N-C, N-D, N-E, N-F, N-G, N-H. Rows not run: none.
Full per-row raw event logs (whole events.log as of row end): run-n9\events-N-A.txt, events-N-B.txt, events-N-B2.txt, events-N-C.txt, events-N-C2.txt, events-N-D.txt, events-N-E.txt (and -mid), events-N-F-pre.txt, events-N-F.txt, events-N-G.txt, events-N-H.txt. Guard command log: run-n9\adb-commands.log. PC server log: probe\server\server-6280.log (501 lines at end). Reset helper evidence: reset-start-evidence.md, reset-end-evidence.md, census-*.txt.

Command form for every adb call (abbreviated below as `adbg ... -- <args>`): node adbg.mjs --serial 29f3cde9193f7ece --log <run>\adb-commands.log --own-ports 6280 --own-package io.github.yor42.risutanium -- <args>. All adb calls exit 0 except `shell pidof dev.risu.n1probe` which exits 1 when no process exists.

## Setup
- start helper: workflow-device-reset.mjs start --request n1feas-n9a --run <run> (no --apk) -> status ok, removedHelpers [], stranded [].
- net-status 18:31:49: wifi_enabled=off associated=no validated=no. getprop model SM-N960N, release 10. `reverse --list` empty. pm list packages -3 showed no dev.risu.* package (includes io.github.yor42.risutanium, io.github.yor42.tbdriver, untouched).
- `reverse tcp:6280 tcp:6280` 18:31:57 -> exit 0, list: `UsbFfs tcp:6280 tcp:6280`. install -r 18:32:20 Success. am start .MainActivity 18:32:21; SETPORT 6280 and DUMP broadcasts.
- DUMP line: `evt=dump sdk=29 model=SM-N960N webview=com.google.android.webview/156.0.8078.47 canScheduleExact=n/a ignoringBatteryOpt=false standbyBucket=10 notificationsEnabled=true port=6280`

## N-A: S1InexactFgs (allowIdle 120 s, then=fgs), screen-off
Commands: `am start -n dev.risu.n1probe/.S1InexactFgs` 18:32:32; sleep 5 s; `pidof` 18:32:38 exit 1 (empty); `input keyevent KEYCODE_SLEEP` 18:32:38; `pidof` exit 1.
Events (non-tick/chunk/ping lines):
```
wall=2026-12-18T18:32:33.033+09:00 pid=25090 evt=armed id=mxssi2ym kind=allowIdle then=fgs delaySec=120 at=1797586473023 port=6280
wall=2026-12-18T18:32:36.036+09:00 pid=25090 evt=self_kill name=S1InexactFgs
wall=2026-12-18T18:35:44.419+09:00 pid=25410 evt=proc_start
wall=2026-12-18T18:35:44.468+09:00 pid=25410 evt=alarm_fired id=mxssi2ym kind=allowIdle then=fgs latenessMs=71440
wall=2026-12-18T18:35:44.555+09:00 pid=25410 evt=fgs_start_ok id=mxssi2ym
wall=2026-12-18T18:35:44.562+09:00 pid=25410 evt=fgs_created holdSec=180 port=6280 startId=1
wall=2026-12-18T18:35:44.586+09:00 pid=25410 evt=startfg_ok
wall=2026-12-18T18:35:44.834+09:00 pid=25410 evt=webview_created port=6280 pss_kb=70347
wall=2026-12-18T18:35:44.962+09:00 pid=25410 evt=js page_loaded ua=...Android 10; SM-N960N ... Chrome/156.0.8078.47 ... port=6280
wall=2026-12-18T18:35:44.967+09:00 pid=25410 evt=js localstorage ok count=1
wall=2026-12-18T18:35:45.029+09:00 pid=25410 evt=js idb ok count=1
wall=2026-12-18T18:35:46.011+09:00 pid=25410 evt=js stream start status=200
wall=2026-12-18T18:36:45.543+09:00 pid=25410 evt=js stream end chunks=60 bytes=531 ms=60572
wall=2026-12-18T18:36:45.582+09:00 pid=25410 evt=pss at=stream_end pss_kb=81389
wall=2026-12-18T18:38:44.913+09:00 pid=25410 evt=webview_destroyed ticks=35 ping_ok=35 ping_err=0 chunks=60 js=135
wall=2026-12-18T18:38:44.952+09:00 pid=25410 evt=run_done reason=hold_elapsed ticks=35 ping_ok=35 ping_err=0 chunks=60 js=135 pss_kb=83580
wall=2026-12-18T18:38:45.053+09:00 pid=25410 evt=fgs_destroyed finished=true
```
Counts (parsed): ticks 36 (35 reported at destroy), max drift 5 ms, ping ok 35 / err 0, stream chunks 60. Cold start: proc_start pid 25090 (self_kill) -> pid 25410. Alarm armed for 18:34:33 per `at`; fired 18:35:44 (latenessMs=71440).
After row: CANCEL; `pidof` still 25410 after 10 s (process alive; `am kill` used before N-B, pidof then exit 1).

## N-B: S3WorkWebView (oneTime 120 s, CONNECTED, webview hold 120 s, fg=false), screen-off
Commands: `am kill` (18:39:43); KEYCODE_WAKEUP 18:39:46; `am start .S3WorkWebView` 18:39:46; KEYCODE_SLEEP 18:39:49; `pidof` exit 1 at 18:39:55. Polled events ~14 min (18:39:55 to ~18:54).
```
wall=2026-12-18T18:39:47.360+09:00 pid=25818 evt=proc_start
wall=2026-12-18T18:39:47.461+09:00 pid=25818 evt=work_enqueued type=oneTime delaySec=120 fg=false webview=true holdSec=120 port=6280 expedited=false network=true
wall=2026-12-18T18:39:47.462+09:00 pid=25818 evt=scenario name=S3WorkWebView
wall=2026-12-18T18:39:50.464+09:00 pid=25818 evt=self_kill name=S3WorkWebView
wall=2026-12-18T18:47:07.271+09:00 pid=26146 evt=proc_start
```
Observation: no work_start, no work_end, no webview, no js lines in ~14 min (past the 8 min limit). A process pid 26146 started 18:47:07 with only proc_start and was still alive at 18:54:04 (pidof 26146; logcat showed nothing further). Logged `network=true` (CONNECTED constraint) with Wi-Fi off and no data connection set up by me. I sent CANCEL 18:54:11 (events-N-B2.txt: ctl CANCEL, cancelled) and `am kill`; pidof exit 1.

## N-C: S4WorkSetFg (same, fg=true), screen-off
Commands: WAKEUP 18:54:24; `am start .S4WorkSetFg`; SLEEP 18:54:30; `pidof` exit 1 18:54:33; waited to 19:01:57.
```
wall=2026-12-18T18:54:25.134+09:00 pid=26376 evt=proc_start
wall=2026-12-18T18:54:25.232+09:00 pid=26376 evt=work_enqueued type=oneTime delaySec=120 fg=true webview=true holdSec=120 port=6280 expedited=false network=true
wall=2026-12-18T18:54:25.233+09:00 pid=26376 evt=scenario name=S4WorkSetFg
wall=2026-12-18T18:54:28.236+09:00 pid=26376 evt=self_kill name=S4WorkSetFg
```
Observation: no work_start/setfg/work_end in 7.5 min. At 19:02:11 `pidof` empty; my CANCEL caused `proc_start pid=26578` then `cancelled` (events-N-C2.txt). Nothing else fired.

## N-D: S5AlarmWork (allowIdle 120 s then=work, expedited work, webview hold 120 s), screen-off
Commands: `am kill` 19:02:15; WAKEUP 19:02:18; `am start .S5AlarmWork`; SLEEP 19:02:23; `pidof` exit 1 19:02:27; polled until work_end seen 19:07:04.
```
wall=2026-12-18T19:02:19.069+09:00 pid=26713 evt=armed id=mxstkd2p kind=allowIdle then=work delaySec=120 at=1797588259058 port=6280
wall=2026-12-18T19:02:22.073+09:00 pid=26713 evt=self_kill name=S5AlarmWork
wall=2026-12-18T19:04:19.986+09:00 pid=26892 evt=proc_start
wall=2026-12-18T19:04:20.024+09:00 pid=26892 evt=alarm_fired id=mxstkd2p kind=allowIdle then=work latenessMs=966
wall=2026-12-18T19:04:20.154+09:00 pid=26892 evt=work_enqueued id=mxstkd2p expedited=true webview=true holdSec=120
wall=2026-12-18T19:04:20.505+09:00 pid=26892 evt=work_start runAttemptCount=0 tags=[alarm, dev.risu.n1probe.ProbeWorker, n1probe] fg=false webview=true holdSec=120
wall=2026-12-18T19:04:20.771+09:00 pid=26892 evt=webview_created port=6280 pss_kb=72173
wall=2026-12-18T19:04:20.897+09:00 pid=26892 evt=js page_loaded ... port=6280
wall=2026-12-18T19:04:20.900+09:00 evt=js localstorage ok count=2 ; 19:04:20.933 evt=js idb ok count=2
wall=2026-12-18T19:04:21.938+09:00 pid=26892 evt=js stream start status=200
wall=2026-12-18T19:05:21.534+09:00 pid=26892 evt=js stream end chunks=60 bytes=531 ms=60631
wall=2026-12-18T19:05:21.581+09:00 pid=26892 evt=pss at=stream_end pss_kb=85909
wall=2026-12-18T19:06:20.861+09:00 pid=26892 evt=webview_destroyed ticks=23 ping_ok=23 ping_err=0 chunks=60 js=111
wall=2026-12-18T19:06:20.874+09:00 pid=26892 evt=work_end stopped=false ticks=23 ping_ok=23 ping_err=0 chunks=60 js=111 pss_kb=87075
```
Counts: ticks 23, max drift 5 ms, ping ok 23 / err 0, chunks 60. Cold start pid 26713 -> 26892. No fgs events in this row (work run, fg=false).

## N-E: Doze (force-idle), 20 min
Commands (all exit 0): CANCEL, `am kill` 19:07:16; WAKEUP 19:07:19; ARM `--es kind allowIdle --ei delaySec 300 --es then notify` 19:07:21; WORK `--es type oneTime --ei delaySec 300 --ez fg false --ez webview false` 19:07:21; KEYCODE_HOME 19:07:23; KEYCODE_SLEEP 19:07:24; `dumpsys deviceidle force-idle` 19:07:24 -> "Now forced in to deep idle mode"; `get deep` -> IDLE. At 19:16:41 and 19:27:50 `get deep` -> IDLE. `dumpsys deviceidle unforce` 19:27:50 -> "Light state: ACTIVE, deep state: ACTIVE"; get deep -> ACTIVE.
```
wall=2026-12-18T19:07:21.250+09:00 pid=27241 evt=armed id=mxstqu7a kind=allowIdle then=notify delaySec=300 at=1797588741197 port=6280
wall=2026-12-18T19:07:21.560+09:00 pid=27241 evt=work_enqueued type=oneTime delaySec=300 fg=false webview=false holdSec=0 port=6280 expedited=false network=false
wall=2026-12-18T19:12:21.741+09:00 pid=27241 evt=work_start runAttemptCount=0 tags=[dev.risu.n1probe.ProbeWorker, n1probe, oneTime] fg=false webview=false holdSec=0
wall=2026-12-18T19:12:21.748+09:00 pid=27241 evt=work_end stopped=false
wall=2026-12-18T19:13:19.133+09:00 pid=27241 evt=alarm_fired id=mxstqu7a kind=allowIdle then=notify latenessMs=57936
wall=2026-12-18T19:13:19.196+09:00 pid=27241 evt=notified id=mxstqu7a
```
Observation: while deep state read IDLE (checked 19:07:24, 19:16:41, 19:27:50), work ran at 19:12:21 (due 19:12:21) and the inexact alarm fired at 19:13:19 (due 19:12:21, 58 s late). Both ran before unforce; nothing pending at unforce.

## N-F: Reboot, no launch afterwards
Commands: CANCEL, `am kill` 19:27:59; WAKEUP 19:28:02; ARM `kind allowIdle delaySec 420 then notify` 19:28:05 (armed at=1797590105235 = ~19:35:05); WORK `type oneTime delaySec 300 fg false webview true holdSec 60` 19:28:08 (due ~19:33:08); `reboot` 19:28:12 exit 0; `wait-for-device` returned 19:28:47 exit 0. `reverse --list` empty after reboot; `reverse tcp:6280 tcp:6280` 19:28:52 exit 0; list shows only my reverse; net-status: wifi_enabled=off associated=no validated=no. No unlock/launch/touch. Read at 19:41:30 (pidof 7279 alive) and 19:43:14.
```
wall=2026-12-18T19:29:11.300+09:00 elapsed=46259 pid=7279 evt=proc_start
wall=2026-12-18T19:30:12.740+09:00 elapsed=107705 pid=7279 evt=boot_received action=android.intent.action.BOOT_COMPLETED
wall=2026-12-18T19:30:12.851+09:00 elapsed=107805 pid=7279 evt=rearmed id=mxsuhi3q kind=allowIdle then=notify delaySec=0 at=1797590105235 port=6280
wall=2026-12-18T19:33:08.954+09:00 elapsed=283908 pid=7279 evt=work_start runAttemptCount=0 tags=[dev.risu.n1probe.ProbeWorker, n1probe, oneTime] fg=false webview=true holdSec=60
wall=2026-12-18T19:33:09.677+09:00 pid=7279 evt=webview_created port=6280 pss_kb=66587
wall=2026-12-18T19:33:10.291+09:00 pid=7279 evt=js page_loaded ... port=6280
wall=2026-12-18T19:33:10.316+09:00 evt=js localstorage ok count=3 ; 19:33:10.537 evt=js idb ok count=3
wall=2026-12-18T19:33:11.459+09:00 pid=7279 evt=js stream start status=200
wall=2026-12-18T19:34:09.815+09:00 pid=7279 evt=webview_destroyed ticks=11 ping_ok=11 ping_err=0 chunks=58 js=84
wall=2026-12-18T19:34:09.829+09:00 pid=7279 evt=work_end stopped=false ticks=11 ping_ok=11 ping_err=0 chunks=58 js=84 pss_kb=77621
wall=2026-12-18T19:34:09.870+09:00 pid=7279 evt=js stream err after chunks=58 ms=59456 TypeError: network error
wall=2026-12-18T19:34:09.908+09:00 pid=7279 evt=pss at=stream_end pss_kb=79941
wall=2026-12-18T19:38:45.617+09:00 elapsed=620572 pid=7279 evt=alarm_fired id=mxsuhi3q kind=allowIdle then=notify latenessMs=220382
wall=2026-12-18T19:38:45.686+09:00 pid=7279 evt=notified id=mxsuhi3q
```
Counts: ticks 11, max drift 5 ms, ping ok 11 / err 0, chunks 58 (stream error at webview destroy). Observation: after reboot with no user action the app process started (19:29:11, 63 s after reboot command), BOOT_COMPLETED received at 19:30:12, alarm re-armed from stored time (the original at was ~19:35:05); the work ran at 19:33:08 (on schedule) and the alarm fired 19:38:45 (220 s after its stored time). run-as cat of events.log worked while nothing was unlocked by me; lock-screen state was not inspected (not visible from events, not touched).

## N-G: Force-stop
Commands: `reverse --list` (mine only); CANCEL; `am kill` 19:43:26; ARM `allowIdle delaySec 120 then notify` 19:43:29; `am force-stop dev.risu.n1probe` 19:43:29; pidof exit 1; waited 300 s (to 19:48:31), pidof exit 1; `am start .MainActivity` 19:48:33; 20 s.
```
wall=2026-12-18T19:43:29.542+09:00 pid=16842 evt=armed id=mxsv1bai kind=allowIdle then=notify delaySec=120 at=1797590729517 port=6280
wall=2026-12-18T19:48:34.242+09:00 pid=17246 evt=proc_start
```
Observation: no alarm_fired within 5 min (alarm due ~19:45:29). After MainActivity launch only proc_start appeared in the following 20 s; no alarm_fired, no rearmed. (The `at` alarm was not logged as fired by 19:48:55.)

## N-H: Standby bucket rare
Commands: CANCEL 19:49:04; `am start .S6Dump` 19:49:05; HOME 19:49:09; `am set-standby-bucket dev.risu.n1probe rare` 19:49:10; `am get-standby-bucket` -> 40; WORK `oneTime delaySec 60 fg false webview false` 19:49:11; ARM `allowIdle delaySec 60 then notify` 19:49:11; KEYCODE_SLEEP 19:49:12; waited 10 min (to 19:59:15); get-standby-bucket -> 40.
```
wall=2026-12-18T19:49:05.537+09:00 pid=17246 evt=dump ... standbyBucket=10 ...
wall=2026-12-18T19:49:11.727+09:00 evt=work_enqueued type=oneTime delaySec=60 fg=false webview=false holdSec=0 port=6280 expedited=false network=false
wall=2026-12-18T19:49:12.310+09:00 evt=armed id=mxsv8ns6 kind=allowIdle then=notify delaySec=60 at=1797591012294 port=6280
wall=2026-12-18T19:50:11.850+09:00 evt=work_start runAttemptCount=0 tags=[dev.risu.n1probe.ProbeWorker, n1probe, oneTime] fg=false webview=false holdSec=0
wall=2026-12-18T19:50:11.855+09:00 evt=work_end stopped=false
wall=2026-12-18T19:50:12.369+09:00 evt=alarm_fired id=mxsv8ns6 kind=allowIdle then=notify latenessMs=75
wall=2026-12-18T19:50:12.458+09:00 evt=notified id=mxsv8ns6
```
Observation: same process (pid 17246, kept alive from the earlier MainActivity/S6 start) ran both on time with bucket 40 (rare).

## Teardown
CANCEL 19:59:26; `uninstall dev.risu.n1probe` -> Success; `reverse --remove tcp:6280` exit 0; `reverse --list` empty; net-status: wifi_enabled=off associated=no validated=no; PC server PID 68172 stopped; `workflow-device-reset.mjs end` -> status ok, removedHelpers [], baseline "equal", needsReset false, "released": "released" (the helper's own output; I did not call lease-release).

## Deviations / notes (observations only)
- The `pidof` check after CANCEL in N-A still returned 25410 after 10 s; I proceeded (then `am kill` before N-B).
- No `meminfo` call (pss lines exist).
- In N-B and N-C the work did not start in the observed windows (14 min and 7.5 min); network=true on those two rows only; N-E/N-F/N-H used network=false; N-D used expedited work (no network constraint logged).
- WORK extras form used: `--es type oneTime --ei delaySec N --ez fg false --ez webview <b> [--ei holdSec N]`.
