STATUS: done (all steps ran; observations only)

# Run B2 result (diagnostic, phone 2 2ac80128013f7ece, synthetic data). Observations and times only.

## Summary
- Slot 13:08:00 phone (PC clock about 4-5 s behind phone). App hidden (HOME) from 13:05:05 PC, not swiped away; screen stayed on (launcher visible at 13:05 and 13:09, b2-15/b2-16).
- No request reached the mock between the slot and 13:14:07 PC (poll every 10 s, b2-poll.txt: lines=20 throughout). App process pid 14987 stayed the same through the whole window (pidof 14987 at 13:14).
- At the slot minus 60 s, slot +1, +3 and +6 min reads: jobscheduler shows a pending SchedJobService job of our package (state RUNNABLE) in all four reads; alarm shows an RTC_WAKEUP alarm with SchedAlarmReceiver; logcat shows SamsungAlarmManager "Sending to uid : 10479" for our package at 13:08:00.008 (slot) and then every minute (13:09:00, 13:10:00, 13:11:00, 13:12:00, 13:13:03).
- First request reached the mock only after I ran `am start` (app brought to front, 13:14:03 PC / 13:14:07 phone): mock line 2026-12-21T04:14:11.403Z stream=true status=200; slot-to-request about 6 min 11 s PC clock (about 6 min 6 s on phone clock).
- Wi-Fi: net-status start 13:03 and end 13:14: `wifi_enabled=off associated=no validated=no`.

## Files (all in C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep\runB)
- adb log b2-adb.log; wrapper b2-h.ps1; poll b2-poll.txt (lease-renew each iteration, all renew=0).
- Reads: b2-jobsched-m60.txt, b2-alarm-m60.txt, b2-logcat-m60.txt (m60 taken from the combined stdout b2-m60-combined.txt split at markers, because `--out` was not honoured, see note); b2-{jobsched,alarm,logcat}-p60.txt, -p3.txt, -p6.txt; b2-date-p60/p3/p6.txt.
- Note on `--out`: for `shell dumpsys ...` and `exec-out logcat -d -t 4000` the guard accepted the call (exit 0) but wrote no file with `--out`; output came to stdout. For p60, p3 and p6 I redirected the wrapper output on the host to the files above. The adb log shows the logcat call as `exec-out logcat -t 4000` (guard rewrote `-d`). The m60 combined output (1.1 MB) was shown by the tool and is the same as the m60 files.
- Screenshots b2-01..b2-18.png.

## Steps
1. Seed: b2-01 shows Utility conversation. `input tap 482 1720` (New conversation), b2-02 empty conversation; tap on textarea, `input text Synthetic%sseed%sfive`, b2-03 shows "Synthetic seed five"; Send tapped 13:03:28 phone; b2-04: "You Synthetic seed five" and "Assistant Synthetic reply one"; mock line 2026-12-21T04:03:31.292Z stream=false status=200 (log 20 lines, baseline).
2. Schedule: tapped Schedule (b2-05), scrolled form (b2-06), typed message "Synthetic run B2" (b2-07), tapped Once, opened Time (b2-08 clock face 2:03 PM default), keyboard mode (b2-09), hour 1, minute 08 (b2-10, b2-11), SET, form showed 1:08 PM, Once, Date 12/21/2026 (b2-12, b2-13). Save tapped 13:04:56 phone; toast "Scheduled run saved" (b2-14). Slot 13:08 PM = about 3 min 4 s ahead of save (planned 4 min; clock was 13:04 when I set it).
3. HOME at about 13:05:05 PC (b2-15 launcher, screen on). Poll started 13:05:06 PC.
4. Reads (phone `shell date` at read start): m60 at 13:07:04; p60 at 13:09:00; p3 at 13:11:06; p6 at 13:14:00.
   Host Select-String counts (package string io.github.yor42.risutanium):
   - jobscheduler: m60 8, p60 8, p3 8, p6 8 lines. Same 8 lines each time (quoted once; only the state word differs): `JOB #u0a479/23031: c62f07b io.github.yor42.risutanium/.SchedJobService`; `u0a479 tag=*job*/io.github.yor42.risutanium/.SchedJobService`; `Source: uid=u0a479 user=0 pkg=io.github.yor42.risutanium`; `Service: io.github.yor42.risutanium/.SchedJobService`; `#u0a479/23031 from u0a479 idle: io.github.yor42.risutanium [RUN_ANY_IN_BACKGROUND allowed] RUNNABLE` (m60; "active, whitelisted:" at p60 and p3; "active:" at p6); `#u0a479/23031 from u0a479: io.github.yor42.risutanium RUNNABLE`; `10479: {io.github.yor42.risutanium}`; `<0>io.github.yor42.risutanium`.
   - alarm: 7 lines each read. m60: `RTC_WAKEUP #0: Alarm{16081bb type 0 when 1797826080000 io.github.yor42.risutanium}` (1797826080000 ms = 13:08:00 KST = the slot), `tag=*walarm*:io.github.yor42.risutanium/.SchedAlarmReceiver`, `operation=PendingIntent{f4066d8: PendingIntentRecord{439ff6c io.github.yor42.risutanium broadcastIntent}}`, a stats line `io.github.yor42.risutanium, u0: -6m2s784ms, -7m2s831ms, ... (16 offsets)`, `u0a479:io.github.yor42.risutanium +3s112ms running, 16 wakeups:`, `*walarm*:io.github.yor42.risutanium/.SchedAlarmReceiver`, `(AppSync) io.github.yor42.risutanium/0`. p60: pending alarm `Alarm{16e8a45 type 0 when 1797826200120 ...}` (13:10:00.120), 18 wakeups. p3: `Alarm{377f02 type 0 when 1797826320194 ...}` (13:12:00.194), 20 wakeups. p6: `Alarm{efc3fa type 0 when 1797826443172 ...}` (13:14:03.172), 22 wakeups. The alarm stats offsets show a wakeup about every 60 s.
   - logcat (regex risutanium|Sched|RisuJob|JobScheduler.*risutanium): m60 159 matches, p60 151; the earlier matches in them are WindowManager/SurfaceFlinger/InputMethodManager lines of our package (13:03-13:07, user-driven UI). For p3/p6 I narrowed (named adaptation, not the brief's plain query) to time >= 13:07 and excluding lines containing WindowManager|SurfaceFlinger|DispSync. p6 result, 25 lines, quoted (truncated at 260 chars; the lines beyond the shown ones are the repeated "Sent booster pkg" lines 13:12:06-13:12:12):
     - 13:08:00.008 SamsungAlarmManager: Sending to uid : 10479 action=null alarm=Alarm{16081bb type 0 when 1797826080000 io.github.yor42.risutanium}
     - 13:09:00.053 same, alarm=Alarm{efd78db ... when 1797826140051 ...}
     - 13:10:00.122 same, Alarm{16e8a45 ... 1797826200120}
     - 13:11:00.157 same, Alarm{564a823 ... 1797826260155}
     - 13:12:00.603 same, Alarm{377f02 ... 1797826320194}
     - 13:12:00.636 PkgPredictorService: Schedule next trigger time interval: 1 /now Time: 1797826320636
     - 13:12:00.637 PkgPredictorService: Schedule next trigger time: 1797829920636 reason = Alarm fired
     - 13:12:00.708 PkgPredictorService-BootUpBooster: mBootUpPkgList with AUF pkgs : [ io.github.yor42.risutanium,0, ...]
     - 13:12:00.709 PkgPredictorService-NapPreloadController: preloadWithUid pkg: [io.github.yor42.risutanium, ...]
     - 13:12:00.804 978 2988 D JobServiceContext: sendStopMessageLocked stop reason: job rescheduled by app
     - 13:12:05.716-13:12:12.717 NapPreloadController / ActivityManager [ML] booster lines naming io.github.yor42.risutanium (8 lines)
     - 13:13:03.127 SamsungAlarmManager: Sending to uid : 10479 action=null alarm=Alarm{4405cc1 type 0 when 1797826380631 io.github.yor42.risutanium}
     - 13:13:37.889 and .897 UT.Worker-General: schedule job a5bc076 (pid 31541, a different process than ours; matched by "Sched")
   - p3 (>=13:07, same exclusions): 4 matches, the SamsungAlarmManager lines for 13:08:00, 13:09:00, 13:10:00, 13:11:00.
   - No line in the narrowed p3/p6 sets mentions a request, a run start, a notification post or an SchedJobService start/stop other than the 13:12:00.804 "job rescheduled by app" line. I did not read lines of other apps beyond what the regex matched (matches that contain other package names are Samsung system services listing our package; quoted above only as shown).
5. Poll (b2-poll.txt): every 10 s from 13:05:06 to 13:14:07, lines=20 (no request); at 13:14:17.879 NEW REQUEST seen (lines=21), poll end 13:14:17.903. Mock tail: `2026-12-21T04:14:11.403Z /v1 stream=true status=200`. No request between 04:03:31.292Z (seed send) and 04:14:11.403Z.
6. Reopen: `shell am start -n io.github.yor42.risutanium/.MainActivity` at 13:14:07 phone (13:14:03 PC), output "Warning: Activity not started, its current task has been brought to the front", exit 0; pidof 14987 (same pid as before the hide). b2-17 (about 4 s after am start): page shows "You Synthetic run B2" and the text "No reply was received. Send a message to try again." (no assistant turn under it; status bar showed the in-flight icon). b2-18 (13:14:25 PC): "You Synthetic run B2" followed by "Assistant Synthetic reply one", the "No reply was received" line gone, token line "~25 / 500,000 tokens". One request line in the mock for this slot (the 04:14:11.403Z line). The scheduled-runs list was not opened, so the row state of the Once run was not read.

## State left in place
- App running pid 14987 on the Utility conversation with the B2 turn, screen on; forward tcp:6312 -> webview_devtools_remote_14987 (unchanged), tcp:6311 -> 3197 (older run, untouched); reverse `UsbFfs tcp:6320 tcp:6320`. Mock log 21 lines.
- Not done (as briefed): no helper start/end, no pm clear, no lease release, connection untouched, no dumpsys notification, no wifi/net/connectivity command. No refusals or non-zero exits from the guard. Taps were each aimed at elements seen in the latest screenshot.
