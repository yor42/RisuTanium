STATUS: ran to completion (observations only; no PASS/FAIL judged)

# DV-1011-N5S result (run-3, SAF, arm fgs, runId n5-saf-1)

## Summary
- Phone: SM-N960N serial 2ac80128013f7ece, Android 10 (sdk 29), lease dev12-phone3. WebView (UA): Chrome/156.0.8078.47. (CDP Browser.getVersion not called; UA from navigator.userAgent.)
- Signed APK apk-readback match=yes (sha256 2b44952c...ed88). App kept its data (no pm clear). pid0 = 18934; pid at T3 and T7 and T8 = 18934, unchanged.
- Picker: tapped by the maintainer; reply = JSON string `"content://com.android.providers.downloads.documents/document/msf%3A6038"` (a bare string, not an object).
- Job start reply: openMs=23, resolveMs=0, sourceSize=1610612736, startedWallMs=1795987778252.
- FGS: KeepAliveService present (isForeground=true foregroundId=7421) at T2, T5, T7. Valid by the brief's rule; no repeat needed.
- Job ran 27 loops (loop 28 cancelled) and was still running at T8 (state running), i.e. outlasted the window by about 17 s after wake (device wall). suspendedMs=0.

## Steps and observations
1. Net status start: wifi_enabled=off associated=no validated=no. Start battery: AC powered false, USB powered true, level 100. reverse --list empty, forward --list empty at start.
2. Set-up: model SM-N960N; release 10; sdk 29. diag1011_prepare: dataDir /data/user/0/io.github.yor42.risutanium, dataDirCanonical /data/data/io.github.yor42.risutanium, extCacheDir /storage/emulated/0/Android/data/io.github.yor42.risutanium/cache, fixtureDir .../cache/risu-1011-fixture, sampleDir .../cache/risu-1011, freeBytes 103478210560. `typeof window.__risuDiag1011.arm` = function; state() = {arm:none,wakeLockHeld:false,fgsRequested:false}.
3. Fixture push to /sdcard/Download/risu1011-fixture.bin: 1 file pushed, 1610612736 bytes in 46.8 s. sha256sum = b1afca4eabeaf3daaa3ed69abd6e3299a86b855948066692342a20a95220c2ae (equal to the brief's).
4. Media scan: `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/risu1011-fixture.bin` output: "Broadcast completed: result=0" (exit 0; not refused). (A first attempt through my helper function failed on PowerShell argument binding of -a/-d before reaching adb; nothing was sent.)
5. Picker call: `plugin:dialog|open {options:{}}` via cdp.mjs --timeout 600000 as a background job (run-3\picker.js, picker-out.txt). WAITING-HAND.txt written; first poll found the reply 31 s later. Maintainer tap relayed through the job itself. No adb input, no CDP calls meanwhile.
6. Timeline T (arm fgs, source {uri}, MINS 600, hidden window 190 s planned):
   - T1 (PC ms 1795987783571, device 1795987777004; PC minus device = 6567 ms). T7 read: PC 1795988020913, device 1795988014331 (offset 6582 ms). Services before arm: no KeepAliveService.
   - T2 arm('fgs') -> true; state {arm:fgs,wakeLockHeld:false,fgsRequested:true}; KeepAliveService present.
   - T3 start at PC 1795987784811; pid 18934.
   - T4 polls (PC ms): 1795987800376 loopsDone=1 loop=2; 1795987815629 loopsDone=3 loop=4; both state running.
   - T5 (hide read, taken at about PC 1795987816-818k): mWakefulness=Awake; dumpsys power `Wake Locks: size=0` (no lock at all, none belonging to io.github.yor42.risutanium); deviceidle mState=ACTIVE mLightState=ACTIVE; KeepAliveService present.
   - T6 HOME then keyevent 26 at PC 1795987818470.
   - T7 wake at PC 1795988020550 (hidden window = 202080 ms PC clock). T7 power: mWakefulness=Awake; full live Wake Locks block: `Wake Locks: size=1` / `DRAW_WAKE_LOCK 'AOD_DRAW_BY_LIVECLOCK' ACQ=-331ms (uid=10006 pid=1411 pkg=com.android.systemui)`; no lock for uid/pid of io.github.yor42.risutanium. deviceidle mState=ACTIVE mLightState=ACTIVE. KeepAliveService present (isForeground=true). pidof = 18934 (equals pid0). The app process never vanished: the extra dumpsys activity processes and logcat -b events were not needed and not run.
   - Full dumpsys files: run-3\n5s-t5-power.txt, n5s-t7-power.txt, n5s-t5-deviceidle.txt, n5s-t7-deviceidle.txt, n5s-t2/t5/t7-services.txt.
7. T8 (read at roughly device 1795988031, about 17 s after wake): status0 state=running busy=true loop=28 loopsDone=27 rangesDone=3904 files=3904 bytes=29804536242 copyMs=242927 elapsedWallMs=252756 elapsedBootMs=252757 suspendedMs=0 error=null passMismatches=[] verify=null lastProgressWallMs=1795988030988. Then cancel -> {runId:n5-saf-1,state:running}; end status: state=cancelled busy=false loop=28 loopsDone=27 rangesDone=3906 files=3906 bytes=29838090674 suspendedMs=0 error=null. Files: n5s-t8-status0.json, n5s-t8-status-end.json, samples-n5-saf-1-t8.jsonl, samples-n5-saf-1-final.jsonl (pull worked, exit 0).
8. T9:
   - loopStats (device wall): all 27 loops bytes=1100021776, copyMs 8837..9312, deleteMs 0 (loop 1), 304..386 (loops 2..27). Loop 1 (cold): copyMs 8837, start 1795987778258 end 1795987787095. Loop 2 copyMs 8854, loop 3 copyMs 9276. Full list in n5s-t8-status-end.json.
   - Hidden window converted to device clock with the T1 offset (6575 ms): [1795987811895, 1795988013975]. Loops wholly inside it by startWallMs/endWallMs: 5 to 25 (21 loops), sumCopyMs 188501, sumBytes 23100457296. Visible loops 2 and 3 (wholly before t6): sumCopyMs 18130, sumBytes 2200043552. Loop 4 straddles t6 and loop 26 straddles t7, both excluded. Loop 1 reported apart above.
   - Largest gap between consecutive lastProgressWallMs values in JSONL samples while hidden: 1126 ms (202 samples in window; largest over all 254 samples 1130 ms). Largest wallMs gap between consecutive hidden samples 1008 ms.
   - suspendedMs = 0 at T8 and end. pid before and after = 18934. Job end: cancelled by the runner at T8; it was still running when read, 17348 ms of device wall after t7 (device) at the last progress.
   - openMs (UI-thread hop) = 23.
9. Screenshot: run-3\n5s-start.png (taken before T3).

## Cleanup
- diag1011_cleanup {args:{}} -> {"removed":true,"samplesRemoved":1}; arm('none') -> true; state() = {arm:none,wakeLockHeld:false,fgsRequested:false}; status busy=false state=cancelled. KeepAliveService absent from dumpsys activity services afterwards.
- Battery: n5s-battery-unplug (dumpsys battery unplug) was run at T1 by my script (copied from the row-c script; N5S itself lists no unplug: DEVIATION). It was reset three times: by the T8 script (the file landed in run-2, see below), and by `dumpsys battery reset` in cleanup (cleanup-battery.txt). After reset: AC powered false, USB powered true, level 100, status 5.
- Removed /sdcard/Download/risu1011-fixture.bin; `ls` gave "No such file or directory" (exit 1). FIXDIR cache/risu-1011-fixture listing is empty.
- forward --remove tcp:6311; forward --list empty; reverse --list empty. net-status at end: wifi_enabled=off associated=no validated=no.
- Helper end: status ok, released, needsReset false, removedHelpers [].

## Deviations and incidents
1. battery unplug was run at T1 although the N5S row does not list it (script reuse). Reported battery state only; reset at the end. It means the dumpsys battery output during the run showed unplugged-style values; kernel wake sources not affected. The battery file in the run shows USB powered true after unplug (n5s-battery-after-unplug.txt).
2. My t8.ps1 copy still dot-sourced run-2\h.ps1, so the T8 step ran with run-2's log folder and run-2's lease request: its adb calls (pidof, pulls, battery reset) were logged in run-2\adb-commands.log, its n5s-t8-* and samples-n5-saf-1-* files landed in run-2, and its lease-renew with the dev12-phone2 token was refused ("Workflow blocked: Lease not granted"; no effect on the dev12-phone3 lease, which I renewed separately before and after). Copies of those files are in run-3. The adb calls themselves targeted the same serial 2ac80128013f7ece and were guard forms. Lane A may want the run-2 log noted.
3. The media scan guard form was refused by nothing; the first try failed only inside PowerShell parameter binding.
4. WebView version taken from the user agent string, not CDP Browser.getVersion.
5. Wake Locks block recorded in full for T5 and T7 as asked; neither contains a lock for uid/pid of io.github.yor42.risutanium.

## Not run
N5P, F, C rows not run (out of this dispatch).
