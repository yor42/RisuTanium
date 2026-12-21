# Run D2 result (phone 29f3cde9193f7ece, lease rs3-e, pinned APK sha256 A372CE5B...601EF5)

STATUS: native restore RAN via Route 2 variant (My Files > Share > RisuTanium). F2-1..F2-4, F3-b, F3-c observed. F3-a partial (no CDP). F3-d NOT RUN. Route 1 (picker) failed: long.rtb never listed.

## Setup
- Helper start with --apk: status ok (APK already installed, signer fine; no INSTALL_FAILED). Census start/end: equal. net-status start/end: wifi_enabled=off associated=no validated=no. reverse --list start/end: empty (none created). wifi-window none.
- long.rtb reuse check: fixture-push.ps1 (no transfer) printed "skipped: the device already holds the same SHA-256" (9CEEC44D...68DF, 2,089,491,008 B). Removed at end: "removed /sdcard/Download/long.rtb" (fx-remove\result.json).
- Front-picker sweep start: DocumentsUI pid 19998 oom_score_adj 900 (0 Backs). End: pid 19998 oom 910 (0 Backs; the Backs used to close pickers during the run: 2).
- App was fresh (onboarding): English selected, Skip setup, menu > Settings > Backup & Files > Load Backup Locally, YES on "Restore from a backup?" and "Continue with the restore?" (screenshots s01..s10).

## Route 1 (picker)
- Picker opened on DocumentsUI Recent (Korean UI). long.rtb NOT in the list (s10, top rows local-20261211 (1).bin, local-20261211.bin, seed603i.bin...).
- Command: `shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/long.rtb` -> "Broadcast completed: result=0" exit 0. After 20 s the picker (reopened) still did not list it (s12). No pick/tap issued (PICK-LOCK rule), no pre-seed attempted. 1 Back each time.

## Route 2 (My Files), what the phone offers
- `shell am start -a android.intent.action.MAIN -n com.sec.android.app.myfiles/.presentation.memorycheck.MemoryCheckActivity` -> "Error type 3 ... does not exist" (guard passed it, class wrong). Second: `shell am start -n com.sec.android.app.myfiles/.external.ui.MainActivity` -> started My Files (s13).
- My Files > Downloads category: "no downloaded files" (s14). Internal storage > Download folder lists long.rtb 1.95 GB (s16).
- Tap long.rtb (open): dialog "Search in Play Store: no app can open this file type" (s17). No RisuTanium offered for open.
- Long-press long.rtb > Share (s18, s19): share sheet offers RisuTanium. Tapped it. Logcat: `ActivityTaskManager: START u0 {act=android.intent.action.SEND typ=application/octet-stream ... cmp=io.github.yor42.risutanium/.MainActivity clip={application/octet-stream U:content://media/external/file/1614 ...` at 08:07:00.576.
- App showed confirm "Restore long.rtb? All current data will be replaced." (s20), YES at 08:07:08. Then "Restoring a backup" card, "Save your current data first", "Check contents" (s21..s23), older-backup confirm "Your current data was saved at 2026.12.22 8:03:24, which is later than this backup (2026.11.1 9:00:00)... from the device Synthetic PC... Continue?" (s22) YES at 08:07:35; large-backup confirm "This backup holds 200000 files ... about 15 minutes ... needs about 2.8 GB ... About 102 GB is free ... Keep the screen on and this app in front until the restore finishes" (s24) YES at 08:08:15.
- Interpretation (kept apart): this is a content-URI share-in (SEND), not the Settings picker, so F3-a "native route from the Settings picker" is not exactly the route taken. Whether the shared-in restore uses the same native copy as the picker route is not shown by this run, but the wake lock and notification appeared, so a native copy ran.

## Timeline of the one restore (host clock = device clock to ~1 s)
- 08:07:00.576 SEND intent into MainActivity (logcat).
- 08:08:20 UI step "Copy files" (s25). 08:08:40 wake lock acquired (dumpsys ACQ).
- 08:13:39 copy ended. Copy phase ~5 min (Restore line shown 08:08:42 to ended 08:13:39 = 297 s). Whole restore from final YES (08:08:15) to library visible (s34, 08:14): ~5 min 45 s.

## F2-1 Restore line shown / ended: PASS (observed)
Command: `shell logcat -d -s KeepAliveService` (also unfiltered `logcat -d` to logcat-2.txt, grep KeepAliveService). Lines verbatim:
```
12-22 08:07:11.054 30519 30519 I KeepAliveService: Start accepted
12-22 08:08:42.087 30519 30519 I KeepAliveService: Restore line shown
12-22 08:09:19.578 30519 30519 I KeepAliveService: Page notice working
12-22 08:13:39.293 30519 30519 I KeepAliveService: Restore line ended
12-22 08:13:41.975 30519 30519 I KeepAliveService: Instance gone
```
"Restore line shown" appears once, "Restore line ended" once, at the end. (Extra lines "Start accepted", "Page notice working", "Instance gone" noted; earlier 07:48-07:52 lines are from pid 18564, a previous run.)

## F2-2 wake lock risutanium:nativeImport: PASS (observed)
Command: `shell dumpsys power` (grep nativeImport), host sampler every ~6 s (sampler.log, 77 samples, 47 held).
- Before copy (samples 08:06:22 .. 08:08:41): NONE (also at 08:07:11 after Start accepted).
- First held: `08:08:46.690 PARTIAL_WAKE_LOCK 'risutanium:nativeImport' ACQ=-6s0ms (uid=10497 pid=30519 ...)`. Held in every sample through `08:13:39.822 ... ACQ=-4m59s306ms LONG` (also while screen Dozing, 08:12:03).
- After the end: `08:13:53.860 power: NONE`, and NONE at 08:14:13 and 08:14:19 (last samples). Also the `[PWL]` lines in logcat show the lock every 5-20 s from 08:10:58 to 08:11:48 (acquired for ~2-3 min then).

## F2-3 notification percent: PASS (observed)
Our card only (shade screenshots, Korean OS locale: "백업 복원 중: N%" = "Restoring backup: N%"; the title is localized, not literally English). dumpsys notification does not print the title (extras hidden), so screenshots were used.
- 08:09:07 s27: 12% (first sight, progress bar small)
- 08:09:25 s28: 18% (app hidden)
- 08:10:48 s29: 45% (app hidden)
- 08:12:09 s30: 72% (screen had been off)
- In-app card at 08:12:22: 1515.6 MiB / 1953.0 MiB; 08:12:32: 1578.0; 08:13:30: 1918.4 / 1953.0.
Percent rises monotonically. No Cancel/Stop observed on the shade card (not part of this row).

## F2-4 'Native restore progress unavailable': PASS (observed absence)
Command: Select-String over full `logcat -d` (logcat-2.txt, 10,174,583 bytes, buffer from ~07:48) for 'progress unavailable': 0 matches.

## F3-a native route + put_assets_batch_b64: INCONCLUSIVE
- No CDP possible: the guard form list has no `forward`, the build is a release build; no console output. Logcat has no chromium console lines for pid 30519 and no driver counts/codes line and no 'put_assets_batch' string (grep 0 matches, but a release app logs no console, so absence is not evidence of no calls).
- Observable native signals: KeepAliveService "Restore line shown/ended", wake lock risutanium:nativeImport, native notification percent, UI "1953.0 MiB" byte counter. Route taken was the share-in (SEND) route, not the Settings picker (see above). Could not observe: driver log line with counts and codes, put_assets_batch_b64 calls.

## F3-b hidden > 70 s: PASS (observed)
Commands: `shell input keyevent KEYCODE_HOME` at 08:09:18.5; app stayed hidden (home screen / shade) until 08:12:20 am start (~3 min). Percent 18% (08:09:25) -> 45% (08:10:48), 83 s apart, both with app hidden. KeepAliveService logged "Page notice working" at 08:09:19.578 (1 s after HOME). Return: `shell am start -n io.github.yor42.risutanium/.MainActivity` -> "Activity not started, its current task has been brought to the front"; card at 1515.6 MiB (s31) rising to the end. Finish: Restore line ended 08:13:39; library shows 1 character "Small 0" (2 chats), "Characters (1)" (s34). Count of files not visible in UI; the fixture has 200,000 stored assets, library count/asset count after commit not checked.

## F3-c screen off >= 60 s: PASS (observed)
`shell input keyevent KEYCODE_SLEEP` at 08:10:57; at 08:12:03 `dumpsys power`: mWakefulness=Dozing and wake lock held (ACQ=-3m22s). `KEYCODE_WAKEUP` at 08:12:03 (66 s off). Shade 08:12:09: 72% (was 45% at 08:10:48). Copy continued and finished 08:13:39 (s31..s34). Note b and c shared the one restore.

## F3-d reload mid-copy: NOT RUN
No CDP (no `forward` in the guard form list; release build), so no Page.reload; no other allowed reload route used. The reattach card was not observed.

## F3-e opened-file route: PARTIAL
Open (VIEW) from My Files: "no app can open this file type". Share (SEND) works and starts the restore (above). Guard-allowed `am start -a VIEW` was not attempted. The manifest in the rowsweep3 worktree lists VIEW with content scheme and mimeType octet-stream/zip; My Files evidently sent something that does not match.

## Pilot copy duration
Pilot was not run (long copy window measured instead): copy phase 297 s for 1953 MiB (long.rtb).

## Incidents / disclosures
- Two guard-passed `am start` for My Files: first with a wrong class name (Error type 3, no side effect).
- Other apps' notification cards (synthetic "DuckTest"/"synthetic" messages, system cards) are visible in shade screenshots s27..s30; not read or used.
- Tap input in My Files and in the app, plus swipe for shade, were free input (Note 9 playground); no taps on any picker control.
- Token written nowhere; sampler.ps1 takes it as parameter (the process command line carried it for the run).
- End helper ran: status ok, baseline equal, released, needsReset false. Phone left with the restored synthetic library ("Small 0") in the pinned measure build; long.rtb removed; pilot.rtb never pushed.
- Files: s01..s34.png, logcat-1.txt, logcat-2.txt, sampler.log, sampler.ps1, g.ps1, shot.ps1, adb-commands.log, census-start/end.txt, fx-check/, fx-remove/ in the run folder.
