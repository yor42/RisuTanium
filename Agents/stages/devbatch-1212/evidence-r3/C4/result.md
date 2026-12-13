STATUS: DONE - #276 S12 DV11 (T27) partial-copy state REACHED in 2 of 2 attempts; observation PASS (details below)

Run folder: C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\C4. Phone: Note 9 phone 1, serial 29f3cde9193f7ece, model SM-N960N (guard getprop). Port 6270 only. No lease verb called. Guard log: adb-commands.log.

## Summary
- DEBUG APK sha256 B6E965F4878B659AEA696738683975A4F9A9DD068FBB855F78715C24A53EC5C2 verified on host; install via sign-install.ps1 -Kind debug: first call `verdict=fail reason=signature-mismatch` (install\result.json), then MC-3874 `-AllowClear` (uninstall + install): `verdict=pass reason=installed, debuggable=True` (install2\result.json, apkSha256 = the pinned hash; debug build is not re-signed). I did not take a separate base.apk readback beyond result.json. App left installed.
- First state: wizard (English, Restore a backup) with F1s.rtb (C:\...\risu-devbatch3\fx\F1s.rtb, 4,671,978 B): Home "Characters (19)", assets dir 53 entries, 0 tmp. Assets before F1s: 0 entries (count-notes.txt).
- Kill method: a host poller (attempt.mjs) ran `shell run-as io.github.yor42.risutanium ls assets` through the guard back to back (about 130-240 ms per call) from the memory-confirm YES tap (T0) and issued the guard `shell am force-stop io.github.yor42.risutanium` as soon as the count was 54..453 (53 baseline + 1..400 new). f2like.rtb (250,907,524 B) via CDP file chooser (pick.mjs), nothing pushed to the phone.

## Rows
| Row | Verdict | Observation | Evidence |
|---|---|---|---|
| #276 S12 DV11 attempt 1 | PASS | Hit partial: trigger poll count=136 (tmp=4) at T0+3.3 s; force-stop issued T0+3305 ms, done T0+3510 ms (UI showed "Copy files" 2.4 MiB / 214.2 MiB). First listing after kill: 234 entries = 230 final names + 4 `risu-write-*.tmp` (risu-write-5f54aa52dcee41b1.tmp 4676 B, risu-write-7adcdcab0b9a4a3b.tmp 7693, risu-write-86253d9518e74820.tmp 6523, risu-write-bc147f215eae4aeb.tmp 5224), 0 dirs, 5,412,020 bytes; same 234 on a second listing, app pid gone (pidof rc 1). Root dir listing: dirs app_textures app_webview assets cache code_cache consent database derived files inlays no_backup shared_prefs store2, files store2-commit, store2-owner, store2-sweep. After relaunch (pid 23257): assets 230 entries, 0 tmp, 0 dirs, 5,387,904 bytes (the 4 tmp files gone, bytes difference 24,116 = their sizes); Home "Characters (19)", 0 dialogs, no recovery screen/notice text. Second restore completed: Home "Characters (500)"; assets 567 entries (53 + 514), 0 tmp, 0 dirs, 8,069,693 bytes. | a1-poll.log, a1-ls-after-kill.txt, a1-ls-root-after-kill.txt, a1-ls-after-relaunch.txt, a1-home-after-relaunch.png, a1r-poll.log, a1r-ls-final.txt, a1r-home.png |
| #276 S12 DV11 attempt 2 (after pm clear + F1s: 19 chars, 53 assets) | PASS | Trigger poll count=173 (tmp=4) at T0+3.46 s; force-stop issued T0+3458 ms, done T0+3731 ms. Listing after kill: 309 entries, 0 tmp, 0 dirs, 6,122,256 bytes (copy continued during the ~0.3 s kill and my following call, so the 4 tmp of the trigger poll were already renamed or gone at that listing; honest observation, tmp seen only in the trigger poll line). After relaunch (pid 27273): 309 entries, 0 tmp, same bytes; Home "Characters (19)", 0 dialogs. Second restore: "Characters (500)", assets 567, 0 tmp, 0 dirs, 8,069,693 bytes. | a2-poll.log, a2-ls-after-kill.txt, a2-ls-after-relaunch.txt, a2-home-after-relaunch.png, a2r-poll.log, a2r-ls-final.txt |
| Kept/skipped notice (`rtbRestoreCopiedKept`) | NOT SEEN | In the page-text poll of the relaunch and of both second restores (80 ms; regex over whole page: already been added / may already / skipped / already) 0 lines with kept=true; "The backup was imported" 0 lines. A notice could sit in the page reload gap (about 1 s) the poll could not read. After the partial kill the relaunch showed Home directly, no notice. | a1r-poll.log, a2r-poll.log, a1-home-after-relaunch.png |

Verdict by the brief's rule: PASS (after a partial kill no tmp names remained visible after relaunch in attempt 1 where tmp existed after the kill, old profile intact "Characters (19)", second restore completed with assets 514 new = 567 total and 500 characters). No corruption seen. Attempts 3 and 4 not run (partial state reached twice).

## Disclosures
- Guard forms used beyond the template list, all accepted (exit 0): `shell getprop ro.product.model`, `shell run-as io.github.yor42.risutanium ls assets` and `ls -l assets|.|store2`, `shell am force-stop io.github.yor42.risutanium`, `shell am start -n .../.MainActivity`, `shell pidof io.github.yor42.risutanium`, `shell input keyevent KEYCODE_WAKEUP` (once at start), `forward tcp:6270 localabstract:webview_devtools_remote_<pid>`, `forward --remove`, `forward --list`, `shell pm clear io.github.yor42.risutanium` (once, between attempts), `shell pm list packages -3`.
- `relaunch.ps1` printed "listener not found" for forward --remove on a fresh forward (harmless).
- The older-backup confirm YES was tapped twice by my poller in attempt 1 (known double-seen label, no effect).
- My regex for directories in the a2r final check wrongly counted 559 (matched 'd' anywhere); redone with '^d': 0.
- F1s.rtb was read from the batch-3 fixtures folder (read-only); f2like.rtb from devbatch-1212\fx. Nothing pushed, nothing to remove.
- A poller reads the listing every ~130-240 ms and could slightly slow the copy; trigger-to-kill lag (about 0.2-0.3 s) let the copy run on (attempt 1: 136 -> 234, attempt 2: 173 -> 309).
- The brief's persistent source of old-profile state: the old profile is the F1s profile restored by me after install (the phone had no earlier data because of MC-3874 uninstall).

## End state
- `forward --remove tcp:6270` exit 0; `forward --list` shows only the other phone's forward (2ac80128013f7ece tcp:6310, untouched). `reverse --list` empty (none created).
- net-status start and end: `wifi_enabled=off associated=no validated=no`.
- Census: `pm list packages -3` 23 lines at start and at end, identical (census-start.txt, census-end.txt). Debug app io.github.yor42.risutanium left installed, running (pid 27273), Home with 500 characters.
- Own host processes: pollers a1 (24544), a1r (43340), a2 (38908), a2r (59624) all exited (pids.txt).
