STATUS: V0-V3 RAN; V4 NOT RUN (brief: only if V1 failed; V1 did not fail)

# Run D result (#1932 memo leave-flush isolation), phone 2 (2ac80128013f7ece), scratch variant APK
Run folder: C:\Users\yor42\AppData\Local\Temp\risu-devphone2\runD ; guard log: adb-commands.log (same folder). Helpers: h.ps1, c.mjs (CDP client, port 6316).

## Summary (observations only)
- V0 negative control: typed text present in field before force-stop; after force-stop + relaunch the memo reopened EMPTY (0 / 2000). Control held.
- V1 HOME then force-stop: memo reopened with `memo-v-a1` (9 / 2000).
- V2 Back then HOME then force-stop: memo reopened with `memo-v-a2` (9 / 2000).
- V3 screen off (KEYCODE_SLEEP) then force-stop: memo reopened with `memo-v-a3` (9 / 2000).
- V4 not run (V1 did not fail).
- Deviation: characters used differ from the brief's "character 1..5" numbering; grid order is My order: N30, N300, N600, N600 Prose, R1, N10000. Used V0=C664 N30, V1=C664 N600 Prose (picked by mistake instead of N600), V2=C664 N300, V3=C664 N600. All different, each memo was empty at first open (verified before typing).
- CDP touch (Input.dispatchTouchEvent) shows page pointer logic, not OS touch delivery. Typing used Input.insertText after a CDP touch tap focus; the textarea was also already focused by the dialog on open. No `input text` used.

## Setup
- `adbg apk-readback --serial 2ac80128013f7ece --log ... --expect-sha256 1F9CF5DF...6AFC` -> `base_apk_sha256=1f9cf5dfe30a862598ced65619b6bcab6c3d00f001aaccdf4ee2b66bda8e6afc match=yes`, exit 0. (An earlier call with --expect-sha256 placed after `--` was refused, exit 2, usage error, my mistake; logged in adb-commands.log; no device effect.)
- net-status at start: `wifi_enabled=off associated=no validated=no`; also before every launch (4 relaunches) and at the end: same line each time.
- `reverse --list` at start: empty. `forward --list` showed one entry `29f3cde9193f7ece tcp:6270 ...` (phone 1's, not mine, not used). I created forward tcp:6316 per launch (pid-specific, removed before each relaunch) and removed it at the end. End: `reverse --list` empty; `forward --list` empty. No mock endpoint started, no reverse created.
- App was in a chat on start (screenshot s0.png: chat "C664 N30 chat"). Navigated: Back (CDP tap at 30,24, element svg in Back button) -> sidebar (s1.png) -> "All characters" icon (270,64) -> list view of 6 characters (s2.png) -> "Grid" (s3.png, grid, "My order") -> "Edit" -> tap tile (s4.png, "1 selected") -> hold 800 ms (s5.png long-press menu: Update from file, Memo, Change log, ...) -> "Memo" (s6.png: dialog "Memo: C664 N30", helper text, "0 / 2000", "Close"). Every CDP tap checked `document.elementFromPoint` against the intended element in the same read (output lines show ok:true); no mis-tap.

## V0 (control) character C664 N30
- Typed: `Input.insertText memo-v-c0`; insert end host 08:34:51.148 (page Date.now 1797204885931). Read value: `memo-v-c0`, counter `9 / 2000`, visibility visible. s7.png: textarea shows `memo-v-c0`, counter 9 / 2000, dialog open, keyboard up.
- Waited 5 s with dialog open and app in front; read again: value `memo-v-c0`, now 1797204891824, visible.
- `adbg ... -- shell am force-stop io.github.yor42.risutanium` exit 0, host 08:35:03.092.
- Relaunch (am start, exit 0; pid 28060), the app opened in the chat view (s8.png); reopened the memo for C664 N30 via the same path: textarea value `""`, title `Memo: C664 N30`, counter `0 / 2000`. s9.png: empty textarea with placeholder "Write a note about this character", 0 / 2000.
- Observation: text lost. The control held.

## V1 (HOME then force-stop) character C664 N600 Prose
- Dialog opened empty (`""`, 0 / 2000). Insert `memo-v-a1`; read back `memo-v-a1`, 9 / 2000 (page now 1797204957628); insert end host 08:36:02.700.
- Hide: ONE guard call `shell input keyevent KEYCODE_HOME` exit 0, returned host 08:36:07.512 (about 4.8 s after the insert end, which includes the readback). v1-home.png: launcher only (wallpaper, four dock icons).
- Waited 3 s (screenshot taken in that wait), `am force-stop` exit 0, host 08:36:13.936.
- Relaunch (pid 9366), reopened memo C664 N600 Prose: value `memo-v-a1`, counter `9 / 2000`. v1-reopen.png: dialog "Memo: C664 N600 Prose", textarea `memo-v-a1`, 9 / 2000.
- Observation: text present after force-stop.

## V2 (Back, then HOME, then force-stop) character C664 N300
- Opened empty. Insert `memo-v-a2`; read back `memo-v-a2`, 9 / 2000 (page now 1797205017999); insert end host 08:37:03.254.
- `shell input keyevent KEYCODE_BACK` (one call) exit 0, returned host 08:37:07.493. v2-back.png: app still in front; the on-screen keyboard was dismissed, the memo dialog is still open (moved to lower part of screen) with `memo-v-a2`, 9 / 2000. CDP read: title still `Memo: C664 N300`, value `memo-v-a2`, visibility visible. So Back only dismissed the keyboard; the dialog and page did not leave.
- Then `shell input keyevent KEYCODE_HOME` exit 0, returned host 08:37:13.235; v2-home.png: launcher only. Waited 3 s; `am force-stop` exit 0, host 08:37:19.447.
- Relaunch (pid 10067), reopened memo C664 N300: value `memo-v-a2`, 9 / 2000. v2-reopen.png: dialog "Memo: C664 N300", textarea `memo-v-a2`.
- Observation: text present after force-stop.

## V3 (screen off, then force-stop) character C664 N600
- Opened empty (title `Memo: C664 N600`). Insert `memo-v-a3`; read back `memo-v-a3`, 9 / 2000 (page now 1797205080227); insert end host 08:38:05.471.
- `shell input keyevent KEYCODE_SLEEP` (one call) exit 0, returned host 08:38:09.845. Waited 3 s (no screenshot while the screen was off). `am force-stop` exit 0, host 08:38:13.124. Then `KEYCODE_WAKEUP` exit 0; v3-wake.png: launcher only (screen on).
- Relaunch (pid 10769), reopened memo C664 N600: value `memo-v-a3`, 9 / 2000. v3-reopen.png: dialog "Memo: C664 N600", textarea `memo-v-a3`.
- Observation: text present after force-stop.

## V4
NOT RUN (only if V1 failed; V1 reopened with the text).

## End state
- Closed the memo dialog (Close) and left grid Edit mode (Done) after V3 reopen; no other state changed. Variant APK left installed; nothing installed or cleared; pm clear not used.
- `forward --remove tcp:6316` exit 0; `reverse --list` empty; `forward --list` empty; net-status `wifi_enabled=off associated=no validated=no`.
- Incidents: none. No input landed in another app (HOME/launcher screenshots show only the launcher). No guard refusals other than the one usage error noted under Setup. Lease never touched.

## Evidence files (all in the run folder)
s0.png (start chat), s1.png (sidebar), s2.png (list), s3.png (grid), s4.png (1 selected), s5.png (long-press menu), s6.png (memo dialog, empty), s7.png (V0 text typed), s8.png (V0 relaunch), s9.png (V0 reopened empty), v1-home.png, v1-reopen.png, v2-back.png, v2-home.png, v2-reopen.png, v3-wake.png, v3-reopen.png.
