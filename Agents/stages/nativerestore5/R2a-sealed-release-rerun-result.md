# nr5 run2 result (phone 1 29f3cde9193f7ece, lease nr5-p1, pinned APK 4DC845FE...DBB5, release measure build, SEALED long-sealed.rtb)

STATUS: PARTIAL / STOPPED AT UNEXPECTED STATE. The sealed restore did NOT reach the copy phase. After the correct password was entered and the older-backup confirm was answered YES, the in-app card stayed on "Check contents" for about 16 s, then the WebView page reloaded and the library came back unchanged. No third (large-backup) confirm appeared, `Restore line shown` was never logged, and no wake lock was taken. Rows that depend on the copy phase did not run (see the table at the end). I stopped at that point and did not retry.

## Setup
- Helper start: `"status": "ok"` (census-start.txt, reset-start-evidence.md). The app was NOT reset by the helper (no pm clear): the library still held run 1's restored synthetic character "Small 0" (2 chats) at launch (s02). Disclosed, not repaired.
- net-status start: `wifi_enabled=off associated=no validated=no`. reverse --list start: empty (exit 0). No wifi window.
- Front-picker sweep start: com.android.documentsui pid 19998 (no com.google.android.documentsui pid); 0 Backs. End: pid 19998, 0 Backs (oom_score_adj not read, only pid).
- Fixture push: `verdict=pass reason=pushed and verified by the device SHA-256`, exit 0 (fx-push\result.json); file shown in My Files as long-sealed.rtb 1.95 GB.
- Thermal gate (thermal.log; thermalservice prints two TYPE_CPU rows, both recorded): before push battery 32.2 C, CPU 33.6/35.0. After push and launch (10:51:42): battery 32.1 C, CPU 37.7/37.7 (gate not met). Screen off, 30 s steps: 10:52:36 battery 32.1 / CPU 37.7/33.3; 10:53:08 battery 32.1 / CPU 32.5/32.1 (gate <= 34.0 / <= 36.0 met). Woke, settled 10 s. End of run: battery 31.9 C.
- Wake at 10:53, `am start` My Files (task brought to front, Download list), `shell logcat -c` exit 0 immediately before the share (10:53:5x).

## Route and confirm texts (screenshots s03..s12)
- Long-press long-sealed.rtb (input swipe 400 1580 400 1580 1200, s04), Share at (750,2020), RisuTanium at (150,1900) tapped 10:54:03.380 (s05).
- Confirm 1 (s06_1, first seen by 10:54:09.7; YES tapped 10:54:47.645): "Restore long-sealed.rtb? All current data will be replaced."
- Password prompt (s07_4 at 10:55:05): "This backup is encrypted. Enter its password." Password field, "Show password" checkbox, Cancel / OK. Typed on the on-screen keyboard by key taps (no `input text`), shown in clear with Show password: `nr5-synthetic-password-2507` (s09, matches). OK tapped 10:56:14.673.
- Key derivation: card "Restoring a backup / Keep the screen on and this app in front until the restore finishes." with steps Save your current data first (done), Check contents, Copy files, label "Check contents" at 10:56:18.9 (s10_1, 4.2 s after OK). Older-backup confirm already on screen at 10:56:24.9 (s10_3). So OK to next screen <= 10.2 s (shots were 3 s apart; I did not look at s10_2, so the exact change time between 10:56:22.0 and 10:56:24.9 is unread).
- Time from Share tap (10:54:03.4) to first confirm: first confirm seen at 10:54:09.7 (shot s06_1, 6.3 s after the tap, earlier shot not taken).
- Confirm 2 (s10_3 .. s10_12, YES tapped 10:57:09.531): "Your current data was saved at 2026. 12. 22. (AM) 10:46:22, which is later than this backup (2026. 11. 1. (PM) 9:00:00). The backup came from the device "Synthetic PC". Restoring it replaces your current data with the older backup. The data you have now is kept in the list of earlier saved versions, where it ages out like any other. Continue?"
- After YES (10:57:09.5): s11_1 (10:57:14.6) card "Check contents", "Still working. Large files can take a while." 5 steps bar at step 1; s11_4 (10:57:27.0) "Loading... / Loading RisuTanium..." splash; s11_5 (10:57:30.9) and s12 library "Characters (1)", "Small 0", 2 chats (unchanged). No third confirm was ever on screen in any shot (s11_1..s11_5, s12).
- Logcat (app pid 25822): `10:57:25.938 TtsHost: page start`, `10:57:26.846 KeepAliveService: Instance gone`. No app-level error line surfaced in the pid-25822 lines (the WebView console is not in logcat on this release build); no crash (same pid 25822).

## F2 claims on the sealed restore (keepalive.txt, `shell logcat -d -s KeepAliveService`)
```
12-22 10:54:48.780 25822 25822 I KeepAliveService: Start accepted
12-22 10:57:26.846 25822 25822 I KeepAliveService: Instance gone
```
- `Restore line shown`: 0 occurrences. `Restore line ended`: 0 occurrences. `Page notice working`: 0.
- `Start accepted` at 10:54:48.780 (about 1 s after the first YES), `Instance gone` 10:57:26.846.
- `dumpsys power` nativeImport lock: read once at about 10:57:40 after the stop: no line (count 0). It was not sampled during the stop window (the samplers did not run; see below), so "held during copy" has no data.
- "progress unavailable": not searched in a copy phase (no copy ran).

## Key / password needles (host Select-String -SimpleMatch)
Sources: `shell logcat -d` taken once after the stop (logcat-after-fail.txt, 7053 lines, all buffers the guard allowed; the buffer began at the `logcat -c` before the share) and one `dumpsys notification` read after the stop (not at 50 percent: the restore never reached any percent; whole dump searched, count only, dump file deleted). No match line printed.

| needle | length | logcat count | dumpsys notification count |
|---|---|---|---|
| payloadKey hex, lowercase | 64 | 0 | 0 |
| payloadKey hex, uppercase | 64 | 0 | 0 |
| payloadKey base64 (standard) | 44 | 0 | 0 |
| payloadKey base64url (no padding) | 43 | 0 | 0 |
| first 16 hex chars, lowercase | 16 | 0 | 0 |
| first 16 hex chars, uppercase | 16 | 0 | 0 |
| password | 27 | 0 | 0 |

Scope caveat (observation only): the logcat covers the password entry, key-derivation window and the aborted restore only; it does not cover a copy phase or the 50 percent point, so these zeros do not speak to those.

## Rows NOT RUN (restore stopped before copy)
- Step 4 P1 (hidden >= 70 s) and P2 (screen off >= 60 s) during the copy: NOT RUN (no copy).
- Step 5 memory sampler every 15 s (TOTAL / Native Heap / Java Heap / Graphics rows, /proc/pid/status VmRSS and VmHWM) and the 6 s wake-lock sampler: scripts prepared (sampler.ps1, host side) but NOT started, because the stop was not predictable before the third confirm; no samples exist. The only wake-lock read is the one post-stop count 0.
- Step 6 copy-phase MiB/s sealed vs plain: NOT RUN (no `Restore line shown`/`ended`). Run 1 plain reference stays 6.31 MiB/s.
- Step 3 notification needle search "at 50 percent": done once after the stop instead, see table.
- Step 7 library check of the restored character: the library is unchanged from before this run (run 1's "Small 0"), no evidence the sealed restore wrote anything.

## End
- Fixture removed: `verdict=pass reason=removed /sdcard/Download/long-sealed.rtb` (fx-remove\result.json), `-AllowLarge` given.
- net-status end: `wifi_enabled=off associated=no validated=no`. reverse --list end: empty (exit 0). No wifi window opened.
- Helper `end` NOT run and lease NOT released (per brief). Last lease renew just before the end checks (granted).
- Phone left with the app in the foreground on the library (post-stop), screen on.

## Disclosures / incidents
- I issued `shell run-as io.github.yor42.risutanium ls files` once at the end (it is listed as a debug-build-only row form); the build is a release build: output `run-as: package not debuggable: io.github.yor42.risutanium`. No data touched. A pointless call, not a guard refusal.
- No guard refusals, no stray input. Taps only on the app, My Files and the Android share sheet. The keyboard keys were tapped by coordinates inside the app's password dialog (own app, Note 9 playground).
- The helper start did not pm clear, so the phone entered the run holding run 1's synthetic character, which is why confirm 2 (older backup) appeared; run 1's confirm 2 had the same text but with save time 10:39:07.
- Token never printed or written by me; the host scripts read it from nr5\tok-p1.txt (existing file) when renewing.
- Files in run folder: s01..s12 and variants, timeline.log, thermal.log, keepalive.txt, logcat-after-fail.txt, adb-commands.log, census-start.txt, reset-start-evidence.md, fx-push/, fx-remove/, g.ps1, shot.ps1, renew.ps1, sampler.ps1 (unused), keys.json.
