# DV-1011-C result (run-2), Note 9 phone 2 (SM-N960N, serial 2ac80128013f7ece), lease dev12-phone2
Observations only; no PASS/FAIL. Written incrementally.

## Set-up
- net-status start: wifi_enabled=off associated=no validated=no
- reverse --list at start: empty (exit 0)
- battery at start: level 100, AC powered false, USB powered true
- Android release 10, SDK 29, model SM-N960N
- install -r pinned APK: Success; apk-readback match=yes (sha256 2b44952c...ed88)
- launch: am start ok; pid0 = 13251; CDP forward tcp:6311 -> webview_devtools_remote_13251
- arm typeof = function; state() at start {arm:none,wakeLockHeld:false,fgsRequested:false}
- diag1011_prepare: dataDir /data/user/0/io.github.yor42.risutanium, dataDirCanonical /data/data/io.github.yor42.risutanium, extCacheDir /storage/emulated/0/Android/data/io.github.yor42.risutanium/cache, fixtureDir .../cache/risu-1011-fixture, sampleDir .../cache/risu-1011, freeBytes 103401861120
- fixture pushed to FIXDIR (44.6 s); manifest pushed; sha256sum = b1afca4e...c2ae (equals expected)
- Deviation: one stray CDP evaluate invoking the nonexistent command plugin:dialog|ping (cdp exit 4, no effect observed); no picker opened.
- Census: helper start was run by the device session (census-start.txt present, run-2).

## Arm none (runId c-none-1, MINS 600, hidden window planned 190 s)
Scripts: run-2\arm.ps1 (T1-T7), t8.ps1 (T8), analyze.mjs (T9); all adb via the guard forms of brief section 2 plus the brief's own forms (dumpsys power/deviceidle/activity services, dumpsys battery unplug/reset, input keyevent, pull, shell date +%s%3N, pidof). Start expression = run-1 start-n5p.js with runId changed (start-none.js).
- Before: dumpsys battery unplug -> battery shows "UPDATES STOPPED", AC false, USB false, level 100 (none-battery-after-unplug.txt).
- T1: net-status wifi off; device clock offset recorded (below).
- T2: arm('none') -> true; state arm none wakeLockHeld false fgsRequested false; KeepAliveService ABSENT in dumpsys activity services.
- T3 start reply: openMs 0, resolveMs 0, sourceSize 1610612736, startedWallMs 1795972106406; pid 13251 (= pid0).
- T4 polls (PC ms, state, loopsDone): 1795972127949 running 1; 1795972143204 running 3. (loops took about 9-11 s each, so loopsDone>=3 came at the second poll.)
- T5 (hide-time read): KeepAliveService ABSENT; mWakefulness=Awake; Wake Locks size=0 (no risutanium:diag1011); deviceidle mState=ACTIVE mLightState=ACTIVE. (none-t5-*.txt)
- T6: HOME then keyevent 26 at pc 1795972145245.
- T7: KEYCODE_WAKEUP at pc 1795972347422 (hidden 202.2 s). Right after: KeepAliveService ABSENT; mWakefulness=Awake; deviceidle mState=ACTIVE mLightState=ACTIVE; pid 13251 (unchanged vs pid0). (none-t7-*.txt)
- Validity: VALID by the T5/T7 rules (service absent at both reads).
- T8: pid 13251 at read; status read while job running (state running); JSONL pulled (pull exit 0, 53597 bytes, samples-c-none-1-final.jsonl; a first pull in t8.ps1 failed because of a script variable bug in my helper (serial variable overwritten, guard "need a valid --serial", no device call made); redone). cancel reply {runId c-none-1, state running}; end status state=cancelled busy=false.
- Battery: first reset attempt in t8.ps1 failed for the same helper bug (no device call made); dumpsys battery reset run afterwards (none-t8b-battery-reset.txt), after reset: AC false, USB powered true, level 100.
- T9 record:
- offset dev-pc ms at T1 -5956, at T7 -5990; hidden window pc [1795972145245, 1795972347422] (202177 ms) = device [1795972139289, 1795972341432]
- status read at T8 (job running): state=running error=null loop=23 loopsDone=22 rangesDone=3211 files=3211 bytes=24510681445 copyMs=232604 lastProgressWallMs=1795972355093 elapsedWallMs=248740 elapsedMonoMs=248741 elapsedBootMs=248741 suspendedMs=0 verify=null passMismatches= busy=true
- status after cancel: state=cancelled error=null loop=23 loopsDone=22 rangesDone=3212 files=3212 bytes=24536895845 copyMs=232604 lastProgressWallMs=1795972355296 elapsedWallMs=315343 elapsedMonoMs=315344 elapsedBootMs=315344 suspendedMs=0 verify=null passMismatches= busy=false
- loopStats count 22 (status after cancel; sinceLoop 0)
| loop | startWallMs | endWallMs | copyMs | deleteMs | bytes | phase |
|---|---|---|---|---|---|---|
| 1 | 1795972106410 | 1795972116321 | 9911 | 0 | 1100021776 | loop1(cold, apart) |
| 2 | 1795972116321 | 1795972125479 | 8892 | 266 | 1100021776 | visible |
| 3 | 1795972125480 | 1795972134752 | 8950 | 322 | 1100021776 | visible |
| 4 | 1795972134752 | 1795972145132 | 10058 | 323 | 1100021776 | straddle/after |
| 5 | 1795972145132 | 1795972156524 | 10752 | 639 | 1100021776 | hidden |
| 6 | 1795972156524 | 1795972167797 | 10633 | 640 | 1100021776 | hidden |
| 7 | 1795972167797 | 1795972179117 | 10696 | 623 | 1100021776 | hidden |
| 8 | 1795972179117 | 1795972190463 | 10715 | 630 | 1100021776 | hidden |
| 9 | 1795972190463 | 1795972202129 | 11030 | 636 | 1100021776 | hidden |
| 10 | 1795972202129 | 1795972213596 | 10832 | 635 | 1100021776 | hidden |
| 11 | 1795972213596 | 1795972225074 | 10835 | 642 | 1100021776 | hidden |
| 12 | 1795972225074 | 1795972236466 | 10749 | 642 | 1100021776 | hidden |
| 13 | 1795972236466 | 1795972247829 | 10730 | 632 | 1100021776 | hidden |
| 14 | 1795972247829 | 1795972259181 | 10708 | 644 | 1100021776 | hidden |
| 15 | 1795972259181 | 1795972270484 | 10689 | 614 | 1100021776 | hidden |
| 16 | 1795972270484 | 1795972281857 | 10749 | 623 | 1100021776 | hidden |
| 17 | 1795972281857 | 1795972293214 | 10716 | 640 | 1100021776 | hidden |
| 18 | 1795972293214 | 1795972304691 | 10848 | 629 | 1100021776 | hidden |
| 19 | 1795972304691 | 1795972316270 | 10941 | 636 | 1100021776 | hidden |
| 20 | 1795972316270 | 1795972327835 | 10934 | 630 | 1100021776 | hidden |
| 21 | 1795972327835 | 1795972339531 | 11067 | 627 | 1100021776 | hidden |
| 22 | 1795972339531 | 1795972351331 | 11169 | 630 | 1100021776 | straddle/after |
- phase visible: 2 loops, copyMs sum 17842, bytes sum 2200043552, MB/s (bytes/copyMs) 123.3, copyMs min/max 8892/8950
- phase hidden: 17 loops, copyMs sum 183624, bytes sum 18700370192, MB/s (bytes/copyMs) 101.8, copyMs min/max 10633/11067
- JSONL samples-c-none-1-final.jsonl: 250 samples, seq 1..250
- hidden-window samples (pairs overlapping window) 203; largest gap between consecutive lastProgressWallMs 1149 ms (at wallMs 1795972157519); largest gap between consecutive sample wallMs 1010 ms (at 1795972200630); largest lastProgress gap over whole file 1149 ms
- last sample wallMs 1795972355296 state cancelled; job end relative to window end (last sample wallMs - w1) 13864 ms; status state at T8 running
- sample monoMs-bootMs first -12210 last -12210 (drift = suspend as seen by samples 0 ms)
- INPUT FOR LANE A (F5, recorded not judged): suspendedMs = 0 at T8 and after cancel (screen-off window about 202 s).
- Incident/observation: after the T8 reads, and before my next CDP call (a few minutes later), pidof returned nothing and the screen showed the launcher (screenshot after-none.png): the app process was no longer running (cause not determined; no adb call of mine could have killed it, and this is after the arm's measured window). I relaunched with am start (new pid 18934), re-forwarded tcp:6311, waited for window.__risuTaniumKeepAliveStop (true on first read), arm('none') true, diag1011_cleanup reply {removed:true,samplesRemoved:1}, state arm none wakeLockHeld false. Apply F1 to later arms: page recreated.

## Arm fgs (runId c-fgs-1, MINS 600, hidden window planned 190 s)
Same scripts and forms as arm none; the page had been recreated before this arm (relaunched at the end of arm none, F1 rule applied: marker true, service absent, cleanup, then arm('fgs') here).
- Before: dumpsys battery unplug -> UPDATES STOPPED, AC false, USB false, level 100.
- T2: arm('fgs') -> true; state {arm fgs, wakeLockHeld false, fgsRequested true}; KeepAliveService PRESENT in dumpsys activity services on the first read (no re-arm needed).
- T3 start reply: openMs 1, resolveMs 0, sourceSize 1610612736, startedWallMs 1795972563572; pid 18934.
- T4 polls: 1795972586500 running loopsDone 1; 1795972601817 running loopsDone 3.
- T5: KeepAliveService PRESENT; mWakefulness=Awake; Wake Locks size=0; deviceidle mState=ACTIVE mLightState=ACTIVE.
- T6: HOME then keyevent 26 at pc 1795972603884. T7: KEYCODE_WAKEUP at pc 1795972809461 (hidden 205.6 s).
- T7 read: KeepAliveService PRESENT; mWakefulness=Awake; Wake Locks size=1 (DRAW_WAKE_LOCK 'AOD_DRAW_BY_LIVECLOCK', uid 10006 systemui; no risutanium:diag1011); deviceidle ACTIVE/ACTIVE; pid 18934 (unchanged).
- Validity: VALID (service present at T5 and T7).
- T8: pid 18934; JSONL pull ok (53308 bytes, samples-c-fgs-1-final.jsonl); cancel reply {runId c-fgs-1, state running}; end status cancelled busy false. Then dumpsys battery reset (after reset AC false, USB powered true, level 100), arm('none') true, diag1011_cleanup {removed:true,samplesRemoved:1}, state arm none wakeLockHeld false. App pid still 18934 afterwards (no process death this time).
- T9 record:
- offset dev-pc ms at T1 -5829, at T7 -5976; hidden window pc [1795972603884, 1795972809461] (205577 ms) = device [1795972598055, 1795972803485]
- status read at T8 (job running): state=running error=null loop=27 loopsDone=26 rangesDone=3797 files=3797 bytes=29013074342 copyMs=233434 lastProgressWallMs=1795972808756 elapsedWallMs=245291 elapsedMonoMs=245292 elapsedBootMs=245292 suspendedMs=0 verify=null passMismatches= busy=true
- status after cancel: state=cancelled error=null loop=27 loopsDone=26 rangesDone=3805 files=3805 bytes=29031494055 copyMs=233434 lastProgressWallMs=1795972809090 elapsedWallMs=313386 elapsedMonoMs=313386 elapsedBootMs=313387 suspendedMs=1 verify=null passMismatches= busy=false
- loopStats count 26 (status after cancel; sinceLoop 0)
| loop | startWallMs | endWallMs | copyMs | deleteMs | bytes | phase |
|---|---|---|---|---|---|---|
| 1 | 1795972563579 | 1795972572788 | 9209 | 0 | 1100021776 | loop1(cold, apart) |
| 2 | 1795972572788 | 1795972582173 | 9063 | 322 | 1100021776 | visible |
| 3 | 1795972582173 | 1795972591502 | 9000 | 328 | 1100021776 | visible |
| 4 | 1795972591502 | 1795972600766 | 8941 | 322 | 1100021776 | straddle/after |
| 5 | 1795972600766 | 1795972610085 | 8995 | 325 | 1100021776 | hidden |
| 6 | 1795972610085 | 1795972619514 | 9106 | 322 | 1100021776 | hidden |
| 7 | 1795972619514 | 1795972628867 | 9029 | 324 | 1100021776 | hidden |
| 8 | 1795972628867 | 1795972638144 | 8949 | 327 | 1100021776 | hidden |
| 9 | 1795972638144 | 1795972647576 | 9102 | 329 | 1100021776 | hidden |
| 10 | 1795972647576 | 1795972656967 | 9069 | 322 | 1100021776 | hidden |
| 11 | 1795972656968 | 1795972666235 | 8944 | 324 | 1100021776 | hidden |
| 12 | 1795972666235 | 1795972675397 | 8838 | 324 | 1100021776 | hidden |
| 13 | 1795972675397 | 1795972684634 | 8914 | 323 | 1100021776 | hidden |
| 14 | 1795972684634 | 1795972693912 | 8953 | 325 | 1100021776 | hidden |
| 15 | 1795972693913 | 1795972703167 | 8933 | 322 | 1100021776 | hidden |
| 16 | 1795972703167 | 1795972712429 | 8933 | 328 | 1100021776 | hidden |
| 17 | 1795972712429 | 1795972721706 | 8955 | 323 | 1100021776 | hidden |
| 18 | 1795972721706 | 1795972731033 | 9002 | 324 | 1100021776 | hidden |
| 19 | 1795972731033 | 1795972740291 | 8934 | 324 | 1100021776 | hidden |
| 20 | 1795972740291 | 1795972749602 | 8994 | 317 | 1100021776 | hidden |
| 21 | 1795972749603 | 1795972758852 | 8925 | 325 | 1100021776 | hidden |
| 22 | 1795972758852 | 1795972768138 | 8966 | 320 | 1100021776 | hidden |
| 23 | 1795972768138 | 1795972777386 | 8926 | 322 | 1100021776 | hidden |
| 24 | 1795972777386 | 1795972786640 | 8931 | 323 | 1100021776 | hidden |
| 25 | 1795972786641 | 1795972795889 | 8920 | 328 | 1100021776 | hidden |
| 26 | 1795972795889 | 1795972805121 | 8903 | 330 | 1100021776 | straddle/after |
- phase visible: 2 loops, copyMs sum 18063, bytes sum 2200043552, MB/s (bytes/copyMs) 121.8, copyMs min/max 9000/9063
- phase hidden: 21 loops, copyMs sum 188318, bytes sum 23100457296, MB/s (bytes/copyMs) 122.7, copyMs min/max 8838/9106
- JSONL samples-c-fgs-1-final.jsonl: 246 samples, seq 1..246
- hidden-window samples (pairs overlapping window) 206; largest gap between consecutive lastProgressWallMs 1132 ms (at wallMs 1795972675830); largest gap between consecutive sample wallMs 1011 ms (at 1795972640754); largest lastProgress gap over whole file 1154 ms
- last sample wallMs 1795972809090 state cancelled; job end relative to window end (last sample wallMs - w1) 5605 ms; status state at T8 running
- sample monoMs-bootMs first -12210 last -12210 (drift = suspend as seen by samples 0 ms)
- device clock offsets: T1 pc=1795972566920 dev=1795972561091; T7 pc=1795972809779 dev=1795972803803.

## Arm fgs-wakelock (runId c-fgswl-1, MINS 600, hidden window planned 190 s)
- Before: dumpsys battery unplug -> UPDATES STOPPED, AC false, USB false, level 100.
- T2: arm('fgs-wakelock') -> true; state {arm fgs-wakelock, wakeLockHeld true, fgsRequested true}; KeepAliveService PRESENT first read.
- T3 start reply: openMs 1, resolveMs 0, sourceSize 1610612736, startedWallMs 1795972936932; pid 18934.
- T4 polls: 1795972959248 running loopsDone 1; 1795972974490 running loopsDone 3.
- T5: KeepAliveService PRESENT; mWakefulness=Awake; Wake Locks size=1: PARTIAL_WAKE_LOCK tag 'risutanium:diagNumbers' (the brief names the tag risutanium:diag1011; the tag actually seen is diagNumbers), uid 10459 pid 18934; deviceidle ACTIVE/ACTIVE.
- T6: HOME then keyevent 26 at pc 1795972975804. T7: KEYCODE_WAKEUP at pc 1795973180657 (hidden 204.9 s).
- T7 read: KeepAliveService PRESENT; mWakefulness=Awake; Wake Locks size=2 (PARTIAL_WAKE_LOCK risutanium:diagNumbers ACQ about 4m2s ago, LONG; DRAW_WAKE_LOCK AOD_DRAW_BY_LIVECLOCK systemui); deviceidle ACTIVE/ACTIVE; pid 18934 (unchanged).
- Validity: VALID.
- T8: pid 18934; JSONL pull ok (53105 bytes, samples-c-fgswl-1-final.jsonl); cancel reply running; end status cancelled busy false. Then dumpsys battery reset (after: AC false, USB powered true, level 100), arm('none') true, diag1011_cleanup {removed:true,samplesRemoved:1}, state arm none wakeLockHeld false.
- T9 record:
- offset dev-pc ms at T1 -5646, at T7 -6017; hidden window pc [1795972975804, 1795973180657] (204853 ms) = device [1795972970158, 1795973174640]
- status read at T8 (job running): state=running error=null loop=27 loopsDone=26 rangesDone=3788 files=3788 bytes=28944322981 copyMs=232671 lastProgressWallMs=1795973180985 elapsedWallMs=244070 elapsedMonoMs=244070 elapsedBootMs=244070 suspendedMs=0 verify=null passMismatches= busy=true
- status after cancel: state=cancelled error=null loop=27 loopsDone=26 rangesDone=3795 files=3795 bytes=28954354086 copyMs=232671 lastProgressWallMs=1795973181238 elapsedWallMs=311889 elapsedMonoMs=311890 elapsedBootMs=311890 suspendedMs=0 verify=null passMismatches= busy=false
- loopStats count 26 (status after cancel; sinceLoop 0)
| loop | startWallMs | endWallMs | copyMs | deleteMs | bytes | phase |
|---|---|---|---|---|---|---|
| 1 | 1795972936935 | 1795972945899 | 8964 | 0 | 1100021776 | loop1(cold, apart) |
| 2 | 1795972945899 | 1795972955274 | 9053 | 322 | 1100021776 | visible |
| 3 | 1795972955274 | 1795972964528 | 8922 | 331 | 1100021776 | visible |
| 4 | 1795972964528 | 1795972973681 | 8818 | 334 | 1100021776 | straddle/after |
| 5 | 1795972973681 | 1795972982957 | 8948 | 328 | 1100021776 | hidden |
| 6 | 1795972982957 | 1795972992213 | 8936 | 321 | 1100021776 | hidden |
| 7 | 1795972992213 | 1795973001381 | 8843 | 325 | 1100021776 | hidden |
| 8 | 1795973001381 | 1795973010599 | 8894 | 323 | 1100021776 | hidden |
| 9 | 1795973010599 | 1795973019855 | 8927 | 330 | 1100021776 | hidden |
| 10 | 1795973019855 | 1795973029134 | 8948 | 330 | 1100021776 | hidden |
| 11 | 1795973029134 | 1795973038398 | 8932 | 333 | 1100021776 | hidden |
| 12 | 1795973038399 | 1795973047698 | 8976 | 323 | 1100021776 | hidden |
| 13 | 1795973047698 | 1795973056949 | 8922 | 330 | 1100021776 | hidden |
| 14 | 1795973056949 | 1795973066222 | 8949 | 323 | 1100021776 | hidden |
| 15 | 1795973066222 | 1795973075526 | 8982 | 323 | 1100021776 | hidden |
| 16 | 1795973075526 | 1795973084826 | 8975 | 325 | 1100021776 | hidden |
| 17 | 1795973084826 | 1795973094122 | 8970 | 326 | 1100021776 | hidden |
| 18 | 1795973094123 | 1795973103337 | 8892 | 323 | 1100021776 | hidden |
| 19 | 1795973103337 | 1795973112783 | 9122 | 324 | 1100021776 | hidden |
| 20 | 1795973112783 | 1795973122176 | 9064 | 328 | 1100021776 | hidden |
| 21 | 1795973122176 | 1795973131512 | 9007 | 329 | 1100021776 | hidden |
| 22 | 1795973131512 | 1795973140799 | 8964 | 324 | 1100021776 | hidden |
| 23 | 1795973140800 | 1795973150081 | 8958 | 323 | 1100021776 | hidden |
| 24 | 1795973150081 | 1795973159327 | 8918 | 329 | 1100021776 | hidden |
| 25 | 1795973159327 | 1795973168580 | 8928 | 324 | 1100021776 | hidden |
| 26 | 1795973168580 | 1795973177760 | 8859 | 321 | 1100021776 | straddle/after |
- phase visible: 2 loops, copyMs sum 17975, bytes sum 2200043552, MB/s (bytes/copyMs) 122.4, copyMs min/max 8922/9053
- phase hidden: 21 loops, copyMs sum 188055, bytes sum 23100457296, MB/s (bytes/copyMs) 122.8, copyMs min/max 8843/9122
- JSONL samples-c-fgswl-1-final.jsonl: 245 samples, seq 1..245
- hidden-window samples (pairs overlapping window) 205; largest gap between consecutive lastProgressWallMs 1185 ms (at wallMs 1795973067221); largest gap between consecutive sample wallMs 1007 ms (at 1795973040161); largest lastProgress gap over whole file 1185 ms
- last sample wallMs 1795973181238 state cancelled; job end relative to window end (last sample wallMs - w1) 6598 ms; status state at T8 running
- sample monoMs-bootMs first -12210 last -12210 (drift = suspend as seen by samples 0 ms)
- device clock offsets: T1 pc=1795972936947 dev=1795972931301; T7 pc=1795973180950 dev=1795973174933.

## Row summary (inputs only)
- Arm order none, fgs, fgs-wakelock ran once each, all VALID (none: KeepAliveService absent at T5 and T7; fgs and fgs-wakelock: present at T5 and T7). Wakelock arm and variant U not run (per header). Rows N5P, N5S, F not run.
- suspendedMs over the screen-off window: none 0, fgs 0 (1 after cancel), fgs-wakelock 0. (F5 input: none arm below 1000 ms.)
- Screen-off windows: no keyguard appeared; no HAND steps were needed.

## Cleanup and end
- Fixture removed by exact name (fixture.bin and fixture.manifest.json in FIXDIR); ls of each fails (No such file or directory). /sdcard/Download/risu1011-fixture.bin was never created in this run.
- dumpsys battery reset done after every arm (USB powered true at the end). forward --remove tcp:6311 done; forward --list empty; reverse --list empty at start and end (no reverse created, so none removed). net-status at end: wifi_enabled=off associated=no validated=no.
- Helper end: status ok, released, needsReset false, removedHelpers []. The app is left installed (pinned APK, pid 18934 running, arm none).
- Not done: stock-APK reinstall (lane A). Result file name: slice0-c-result.md (as the header says).
