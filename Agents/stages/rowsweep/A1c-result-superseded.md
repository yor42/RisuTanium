STATUS: blocked (Setup S: seed message reached the mock but got a 404; R1 and R2 NOT RUN)

# A1c result (Setup S, R1, R2) - phone 2 (2ac80128013f7ece), 2026-12-21 KST, request rowsweep-n9b

## Summary
- Endpoint https://127.0.0.1:6320/v1 (literal IP) now reaches the mock (no DNS error). The seed send "Synthetic seed one" with "Synthetic Preset" at 11:21 KST ended in a red Assistant error, no "Synthetic reply one".
- Exact error text (s131.png): `Failed: Error: error in request:{"error":"not found"}`
- Mock requests.log gained exactly one line: `2026-12-21T02:21:00.811Z /v1 stream=false status=404` (UTC; 11:21:00 KST). The request path logged is `/v1`, not `/v1/chat/completions` (the older line `2026-12-21T02:00:27.307Z /v1/chat/completions stream=false status=200` predates this run).
- Per the brief the run STOPPED here: no other endpoint tried, no settings changed. R1 and R2 did not run. Scheduled-runs switch and grace were not reached.

## Commands (all via adbg through runA\a1c.ps1; lease-renew rowsweep-n9b before every call; log runA\a1c-adb.log)
- net-status start: `wifi_enabled=off associated=no validated=no`, exit 0.
- `reverse --list` (first try via wrapper dropped the `--list` argument: exit 97; same call completed once, exit 0): `UsbFfs tcp:6320 tcp:6320` (left by the earlier A1 attempt, mine, same port). `forward --list`: `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_3197` (older run, not touched) and phone 1 `tcp:6271` (not mine, not touched). tcp:6310 not listed.
- helper start `--apk rowsweep-B2-debug.apk --apk-sha256 25B85233...C818E1`: exit 0, `"status": "ok"`, resetDone true, removedHelpers [], stranded []. It overwrote census-start.txt and reset-start-evidence.md of the earlier attempt. I did not read the device base.apk hash back myself.
- KEYCODE_WAKEUP, `am start -n io.github.yor42.risutanium/.MainActivity` (11:17:36 KST): exit 0. `reverse tcp:6320 tcp:6320` was not re-issued (already listed).

## Setup S steps (screenshots in runA, s101..s131)
- s101: first-run dialog "No saved data was found..."; tapped OK (593,1992). s103/s104: scrolled, tapped Skip setup (533,1983); home shown (Roleplay empty).
- s105/s106: in-app menu > Settings. s107: Connections empty. s108/s109/s110: Add connection > Custom endpoint form.
- s111: URL typed `https://127.0.0.1:6320/v1`; synthetic key typed (masked). Name left at default "Custom endpoint" (field not cleared; brief wanted "Mock https"). s112: Save visible; s113: card "Custom endpoint" key chip "0001".
- s114/s115: card opened, Add model. s116/s117: Model name "Mock model", Model ID "mock-model", Format OpenAICompatible (default), Additional Parameters default text (includes max_tokens=2000).
- s118/s119: settings closed, Utility tab. s120/s121: Presets > New task preset; name "Synthetic Preset" typed; s122-s125: Model picker > Custom models > "Mock model"; preset page shows Model "Mock model".
- s126: Utility home with preset "Synthetic Preset". s127: New Utility conversation (Token cap 500000). s128: Task preset dropdown; s129: "Synthetic seed one" typed, Send tapped (11:21 KST), Back pressed once (keyboard was already closed; screen went to Utility home, s130: recent conversation "Synthetic seed one"). s131: conversation reopened: You "Synthetic seed one"; Assistant `Failed: Error: error in request:{"error":"not found"}`; task preset shown "Synthetic Preset".

## Rows
- R1: NOT RUN. R2: NOT RUN (blocked by the Setup S stop rule).

## End-state (per A1c overrides)
- Helper `end` not run. Lease not released, renewed before every step (all renews succeeded). App data not cleared.
- App in front on the Utility conversation screen (s131) showing the error, NOT on the Reminders and scheduled runs page (setup stopped before it).
- Left in place: `reverse tcp:6320 tcp:6320`. No forward tcp:6312 was created (CDP not attached). Older tcp:6311 forward untouched.
- net-status after (11:21:56 KST): `wifi_enabled=off associated=no validated=no`, exit 0.
- No exit 89, 92, 93 or 95. One exit 97 (wrapper dropped `--list`), corrected once by completing the same call.
