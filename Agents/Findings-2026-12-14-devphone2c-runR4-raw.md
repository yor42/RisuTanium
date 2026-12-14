STATUS: COMPLETE (observations only; orchestrator judges)

# R4 result (device-tester, Note 9 phone 2, 2ac80128013f7ece), #276 DV11 notice, second attempt
Run folder: C:\Users\yor42\AppData\Local\Temp\risu-devphone2c\R4. Guard log: R4\adb-commands.log. Tools: R4\tools\poll.mjs (own DOM sampler, 1 s); R1\tools\chooser.mjs, ev.mjs, skip.js, btns.js, body.js used unmodified.

## Setup (R1 order)
- net-status: `wifi_enabled=off associated=no validated=no`. `reverse --list`: empty (exit 0).
- `shell pm clear io.github.yor42.risutanium`: Success. `install -r ...\apk\measure-signed.apk`: Success.
- `apk-readback --expect-sha256 2a48...d6ab`: `match=yes`.
- `push R4\bad-asset.rtb` to `/sdcard/Android/data/io.github.yor42.risutanium/files/bad-asset.rtb`: 31170807 bytes pushed; `ls -l` shows 31170807 B (the dir existed; no df failure seen, df not run).
- THEN launch (`am start -n .../.MainActivity`, pid 31801). s1.png: no-saved-data info dialog over wizard step 1 of 6. Finger tap OK. `forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_31801` printed 6318. Skip setup via DOM click (skip.js): clicked. s2.png: empty-library home ("Your first story starts here."). Hamburger by finger tap (s3), Settings (s4), Backup & Files (s5, buttons listed by btns.js).

## Restore attempt
Non-product failure first: chooser.mjs run 1 (R4\chooser1.txt) had only a 20 s window; my reading of s6/s7 took longer, so it timed out and the native Android file picker (Downloads listing, s8.png) opened after confirm 2. I sent no tap into it; I pressed `shell input keyevent KEYCODE_BACK` (exit 0), which returned to Backup & Files (s9.png). That keyevent and s8 (a system-UI frame of the app's own flow, Downloads folder listing) are the only departures. Nothing was restored by that run.
Attempt 2 (identical steps, YES taps at fixed timings so the intercept was alive; R4\chooser2.txt): `click "clicked"`, `chooserOpened {mode:selectSingle,...}`, `setfiles "ok"`, `intercept off "ok"`.

Confirms, verbatim, each answered YES by finger tap (`input tap 794 1993`, exit 0):
1. "Restore from a backup? All current data will be lost." (s6.png, attempt 1; same text attempt 2 s10.png)
2. "Continue with the restore? All current data will be lost." (s7.png; attempt 2 s11.png)
Then task card "Restoring a backup" with steps "Save your current data first" (checked), "Check contents" (active), "Copy files" (pending), 5-segment bar, sub-text "Check contents", button Cancel (s12.png, 1:49).
3. "Your current data was saved at 12/14/2026, 1:46:51 PM, which is later than this backup (12/14/2026, 12:59:04 PM). The backup came from the device "Android app". Restoring it replaces your current data with the older backup. The data you have now is kept in the list of earlier saved versions, where it ages out like any other. Continue?" (s13.png; poll.txt). My first sampler run (poll.txt) finished its 100 s window while this confirm waited unanswered; no sampling window after it was lost.
4. (after YES on 3, poll2.txt t=1.0s, s15.png) "The saved data in this backup, not counting images and other files, is about 63 MB. Reading it needs several times that much memory, so a phone or another small device may run out of memory and stop. Your saved data is not replaced until the import has finished. Images and other files from the backup are copied in before that, and replace any stored file with the same name. Continue?" Left unanswered for the rest of that 100 s window (poll2.txt).

Last YES (on confirm 4): sampler poll3.txt started just before the tap and sampled every 1 s for 100 s. Distinct DOM texts: t=0.0 s the confirm 4; t=1.0 s (next sample) an Error dialog, which stayed unchanged to t=99 s (27 non-"same" lines = those two states only). No task card or progress step text was captured in the 1 s samples after the last YES (body.innerText showed only the Error dialog at t=1.0 s). A screenshot taken 6 s later (s16.png) confirms the Error dialog.

Final alert, verbatim (DOM text and s16.png):
"Error" / "This .rtb backup is damaged or incomplete, so it was not restored. Your current characters, chats and settings were not changed." (blank line) "Some images or chat media from the backup may already have been added or replaced. They stay on this device, and restoring the same backup again skips the ones already there." Button OK.
- Notice sentence `rtbRestoreCopiedKept` appeared: YES (appended to the damaged-backup message). The early "not a backup this app can restore" rejection did NOT appear. The control restore was not run (not needed).
- Dismissed with OK by finger tap (`input tap 542 1993`). After it the Backup & Files list was shown (s19 after closing; btns.js listed the 7 buttons). Closed settings (tap 1027,115 twice: first returned to the settings menu s19.png, second to home). Home (s20.png, body text): "Your first story starts here ... Create character / Import character", no characters, app responsive; Characters did not become 500 (library empty as before the restore). Version text on home: "Version 0.1.1-up2026.10.295".

## Cleanup / end state
- `shell rm .../files/bad-asset.rtb` exit 0; `ls` says no such file (exit 1). `forward --remove tcp:6318` exit 0. `reverse --list` empty (exit 0). `net-status` (end): `wifi_enabled=off associated=no validated=no`. No `pm clear` at the end; app left on home with an empty library. No mock endpoint started, no reverse created.

## Caveats
- Finger taps via `adb input tap`; DOM clicks for Skip setup and Load Backup Locally; chooser by CDP intercept (MC-10710). No CDP touch events. One BACK keyevent as described. Between the last YES and the first DOM sample showing the Error there is at most ~1 s; no progress UI text was recorded in that interval.
- Evidence: s1 to s20 .png (s1 dialog, s2 home, s3 menu, s4 settings, s5 list, s6/s7 confirms 1-2, s8 native picker (attempt 1), s9 back, s10/s11 confirms attempt 2, s12 task card, s13 confirm 3, s14/s15 confirm 4, s16 error alert, s17 later frame, s18 after OK, s19 settings menu, s20 home), poll.txt, poll2.txt, poll3.txt, chooser1.txt, chooser2.txt.
- I read s1-s4, s6-s9, s12, s13, s16, s19, s20 myself; s14, s15, s17, s18 were not opened (DOM text covers them).
