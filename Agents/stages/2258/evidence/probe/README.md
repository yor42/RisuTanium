# N1 Probe (throwaway, debug-signed, debuggable)

Package `dev.risu.n1probe`, label "N1 Probe", minSdk 24, target/compile 36. Kotlin 1.9.25, AGP 8.11.0, work-runtime-ktx 2.10.0.
APK: `n1probe-debug.apk` (sha256 in `n1probe-debug.apk.sha256.txt` and hand-back). Source: this folder (`app/src/main`). Built with JDK 21 (Zulu, from ~/.gradle/jdks).

Package/receiver shorthand below: `P=dev.risu.n1probe`.

## Install / start
    adb install -r n1probe-debug.apk
    adb shell pm grant dev.risu.n1probe android.permission.POST_NOTIFICATIONS     (Android 13+)
    adb shell am start -n dev.risu.n1probe/.MainActivity                          (shows last 40 log lines)

## PC server (adb reverse)
    node server\probe-server.mjs 6340        (default port 6340; 127.0.0.1 only)
    adb reverse tcp:6340 tcp:6340
Routes: GET /ping -> pong; GET /stream -> 60 one-second chunks; POST /log -> app event sink (`devlog <line>`).
Server log: `server\server-<port>.log` (ISO receive time + line) and stdout.

## Port
Stored in SharedPreferences (`n1probe_cfg`, key `port`, default 6340; CANCEL does not clear it). Any broadcast with extra `port` stores it. Page uses the stored port (query `?port=` is injected by the host).

    adb shell am broadcast -n dev.risu.n1probe/.CtlReceiver -a dev.risu.n1probe.SETPORT --ei port 6340

## Broadcasts (explicit component; need broadcast allowed by the guard)
    adb shell am broadcast -n dev.risu.n1probe/.CtlReceiver -a dev.risu.n1probe.ARM --es kind <set|allowIdle|exactAllowIdle|alarmClock> --ei delaySec 120 --es then <notify|fgs|work> [--ei holdSec N] [--ei port N]
    adb shell am broadcast -n dev.risu.n1probe/.CtlReceiver -a dev.risu.n1probe.WORK --es type <oneTime|periodic> --ei delaySec 120 --ez fg <true|false> --ez webview <true|false> --ei holdSec 120 [--ez network true] [--ez expedited true] [--ei port N]
    adb shell am broadcast -n dev.risu.n1probe/.CtlReceiver -a dev.risu.n1probe.CANCEL
    adb shell am broadcast -n dev.risu.n1probe/.CtlReceiver -a dev.risu.n1probe.DUMP
    adb shell am broadcast -n dev.risu.n1probe/.CtlReceiver -a dev.risu.n1probe.SETPORT --ei port N
Notes: one alarm slot (a new ARM replaces). ARM `then=fgs` default holdSec 180, `then=work` default 120. Periodic work = 15 min, unique name `n1probe_periodic`, KEEP. Exact kinds on API 31+ without permission log `evt=exact_denied`. Grant exact alarm if needed: `adb shell appops set dev.risu.n1probe SCHEDULE_EXACT_ALARM allow`.

## Scenario activities (guard-friendly: `am start -n dev.risu.n1probe/.<Name>`, no extras)
Each runs in onCreate, logs `evt=scenario name=<N>`, then (S1-S5) after 1 s `finishAndRemoveTask()` and after 2 more s logs `evt=self_kill` and `Process.killProcess` (swipe-away + reclaim).
| Activity | Does |
|---|---|
| `.S1InexactFgs` | ARM allowIdle, delay 120 s, then=fgs |
| `.S2ExactFgs` | DUMP, then ARM exactAllowIdle 120 s then=fgs (or `exact_denied`, nothing armed) |
| `.S3WorkWebView` | oneTime work, 120 s delay, CONNECTED, webview hold 120 s, fg=false |
| `.S4WorkSetFg` | same, fg=true (setForeground from background) |
| `.S5AlarmWork` | ARM allowIdle 120 s then=work (expedited work, webview hold 120 s) |
| `.S6Dump` | DUMP only, no kill |
| `.S7Cancel` | CANCEL only, no kill |
Example: `adb shell am start -n dev.risu.n1probe/.S1InexactFgs`

## Reading results
    adb shell run-as dev.risu.n1probe cat files/events.log
    adb logcat -d -s N1PROBE:I
    adb logcat -s N1PROBE:I
Line format: `wall=<ISO8601 local> elapsed=<ms> pid=<pid> evt=<name> k=v ...`. Every line is also POSTed best-effort (background thread, 2 s timeout) to `http://127.0.0.1:<port>/log`, so with the guard on the tablet the PC server log is the record.

## Events
proc_start, ctl, armed, rearmed, exact_denied, arm_failed, alarm_fired (latenessMs), notified, fgs_start_ok, fgs_start_refused, fgs_created, startfg_ok, startfg_refused, fgs_timeout, run_done, fgs_destroyed, work_enqueued, work_start, setfg_ok, setfg_refused, work_end, work_interrupted, webview_created / webview_create_failed / webview_destroyed, js (page lines: page_loaded, localstorage, idb, tick n= drift=, ping ok/err, stream start/chunk/end/err), pss (at=stream_end), boot_received, rearm_past, dump (sdk, model, webview package/version, canScheduleExact, ignoringBatteryOpt, standbyBucket, notificationsEnabled), scenario, self_kill, cancelled, port_set. `pss_kb=` (Debug.getPss) appears on webview_created, pss at=stream_end, run_done and work_end.

## Manifest summary
Permissions: INTERNET, POST_NOTIFICATIONS, FOREGROUND_SERVICE, FOREGROUND_SERVICE_DATA_SYNC, RECEIVE_BOOT_COMPLETED, SCHEDULE_EXACT_ALARM, WAKE_LOCK (+ ACCESS_NETWORK_STATE from WorkManager). Not USE_EXACT_ALARM.
Components: MainActivity (launcher); S1..S7 activities (exported); CtlReceiver (exported); AlarmReceiver (not exported); BootReceiver (exported, BOOT_COMPLETED); HeadlessService (foregroundServiceType=dataSync, not exported); WorkManager SystemForegroundService (dataSync). Cleartext allowed (usesCleartextTraffic + network security config). Debuggable.
