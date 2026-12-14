STATUS: BLOCKED at setup. dev64.bin restore rejected twice (same Error alert as R3/R3b with c664-scene.bin). Legs 1, 2, 3 NOT RUN. Observations only.

# R3c (phone 2, 2ac80128013f7ece)
Run folder: C:\Users\yor42\AppData\Local\Temp\risu-devphone2c\R3c. Guard log: adb-commands.log. Wrappers tools\a.ps1 (adbg std options), tools\shot.ps1; tools\chooser.mjs and skip.js copied UNCHANGED from R1\tools.

## Commands and observations
- net-status (start): `wifi_enabled=off associated=no validated=no`.
- apk-readback --expect-sha256 2a4812501258a96a28f9f289999c7233ffd499d41fc53125651dc57b4328d6ab: `base_apk_sha256=2a48...d6ab match=yes`, exit 0.
- `reverse --list` start: empty. `shell pm clear io.github.yor42.risutanium`: Success.
- push fx\dev64.bin to /sdcard/Android/data/io.github.yor42.risutanium/files/dev64.bin: 26640969 bytes pushed; ls -l shows 26640969 (equals the size in the brief; host sha not recomputed).
- launch via `am start -n .../.MainActivity`, pid 29042; `forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_29042` printed 6318; `reverse tcp:6317 tcp:6317` printed 6317.
- s01.png (read): Welcome step 1 of 6, English, info dialog "No saved data was found..." with OK. OK by finger tap (592,1992); Skip setup via CDP DOM click -> "clicked". Finger taps hamburger (100,153), Settings (210,623), Backup & Files (275,993). s02.png (read): menu; s03.png (read): Backup & Files list incl. Load Backup Locally.

### Restore attempt 1 (as in R3b, chooser.mjs started in background, then YES, YES)
- `node tools\chooser.mjs "Load Backup Locally" <device path dev64.bin>` (chooser.out): enable ok, intercept ok, click "clicked". s04.png (read): Confirm "Restore from a backup? All current data will be lost." YES tap (795,1995). s05.png (read): Confirm "Continue with the restore? ..." YES tap (795,1995). chooser.out then: chooserOpened {mode selectSingle, backendNodeId 12}, setfiles "ok", intercept off "ok".
- About 5 s later s06.png (read): Error alert "This file is not a backup this app can restore (an upstream RisuAI .bin or a RisuTanium .rtb backup), or it is cut short. Nothing was restored. Your current data was not changed." The third confirm of R1 (size/memory "Continue?") never appeared.

### Restore attempt 2 (R1's literal sequence, once)
- OK on the Error by finger tap (542,1992); s07.png (read): Backup & Files list again.
- Script run 1 foreground to completion with no confirm answered (chooser-retry1.out: click "clicked", chooserOpened null, intercept off). s08.png (read): Confirm 1. YES tap -> s09.png (read): Confirm 2 ("Continue with the restore?").
- Script run 2 started in background while confirm 2 was up (chooser-retry2.out: click "clicked"); s10.png (read): confirm 2 still shown. YES tap (795,1995). chooser-retry2.out: chooserOpened {backendNodeId 15}, setfiles "ok", intercept off "ok".
- s11.png (read, 1:25): the same Error alert as above. No third confirm.
- Observation only: this sequence did not reproduce R1's success. No further attempt (a native file picker could not be used; no workaround).

### Diagnostics
- `shell ls -l .../files/dev64.bin` between attempts: 26640969 bytes, owner u0_a471, unchanged.
- `logcat -d` (77513 raw lines) host-filtered to pid 29042, excluding AAudio/InputDispatcher/ViewRootImpl/WindowManager, last 40 lines saved to logcat-app-last40.txt: only AudioCapabilities/VideoCapabilities, SystemBars, ProfileInstaller, InputMethodManager, audio stream lines from 13:22:59 to 13:23:17 (the app start). No line naming a restore, parse, format or error reason. The 13:24-13:25 attempt window is not in the last 40 lines of this filter (nothing app-specific logged there under the filter).

## Not run
Custom API URL change, Reply notifications setting, mock endpoint (no PID file, never started), LEG 1, LEG 2, LEG 3. No screenshot of another app; no shade opened; no Stop tap.

## Cleanup / end state
- `shell rm` of dev64.bin by exact name: exit 0; `ls` says no such file.
- `reverse --remove tcp:6317`, `forward --remove tcp:6318` ok; `reverse --list` at end: empty (exit 0). net-status (end): `wifi_enabled=off associated=no validated=no`.
- App state: fresh profile after pm clear, library empty, setup skipped, Error alert still showing on Backup & Files (not dismissed after attempt 2). Nothing hand-edited. Lease untouched.

## Evidence files
s01 to s11 .png, chooser.out, chooser-retry1.out, chooser-retry2.out, logcat-app-last40.txt, adb-commands.log, tools\.
