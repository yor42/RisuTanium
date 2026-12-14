STATUS: BLOCKED at setup. Legs 1, 2, 3 did NOT run. The scene fixture was rejected by the app's restore, so no C664 N30 character exists.

# R3 result (phone 2, 2ac80128013f7ece): #296 DV5b / DV5a Stop button

## Summary
- Setup ran up to the fixture restore. The restore showed the Error alert "This file is not a backup this app can restore ... Nothing was restored." The library stayed empty, so I stopped at the first unexpected state (brief-common rule) and did not improvise (no hand edit, no different file, no retry).
- No mock was started, no send, no shade open, no Stop tap. Notification shade never touched in this run.

## Commands and results (log: R3\adb-commands.log; wrappers in R3\tools: a.ps1 = adbg with the standard options, shot.ps1 = screencap with --out)
- net-status start: `wifi_enabled=off associated=no validated=no`.
- apk-readback --expect-sha256 2a4812501258a96a28f9f289999c7233ffd499d41fc53125651dc57b4328d6ab: `package=io.github.yor42.risutanium base_apk_sha256=2a48...d6ab match=yes`, exit 0.
- A stray `--help` call through the wrapper was refused by the guard ("verb is not in the Note 9 verb set") before any device call; not a product event.
- reverse --list at start: empty (no foreign reverses). exit 0.
- `shell pm clear io.github.yor42.risutanium`: Success.
- push c664-scene.bin to /sdcard/Android/data/io.github.yor42.risutanium/files/c664-scene.bin: 1 file pushed, 2579269 bytes. Host sha256 C3711077...A5148 equals the manifest sha256 c3711077bd8f2d2989c117b43a17fae18c2fda72871450a4da7a4ea1132a5148; on-device size 2579269 (ls -l).
- `shell am start -n io.github.yor42.risutanium/.MainActivity`; pidof 25518; `forward --no-rebind tcp:6318 localabstract:webview_devtools_remote_25518` (6318), `reverse tcp:6317 tcp:6317` (6317), all exit 0.
- First-run dialog: s01.png (read): Welcome step 1 of 6, language list (English selected), info dialog "No saved data was found, so RisuTanium created a new empty profile..." with OK. Dismissed by CDP DOM click ("ok clicked"); "Skip setup" by CDP DOM click ("skip clicked").
- Navigation by finger `input tap`: hamburger (100,153) -> s02.png (read, Menu: Home/Character/Playground/Settings); Settings (210,623); Backup & Files (275,993) -> s03.png (read: Save Backup Locally, Save RisuTanium Backup (.rtb), Save Partial..., Load Backup Locally, Load Internal Backup, Export Save as Dataset, Clean Up Unused Files).
- Chooser helper tools\chooser2.mjs (copied from R1 chooser.mjs, click step removed; background task): enable ok, intercept ok, READY.
- Tap Load Backup Locally (540,815) -> s04.png (read): Confirm "Restore from a backup? All current data will be lost." NO/YES. YES tap (795,1995) -> DOM: "Continue with the restore? All current data will be lost." NO/YES. YES tap (795,1995) -> chooser output: `chooserOpened {"frameId":"5A7C...","mode":"selectSingle","backendNodeId":12}`, `setfiles "ok"`, `intercept off "ok"`.
- About 8 s later: DOM text and s05.png (read): Error alert, verbatim "This file is not a backup this app can restore (an upstream RisuAI .bin or a RisuTanium .rtb backup), or it is cut short. Nothing was restored. Your current data was not changed." with OK. No task card or progress step was observed. logcat host-filtered to chromium/app lines (last 15) showed nothing relevant to the rejection (WindowManager relayouts, audio warnings only); no console error text captured.
- OK tapped by finger (542,1993); DOM afterwards: Backup & Files visible, no Error text. s05b.png was taken before this dismissal (not read; same screen as s05).

## Observation (no interpretation)
- The same Error alert text and the same early rejection stage as R2b (R2b used bad-asset.rtb, an intentionally bad file). Here the file is the standard c664 scene bin whose size and hash match its manifest and which earlier devphone2 runs (other build) imported. Whether this build rejects the .bin format, or the file is unsupported for another reason, was not traced.

## Not run
- Setting Custom API URL to 6317, Reply notifications setting, mock (no mock started, no PID file), LEG 1, LEG 2, LEG 3: NOT RUN (no N30 character). No shade screenshot, no logcat NativeReplyNotices evidence, no Stop tap.

## Cleanup / end state
- `shell rm` of the pushed fixture by exact name: exit 0. `reverse --remove tcp:6317` exit 0; `forward --remove tcp:6318` exit 0; `reverse --list` empty; net-status end `wifi_enabled=off associated=no validated=no`.
- Profile state: fresh after pm clear, library empty, setup skipped; app in foreground on Backup & Files. Nothing in the shade was touched; no notifications from this run exist.
- Evidence files: s01.png, s02.png, s03.png, s04.png, s05.png, s05b.png, chooser.out, adb-commands.log, tools\*.
