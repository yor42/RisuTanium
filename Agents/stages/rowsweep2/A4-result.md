STATUS: ran Row 0, Part 1 (DV-13 rerun) and Part 2 (missed row prepared); observations only, no acceptance judgment

# Run A4 result. Phone 2 (2ac80128013f7ece), Android 10, APK rowsweep2-debug (not reinstalled), synthetic data, own ports 6320,6321.
Files in runA: adb-commands.log, a4-01..a4-38.png, helpers g3.ps1 / shot3.ps1 (reused, no token in them). Lease renewed before every step and inside waits (no refusal). Token never written to a file. Reset helper start/end not run (per brief). Lease not released.
Clocks: phone = UTC + 9 h + about 5 s. Times UTC unless marked "phone".
Every adb call used the g3.ps1 wrapper (adbg with --log, --own-ports 6320,6321, --own-package) or the exact net-status / wifi-window forms. Commands used: net-status, wifi-window status/open/close, reverse --list, shell pidof, shell date, shell input tap/text/swipe/keyevent, shell am start -n io.github.yor42.risutanium/.MainActivity, shell am force-stop io.github.yor42.risutanium (part 2), shell dumpsys jobscheduler (host-filtered to our package), exec-out screencap -p --out. All exit 0 except `pidof` with no process (exit 1, empty output, expected).

## Row 0 start
- `net-status`: `wifi_enabled=off associated=no validated=no` exit 0. `wifi-window status`: `wifi-window none serial=2ac80128013f7ece`. `reverse --list`: `UsbFfs tcp:6320 tcp:6320` (own mock). `shell pidof ...`: 5109 (app running from A3). Phone date 22:19:04 KST.
- `wifi-window open --minutes 25`: `wifi-window open serial=2ac80128013f7ece prior=off endsAt=2026-12-21T13:44:06.622Z` exit 0 (opened about 13:19:06). net-status 10 s later: `wifi_enabled=on associated=yes validated=yes`.
- Start screen (a4-01): the app was in its Settings menu list (left over from A3); closed it with its X (a4-02 shows Home, Utility tab).

## PART 1: DV-13 rerun (app opened during a native run), schedule "Synthetic run H5"
- Setup: Home > "Synthetic seed one" (Utility) > Schedule form (a4-05..a4-12). Message "Synthetic run H5", Time typed in keyboard mode 10:25 PM (form default was 11:20 PM), Repeats Once, Date 12/21/2026. Save tapped at 13:21:22 UTC (22:21:28 phone); toast "Scheduled run saved" (a4-13). Slot 22:25:00 phone = about 13:24:55 UTC. Only H5 scheduled; nothing else scheduled. HOME sent 13:21:31 (a4-14).
- Arrival: mock `2026-12-21T13:25:26.024Z /v1 stream=true ARRIVE` (about 31 s after the slot; app hidden, process alive, Wi-Fi validated).
- Open: `shell am start -n io.github.yor42.risutanium/.MainActivity` at 13:25:41.7 (ARRIVE + 15.7 s), output "Starting: Intent { cmp=io.github.yor42.risutanium/.MainActivity }" and "Warning: Activity not started, its current task has been brought to the front", exit 0. Screenshot immediately at 13:25:42.4 (a4-15).
- What the open view showed, BOTTOM (a4-15, a4-17, a4-18, a4-19, a4-20, a4-21 at 13:25:42, 13:26:10, 13:26:27, 13:26:42, 13:26:57 (1 s after DONE), 13:27:07 (DONE + 11 s)): all frames identical in content: last turn You "Synthetic run D1" / Assistant "Synthetic reply one", then Compact now, "This model's context size is unknown, so earlier turns are not summarized automatically.", "~57 / 500,000 tokens price unknown", Token cap 500000 and its help line, an empty "Type a message" box, Send (dimmed), New conversation, Copy as Markdown, Save as .md, Remind me, Schedule.
- TOP (a4-16 at 13:25:54, after scrolling to the top): header "Utility", Mode (Utility/Hybrid radios, "Start New to switch."), Task preset "Synthetic Preset", Manage presets, Workspace "No workspace" and its help text, Manage workspaces, History, then turns from "Synthetic seed one" down.
- Observations: no mirror or running line with wording like "Scheduled reply being written" at any point, in either the bottom view or the top view; no Stop control anywhere in the app view; no "Synthetic run H5" user turn and no new assistant turn appeared in the open view at any frame up to DONE + 11 s; no toast in any frame; no error text. (A phone notification shade was not opened in this run.)
- Filtered jobscheduler (our package lines, taken about 13:27:30): last entries `-1m54s486ms START: #u0a479/23031 io.github.yor42.risutanium/.SchedJobService` and `-23s993ms STOP-P: ... app called jobFinished` (job ran about 90 s).
- Mock log after: `2026-12-21T13:26:56.141Z /v1 stream=true status=200 DONE text` (ARRIVE + 90.1 s). ARRIVE lines for H5: 1 (13:25:26.024Z). No duplicate request.
- After the run: left conversation to Home (a4-22): card "Synthetic seed one Updated 12/21/2026, 10:15:51 PM" (unchanged), "57 tokens on 1 day". Reopened the conversation at about 13:28 and scrolled to the bottom (a4-23): last turn still You "Synthetic run D1" / Assistant "Synthetic reply one"; no H5 turn. Settings > Reminders and scheduled runs (a4-26, a4-27, about 13:29): H5 row texts `10:25 PM`, `Synthetic run H5`, `Synthetic seed one`, `Runs with Synthetic Preset`, `Dec 21, 2026`, `Last: done Dec 21, 2026, 10:27 PM`, Edit / Pause / Delete; H3 `Last: done ... 10:04 PM`, H4 `Last: failed ... 10:05 PM`. Home re-read (a4-29, 13:29): card still `Updated 12/21/2026, 10:15:51 PM`. So at 13:29 the conversation had no H5 turns although the list row read done. (Observation only; the conversation was not re-read after 13:29.)
- Close: `wifi-window close`: `wifi-window closed serial=2ac80128013f7ece prior=off` exit 0; `net-status`: `wifi_enabled=off associated=no validated=no` exit 0; `wifi-window status`: `wifi-window none`.

## PART 2: missed row prepared
- Wi-Fi off throughout (status bar shows no Wi-Fi icon, a4-30..).
- New Utility conversation (Home > "New Utility conversation"; Task preset "Synthetic Preset" already selected, a4-30). Typed "Synthetic seed two", Send tapped at 13:31:01 (a4-31, a4-32). User turn "Synthetic seed two" saved with Assistant "Waiting for a reply..." (a4-32). Mock: `13:31:01.331Z /v1 stream=false ARRIVE`, `13:32:31.344Z stream=false status=200 DONE text` (90 s delay). I waited for the reply (a4-33: Assistant "Synthetic reply one"; "8 / 500,000 tokens").
- Schedule form (a4-34..a4-37): message "Synthetic run Y", Time 10:38 PM (typed), Repeats Once, Date 12/21/2026, "Runs with Synthetic Preset". Save at 13:35:07 UTC (22:35:14 phone read right after); toast "Scheduled run saved" (a4-38). SLOT: 22:38:00 phone = about 13:37:55 UTC.
- `shell input keyevent KEYCODE_HOME` exit 0, then `shell am force-stop io.github.yor42.risutanium` exit 0 at 13:35:28 UTC (about 22:35:33 phone). `shell pidof io.github.yor42.risutanium`: no output, exit 1 (process gone). Not relaunched; the app was not touched afterwards.
- Conversation name (first message): "Synthetic seed two". Its slot is 22:38 phone, 2 min 27 s after the force-stop; grace per brief 15 minutes.
- `Copy-Item ...\mock\ctl-d3-6320.json ...\mock\ctl-6320.json`: read back `{"delayMs":45000,"text":"Synthetic reply one","tickMs":20}`.

## End state
- `wifi-window status`: `wifi-window none`; `net-status`: `wifi_enabled=off associated=no validated=no` exit 0; `reverse --list`: `UsbFfs tcp:6320 tcp:6320` (kept); `pidof`: empty (app force-stopped). Mock log 16 lines = 8 requests total (seed, H1, H2, H3, H4, D1, H5, seed two), each with one ARRIVE. No forward made (6321 unused). No reset helper run, no pm clear, no hand edits, lease not released.

## Rows
- Ran: Row 0, DV-13 rerun (Part 1), missed-row preparation (Part 2).
- Not run: none.
- Deviations: the A3 schedule rows H1-H4 still exist (list shows them; H1 9:31 PM, H2 9:43 PM, H3, H4 are Once rows, with Last states done/done/done/failed); a tap at (440,1354) in a4-24 landed on the empty part of the app's own Menu drawer (no effect). No input landed in another app. No `--noredact` used. Notification shade not opened.
