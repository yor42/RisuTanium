STATUS: partial (R3 ran, but the "leave question" was not observed; R4 ran; R5 ran; R6 OWED per dispatch)

# Run A2 result. Phone 2 (2ac80128013f7ece), synthetic data, observations and times only.

## Summary
- Rows run: R3 (two attempts), R4, R5. R6: OWED (dispatch: mock reply too short for the 1000-token floor, not tried).
- Not done per dispatch: helper start/end, pm clear, lease release, connection edit.
- adb log: runA\a2-adb.log. Screenshots runA\a2-NN.png (01-66). Toast observer log: runA\a2-toastlog.txt. Wrapper: runA\a2-h.ps1 (lease-renew on every call; renewed every ~110 s during the 20 min wait).
- Screen size (shell wm size / wm density): `Physical size: 1440x2960`, `Override size: 1080x2220`, `Physical density: 420`. 1080 px at 420 dpi = 360 dp wide, so the real screen is the 360 dp row.
- net-status start `wifi_enabled=off associated=no validated=no`; end (12:25) the same.
- Incident disclosures: (1) at 11:55:07 three blind taps (hamburger, (400,1354), swipe) during R3 attempt 1 landed on the open Menu drawer (no state change, screenshot a2-09.png). (2) At 12:21 a swipe on the home page scrolled it to the bottom, where the RisuRealm "Agree and show" card and the Community links were visible (a2-42.png); nothing there was tapped, swiped back up (a2-43.png). No guard refusal (no exit 89/97/92/93/95), no stray app input.
- Toast observer: the already-installed observer (installed in the A1e run, window of pid 13118) died with the relaunch. After the 12:20:48 relaunch (pid 27952) it was reinstalled at 12:20:53 (a2-obs: forward --remove tcp:6312 then `forward --no-rebind tcp:6312 localabstract:webview_devtools_remote_27952`, cdp `-f a1e-obs.js` returned "installed"), about 5 s after launch. The launch toast was on screen in a2-38.png (12:20:53): "3 scheduled runs didn't complete", which the observer log did not hold (log `[]` at 12:20:53, added before install).

## State carried in
- Conversations (Utility): "Synthetic seed one" (two: an old failed one 11:21 and the one holding rows M/N), new "Synthetic seed two" (created 11:54:24, "Synthetic reply one" seen a2-06.png at 11:54:38), and new "Synthetic long title conversation for the confirm dialog layout check on a narrow phone screen 0123456789" (first message 104 ASCII chars; the title is the first message; the list and rows truncate it at 80 chars: "...check on a narro").
- Missed Once rows made (all in the long-title conversation, saved 11:58-11:59): P 12:02 PM, Q 12:03 PM, S 12:03 PM (a2-28, a2-33, a2-36.png "Next:" rows). Force-stop `shell am force-stop io.github.yor42.risutanium` exit 0 at 12:00:14; `shell pidof` exit 1. Waited to 12:20:41 (slot 12:03 + 15 + 1 min = 12:19). Launch `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0 at 12:20:48 (a2-37.png is the blank launch frame; KEYCODE_WAKEUP exit 0); pid 27952. After launch the three rows read "Last: missed Dec 21, 2026, 12:20 PM" with Run now (a2-39.png).

## R3 (#2346 D3)
Attempt 1 (11:54-11:56), conversation X = "Synthetic seed two", Y = "Synthetic seed one" row N (Run now existed since A1e):
- 11:54:56 sent "Synthetic seed two b" in X (home shows "Reply in progress" card + Stop, a2-08.png at 11:54:58). Mock log line 02:55:00.
- Navigation to Settings > Reminders took ~10 s because of the blind-tap incident above; Run now confirm shown 11:55:58 (a2-14.png), YES tapped 11:56:05. Mock log: X request 02:55:57Z (11:55:57), Y (row N) request 02:56:08Z (11:56:08). Row N went "Last: done by you Dec 21, 2026, 11:56 AM" (a2-16.png). No leave question seen in any screenshot (a2-15.png at 11:56:05, a2-16.png at ~11:56:14); the X reply had ended at about 11:56:05 (57 s + 8 s), so the overlap was marginal. Observation: this attempt did not overlap reliably; row N consumed.
Attempt 2 (12:21-12:22), X = "Synthetic seed two", Y = "Synthetic run S" row in the long-title conversation:
- Timestamps (PC clock, ms): X Send tapped 12:22:04.151; Settings>Reminders reached and Run now (S) tapped 12:22:08.719; confirm on screen at 12:22:09.388 (a2-45.png: confirm names "Synthetic long title conversation for the confirm dialog layout check on a narro" with Synthetic Preset; status bar shows the in-flight arrow icon). YES tapped 12:22:14.895 (a2-46.png at 12:22:15.6).
- Mock log: X request 03:22:12.388Z (12:22:12 KST); Y request 03:22:23.167Z (12:22:23 KST). So the row S request was sent about 11 s after X's request, after X's 8 s delay ended (about 12:22:20) and 8 s after YES.
- Screens after YES: a2-46.png (12:22:15.6), a2-47.png (12:22:22.0), a2-48.png (12:22:25.9): row S buttons greyed (Run now, Edit, Pause, Delete disabled), in-flight icon in the status bar, Settings in front; no leave question and no other dialog. Observer DOM log (a2-toastlog.txt): entries at 12:22:09, 12:22:11, 12:22:13 (the Confirm), nothing after YES; no toast text. a2-49.png (12:22:40): row S "Last: done by you Dec 21, 2026, 12:22 PM", Run now gone.
- Observation to compare with the expected line: the leave question did NOT appear in this overlap attempt (YES tapped 5.7 s after X's Send, X still in flight until about 12:22:20); instead the run was sent after X finished and completed. The "answer No" branch was therefore not reachable and not tested. "Run now again after the reply ended and answer Yes" is the attempt-2 outcome itself (sent after X ended). Whether a leave question is raised only when the user is looking at the other conversation was not tested.

## R4 (#2346 D4)
- Manage presets (Utility home) > New task preset: name "Synthetic Preset B" (typed, Back to close keyboard), Model button "Unknown" > list > "Custom models" > "Mock model" (a2-52 to a2-55.png). Back to list: two presets, Synthetic Preset and Synthetic Preset B (a2-56.png).
- Current preset: "Start Utility chat" on Synthetic Preset B opens a new conversation with Task preset dropdown reading "Synthetic Preset B" (a2-59.png). That is how B was made current.
- Delete: Manage presets > Synthetic Preset (title confirmed "Synthetic Preset") > scroll > Delete > "Delete the task preset "Synthetic Preset"?" > YES (a2-60 to a2-62.png). Presets list then holds only Synthetic Preset B.
- Reminders page after the delete (a2-64.png, 12:25): rows no longer show "Runs with Synthetic Preset"; rows read "Turn it on again to run it." and show buttons "Turn on again" in addition to Run now (Q) / Edit / Pause / Delete. Q still shows "Last: missed ... 12:20 PM" with Run now.
- Run now on Q at 12:25:09 (a2-65.png): confirm text "Send this run's message to "Synthetic long title conversation for the confirm dialog layout check on a narro" now with Synthetic Preset B? It's sent like a message you type, with the usual tools." YES tapped 12:25:09.
- Mock log new line 03:25:17.990Z (12:25:17). At 12:25:22 (a2-66.png) row Q "Last: done by you Dec 21, 2026, 12:25 PM", Run now gone. The mock log records no model/preset name, so "the reply used preset B" is not proved by the log (the request went through the only remaining preset, B, whose model is "Mock model").

## R5 (#2346 D5)
- Real screen: 1080x2220 override at density 420 = 360 dp wide (see above). No wm change made (nothing to restore).
- Long title: no rename UI was used; a new conversation whose first message is 104 ASCII characters took that as title. List and rows show it cut at 80 chars ("...Synthetic long title conversation for the confirm dialog layout check on a narro", a2-43.png, a2-39.png).
- Action row at 360 dp (a2-39.png, a2-40.png, a2-41.png): a missed row shows "Run now", "Edit", "Pause" on the first line and "Delete" wrapped on a second line; all four are fully visible, no horizontal overflow or clipping seen. After the preset delete (a2-64.png) the missed row wraps to "Run now, Edit, Turn on again" / "Pause, Delete".
- Confirm (a2-40.png, tapped Run now on Q at 12:21:22, then NO at ~12:21:30, row unchanged in a2-41.png, no new mock line): the dialog text wraps over four lines, "Send this run's message to "Synthetic long title conversation for the confirm dialog layout check on a narro" now with Synthetic Preset? It's sent like a message you type, with the usual tools." with NO and YES buttons both fully on screen; nothing clipped.

## R6
OWED per dispatch (not tried).

## Final state (left in place)
- App running pid 27952, on Reminders and scheduled runs page (a2-66.png).
- `reverse --list`: `UsbFfs tcp:6320 tcp:6320`. `forward --list`: tcp:6311 (older run, serial 2ac8..., not mine, untouched), tcp:6312 -> webview_devtools_remote_27952 (mine), tcp:6271 (phone 1, serial 29f3..., not mine, untouched).
- net-status 12:25: `wifi_enabled=off associated=no validated=no`.
- Rows on device: M done by you (11:50), N done by you (11:56), P (12:02, long-title conversation) still "missed 12:20 PM" with Run now, Q done by you (12:25), S done by you (12:22). Presets: Synthetic Preset B only (current). Mock request log: 12 lines.
- Lease: not released by me; renewed on every call.
