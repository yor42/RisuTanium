# R2b result: #276 DV11 notice rtbRestoreCopiedKept, bad-asset.rtb, empty library

STATUS: row ran once. The restore did NOT start. The early file check rejected the fixture with an Error alert. The notice sentence did NOT appear.

## Summary
- Fresh profile (pm clear), empty library, fixture loaded via CDP file-chooser intercept, confirms 1 and 2 answered YES by finger tap.
- After confirm 2 YES the app showed (no task card, no third confirm, no copy stage observed) the Error alert, verbatim (DOM innerText and b7.png):
  "Error" / "This file is not a backup this app can restore (an upstream RisuAI .bin or a RisuTanium .rtb backup), or it is cut short. Nothing was restored. Your current data was not changed." / OK
- The rtbRestoreCopiedKept sentence ("Some images or chat media from the backup may already have been added...") did not appear in the DOM text or b7.png.
- Dismissed with OK by finger tap; DOM afterwards shows no dialog (count 0). Home shows the empty-library state ("Your first story starts here."); no Characters (500). App still works (sidebar, Settings, home opened).
- Interpretation left to the orchestrator. Note only: the early check is the stage that rejected, with the generic "not a backup / cut short" message, not a damaged-entry message.

## Commands and outputs (all via adbg, exit=0 unless stated; log: R2\adb-commands.log)
- net-status start: wifi_enabled=off associated=no validated=no. Before launch and at end: same.
- reverse --list start: empty (no foreign reverses). End: empty.
- shell pm clear io.github.yor42.risutanium: "Success".
- apk-readback --expect-sha256 2a48...d6ab: package=io.github.yor42.risutanium base_apk_sha256=2a4812501258a96a28f9f289999c7233ffd499d41fc53125651dc57b4328d6ab match=yes. (My first readback call had the verb in the wrong place and was refused by the guard, "missing -- <adb args>", before any device call; it ran after pm clear. It is not a product event.)
- push R2\bad-asset.rtb to /sdcard/Android/data/io.github.yor42.risutanium/files/bad-asset.rtb: 31170807 bytes pushed.
- shell am start -n io.github.yor42.risutanium/.MainActivity: Starting; pidof = 22945; forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_22945.
- First-run: b0.png (read): Welcome step 1 of 6 with the info dialog "No saved data was found, so RisuTanium created a new empty profile. If you expected your characters here, they are not in this storage. Open RisuTanium where you used it before, or restore a backup file." + OK. Dismissed with OK by CDP DOM click ("ok clicked"); buttons then: "Start setup | Restore a backup | Skip setup"; clicked "Skip setup" by CDP DOM click. b1.png (read): home, empty library ("Good afternoon / Your first story starts here.").
- Navigation by adb input tap (finger path): hamburger (100,153) b2.png menu; Settings (210,623) b3.png; Backup & Files (275,993) b4.png (list shows Load Backup Locally etc).
- Intercept helper chooser2.mjs started as a background task (b-chooser.out): enable ok, intercept ok, READY; later chooserOpened {"frameId":"D898C1B71805A0E518945B2DC2C61DE5","mode":"selectSingle","backendNodeId":13}, setfiles "ok", intercept off "ok".
- Taps: Load Backup Locally (540,815) -> confirm 1 text (b5.png read): "Restore from a backup? All current data will be lost." NO / YES. YES (795,1995) -> confirm 2 text (DOM, b6.png not read visually, DOM text only): "Continue with the restore? All current data will be lost." NO / YES. YES (795,1995) -> chooser fired and fixture set; ~3 s later b7.png (read) and DOM show the Error alert quoted above.
- OK tap (542,1993): Backup & Files visible, dialogs count 0.
- Afterwards I tapped (1027,115), (100,153), (188,277) intending to reach Home; these landed on Settings content (b8.png read: Chat Bot settings page, nothing changed, no field edited or printed beyond screen text); closed with (1027,115) twice (b9.png settings menu, b10.png home empty library). No text entry.
- No task card, "Check contents" step or "Copy files" step text was captured: the failure appeared within the ~3 s between my tap and first poll; there was no frame in between.

## Observation vs expected criteria
- Early "Check contents" rejection before any copy: observed (Error alert, "Nothing was restored").
- Copy-stage damaged-entry message with the notice: not observed.
- Notice sentence: not observed.
- Characters 500: not applicable (library stayed empty; "Your current data was not changed").
- App still works: observed.

## Evidence files (R2 folder)
b0.png (first-run dialog on Welcome), b1.png (home, empty), b2.png (menu), b3.png (settings menu), b4.png (Backup & Files), b5.png (confirm 1), b6.png (confirm 2, taken, not viewed; DOM text recorded), b7.png (Error alert), b8.png (Chat Bot settings page after stray taps), b9.png (settings menu), b10.png (home, empty library), b-chooser.out, adb-commands.log. Earlier attempt files s*.png, p*.png, chooser*.out kept; previous result renamed result-attempt1-superseded.md.

## Cleanup
- shell rm of bad-asset.rtb by exact name: exit=0. forward --remove tcp:6318: exit=0. reverse --list: empty. net-status: wifi_enabled=off associated=no validated=no. No mock, no lease verbs, no CDP touch.

## Rows
R2b ran (one attempt, no retry).
