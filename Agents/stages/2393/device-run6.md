STATUS: CHECKPOINT-A (phase 1 done: S0 and L1 ran; phase 2 and end helper NOT run)

# Run 6 result, phase 1 (device-tester, Note 9 2ac80128013f7ece, lease ss-phone-7)

## Summary
- Rows run: helper start, S0, L1. Not run: W0, V3 (phase 2), end of run (end helper, lease release, forward removal). Rows listed in the brief as not in this run (DV-2, DV-5, DV-6, D3, D4) not run.
- Lease: renewed by script before every adb call (a.ps1 wrapper, token read from file, never printed). No refusal.
- Observation in brief wording: run Q's slot passed (06:24:00) BEFORE my OFF tap (06:24:13); the row already read "Last: failed" in the first screenshot after the tap (see L1). So the OFF tap was not "slot +10 s with the run in flight" in effect; observations recorded as they were.
- Wrapper scripts (mine, under run6\h\): a.ps1 (one guarded adb call, form exactly section 2), t.ps1 (tap then a.ps1 screencap), ns.ps1 (net-status), probe.ps1 (CDP four allowed calls + forward steps), helper.ps1 (helper start). All adb calls are logged in adb-commands.log.
- Guard exit statuses were 0 for every call except one: `forward --no-rebind tcp:6310 ...` the first time returned "cannot rebind existing socket" (exit=1) because tcp:6310 pointed at an old pid (10471); I did `forward --remove tcp:6310` (the brief's step 2) and re-forwarded OK (output 6310, exit 0). CDP "target list failed" appeared before that, as a consequence.

## Pre-state
- `net-status` (before any row): `wifi_enabled=off associated=no validated=no` exit 0.
- `reverse --list`: empty, exit 0.
- `forward --list` at first probe install: `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_3197` (not created by this run; own port range but not created by me; never used), `2ac80128013f7ece tcp:6310 localabstract:webview_devtools_remote_10471` (stale from an earlier launch; removed by me), `29f3cde9193f7ece tcp:6271 localabstract:webview_devtools_remote_15169` (other phone, not mine; never touched).

## Helper start
Command: `node workflow-device-reset.mjs start --request ss-phone-7 --token <token> --run ...\run6 --apk ...schedswitch-9b3fd8401-debug.apk --apk-sha256 8C2CECBF9B7891DC4C0EBF321F23798F95D83C33A27BA9F7703B5E6F9D794241`
Output: status ok, phase start, resetDone true, removedHelpers [], stranded []. Evidence: reset-start-evidence.md, census-start.txt. Guard calls it made (exit 0 each): pm list packages -3, pm clear io.github.yor42.risutanium, install -r pinned APK, apk-readback, pm list packages -3. No INSTALL_FAILED_UPDATE_INCOMPATIBLE; no uninstall needed. Packages seen: 27 standing (all classified standing, incl. io.github.yor42.risutanium, io.github.yor42.tbprobe, io.github.yor42.tbdriver); no helpers, no strays.

## S0 setup
1. `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0. First screenshot s0-launch.png: lock/AOD clock screen (6:14, "Fully charged"). `shell input keyevent KEYCODE_WAKEUP` exit 0; s0-wake.png: app in front, "Welcome to RisuTanium" step 1 of 6 with the dialog "No saved data was found, so RisuTanium created a new empty profile..." and OK.
2. `shell pidof io.github.yor42.risutanium` -> `9416` (one number). `forward --list` (see Pre-state). After removing the stale tcp:6310 and `forward --no-rebind tcp:6310 localabstract:webview_devtools_remote_9416` (output 6310, exit 0), host: cdp.mjs 6310 -f obs-install.js -> `"installed"`; diag-install.js -> `"{\"installed\":true}"`; `shell date` Mon Dec 21 06:14:27 KST 2026; obs-read.js -> `{"installed":true,"log":[["2026-12-20T21:14:26.667Z","visible","installed","toasts on screen at install: []"]],"onScreen":[]}`.
3. First-run dialog OK tapped, swipe up, "Skip setup" tapped (s0-b.png, s0-c.png: Home, Roleplay tab, "Your first story starts here.").
4. Connection: hamburger > Settings (s0-d, s0-e) > Connections (s0-f) > Add connection > Choose a service (s0-g..s0-i, scrolled) > Custom endpoint. Name field was pre-filled "Custom endpoint"; replaced with `Sched https`; URL `https://sched.invalid/v1`; Key typed (shown as dots, last digits 0000). Save tapped (s0-m, s0-n): card "Sched https", "Custom model", key chip "···· 0000".
5. Add model: card tapped, the detail page shows "Custom models: No custom models yet", "Add model" tapped (s0-o, s0-p, s0-q). Defaults shown: Model name empty, Model ID empty, Tokenizer "Unknown", Format "OpenAICompatible", Additional Parameters default text (temperature=0.7, max_tokens=2000, reasoning_effort="high", header::anthropic-dangerous-direct-browser-access=true, stop=json::["</s>", "\n\n"], frequency_penalty={{none}}), Flags, Remove. "Used here: Used by 1 custom model" after adding. Accepted defaults (model name and ID left empty).
6. Preset: Utility tab > Manage presets > New task preset (s0-t..s0-v). Name `Synthetic Preset`. Model picker (s0-x, s0-y, s0-z): "Custom models" group, entry "Custom Sched https" tapped; Model button then reads "None" (s0-aa.png). Presets list shows "Synthetic Preset" with id text `xcustom:::537815f1-9471-47ae-8207-b6503649c3b2` (s0-ab.png). Home Utility "Quick start > Task presets: Synthetic Preset" (s0-ac.png).
7. Conversation 1: Home Utility > New Utility conversation (s0-ad); Task preset select showed Synthetic Preset (s0-ah/s0-ai). I typed `Synthetic seed one` into "Type a message" and tapped Send (s0-aj, s0-ak). Observation: Assistant message in red "Failed: Error: error in request:"Error: error sending request: client error (Connect): dns error: failed to lookup address information: No address associated with hostname"". "Schedule", "Remind me", "Copy as Markdown", "Save as .md" present (s0-ak.png). Incident-free stray: an earlier attempt in this row sent KEYCODE_BACK from the conversation (to hide the keyboard before I had seen Send); it left the conversation to Home (s0-af.png: "No Utility conversations yet", preset list still showing Synthetic Preset). I recreated the conversation by New Utility conversation; the only conversation that exists is the one with "Synthetic seed one" (Home later shows one recent conversation "Synthetic seed one, Updated 12/21/2026, 6:17:56 AM", l1-b.png).
8. Scheduled runs page: back arrow, hamburger > Settings > "Reminders and scheduled runs" (s0-an, s0-ao). Page text seen: "Reminder notifications on this device" checked; "Notifications arrive in a later update. Reminders are listed only."; "No reminders."; "Scheduled runs" section: box UNCHECKED, "Limits" panel, "No scheduled runs. To add one, open a Utility conversation and choose Schedule." The old note "Scheduled runs can be set up, but they won't run until a later update." was NOT seen on this page or elsewhere in the screenshots taken. (The Reminders line "Notifications arrive in a later update. Reminders are listed only." is a different sentence; recorded for completeness.)
9. Tapped the "Scheduled runs" box (68,965): s0-ap.png dialog "Confirm: Turn on scheduled runs? They'll send messages with your API keys at their set times, even when the app is closed." NO / YES (string matches the brief exactly). Tapped YES (795,1993), measured from tap start with a stopwatch.
   - diag-read at about 1 s after the tap command (stopwatch 0.94-1.31 s, `shell date` Mon Dec 21 06:18:25 KST 2026 just before): `{"diag":[],"box":{"checked":true,"disabled":false},"actionError":null,"observer":{"installed":true,"log":[["2026-12-20T21:14:26.667Z","visible","installed","toasts on screen at install: []"]],"onScreen":[]}}`
   - diag-read at about 5 s (stopwatch 5.03 s, `shell date` Mon Dec 21 06:18:29 KST 2026): identical JSON (box checked true, disabled false, diag [], actionError null, observer log unchanged, onScreen []).
   - Screenshot at about 5.7 s: s0-aq.png: box checked, no dialog, no status line text visible, "No scheduled runs..." text still shown. Neither status line ("will start once..." / "couldn't start...") was visible.
10. `net-status` was read before the row at the start (off/no/no) and again at the end of phase 1 (below).

## L1 switch back ON after a stop (fix under test)
1. `shell date` Mon Dec 21 06:18:48 KST 2026 (conversation 1 opened from Home; l1-c.png).
2. Schedule: opened "Schedule a run" (l1-f). Message `Synthetic run Q`; Repeats "Once" selected (the default was "Every day"; l1-h); the default Time showed `7:18 AM` while the phone clock read 6:19 (observation); typed time 6:24 via the system clock dialog (typed-in mode: 6 / 24; AM/PM control not visible, the field then read `6:24 AM`, l1-m/l1-n); Date shown `12/21/2026` (today, no change needed; l1-h). Save tapped at about 06:20:01 (`shell date` Mon Dec 21 06:20:01 KST 2026); toast "Scheduled run saved" (l1-o.png); the page observer recorded it: `["2026-12-20T21:20:01.445Z","visible","toast","Scheduled run saved"]`.
3. Scheduled runs page (l1-s.png, `shell date` 06:20:14): box checked; "Active": `6:24 AM`, `Synthetic run Q`, `Synthetic seed one`, `Runs with Synthetic Preset`, `Dec 21, 2026`, `Next: Dec 21, 2026, 6:24 AM`, buttons Edit / Pause / Delete.
4. Waited on the phone clock (slot 06:24:00). `shell date` Mon Dec 21 06:24:12 KST 2026; tap on the box (68,965) sent; `shell date` Mon Dec 21 06:24:13 KST 2026 (tap = slot +13 s, not +10 s); screenshot l1-t.png (06:24): NO dialog; box UNCHECKED; row `Synthetic run Q` now reads `Last: failed Dec 21, 2026, 6:24 AM` (no "Next:" line); a Risu status icon is in the status bar. The run had therefore already failed before my tap landed.
5. diag-read about 30 s after the tap: `shell date` Mon Dec 21 06:24:41 KST 2026, then `{"diag":[],"box":{"checked":false,"disabled":false},"actionError":null,"observer":{"installed":true,"log":[["2026-12-20T21:14:26.667Z","visible","installed","toasts on screen at install: []"],["2026-12-20T21:20:01.445Z","visible","toast","Scheduled run saved"]],"onScreen":[]}}`. Observer logged NO outcome toast ("Scheduled run failed" etc.) in this window.
6. Screenshot l1-u.png (06:24:4x) before the ON tap: same as l1-t (box unchecked, row "Last: failed Dec 21, 2026, 6:24 AM").
7. Box tapped ON: `shell date` Mon Dec 21 06:24:47 KST 2026 after the tap and screenshot l1-v.png: dialog "Confirm: Turn on scheduled runs? They'll send messages with your API keys at their set times, even when the app is closed." NO / YES. Tapped YES (795,1993). Reads (stopwatch from the YES tap command start; tap command finished at 0.72 s; diag-read.js, exit 0):
   - r1 (start 1.04 s): `box.checked=false` (disabled false), diag [], actionError null, observer log unchanged, onScreen [].
   - r3 (start 3.00 s): `box.checked=true` (disabled false), diag [], actionError null, observer log unchanged, onScreen [].
   - r6 (start 6.53 s): `box.checked=true`, same.
   - r12 (start 12.01 s): `box.checked=true`, same. The 35 s extra read was not needed (box was checked at 12 s) and was not made.
   - Full JSON shape each time: `{"diag":[],"box":{"checked":<v>,"disabled":false},"actionError":null,"observer":{"installed":true,"log":[[...installed...],[...Scheduled run saved...]],"onScreen":[]}}`.
   - Screenshots: l1-w3.png (about 3.7 s) and l1-w12.png (about 12.7 s): box checked, no dialog, row still "Last: failed Dec 21, 2026, 6:24 AM", no status-line text visible, no toast visible. `shell date` after: Mon Dec 21 06:25:09 KST 2026.
8. The old note "Scheduled runs can be set up, but they won't run until a later update." was not seen in any L1 screenshot.

## End of phase 1
- obs-read (`shell date` Mon Dec 21 06:25:14 KST 2026): `{"installed":true,"log":[["2026-12-20T21:14:26.667Z","visible","installed","toasts on screen at install: []"],["2026-12-20T21:20:01.445Z","visible","toast","Scheduled run saved"]],"onScreen":[]}` (installed true: no page reload).
- `net-status`: `wifi_enabled=off associated=no validated=no` exit 0.
- `forward --list`: tcp:6311 -> webview_devtools_remote_3197 (pre-existing, not created by me), tcp:6271 (other phone), tcp:6310 -> webview_devtools_remote_9416 (kept in place, as instructed). `reverse --list`: empty.
- Lease kept; end helper not run; app left in front on the "Reminders and scheduled runs" page with the box checked and run Q in "Last: failed" state.

## Incidents / deviations
- Phone was at the AOD clock after am start; one KEYCODE_WAKEUP needed (listed form).
- One KEYCODE_BACK left the conversation to Home mid-S0 (recorded in S0 step 7); no data lost, conversation 1 re-created and is the only one.
- The OFF tap in L1 happened 13 s after the slot; run Q had already completed as failed before it.
- Pre-existing forward tcp:6311 on this serial (pid 3197) not created by this run; untouched.

# PHASE 2 (Wi-Fi window, appended)

STATUS now: PHASE 2 DONE; end of run done (see end). Phase-1 header line "CHECKPOINT-A" above is superseded.

## W0
- `net-status` at window start (06:27): `wifi_enabled=on associated=no validated=no` exit 0 (phone had not joined). diag-read (`shell date` Mon Dec 21 06:27:42 KST 2026): box.checked=true, disabled=false, diag [], actionError null; observer log gained `visibility hidden` at 21:27:36Z (the screen had dimmed; I sent KEYCODE_WAKEUP).
- HOLD from coordinator: no run R scheduled while no network. net-status every 30 s: 06:28:28 on/no/no; 06:28:58 on/no/no; 06:29:29 on/no/no; 06:30:00 on/no/no; 06:30:30 `wifi_enabled=on associated=yes validated=yes` (maintainer joined by hand). Then V3 run as briefed. At 06:30:34 net-status again on/yes/yes; Wi-Fi icon visible in status bar.
- Incident (my navigation): a blind chain of taps after the 06:27 read ended with a tap on "Terms of Service" in the Settings menu footer, which showed the Android "Open with" chooser (Firefox, Samsung Internet, Chrome) on screen (v3-e.png). I did not pick any app; sent one KEYCODE_BACK; chooser gone, app Settings menu back in front (v3-f.png). No other app launched, no network request made to any site by me. net-status stayed on/no/no.

## V3 outcome in front, online
- Scheduled (after the net-status on/yes/yes reading): conversation 1 > Schedule: Message `Synthetic run R`, Repeats Once, Time typed 6:36 (field read `6:36 AM`), Date 12/21/2026 (v3-m.png). Save at `shell date` Mon Dec 21 06:31:14 KST 2026; page observer: toast `Scheduled run saved` at 2026-12-20T21:31:14.082Z. Scheduled runs page open; row `6:36 AM / Synthetic run R / Synthetic seed one / Runs with Synthetic Preset / Dec 21, 2026` (v3-r.png). Run Q's row still `Last: failed Dec 21, 2026, 6:24 AM`.
- I scrolled the page by one swipe so both rows are visible. Screen kept awake with KEYCODE_WAKEUP before each read. Reads with obs-read.js (phone `shell date` printed just before each read) and a screenshot after each (v3-slot-30.png, v3-slot30.png, v3-slot60.png, v3-slot120.png, v3-slot180.png, v3-slot240.png, v3-slot330.png). Slot = 06:36:00.
  - 06:35:31 (slot -29 s): installed true; observer log ends with the `Scheduled run saved` toast (21:31:14Z); earlier entries are visibility hidden/visible pairs (21:27:36Z hidden, 21:27:47Z visible, 21:27:57Z hidden, 21:28:07Z visible, 21:28:37Z hidden, 21:30:08Z visible); onScreen [].
  - 06:36:31 (slot +31 s): same log, no new toast; onScreen [].
  - 06:37:01 (slot +61 s): same, no new toast; onScreen [].
  - 06:38:01 (slot +121 s): log gained `["2026-12-20T21:37:21.614Z","visible","toast","Scheduled run failed Synthetic run R"]` (i.e. 06:37:21 KST, 81 s after the slot); onScreen [] at the read.
  - 06:39:01 (slot +181 s): same log (the failed toast listed once); onScreen [].
  - 06:40:01 (slot +241 s): same; onScreen [].
  - 06:41:31 (slot +331 s): same; onScreen [].
  - No other toast text (no "skipped", "missed", summary or refusal toast) in any read.
- Screenshots at +121 s and +331 s (v3-slot120.png, v3-slot330.png): box `Scheduled runs` checked; row Q `Last: failed Dec 21, 2026, 6:24 AM`; row R `6:36 AM`, `Synthetic run R`, `Last: failed Dec 21, 2026, 6:37 AM` (no "Next:" line); Wi-Fi icon in the status bar. I did not look at the screenshots taken at -30, +30, +60, +180 and +240 s individually (files exist).
- Note: my reading offsets were computed from the host clock (date parse for the phone clock failed with an exception; offsets used host-time deltas); actual phone `shell date` values above are the ground truth. The `-30 s` read is at slot -29 s and the "+330 s" read at slot +331 s.
- The old note "Scheduled runs can be set up, but they won't run until a later update." not seen in any phase-2 screenshot viewed.

## End of window
- `shell svc wifi disable` exit 0; `net-status`: `wifi_enabled=off associated=no validated=no` exit 0.

## End of run
- `forward --remove tcp:6310` exit 0; `forward --list`: `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_3197` only (pre-existing, not created by this run, left untouched; the other-phone tcp:6271 line is no longer listed). `reverse --list`: empty (no reverse was created by this run).
- Third-party packages after the run: io.github.yor42.risutanium present (installed pinned debug build; not reinstalled/restored: the brief gives no stock-APK restore).
- End helper: `workflow-device-reset.mjs end ...`: status ok, phase end, released "released", needsReset false, baseline "equal", removedHelpers []. Evidence: census-end.txt, reset-end-evidence.md. Lease released by the helper (with clean).
