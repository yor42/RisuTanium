STATUS: COMPLETE (legs A, B, C ran; observations only, orchestrator judges)

# restorepmclear run1 (device-tester, Note 9 phone 2, 2ac80128013f7ece)
Run folder: C:\Users\yor42\AppData\Local\Temp\risu-restorepmclear\run1. Guard log: adb-commands.log. Helpers: tools\ (a.ps1 = adbg wrapper with the guard options, shot.ps1, copied chooser.mjs/skip.js/body.js/ev.mjs, probe.js, p.js, clr.js). Wall time about 6 min (14:16 to 14:22 device clock).

## Setup
- net-status: `wifi_enabled=off associated=no validated=no`. `reverse --list`: empty. apk-readback: `base_apk_sha256=2a48...d6ab match=yes`.
- Fixture on host: 2579269 B, sha256 c3711077...5148 (matches). Expected head (first 24 B): `1000000064617461626173652e726973756461742d5b2700`.

## Leg A (pm clear, push, launch; no install)
- `shell pm clear io.github.yor42.risutanium`: Success.
- Before push: `ls -ld /sdcard/Android/data/io.github.yor42.risutanium`: `drwxrwx--x 2 u0_a471 sdcard_rw 4096 2026-12-14 13:56` (exists, mtime 13:56; stat inode 2424904, Modify 13:56:35). `ls -ld .../files`: `No such file or directory` (exit 1); `stat .../files` same error.
- `push c664-scene.bin .../files/c664-scene.bin`: 1 file pushed, 2579269 bytes. `ls -l`: `-rw-rw---- 1 u0_a471 sdcard_rw 2579269 2026-12-14 12:44` (stat Modify 12:44:25, Change 14:17:13, inode 2424906). `ls -ld .../files` after: `drwxrwx--x 2 u0_a471 sdcard_rw 4096 2026-12-14 14:17` (created by the push, inode 2424905).
- net-status before launch: off. `am start -n ...MainActivity`; pid 6963; forward 6318 printed 6318.
- s1.png: no-saved-data dialog over the welcome wizard. OK tapped (592,1992); skip.js: `clicked`; s2.png home empty profile ("Your first story starts here"). Hamburger (100,153) s3.png, Settings (210,623) s4.png, Backup & Files (276,993) s5.png; probe.js: `probe armed`.
- chooser.mjs started (legA-chooser.txt), a1.png: confirm 1 "Restore from a backup? All current data will be lost."; YES tapped (794,1993); a2.png: confirm 2 "Continue with the restore? All current data will be lost."; YES tapped at 14:19:03 (chooser's 20 s window was nearly gone; it opened just in time): `chooserOpened {"frameId":"8CBF...","mode":"selectSingle","backendNodeId":13}`, `setfiles "ok"`, `intercept off "ok"`.
- Outcome (a3.png, read): Error dialog, verbatim: "This file is not a backup this app can restore (an upstream RisuAI .bin or a RisuTanium .rtb backup), or it is cut short. Nothing was restored. Your current data was not changed." No third confirm / task card.
- window.__p (read ~5 s after the dialog): `{"name":"c664-scene.bin","size":0,"lm":1797225538891,"type":"application/octet-stream","len":0,"head":"","nonzero":false}`
- Observation: the page's File reported size 0 and a 0-byte first slice while the file on the device is 2579269 B (ls -l, stat) with the expected head.

## Leg B (same process, nothing changed)
- OK on the Error dialog tapped (542,1993). `ls -l` of the file before the repeat (after leg A): `-rw-rw---- 1 u0_a471 sdcard_rw 2579269 2026-12-14 12:44` (unchanged). `window.__p=null` evaluated (returned null).
- Repeat (chooser via Start-Process with an argument array, PID 50944; a deviation from the common brief's launch advice, harmless: no mock involved), confirms YES, YES by finger tap: legB-chooser.txt: `chooserOpened ... backendNodeId 16`, `setfiles "ok"`, `intercept off "ok"`.
- window.__p: `{"name":"c664-scene.bin","size":2579269,"lm":1797219865000,"type":"application/octet-stream","len":4104,"head":"1000000064617461626173652e726973756461742d5b2700","nonzero":true}` (head equals the expected head; len 4104 is the first slice the page read).
- Outcome (b1.png, read): no Error. The "Restoring a backup" progress sheet ("Finish copying files" done, "Load the backup" active, "This step can't be stopped midway"). No third confirm appeared. b2.png (20 s later): home with "Characters (6)" and the archiving info dialog, "Continue your story" list (C664 ...). OK was not tapped at that point beyond the next step below. Observation: leg B was a successful restore, so the app data now holds the fixture's 6 characters (synthetic, a normal restore, no hand edit).
- Note: lm differs between leg A (1797225538891) and legs B/C (1797219865000, which equals the file's 12:44:25 mtime region); leg A's lm is a different value (about 94 min later than B/C if both are epoch ms: 1797225538891 - 1797219865000 = 5,673,891 ms). Not interpreted.

## Leg C (force-stop, relaunch, files untouched)
- OK on the archive info dialog tapped; `ls -l` of the file: unchanged (2579269, 12:44). `shell am force-stop io.github.yor42.risutanium` exit 0; `forward --remove tcp:6318` exit 0; net-status off; `am start`; new pid 7598; forward 6318 printed 6318.
- c1.png: the home page directly with "Characters (6)" (no no-data dialog, no wizard, so skip.js was not needed). Navigated hamburger, Settings, Backup & Files by finger taps (c2.png); probe.js `probe armed`.
- Repeat restore, YES, YES: legC-chooser.txt: `chooserOpened ... backendNodeId 10`, `setfiles "ok"`, `intercept off "ok"`.
- window.__p: `{"name":"c664-scene.bin","size":2579269,"lm":1797219865000,"type":"application/octet-stream","len":4104,"head":"1000000064617461626173652e726973756461742d5b2700","nonzero":true}`
- Outcome (c3.png): "Restoring a backup" progress sheet; c4.png (20 s later): home "Characters (6)" with the archiving info dialog (left open). No error, no third confirm.
- Caveat: legs B and C ran on a profile that was no longer empty after leg B's successful restore, so leg C was not the leg A condition (post pm clear); it tests only a restart with the fixture unchanged.

## Cleanup / end state
- `shell rm .../files/c664-scene.bin` exit 0; `ls -l` after: no such file. `forward --remove tcp:6318` exit 0. `reverse --list`: empty. net-status end: `wifi_enabled=off associated=no validated=no`.
- No mock endpoint, no reverse created, no pm clear beyond the one in leg A, no reinstall. App left on the fixture's 6-character synthetic profile with the archiving info dialog open. Orchestrator does the final pm clear/release.

## Evidence files
s1-s5, a1-a3, b1, b2, c1-c4 .png; legA/legB/legC-chooser.txt; adb-commands.log.
Rows ran: A, B, C. Not run: none.
