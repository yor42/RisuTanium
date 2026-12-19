STATUS: COMPLETE (all rows R0-R12, D1-D10 and End ran; no STOP; observations only)

# DV-B2b1-1 result (Note 9 phone 2, serial 2ac80128013f7ece)

## Summary
Dormant check: in all 7 CHECK points no sched alarm, no job 23031/SchedJobService, no risutanium crash lines, no no_backup/sched entry, no scheduled_runs_v1 channel. Caveat for the interpreter: dumpsys package for the HEAD builds (R7, D5) lists only BootRearmReceiver; SchedAlarmReceiver and SchedJobService produced no line at all (case-insensitive search for "Sched" in R7-pkg.txt and D5-pkg.txt returned only none beyond BootRearm). Not judged here.

Adaptations (stated, not silent): (1) Check printed jobscheduler matches as counts plus only lines naming risutanium/23031/SchedJobService/231xx; the full 'JOB #|#u0a|...' match list is saved per tag in <tag>-jobs-matched.txt (all system-wide jobs, none risutanium). (2) For logcat item d I record total match count and print only matched lines naming risutanium/BootRearm/SchedAlarm/SchedJob/FATAL; the remainder matched are unrelated system/Finsky lines (full logs saved per tag). (3) Brief pattern for resumed activity matched on every tab except R4 (see R4). (4) My helper wrapper (h.ps1, h2.ps1 in the run folder) issues the brief's exact guard forms; each guard call renewed the lease first. The token was never printed; I briefly wrote it into h.ps1 and immediately replaced it with an env var reference (count of the token in the file is now 0).

Guard prefix G = node adbg.mjs --serial 2ac80128013f7ece --log <run>\adb-commands.log --own-ports 6310 --own-package io.github.yor42.risutanium -- <args>. All exit 0 unless noted.

## R0
- reset-helper start --request b2b-dv1 --token <redacted> --run <run>: status ok, resetDone false, removedHelpers [], stranded [].
- net-status: wifi_enabled=off associated=no validated=no (exit 0).
- G reverse --list: empty (exit 0).
- G shell pm list packages -3: 26 packages incl. io.github.yor42.risutanium (already installed), tbprobe, tbdriver, sbrowser, firefox; no dev.risu.*.

## R1 hashes (all four match the brief)
BASE_REL A340FDC6...8E7A, HEAD_REL DB99DBBC...8D63, BASE_DBG C95FAADE...7FA1, HEAD_DBG 184EDE15...D8A6.

## R2-R7
- R2 G uninstall io.github.yor42.risutanium -> Success.
- R3 G install -r BASE_REL -> Success.
- R4 G shell am start -n io.github.yor42.risutanium/.MainActivity; wait 20 s; R4.png; R4-act.txt: brief pattern mResumedActivity|topResumedActivity matched 0 lines. File contains TaskRecord A=io.github.yor42.risutanium, Activities=[ActivityRecord{f917115 u0 io.github.yor42.risutanium/.MainActivity t20010}], mRootProcess=ProcessRecord{...:io.github.yor42.risutanium/u0a476}. (Later rows matched the pattern.)
- R5 KEYCODE_HOME, wait 3 s.
- R6 G install -r HEAD_REL -> Success (update in place, no INSTALL_FAILED_UPDATE_INCOMPATIBLE).
- R7 dumpsys package (R7-pkg.txt): versionCode=1003 minSdk=24 targetSdk=36, versionName=0.1.3, lastUpdateTime=2026-12-20 02:58:27. BootRearmReceiver: "io.github.yor42.risutanium/.BootRearmReceiver filter" listed under both android.intent.action.BOOT_COMPLETED and android.intent.action.MY_PACKAGE_REPLACED; filter Actions BOOT_COMPLETED and MY_PACKAGE_REPLACED (BOTH: yes). Permission RECEIVE_BOOT_COMPLETED granted. SchedAlarmReceiver: no line. SchedJobService: no line; BIND_JOB_SERVICE: no line.

## CHECK blocks (commands: dumpsys alarm; dumpsys jobscheduler io.github.yor42.risutanium; logcat -d -b crash; logcat -d -t 3000; dumpsys notification; each redirected to <tag>-*.txt)
Alarm item a, identical in every tag: exactly 1 'risutanium' line, "(AppSync) io.github.yor42.risutanium/0" (context lines are other packages' AppSync). SchedAlarmReceiver occurrences in the alarm dump: 0; sched in risutanium context: 0.
Jobs item b, every tag: no line naming risutanium, 23031, SchedJobService or 231xx; the jobscheduler call output contains only system jobs (matched counts below).
Item e: the guard accepted dumpsys notification every time (exit 0); scheduled_runs_v1 lines 0.

| tag | alarm sched | job 23031 / SchedJobService | crash lines (risutanium/FATAL) | logcat total matches (own-app lines) | jobs matched lines | notif risutanium lines | scheduled_runs_v1 |
|---|---|---|---|---|---|---|---|
| R8 (after update, 15 s) | no | no | 0 | 41 (0 naming app; earlier BootRearm start proc at R6 update: "Start proc ...risutanium/u0a476 for broadcast {...BootRearmReceiver}") | 257 | 8 | 0 |
| R10 (after reboot) | no | no | 0 | 91 (0 naming app) | 243 | 5 | 0 |
| R12 (after open/hide/reopen/hide) | no | no | 0 | 31 (0 naming app) | 275 | 6 | 0 |
| D6 (debug update) | no | no | 0 | 23 (1 naming app: "Start proc 17157:io.github.yor42.risutanium/u0a477 for broadcast {.../io.github.yor42.risutanium.BootRearmReceiver}") | 275 | 6 | 0 |
| D8 (debug after reboot) | no | no | 0 | 68 (0 naming app) | 245 | 5 | 0 |
| D10 (debug after open/hide) | no | no | 0 | 39 (0 naming app) | 274 | 6 | 0 |

## R9 / D7 reboots
- reboot (no argument): exit 0; wait-for-device exit 0; sys.boot_completed read 1 at the first poll ("0 s" after wait-for-device); then waited 45 s; net-status: wifi_enabled=off associated=no validated=no (both reboots). R10-logcat begins 12-20 03:00:29 with a fresh "beginning of main" and BOOT_COMPLETED receivers from other packages, and the alarm dump shrank (line ~7799 to ~849), consistent with a reboot having occurred. No BootRearm or risutanium line appears in the R10/D8 logcat tail (3000 lines).

## R11 / D9
- R11: am start; wait 20 s; R11.png; mResumedActivity: ActivityRecord{a309411 u0 io.github.yor42.risutanium/.MainActivity t20012}. HOME, wait 5; am start again: "Warning: Activity not started, its current task has been brought to the front"; wait 10; HOME; wait 10.
- D9 (wait 30 s): D9.png; mResumedActivity ...MainActivity t20015; same HOME/am start (task brought to front)/HOME sequence with waits 5/15/10.
- Screenshots (R4.png, R11.png, D3.png, D9.png) were taken but not inspected or described by me.

## D1-D6, D8, D10 (debug half)
- D1 uninstall -> Success. D2 install -r BASE_DBG -> Success. D3 am start, wait 30 s, D3.png, mResumedActivity ...MainActivity t20013, HOME, wait 3. D4 install -r HEAD_DBG -> Success (update in place).
- D5 dumpsys package (D5-pkg.txt): same as R7: versionCode=1003, versionName=0.1.3, lastUpdateTime=2026-12-20 03:03:55, BootRearmReceiver under BOOT_COMPLETED and MY_PACKAGE_REPLACED (BOTH yes), no SchedAlarmReceiver / SchedJobService / BIND_JOB_SERVICE line.
- run-as ls -la no_backup (D6, D8, D10, identical entries): `.` , `..`, `.webview` (dir), `exit-record` (dir). No sched entry, so no ls of no_backup/sched was run. (D6-nobackup.txt, D8-nobackup.txt, D10-nobackup.txt)

## End
- G reverse --list: empty (exit 0). net-status: wifi_enabled=off associated=no validated=no (exit 0).
- reset-helper end: status ok, released "released", needsReset false, removedHelpers [], baseline "equal".
- HEAD_DBG (PR head a71a2863f debug build) is left installed on the phone.

## Closing table (per CHECK tag)
| tag | sched alarm | job 23031 | crash lines for risutanium | no_backup/sched | scheduled_runs_v1 |
|---|---|---|---|---|---|
| R8 | no | no | no | n.a. | no |
| R10 | no | no | no | n.a. | no |
| R12 | no | no | no | n.a. | no |
| D6 | no | no | no | no | no |
| D8 | no | no | no | no | no |
| D10 | no | no | no | no | no |

## Rows run / not run
All rows ran: R0-R12, D1-D10, End. No row skipped. Reminder job ids 23100-23199: none seen for risutanium in any tag. No guard refusals, no exit 89/93/97/99, no lease lapse.
