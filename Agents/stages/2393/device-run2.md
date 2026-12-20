# #2393 device run 2 result (phase 1 in progress)

Helper/tool wrappers (mine, in %TEMP%\risu-schedswitch\dev\run2-tools): a.ps1 renews the lease then calls the guard with the exact brief form; t.ps1 = tap + screencap; obs.ps1 = `shell date` + the two cdp.mjs calls. Every adb call is logged in adb-commands.log. Screenshots are s0-NN.png etc. in this folder.

## Pre-check
- `adbg net-status --serial 2ac80128013f7ece` -> `wifi_enabled=off associated=no validated=no` exit 0.
- `reverse --list` -> empty output, exit 0 (no reverses exist).
- Start helper `workflow-device-reset.mjs start ... --apk pinned --apk-sha256 B5E6...AEF1` -> status ok, removedHelpers [], stranded [], resetDone false. census-start.txt / reset-start-evidence.md in folder. Third-party census listed (incl. io.github.yor42.tbprobe, io.github.yor42.tbdriver, io.github.yor42.risutanium, vendor packages).

## S0 setup
- `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0; first screen = "No saved data was found..." dialog over Welcome page (s0-01). OK tapped (s0-02).
- `shell pidof` -> 17455 (one pid). `forward --list` empty; my script ran `forward --remove tcp:6310` once with nothing present -> adb error "listener 'tcp:6310' not found", exit 1 (no-op). `forward --no-rebind tcp:6310 localabstract:webview_devtools_remote_17455` -> `6310` exit 0. Observer install -> "installed" (phone date Sun Dec 20 22:46:30 KST 2026).
- Observer read #1 (22:46:35 KST): {"installed":true,"log":[["2026-12-20T13:46:30.363Z","visible","installed","toasts on screen at install: []"]],"onScreen":[]}
- Swipe up, "Skip setup" -> home (s0-04). Android keyboard is Korean Samsung; `input text` ASCII typed fine.
- Connection "Sched https": Settings > Connections > Add connection > Custom endpoint; Name field prefilled "Custom endpoint" (cleared with MOVE_END + 16 DEL), URL https://sched.invalid/v1, key typed (masked; card shows "•••• 0000"); Save -> card "Sched https / Custom model / Used by 1 custom model" after Add model. The card is collapsed; tapping it expands (Name, Key, Used here, Test, Custom models, Add model, Fetch models, Delete connection). "Add model" tapped once on expanded card: a model editor appeared with Model name EMPTY, Model ID EMPTY, Tokenizer Unknown, Format OpenAICompatible, additional parameters text; defaults accepted, nothing typed (s0-15, s0-16). "Used here" then read "Used by 1 custom model".
- Connection "Sched http" (URL http://sched.invalid/v1, same key) same steps (s0-19..s0-22); card showed "Not used anywhere" before Add model and "Used by 1 custom model" after.
- Presets: Utility home > Manage presets > New task preset. "Synthetic Preset": Name typed; Model button shows "Unknown" initially; Model picker list > "Custom models" row expands to rows "Custom  Sched https" and "Custom  Sched http" (s0-31, s0-37). Picked Sched https; Model button then reads "None" (s0-32/34); the Presets list card for Synthetic Preset shows `xcustom:::3743573d-e786-4ad1-a415-072dbb0022d2` (s0-35). "Synthetic Http": picked "Sched http"; list card shows `xcustom:::65b2924b-1b29-4c36-9b70-fbc03434af12` (s0-38). Preset Connection dropdown left at default ("Choose"/Global setting).
- Conversation 1: Utility > New Utility conversation, Task preset popup lists "Synthetic Preset"/"Synthetic Http"; chose Synthetic Preset, sent "Synthetic seed one" -> assistant error text "Failed: Error: error in request:"Error: error sending request: client error (Connect): dns error: failed to lookup address information: No address associated with hostname"" (s0-42); Remind me / Schedule buttons present. Conversation 2: preset popup showed Synthetic Preset preselected (s0-44); chose Synthetic Http (s0-45), sent "Synthetic seed two" -> same error (s0-47).
- Scheduled runs page (Settings > Reminders and scheduled runs, s0-48): "Reminders" section with note "Notifications arrive in a later update. Reminders are listed only." (this is the reminders note; the runs note "Scheduled runs can be set up, but they won't run until a later update." was NOT seen on this page); Scheduled runs box unchecked, a "Limits" disclosure, text "No scheduled runs. To add one, open a Utility conversation and choose Schedule."
- Tapped the "Scheduled runs" box (s0-49): confirm dialog text "Turn on scheduled runs? They'll send messages with your API keys at their set times, even when the app is closed." with NO / YES. Tapped YES at 22:53:5x.
  - Immediately after YES (s0-50) and at +10 s (s0-51, phone clock 10:54): the box is UNCHECKED, no status line visible anywhere on the page.
  - ~+18 s (s0-52, 22:54:12 KST): the box is CHECKED; still no status line visible.
- Observer read #2 (22:54:04) and #3 (22:54:12) both: log has only the install entry, onScreen [] (no toast).

## T1 outcome in front (Wi-Fi off; net-status read at start of run only, see pre-check)
- Conversation 1 opened from Recent conversations ("Synthetic seed one"); Schedule form showed "Runs with Synthetic Preset", "Limits: 1 run, up to 1000 tokens and 5 minutes", default Time "11:54 PM", Repeats default "Every day" highlighted. Typed Message "Synthetic run F", tapped Once (Date field appeared, "12/20/2026"), Time dialog: tapped 10 on the hour face, then the minute face (first minute tap gave 00, second tap gave 59) -> 10:59 PM, SET. (t1-06..t1-10)
- `shell date` right after Save: `Sun Dec 20 22:56:04 KST 2026`. Observer read at 22:56:06 KST: log gained ["2026-12-20T13:56:04.128Z","visible","toast","Scheduled run saved"], onScreen ["Scheduled run saved"] (t1-11 shows the toast).
- Scheduled runs page (t1-12, 22:56:23): box checked, "Active" list with one card: "10:59 PM", "Synthetic run F", "Synthetic seed one", "Runs with Synthetic Preset", "Dec 20, 2026", "Next: Dec 20, 2026, 10:59 PM", buttons Edit / Pause / Delete. Slot = 22:59:00 KST.
- Observer read pre-slot (phone date 22:58:36): log = [install entry, "Scheduled run saved" toast], onScreen [].
- t1-s10 (host 22:59:08, phone status bar 10:59, a small triangle app icon shown in the status bar): card still reads "Next: Dec 20, 2026, 10:59 PM". No toast visible.
- t1-s40 (host 22:59:38): card reads "Last: failed Dec 20, 2026, 10:59 PM". No toast visible.
- Observer read +60 (phone date 23:00:01): log = [install entry, "Scheduled run saved" toast] only, onScreen []. (No outcome toast recorded.)
- t1-s90 (host 23:00:26): card "Last: failed Dec 20, 2026, 10:59 PM". t1-s180 (host 23:01:56): same.
- Observer read +180 (phone date 23:02:02): log still = [install entry, "Scheduled run saved" toast], onScreen [].
- Run F's row ("Last:" line) at end: `Last: failed Dec 20, 2026, 10:59 PM`. The card still sits under "Active" with Edit / Pause / Delete.

## T2 hidden, then back
- `shell date` at start: `Sun Dec 20 23:02:19 KST 2026`. Utility home showed "Synthetic seed one - Updated 12/20/2026, 10:59:00 PM" and "Synthetic seed two - Updated 10:53:19 PM" (t2-01).
- Conversation 1 > Schedule form default Time "12:02 AM" and (after Once) default Date "12/21/2026" (t2-02, t2-04). DEVIATION from "Date as shown": I opened the Date dialog (t2-05, header "Mon, Dec 21") and picked 20 (SET) so the date was 12/20/2026; otherwise the run would have been dated tomorrow. Time set via dialog: PM, hour 11, minute tap gave 07 -> 11:07 PM (t2-03, SET). Message "Synthetic run G", Repeats Once, "Runs with Synthetic Preset".
- Save: `shell date` 23:03:36 KST; observer log gained ["2026-12-20T14:03:36.127Z","visible","toast","Scheduled run saved"]. Slot = 23:07:00 KST.
- Scheduled runs page (t2-08) shows F "Last: failed Dec 20, 2026, 10:59 PM" and G "11:07 PM Synthetic run G".
- Observer read (phone date 23:03:50): {"installed":true,"log":[install, saved-toast F 13:56:04.128Z, saved-toast G 14:03:36.127Z],"onScreen":[]}.
- `shell input keyevent KEYCODE_HOME` at host 23:03:53; home screen shown later (t2-09).
- At slot +3 min (phone date `Sun Dec 20 23:10:05 KST 2026`): `shell pidof io.github.yor42.risutanium` -> `17455` (alive, same pid as launch).
- `shell dumpsys jobscheduler io.github.yor42.risutanium` (912 output lines in t2-jobscheduler-full.txt; lines naming the package, copied verbatim):
```
  JOB #u0a477/23031: c89a397 io.github.yor42.risutanium/.SchedJobService
    u0a477 tag=*job*/io.github.yor42.risutanium/.SchedJobService
    Source: uid=u0a477 user=0 pkg=io.github.yor42.risutanium
      Service: io.github.yor42.risutanium/.SchedJobService
  #u0a477/23031 from u0a477 active: io.github.yor42.risutanium [RUN_ANY_IN_BACKGROUND allowed] RUNNABLE
  #u0a477/23031 from u0a477: io.github.yor42.risutanium RUNNABLE
    10477: {io.github.yor42.risutanium}
    <0>io.github.yor42.risutanium
```
- `shell am start -n io.github.yor42.risutanium/.MainActivity` (host 23:10:16.9): output "Starting: Intent { cmp=io.github.yor42.risutanium/.MainActivity }" and "Warning: Activity not started, its current task has been brought to the front", exit 0. Pid unchanged, so observer kept (no reinstall).
- Observer read ~+3 s (phone date 23:10:24): log = [install, saved F, saved G, ["2026-12-20T14:03:57.772Z","hidden","visibility","hidden"], ["2026-12-20T14:10:21.531Z","visible","visibility","visible"]], onScreen [] (no outcome toast).
- Observer read ~+15 s (phone date 23:10:34): identical log, onScreen [].
- Screenshots t2-s3, t2-s15 (Scheduled runs page, status-bar shows the app's small triangle icon in t2-s3): F "Last: failed ... 10:59 PM"; G card partly visible. After scrolling (t2-g-row.png, 23:10:45): G card "11:07 PM / Synthetic run G / Synthetic seed one / Runs with Synthetic Preset / Dec 20, 2026 / Last: started Dec 20, 2026, 11:10 PM" (no "Next:" line, no failed/skipped/missed word).

## T3 no repeat after kill
- `shell date` before: `Sun Dec 20 23:11:05 KST 2026` (host clock ~4 s behind the phone clock). `shell am force-stop io.github.yor42.risutanium` exit 0 (host 23:11:01.3). `shell pidof` after force-stop: no output, exit 1 (process gone).
- `shell am start -n io.github.yor42.risutanium/.MainActivity` returned at host 23:11:02.7 (output "Starting: Intent { cmp=io.github.yor42.risutanium/.MainActivity }", exit 0). New pid `9477` first seen at host 23:11:03.9. `forward --list` showed the stale line `2ac80128013f7ece tcp:6310 localabstract:webview_devtools_remote_17455`; `forward --remove tcp:6310` exit 0, `forward --no-rebind tcp:6310 localabstract:webview_devtools_remote_9477` -> `6310`. Observer install attempt succeeded first try: output `"installed"` at host 23:11:05.6, i.e. 2.9 s after the start command returned (observer's own log time 2026-12-20T14:11:10.244Z on the phone clock, phone date 23:11:07 at the start return + a few s). Install printed "installed" (not "already installed").
- Screenshots: t3-s3 (host 23:11:06.7, ~+4 s after start return) and t3-s10 (host 23:11:13.2, ~+10.5 s), t3-s30 (host 23:11:33): Utility home, "Recent conversations": "Synthetic seed one Updated 12/20/2026, 11:10:21 PM", "Synthetic seed two Updated 12/20/2026, 10:53:19 PM". No toast visible in any of the three.
- Observer read +10 s (phone date 23:11:18): {"installed":true,"log":[["2026-12-20T14:11:10.244Z","visible","installed","toasts on screen at install: []"]],"onScreen":[]}.
- Observer read +30 s (phone date 23:11:37): identical, onScreen [].

## T4 (connection refusal, run H, conversation 2 / Synthetic Http)
- Default Date on the form was 12/21 (time after midnight); changed to 12/20 via the date dialog (deviation from "Date as shown").
- H saved at host 23:12:47 (phone 23:12:52). Observer (UTC): 14:12:52.069 toast "Scheduled run saved"; 14:12:52.811 toast "This connection can't be used for scheduled runs Synthetic run H". Reads at ~+9 s, +39 s, +69 s: no further toasts.
- Scheduled runs page (t4-08.png): F "Last: failed Dec 20, 2026, 10:59 PM", G "Last: failed Dec 20, 2026, 11:10 PM" (earlier read in the run showed G "started ... 11:10 PM"), H "Runs with Synthetic Http", "Next: Dec 20, 2026, 11:22 PM", no Last line.
- HOME at host 23:14:06; wait 10 s; am start at 23:14:17 (output: "Activity not started, its current task has been brought to the front"). Observer: hidden 14:14:10.940Z, visible 14:14:21.755Z. Reads at +5 s and +20 s: no new toast, onScreen [].
- Delete H: tap Delete (t4-09.png shows Confirm "Delete this scheduled run? This cannot be undone."), tap YES. t4-10.png: Active list shows only F and G; H not present.

## End of phase 1
- Final observer read 23:15:41 phone time: no toasts after the T4 refusal. 
- net-status: wifi_enabled=off associated=no validated=no.
- No STOP condition, guard refusal or stray input. Lease not released, end helper not run, tcp:6310 forward left in place.

# Phase 2 (declared Wi-Fi window, started by the session's continue message)
## W0
- Command: adbg net-status. Output: wifi_enabled=on associated=yes validated=yes. shell date: Sun Dec 20 23:17:52 KST 2026 (exit=0). Status bar (w0-00/w0-01) shows the Wi-Fi icon.
- Observation: Wi-Fi on, as expected. App was on the Scheduled runs page; closed it twice (X) to the Utility home (w0-02.png): conversations "Synthetic seed one" (updated 11:10:21 PM) and "Synthetic seed two".

## W1 (run J, native-owned outcome, page hidden)
- shell date 23:18:39 before opening the form. Conversation 1 (Synthetic Preset): Schedule form defaulted to Time 12:18 AM, Repeats "Every day"; I typed "Synthetic run J", tapped Once (Date then showed 12/21/2026 = tomorrow, w1-06.png), set Time 11:23 PM via the time dialog (w1-08.png), and set Date to 12/20/2026 via the date dialog (w1-10/w1-11.png; the Date default showed tomorrow, so changed to today per the session's instruction). Save tapped at host 23:20:00.
- Observer (UTC) 14:20:04.903Z visible toast "Scheduled run saved". Slot = 23:23 KST (14:23 UTC).
- Opened Scheduled runs page (box checked; F and G rows as before). Observer read at phone 23:20:28 (verbatim): {"installed":true,"log":[["2026-12-20T14:11:10.244Z","visible","installed","toasts on screen at install: []"],["2026-12-20T14:12:52.069Z","visible","toast","Scheduled run saved"],["2026-12-20T14:12:52.811Z","visible","toast","This connection can't be used for scheduled runs Synthetic run H"],["2026-12-20T14:14:10.940Z","hidden","visibility","hidden"],["2026-12-20T14:14:21.755Z","visible","visibility","visible"],["2026-12-20T14:20:04.903Z","visible","toast","Scheduled run saved"]],"onScreen":[]}. pidof: 9477.
- HOME at host 23:20:32. Waited to host 23:26:01 (slot +3 min). Phone `shell date` 23:26:15. `shell pidof`: 9477 (same as before HOME; process alive).
- `shell dumpsys jobscheduler io.github.yor42.risutanium` (910 lines, full text in w1-jobscheduler-full.txt), package lines only:
    10477: {io.github.yor42.risutanium}
    Timer{<0>io.github.yor42.risutanium} NOT active, 0 running bg jobs
    <0>io.github.yor42.risutanium
    u0a477 / io.github.yor42.risutanium:
    -3m16s353ms START: #u0a477/23031 io.github.yor42.risutanium/.SchedJobService
    -1m54s959ms STOP-P: #u0a477/23031 io.github.yor42.risutanium/.SchedJobService app called jobFinished
- am start at host 23:26:19 ("Activity not started, its current task has been brought to the front"). pid unchanged (9477), so no reinstall. Observer reads at +3.6 s and +15.2 s (verbatim, phone dates 23:26:27 and 23:26:38). Both logs end with: ["2026-12-20T14:20:37.378Z","hidden","visibility","hidden"],["2026-12-20T14:26:23.697Z","visible","visibility","visible"],["2026-12-20T14:26:24.168Z","visible","toast","Scheduled run failed Synthetic run J"]; entries before them are the same as in the 23:20:28 read. +3.6 s read: onScreen ["Scheduled run failed Synthetic run J"]; +15.2 s read: onScreen [].
- Screenshots: w1-17.png (+4.5 s: toast "Scheduled run failed" / "Synthetic run J" on screen over the Scheduled runs page), w1-18.png (+16.3 s: no toast), w1-19.png (scrolled): run J row "11:23 PM", "Last: failed Dec 20, 2026, 11:24 PM", no Next line. F "Last: failed ... 10:59 PM", G "Last: failed ... 11:10 PM".

## W2 (run K, outcome in front, online)
- Conversation 1 (Synthetic Preset). Form defaults: Time 12:27 AM, Repeats "Every day"; after tapping Once the Date dialog showed Mon, Dec 21 (tomorrow), so I set it to 12/20/2026 (w2-08/w2-09.png); Time set to 11:31 PM (w2-07.png). Message "Synthetic run K". Save at host 23:28:27; observer 14:28:31.987Z toast "Scheduled run saved". Phone clock was about 5 s ahead of the host clock (phone `date` 23:28:55 at host 23:28:50.3-50.9), so the slot 23:31:00 phone = about 23:30:55 host.
- Stayed on the Scheduled runs page. KEYCODE_WAKEUP sent before the reads. Observer reads (verbatim JSON below only differs by the new last entry, all earlier entries as in the W1 +15 s read plus ["2026-12-20T14:28:31.987Z","visible","toast","Scheduled run saved"]):
  - 30 s before slot (host 23:30:30, phone date 23:30:35): log ends with the 14:28:31.987Z "Scheduled run saved" entry; onScreen [].
  - slot +60 s (host 23:32:01, phone date 23:32:05): same log, no new entry; onScreen [].
  - slot +180 s (host 23:33:56, phone date 23:34:00): same log, no new entry; onScreen [].
  Full log in all three reads: [["2026-12-20T14:11:10.244Z","visible","installed","toasts on screen at install: []"],["2026-12-20T14:12:52.069Z","visible","toast","Scheduled run saved"],["2026-12-20T14:12:52.811Z","visible","toast","This connection can't be used for scheduled runs Synthetic run H"],["2026-12-20T14:14:10.940Z","hidden","visibility","hidden"],["2026-12-20T14:14:21.755Z","visible","visibility","visible"],["2026-12-20T14:20:04.903Z","visible","toast","Scheduled run saved"],["2026-12-20T14:20:37.378Z","hidden","visibility","hidden"],["2026-12-20T14:26:23.697Z","visible","visibility","visible"],["2026-12-20T14:26:24.168Z","visible","toast","Scheduled run failed Synthetic run J"],["2026-12-20T14:28:31.987Z","visible","toast","Scheduled run saved"]].
- Screenshots at host 23:31:11 (w2-s10.png), 23:31:41 (w2-s40.png), 23:32:31 (w2-s90.png): Scheduled runs page, no toast visible; w2-s10.png status bar shows an extra small triangle icon next to the profile icon, absent in w2-s40/s90.
- Run K's row (w2-rows.png, 23:34): "11:31 PM", "Synthetic run K", "Last: failed Dec 20, 2026, 11:31 PM", no Next line. J "Last: failed ... 11:24 PM", G "Last: failed ... 11:10 PM".
- Observation: no outcome toast for K appears in the observer log or in the three screenshots.

## End of window and end of run
- `shell svc wifi disable` exit=0; `net-status` read back: wifi_enabled=off associated=no validated=no. shell date 23:34:17.
- `forward --remove tcp:6310` exit=0. `forward --list` (all lines): "29f3cde9193f7ece tcp:6271 localabstract:webview_devtools_remote_6073" (belongs to the other phone's serial, not ours; not touched). No tcp:6310 line.
- `reverse --list`: empty (exit=0). No reverse was created in this run, so no `reverse --remove` was sent.
- Wi-Fi never switched on or tapped by me; Android system Settings never opened.
- End helper (`workflow-device-reset.mjs end --request ss-phone-2 --token <hidden> --run ...run2 --apk ... --apk-sha256 ...`): exit=0, status ok, phase end, released "released", needsReset false, removedHelpers [], baseline "equal". Files: census-end.txt, reset-end-evidence.md.
- Rows run: S0, T1, T2, T3, T4 (phase 1), W0, W1, W2 (phase 2). Not run: none of the brief's rows; DV-2, DV-5, DV-6, D3, D4 are outside this brief.
- Deviations: the form's default Date showed tomorrow on T2, T4, W1 and W2 (changed to today by the date dialog); T1's first minute tap landed on 00 and was corrected (see T1); the W1/W2 first-attempt minute taps gave 23 and 30 respectively (W2 reselected to 31 before SET).
