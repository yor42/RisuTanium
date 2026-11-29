# DV-1011-F result (raw observations only; no PASS/FAIL)

Phone: SM-N960N, serial 2ac80128013f7ece, Android 10 (SDK 29), lease request dev12-phone4. WebView Chrome/156.0.8078.47 (from navigator.userAgent; cdp.mjs sends only Runtime.evaluate, not Browser.getVersion). APK readback match=yes (sha256 2b44952c...2ed88). Start battery: level 100, USB powered true, AC false. net-status start and end: wifi_enabled=off associated=no validated=no. Run folder: C:\Users\yor42\AppData\Local\Temp\risu-1011\run-4 (all raw files there, prefix f-).
pid0 = 18934 (app already running; am start brought task to front). Process pid stayed 18934 at: T3, pre-reload, post-reload, T5, T7, T8, after cleanup.

## Set-up
- prepare: extCacheDir /storage/emulated/0/Android/data/io.github.yor42.risutanium/cache, fixtureDir .../risu-1011-fixture, sampleDir .../risu-1011, freeBytes 103478640640.
- Fixture was absent; push to /sdcard/Download/risu1011-fixture.bin: 1610612736 bytes in 46.1 s; device sha256 b1afca4eabeaf3daaa3ed69abd6e3299a86b855948066692342a20a95220c2ae (equals expected).
- Media scan broadcast: exit 0, 'Broadcast completed: result=0'.
- Picker: plugin:dialog|open run as background cdp job; maintainer tapped; reply shape = JSON string "content://com.android.providers.downloads.documents/document/msf%3A6038" (content URI string). Used as source.uri.
- typeof window.__risuDiag1011.arm = function. NOTE: typeof window.__risuDiag1011 itself = 'object' (brief says it must be a function; the object exposes arm()/state() and worked after reload).
- Start reply: {openMs:50,resolveMs:0,runId:f-1,sourceSize:1610612736,startedWallMs:1795988976383}; arm fgs, MINS 900.

## Timeline (PC clock ms; device-PC offset -6597 at T1, -6622 at T7)
- T2 arm(fgs) -> true, state {arm:fgs,wakeLockHeld:false,fgsRequested:true}; KeepAliveService present (t2-keepalive True).
- T3 pcMs=1795988982922.
- T4 polls (f-t4-polls.txt): loopsDone reached 3 at pc 1795989013823 (loops about 9.3 s each; loop 1 cold).
- F1 pre-reload status (pc ~1795989014): state running, loop 4, loopsDone 3, rangesDone 458, files 458, bytes 3498979379, copyMs 28303, lastProgressWallMs 1795989007315, suspendedMs 0; pid 18934; services showed KeepAliveService (f-f1-services-pre.txt).
- F2 reload: pcMs=1795989014372 via page location.reload() (not CDP Page.reload); cdp reply {"result":{"type":"undefined"}} exit 0; cdp re-attached without re-forward (pid unchanged 18934).
- F3 boot marker typeof __risuTaniumKeepAliveStop === 'function' true at pcMs 1795989016790 (first poll after 2 s). KeepAliveService absent at pcMs 1795989017065 (first services poll): 'absent observed'.
- F4 arm('fgs') -> true, state {arm:fgs,wakeLockHeld:false,fgsRequested:true}; KeepAliveService present at pc 1795989017441 and again 10 s later at pc 1795989027704 (both True).
- F5 post-re-arm status: runId f-1 state running, loop 5, loopsDone 4, rangesDone 673, files 673, bytes 5122797643, copyMs 37384, lastProgressWallMs 1795989021068, suspendedMs 0. Diff vs F1: loopsDone +1, rangesDone/files +215, bytes +1623818264. Same runId, same pid.
- T5 (f-t5-*): pid 18934. Wake Locks: size=0 (full block in f-t5-wakelocks.txt; full dumpsys power f-t5-power.txt; deviceidle f-t5-deviceidle.txt; services f-t5-services.txt).
- T6 HOME+screen off at pc 1795989030278. T7 wake at pc 1795989172213 (hidden 141935 ms PC clock; 141910 ms device clock). 
- T7: pid 18934; Wake Locks: size=1 : DRAW_WAKE_LOCK 'AOD_DRAW_BY_LIVECLOCK' ACQ=-222ms (uid=10006 pid=1411 pkg=com.android.systemui). No lock belonging to io.github.yor42.risutanium in either T5 or T7 Wake Locks block. KeepAliveService at T7 and T8: present (f-t7-services.txt, f-t8-services.txt). Full files f-t7-power.txt, f-t7-deviceidle.txt.
- T8: status read while running (f-t8-status0.json): state running, loop 23, loopsDone 22, rangesDone 3168, files 3168, bytes 24200483168, copyMs 200464, elapsedWallMs 207834, lastProgressWallMs 1795989184171, suspendedMs 0, error null, passMismatches []. JSONL pulled OK (pull exit 0, 44992 bytes; second pull 45199 bytes) -> samples-f-1-t8.jsonl / samples-f-1-final.jsonl.
- cancel reply {runId:f-1,state:running}; final status (f-t8-status-final.json): busy false, state cancelled, loop 23, loopsDone 22, files 3175, bytes 24218898785, copyMs 200464, elapsedWallMs 284852, lastProgressWallMs 1795989184462, suspendedMs 0, error null, verify null, passMismatches []. Job was still running at window end (hidden window ended before the job; it ran until my cancel).
- helper end: status ok, released, needsReset false (census-end.txt, reset-end-evidence.md).
- Note: the t8 script's busy:false wait loop did not match (status JSON is double-encoded) and ran its 30 iterations; final status was re-read separately.

## T9 record
- loopStats (22 loops, f-t8-status-final.json). Loop 1 (cold, apart): start 1795988976387 end 1795988986618 copyMs 10231 bytes 1100021776 deleteMs 0. Loops 2-22 each bytes 1100021776; copyMs between 8886 and 9317; deleteMs per loop listed below.
- Phase groups by device-clock startWallMs/endWallMs (excluding loop 1): visible pre-reload: loops 2,3 (copyMs sum 18072, bytes 2200043552, min/max 8990/9082); loop 4 straddles the reload (copyMs 9081); no loop wholly between reload and T6; hidden: loops 6-20 (15 loops, copyMs sum 135883, bytes 16500326640, min/max 8886/9317).
- Progress across reload (samples, 1 s cadence, seq 28-42 around the reload at device ~1795989007775): lastProgressWallMs and wallMs continue every sample; files 458 -> 476 -> ... -> 611; no stall. loop counter rolled 4 -> 5 at seq 40.
- Largest gap between consecutive distinct lastProgressWallMs values (whole run): 1138 ms (1795989174665 -> 1795989175803, after wake); within hidden window: 1134 ms (1795989150584 -> 1795989151718). Largest gap between consecutive sample wallMs overall and hidden: 1004 ms. seq continuous (209 samples, 0 discontinuities; 231 JSONL rows incl. loop rows).
- suspendedMs 0 at F1, F5, T8 and final. elapsedBootMs equals elapsedMonoMs.
- Per-loop deleteMs: 1:0 2:270 3:374 4:324 5:325 6:387 7:320 8:325 9:321 10:329 11:323 12:403 13:324 14:322 15:323 16:319 17:321 18:326 19:323 20:324 21:370 22:327.

## Cleanup
arm('none') true; state arm none wakeLockHeld false fgsRequested false; diag1011_cleanup reply {removed:true,samplesRemoved:1}; battery reset exit 0 (no unplug was done in this row; level 100, USB powered true); rm -f /sdcard/Download/risu1011-fixture.bin exit 0, ls then fails (No such file, exit 1); KeepAliveService absent after arm none; forward 6311 removed, forward --list empty, reverse --list empty; net-status end wifi off. Details in cleanup.txt.

## Deviations
1. First launch of f.ps1 stalled because my helper function was named SV (alias for Set-Variable); killed my own process before any job start and re-ran with the rename. No device effect (only T1 read-only adb calls ran twice).
2. WAITING-HAND.txt removed after the maintainer's tap.
3. Fixture dir path copy: not pushed (SAF row only), so nothing to remove there.
4. No pid change; the lane A process-vanish records (activity processes, logcat events) were not needed.

