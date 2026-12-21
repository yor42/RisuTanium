STATUS: ran DV-7, DV-9, DV-16 (data for all three recorded); observations only, no acceptance judgment

# Run A2 result. Phone 2 (2ac80128013f7ece), Android 10 (getprop ro.build.version.release = 10), APK rowsweep2-debug (sha256 as briefed, not re-read), synthetic data. Observations kept apart from interpretation.

Files in runA: adb-commands.log, screenshots a2-01..a2-30.png (a1-*.png are an earlier run, untouched), a2-h1-poll.txt and a2-h2-poll.txt (poll output). All adb calls through adbg with `--own-ports 6320,6321 --own-package io.github.yor42.risutanium`. Lease renewed before every step and every 10 s inside poll loops (no refusal seen). Token never written to any file.

Clocks: `shell date` 21:24:05 KST vs PC 12:24:00.492 UTC (= 21:24:00 KST): phone about 5 s ahead of the PC. Phone times below are phone clock; PC-aligned UTC = phone KST minus 9 h minus 5 s.

## Row 0 start
- `net-status`: `wifi_enabled=off associated=no validated=no` (exit 0). `wifi-window status`: `wifi-window none`. `reverse --list`: `UsbFfs tcp:6320 tcp:6320` (own mock port). `shell pidof`: 9310.
- `wifi-window open --minutes 40`: `wifi-window open serial=2ac80128013f7ece prior=off endsAt=2026-12-21T13:04:05.522Z` exit 0. net-status polled 4 s apart: on/no/no, on/no/no, then `wifi_enabled=on associated=yes validated=yes` from about 12:24:30 UTC.
- One call error: first screencap put `--out` after `--` (exit 2, guard usage message, nothing sent to the phone); repeated with `--out` before `--` (live-checks form).

## DV-7 swipe-away (H1)
- Setup (screens a2-01..a2-15): opened "Synthetic seed one", Schedule form. Message typed "Synthetic run H1". Time dialog (keyboard mode) set 9:31 PM; Repeats Once; Date 12/21/2026 (a2-14.png). Save tapped 21:26:55 phone; toast "Scheduled run saved" (a2-15.png). Slot = 21:31:00 phone (= 12:30:55 UTC), 4 min 5 s after Save. No separate saved-row list was found in the conversation view; the toast is the only confirmation seen.
- Input slips (disclosed): while the soft keyboard was up, two of my taps landed on keyboard keys (typed "2" into the message field, once into the hour field "98"); corrected with DEL keys before Save (a2-08..a2-12 show the corrected values). No input reached another app.
- 21:27:17 HOME then KEYCODE_APP_SWITCH (a2-17.png: our card centred, other apps' cards visible at left), `shell input swipe 540 900 540 100 200` exit 0 at 21:27:25; the recents then showed another app's card (a2-18.png, a file-manager card); `shell pidof io.github.yor42.risutanium`: no output, exit 1 (process gone). HOME sent. App not reopened until after the arrival.
- Poll every 10 s from 12:27:41 UTC (pidof every 30 s): pidof empty at 12:27:41 and 12:31:53; mock log stayed at 2 lines until 12:32:04.
- Arrival: mock `2026-12-21T12:31:57.125Z /v1 stream=true ARRIVE tools=[] toolmsgs=0`, then `12:31:57.236Z status=200 DONE text`. Lateness vs slot 12:30:55 UTC = 62 s.
- Filtered `dumpsys jobscheduler` (our package) at 12:32:12 UTC (phone 21:32:17): `-16s621ms START: #u0a479/23031 io.github.yor42.risutanium/.SchedJobService` and `-15s915ms STOP-P: ... app called jobFinished` (job started about 21:32:00.7 phone = about 12:31:55.7 UTC, ran about 0.7 s). `shell pidof` at that time: 15264 (a new process; it was gone before).
- Filtered `dumpsys notification` (our package) at 12:32:12 UTC: a NotificationRecord `pkg=io.github.yor42.risutanium id=7423 channel=scheduled_runs_v1 category=msg flags=0x10` (posted without any tap by me) plus the keepalive channel notification id 7421. (Note: my first jobscheduler read used `Select-String -Context 0,8`, which printed surrounding lines naming other packages; later reads were strictly filtered.)
- Reopen (`shell am start -n io.github.yor42.risutanium/.MainActivity`, exit 0, 21:32:2x phone): Home card "Synthetic seed one Updated 12/21/2026, 9:32:31 PM" (a2-19.png). Conversation (a2-21.png, a2-20.png): You "Synthetic seed one" / Assistant "Synthetic reply one" / You "Synthetic run H1" / Assistant "Synthetic reply one". One reply after H1.
- Mock request count for H1: mock lines went 2 to 4 (one ARRIVE + one DONE), so exactly one request.
- Poll window did not run to slot + 6 min because the arrival came at slot + 62 s.

## DV-9 Doze delay (H2)
- Setup: message "Synthetic run H2" (typed after the keyboard issue was understood; a2-24.png), Time 9:43 PM, Once, Date 12/21/2026 (a2-28.png). Save at 21:35:09 phone; toast "Scheduled run saved" (a2-29.png). Slot 21:43:00 phone (= 12:42:55 UTC), 7 min 51 s after Save.
- `KEYCODE_HOME` exit 0; `shell pidof` 15264 (process alive, hidden). `KEYCODE_SLEEP` exit 0. `shell dumpsys deviceidle force-idle`: output `Now forced in to deep idle mode`, exit 0 (the guard allowed it), at 21:35:29 phone.
- Poll every 10 s 12:35:39 to 12:50:55 UTC (two loops; renew each): mock lines stayed at 4 the whole time. Filtered deviceidle lines at 12:35:39, 12:45:06, 12:50:55: `mState=IDLE mLightState=OVERRIDE`; pid=[15264] at each reading.
- Filtered jobscheduler at 12:51:14 UTC (phone 21:51:19) while idle: `#u0a479/23031 from u0a479 idle: io.github.yor42.risutanium [RUN_ANY_IN_BACKGROUND allowed] RUNNABLE` and `#u0a479/23031 from u0a479: io.github.yor42.risutanium WAITING` (job queued and not running); earlier history `-19m18s311ms START` / `STOP-P` (the H1 run).
- `shell dumpsys deviceidle unforce` at about 12:51:14 UTC: output `Light state: ACTIVE, deep state: ACTIVE`, exit 0; filtered state afterwards `mState=ACTIVE mLightState=ACTIVE`.
- Arrival: mock `2026-12-21T12:51:15.645Z /v1 stream=true ARRIVE`, `12:51:15.756Z status=200 DONE text` (about 1 s after unforce). Lateness vs slot 12:42:55 UTC = 8 min 20 s (the whole delay lies inside the forced deep idle; the request came right after unforce). Mock total 6 lines = exactly one request for H2.
- Filtered jobscheduler after: `-15s314ms START: #u0a479/23031 io.github.yor42.risutanium/.SchedJobService`, `-14s868ms STOP-P: ... app called jobFinished` (run of about 0.45 s at about 12:51:15 UTC).
- Filtered notification after: two NotificationRecords id=7423 channel scheduled_runs_v1 for our package (tags a1051711-... for H2 and 7f6a629e-... for H1).
- `KEYCODE_WAKEUP` exit 0, then `am start ...MainActivity` exit 0 (output: "Warning: Activity not started, its current task has been brought to the front"). Conversation (a2-30.png) shows You "Synthetic run H2" followed by Assistant "Synthetic reply one" (one reply; H1 pair above not re-viewed in this frame, seen in a2-21.png). Phone clock 9:51.
- Not seen: a force-idle without unforce comparison, and a plain screen-off (non-forced) Doze run; the forced run was the only DV-9 variant.

## DV-16 job timing (computed from the two arrivals)
- H1: slot 12:30:55 UTC, arrival 12:31:57.125Z, lateness 62 s; app process absent from swipe (21:27:25) until the job started (about 12:31:55.7 UTC); pid 15264 appeared afterwards; job START to STOP-P about 0.7 s.
- H2: slot 12:42:55 UTC, arrival 12:51:15.645Z, lateness 8 min 20 s, under forced deep idle (`mState=IDLE`, job `RUNNABLE`/`WAITING`) and released within about 1 s of `deviceidle unforce`; job START to STOP-P about 0.45 s.
- Job: SchedJobService, uid u0a479, job id 23031 in both runs (same job id reused; `dumpsys jobscheduler` filtered by package name shows no latency or constraint lines for it beyond the RUNNABLE/WAITING states above; I did not read full job constraint blocks because the brief limits output to lines containing the package).
- Android version: 10.

## End state
- `wifi-window close`: `wifi-window closed serial=2ac80128013f7ece prior=off` exit 0. `net-status`: `wifi_enabled=off associated=no validated=no`. `wifi-window status`: `wifi-window none`. `reverse --list`: `UsbFfs tcp:6320 tcp:6320` (left in place). No forward made (6321 unused). `pidof` 15264, app in front on the Utility conversation. Mock log 6 lines (3 requests in total: seed at 12:16:38Z and H1 and H2). `deviceidle` back to ACTIVE.
- Lease not released, no reset helper, no pm clear, no hand edits to app state.

## Rows
- Ran: Row 0, DV-7, DV-9, DV-16. Not run: none. Deviations: the DV-7 observation ended at the arrival (slot + 62 s), not slot + 6 min; DV-9 used force-idle for the whole wait (the guard allowed it); the DV-9 plain screen-off variant was not run separately.
