STATUS: COMPLETE (R0-R7 all ran; observations only, no acceptance judgment)

# #2318 scheduled-runs screens, Note 9 phone 2 (2ac80128013f7ece), pinned APK schedui-0a2c91ed2-debug.apk

## Summary
All rows R0 to R7 ran. Helper start: status ok (exit 0), no helpers removed, none stranded. Helper end: status ok, released, baseline equal, needsReset false. Wi-Fi at start and end: `wifi_enabled=off associated=no validated=no` (exit 0). `reverse --list` at start and end: empty. Every adb call went through adbg in the section 2 forms via a.ps1 (lease-renew before every call; token never printed). No guard refusals, no nonzero exits. Run folder: C:\Users\yor42\AppData\Local\Temp\schedui\dev3 (adb-commands.log holds every command). Screen was on and unlocked at start (r0-pre-screen.png shows launcher; WAKEUP and dismiss-keyguard exit 0). `wm size`: Physical 1440x2960, Override 1080x2220 (screenshots are 1080x2220).

Incident note: in R7, after changing language to Korean, one extra tap at (1027,116) landed on the app home screen (top-right checklist button area) because the Language X had already closed all of Settings. No visible effect in r7-after-close.png / r7-check.png; the tap stayed inside the app. Not a stray input into another app.

## R0 Launch
Commands: `shell am start -n io.github.yor42.risutanium/.MainActivity` (exit 0); `shell input tap 592 1993` (OK on dialog); `shell input swipe 540 1700 540 700 400`; `shell input tap 532 1983` (Skip setup).
Screens: r0-launch-1.png, r0-launch-2.png (Step 1 of 6 Welcome plus info dialog "No saved data was found, so RisuTanium created a new empty profile..."), r0-after-ok.png, r0-scrolled.png (Start setup / Restore a backup / Skip setup), r0-skip.png (landing: Roleplay/Hybrid/Utility tabs, "Your first story starts here.").
Observation: English UI default; Skip setup reached the landing screen with no data entered.

## R1 Settings page, empty state, locked switch
Commands: tap hamburger (100,152); tap Settings (210,740); tap "Reminders and scheduled runs" (440,1354); tap switch (68,965) once.
Screens: r1-menu.png, r1-settings.png, r1-reminders-page.png, r1-switch-tapped.png.
Observations: Page title "Reminders and scheduled runs". Reminders section above (checkbox "Reminder notifications on this device" checked, "Notifications arrive in a later update. Reminders are listed only.", "No reminders."). "Scheduled runs" section heading; switch labelled "Scheduled runs" shown as an empty, dimmed checkbox (off). After one tap (r1-switch-tapped.png) it is unchanged. Note text exactly: "Scheduled runs can be set up, but they won't run until a later update." A collapsed "Limits" box follows. Empty text exactly: "No scheduled runs. To add one, open a Utility conversation and choose Schedule." No banner seen.

## R2 Limits
Commands: tap Limits (540,1227); swipe; tap Runs-per-day field (540,848); KEYCODE_MOVE_END; KEYCODE_DEL x4; `input text 9999`; KEYCODE_BACK (to hide keyboard); tap Save (168,1654); tap Reset to defaults (500,1822).
Screens: r2-limits-open.png, r2-limits-scrolled.png, r2-runs-cleared.png, r2-runs-9999.png, r2-kb-dismissed.png, r2-save-9999.png, r2-reset.png.
Observations: Five fields with values/hints before: Reply length (tokens) 1000, hint "100 to 8000"; Time per run (minutes) 5, "1 to 15"; Runs per day 10, "1 to 50"; Tokens per day 100000, "1000 to 2000000"; Scheduled runs at most 20, "1 to 50". Buttons "Save" and "Reset to defaults". With 9999 and Save: red text under the field "Enter a whole number from 1 to 50." and red text above buttons "Fix the limits marked below."; no "saved" toast seen. After Reset to defaults: all fields back to 1000 / 5 / 10 / 100000 / 20, toast "Limits saved", error texts gone. Whether the 9999 was persisted: not shown (Reset overwrote it); the invalid value stayed in the field and no success toast appeared on Save.

## R3 Saved Utility conversation
Commands: close X (1027,116) x2 to home; tap Utility tab (866,297); tap "New Utility conversation" (400,670); tap Manage presets (250,595); tap New task preset (250,460); tap Name field, `input text Synthetic%sPreset`, KEYCODE_BACK; tap Model button (530,1938); tap "Custom API" (533,1921); swipes; back arrow (78,141) x2; open "Task preset" select (560,434), choose "Synthetic Preset" (460,1978); tap message field, `input text Synthetic%sschedule%stest`, KEYCODE_BACK; swipe; tap Send (137,1720).
Screens: r3-closed.png, r3-home.png, r3-utility.png, r3-new-conv.png, r3-manage-presets.png, r3-new-preset.png, r3-preset-named.png, r3-custom-api.png, r3-preset-scroll.png, r3-preset-scroll-up.png, r3-back1.png, r3-back2.png, r3-preset-dropdown.png, r3-preset-chosen.png, r3-typed.png, r3-sent.png, r3-sent2.png, r3-schedule-btn.png.
Observations: Utility conversation screen first showed "There are no task presets yet. Create one to start." with Send disabled. The preset editor is "New task preset" (Name, Instructions, Persona, Model button, Connection "Global setting" select = "Choose"). I created "Synthetic Preset" with model "Custom API" (list entry shows "reverse_proxy"); I did NOT enter the http://127.0.0.1:6311/v1 endpoint or any key (no URL field was located; left empty). Before sending, the Schedule button (below Remind me) appeared dimmed (r3-typed.png). After Send: user message "Synthetic schedule test" and an Assistant error in red: `Failed: Error: error in request:"TypeError: Failed to construct 'URL': Invalid URL"`. After that "Schedule" and "Remind me" appear enabled (r3-schedule-btn.png). Home "Recent conversations" then lists "Synthetic schedule test" (Updated 12/20/2026, 2:24:50 AM). A small status-bar notification icon appeared briefly after the send; the shade was not opened.

## R4 Set-time card
Commands: tap Schedule (522,1992); swipe; tap Weekly (182,1572); tap M (259,1800), tap Thu T (637,1800); tap M, tap Thu again (all off); swipe; tap Save (168,1960); tap M (259,1573), Thu (637,1573); tap Message field (530,710), `input text Synthetic%srun%sA`, KEYCODE_BACK; tap Save (168,2045).
Screens: r4-card.png, r4-card-scrolled.png, r4-weekly.png, r4-days-mon-thu.png, r4-days-off.png, r4-save-no-days.png, r4-filled.png, r4-save.png.
Observations: Card appears inline below the button row: heading "Schedule a run"; "Message" textarea (empty on open); "Time" control showing "3:25 AM" (device clock then 2:25 AM, so default is +1 h); "Repeats" buttons "Once", "Every day" (selected by default), "Weekdays", "Weekly"; line "Runs with Synthetic Preset"; line "Limits: 1 run, up to 1000 tokens and 5 minutes"; buttons "Save", "Cancel". Weekly adds "Days" with seven toggles S M T W T F S, none selected initially; Mon and Thu toggled on shown highlighted. With all days off and the message empty, Save showed red "Pick at least one day." (no other error shown, no card closure). The red error stayed visible after re-selecting days until the next Save. With Mon+Thu, message "Synthetic run A", time left at default 3:25 AM (about 60 min ahead), Save produced toast "Scheduled run saved" (the plain text, not the "Turn it on again in Settings" variant).

## R5 Settings list row
Commands: back arrow (204,141); hamburger (100,152); Settings (210,740); Reminders and scheduled runs (440,1354).
Screens: r5-back.png, r5-settings-menu.png.
Observations: Under the Limits box a group heading "Active", then a card: "3:25 AM" (large), "Synthetic run A" (message), "Synthetic schedule test" (conversation title) and "Runs with Synthetic Preset" on separate lines, week strip S M T W T F S with M and T(Thu) highlighted, "Next: Dec 21, 2026, 3:25 AM", buttons "Edit", "Pause", "Delete". The "Scheduled runs" switch stayed off.

## R6 Edit, Pause, Delete
Commands: tap Edit (160,1937); swipe; tap Time select (318,1200); tap hour 4 on clock (743,1658); tap SET (857,1920); swipe; tap Save (202,1780); wait 5 s; tap Pause (370,1812); tap Resume (390,1812); tap Delete (608,1880); tap YES (794,1993).
Screens: r6-edit-open.png, r6-edit-card.png, r6-time-open.png, r6-time-hour4.png, r6-time-set.png, r6-edit-bottom.png, r6-edit-saved.png, r6-edit-row.png, r6-paused.png, r6-resumed.png, r6-delete-confirm.png, r6-deleted.png.
Observations: Edit opens a card "Edit scheduled run" nested inside the row card, holding the saved values (message "Synthetic run A", time 3:25 AM, Weekly, Mon and Thu on, "Runs with Synthetic Preset", Limits line, Save, Cancel); the seven day toggles wrap with the last "S" on a second line. Time control opens a system clock dialog (hour face then minute face, buttons CLEAR, CANCEL, SET); I set 4:25 AM. Save: toast "Scheduled run saved"; row now "4:25 AM", "Next: Dec 21, 2026, 4:25 AM". Pause: group heading changes to "Paused", row shows "Paused" label at top right, "Next:" line absent, button becomes "Resume". Resume: back under "Active" with "Next: Dec 21, 2026, 4:25 AM", button "Pause". Delete: dialog titled "Confirm" with text "Delete this scheduled run? This cannot be undone." and buttons NO / YES (the row text "Synthetic run A" visible behind it in the same frame). After YES: section shows empty text "No scheduled runs. To add one, open a Utility conversation and choose Schedule." (r6-deleted.png).

## R7 Korean layout
Commands: Settings close X; Language entry (228,631); open UI Language select (540,430); choose 한국어 (250,1033); close X x2; hamburger; Settings; "리마인더 및 예약 실행" (330,1354); Limits (540,1227); swipe; X; Language (167,631); select (540,430); choose English (270,885); X; X.
Screens: r7-settings-menu.png, r7-lang-list.png, r7-korean-chosen.png (notice "설정을 닫으면 적용됩니다" on red band), r7-after-close.png, r7-check.png, r7-menu.png, r7-settings-list.png, r7-ko-page.png, r7-ko-limits.png, r7-ko-menu-again.png, r7-lang-page-ko.png, r7-back-english.png, r7-final-home.png.
Observations: Korean page title "리마인더 및 예약 실행"; section "예약 실행", switch "예약 실행" (off), note "예약 실행을 설정할 수는 있지만, 이후 업데이트 전까지는 실행되지 않습니다.", "제한", empty text "예약 실행이 없습니다. 추가하려면 유틸리티 대화를 열고 예약을 선택하세요." Limits in Korean: 응답 길이(토큰) 100~8000, 실행당 시간(분) 1~15, 하루 실행 횟수 1~50, 하루 토큰 수 1000~2000000, 예약 실행 최대 개수 1~50, buttons 저장 and 기본값으로 재설정. No clipped or overlapping text seen on these screens. The Korean pass had no scheduled-run row (it was deleted in R6), so row layout in Korean was not captured. Language set back to English (settings menu in English in r7-back-english.png); r7-final-home.png is the home after the last close.

## Not run / limits
- The synthetic custom endpoint http://127.0.0.1:6311/v1 and key synthetic-key-0000 were not entered (no key field used); the reply failed anyway with the Invalid URL error above.
- Pickers: only in-app WebView select popups and the clock dialog were used; no native file picker, no PICK-LOCK.
- Rows not run: none.

## Package census
Helper start/end both ok; removedHelpers [] and stranded [] at start; at end baseline "equal". See census-start.txt, census-end.txt, reset-start-evidence.md, reset-end-evidence.md in the run folder.

## Lease
Renewed before every adb call; no lapse. Helper `end` released the lease ("released"); no manual lease-release.
