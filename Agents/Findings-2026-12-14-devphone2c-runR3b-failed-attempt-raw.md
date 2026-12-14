STATUS: BLOCKED at setup (same Error alert as R3). Legs 1, 2, 3 NOT RUN. Observations only.

# R3b (phone 2, 2ac80128013f7ece): retry of R3, scene restore with the unmodified R1 chooser.mjs

## Summary
- Restored c664-scene.bin with R1\tools\chooser.mjs copied UNCHANGED (R3b\tools\chooser.mjs; includes the DOM click of "Load Backup Locally" with userGesture plus the file-chooser intercept). Order as in R1 Row A2: script started in background, confirm 1 answered YES by finger tap, confirm 2 answered YES by finger tap, chooser opened, setFileInputFiles ok.
- Observed: the Error alert appeared again (s06.png, read): "This file is not a backup this app can restore (an upstream RisuAI .bin or a RisuTanium .rtb backup), or it is cut short. Nothing was restored. Your current data was not changed." OK button. The third confirm that R1 saw (size/memory "Continue?") never appeared. Per the brief I did not retry; I took the diagnostics and stopped.
- No mock, no send, no shade, no Stop tap, no setting changed.

## Commands (log: R3b\adb-commands.log; wrappers R3b\tools\a.ps1 = adbg standard options, shot.ps1 = screencap)
- `net-status` start: `wifi_enabled=off associated=no validated=no`.
- `apk-readback --expect-sha256 2a4812501258a96a28f9f289999c7233ffd499d41fc53125651dc57b4328d6ab`: `base_apk_sha256=2a48...d6ab match=yes`, exit 0.
- `reverse --list` start: empty. `pm clear`: Success.
- `push` c664-scene.bin to /sdcard/Android/data/io.github.yor42.risutanium/files/c664-scene.bin: 2579269 bytes; `ls -l` after: `-rw-rw---- u0_a471 sdcard_rw 2579269 2026-12-14 12:44` (matches R3's verified hash; host sha not recomputed this run, same host file as R3).
- launch `am start -n io.github.yor42.risutanium/.MainActivity`, pid 28273; `forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_28273` printed 6318; `reverse tcp:6317 tcp:6317` printed 6317.
- s01.png (read): Welcome step 1 of 6, English selected, info dialog "No saved data was found, so RisuTanium created a new empty profile..." with OK. OK by finger tap (592,1992); "Skip setup" via CDP DOM click (R1 skip.js) -> "clicked".
- Finger taps: hamburger (100,153) -> s02.png (read, Menu: Home/Character/Playground/Settings); Settings (210,623); Backup & Files (275,993) -> s03.png (read: list incl. Load Backup Locally).
- `node tools\chooser.mjs "Load Backup Locally" /sdcard/Android/data/io.github.yor42.risutanium/files/c664-scene.bin` (background, output chooser.out): `enable ok`, `intercept ok`, `click "clicked"`. s04.png (read): Confirm "Restore from a backup? All current data will be lost." NO/YES. YES tap (795,1995). s05.png (read): Confirm "Continue with the restore? All current data will be lost." YES tap (795,1995). chooser.out then: `chooserOpened {"frameId":"874C...","mode":"selectSingle","backendNodeId":13}`, `setfiles "ok"`, `intercept off "ok"`. About 4 s after the second YES: s06.png (read) = the Error alert above, at device clock 1:21.

## Diagnostics taken after the Error (per brief, no retry)
- `shell ls -ld /sdcard/Android/data/io.github.yor42.risutanium/files`: `drwxrwx--x 2 u0_a471 sdcard_rw 4096 2026-12-14 13:20 /sdcard/Android/data/io.github.yor42.risutanium/files`.
- `shell ls -l .../files/c664-scene.bin`: `-rw-rw---- 1 u0_a471 sdcard_rw 2579269 2026-12-14 12:44` (readable by the app uid owner; size unchanged).
- `shell date`: Mon Dec 14 13:21:08 KST 2026. `pidof`: 28273.
- `logcat -d` (full dump 77525 lines, host-filtered to pid 28273: 169 lines). Lines for 13:20:22 to 13:20:59 were only AAudio start/stop, WindowManager/ViewRootImpl relayouts and InputDispatcher touch deliveries (my taps; last touch pair 13:20:57.633, the second YES). No app log line naming a restore, parse, format or error reason. Last 40 pid-matched lines for 13:20/13:21 saved to R3b\logcat-app-last40.txt. The full raw dump (logcat-full.txt) was my own scratch file and I deleted it after extracting; the extract is what remains.
- The file hash matches the manifest (verified in R3); the rejection reason is not visible in the captured logcat or the alert. Not traced.

## Cleanup / end state
- `shell rm` of the fixture by exact name: exit 0. `reverse --remove tcp:6317` ok; `forward --remove tcp:6318` ok; `reverse --list` at end: empty (exit 0). `net-status` end: `wifi_enabled=off associated=no validated=no`.
- App state: fresh profile after pm clear, library empty, setup skipped, Error alert still showing on Backup & Files (not dismissed). Nothing was hand-edited. Orchestrator releases the lease.

## Evidence files (R3b)
s01.png (first-run dialog), s02.png (menu), s03.png (Backup & Files), s04.png (confirm 1), s05.png (confirm 2), s06.png (Error alert), chooser.out, logcat-app-last40.txt, adb-commands.log, tools\.

## Not run
Custom API URL, Reply notifications setting, mock (no PID file), LEG 1, LEG 2, LEG 3.
