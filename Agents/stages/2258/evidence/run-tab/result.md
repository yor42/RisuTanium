# N1 Tab S9 probe, correction run (result)

STATUS: all rows T0-T6 ran. Observations only. Commands log: run-tab\adb-commands.log. Raw server log: probe\server\server-6340.log (T3/T4/T5 slices: run-tab\T3-raw.txt, T4-raw.txt, T5-raw.txt; T3 file holds only the earlier-slice output, see T3).
Guard form as briefed; serial R54WA00L3WH, own port 6340, scope-n1probe.json. APK SHA-256 verified = 4E6BC3B7...37B1F (match). Server PID 58500 (started by me, stopped at end).
The probe app is NOT uninstalled (guard cannot); the maintainer removes dev.risu.n1probe by hand.

## Identify
- shell "getprop ro.product.model" -> SM-X916N exit 0; release -> 16; sdk -> 36.

## Setup
- reverse --list: REFUSED exit 95 ("restricted serial ... reverse --list is refused"). Route stopped, no reverse list available (cannot report foreign reverses). Same refusal again at T6.
- reverse tcp:6340 tcp:6340 -> prints 6340, exit 0.

## T0
- install -r apk -> Success, exit 0; am start .MainActivity exit 0; 5 s; am start .S6Dump exit 0.
- dump: sdk=36 model=SM-X916N webview=com.google.android.webview/158.0.8127.92 canScheduleExact=false ignoringBatteryOpt=false standbyBucket=10 notificationsEnabled=false

## T1 (S1InexactFgs)
- armed allowIdle then=fgs delaySec=120; self_kill 3 s later; pidof ~10 s later -> 26327 (a NEW pid, proc_start pid=26327 at 09:33:56Z, ~0.2 s after the self-kill of 26168; not empty).
- alarm_fired pid=26327 latenessMs=90014 (wall 18:37:23, ~210 s after arming, i.e. ~90 s late vs +120 s).
- fgs_start_ok, fgs_created holdSec=180, startfg_ok, webview_created pss_kb=90252, page_loaded, localstorage ok, idb ok, stream 60 chunks/531 bytes over 60.7 s, ticks and pings ok (32 ticks seen by 09:40:03, drift 0-4 ms, no ping err), pss at stream_end 113420 kb. fgs_destroyed finished=true at 09:40:23Z. No fgs_start_refused. No run_done line appeared (event not emitted in this log).

## T2 (S2ExactFgs)
- pidof before -> 26327. am start exit 0.
- dump again (canScheduleExact=false), exact_denied id=mxsssl19 kind=exactAllowIdle, self_kill after 3 s. Nothing followed (no alarm). Process pid reused 26327 (not killed before).

## T3 (S3WorkWebView, no setForeground)
- pidof before -> empty (exit 1). am start exit 0.
- work_enqueued type=oneTime delaySec=120 fg=false webview=true holdSec=120 expedited=false network=true (pid 28365, 09:41:09Z); self_kill 09:41:12Z.
- No work_start, webview_created, tick, ping or stream line for this work in the 10 min wait (till ~09:51:20Z), and no work_end/work_interrupted. T3 work did not run within 10 min (and nothing logged from it later; no line with the T3 work was seen up to the end of T5).

## T4 (S4WorkSetFg)
- pidof before -> empty (exit 1). am start exit 0. work_enqueued fg=true (09:51:20Z); self_kill 09:51:23Z.
- work_start pid=28929 at 09:54:24Z (~184 s after enqueue) runAttemptCount=0 fg=true.
- setfg_refused ex=android.app.ForegroundServiceStartNotAllowedException msg="startForegroundService() not allowed due to mAllowStartForeground false: service dev.risu.n1probe/androidx.work.impl.foreground.SystemForegroundService"
- Work continued anyway: webview_created pss_kb=53820, page_loaded, localstorage ok count=2, idb ok, stream start 200, stream end chunks=60 bytes=531 ms=60651 (pss 71756), ticks=23 max drift 5 ms, ping_ok=23 ping_err=0, webview_destroyed, work_end stopped=false pss_kb=74064 at 09:56:25Z. No work_interrupted.

## T5 (S5AlarmWork)
- pidof before -> 28929 (process alive). am start exit 0.
- armed allowIdle then=work delaySec=120; self_kill 09:56:51Z.
- New process pid=30941 at 10:00:19Z; alarm_fired latenessMs=90239; work_enqueued expedited=true; work_start (tags alarm) fg=false at 10:00:19Z (~0.2 s after alarm).
- webview_created pss_kb=56860, page_loaded, localstorage ok count=3, idb ok, stream 60 chunks/531 bytes in 60.69 s (pss 76315), ticks=23 max drift 5 ms, ping_ok=23 ping_err=0, work_end stopped=false pss_kb=78645 at 10:02:20Z. No work_interrupted.

## T6
- pidof -> 30941. am start .S7Cancel exit 0; devlog `cancelled`, scenario S7Cancel.
- reverse --remove tcp:6340 -> exit 0. reverse --list -> refused exit 95 (same as setup).
- Server PID 58500 stopped.

## Not run / deviations
- reverse --list could not be recorded (policy refusal 95, route stopped, never retried or replaced).
- T1: pidof after the self-kill returned a pid (relaunch by the system for the alarm path is not what was expected; expected empty).
- Wake/unlock state of the tablet is not known (no input/dumpsys allowed); standbyBucket=10 and notificationsEnabled=false came from the dump line.
- The T3 wait loop and the 10-min shell timeout moved one command to background; no effect on the device.
