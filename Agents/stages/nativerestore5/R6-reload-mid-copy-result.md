# nr5 run6 result (phone 1 29f3cde9193f7ece, lease nr5-p1, pinned DEBUG APK 0E65413A...B7A9, plain long.rtb, Page.reload mid native copy, F3 row D9)

STATUS: DONE (all steps ran). Observations only. Times are phone/host local (KST); UTC in log files = KST - 9 h.

## Setup
- `renew` granted; `net-status` start `wifi_enabled=off associated=no validated=no` (exit 0); `reverse --list` start empty (exit 0).
- Helper `start` (with --apk, --apk-sha256): exit 0, `"status": "ok"`, resetDone false, removedHelpers [], stranded [].
- Right after helper start: `shell pm clear io.github.yor42.risutanium` -> `Success` (exit 0, own call). `shell logcat -c` exit 0; `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0; pid 14760; `forward --no-rebind tcp:6271 localabstract:webview_devtools_remote_14760` exit 0; /json/version Android-Package io.github.yor42.risutanium.
- Fresh-state screens s01..s05: notice "No saved data was found, so RisuTanium created a new empty profile..." -> OK; English; Skip setup; empty library.
- Census A (before the share): `shell run-as io.github.yor42.risutanium ls assets` exit 0, 0 names (censusA-assets.txt, 0 bytes).
- Fixture: fixture-push.ps1 -AllowLarge -AllowLargeReason ... verdict=pass (device SHA-256 verified), fx-push\result.json.
- Collector (collector.mjs, copy of run4's, port 6271; auto-accepts any JS dialog) and rw.mjs (counter watch, reload trigger, sampler; same counter logic as run4 killwatch.mjs) run on the host.

## Restore start
- `shell logcat -c` exit 0; My Files opened (m01); long-press long.rtb (`input swipe 400 1480 400 1480 1200`, m02); Share `input tap 750 2020` (m03); RisuTanium `input tap 150 1900` at 12:05:48.
- Confirm 1 (r01): "Restore long.rtb? All current data will be replaced." YES 12:06:00.7. Then card "Restoring a backup" with step "Save your current data first" (r02, Cancel button shown at that point).
- Confirm 2 (r03, 12:06:14): "Your current data was saved at 2026. 12. 22. ?? 12:04:44, which is later than this backup (2026. 11. 1. ?? 9:00:00). The backup came from the device "Synthetic PC". Restoring it replaces your current data with the older backup. The data you have now is kept in the list of earlier saved versions, where it ages out like any other. Continue?" YES 12:06:20.0.
- Confirm 3 (r04, 12:06:32): "This backup holds 200000 files. From now, importing it on this phone may take about 15 minutes, or longer. This is an estimate based on a mid-range phone; yours may be faster or slower, and a low-end phone can be much slower. Keep the app open until it finishes. The import needs about 2.8 GB of free space on this phone. About 102.1 GB is free. A question may still appear at the end, after the files are copied. Your saved data is not replaced until the import has finished. Images and other files from the backup are copied in before that, and replace any stored file with the same name. Continue? Keep the screen on and this app in front until the restore finishes." Final YES 12:06:38.5.
- r05 (12:06:5x): card steps Check contents (done), Copy files (current), Load the backup; "Still working. Large files can take a while."; "This step can't be stopped midway"; no Cancel button.
- KeepAliveService: `12:06:01.208 Start accepted`; `12:07:17.246 Restore line shown` (about 39 s after the final YES... 12:06:38.5 -> 12:07:17.2 = 38.7 s; `Restore line shown` appeared once in the whole run, well inside the 3-minute limit). Counter first read at about 12:07 and climbed about 5.8 MiB/s.

## Reload (step 2)
- rw.log: `RELOAD flag written counter=704.1/1953.0` at 03:09:10.571Z (12:09:10.6). Collector: `Page.reload sent` 03:09:10.888Z (12:09:10.9); `frameNavigated parent=- http://tauri.localhost/` 03:09:11.364Z (12:09:11.4). No `dialog` event was logged by the collector (no beforeunload dialog opened; nothing accepted). No `Page.handleJavaScriptDialog` needed.
- Counter just before: 704.1/1953.0 (rw reading); screenshot w0000 (12:09, taken at the reload moment) still shows the old card "Restoring a backup" with 707.1 MiB / 1953.0 MiB; the page text read at the same sample was " Loading... Loading RisuTanium...".
- KeepAliveService after the reload: `12:09:11.226 Page notice working`; `12:09:13.776 Start accepted`. Process stayed pid 14760 (no restart of the process; nativeImport held throughout).

## Samples after the reload (steps 3-5)
All samples from rw.log (`SAMPLE` lines) and the w*.png screenshots; `nativeImport` = `dumpsys power` PARTIAL_WAKE_LOCK 'risutanium:nativeImport' (pid 14760) present in every sample t+0 .. t+210 s.
- t+0 (w0000): old card still on screen (707.1); text "Loading...".
- t+10 s (w0010, about 12:09:20.6): card heading "Finishing an interrupted restore" (with a yellow focus outline on the heading), "Keep the screen on and this app in front until the restore finishes.", one step "Copy files", counter "762.1 MiB / 1953.0 MiB" (page counter 765.3/1953.0), "Copy files", "This step can't be stopped midway". No Cancel or Stop button. Time reload -> first screenshot showing the reattach card: the first screenshot after the reload showing it is w0010 (<= 10 s; the t+0 screenshot was taken before the card changed; no screenshot between).
- Counter by sample (page text): t+10 765.3; t+20 823.5; t+30 880.8; t+40 935.2; t+50 994.8; t+60 1053.0; t+90 1232.2; t+120 1402.9; t+150 1573.9; t+180 1754.1; t+210 1922.8 (screenshot w0210: 1917.4 MiB / 1953.0 MiB, card still "Finishing an interrupted restore"). It kept rising without any tap (rate about 5.8-5.9 MiB/s, same as before the reload).
- No question or confirm appeared during the copy (page buttons list in every sample: Tasks, Set up your persona, Roleplay, Hybrid, Utility, Create character, Import character, RisuRealm, Agree and show, Discord, Website, Source and issues; no Yes/No/Cancel).
- Sample taken at t+240 s (start 03:13:10.6Z = 12:13:10.6): no counter; page text ends with "The backup restore was interrupted. Restore the same backup file again to finish. OK" (library home behind it: "Your first story starts here."; no "Characters" list). Same state at t+270 .. t+330 s and in z01 (12:15): bottom sheet "The backup restore was interrupted. Restore the same backup file again to finish." with an OK button (w0300.png, z01.png). No frameNavigated event after the copy ended (collector events: only the reload one); no "Loading... Opening storage" screen was captured (samples were 30 s apart).
- Between t+210 (counter 1922.8) and t+240 the copy ended: KeepAliveService `12:12:47.298 Restore line ended`, `12:12:57.364 Instance gone`. Counter 1953.0/1953.0 was never read.
- `dumpsys power` nativeImport lines: present t+0..t+210; samples from t+240 on list [none] ... (rw.log `nativeImport=[none]`); `dumpsys power` after tapping OK at 12:15: 0 lines.
- KeepAliveService full list (logcat -d -s KeepAliveService, w0300.keepalive.txt): Start accepted 12:06:01.208; Restore line shown 12:07:17.246; Page notice working 12:09:11.226; Start accepted 12:09:13.776; Restore line ended 12:12:47.298; Instance gone 12:12:57.364. `Restore line shown` logged once. `Restore line ended` fires 12:12:47.3 (3 min 36 s after the reload).
- Time from reload (12:09:10.9) to `Restore line ended`: 216.4 s. Time from `Restore line shown` to `ended`: 330.1 s (5 min 30 s) for 1953.0 MiB (about 5.9 MiB/s).
- Logcat 30 s after the reload (logcat-after-reload-30.txt, filtered chromium|Tauri|KeepAliveService|risutanium, 100 lines in 12:09:10..12:09:40): `Page notice working`, `Start accepted`, 27 Tauri plugin calls `path:getDataDir`; no chromium ERROR/Uncaught/FATAL lines matched; no crash, no error screen; the copy did not stop.

## After the end (step 4)
- What the page showed at the end: the interrupted-restore notice (above) over the empty library home. After tapping OK (`input tap 606 1992`, z02.png, 12:15): library home "Your first story starts here." / Create character / Import character, i.e. the pre-restore empty state; no "Characters" entry.
- Census E (`shell run-as io.github.yor42.risutanium ls assets`, 12:14:50-12:15:03, exit 0): 200000 names; `risu-write-*.tmp` count 0.
- Restore never reached "Load the backup" visibly; no restored character appeared.

## End
- Collector (pid 72740) and rw.mjs (finished by itself, `rw done` 03:14:42Z) stopped; both mine.
- Fixture removed: fixture-push.ps1 -Remove verdict=pass (removed /sdcard/Download/long.rtb).
- `forward --remove tcp:6271` exit 0. `forward --list` exit 0 printed one line not made by this run: `2ac80128013f7ece tcp:6310 localabstract:webview_devtools_remote_27349` (phone 2, not touched or used).
- `net-status` end: `wifi_enabled=off associated=no validated=no` (exit 0). `reverse --list` end: empty (exit 0). No Wi-Fi window opened.
- Helper `end` NOT run and lease NOT released (per brief); last renew granted just before the end checks (rw.mjs also renewed about every 60 s).
- Phone left with the debug app installed, 200000 asset files in `assets`, library empty.

## Disclosures
- No guard refusals; all exits 0. Taps only on the app, My Files and the share sheet. No stray input, no picker.
- The first screenshot at t+0 was taken at the reload moment and shows the old card; the reattach card is first seen at t+10 s.
- The restore ended without the "Load the backup" phase being observed; the end state is the notice text quoted above (one observation, not interpreted).
- Token never printed or written by me; host scripts read it from nr5\tok-p1.txt.
- Files: s01..s05, m01..m03, r01..r05, w0000..w0330 (png, .keepalive.txt), z01, z02, rw.log, rw.mjs, col.*.log, collector.mjs, censusA-assets.txt, censusE-assets.txt, logcat-after-reload-30.txt, logcat-after-reload-40.txt, logcat-final.txt, fx-push, fx-remove, adb-commands.log, census-start.txt, reset-start-evidence.md.
