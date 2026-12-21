STATUS: partial (Setup S, R1, R2 ran; R3 to R10 not run)

# Run A1e (retry 4) result. Phone 2 (2ac80128013f7ece), synthetic data, observations only.

## Summary
- Seed returned "Synthetic reply one". R1 and R2 ran with the listed observations below.
- R3 to R10 were not in this dispatch's scope ("Setup S, then rows R1 and R2"): NOT RUN.
- Overrides honoured: no helper start/end, no pm clear, no lease release, no connection edit. Lease renewed before every adb step (wrapper a1e-h.ps1 renews on each call; during the 19 min wait renewed every 120 s).
- adb log: C:\Users\yor42\AppData\Local\Temp\risu-b715\rowsweep\runA\a1e-adb.log. Screenshots: runA\a1e-NN.png (all in runA).
- Left in place (not removed, per override): reverse tcp:6320 (mine); forward tcp:6312 -> webview_devtools_remote_13118 (mine). Not mine and untouched: forward tcp:6311 (-> remote_3197, serial 2ac8...), forward tcp:6271 (serial 29f3..., phone 1). Reverse list had only tcp:6320.
- App left in front on Reminders and scheduled runs page (a1e-42.png).
- Wi-Fi: net-status at start `wifi_enabled=off associated=no validated=no`; at end the same.

## Incidents / disclosures
- One malformed input was sent by my wrapper bug at 11:25:44 KST: `shell input tap 60` (one coordinate, exit 0). Screenshot a1e-02.png shows no visible change (same Reminders page). No stray app involved.
- Typing "Synthetic run M" while the keyboard was up: my tap at (162,1437) hit the keyboard key "2", producing "Synthetic run M2" in the message field (a1e-17.png). I removed the "2" with KEYCODE_DEL (a1e-23.png: "Synthetic run M") before saving. The saved row reads "Synthetic run M" (a1e-30.png).
- No exit 89/97/92/93/95 refusals occurred.

## Setup S (connection and preset were pre-existing per dispatch)
- Start state (a1e-01.png): app already on Reminders and scheduled runs, Scheduled runs unchecked, "No scheduled runs". Utility had preset "Synthetic Preset" already (a1e-06.png).
- Old conversation "Synthetic seed one" (11:21:05) shows `Failed: Error: error in request:{"error":"not found"}` (a1e-05.png); mock log line `02:21:00.811Z /v1 stream=false status=404` is that earlier attempt.
- New Utility conversation, preset Synthetic Preset, sent "Synthetic seed one" at 11:26:35 KST (guard `shell input tap` on Send; `shell date` 11:26:35). Mock log: `2026-12-21T02:26:38.794Z /v1 stream=false status=200`. Screenshot a1e-08.png (14 s later): Assistant "Synthetic reply one", "8 / 500,000 tokens". The request path in the mock log is `/v1` (not `/v1/chat/completions`).
- Scheduled runs turned ON: tapped checkbox, Android confirm "Turn on scheduled runs? They'll send messages with your API keys at their set times, even when the app is closed." (a1e-12.png), tapped YES; checkbox checked and Limits panel openable (a1e-13.png).
- Grace: no grace setting exists in the Limits panel. Limits fields seen (a1e-13.png, a1e-14.png): Reply length (tokens) 1000 [100 to 8000], Time per run (minutes) 5 [1 to 15], Runs per day 10 [1 to 50], Tokens per day 100000 [1000 to 2000000], Scheduled runs at most 20 [1 to 50]. Limits left at defaults. Per brief, grace noted as 15 min; I waited to slot + 15 min + 60 s or longer.
- Schedule form: Time field opens a native Android time dialog; the default shown was 12:26 PM when the device clock read 11:27 (a1e-10.png, a1e-17.png; 12:29 PM at 11:29). I typed 11:32 AM via the dialog's keyboard mode.

## R1 (Run M) ran
- Scheduled "Synthetic run M", Once, today, 11:32 AM, saved at 11:29:10 KST; toast "Scheduled run saved" (a1e-26.png). To use the wait once I also scheduled "Synthetic run N" (Once, 11:33 AM, same conversation) for R2 (a1e-29.png). Both listed under Active with "Next: Dec 21, 2026, 11:32 AM" and "11:33 AM" (a1e-30.png).
- Force-stop: `shell am force-stop io.github.yor42.risutanium` exit 0 at 11:30:15; `shell pidof` afterwards exit 1 (no process); before it pid was 31437.
- Waited until 11:49:34 (slot M 11:32 + 15 min + 60 s = 11:48; N 11:33 + 16 min = 11:49). Mock log had no new line during the wait (last line still 02:26:38Z).
- Launch: `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0 at 11:49:38 KST, pid 13118. First screenshot (a1e-31.png) showed the black clock/AOD screen; `input keyevent KEYCODE_WAKEUP` exit 0; a1e-32.png shows the app Home (Utility tab) at 11:49. Toast observer installed over CDP (forward tcp:6312 to webview_devtools_remote_13118, `-f a1e-obs.js` returned "installed") at about 11:50:05, AFTER launch, so a missed-toast at launch was not captured by the observer nor by a screenshot (none taken in the first seconds after the wake; a1e-32.png shows no toast).
- Reminders page (a1e-33.png, 11:50:11): row "Synthetic run M" 11:32 AM shows "Last: missed Dec 21, 2026, 11:49 AM" with buttons Run now, Edit, Pause, Delete. Row N also showed "Last: missed Dec 21, 2026, 11:49 AM" with Run now (a1e-38.png).
- Tap Run now (M) 11:50:16: confirm dialog (a1e-34.png): "Send this run's message to "Synthetic seed one" now with Synthetic Preset? It's sent like a message you type, with the usual tools." Buttons NO / YES. Tapped YES at 11:50:23.
- 2 s later (a1e-35.png): Settings page still in front, status bar shows the in-flight arrow icon, row buttons greyed (Run now, Edit, Pause, Delete disabled). 15 s after YES (11:50:38, a1e-36.png): row reads "Last: done by you Dec 21, 2026, 11:50 AM", no Run now button; buttons Edit, Pause, Delete. Mock log new line: `2026-12-21T02:50:27.327Z /v1 stream=false status=200` (04 s after YES; the mock delays first byte by 8 s, so the reply finished about 11:50:35).
- Conversation check (a1e-41.png, 11:52): last messages You "Synthetic run M", Assistant "Synthetic reply one", "16 / 500,000 tokens". Exact arrival time of the reply was not photographed; Settings stayed in front per a1e-35/36.
- No toast after: observer log (full text saved in runA\a1e-toastlog.txt) held only DOM additions of the Settings sections and the Confirm dialogs (11:50:09, 11:50:09, 11:50:16, 11:51:48); nothing mentioning missed, done or failed. Screenshots a1e-36.png (11:50:38) and a1e-37.png (11:51:33, 70 s after YES) show no toast. Note the observer regex matches "missed", "done", "failed", "run", "scheduled", "toast", "error".

## R2 (Run N) ran
- Row N after R1: "Last: missed Dec 21, 2026, 11:49 AM" with Run now (a1e-38.png). Mock log line count before: 4.
- Tapped Run now at 11:51:48: same confirm (a1e-39.png). Tapped NO (the confirm's cancel button) at about 11:51:55.
- At 11:52:06 (a1e-40.png): row N unchanged, "Last: missed Dec 21, 2026, 11:49 AM", Run now still offered. Mock log line count still 4 (last line the 02:50:27Z one). No toast in the observer log.

## Not run
R3, R4, R5, R6, R7, R8, R9, R10: NOT RUN (outside this dispatch's scope: Setup S, R1, R2 only).

## Final state
- `reverse --list`: `UsbFfs tcp:6320 tcp:6320`. `forward --list`: tcp:6311 (older run, serial 2ac8...), tcp:6271 (phone 1), tcp:6312 (mine). All left.
- net-status at end (11:52): `wifi_enabled=off associated=no validated=no`.
- Rows still present on the device: R1 row M "done by you", R2 row N "missed" with Run now. Mock request log now has 4 lines.
