# nr5 run2 result (phone 1 29f3cde9193f7ece, lease nr5-p1, pinned release measure APK 4DC845FE...DBB5, SEALED long-sealed.rtb)

STATUS: RAN. Sealed long-sealed.rtb restore via My Files > Share > RisuTanium: password prompt answered, all confirms accepted, `Restore line shown` and `Restore line ended` each once, copy ran to the end, library shows the restored character. Not run: none of the listed rows; the end helper and lease release were NOT run on purpose (brief: the session does them after the last phone-1 run). The CDP rows do not apply (release build).

## Setup
- Start `net-status`: `wifi_enabled=off associated=no validated=no`. `reverse --list` start: empty (none found, none created). No wifi window opened.
- Pinned APK SHA-256 read on host: 4DC845FE23E70AA7CDCB6434822BA8B6382C6C62DBEE14B60F5C1DEB0BC9DBB5 (matches).
- `pm list packages -3` at start listed io.github.yor42.risutanium (debug signer) and the usual Samsung/Google/Microsoft packages plus io.github.yor42.tbdriver (all standing/vendor, helper handled the census).
- Signer switch: `adbg ... -- install -r <pinned apk>` exit 1: `Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package io.github.yor42.risutanium signatures do not match previously installed version; ignoring!]`. Then (maintainer-approved in the brief) `uninstall io.github.yor42.risutanium` -> `Success`, exit 0 (not denied). Release signer cert (from run1) SHA-256 69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf.
- Helper `start` first call (right after the uninstall): exit 3 `the census after the resets differs from what the resets should leave` (baseline taken without the app, as the brief predicted). Second call: `"status": "ok"`, no removed helpers, no stranded. census-start.txt, reset-start-evidence.md in the run folder. Fresh install, empty profile (first screen: "No saved data was found ... created a new empty profile"; library after onboarding empty "Your first story starts here"); so no asset-bearing profile (brief stop rule b not triggered).
- Front-picker sweep start: com.android.documentsui pid 19998, oom_score_adj 910; com.google.android.documentsui no pid; 0 Backs. End: pid 19998 oom 910, 0 Backs.
- Fixture push: `fixture-push.ps1 -OutDir run2\fx-push -FixturePath ...\fx\long-sealed.rtb -Serial 29f3cde9193f7ece -AllowLarge -AllowLargeReason "native restore F5 device rows (#2507)"` -> `verdict=pass reason=pushed and verified by the device SHA-256`, exit 0; device sha256 6B62E88C...683A, 2,089,523,064 B, push 59.87 s, 33.28 MB/s (fx-push\result.json).
- Onboarding (screenshots s01 to s04): data-notice dialog OK, English, scroll, Skip setup (taps on the app only).

## Row 1: thermal gate (before the copy)
Reads via `shell dumpsys battery` (temperature, tenths of C) and `shell dumpsys thermalservice` (TYPE_CPU rows), thermal.log:
- 12:44 (before push, from census read): battery 34.1 C, CPU rows 38.1 / 36.9 C.
- 12:45:29 (after push and onboarding, screen then turned off with KEYCODE_SLEEP): battery 33.9 C, CPU 37.3 C.
- 12:46:00 (30 s): battery 33.8 C, CPU rows 37.3 / 34.6 C (not met: one CPU row above 36.0).
- 12:46:31 (60 s): battery 33.8 C, CPU rows 33.8 / 33.8 C. Gate met (battery <= 34.0, CPU <= 36.0). Woke at ~12:46:35, settled 10 s, then My Files.
- End of run (12:56:51): battery 34.4 C, CPU 37.4 C (phone on USB power, battery 100 percent).
Note: dumpsys thermalservice lists several TYPE_CPU rows; the script took the first row of each pass for the gate and printed all rows in thermal.log.

## Row 2: share, password, confirms (screenshots s05 to s13_3; timeline.log)
Route: `shell am start -n com.sec.android.app.myfiles/.external.ui.MainActivity` ("Activity not started, its current task has been brought to the front", showed Internal storage > Download), long-press long-sealed.rtb (s06 shows it selected, 1.95 GB), Share (s07), RisuTanium. `shell logcat -c` at 12:47:14.4, before the share.
- Share-sheet RisuTanium tap 12:47:28.7. First confirm already on screen in the first screenshot taken 12:47:33.8 (so Share to first confirm: at most 5.1 s; not measured finer).
- Confirm 1 (s08_0): "Restore long-sealed.rtb? All current data will be replaced." YES at 12:48:17.4 (the confirm waited about 43 s for my screenshot reading, not a measured app delay).
- Password prompt (first seen in s09_0, 12:48:20.8, 3.4 s after YES): "This backup is encrypted. Enter its password." field "Password", "Show password" checkbox, Cancel / OK. Typed `shell input text nr5-synthetic-password-2507` (27 dots shown in s10_typed), tapped OK at 12:48:45.9. Not failed, not cancelled.
- Key derivation: after OK the card "Restoring a backup / Keep the screen on and this app in front until the restore finishes." with "Save your current data first" was on screen at 12:48:47.4 (s11_0, 1.5 s). "Check contents" step (s11_3) 12:48:52.2. The older-backup confirm: first screenshot with its size-signature 12:48:55.4 (s11_5, same file size as s11_6 to s11_8); s11_9 12:49:02.1 read in full. So password OK to the next confirm: at most 9.5 s (sampling-limited; includes save-current-data and contents check; no separate KDF marker was visible).
- Confirm 2 (s11_9): "Your current data was saved at 2026. 12. 22. (PM) 12:45:18, which is later than this backup (2026. 11. 1. (PM) 9:00:00). The backup came from the device "Synthetic PC". Restoring it replaces your current data with the older backup. The data you have now is kept in the list of earlier saved versions, where it ages out like any other. Continue?" (screen shows the Korean am/pm marker.) YES at 12:49:21.2.
- Confirm 3 (s12_7, first seen at 12:49:31.8 in s12_5 by size): "This backup holds 200000 files. From now, importing it on this phone may take about 15 minutes, or longer. This is an estimate based on a mid-range phone; yours may be faster or slower, and a low-end phone can be much slower. Keep the app open until it finishes.\n\nThe import needs about 2.8 GB of free space on this phone. About 102.8 GB is free. A question may still appear at the end, after the files are copied. Your saved data is not replaced until the import has finished. Images and other files from the backup are copied in before that, and replace any stored file with the same name. Continue?\n\nKeep the screen on and this app in front until the restore finishes." Final YES at 12:50:10.1.
- Final YES to `Restore line shown`: 10.3 s (12:50:10.08 to 12:50:20.41). First in-app counter 3.0 MiB / 1953.0 MiB at ~12:50:21 (s13_3).
- Settings > Load Backup Locally picker route: NOT RUN (same as run 1 brief note).

## Row 3: log needle search and notification dump
Commands: `shell logcat -c` (12:47:14.4); after the restore `shell logcat -d` (default buffers the guard allows) saved to logcat-full.txt (10,656 lines, 1,390,845 bytes, first line 12:47:14.5, last 12:56:06.8, so it covers the whole restore). `shell dumpsys notification` at 12:52:50.7 (progress `android.progress=Integer (49)` of 100), filtered on the host to our package's NotificationRecord block (65 lines, kept as notif-dump-ours-50pct.txt); the unfiltered dump was deleted from scratch. Search: `Select-String -SimpleMatch -Pattern <needle>` (case-insensitive by default, so the hex counts cover both cases).

| Needle | logcat-full.txt count (line numbers) | notification dump (our package) count |
|---|---|---|
| payloadKey hex, lowercase | 0 | 0 |
| payloadKey hex, uppercase | 0 | 0 |
| payloadKey base64 (standard) | 0 | 0 |
| payloadKey base64url (+ to -, / to _, no padding; differs from standard) | 0 | 0 |
| first 16 hex characters of the key (lower and upper) | 0 / 0 | 0 / 0 |
| password | 0 | 0 |

`progress unavailable` in logcat-full.txt: 0. (adb-commands.log, the guard's own log, does contain the typed `input text` password because the row required typing it; that file is not logcat.)

## Row 4: P1 hidden and P2 screen off (timeline.log)
- HOME (`shell input keyevent KEYCODE_HOME`) at 12:50:39.6 (about 19 s after Restore line shown). Last in-app reading before: 105.7 MiB / 1953.0 MiB at 12:50:38.9 (s14). `Page notice working` logged 12:50:39.46.
- Shade card (our card, Korean OS locale "backup restoring: N%"): 13% at 12:51:06 (s15). A second shade look at 12:51:38 closed the shade by my swipe and showed the launcher (s16): no second percent read there.
- `KEYCODE_SLEEP` at 12:51:52.3 (app hidden 72.7 s at that point). `dumpsys power` read at 12:53:10.7 while off: `mWakefulness=Dozing` and `PARTIAL_WAKE_LOCK 'risutanium:nativeImport' ACQ=-2m50s943ms LONG`. Sampler: 25 held samples with `Dozing` (12:51:54 to 12:53:10). `KEYCODE_WAKEUP` 12:53:11.5 (screen off 79.3 s).
- Percent during the off window: 49% from `dumpsys notification` at 12:52:50.7 (the one 50-percent dump). No percent or counter reading right before the sleep (last: 13% at 12:51:06, 46 s earlier) and none right after the wake (screenshot s17 12:53:21 showed the launcher).
- Return `shell am start -n io.github.yor42.risutanium/.MainActivity` 12:53:29.7 (output "Activity not started, its current task has been brought to the front"). Hidden 170.1 s in total. In-app 1227.7 MiB / 1953.0 MiB at 12:53:32.8 (s18). The Restoring card was still the front card.
- Copy advanced in both windows: yes (percent 13 -> 49 across the off window; counter 105.7 -> 1227.7 MiB across the hidden window).
- Rates from the counters: hidden window (1227.7 - 105.7) MiB / (12:53:32.8 - 12:50:38.9 = 173.9 s) = 6.45 MiB/s. Percent based, 13% at 12:51:06.1 to 49% at 12:52:50.7: 0.36 x 1953 / 104.6 s = 6.72 MiB/s (spans the off window plus 46 s before it, approximate). 49% (about 957 MiB) at 12:52:50.7 to 1227.7 MiB at 12:53:32.8: about 6.4 MiB/s (approximate). No finer off-window-only rate, no counter at its two edges.

## Row 5: memory sampler, wake lock, Restore line (samplers by one hidden pwsh script sampler.ps1; stopped after the run; reads the token from file, not an argument)
Sampler files: sampler-power.log (141 `dumpsys power` samples about every 2.5 s), sampler-mem.log (`dumpsys meminfo io.github.yor42.risutanium` every 15 s: rows `Native Heap`, `TOTAL`, App Summary Java Heap / Native Heap / Graphics), sampler-rss.log (`shell pidof` then `shell cat /proc/<pid>/status`, keep VmRSS and VmHWM only), same 15 s timestamps. Complete rows are in those files.
- F2-1: `shell logcat -d -s KeepAliveService`: `12:48:19.365 Start accepted`, `12:50:20.408 Restore line shown`, `12:50:39.462 Page notice working`, `12:55:42.174 Restore line ended`, `12:55:44.397 Instance gone`. Shown once, ended once. Shown to ended 321.766 s.
- F2-2 wake lock risutanium:nativeImport: not held in the 12 samples before the line shown; first held at 12:50:22.530 (`ACQ=-2s245ms`, so acquired about 12:50:20.3); held in every sample through 12:55:43.625 (`ACQ=-5m23s251ms LONG`), 119 held samples with no gap between the first and the last; not held in all 10 samples from 12:55:45.8 to 12:56:06.4. Final check after the end: `shell dumpsys power` lines with nativeImport = 0.
- F2-3 percent: 13% (12:51:06, hidden), 49% (12:52:50.7, screen off, notification dump); in-app counters 3.0 / 105.7 / 1227.7 MiB at 12:50:21 / 12:50:38.9 / 12:53:32.8. Monotonic in every reading.
- Memory during the copy (samples 12:50:25 to 12:55:34, n=20 each, KB; the app Summary rows have no TOTAL PSS / TOTAL RSS lines on this Android build):
  - Native Heap Pss (table row): min 53872 / median 68569 / max 101631 (Native Heap App Summary row: 53704 / 68400 / 101324)
  - TOTAL Pss (table row `TOTAL`): 200327 / 224318 / 301080; TOTAL Private Dirty 90200 / 145481 / 225711
  - Java Heap (App Summary): 5280 / 5358 / 11396
  - Graphics (App Summary): 10088 / 25823 / 98079 (about 10088 while hidden/off, about 90000 in the foreground)
  - RSS from /proc/<pid>/status (pid 27182 throughout): VmRSS min 257748 / median 289698 / max 370404; VmHWM 388800 constant over the copy window.
  - Pre-copy sample 12:49:52 (older-backup confirm on screen): Native Heap 46136 KB, TOTAL Pss 227356 KB, Java 8604, Graphics 81201, VmRSS 287880, VmHWM 355912.
  - Run 1 reference supplied by the brief (plain): Native Heap Pss 30.9 / 43.5 / 75.5 MB min/median/max. Not compared here.

## Row 6: copy-phase MiB/s
1953.0 MiB / 321.766 s = 6.07 MiB/s (Restore line shown 12:50:20.408 to ended 12:55:42.174). Run 1 plain number in run1\result.md is 6.31 MiB/s; the session compares. Whole restore from the final YES (12:50:10.1) to the library (s19, 12:55:57.8): about 5 min 48 s.

## Result of the library
s19 (12:55:57.8): "Characters (1)", one character "Small 0" (2 chats). No "Restore" error or question appeared at the end. Asset count not checked in UI.

## Row 7: end (the end helper and lease release were not run, by the brief)
- Fixture removed: `fixture-push.ps1 -Remove -AllowLarge -AllowLargeReason ...` verdict pass `removed /sdcard/Download/long-sealed.rtb`, exit 0; `shell ls` of it afterwards: No such file or directory.
- `net-status` end: `wifi_enabled=off associated=no validated=no`. `reverse --list` end: empty. No wifi window opened or closed. Packages with yor42: io.github.yor42.risutanium, io.github.yor42.tbdriver. Lease: renewed by hand and by the sampler up to the last step (all renew exit 0); not released; end helper not run, so census-end.txt does not exist.

## Disclosures / incidents
- Install -r failed with INSTALL_FAILED_UPDATE_INCOMPATIBLE as predicted; the one uninstall ran (exit 0, no classifier denial). First helper start stopped on a census mismatch (exit 3), second passed, as the brief said.
- One stray gesture: my swipe-up at 12:51:38 meant to read the shade a second time closed it (launcher visible in s16); no input reached another app beyond the shade/launcher.
- The unfiltered `dumpsys notification` output (other apps' synthetic DuckTest notices) was written to scratch for host filtering and deleted; only our package's block is kept.
- The password appears in the guard's adb-commands.log (the `input text` command, synthetic password). The token was never printed or written to any file by me.
- Phone data now holds the restored sealed-file data (synthetic). The app is installed as the pinned release measure APK.
- Files in the run folder: s01..s19 png (some series), thermal.log, timeline.log, sampler-power.log, sampler-mem.log, sampler-rss.log, power-screenoff.txt, keepalive.txt, logcat-full.txt, notif-dump-ours-50pct.txt, adb-commands.log, census-start.txt, census-pre.txt (if present), reset-start-evidence.md, fx-push/, fx-remove/, g.ps1, shot.ps1, renew.ps1, sampler.ps1.
