# #2393 device run1 result (Note 9 phone 2, serial 2ac80128013f7ece)

Helper scripts (wrappers that only build the briefed guard command line): a.ps1 (adb form), s.ps1 (screencap with --out), n.ps1 (net-status), l.ps1 (lease-renew, prints only the status line). Guard log: adb-commands.log in this folder. Lease token never written.

Commands below are given by their `<args>` after `--` in the section 2 form unless stated; every call exited 0 unless noted.

## Start
- lease-renew: status granted (first call, before anything else).
- workflow-device-reset.mjs start (with --apk and --apk-sha256 as briefed): `"status": "ok"`, exit 0, removedHelpers [], stranded [].
- net-status: `wifi_enabled=off associated=no validated=no` (exit 0).
- `reverse --list`: empty output (exit 0). No reverses present.
- `shell wm size`: Physical 1440x2960, Override 1080x2220.
- `shell date`: Sun Dec 20 22:16:06 KST 2026.
- `shell pm list packages -3`: includes io.github.yor42.risutanium, io.github.yor42.tbprobe, io.github.yor42.tbdriver plus Samsung/Google vendor apps; no dev.risu.* package.
- `shell pm clear io.github.yor42.risutanium`: Success. net-status after: off/no/no.
- First launch (am start): screenshot R0-a.png showed a black always-on/lock clock screen ("10:16 Sun, December 20, Fully charged"); KEYCODE_WAKEUP then am start again -> "Warning: Activity not started, intent has been delivered to currently running top-most instance"; R0-b.png shows the app first-run screen with the dialog "No saved data was found, so RisuTanium created a new empty profile. If you expected your characters here, they are not in this storage. Open RisuTanium where you used it before, or restore a backup file." and OK.

## R0 setup (Wi-Fi off) - RAN
Observations (screenshots R0-b .. R0-zi):
- OK tapped; swipe up; "Skip setup" tapped (R0-c); home screen (R0-d) Roleplay tab; Utility tab tapped (R0-e).
- Manage presets > New task preset > Name field typed "Synthetic Preset" > Model picker > "Custom API" chosen (R0-g..R0-i).
- URL/key field: the preset editor has NO URL or key field. Its "Connection" section holds only a dropdown "Global setting" whose list contains only "Choose" (R0-l, R0-m, again after connections existed R0-zi). The Model picker (R0-zj) lists only built-in model families; no saved connection appears in it.
- Settings > Connections (hamburger > Settings > Connections) has "Add connection" > "Choose a service" > "Custom endpoint" with fields Name, URL, Key (R0-y). Entered there: Name "Custom endpoint", URL `https://sched.invalid/v1`, throwaway key entered (shown as "···· 0000"); Save (R0-zb: card "Custom endpoint / Custom model / Not used anywhere"). A second one: Name auto-numbered "Custom endpoint 2 Http", URL `http://sched.invalid/v1`, throwaway key entered (R0-ze, also "Not used anywhere").
- I could not find any control that assigns these connections to "Synthetic Preset" (both cards say "Not used anywhere" in R0-ze, checked before the preset was edited again).
- Utility conversation: Task preset dropdown > "Synthetic Preset" chosen, message "Synthetic seed message" typed, Send tapped. Result in conversation (R2-a.png): Assistant message in red "Failed: Error: error in request:"TypeError: Failed to construct 'URL': Invalid URL"". A "Schedule" button is enabled.
- Incident note: one Back press after typing in the first attempt left the conversation screen (R0-r.png shows the Utility home with "No Utility conversations yet" at that moment); the conversation was re-opened and the message sent on the second attempt; the final state shows "Synthetic seed message" in Recent conversations.

## R1 switch confirm (Wi-Fi off) - RAN
Screens R1-a .. R1-k. net-status read before the row: off/no/no.
- Settings > "Reminders and scheduled runs" (R1-c): the "Scheduled runs" checkbox is unchecked, no locked note, no "won't run until a later update" note. The page has a "Reminders" block (checkbox "Reminder notifications on this device" checked; text "Notifications arrive in a later update. Reminders are listed only."; "No reminders."), then "Scheduled runs" block: checkbox "Scheduled runs", a "Limits" row, and text "No scheduled runs. To add one, open a Utility conversation and choose Schedule."
- Tap on the switch (R1-d): dialog titled "Confirm" with text "Turn on scheduled runs? They'll send messages with your API keys at their set times, even when the app is closed." Buttons NO and YES. Behind the dialog the checkbox is drawn checked (dimmed).
- NO tapped (R1-e): checkbox unchecked.
- Tap again, YES (R1-f taken 1 s after YES): checkbox checked, no status line below it. R1-g 10 s later: checkbox checked, no status line.
- Tap on the checked box (R1-h): box unchecked immediately, no dialog.
- Tap again then YES at fixed coordinates after 1 s (R1-i): box UNCHECKED, no dialog on screen (the YES tap evidently did not hit a dialog). One more tap on the box (R1-j): the confirm dialog appeared (checkbox behind drawn checked). YES (R1-k, 2 s later): box checked, no status line.
- Final state: Scheduled runs ON. The status strings "Scheduled runs will start once the app has finished starting." and "Scheduled runs couldn't start. Restart the app to try again." were never seen.

## R2 native-owned outcome, page hidden (Wi-Fi window) - PARTIAL, then NOT RUN (guard refusal)
- `shell date` 22:21:59 KST; Schedule card (R2-c) default Time field showed "11:22 PM" (system status bar 10:22 PM). Typed message "Synthetic run B"; Repeats: Once (R2-f); Time set via the clock dialog to 10:27 PM (R2-e); Date 12/20/2026. `shell date` at that point: 22:22:33. Save tapped: toast "Scheduled run saved" (R2-h, `shell date` 22:22:42).
- HOME pressed (exit 0).
- `shell svc wifi enable` -> `adbg: danger zone DZ-8 (network on) on 2ac80128013f7ece: refused, not sent; stop and tell the parent (never retry a variant) adb ["shell","svc","wifi","enable"]`, exit 89.
- net-status after: `wifi_enabled=off associated=no validated=no` exit 0.
- Per the brief: no variant tried; R2 (rest), R3 and R4 NOT RUN. Run B ("Synthetic run B", Once, 22:27) stays scheduled on the phone with Wi-Fi off; any later behaviour of it is reported under "Incidental" below.

## Incidental: run B with Wi-Fi off (observed while later rows ran)
- Run B ("Synthetic run B", Once, 10:27 PM, Synthetic Preset) was never shown to me as a failure or skipped toast. On the Reminders and scheduled runs page (R5-ze) it sits under "Needs confirmation" with "Last: skipped Dec 20, 2026, 10:27 PM" and "Turn it on again to run it.", buttons Edit, Turn on again, Pause, Delete. The Scheduled runs box was checked at that time.

## R3, R4 - NOT RUN
- Both need the Wi-Fi window; `svc wifi enable` was refused (exit 89, DZ-8) in R2 and no variant was tried.

## R5 - RAN (Wi-Fi off) - summary from my notes, screenshots R5-a .. R5-ze
- A preset binding route found: Settings > Connections > connection card > Add model, then pick it under "Custom models" in the preset's Model picker (the preset's own Connection dropdown offers only "Global setting"). Synthetic Preset was bound to the https custom model; a second preset ("Synthetic Http") to the http URL one.
- Run D, scheduled with the http preset (Synthetic Http, http://sched.invalid URL) and saved: only the toast "Scheduled run saved" appeared; no refusal toast was seen within 30 s of saving. Run D was then deleted. Page after deletion (R5-ze): Scheduled runs checked, run D gone, run B under Needs confirmation as above.
- A conversation "Synthetic http seed" exists (updated 10:28:31 PM).

## R6 switch OFF in flight (Wi-Fi off) - RAN, screenshots R6-a .. R6-r
- Blind taps at the start landed on the Terms of Service link in the Settings list: an "Open with" chooser (Firefox, Samsung Internet, Chrome; R6-a) appeared. I chose nothing and pressed Back (R6-b shows the Settings list). No browser was launched and no page loaded.
- `shell date` 22:32:19: in "Synthetic seed message" (Synthetic Preset) typed "Synthetic run E", Repeats Once, Time 10:35 PM via the clock dialog (R6-i), Date 12/20/2026, Save: toast "Scheduled run saved" (R6-l). Page showed run E Active, "Next: Dec 20, 2026, 10:35 PM" (R6-n).
- Waited to 22:35:08 (`shell date`), tapped the Scheduled runs box at 22:35:14: no dialog; box unchecked (R6-p). Run E showed "Last: failed Dec 20, 2026, 10:35 PM" in that first screenshot, still listed under Active. Screenshots at about +12 s and +26 s (R6-q, R6-r, `shell date` 22:35:46): no toast, box still unchecked, run E "Last: failed Dec 20, 2026, 10:35 PM", Active, buttons Edit, Pause, Delete.
- The ordering of the failure versus my tap cannot be told apart from the screenshots (the "Last:" line was present at the first screenshot after the tap).

## R7 Korean confirm (Wi-Fi off) - RAN, screenshots R7-a .. R7-m
- Misstep: a tap at the Settings list position hit the Chat Bot page's Model button and opened the Model list (R7-a); I closed it with the back arrow without choosing (R7-b shows Chat Bot page, model "Anthropic Claude 4.6 Sonnet" unchanged).
- Settings > Language: UI Language English -> 한국어 (R7-e, R7-f: red note "설정을 닫으면 적용됩니다"). After closing and reopening Settings the UI was Korean (R7-g).
- Reminders page in Korean (R7-h): title "리마인더 및 예약 실행", box "예약 실행" unchecked, run E under "활성" with "지난 실행: Dec 20, 2026, 10:35 PM 실패".
- Tap on the box: dialog (R7-i) title "확인", text "예약 실행을 켜시겠습니까? 예약 실행은 설정된 시간에 API 키를 사용해 메시지를 보내며, 앱이 닫혀 있어도 실행됩니다.", buttons 아니오 and 예. 아니오 tapped: box unchecked, no change (R7-j).
- Language restored: Settings > 언어 > UI 언어 > English (R7-l); after closing and reopening Settings the list is English (R7-m).

## End
- lease-renew before the end: granted.
- `reverse --list`: empty output, exit 0 (I created none).
- net-status: `wifi_enabled=off associated=no validated=no`, exit 0.
- `workflow-device-reset.mjs end` (token from the brief): status ok, phase end, baseline equal, removedHelpers [], needsReset false, released: "released" (the helper itself reported the release; I issued no lease-release call). Files: census-end.txt, reset-end-evidence.md in this folder.

## Rows summary
- RAN: R0, R1, R5, R6, R7. PARTIAL then NOT RUN: R2 (guard refusal on `svc wifi enable`). NOT RUN: R3, R4.
