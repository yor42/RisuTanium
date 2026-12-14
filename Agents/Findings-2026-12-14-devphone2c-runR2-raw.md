# R2 result: #276 DV11 notice rtbRestoreCopiedKept (bad-asset.rtb)

STATUS: the restore COMPLETED; the notice and any damaged-entry message did NOT appear.

## Summary
- Fixture bad-asset.rtb loaded via CDP file-chooser intercept. All confirms answered YES by finger tap. The restore ran to the end (reload, loader "Applying settings 7/7", chat opened). No alert/dialog (DOM check: "no-dialog"). Characters (500) on home afterwards.
- Notice sentence: not observed. No error text: not observed.

## Setup (commands via adbg, all exit=0)
- net-status: wifi_enabled=off associated=no validated=no (start, before launch, end).
- apk-readback --expect-sha256 2a48...d6ab: match=yes.
- reverse --list at start: empty (no foreign reverses); at end: empty.
- push bad-asset.rtb to /sdcard/Android/data/io.github.yor42.risutanium/files/bad-asset.rtb: 31170807 bytes pushed.
- launch: "Activity not started, intent delivered to running top-most instance" (app already open, on Backup & Files, 1:01). pidof = 4451; forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_4451 -> 6318.

## Attempt 1 (superseded, non-product reason)
- Helper chooser.mjs (R1) was run first: click "Load Backup Locally" returned clicked, chooserOpened null (the app asks confirms before opening the chooser). Then my intercept helper ran as a Start-Job that died when its shell call ended, so the intercept was not active when the picker opened; the native system picker (Downloads list, s4.png) came up after the second YES. I made no picker taps; I dismissed it with one back keyevent (`shell input keyevent 4`, exit=0, s5.png shows Backup & Files again). No restore ran. Frames s2/s3/s4 are superseded; s4.png shows the native picker listing (other file names) and must not be used as evidence.

## Attempt 2 (the counted one)
Intercept helper chooser2.mjs ran as a real background task (chooser2.out): intercept ok, READY, then `chooserOpened {"mode":"selectSingle","backendNodeId":94}`, `setfiles "ok"`, `intercept off "ok"`.
Finger taps (adb input tap): Load Backup Locally (540,815); YES (795,1995) x3.
Texts copied verbatim (DOM innerText) in order:
1. Confirm 1 (s6 shows confirm 2): "Restore from a backup? All current data will be lost." NO / YES
2. Confirm 2 (s6.png): "Continue with the restore? All current data will be lost." NO / YES
3. File chosen (s7.png): task card "Restoring a backup": steps "Save your current data first" (done tick), "Check contents" (active), "Copy files"; bottom line "Check contents"; button "Cancel".
4. Confirm 3 (s8.png): "The saved data in this backup, not counting images and other files, is about 63 MB. Reading it needs several times that much memory, so a phone or another small device may run out of memory and stop. Your saved data is not replaced until the import has finished. Images and other files from the backup are copied in before that, and replace any stored file with the same name. Continue?" NO / YES
5. After YES: DOM "Copy files | Restoring a backup | Check contents | Copy files | Load the backup | | Copy files | | This step can't be stopped midway" (first poll after tap; no screenshot taken for this frame, p0 was captured 4 s later).
6. p0.png: app reloaded, loader screen "RisuTanium", bar, "Applying settings", "7 / 7".
7. p1.png: chat "Synthetic 496" open (message "synthetic hello one edited").
- Poll after that and a DOM query for [role=dialog],[role=alertdialog],dialog: "no-dialog". No alert, no final OK to dismiss, no message containing the rtbRestoreCopiedKept sentence or a damaged-entry message was seen in any polled DOM text or screenshot. Caveat: DOM polling interval was 4-5 s and the "Copy files" stage text between item 5 and p0 was only sampled twice, so a transient notice shorter than that could have been missed; the final state had no dialog.
- Home page (s10.png sidebar with home icon, tap (105,451), s11.png): "Characters (500)" shown; page rendered normally; app works (opened chat, sidebar, home).

## Observation vs interpretation
- Observed: restore ends in success path, no error, no notice. Characters 500 before (brief) and after.
- Not determined by me: whether the CRC-flipped asset was skipped/accepted, or whether the notice only shows when the copy stage fails. Interpretation left to the orchestrator.

## Evidence files (all in this folder)
s1.png (Backup & Files before), s2.png/s3.png/s4.png/s5.png (attempt 1, superseded; s4 shows native picker, do not reuse), s6.png (confirm 2), s7.png (Restoring a backup, Check contents), s8.png (confirm 3, 63 MB text), p0.png (loader 7/7), p1.png (chat after restore), s9.png (chat sidebar), s10.png (sidebar icons), s11.png (home, Characters (500)). adb-commands.log, chooser.out, chooser2.out, chooser2.mjs, dom.mjs.

## Cleanup
- `shell rm /sdcard/Android/data/io.github.yor42.risutanium/files/bad-asset.rtb` exit=0.
- `forward --remove tcp:6318` exit=0; `reverse --list` empty; net-status wifi_enabled=off associated=no validated=no.
- No pm clear, no reinstall, no mock, no lease verbs. CDP touch not used; all taps were adb input tap (finger path).

## Rows
R2 ran (one counted attempt; attempt 1 superseded for tooling reasons).
