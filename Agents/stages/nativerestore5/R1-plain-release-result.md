# nr5 run1 result (phone 1 29f3cde9193f7ece, lease nr5-p1, pinned APK 4DC845FE...DBB5, release measure build)

STATUS: RAN. Plain long.rtb restore via My Files > Share > RisuTanium, hidden and screen-off windows observed, copy completed, library shows restored character. Not run: Settings > Load Backup Locally picker look (NOT RUN), CDP rows (release build), end helper (see Disclosures).

## Setup
- First helper start: STOP, install -r exit 1: `INSTALL_FAILED_UPDATE_INCOMPATIBLE ... signatures do not match previously installed version`. Pinned APK SHA-256 matches; apksigner V3 signer cert SHA-256 69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf. After maintainer approval (relayed by coordinator): `uninstall io.github.yor42.risutanium` (one guard call) -> Success exit 0. Helper start re-run (after a second run, the first re-run stopped on a census mismatch because the start baseline was taken after the uninstall): second re-run `"status": "ok"`, census-start.txt / census-pre.txt in run folder. App fresh install, no data.
- net-status start: `wifi_enabled=off associated=no validated=no`. reverse --list start: empty (none created, none found). No wifi window.
- Front-picker sweep start: com.android.documentsui pid 19998 oom_score_adj 910 (com.google.android.documentsui: no pid), 0 Backs. End: pid 19998 oom 910, 0 Backs.
- Fixture push (fixture-push.ps1 ... -AllowLarge): `verdict=pass reason=pushed and verified by the device SHA-256`, exit 0 (fx-push\result.json). Fixture SHA-256 9ceec44d1ada6574190761977d48b8ad0357c663a42304e6e607a447d91a68df, 2,089,491,008 B (manifest.json).
- Thermal/battery: before push battery 30.2 C, CPU zone 32.8 C. After push and app launch (10:37): battery 30.4 C (304), CPU 37.4 C. Gate: screen off, 30 s steps: 10:37:52 battery 30.4 / CPU 37.4; 10:38:22 battery 30.4 / CPU 30.6 (gate <=34.0 / <=36.0 met). Woke 10:38:25ish, settled 10 s. thermal.log. End of run: battery 32.5 C, CPU 34.1 C. Phone on USB power, battery 100%.
- Settings picker route: NOT RUN (brief: known not to list the file).

## Route taken and confirm texts (screenshots s01..s22 in run folder)
- App: language dialog OK, English, Skip setup (s03-s05). My Files opened with `shell am start -n com.sec.android.app.myfiles/.external.ui.MainActivity` (task brought to front; showed Internal storage > Download), long-press long.rtb (s07), Share (s08), RisuTanium (s09).
- Logcat cleared with `shell logcat -c` just before the share tap.
- Confirm 1 (s09) 10:39:51 YES: "Restore long.rtb? All current data will be replaced."
- Confirm 2 (s10) 10:40:10 YES: "Your current data was saved at 2026. 12. 22. (AM) 10:39:07, which is later than this backup (2026. 11. 1. (PM) 9:00:00). The backup came from the device "Synthetic PC". Restoring it replaces your current data with the older backup. The data you have now is kept in the list of earlier saved versions, where it ages out like any other. Continue?"
- Card between (s11): "Restoring a backup / Keep the screen on and this app in front until the restore finishes." steps Save your current data first (done), Check contents, Copy files.
- Confirm 3 (s12) 10:40:48 YES (final YES): "This backup holds 200000 files. From now, importing it on this phone may take about 15 minutes, or longer. This is an estimate based on a mid-range phone; yours may be faster or slower, and a low-end phone can be much slower. Keep the app open until it finishes. The import needs about 2.8 GB of free space on this phone. About 102 GB is free. A question may still appear at the end, after the files are copied. Your saved data is not replaced until the import has finished. Images and other files from the backup are copied in before that, and replace any stored file with the same name. Continue? Keep the screen on and this app in front until the restore finishes."

## F2-1 Restore line shown / ended
Command: `g.ps1 shell logcat -d -s KeepAliveService` (keepalive.txt):
```
12-22 10:39:52.543 22914 22914 I KeepAliveService: Start accepted
12-22 10:41:08.556 22914 22914 I KeepAliveService: Restore line shown
12-22 10:41:30.276 22914 22914 I KeepAliveService: Page notice working
12-22 10:46:17.991 22914 22914 I KeepAliveService: Restore line ended
12-22 10:46:19.656 22914 22914 I KeepAliveService: Instance gone
```
Shown once, ended once. Shown to ended = 309.435 s.

## F2-2 wake lock risutanium:nativeImport
Sampler (dumpsys power, every ~2.3 s, sampler-power.log, 158 samples, 130 held).
- Not held in the 10 samples 10:40:45 .. 10:41:07 (before the line shown). First held: `10:41:09.304 PARTIAL_WAKE_LOCK 'risutanium:nativeImport' ACQ=-848ms (uid=10499 pid=22914 ...)`. Held in every sample through `10:46:18.342 ... ACQ=-5m9s891ms LONG`.
- Not held in every sample from 10:46:20.586 to 10:47:08 (18 samples). Final check after the end (`dumpsys power` filtered on nativeImport): no line.
- Screen off read (power-screenoff.txt, 10:43:34.7): `mWakefulness=Dozing`; `PARTIAL_WAKE_LOCK 'risutanium:nativeImport' ACQ=-2m26s517ms LONG`.

## F2-3 notification percent (shade card, Korean OS locale: "backup restoring: N%"; our card only; screenshots)
- 10:41:46 s16: 14% (app hidden)
- 10:42:17 s17: 25% (app hidden, screen about to be turned off)
- 10:43:51 s19: 56% (after wake, app hidden)
- In-app byte counter: 35.5 / 1953.0 MiB (s13, about 10:41:03), 182.9 MiB (s14, 10:41:29.6, just before HOME), 1153.1 MiB (s20, 10:43:57.2, after return).
- Percent rises monotonically in every sample taken. No "progress unavailable" lines: `Select-String 'progress unavailable'` over `shell logcat -d` saved to logcat-full.txt: count 0 (note: logcat buffer started with the `logcat -c` at 10:39).

## P1 hidden (app hidden, HOME)
- `shell input keyevent KEYCODE_HOME` at 10:41:30.362. Hidden until `shell am start -n io.github.yor42.risutanium/.MainActivity` at 10:43:53.463 (143 s; output "Activity not started, its current task has been brought to the front").
- Start of window: in-app 182.9 MiB at 10:41:29.6 (about 9.4%); shade 14% at 10:41:46. End: shade 56% at 10:43:51.7; in-app 1153.1 MiB at 10:43:57.2.
- Copy advanced in the window: yes (observed in all samples).
- Rate in window from counters: (1153.1 - 182.9) MiB / (10:43:57.178 - 10:41:29.560 = 147.6 s) = 6.57 MiB/s. From percent 14% at :46.6 to 56% at 10:43:51.65 (0.42 x 1953 MiB / 125.0 s) = 6.56 MiB/s (percent-based, approximate).
## P2 screen off (inside the hidden window)
- `KEYCODE_SLEEP` 10:42:17.417; `dumpsys power` read once at 10:43:34.743 while off: `mWakefulness=Dozing`, wake lock held (above); `KEYCODE_WAKEUP` 10:43:35.301 (off 77.9 s). The shade was closed by the sleep; reopened at 10:43:51.
- Progress before sleep: 25% (10:42:17). After wake: 56% (10:43:51.7); 1153.1 MiB (10:43:57.2).
- Copy advanced in the window: yes. Rate (percent-based): 31% x 1953 MiB / (10:43:51.654 - 10:42:17.376 = 94.3 s) = 6.42 MiB/s (includes 16 s after wake; approximate).

## Copy-phase MiB/s and RSS
- Copy-phase rate = 1953.0 MiB / 309.435 s = 6.31 MiB/s (line shown 10:41:08.556 to ended 10:46:17.991). Whole restore from the final YES (10:40:48) to library visible (s22 at 10:46:50): about 6 min.
- Memory: `dumpsys meminfo io.github.yor42.risutanium` every 15 s (sampler-mem.log). This Android build's output has no `TOTAL PSS` / `TOTAL RSS` summary lines and no RSS column, and my filter kept only the Native Heap / Java Heap / Graphics rows, so a per-sample TOTAL PSS was NOT captured. RSS: not available. One later single read (after the end, app idle): table row `TOTAL` Pss 259868 KB, Private Dirty 171972 KB, SwapPss 19866 KB.
- Copy-phase samples 10:41:08..10:46:18 (19 samples), KB, min / median / max:
  - Native Heap Pss Total (table row): 30934 / 43472 / 75517
  - Java Heap (App Summary): 5132 / 5316 / 5632
  - Native Heap (App Summary): 30684 / 43452 / 75216
  - Graphics (App Summary): 10185 / 89721 / 92914
  - Pre-copy sample 10:40:45: Native Heap 46104, Java 9944, Graphics 80280 KB.

## Result of the library
After the end: library shows "Characters (1)", one character "Small 0" (2 chats) (s22). Asset count not checked in UI.

## Disclosures / incidents
- Auto-mode classifier denied the first uninstall call; maintainer then approved it and it ran once (exit 0). See above.
- Brief's end step (end helper / release): not run. The role rules say never release the lease, and the coordinator said to keep lease nr5-p1. So census-end.txt does not exist and the reset was acknowledged by the start helper's second run only as far as the helper did. Lease still held; renewed by the sampler and by hand up to the last step.
- Samplers were run by one hidden pwsh script (sampler.ps1) which carried the token as a process argument; stopped after the run. Token is not written in any file.
- Free input taps only on the app and My Files (Note 9 playground): OK button of the data-notice dialog, English radio, Skip setup, long-press/Share in My Files, three YES. No picker taps. Other apps' notification cards (synthetic "DuckTest") appear in shade screenshots, not used.
- Fixture removed (fx-remove\result.json: removed /sdcard/Download/long.rtb). net-status end: `wifi_enabled=off associated=no validated=no`. reverse --list end: empty.
- Files: s01..s22.png, sampler-power.log, sampler-mem.log, timeline.log, thermal.log, power-screenoff.txt, keepalive.txt, logcat-full.txt, adb-commands.log, reset-start-evidence.md, census-start.txt, fx-push/, fx-remove/.
