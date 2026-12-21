STATUS: partial (R7 ran twice, R8 ran, R9 did not reach the Stop control, R10 recorded)

# Run A3 result. Phone 2 (2ac80128013f7ece), synthetic data. Observations and times only.

## Summary
- Rows: R7 (attempt 1 and redo), R8, R9 (background run did not start at the slot; Stop not tapped: OWED), R10 (record only).
- Not done per dispatch: helper start/end, pm clear, lease release, connection edit.
- adb log runA\a3-adb.log; screenshots runA\a3-NN.png (01-52) and a3-sh1.png; wrapper runA\a3-h.ps1 (lease-renew on every call, also before waits); observer = a1e-obs.js installed in pid 27952 (still the same pid; no relaunch happened, so no reinstall was needed; its log was read with a3-log.js / a3-log2.js).
- Clocks: phone `shell date` runs about 3-5 s ahead of the PC clock that stamps the mock log and my PC timestamps. Mock log line time = request arrival at the mock (the app's request, before the 8 s delay).
- net-status start 12:26 `wifi_enabled=off associated=no validated=no`; end (12:43) the same.
- Start state read: `shell pidof` 27952; `forward --list`: tcp:6311 (older run, not mine, untouched), tcp:6312 -> webview_devtools_remote_27952 (valid, no re-forward needed), tcp:6271 (phone 1, not mine, untouched); `reverse --list`: `UsbFfs tcp:6320 tcp:6320`.
- Setup: Settings closed to Home; New Utility conversation (a3-04), message "Synthetic seed three" sent 12:27:23 (phone); "Synthetic reply one" appeared (a3-06.png); mock log 03:27:26.339Z `stream=false`. Rows P, Q, P2, R all belong to this conversation (Task preset "Synthetic Preset B").
- Schedule form: Time field = native clock dialog (default one hour ahead of the phone clock, e.g. 1:27 PM at 12:27); keyboard mode via the keyboard icon, typed hour "12" and minute, PM was already selected; Repeats Once; screenshots a3-10..a3-15, a3-17..a3-20, a3-37..a3-44. Toast "Scheduled run saved" after each Save (a3-16.png, a3-40.png, a3-44.png).

## Incident disclosure (blind taps)
- 12:29:32-12:29:40: after saving Q I sent a blind sequence for form R (tap Schedule, swipe, tap message field, `input text Synthetic%srun%sR`, BACK, tap Once, tap Time, tap keyboard icon, tap hour field, text 12, text 37, shot). The form for R had opened (observer 12:29:34) but the screen at a3-22.png showed the long-title conversation, not the form. No send happened (mock log unchanged, 3 lines), compose box empty (a3-23.png), no stray text seen, rows P and Q intact (a3-27.png). The R form was abandoned; R was scheduled later with a screenshot at every step. No other app was touched.
- 12:42:34: shade opened (R9, see below); a3-sh1.png shows another app's notification (Samsung account) captured in the screenshot; not tapped, not opened.
- Guard/classifier: `shell dumpsys notification` (unfiltered) was denied by the Claude Code auto mode classifier at 12:42 (no adbg call was made, no exit code); not retried; OWED.

## R7 (#2393 DV-2) 
Attempt 1: Once run "Synthetic run P" for 12:31 PM saved 12:28:45 (a3-16.png). App in front on a conversation page. A CDP-observer poll (no DOM change detected) did not catch the start; HOME sent 12:31:18.1 (PC clock) after the mock log already held the line.
- Mock log: `2026-12-21T03:31:03.685Z /v1 stream=true status=200` (request about 3.7 s after the slot by the PC clock). HOME was about 14 s after the request line, i.e. after the 8 s delay: the HOME-within-8-s condition was NOT met in this attempt.
- `am start` at 12:31:55 (phone): "Warning: Activity not started, its current task has been brought to the front", exit 0. a3-25.png: app in front, no toast. Observer log (12:29:40..12:31:55): no entries. Row P (a3-27.png, 12:32): "Last: done Dec 21, 2026, 12:31 PM" (without "by you"), buttons Edit, Pause, Delete (no Run now).
Redo: Once run "Synthetic run P2" for 12:38 PM saved 12:35:54 (a3-44.png). App in front. Script polled the mock log and sent `shell input keyevent KEYCODE_HOME` (exit 0) 0.6 s after the log line appeared: line seen 12:38:03.877, HOME returned 12:38:04.442 (PC clock); mock line `2026-12-21T03:38:03.807Z /v1 stream=true status=200`. Observer at 12:38:00 recorded "You Synthetic run P2" (message appended in the open conversation at the slot, before HOME). a3-45.png = Home screen. Waited until 12:38:36 (about 32 s), `am start` exit 0 at 12:38:36.4 (task brought to front). a3-46.png: the P2 turn plus "Synthetic reply one" visible in the conversation; no toast. Observer log after 12:38:00: no toast text until 12:38:50 (my own navigation entries only). Row P2 (a3-47.png, 12:39): "Last: done Dec 21, 2026, 12:38 PM", buttons Edit, Pause, Delete.
Observation vs expected: completed ("Last: done") and no outcome toast on return, in both attempts; attempt 1 missed the HOME timing, the redo met it.

## R8 (#2393 DV-6)
- Once run "Synthetic run Q" for 12:34 PM saved 12:29:32 (toast in a3-21.png). Conversation "Synthetic seed three" open at the bottom since 12:32:51 (a3-30.png, a3-31.png), stayed on it through the slot.
- Observer 12:34:00 "You Synthetic run Q" (message appeared in the open conversation); mock line 03:34:03.675Z. a3-33.png (12:34:07 PC) and a3-34.png (12:34:14): turn "Synthetic run Q" and "Synthetic reply one" shown, status-bar in-flight icon at a3-33/34; a3-35.png (12:34:28) icon gone. Observer log 12:32:06..12:34:45: no toast text. Row Q (a3-47.png): "Last: done Dec 21, 2026, 12:34 PM".
- Observation: reply shows in the open conversation, no toast.

## R9 (#2393 DV-5)
- Once run "Synthetic run R" for 12:41 PM saved 12:35:54 (a3-43/44.png). HOME sent 12:40:24 PC (a3-48.png; a3-49.png = launcher at 12:42:03). Script polled the mock log from 12:40:25 until 12:42:00 PC: NO new request line (log stayed at 16 lines, last 03:38:03.807Z). Slot passed with the app hidden and no request reached the mock (run did not start in the background within 61 s+ after the slot).
- `am start` 12:42:20.7: the app opened to Home (a3-50.png; status-bar in-flight icon already shown) and the mock log got `2026-12-21T03:42:28.869Z /v1 stream=true status=200` (about 8 s after launch, about 88 s after the slot). Conversation updated 12:42:25-12:42:33. Row R (a3-52.png, 12:43): "Last: done Dec 21, 2026, 12:42 PM". Observer: no toast entries between 12:40 and 12:43:04.
- Shade (forms: `shell cmd statusbar expand-notifications` exit 0 at 12:42:34.8, shot a3-sh1.png at 12:42:35.3; `shell cmd statusbar collapse` exit 0, a3-51.png): the shade showed a Samsung account notification (other app, not touched) and a collapsed row at the bottom with the blue in-flight icon (same shape as our status-bar icon) and a dot; no notification card with a Stop control for our app was visible. By then the conversation had already updated (12:42:33). Nothing tapped in the shade.
- Result: Stop was NOT tapped, the row never read "Last: failed". R9 is OWED: (1) the background run did not start at the slot with the app hidden (it started only when the app was reopened), so there was no native-owned in-flight run to stop; (2) the run after reopen was too short for read-then-tap (8 s delay vs the screenshot-read-tap loop), no Stop control seen.

## R10 (#2393 D3, D4) record only
- D3: Scheduled runs switch is checked in Settings > Reminders and scheduled runs (a3-27.png 12:32, a3-52 header not shown but the page was unchanged); no status line under "Scheduled runs" before or after the runs (a3-27.png). The native-owned-while-hidden state was not reached (see R9), so "no status line once running" is not observed.
- D4: observer log 11:xx..12:43 (from 12:29:40 on this run) shows no "prepare refused" toast or any toast other than "Scheduled run saved"; screenshots of R7/R8/R9 show none.

## Final state (left in place)
- App running pid 27952 (not relaunched), on Settings > Reminders and scheduled runs, scrolled (a3-52.png, 12:43).
- `reverse --list`: `UsbFfs tcp:6320 tcp:6320` (left in place). `forward --list`: tcp:6311 (older run, untouched), tcp:6312 -> webview_devtools_remote_27952 (mine, left in place), tcp:6271 (phone 1, untouched).
- Rows on device (seed three conversation, Synthetic Preset B): P done 12:31, Q done 12:34, P2 done 12:38, R done 12:42; older rows from A2 unchanged (not re-read). Mock request log: 17 lines, last 03:42:28.869Z.
- net-status 12:43: `wifi_enabled=off associated=no validated=no`. Lease not released; renewed on every call.
