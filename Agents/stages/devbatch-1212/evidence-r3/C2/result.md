STATUS: DONE - D1 RAN with numbers; D2 (a) PASS with caveat, (b) PASS (rail shown via wm size), (c) PASS, (d) PASS

Run folder: C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\C2. Phone 29f3cde9193f7ece, model SM-N960N (guard getprop). Port 6270 only. Build: MEASURE 8acea431a as left by C1 (not reinstalled; no pm clear; library 500 chars). No lease verb called (g2.ps1 = my guard wrapper without lease-renew; cold-c2.ps1 = my copy of cold1731.ps1 with the Renew call and token check removed; serial/port from env S282_*, no foreign defaults found by grep). Guard log: adb-commands.log.

## Table
| Row | Verdict | Observation | Evidence |
|---|---|---|---|
| #1740 D1 | RAN (soft figures) | see D1 table | d1a-N.json/.cpuprofile, d1b-N.json, d1-extract.txt, d1-window.txt, d1a/d1b-console.txt |
| #1740 D2 (a) | PASS with caveat | 14 CDP screenshots + DOM samples 0.9-5.9 s after am start: splash with step text (Loading, Opening storage 1/7, Reading your save 2/7, Checking the app 4/7, Applying settings 7/7), then a full Home (Characters (500), 21 then 40 buttons). No frame showed an empty or partial Home. Caveat: the sampler could not run between page 2512 ms and 3229 ms (host 3127 -> 3841 ms) because the main thread was busy; so the ~0.7 s hole holds no frame. Frame fa-f07.png = splash 7/7, fa-f08.png = complete Home | fa-frames.json, fa-f00..f13.png, fa-console.txt |
| #1740 D2 (b) rail | PASS | `wm size 2220x1080` (guard exit 0, override persisted) gave innerWidth 845 css px, density 420; Home showed a collapsed rail ("Sidebar" button, aria-expanded false); CDP touch tap opened the rail: container w-20 (80 px), scroller 79 px wide with scrollHeight 34068 and character image tiles | wm-1.png (shows rail open), probe-w.mjs output in transcript, rail-scrolled.png |
| #1740 D2 (c) remembered rail scroll | PASS | CDP touch swipes moved the rail scroller scrollTop 0 -> 1571.43. After force-stop and cold relaunch (pid 16687), rail starts collapsed; tapping Sidebar opened it with scrollTop 1571.43 at 3 samples 1 s apart (13761/14936/16102 ms), scrollHeight 34068. Same value as before | swipe.mjs, rail-after-relaunch.png (copy of wm-1 re-shot after relaunch) |
| #1740 D2 (d) Hybrid remembered | PASS | Tapped Hybrid (radio, element-at-point checked); cold relaunch (frames.ps1 tag fd): splash frames then Hybrid Home ("Hybrid What are you working on? New Hybrid conversation"), no Roleplay content in any frame (fd-frames.json); read back radios Hybrid:true | fd-frames.json, fd-f00..f13.png |

## D1 (soft figures, six cold starts, B1 r2a method, kit unchanged except lease calls removed)
Commands: `cold-c2.ps1 -From 1 -To 3 -Tag d1a -ProfileRuns 1,2,3` then `-Tag d1b`; extract-d1.mjs and extract-d1w.mjs unchanged. Battery 32.4-32.5 C before every start (thermalservice TYPE_CPU 32.8 before d1a). TotalTime d1a 259/206/199 ms, d1b 200/202/206 ms, all LaunchState COLD. net-status wifi off before every start.

| run | profiled | loadedStore-set (page ms) | long task at loadedStore-set (ms) | home-first-frame | home-first-frame minus loadedStore-set (ms) | next long task |
|---|---|---|---|---|---|---|
| d1a-1 | yes | 1810 | 442 | 2301 | 491 | (2301, 94) |
| d1a-2 | yes | 1860 | 438 | 2348 | 488 | (2347, 95) |
| d1a-3 | yes | 1816 | 442 | 2306 | 490 | (2306, 91) |
| d1b-1 | no | 1483 | 390 | 1918 | 435 | (1918, 85) |
| d1b-2 | no | 1502 | 385 | 1939 | 437 | (1939, 83) |
| d1b-3 | no | 1473 | 389 | 1908 | 435 | (1907, 83) |

Comparison (soft): B1 baseline on d1daf57d2: profiled 532/509/512, unprofiled 443/453/450 ms; here profiled 442/438/442 and unprofiled 390/385/389 ms (about 11-14 percent shorter unprofiled, 13-17 percent profiled). home-first-frame minus loadedStore-set: B1 551/537/532 profiled, 463/470/467 unprofiled; here 491/488/490 and 435/437/435. Issue/PR expectation roughly 310-370 ms and lane A's 418 ms earlier figure: the unprofiled long task here (385-390 ms) is above the 310-370 range and below 418; the profiled one (438-442 ms) is above 418. Both numbers on this phone, one session, profiled runs carry profiler overhead.

Profiled top self-time functions in the window of the long task (page start to start+442/438/442; profile-ms in files, d1-window.txt), self ms:
- d1a-1: _e@index 59.2; block@assetHash 35.6; (program) 30.3; yt@shared 30.0; (garbage collector) 26.5; Zr@shared 16.5; get@shared 12.4; x@windowHost.svelte 9.9
- d1a-2: _e@index 58.9; (program) 27.6; (garbage collector) 26.3; Zr@shared 23.6; yt@shared 23.4; get@shared 14.1; (anon)@client 10.8; x@windowHost.svelte 9.2
- d1a-3: _e@index 58.0; yt@shared 28.1; (garbage collector) 22.0; Zr@shared 16.7; has@shared 15.1; get@shared 14.6; (program) 14.6; x@windowHost.svelte 10.7
The B1 top function was n@settingsOrigin (about 60 ms); here the settingsOrigin function does not appear in the top 8; _e@index (about 58-59 ms) is the largest. No mapping of minified names to source was done (names are as the profile reports them; the build's chunk names differ). Names Oe/se/cV: Oe present in 4-8 nodes with 0-1 self sample, se 1 node with 0-1 samples, cV absent, in the window.

## D2 notes
- Rotation not attempted. Pre-existing state on this phone at the start: `wm size` override 1080x2220 (physical 1440x2960), density 420 with no override. The `wm size` form was accepted by the guard (exit 0, no refusal), so no variant was tried.
- Width: 2220x1080 gave innerWidth 845 css px, innerHeight 339 (screencap 2220x893 because of the system bars).
- The remembered rail scroll was changed by me (0 -> 1571.43) and swiped back to 0 by CDP touch before restoring the size (before/after printed 1571.43 -> 0).

## Restore and end state
- wm size restored with `wm size 1080x2220` (the guard accepted; read back Override size 1080x2220, density Physical 420, no override). `wm size reset` was not used because the start state had the 1080x2220 override.
- Hybrid mode set back to Roleplay (read back Roleplay:true). Rail scroll back to 0. App left on Roleplay Home, portrait, 500 characters.
- `forward --remove tcp:6270` done; forward --list shows only the other phone's forwards (2ac80128013f7ece tcp:6310, untouched); reverse --list empty (I created none).
- net-status start and end: wifi_enabled=off associated=no validated=no.
- Census end: `pm list packages -3` 23 lines, same count as C1's end census (census-end.txt; same package set as C1 was not diffed line by line, count only). Battery 32.4 C at end.
- No pids spawned that outlive their commands (all node processes ran in the foreground and exited).

## Disclosures
- Guard forms beyond the template list, all exit 0: `shell getprop ro.product.model`, `shell dumpsys battery`, `shell dumpsys thermalservice`, `shell wm size`, `shell wm size 2220x1080`, `shell wm size 1080x2220`, `shell wm density` (read), `shell am force-stop`, `shell am start -n .../.MainActivity`, `shell am start -W` (inside the kit), `shell pidof`, `shell logcat -c`/`-d` and `shell dumpsys meminfo` (inside the kit), `forward`/`forward --remove`/`--list`, `reverse --list`, `shell pm list packages -3`.
- One g2.ps1 call with `exec-out screencap -p` failed on a PowerShell parameter ambiguity (-p), nothing reached the phone; no device screencap was used (CDP Page.captureScreenshot instead).
- The kit's pre-start `forward --remove` printed "listener not found" (harmless, as in B1).
- Frame sampling is CDP only (no adb input). Taps by CDP touch with element-at-point checks (tapbtn.mjs, taparia.mjs).
- Window-time offset: the first frame sample of each frames run is host time since the am start call, not page time; page time in the JSON.
