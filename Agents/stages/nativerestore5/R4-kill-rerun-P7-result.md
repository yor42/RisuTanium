# nr5 run4 result (phone 1 29f3cde9193f7ece, lease nr5-p1, pinned DEBUG APK 0E65413A...B7A9, plain long.rtb, kill mid-copy, rerun, P7)

STATUS: DONE (all steps 0b-5 ran; step 6 partly, see End). Observations only, no interpretation. Times are phone/host local (KST), host clock equals phone clock within the logcat/screenshot readings.

## Setup
- `renew` granted. `net-status` start: `wifi_enabled=off associated=no validated=no` (exit 0). `reverse --list` start: empty (exit 0).
- Helper `start` (with --apk, --apk-sha256): exit 0, `"status": "ok"`, resetDone false, removedHelpers [], stranded []. Census files: census-start.txt, reset-start-evidence.md.
- Step 0b: `shell pm clear io.github.yor42.risutanium` -> `Success` (exit 0). Census right after the clear: `shell run-as io.github.yor42.risutanium ls` exit 0, empty output; `ls -l` -> `total 0`. (run-as works on this debug build, no exit 89.)
- `shell logcat -c` exit 0; `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0; `shell pidof` -> 9779; `forward --no-rebind tcp:6271 localabstract:webview_devtools_remote_9779` exit 0; `/json/version` Android-Package `io.github.yor42.risutanium`; `net-status` re-read: off/no/no.
- Fresh-state screens (s01..s04): start-up notice "No saved data was found, so RisuTanium created a new empty profile..." -> OK; English; Skip setup (taps on app only). Library empty ("Your first story starts here.").
- Census A (destination, before the restore), commands `shell run-as io.github.yor42.risutanium ls -l` and `... ls assets`:
  - app data root entries: app_textures, app_webview, assets, cache, database, derived, files, no_backup, shared_prefs, store2, store2-commit, store2-owner.
  - asset folder = `assets` (at the root). `ls assets` output: 0 names (exit 0). Count 0; sample of 5 names: none.
  - (also listed `store2` (one level below) and `derived`, `no_backup`, `database`: store2 held about 60 small files of the fresh profile; not content-read.)
- Fixture: `fixture-push.ps1 -AllowLarge ...` verdict=pass (device SHA-256 verified), fx-push\result.json.
- CDP collector (collector.mjs, port 6271) as in run3. Same deviation as run3: `window.__TAURI_INTERNALS__.invoke` cannot be wrapped, so the `native_rtb_restore_*` / `put_assets_batch_b64` command names are NOT visible. What was recorded: window.fetch wrapper and Network domain saw only `ipc:plugin:__TAURI_CHANNEL__|fetch` (col.calls.log 82 calls, col.net.log 92) plus asset/script loads; logcat `Tauri/Plugin` plugin commands in the rerun window: `path:getDataDir` x58, `fs:getFileDescriptor` x2. `put_assets|native_rtb_restore` text in logcat: 0. The question "any put_assets_batch_b64" is UNANSWERED.

## FIRST RUN (killed mid-copy)
Share route: `shell am start -n com.sec.android.app.myfiles/.external.ui.MainActivity`; `shell logcat -c`; `shell input swipe 400 1480 400 1480 1200` (long-press long.rtb); `input tap 750 2020` (Share); `input tap 150 1900` (RisuTanium) at 11:44:45.6 (m01..m03, r01..r05).
Confirm texts (all as screenshots r01, r03, r04):
1. "Restore long.rtb? All current data will be replaced." YES 11:44:56.7
2. "Your current data was saved at 2026. 12. 22. ?? 11:42:06, which is later than this backup (2026. 11. 1. ?? 9:00:00). The backup came from the device "Synthetic PC". Restoring it replaces your current data with the older backup. The data you have now is kept in the list of earlier saved versions, where it ages out like any other. Continue?" YES 11:45:28.9
3. "This backup holds 200000 files. From now, importing it on this phone may take about 15 minutes, or longer. This is an estimate based on a mid-range phone; yours may be faster or slower, and a low-end phone can be much slower. Keep the app open until it finishes. The import needs about 2.8 GB of free space on this phone. About 102.1 GB is free. A question may still appear at the end, after the files are copied. Your saved data is not replaced until the import has finished. Images and other files from the backup are copied in before that, and replace any stored file with the same name. Continue? Keep the screen on and this app in front until the restore finishes." YES 11:45:46.6
- Copy card (r05, 11:46:12): steps Check contents (done), Copy files (current), Load the backup; "Still working. Large files can take a while." ... "This step can't be stopped midway" (no Cancel).
- `logcat -d -s KeepAliveService` (first run, saved afterkill-keepalive.txt): `11:44:57.111 Start accepted`; `11:46:13.142 Restore line shown`. (No `Restore line ended`.)
- Kill trigger (killwatch.mjs reading only the "N MiB / 1953.0 MiB" text, killwatch.log): counter 905.8/1953.0 at 11:48:52.4 (TRIGGER). Counter at 871.3 (11:48:46.2), 879.8, 888.7, 897.5 (11:48:50.7).
- Census B, `shell run-as io.github.yor42.risutanium ls assets` at 11:48:52.4, took 6.4 s, guard exit=1 (listing raced the rename of a tmp file; output captured): 94188 names (host-side line count), `risu-write-*.tmp` count 1 (risu-write-e300175d8997461a.tmp). Files are 64-hex names.
- Counter read just before the kill: 945.1/1953.0 (11:48:58.8).
- Kill: `shell am force-stop io.github.yor42.risutanium` sent 11:48:59.86, guard exit 0 (kill.out empty). Time from first counter to kill: copy had run 11:46:13 (line shown) to 11:48:59.9 = 166.7 s.
- Immediately after (11:49:00): `dumpsys power` filtered for `nativeImport`: 0 lines (file afterkill-power-nativeImport.txt empty). `logcat -d -s KeepAliveService`: only the two lines above (Start accepted, Restore line shown).
- Census C (done late: command started 11:49:31.7 = about 32 s after the kill, not 10 s, because of tool latency; `shell pidof io.github.yor42.risutanium` exit 1 = process absent): `shell run-as io.github.yor42.risutanium ls -l assets` exit 0, finished 11:49:36.2: 97216 lines = 97215 entries (excluding the `total` line; `total 1166492`), `risu-write-*.tmp` count 4 (sizes 4538, 4096, 5034, 4096 B, mod time 11:48). Newest mtime 2026-12-22 11:48, oldest 2026-12-22 11:46 (ls -l shows minutes only).
- Launch: `shell am start -n io.github.yor42.risutanium/.MainActivity` 11:49:48.8 (exit 0); new pid 11794.
- First screen after the kill (k01, 11:49:53): the library home with "Your first story starts here." / Create character / Import character (same as the pre-restore empty profile). No onboarding screen, no notice, no card about an interrupted restore, no Characters list. Library empty (pre-restore state).
- Census D (command started 11:50:49.5 = 61 s after launch, finished 11:50:54.8): `ls -l assets` exit 0: 97212 lines = 97211 entries, `risu-write-*.tmp` count 0 (the 4 tmps from C are gone), newest mtime 11:48, oldest 11:46. Entry count change C -> D: 97215 -> 97211 (difference 4 = the 4 tmps). Screen at k02 (11:50): same empty library home. `logcat -d -s KeepAliveService` after the relaunch: still only the first-run two lines.
- The DevTools forward pointed at the dead pid: `forward --remove tcp:6271` exit 0, then `forward --no-rebind tcp:6271 localabstract:webview_devtools_remote_11794` exit 0, `/json/version` package ok, `net-status` off/no/no; collector reattached to target 75517F26... at 02:50:01Z.

## RERUN (same share route, same fixture)
`shell logcat -c` at about 11:51; long-press, Share, RisuTanium tap 11:51:31.0 (n01, n02, q01..q04).
Confirm texts:
1. "Restore long.rtb? All current data will be replaced." (same as first run). YES 11:51:39.8
2. Older-backup text: identical to first run (saved at 2026. 12. 22. ?? 11:42:06; backup 2026. 11. 1. ?? 9:00:00; device "Synthetic PC"). YES 11:52:05.8
3. Large-backup text, DIFFERENT from the first run: "This backup holds 102789 files. Because of the number of files, importing it on this phone may take a long time. Keep the app open until it finishes. The import needs about 1.7 GB of free space on this phone. About 101.3 GB is free. A question may still appear at the end, after the files are copied. Your saved data is not replaced until the import has finished. Images and other files from the backup are copied in before that, and replace any stored file with the same name. Continue? Keep the screen on and this app in front until the restore finishes." (first run: 200000 files, "about 15 minutes, or longer", 2.8 GB). Final YES 11:52:28.0.
- `logcat -d -s KeepAliveService` (rerun, after logcat -c): `11:51:39.999 Start accepted`; `11:52:56.015 Restore line shown`; `11:55:45.091 Restore line ended`; `11:55:51.950 Instance gone`.
- Copy card in-app counter: total shown "/ 1003.7 MiB" (first run showed "/ 1953.0 MiB"). Counter started from 0 (first reading 8.1 MiB at 11:52:43.4) toward 1003.7; it did not skip ahead. Counter at about 30 s steps (killwatch.log reads every 1.5 s): 11:52:43 8.1; 11:53:13 173.6; 11:53:43 338.4; 11:54:13 506.3; 11:54:44 671.0; 11:55:14 835.2; 11:55:44 999.8; 11:55:45.8 1003.7/1003.7 (last reading), then the page navigated.
- `dumpsys power` mid-rerun (11:53:5x): `PARTIAL_WAKE_LOCK 'risutanium:nativeImport' ACQ=-1m5s LONG (uid=10500 pid=11794 ...)` present. After the end (11:56): 0 `nativeImport` lines.
- Times: final YES 11:52:28.0; Restore line shown 11:52:56.0; ended 11:55:45.1 (shown to ended 169.1 s); YES to ended 197.1 s; rerun wall time from share tap 11:51:31 to the end 11:55:45 = 254 s. Shown-to-ended rate 1003.7 MiB / 169.1 s = 5.94 MiB/s. (The brief's earlier-build figure: 297 s copy for the whole file at about 6.6 MiB/s; this run's first run covered 11:46:13 to the kill 11:48:59.9, counter 945.1 of 1953.0, about 5.7 MiB/s.)
- End of copy: collector `frameNavigated http://tauri.localhost/` at 02:55:50.286Z (11:55:50.3); screen e01 (11:55:52) "Loading... Opening storage 1/7"; col.log.log 2 `[error/network] net::ERR_INTERNET_DISCONNECTED` at 11:55:54.
- Library after the end (e02, 11:56:15): "Characters (1)", character "Small 0" with 2 chats, "1 character", Trash 0, token activity empty.
- Census E (`shell run-as io.github.yor42.risutanium ls assets`, 11:56:2x, exit 0): 200000 names, `risu-write-*.tmp` 0. All 97211 names of census D present in E (0 missing).
- CDP command names seen on the rerun: see Setup (only `plugin:__TAURI_CHANNEL__|fetch` ipc calls and logcat plugin commands `path:getDataDir` x58, `fs:getFileDescriptor` x2); `native_rtb_restore_*` and `put_assets_batch_b64` not observable.

## End
- Collector and killwatch node processes stopped (2 pids, mine).
- Fixture removed: `fixture-push.ps1 -Remove -AllowLarge ...` verdict=pass (removed /sdcard/Download/long.rtb), fx-remove\result.json.
- `forward --remove tcp:6271` exit 0; `forward --list` empty (exit 0).
- `net-status` end: `wifi_enabled=off associated=no validated=no` (exit 0). `reverse --list` end: empty (exit 0). No Wi-Fi window opened.
- `shell pm list packages -3` read once at the end (23 packages; includes io.github.yor42.risutanium and io.github.yor42.tbdriver, no `dev.risu.*`).
- Helper `end` NOT run and lease NOT released: the brief's step 0 said not to, step 6 said to; I followed step 0 and the role rule (orchestrator releases). Last lease renew granted just before the end checks.
- Phone left with the debug app installed, showing the library, restored data present (Small 0).

## Disclosures
- No guard refusals, no stray input (taps only on the app, My Files, the share sheet; no picker). One guard exit 1 (census B `ls assets`, raced a tmp rename; output still captured). The first interrupt census C ran 32 s after the kill rather than 10 s; census D 61 s after launch as briefed.
- Token never printed or written by me; host scripts read it from nr5\tok-p1.txt.
- Files: s01..s04b, m01..m03, r01..r05, k01, k02, n01, n02, q01..q04, e01, e02 (png), censusA-assets.txt (empty), censusB-assets.txt, censusC-assets-l.txt, censusD-assets-l.txt, censusE-assets.txt, killwatch.log, afterkill-*.txt, rerun.logcat.txt, col.*.log, g.ps1, shot.ps1, renew.ps1, collector.mjs, killwatch.mjs, adb-commands.log, census-start.txt, reset-start-evidence.md, fx-push, fx-remove.
