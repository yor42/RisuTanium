STATUS: ALL ROWS RAN (observations only, no acceptance judgment)

# DV-B2a-1 result (Note 9 serial 29f3cde9193f7ece, request b2a-dv1)

## Summary
All rows R0-R12, D1-D10 and End ran. No stop condition hit. No sched alarm, no job 23031/SchedJobService, no risutanium crash lines at any CHECK. no_backup had no sched entry at D6, D8, D10 (ls of no_backup/sched therefore not run). Full per-command transcript (exact commands, outputs, matches): C:\Users\yor42\AppData\Local\Temp\risu-b2a\dv1\transcript.txt. Raw dumps per tag are in the same folder (<tag>-alarm/jobs/crash/logcat.txt, R7-pkg, D5-pkg, *-act.txt, *-nobackup.txt, R4/R11/D3/D9.png). Guard log: adb-commands.log.

## Findings (observations)
- R0: reset-helper start status ok (removedHelpers [], stranded []). net-status: wifi_enabled=off associated=no validated=no. reverse --list: empty output, exit 0.
- R1 SHA-256 all four match the pinned values (BASE_REL B408F2.., HEAD_REL A340FD.., BASE_DBG 3B6F17.., HEAD_DBG C95FAA..).
- R2 uninstall: Success. R3 install -r BASE_REL: Success. R4 am start ok; screenshot R4.png. The requested pattern 'mResumedActivity|topResumedActivity' matched 0 lines in R4-act.txt (Android 9 format); adaptation pattern 'ResumedActivity' matched: "ResumedActivity: ActivityRecord{aefdd24 u0 io.github.yor42.risutanium/.MainActivity t3439}". R11, D3, D9: mResumedActivity = io.github.yor42.risutanium/.MainActivity.
- R5 HOME ok. R6 install -r HEAD_REL: Success (update in place, no INCOMPATIBLE).
- R7 dumpsys package: versionCode=1003, versionName=0.1.3, lastUpdateTime=2026-12-19 19:18:54. BootRearmReceiver (filter) lists BOTH android.intent.action.BOOT_COMPLETED and android.intent.action.MY_PACKAGE_REPLACED: YES. SchedAlarmReceiver and SchedJobService: 0 lines in R7-pkg.txt (pattern 'Sched|BIND_JOB' count 0), so neither component nor BIND_JOB_SERVICE appears in dumpsys package output. RECEIVE_BOOT_COMPLETED granted=true. D5 (debug HEAD): same result; versionCode=1003, lastUpdateTime=2026-12-19 19:24:24, BootRearmReceiver both actions, no Sched lines.
- R8 logcat: "ActivityManager: Start proc 21350:io.github.yor42.risutanium/u0a491 for broadcast {.../BootRearmReceiver}" at 19:18:56 (after the update). D6 logcat shows the same start-proc for BootRearmReceiver (19:24:26, u0a492).
- R9/D7 reboot: reboot, wait-for-device exit 0; first getprop sys.boot_completed poll (10 s) returned 1; then +45 s; net-status wifi_enabled=off associated=no validated=no. dumpsys alarm uptime at the following CHECK: +1m9s (R10 nowELAPSED=78582, D8 nowELAPSED=78813), so a real reboot happened. Logcat -t 3000 at R10/D8 covers only the last few seconds, so it does not show boot-time BootRearm activity (0 matching lines); this is a window limit, not evidence either way.
- R11/R12, D9/D10: open, hide, reopen (second am start: "Warning: Activity not started, its current task has been brought to the front"), hide all exit 0.
- run-as ls -la no_backup (D6, D8, D10): entries only .webview and exit-record; no sched entry.
- Job scheduler: the jobscheduler dump for the package contains only the header line "10491/10492: {io.github.yor42.risutanium}" (R8, R10, R12, D6, D8, D10); no JOB # lines for the package. No 231xx reminder jobs seen either. Note: the requested regex 'JOB #|#u0a|...' matched ~199 lines of other packages (system dump), so I narrowed the displayed filter to 'risutanium|23031|SchedJobService|JOB #[0-9]+/231[0-9][0-9]' (adaptation; raw files unchanged).
- Alarm: the only 'risutanium' line in each dumpsys alarm is "(AppSync) io.github.yor42.risutanium/0". Pattern 'SchedAlarmReceiver|risutanium.*sched|sched.*risutanium' matched 0 lines at every tag. (The raw pattern 'sched' matches unrelated system alarm tags, e.g. ACTION_FORCE_STOP_RESCHEDULE; those are not risutanium.)
- Crash buffer: no line containing 'risutanium' or 'FATAL' at any tag. Logcat pattern matches in R12/D6/D10 are only adb "AndroidRuntime" lines from the shell input command (uid 2000) and the BootRearm start-proc line; no FATAL EXCEPTION.
- End: reverse --list empty (exit 0). net-status wifi_enabled=off associated=no validated=no. reset-helper end: status ok, baseline equal, released, needsReset false, removedHelpers [].
- HEAD_DBG (head-debug.apk) is left installed.

## Rows not run
None skipped. ls of no_backup/sched not run (no sched entry in no_backup).

## Closing table
| CHECK tag | sched alarm present | job 23031 present | risutanium crash lines | no_backup/sched present |
|---|---|---|---|---|
| R8 | no | no | no | n.a. |
| R10 | no | no | no | n.a. |
| R12 | no | no | no | n.a. |
| D6 | no | no | no | no |
| D8 | no | no | no | no |
| D10 | no | no | no | no |

## Incidents
None. The lease was released by reset-helper end (not by hand). Token was never written to a file or printed.
