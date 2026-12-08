# Device batch P1c raw results, 2026-12-08

Raw per-run result files written by the device runners (verbatim, indented; paths under %TEMP% unchanged). Batch figures: [Findings-2026-12-08-dev-p1c.md](Findings-2026-12-08-dev-p1c.md).

## A1 plugin rows (first pass) (`a1/result.md`)

    PARTIAL (rows 1, 2, 3, 4 ran; row 5 ran only for 0 plugins; stopped on PICK-LOCK before the 3 and 10 plugin counts)
    
    # a1 result (batch P1c, Note 9 phone 1, serial 29f3cde9193f7ece, model SM-N960N)
    
    Run folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\p1c\run\a1\
    Guard log: adb-commands.log (110 intent lines). helpers: h.ps1 (guard wrappers), cdp.mjs, targets.mjs, ctx.mjs, row2.mjs, row4.mjs (node CDP over own port 6272 only).
    Date 2026-12-08, about 17:35 to 17:50 local. Lease renewed by me before most steps (renew exit=0 every time); an orchestrator renew loop (renew.ps1) was also running. I never released it.
    Installed build: APK hash not pinned by me; `apk-readback` (guard verb, read-only) printed `package=io.github.yor42.risutanium base_apk_sha256=d44e5bb686f0050680ddedc7d768b0ef3504752f4ef5de8b7062aa82680eb918` (exit 0). That is the signed install; the brief's hash is the unsigned input, so no comparison made. cold-start result reports build kind `release`, versionName `0.1.0`.
    Start: `net-status` -> `wifi_enabled=off associated=no validated=no`. `reverse --list` empty. `forward --list` held `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_20144` (phone 2's, foreign, never touched; the pid later read ...3356, still not mine).
    Start state: app was freshly cleared (Korean Welcome + "No saved data" dialog, s01). I took it through English -> Skip setup -> Menu -> Settings -> Plugin (s02-s07).
    
    ## Row 1: process model
    
    Commands (guard form, all exit 0): `shell pidof io.github.yor42.risutanium` -> 12374; `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_12374` -> 6272; `shell ps -A | grep risutanium`; `shell ps -A | grep sandboxed_process`; `shell ps -A | grep webview`; `shell dumpsys webviewupdate`; node targets.mjs 6272 <label> (GET /json/list, /json/version, browser-level `Target.getTargets`).
    
    Observations (files targets-r1-0plugins.json, targets-r1-1plugin.json, ctx output below):
    - WebView package: `dumpsys webviewupdate` -> Current WebView package com.google.android.webview 156.0.8078.47 (versionCode 807804703). CDP `Browser` Chrome/156.0.8078.47; UA `Mozilla/5.0 (Linux; Android 10; SM-N960N Build/QP1A.190711.020; wv) ... Chrome/156.0.8078.47 Mobile Safari/537.36`; `Android-Package` io.github.yor42.risutanium.
    - 0 plugins: /json/list = 1 target, type page, url http://tauri.localhost/ . `Target.getTargets` = 1 target, type page (same url). No iframe, worker or other target.
    - 1 plugin (P1C Stress imported and loaded): /json/list = 1 target (page). `Target.getTargets` = 1 target (page). Still no iframe/worker target.
    - Execution contexts of the page target (ctx.mjs, Runtime.enable): frame 38395E..., origin http://tauri.localhost, context id 1 (no `__p1c`), and child frame 57FA83D5... url `about:srcdoc`, origin `://`, context id 3 (default context, `typeof __p1c` = object). Iframe DOM: one `<iframe sandbox="allow-scripts allow-modals allow-downloads">`, srcdoc length 33578, child of BODY.
    - Processes (ps -A | grep), 0 plugins: app `io.github.yor42.risutanium` pid 12374; WebView renderer `com.google.android.webview:sandboxed_process0:...SandboxedProcessService0:0` pid 12434 (user u0_i9097); also foreign `com.android.chrome:sandboxed_process0:...:3` pid 8449 (not ours) and `webview_zygote` 1521.
    - Processes, 1 plugin: identical set and pids: risutanium 12374; sandboxed_process0 12434 (webview) ; `com.google.android.webview:webview_service` 12605 (system, uid u0_a197). Counts: our WebView sandboxed renderers 1 before, 1 after.
    Interpretation (kept apart): the plugin iframe is an execution context inside the host page target; there is no separate iframe target and no added renderer process after the plugin loaded, so it runs in the same renderer as the host page. (The frame has an opaque origin because of the sandbox flags; that did not produce a separate process here.)
    
    ## Row 2: CPU loop 3 s, toast
    
    Method: row2.mjs: Runtime.enable + Page.getFrameTree on the page target, the about:srcdoc child frame's default context (id 3) runs `globalThis.__p1c.loop(3000)`; host-page rAF recorder (context 1) pushes frame deltas; DOM text polled every 200 ms for `is slow or not responding`.
    Quoted text, src/lang/en.ts `pluginsPage.slowWarning`: `The plugin "{name}" is slow or not responding, and the app may lag. You can switch it off under Plugins.`
    - Attempt r2 (loop 3000, watch 85 s, app in front on the Plugin page; r2.json, screenshots s10, s11): loop returned after 3009 ms. Host frame gaps: n=5173, max 3011.3 ms, gaps >50 ms: 1 (that one). Toast text seen in DOM within 85 s: NO. Screenshot s11-after20s.png (taken about 20 s after) viewed: no toast.
    - Attempt r2b (repeat, loop 3000, watch 25 s; r2b.json): loop 3007 ms; max gap 3015.2 ms, gaps >50 ms: 1. Toast: NO within 25 s.
    - Supplementary attempt r2c (NOT in the brief; loop 5000, watch 85 s; r2c.json): loop 5011 ms; max host gap 5004.3 ms, >50 ms: 1. Toast text appeared in the DOM 5231 ms after loop start (220 ms after the loop returned). Screenshot s12-toast-r2c.png viewed: a toast at the bottom reading `The plugin "p1cstress" is slow or not responding, and the app may lag. You can switch it off under Plugins.` with a close X (the name shown is the internal name p1cstress, not the display name "P1C Stress").
    - Second toast within 60 s: NOT reliably observed. My probe in r2c matched an `sr-only` live-region span (the text stays in the DOM after the visible toast is gone), so only one text change was logged, and a count of visible toasts was not tracked during the 85 s window. A DOM check afterwards (about 100 s after the first toast) found 1 text node (the sr-only span) and s13-after-r2c.png (viewed) showed no visible toast. So "no second toast" is not established by my instrument; no second toast was seen in the screenshots I took (s12, s13).
    - Interpretation (separate): with the source's 3000 ms threshold and a 5 s ping interval, a loop of exactly 3000 ms yields a ping delay below 3000 ms unless the ping is sent at the loop start, which is consistent with r2/r2b showing no toast; I did not verify this against pluginWatchdog.ts at runtime. The 5000 ms loop did produce the toast.
    
    ## Row 3: hidden app, no toast
    
    Setup: MutationObserver in the host page logging any added/changed node containing the toast text (window.__tl), visible-toast counter (outside `.sr-only`) = 0.
    - `shell input keyevent KEYCODE_HOME` (exit 0) at 17:42:43; `dumpsys activity activities | grep mResumedActivity` -> `com.sec.android.app.launcher/.activities.LauncherActivity`; after 20 s: page `document.hidden=true`, visibilityState `hidden`, observer log `[]`.
    - `shell am start -n io.github.yor42.risutanium/.MainActivity` (exit 0; output "Activity not started, its current task has been brought to the front"); same pid 12374 (no restart, CDP target unchanged, no re-attach needed).
    - +3 s: hidden=false, visible toast count 0, observer log []. s14-return-3s.png viewed: Plugin page, no toast. +about 19 s: hidden=false, count 0, log [] (s15-return-9s.png taken at about +10 s, not viewed separately; DOM counts are the evidence).
    - Observation: no toast naming the plugin within 10 s (nor 19 s) of returning. Caveat: this row ran after the r2c toast cooldown (more than 60 s after it) but with no fresh loop in between, so it shows that returning from hidden alone raised no toast; it does not test a loop run while hidden.
    
    ## Row 4: 200 MB allocation
    
    - meminfo-snapshot.ps1 before (mem-before.json, complete:true): app totalPss 173814 KB (java 4536, native 35916, graphics 50075); sandbox totalPss 156276 KB (privateOther 79344).
    - row4.mjs (r4.json): host `Runtime.getHeapUsage` before 20,584,580 used / 23,805,952 total; `__p1c.buf(200)` returned 1 (28 ms) -> host heap 19,444,156 / 23,281,664; `__p1c.objs(100)` #1 returned 1 (421 ms) -> 35,830,232 / 53,100,544; `objs(100)` #2 returned 2 (225 ms) -> 52,716,352 / 67,235,840; settled 52,752,616 / 67,235,840. Iframe context: `performance.memory` used 286,000,000 total 304,000,000; bufs 1, objs 2. Host frame gaps: n=430, max 421.6 ms, >50 ms: 2 (421.6 and 226.5 ms, matching the two objs calls).
    - meminfo-snapshot after (mem-after.json, complete:true): app totalPss 174418 KB (+604); sandbox totalPss 197941 KB (+41665; privateOther 120060). The ArrayBuffer(200 MB) was allocated and never written, so its pages are probably not resident (interpretation, not measured).
    - App alive: `pidof` 12374 after, same pid; page still responding (screenshot s16-after-alloc.png taken, not individually viewed). `until()` not run, as briefed. Note: the sandbox renderer grew about 42 MB, not 400 MB, so the brief's "heap holds ~400 MB" did not occur; I still removed the plugin and cold-started before the next step.
    
    ## Row 5: cold start with 0, 3, 10 plugins
    
    - 0 plugins: ran. I removed P1C Stress through the app UI (Remove -> confirm YES, s17, s18; list showed "No Plugins Installed"), removed my CDP forward, then `pwsh Agents\Tools\device\cold-start.ps1 -OutDir run\a1\cold0 -Serial 29f3cde9193f7ece -Runs 3 -SettleSec 20 -PortMin 6272 -PortMax 6272` -> `verdict=pass`, exit 0 (its own guard log: cold0\adb\adb-commands.log). Raw per run (cold0\result.json), ready = default signal (body has rendered text):
      | run | am start -W TotalTime ms | WaitTime ms | readyHostMs | fcp ms | dcl ms | load ms | settled PSS KB (app + owned sandbox) |
      |---|---|---|---|---|---|---|---|
      | 1 | 201 | 206 | 1984 | 680 | 1246 | 1266 | 340266 (176820 + 163446) |
      | 2 | 207 | 208 | 2373 | 628 | 1230 | 1245 | 338500 (176220 + 162280) |
      | 3 | 208 | 210 | 3188 | 640 | 1215 | 1227 | 336032 (176259 + 159773) |
      Medians: amTotal 207 ms, readyHost 2373 ms, settled PSS 338500 KB (scope package-attributed). cold-start does not read the "Loading Plugins..." text; "until Loading Plugins... disappears" was NOT measured for any count (the page loaded before CDP could attach; no separate 100 ms poller was run).
    - 3 plugins and 10 plugins: NOT RUN. Reason: PICK-LOCK (below).
    
    ## Incident: PICK-LOCK during the re-import for the 3 plugin count
    
    - After the 0-plugin cold starts I re-opened Settings > Plugin and ran a loop `ImportPlugin` for p1c-stress.js, p1c-idle-01.js, p1c-idle-02.js. Step 1: tapped Add plugin (locate-css #a1t + tap, ok, picker opened), then `pick --name p1c-stress.js` -> `no-match`, exit 3, guard wrote `PICK-LOCK` (log 08:47:11Z). My loop did not stop on that exit code; for the next two files it ran `locate-css` + `tap` on the Add plugin button position (both exit 0, bounds [42,467][105,530]) while the system picker was in front (s22), then each `pick` was refused exit 98 and each following `tap` exit 99. So two extra taps at about x=73,y=498 landed on the DocumentsUI picker (blank area above the file list in the earlier picker screenshot s08); nothing visible changed (s22-picklock.png viewed: picker listing p1c-idle-01..09, p1c-stress.js not visible in the visible part of the list). That is my error: I should have stopped at the first no-match.
    - Per the rule: pressed Back once (`shell input keyevent KEYCODE_BACK`, exit 0), `dumpsys activity activities | grep mResumedActivity` -> `io.github.yor42.risutanium/.MainActivity`; stopped. The device file existed: `shell ls /sdcard/Download/p1c-stress.js` -> path printed, exit 0 (so the no-match is a visibility/scroll matter in the picker list, not a missing file; cause not further tested).
    - App state left: app in front, 0 plugins installed, onboarding skipped, English. No settings or keys read.
    
    ## Deviations and guard notes
    
    1. One adb shell string contained a pipe outside the allowed `ps -A | grep <literal>` form (`dumpsys package ... | grep -E versionName|versionCode`); it ran (exit 127 from the device shell, not a guard refusal). No data effect. Not repeated.
    2. Raw guard forms used beyond the brief list: `input keyevent KEYCODE_HOME`, `KEYCODE_BACK` (both brief-named), `shell dumpsys webviewupdate`, `shell dumpsys activity activities | grep mResumedActivity`, `shell ls/rm -f /sdcard/Download/<exact name>`, `apk-readback`, `offset`, `locate-css`, `tap`, `pick`.
    3. fixture-push.ps1 (10 calls), cold-start.ps1 and meminfo-snapshot.ps1 ran their own guard calls; fixture-push and cold-start write their own guard logs under fx-*\adb and cold0\adb; meminfo wrote to the a1 log (-GuardLog).
    4. Tap counts at a1 log: one tap pair on the Welcome dialog OK, English, Skip setup, Menu, Settings, Plugin, Add plugin, pick+tap, then the later ones listed above.
    5. Brief said "at most ~30 minutes": row 5 was cut by the incident; wall time about 15 minutes of device work.
    
    ## End
    
    - Cleanup by exact name: `shell rm -f /sdcard/Download/<name>` then `ls` of the name -> "No such file or directory" (exit 1) for p1c-stress.js and p1c-idle-01.js .. p1c-idle-09.js. (p1c-idle-10.js was never pushed.)
    - `forward --remove tcp:6272` exit 0. `reverse --list` empty (I never created a reverse; port 6271 unused). `forward --list` only the foreign phone-2 entry. `net-status` -> `wifi_enabled=off associated=no validated=no` (exit 0). Port 6272 on the PC: no listener (only TIME_WAIT sockets).
    - Host processes I started: node row2.mjs pids 42500 and 22664, both finished (pids.txt); no other background processes left. The renew loop is the orchestrator's and untouched.
    - Lease: not released, not stop-renewed.
    
    ## Rows
    
    - Row 1: ran. Row 2: ran (3000 ms: no toast, twice; a 5000 ms supplementary run produced the toast; second-toast check inconclusive). Row 3: ran. Row 4: ran. Row 5: 0 plugins ran, 3 and 10 plugins NOT run; Loading Plugins disappearance and first paint of Home not measured except the page fcp/dcl above.
    - Screenshots viewed: s01, s03, s04, s05, s07, s08, s09, s11, s12, s13, s14, s17, s22 (and s23 not viewed, s16/s15/s18-s21/s24 taken but not individually viewed).

## A1b plugin rerun (cold start, toast threshold) (`a1b/result.md`)

    PASS-WITH-NOTES: rows 1 and 2 ran (row 3 skipped as briefed). No PICK-LOCK, no refusal (guard log: 0 lines matching PICK-LOCK|INPUT-LOCK|exit=89..99).
    
    # a1b result (batch P1c, Note 9 phone 1, serial 29f3cde9193f7ece), 2026-12-08 about 17:49 to 18:15 local
    
    Run folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\p1c\run\a1b\ . Guard log: adb-commands.log. Helpers: h.ps1, poll.mjs (read-only CDP poller), summ.mjs, row2b.mjs, cdp.mjs. Own ports 6271, 6272 (6271 used by cold-start.ps1's own forward, 6272 mine). Lease renewed before each step (renew exit 0 every time); never released or stop-renewed.
    
    ## Start / end state
    - Start: `net-status` -> `wifi_enabled=off associated=no validated=no`. `reverse --list` empty. `forward --list` empty at start (later the foreign `2ac80128013f7ece tcp:6311` of phone 2 appeared; never touched). `pm list packages -3`: only standing/vendor packages plus io.github.yor42.risutanium and io.github.yor42.tbdriver; nothing removed.
    - App on entry: Settings > Plugin, "No Plugins Installed" (s01-entry.png viewed).
    - End: `forward --remove tcp:6272` exit 0; `reverse --list` empty; `forward --list` only the foreign phone-2 entry; `net-status` -> `wifi_enabled=off associated=no validated=no`; no listener on 6271/6272; my pids (pids.txt) all exited. 10 plugins left installed and enabled (P1C Stress, P1C Idle 01..09; s11-end.png/s09 viewed, iframe count 10).
    - All pushed plugin files removed by exact name (fixture-push.ps1 -Remove, each verified absent by its own sha/ls check, exit 0).
    
    ## Row 1: imports, cold starts, boot-time poller
    
    ### Import route and the fold problem
    Route: one file pushed at a time with fixture-push.ps1 (-Serial 29f3cde9193f7ece), `locate-css` + `tap` on the Add plugin button, guard `pick --name <exact file>`, `tap`, then `Rm1` (remove by exact name). Every `locate-css`, `tap`, `pick` exit code was checked and the helper stopped on any non-zero. The guard `file-chooser` verb was not used. Result: every `pick` returned exit 0 `match bounds=[189,552][469,619]` (single file in the list, no fold). 11 imports in total (stress, idle-01..10).
    - One non-zero exit (observation): the first `locate-css` returned exit 2 "record the WebView screen offset first with `offset`" (a missing prerequisite in this run folder's state file, no input sent). I stopped, ran `node adbg.mjs offset --serial ... --x 0 --y 64` (exit 0, same value as P1 raw findings), and redid the import from the beginning; no tap had been sent before it.
    - After import: 3 plugins (stress, idle-01, idle-02), DOM showed 3 iframes with each srcdoc containing p1cstress/p1cidle01/p1cidle02 (all loaded = enabled); s03-three.png viewed.
    
    ### Plugin count note (deviation, say it plainly)
    The brief said "10 plugins total" and also to create idle-10. Counting stress + idle-01..09 = 10, I first imported idle-10 as well (11 plugins) and ran cold-start x3 and 3 pollers at 11 (s07-ten.png viewed: it lists 11 rows, Stress + Idle 01..10). I then removed P1C Idle 10 through the app UI (Remove -> dialog "Do you really want to remove: P1C Idle 10" -> YES; s09-after-remove.png viewed, 10 rows, 10 iframes) and re-measured at 10. Both counts are reported; 11 is an extra.
    
    ### cold-start.ps1 (guard-routed, -Runs 3 -SettleSec 20 -PortMin 6271 -PortMax 6271), ready = default signal (body has rendered text)
    Commands: `pwsh Agents\Tools\device\cold-start.ps1 -OutDir <run>\<dir> -Serial 29f3cde9193f7ece -Runs 3 -SettleSec 20 -PortMin 6271 -PortMax 6271`. Raw per run (result.json in each dir):
    
    | plugins | dir | run | am start TotalTime ms | WaitTime ms | readyHostMs | fcp | dcl | load | settled PSS KB (app + owned sandbox) |
    |---|---|---|---|---|---|---|---|---|---|
    | 3 | cold3 (verdict pass) | 1 | 209 | 211 | 2993 | 620 | 1201 | 1213 | 342427 (176704+165723) |
    | 3 | cold3 | 2 | 205 | 207 | 2380 | 580 | 1210 | 1222 | 344298 (177282+167016) |
    | 3 | cold3 | 3 | 201 | 203 | 2741 | 636 | 1179 | 1191 | 343866 (177318+166548) |
    | 11 | cold10 (verdict pass) | 1 | 211 | 212 | 2001 | 632 | 1197 | 1211 | 348491 (179096+169395) |
    | 11 | cold10 | 2 | 205 | 206 | 2365 | 608 | 1233 | 1245 | 349033 (177551+171482) |
    | 11 | cold10 | 3 | 199 | 200 | 4290 | 596 | 1216 | 1229 | 348703 (177394+171309) |
    | 10 | cold10b | - | - | - | - | - | - | - | verdict=fail reason `relaunch window force-stop exceeded 30 s`, 0 runs recorded (cold-start.log: run 1 force-stop at 18:00:59, fail at 18:01:31); not diagnosed; same command repeated once as cold10c |
    | 10 | cold10c (verdict pass) | 1 | 215 | 218 | 2007 | 612 | 1194 | 1207 | 347464 (175567+171897) |
    | 10 | cold10c | 2 | 202 | 203 | 2333 | 608 | 1215 | 1227 | 348785 (178313+170472) |
    | 10 | cold10c | 3 | 203 | 205 | 2384 | 612 | 1224 | 1237 | 347188 (177842+169346) |
    
    Medians (computed): 3 plugins amTotal 205, readyHost 2741, PSS 343866 KB; 11 plugins amTotal 205, readyHost 2365, PSS 348703 KB; 10 plugins amTotal 203, readyHost 2333, PSS 347464 KB. (A1 had 0 plugins: amTotal 207, readyHost 2373, PSS 338500.) Medians over 3 runs; readyHost varies by about 1 s run to run.
    
    ### Own poller: "Loading Plugins" and Home first content
    Method: `poll.mjs` (read-only CDP, own port 6272). Per run (function PollRun in h.ps1): `forward --remove tcp:6272`, `shell am force-stop io.github.yor42.risutanium`, 3 s wait, t0 = host epoch ms, poller started (Start-Process, polls /json/list every 20 ms), then `shell am start -n io.github.yor42.risutanium/.MainActivity`, `shell pidof ...` (loop), `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_<pid>`. The page target answered the poller at 541..1072 ms after t0 (am start returned at 177..450 ms, pidof at 317..757 ms, forward done at 411..1081 ms): it attached about 0.6 to 1.1 s after am start, not 300 ms, but before the plugin step (about 2.0 to 2.4 s). On attach it installs a MutationObserver in the page that records performance.now() plus the first 120 chars of document.body.innerText on every change, and also samples every ~25 ms. Observer page times are mapped to host ms from the attach moment (uncertainty about one CDP round trip, roughly +-20 ms). Exact string: src/ts/bootstrap.ts sets "Loading Plugins..." in LoadingStatusState; the visible boot screen shows `Loading plugins|6 / 7` (src/lib/Nexus/boot/bootProgress.ts label 'plugins'); my test is /Loading Plugins/i on innerText, which matches that label.
    
    Observed boot text sequence (all runs): `Loading...|Loading RisuTanium...` -> `Opening storage 1/7` -> `Reading your save 2/7` -> `Preparing your library 3/7` -> `Checking the app 4/7` -> `Loading plugins 6/7` -> `Applying settings 7/7` -> Home (`RisuTanium|RisuTanium|Tasks|Set up your persona|...`).
    
    Raw lists, host ms after t0 (t0 just before `am start`). "gone" = first observer event after "Loading plugins" (the next text, `Applying settings`); "visible for" = gone minus first; "Home first" = first observer event whose text holds `Tasks`/`Set up your persona`.
    
    | plugins | run | Loading plugins first seen | gone (next text) | visible for ms | Home first content |
    |---|---|---|---|---|---|
    | 3 | n3-r1 (sampled only, observer lost: it attached to the pre-navigation document) | not seen in 25 ms samples; `Checking the app` at 2069, `Applying settings` at 2148 (window) | by 2148 | < 79 | 2256 |
    | 3 | n3-r2 | 2222 | 2268 | 46 | 2502 |
    | 3 | n3-r3 | 2185 | 2230 | 45 | 2466 |
    | 3 | n3-r4 | 2175 | 2219 | 44 | 2455 |
    | 11 | n11-r1 (sampled only, observer lost) | not seen; `Checking the app` at 2216, `Applying settings` at 2262 | by 2262 | < 46 | 2512 |
    | 11 | n11-r2 | 2341 | 2437 | 96 | 2789 |
    | 11 | n11-r3 | 2339 | 2434 | 95 | 2756 |
    | 10 | n10-r1 | 2205 | 2300 | 95 | 2614 |
    | 10 | n10-r2 | 2151 | 2239 | 88 | 2546 |
    | 10 | n10-r3 | 2035 | 2122 | 87 | 2429 |
    
    Observation: "Loading plugins" is on screen about 44 to 46 ms with 3 plugins and about 87 to 96 ms with 10 and 11 plugins. Home first content comes about 250 to 400 ms after "Applying settings". n3-r1 and n11-r1 used the first poller version without the observer (it also lost its observer data); I kept the files (poll-n3-r1.json, poll-n11-r1.json) and did not redo them. Raw files: poll-*.json (changes, samples, obs). No console of the plugins' own load time was read. `am start -W` was not used by the poller (cold-start.ps1 gives that).
    
    ## Row 2: toast threshold with P1C Stress
    
    Constants read (src/ts/plugins/apiV3/pluginWatchdog.ts in C:\Projects\RisuAI\.claude\worktrees\dev-p1c-1208): HEARTBEAT_INTERVAL_MS = 5000, HEARTBEAT_SLOW_MS = 3000, WARNING_COOLDOWN_MS = 60000. The timer ticks every min(intervalMs, floor(slowMs/2)) = 1500 ms; a ping is marked slow when its round trip is >= 3000 ms (or still unanswered at >= 3000 ms at a tick); a pong's stallMs also counts as a delay; nothing is measured while the page is hidden.
    
    Method: `row2b.mjs` (CDP on own port 6272, output row2b.json / row2b.out): page-side MutationObserver plus a 200 ms setInterval that counts VISIBLE toasts (text nodes containing `is slow or not responding`, not inside `.sr-only`, element bounding box width and height > 0), logging each change with performance.now(); a rAF recorder in the host context for frame gaps; `__p1c.loop(ms)` evaluated in the plugin iframe's default context (found by `typeof __p1c`==='object', context id 12), 70 s between run starts. App in front on the Plugin page (s10-plugin-page.png), 10 plugins installed, state of the 10-plugin run after cold10c. `loop()` returns an iteration count, not a duration; the wall time of the call is the loop duration.
    
    | run | loop ms | wall ms of call | host max frame gap ms | gaps > 50 ms | visible toast | ms after loop start |
    |---|---|---|---|---|---|---|
    | a | 3000 | 3019 | 3012.3 | 2 | no | - |
    | b | 3000 | 3006 | 3009.7 | 2 | no | - |
    | c | 3000 | 3010 | 3011.8 | 2 | no | - |
    | d | 3500 | 3505 | 3508.0 | 2 | no | - |
    | e | 4000 | 4014 | 4015.4 | 3 | yes | 5684 |
    | f (extra, 5000) | 5000 | 5008 | 5004.5 | 1 | yes | 5032 |
    | g (second 5000, started 20.0 s after f started, about 15 s after f's toast appeared) | 5000 | 5013 | 5006.7 | 2 | no (watched 70 s) | - |
    
    Counts in the timeline (raw in row2b.json): in e and f the visible count went 0 -> 1 -> 2 -> 3 within 33 ms (the toast text nodes counted by my probe: the toast plus transition duplicates; the sr-only live-region span stayed at 1), then 3 -> 0 about 5.1 s later (e: 10789 ms; f: 10097 ms). In f the visible count returned to 1 at 10630 ms (0.5 s after it reached 0) and stayed until 15610 ms (5.0 s): a second visible span of the matching text in the f window. I did not identify what it was (no screenshot taken at that moment; a re-show of the same toast versus a second toast cannot be told from the counts). In e no such second span appeared in 70 s.
    Observation vs the brief: a toast appeared after the 4000 ms loop but not after 3000 or 3500 ms loops (3 of 3 and 1 of 1). The second 5000 ms loop g, 20 s after f started, produced no visible toast in 70 s (the 60 s cooldown). Toast timing: visible 5.0 to 5.7 s after loop start, i.e. after the loop returned.
    Interpretation (separate): a loop shorter than about 3.5 s did not push the ping round trip over 3000 ms in these four tries, because the ping is queued behind the loop and the round trip is the remaining loop time; I did not instrument pings, so the exact crossing point between 3500 and 4000 ms is not established.
    
    ## Row 3
    Skipped, as the brief says.
    
    ## Deviations and guard notes
    1. First `locate-css` exit 2 (offset not recorded), recovered with `offset` as above; no input sent.
    2. 11 plugins imported before the 10-count measure (see "Plugin count note").
    3. cold10b verdict=fail (0 runs, force-stop window); cold10c is the same command rerun once.
    4. n3-r1 and n11-r1 poller runs lack observer data (see table).
    5. Commands used outside the brief's list: `shell am force-stop io.github.yor42.risutanium` (own package), `forward --remove tcp:6272`, `offset`, guard `locate-css` / `tap` / `pick`, fixture-push.ps1 push and -Remove, cold-start.ps1 (its own guard logs under cold3\adb, cold10\adb, cold10b\adb, cold10c\adb), CDP reads and DOM taps limited to the app UI (Menu, Settings, Plugin, Add plugin, Remove, YES). No settings, accounts, keys or Wi-Fi tiles touched.
    6. Screenshots viewed: s01-entry, s02-after-import1, s03-three, s07-ten, s09-after-remove; s04, s05, s06, s08, s10, s11 taken, not individually viewed (DOM text was the evidence for those steps).
    7. Wall time: about 26 minutes.
    
    ## Rows
    Row 1: ran (3, 10 and an extra 11 plugin counts; poller attached about 0.6 to 1.1 s after am start, before the plugin step). Row 2: ran, including the second-toast check (g) and one unexplained second visible span in f. Row 3: skipped as briefed.

## A2 allocate until failure (`a2/result.md`)

    STATUS: COMPLETE (row A2 ran; steps 1-4 done; plugin-list DOM read via UI not done, see Open items)
    
    # Row A2 - V3 plugin allocation until failure (Note 9 phone 1, serial 29f3cde9193f7ece)
    Run folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\p1c\run\a2\  Own ports 6271,6272. All adb through adbg (log: adb-commands.log). Lease renewed before each step (all exit 0); never released.
    Clock note: host UTC vs device logcat local differ by about +9 h and ~10 s skew; host times below are UTC, logcat times device-local.
    
    ## Summary
    - `__p1c.until()` in the P1C Stress iframe did not return and did not throw within the 120 s window. The WebView sandbox renderer grew to ~1.65 GB PSS in ~10 s, held, then the renderer died (CDP `Inspector.detached`, reason "Render process gone.") at 09:16:57Z, 57 s after the call.
    - The app's own RendererLoss handler logged `action=RELAUNCH`, then killed the app process (SIG 9) and the app restarted itself (new pid) to the Home screen. No error page or notice was visible in any screenshot.
    - After recovery, 10 plugin iframes were present again and one had `__p1c` (P1C Stress loaded). Same after a manual force-stop plus relaunch.
    - No iteration count: the call never returned a value.
    
    ## Commands and observations
    1. Start. `net-status` -> `wifi_enabled=off associated=no validated=no`. `reverse --list` -> empty (exit 0). `shell pidof io.github.yor42.risutanium` -> 22924 (app already running, showing the Plugin list). Screenshot `a01-home-before.png` (viewed): Plugin page with P1C Stress and P1C Idle 01..09 visible.
    2. Step 1: `forward --remove tcp:6272` (exit 1, no listener, expected), `shell am force-stop io.github.yor42.risutanium`, `shell am start -n io.github.yor42.risutanium/.MainActivity`, `pidof` -> 24088, `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_24088` (exit 0). Screenshot a02/a03 viewed: Home with empty state "Your first story starts here / Create a character" (the phone has no characters; the Characters count baseline is 0 and I have no earlier count to compare against, so "unchanged" is not proven, only that it is empty before and after).
       Contexts (ctx-before.json): host page frame ctx id 1 (http://tauri.localhost/), 10 `about:srcdoc` plugin iframes, ctx ids 12..21; `typeof __p1c` = object only in ctx 12 (P1C Stress iframe), undefined in the other 9. Host heap before (performance.memory): used 35.1 MB, limit 1.53 GB. `Object.keys(__p1c)` = loop,buf,objs,until.
    3. Step 2: pollers started (pss.mjs: `dumpsys meminfo io.github.yor42.risutanium` plus `ps -A` renderer pid plus `dumpsys meminfo <renderer pid>` about every 3 s -> pss.tsv; tg.mjs: /json/list every 2 s -> targets.tsv); until.mjs evaluated `__p1c.until()` in ctx 12 with CDP timeout 120000 at 09:16:00.116Z (until.log).
       Observed PSS (kB): renderer 160,801 before; 385,024 at +0.4 s; 1,044,088 at +3.5 s; 1,375,628 at +6.6 s; 1,546,167 at +9.8 s; peak 1,667,464 (09:16:28Z); about 1.63-1.65 GB held until 09:16:51Z; 854,613 at 09:16:54Z; new renderer pid 24882 at 133-176 MB afterwards. App (browser) process PSS 177-178 MB steady, peak 207,565 kB right after the restart (new pid 24828, 09:17:01Z).
       targets.tsv: one `page:http://tauri.localhost/` target every 2 s until 09:16:57.030Z; `fetch failed` from 09:16:59.056Z onward (the forward was bound to the old pid's devtools socket; not re-forwarded until later). until.log last event: `detached`, reason "Render process gone." at 09:16:57.490Z. No `until-returned`, no RangeError, no `Inspector.targetCrashed`, no ctxDestroyed event recorded. Host heap after: not read (target gone).
       Classification (observation): renderer kill, not an iframe-only death (all 11 contexts went with the page target); app process died and restarted; not a caught RangeError; the call hung until the renderer died.
    4. Step 3 recovery. Screenshots b02-t01..t06 (every ~5 s from 09:16:12Z) all Home; b02-t07 (09:16:57Z device frame), t08..t14, c01-now viewed (t07, t09, c01): identical Home screen, no white page, no error, no notice. The sampled frames at t01-t06 were taken before the kill and also show Home (the allocation was running in the plugin iframe; the screen was not on the Plugin page after the force-stop relaunch). Process alive check: `pidof` -> 24828 (new) after the event; later 25441 after the manual relaunch.
       Automatic recovery (no manual relaunch): `forward` to new pid 24828 exit 0; ctx-after-recovery.json: 10 iframes in DOM (`iframes:10`), `__p1c` object in exactly 1 context, undefined in 10 (host + 9 idle) -> P1C Stress and the 9 idle plugins loaded again; Home page text rendered.
       Manual relaunch: `am force-stop`, `am start -n .../.MainActivity`, `pidof` -> 25441, forward exit 0; ctx-after-manual-relaunch.json: the same counts (`__p1c` object x1, undefined x10); Home text rendered. Screenshot d01-plugin-list.png (viewed) shows Home, not the plugin list (the navigation attempt failed, see below).
       Plugin enabled state: not read from the plugin list. Indirect evidence only: 10 plugin iframes present and P1C Stress's `__p1c` present after both recoveries.
       Navigation attempt to the plugin list (NavPlugin helper): `locate-css` returned exit 2 ("record the WebView screen offset first with `offset`"), the following `tap` returned exit 99 ("no locate record") three times; no input reached the phone (all refused). I did not run `offset` or retry; stopped there. The brief's rule was to stop after a non-zero locate/tap exit; my helper looped through its three tap attempts before I stopped (all refused, none sent).
    5. Step 4 logcat (`logcat -d --pid=24088`, saved logcat-pid24088.txt; also logcat-pid24828.txt), key lines (device time):
       - 18:17:06.155 W cr_ChildProcessConn: onServiceDisconnected (crash or killed by oom): pid=24140
       - 18:17:06.257 E chromium: aw_browser_terminator.cc:176 Renderer process (24140) crash detected (code 5).
       - 18:17:06.288 W RendererLoss: renderer gone: didCrash=true action=RELAUNCH
       - 18:17:06.335 W RendererLoss: outcome: durable=true ok=true relaunchCalled=true
       - 18:17:06.335 I Process: Sending signal. PID: 24088 SIG: 9
       Filters for lowmemorykiller / OOM / "low memory" in that pid's log: no lines. No other app's content read.
    6. End. `forward --remove tcp:6272` exit 0; `reverse --list` empty; `net-status` -> `wifi_enabled=off associated=no validated=no`; app running pid 25441 on Home. Own pollers (pss 61532, tg 68508) stopped by pid; until.mjs (52448) already exited. No foreign reverses seen.
    
    ## Interpretation (kept separate)
    - The ~1.65 GB renderer PSS plateau before death on this device is consistent with a native allocation or OS-side kill, but the log does not name a low-memory killer reason; only "crash detected (code 5)". The kill reason beyond that is UNCERTAIN.
    - The build contains a RendererLoss recovery path (RELAUNCH, durable=true ok=true) that restarts the app to Home on its own; no user-facing notice was observed.
    
    ## Incidents / deviations
    - `dumpsys meminfo com.google.android.webview:sandboxed_process0:...` (renderer by name) was refused with exit 89 (DZ-11, content*); I did not retry that form and used the numeric-pid form (`dumpsys meminfo <pid>`, exit 0) instead of a variant of the refused one.
    - I deleted my own short pss self-test output (pss.tsv, 3 data rows) while the real pss poller had just started; the 3 sample rows are quoted here: 2026-12-08T09:15:23Z app 180,310 kB renderer 160,801; 09:15:27Z 179,682 / 160,833; 09:15:30Z 178,622 / 157,309. The header row of pss.tsv is absent in the kept file (columns: time, app pid, app PSS kB, renderer pid, renderer PSS kB).
    - Navigation helper continued through refused tap calls (see step 4); no input was sent.
    
    ## Open items
    - Plugin enabled state not read from the plugin list UI (would need `offset` recorded first); Characters count baseline not available (0 characters before and after).
    - Host JS heap after the kill was not readable.
    
    ## Files
    until.log, until.out/err, pss.tsv, targets.tsv, ctx-before.json, ctx-after-recovery.json, ctx-after-manual-relaunch.json, logcat-pid24088.txt, logcat-pid24828.txt, adb-commands.log, pids.txt, screenshots a01-a03, b01-t12, b02-t01..t14, c01-now, d01-plugin-list.

## B S5 rows, first attempt (`b5/result.md`)

    STATUS: PARTIAL (D7, S5-U1, S5-U2, D8b same-origin ran; D8a, D9b, D8b other-origin, S5-U3, S5-U4 not run)
    
    # Batch P1c b5 result (Note 9 phone 1, serial 29f3cde9193f7ece, release APK bbe09474b)
    
    ## Summary
    - Run folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\p1c\run\b5\ ; guard log adb-commands.log; mock log mock.jsonl (38 lines); helpers h.ps1 / h2.ps1 / cdp.mjs / type.mjs; screenshots s01..s39 (viewed where cited).
    - Wi-Fi: net-status start `wifi_enabled=off associated=no validated=no` (exit 0); end identical. No guard exit 89/92/93/95/97/98/99 anywhere (grep of log for exit=8x/9x: 0). One locate exit=6 ("another element covers its centre", Signed-in notice on top): stopped, screenshot s31 viewed, dismissed the notice by a fresh locate+tap, then continued.
    - Setup: `reverse --list` empty at start; `pm clear` (allowed, Success); launched via `am start -n .../.MainActivity`; `forward --no-rebind tcp:6271 localabstract:webview_devtools_remote_25830`; `reverse tcp:6281 tcp:6281` and `tcp:6283 tcp:6283` (6282 not used). Mock started with spawn: `node mcp-as.mjs --mcp-port 6281 --as-port 6281 --other-port 6283 --log <run>\mock.jsonl` (pid 58072, in pids.txt, killed at end). Offset recorded `offset x=0 y=63` (checked: tap on the first dialog's OK worked). Taps always via locate-css + tap; text via CDP Input.insertText (type.mjs).
    - End: `reverse --remove tcp:6281`, `tcp:6283`, `forward --remove tcp:6271` (all exit 0); `reverse --list` empty; `forward --list` empty; ports 6271/6281/6283 not listening; mock pid gone.
    - Harness deviations (disclosed): the workspace picker and task-preset picker are native selects, set by CDP `value` + `change` event (no tap); the Utility-mode entry was the home card "Utility" button.
    - Harness error (superseded attempts): in D8b my first two paste attempts (log lines at 09:28:40-09:29:44, screenshots s28, s29) failed with "That is not the sign-in return address" because my own tagging replaced the id `alert-input` of the dialog's text field (the app reads `document.querySelector('#alert-input')`). Those two attempts are not app behaviour. After restoring the id the paste worked (s30 and later).
    
    ## Row D7 (360 px layout): INCONCLUSIVE (layout parts observed, the run part not exercised)
    Steps and observations:
    - Utility > Manage workspaces > New workspace > Server library; Filesystem starter with folder `/sdcard/synthetic` > starter Add. Notice `Added "Filesystem".`
    - Library (s11 viewed): Filesystem card shows `Program (stdio)` and `Desktop app only`; starter card also shows `Desktop app only`.
    - Add sheet ("Add a server from the library", s09 viewed): Filesystem shows `Program (stdio)` and the command line, with an enabled Add button. OBSERVATION: it does NOT show the text "Desktop app only" (McpServerSheet.svelte has no such text; PLAN-S5.md line 81 expects it in the sheet).
    - After Add: workspace "Servers" section shows `Filesystem | Enabled | Desktop app only | Remove`; no "Ask again" text anywhere on the page (`body.innerText.includes("Ask again")` false).
    - Layout (CDP, dpr 2.625, innerWidth 411): scrollingElement scrollWidth 411 = clientWidth 411 (also with the library open). Buttons/inputs measured by getBoundingClientRect in the Servers section and the library: all heights 44.0 CSS px (about 115 device px); widths 60.6 to 270.9 CSS px.
    - NOT exercised: "running asks nothing and shows the desktopOnly notice" (see D8a/D9b attempt below: a run could not be started with the preset I could create).
    
    ## Row S5-U1 (LAN address): PARTIAL / INCONCLUSIVE
    - Added http server `LanTest` at `http://192.168.1.2/mcp` (saved, listed with `HTTP`).
    - Editor > Sign in: prompt "Let LanTest connect to 192.168.1.2 on your local network? Its requests, and any secrets saved for it, are sent to 192.168.1.2." (s15 viewed; names the host). Buttons NO / YES.
    - NO: dialog closed, "Local network access" checkbox stayed unchecked, no notice (s16). Wi-Fi is off, so "server logs nothing" is not observable here.
    - Sign in again, YES: checkbox became checked and the notice "Sign-in to LanTest did not finish. Try again." appeared (s17 viewed). OBSERVATION: the clear-text confirmation did NOT come next; the flow ended with the failed notice (the host is unreachable; the probe appears to come before the clear-text confirm, which in D8b appeared after three discovery requests). Sign-in not completed.
    
    ## Row S5-U2 (secret field): PARTIAL (the "Changed" label not found)
    - Added http server `McpLoop` at `http://127.0.0.1:6281/mcp` with secret row name `tok`, "Sent as" Bearer token (default), value typed via CDP into the password field (synthetic, 13 chars; value never written to a file or output). Saved.
    - Reopened editor (Edit): the value field is `type=password`, value length 0, placeholder `Saved`; buttons `Clear` and `Remove` next to it.
    - CDP read of stored record (import of database.svelte chunk, DBState; booleans/lengths only): secrets[0] = {slot:"tok", use:"bearer", key typeof string and empty (len 0), keyWrapped present, len 68}; no plaintext in `key`.
    - Typed a new value (13 chars) into the field: field still masked, placeholder `Saved`; no text "Changed" (en.ts has `Changed` only as a workspace-section state label, not an editor label) and none of "Saved/Not set/Enter again" in body text (those are placeholder strings). The final typed character is briefly visible in the screenshot (s22 viewed; Android keyboard echo of the last character). Cancelled the editor without saving; re-read: still key '' and keyWrapped len 68 (unchanged).
    
    ## Row D8b (same-origin, AS port 6281 = MCP port): PASS for the observed items; the other-origin AS observation NOT RUN
    - Added `OauthSrv` at `http://127.0.0.1:6281/mcp` (no secret). Sign in: three discovery requests in mock.jsonl (POST /mcp, GET /.well-known/oauth-protected-resource/mcp, GET /.well-known/oauth-authorization-server), then the clear-text confirm "OauthSrv uses an unencrypted connection, so sign-in tokens are sent without encryption. Continue?" (s23 viewed).
    - Decline (NO): no further request in mock.jsonl (still 4 lines: ctl + 3 discovery), no notice.
    - Accept (YES): POST /register, GET /authorize, and the device browser (Samsung Internet) came to the front showing a failed page for 127.0.0.1 (s25 viewed). I only pressed nothing in the browser and brought the app back with `shell am start -n io.github.yor42.risutanium/.MainActivity` ("task brought to the front"). The app showed the paste dialog ("Sign in through your browser. When the page then fails to load, copy its full address and paste it here.", Input, OK/Cancel).
    - Pasted the `GET /__last_authorize` address via CDP Input.insertText (132 chars) > OK: POST /token (formFields grant_type, code, redirect_uri, client_id, code_verifier, resource; hasAuthorization false), then notice "Signed in to OauthSrv." and the editor shows `Sign out` next to `Sign in` (s30, s31 viewed).
    - Sign out: "Signed out of OauthSrv." Sign in again, pasted the `/__tamper_last` address: notice "That address belongs to another sign-in attempt. Start the sign-in again." (flag `another sign-in` true), no POST /token in mock.jsonl after it (s32 taken, text confirmed through innerText). Refused as expected.
    - Sign in again with the valid address: POST /token, `Signed in`/`Sign out` shown. CDP read of the record: secrets = oauth-refresh (key '' len 0, keyWrapped present len 96) and oauth-client-secret (key '' , keyWrapped absent); no plaintext.
    - Added OauthSrv to the workspace: Servers section shows `OauthSrv | Enabled | Remove`.
    - The "next run lists tools with a bearer (hasAuthorization true)" part NOT RUN (see below). Other-origin AS (6282): NOT RUN (time).
    
    ## Rows D8a (refresh) and D9b (307): NOT RUN
    - Reason: tool listing happens only at a Utility run (utilityConversation `listWorkspaceServerTools`, after `utilityRefusal`). I created a task preset `synthpreset` with model Ollama > Local; Send then showed "Utility supports OpenAI-compatible, Anthropic and Google models only." and no listing request reached the mock (mock.jsonl unchanged after Send, 38 lines total). A supported-model preset was not tried because the ~30 minute budget was reached. No `/__ctl` mode was set, so no refresh, invalid_grant, down or 307 observation exists.
    
    ## Rows S5-U3 and S5-U4: NOT RUN
    - S5-U3 needs a desktop build (per brief). S5-U4 (remove a server used by two workspaces) not run: only one workspace was created.
    
    ## State left on the phone
    - App data with synthetic content: workspace "Workspace", servers Filesystem/LanTest/McpLoop/OauthSrv (OauthSrv signed in, dead mock), task preset `synthpreset` (Ollama Local). Lease not released (orchestrator does it).

## B2 first attempt (stopped at first locate) (`b5b/result.md`)

    STATUS: STOPPED EARLY (no row ran; stop rule hit on locate-css exit 6; no tap was ever sent)
    
    # Batch P1c b5b result (Note 9 phone 1, serial 29f3cde9193f7ece)
    
    ## Summary
    - Rows D8b remainder, D8a, D9b, D7 run half, S5-U4, D8b other-origin: all NOT RUN.
    - Reason: the first tap target (Sidebar button, to reach Settings > Chat Bot and set the Custom API model/URL needed for a Utility-supported preset) failed `locate-css` with exit 6 (`element not fully inside the viewport`). Per the brief ("stop on every non-zero exit of locate-css/tap/pick, send no further input") I stopped. No tap, pick, key or text input was sent after that.
    - An earlier locate-css in the same step returned exit 2 (`record the WebView screen offset first with offset`): the b5b run folder had no state.json. I ran `offset --x 0 --y 63` (the value b5 recorded; not an input to the app), then relocated, which gave exit 6. Disclosed as a second non-zero locate exit.
    - One unneeded input: `shell input keyevent KEYCODE_BACK` (via the guard, exit status not captured by my script) sent before the first screenshot, intended to close an assumed overlay. The page afterwards still showed the Utility screen (CDP read: buttons Sidebar, Back, Edit task presets, ...; screenshot s02 viewed), so no observable navigation change.
    
    ## Setup (commands via the guard, all exit 0 unless noted)
    - net-status start: `wifi_enabled=off associated=no validated=no` (exit 0). `reverse --list` start: empty. `pm list packages -3`: standing packages, io.github.yor42.risutanium and io.github.yor42.tbdriver present, no dev.risu.* helpers.
    - Started (spawn, hidden) mock MCP/AS `node ...\p1c\mock\mcp-as.mjs --mcp-port 6281 --as-port 6281 --other-port 6283 --log <run>\mock.jsonl` and mock OpenAI `node ...\mock-openai.mjs --port 6284 --log <run>\openai.jsonl`; pids in pids.txt (41496 and 37600); ports were free beforehand. `/__ctl?reset=1` 200, `/__ping` 200.
    - `reverse tcp:6281 tcp:6281`, `tcp:6283 tcp:6283`, `tcp:6284 tcp:6284` (exit 0). `am start -n .../.MainActivity` (task brought to front). pidof 25830 (same process as batch b5). `forward --no-rebind tcp:6271 localabstract:webview_devtools_remote_25830` exit 0.
    - Screenshots s01, s02 viewed: the Utility chat screen (token cap field, text "list tools" in the message box, Send / New conversation), lower half of the screen blank.
    - CDP text read: workspace "Workspace" with servers Filesystem (Enabled, Desktop app only), OauthSrv (Enabled); library lists Filesystem, LanTest, McpLoop, OauthSrv; task preset select shows `None` and `synthpreset`.
    
    ## Finding from source reading (observation, no device input)
    - `utilityRefusal` (src/ts/process/utility/utilityConversation.svelte.ts) judges `reverse_proxy` by `db.customAPIFormat`; the proxy URL and key are only editable in Settings > Chat Bot while the main or sub model is Custom API (BotSettings.svelte). A Utility-supported preset therefore needs Settings > Chat Bot > Model = Custom API, URL `http://127.0.0.1:6284/v1`, then the preset model = Custom API (as batch P1 did, Agents/Findings-2026-12-08-dev-p1-raw.md lines 80-90).
    
    ## End state
    - `reverse --remove` for 6281, 6283, 6284 and `forward --remove tcp:6271`: all exit 0; `reverse --list`: empty; net-status end: `wifi_enabled=off associated=no validated=no` (exit 0). Both mock pids stopped; ports 6271/6281/6283/6284 not listening. mock.jsonl holds 1 line (the reset ctl request); openai.jsonl none.
    - Phone state unchanged from the end of b5 (no pm clear, no settings changes). Lease not released.
    - Helpers copied to the run folder (h.ps1, h2.ps1 with run path and port list changed; cdp.mjs, type.mjs unchanged).
    
    ## What the next run needs (not an acceptance judgment)
    - The Sidebar button was off-screen after the page had scrolled; a locate needs `scrollIntoView` on the target first (b5's TapText did this; my aria-label tag expression did not). Rows still owed: all of the list above.

## B2 second attempt (`b5b/try2/result.md`)

    STATUS: COMPLETE (all b5b rows ran; per-row verdicts below)
    
    # Batch P1c b5b try2 result (Note 9 phone 1, serial 29f3cde9193f7ece, release APK of bbe09474b)
    
    Run folder C:\Users\yor42\AppData\Local\Temp\risu-b715\p1c\run\b5b\try2\ . Guard log adb-commands.log; mock logs mock.jsonl (MCP+AS same origin 6281), mock2.jsonl (AS 6282), openai.jsonl (mock OpenAI 6284); screenshots s01..s37 (those cited were viewed; others read through CDP text); helpers h.ps1 h2.ps1 h3.ps1 (derived from b5's, with scrollIntoView before every locate-css), cdp.mjs, type.mjs. First attempt files in the parent folder b5b are kept.
    
    ## Summary
    - net-status start and end: `wifi_enabled=off associated=no validated=no` (exit 0 both). `reverse --list` at start: empty. At end: reverse --remove for 6281, 6282, 6283, 6284 and forward --remove 6271 all exit 0; `reverse --list` empty. Mock pids stopped (3 pids recorded; one already stopped when I restarted the mock with --as-port 6282). Ports not listening.
    - Guard log: 0 exits of 8x/9x. locate-css non-zero exits: one exit 6 ("another element covers its centre") after the OauthSrv sign-in, caused by the "Signed in to OauthSrv." notice dialog on top (screenshot s25 viewed); I dismissed it with a fresh locate/tap on OK, then continued. No other non-zero locate/tap/pick exit in try2. (First attempt in b5b: exit 2 and exit 6, see ../result.md.)
    - Setup done through the UI (not hand edits): Settings > Chat Bot > Model = Custom API, URL `http://127.0.0.1:6284/v1`, key `sk-synthetic` (typed through CDP, saved; never printed), Format showed OpenAI Compatible; then in Edit task presets, `synthpreset` model changed Ollama Local -> Custom API. This changes the phone's main chat model setting to Custom API (left as is). Mock OpenAI answered 200 each send; its log shows `auth:true` and body sizes 3038 (first send) rising to 3751.
    - Harness error (superseded, not app behaviour): my first paste attempt in D8b (09:42:36) inserted an empty string because `/__last_authorize` answered `{"error":"no authorize yet"}`; the app answered "That is not the sign-in return address..." (s22 viewed). Cause: the phone still held the OAuth client registration from before the mock restart, so the app skipped POST /register and the mock refused the unknown client at /authorize (log: GET /authorize twice, no register). After Sign out and Sign in again, POST /register appeared and the paste worked.
    - Native selects (workspace, task preset) were already set; no select was changed.
    - Disclosure: all mock log lines carry method/path/hasAuthorization/formFields only; the log has no JSON-RPC method names and no response status.
    
    ## D7 run half (Filesystem enabled in the workspace, Utility send): FAIL on the notice, PASS on the rest
    - Commands: typed "list tools" earlier left in the box; Send tapped (locate-css + tap, exit 0).
    - Observation: the reply arrived within ~1 s ("[mock-reply] Hello from the mock endpoint..."), no consent dialog and no other dialog (s16 viewed). `body.innerText.includes("Ask again")` false. The text "Filesystem runs only in the desktop app." (en.ts servers.desktopOnly) appears nowhere in the page after Send (indexOf -1, polled about 3 s after Send and later). The workspace Servers row still shows `Filesystem | Enabled | Desktop app only | Remove`.
    - Source read (no device input): `listWorkspaceServerTools` returns the desktopOnly notice and `utilityConversation.serverNotices` is assigned; no .svelte or other non-test file under src reads `serverNotices` (grep over src, 6 hits, all in utilityConversation.svelte.ts), so nothing renders it in this build. This is an observation of source, not a verified cause.
    
    ## D8b remainder (OauthSrv with bearer lists tools): PASS (with the tools/list part inferred from request count)
    - The mock had been reset at the start; OauthSrv stale. A send first made `POST /mcp auth=true` then `POST /token` refresh_token, and OauthSrv showed `Sign-in needed` (refresh refused, as the mock had no such token).
    - Sign in again (Edit > Sign in): discovery 3 requests, clear-text confirm shown (`unencrypted`), YES, browser opened, app brought back with `shell am start -n .../.MainActivity`, paste dialog shown; the failed first attempt is described above; after Sign out and a new sign-in: POST /register, GET /authorize, GET /__last_authorize via host, paste of 132 chars via Input.insertText, OK; POST /token (grant_type, code, redirect_uri, client_id, code_verifier, resource; hasAuthorization false); notice "Signed in to OauthSrv." (s25 viewed).
    - Send "list tools again": mock.jsonl `POST /mcp hasAuthorization:true` three times (09:44:07.950, .994, 09:44:08.046) before the OpenAI request (bodyBytes 3385, messages 3, up from 3038 and 1). Observation: the JSON-RPC method is not in the log; three bearer POSTs are consistent with initialize, initialized and tools/list, but that is inference. Whether the OpenAI request carried the `echo` tool is not in the openai log (it records sizes only).
    
    ## D8a (refresh) : observations differ from the expected "exactly one refresh" (short mode), PASS on the invalid_grant half, down half partly
    - `/__ctl?token_mode=short` (ttl 2 s), sign in again (POST /token code exchange 09:45:01), waited ~30 s, send: log shows `POST /token (refresh_token)` then `POST /mcp auth=true`, repeated three times (09:45:31.007 / .089, .125 / .158, .192 / .227): THREE refresh requests, each followed by a bearer /mcp. No dialog, no browser. OauthSrv stayed `Enabled`, no `Sign-in needed` (Servers text read, Rec3).
    - Extra check, not in the brief: `token_mode=ok&access_ttl=20`, sign in again, wait 24 s, send: again three `POST /token refresh_token` interleaved with three `POST /mcp auth=true` (09:48:54.518 to .761). So with a 20 s lifetime the count is still three refreshes per send.
    - `token_mode=invalid_grant`, then send (09:46:12.775): ONE `POST /token (refresh_token)`, then OauthSrv shows `Enabled | Sign-in needed`; CDP read (booleans/lengths only) of the record: `oauth` kept (keys at,clientId,tokenUrl,url; clientId length 39), `oauth-refresh` slot keyWrapped present false (length 0), key empty; `oauth-client-secret` unchanged (wrapped absent). Refresh slot cleared, oauth kept.
    - Re-sign-in (short mode, Signed in), then `token_mode=down` (mock destroys the socket), wait 3 s, send (09:47:07.954): one `POST /token refresh_token`, no `/mcp`; OauthSrv row shows `Enabled`, NO `Sign-in needed`; record afterwards: oauth keys same, refresh keyWrapped present (len 96). Observation: everything kept; the expected needs-sign-in state was not shown for the down case.
    
    ## D9b (307 token redirect): PASS for no request at 6283 and tokens kept; the notice was not seen
    - `token_mode=redirect307`; the app still held a signed-in record with an expired token; reverse 6283 was in place. Send "redirect test": log `POST /token (refresh_token)` at 09:47:34.251 on port 6281 and nothing else; grep of the whole mock.jsonl for `"port":6283`: 0 hits. Mock source (read) answers this mode with `writeHead(307, location http://127.0.0.1:6283/token)`; the log itself carries no status, so the 307 is from source, not the log.
    - After: oauth record unchanged (keys, clientId length 39), refresh keyWrapped present (len 96); OauthSrv `Enabled`, no `Sign-in needed`. No notice text appeared on the page (the UI has no renderer for the server notices, see D7 source read).
    
    ## S5-U4 (remove a server used by two workspaces): PASS
    - Created a second workspace (both are named "Workspace"), added OauthSrv to it via Add server from library. Library > OauthSrv > Remove: dialog (s34 viewed) "Remove the server "OauthSrv" and its saved secrets? These workspaces use it and will show it as missing: Workspace / Workspace. This can't be undone." Two names listed (identical names, so the screen does not tell them apart). YES.
    - Both workspaces then show `(unnamed) | Missing | This server is no longer in the library. Remove it, or add it again from the library.` (second workspace Servers text and first workspace Servers text read; first still lists `Filesystem | Enabled | Desktop app only`).
    
    ## D8b other-origin AS (optional): ran
    - Mock restarted with `--mcp-port 6281 --as-port 6282 --other-port 6283 --log mock2.jsonl`, `reverse tcp:6282 tcp:6282`, new http server `OtherAs` at `http://127.0.0.1:6281/mcp`, Edit > Sign in.
    - Observation (s36 viewed): dialog "OtherAs named an address the app will not use (127.0.0.1:6282). Sign-in canceled." mock2.jsonl: POST /mcp and GET /.well-known/oauth-protected-resource/mcp only (no request to 6282, no register, no authorize).
    
    ## State left on the phone
    - Main model setting Custom API with proxy URL http://127.0.0.1:6284/v1 and a saved synthetic key; `synthpreset` now Custom API; two workspaces named "Workspace" (second has an unnamed Missing server; first has Filesystem and a Missing entry); library servers Filesystem, LanTest, McpLoop, OtherAs. OauthSrv is removed from the library. Lease not released.

## C #205 first pass (classic chat screen) (`c205/result.md`)

    STATUS: PARTIAL. D3 observation recorded (diagnostic, see caveat), D5 INCONCLUSIVE, D7 NOT RUN. KEY CAVEAT: the chat on screen is the classic chat screen, not the new chat shell.
    
    # c205 result (#205 D3, D5, D7), Note 9 phone 1, run folder C:\Users\yor42\AppData\Local\Temp\risu-b715\p1c\run\c205\
    
    ## Summary
    - Rows run: D3 (route a: CDP touch fling + screencast frame differencing), D5 (CDP touch flings), D7 attempted (no route). Not run: nothing else.
    - CAVEAT (observation): in the DOM read after opening chat "C664 N600" there is NO `[data-part=chat-shell]`, no `article` element, no `[data-part=chat-message-container]`, no `[data-part=chat-scrubber]`. The rows have class `chat-message-container` with `data-chat-index` on an inner `div.risu-chat`, and the scroller class is `flex-1 min-h-0 w-full flex flex-col-reverse overflow-y-auto relative default-chat-screen` (classic default chat screen). `[data-part]` values present: overlay-close-arrow, chat-messages, toast-host, toast-live-polite, toast-live-assertive, quit-pill-region. localStorage had no key matching shell/chat. Interpretation (mine, unverified): this release build rendered the classic list, so loads below may not come from ShellMessageList.loadOlder/olderPrefetch.ts; the numbers are what the device did, not proven to be the shell's behaviour. I did not look for or toggle any setting that switches the shell on (not asked; localStorage hand-edit is forbidden).
    - Viewport: scroller clientHeight 726, window innerWidth 411 x innerHeight 773, DPR 2.625. Offset record: `offset --x 0 --y 64`.
    
    ## Setup (all exit 0)
    - Fixture built on host from Agents\Tools\save-gen\make-chat-scene-fixture.mjs: `node ...make-chat-scene-fixture.mjs --out <run>\fx --plain-fetch off` -> c664-scene.bin 321705 B, SHA-256 49D58DF48A92DC63272B4F80AA330CBE62E41CA19EE9D3CAC3F14FD2F7FD37F0 (5 characters; no --messages-n10k; the p1b host copy was not found at its fx path). The p1b hash D0527EF7 is therefore not this file.
    - net-status start: `wifi_enabled=off associated=no validated=no`; `reverse --list` empty; `forward --list` empty.
    - `shell pm clear io.github.yor42.risutanium` -> Success. fixture-push.ps1 -Serial 29f3cde9193f7ece: verdict=pass (sha verified on device). `shell touch`, MEDIA_SCANNER_SCAN_FILE broadcast result=0. `am start -n io.github.yor42.risutanium/.MainActivity` pid 21191; `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_21191`.
    - UI: dialog OK, English radio, Restore a backup, YES, YES (s03, s04 viewed), `pick --name c664-scene.bin` -> `match bounds=[189,552][509,619]`, `tap` exit 0; import ok (s05 viewed: Characters (5), info dialog dismissed with OK). Chat "C664 N600" opened by tagging its element with a CDP DOM id (`c205-n600-0`), scrollIntoView, locate-css + tap (s06 viewed). Start state: 30 mounted rows, scrollTop 0 (negative toward older), scrollHeight 28000.
    - Fling tool: fling.mjs in the run folder. It writes ONE setup scrollTop (old top + N css px), then sends CDP `Input.dispatchTouchEvent` touchStart/touchMove/touchEnd (x 200, finger moving down = older) with synthetic timestamps while polling `Runtime.evaluate` (scrollTop, scrollHeight, mounted count) about every 12-30 ms; screencast (`Page.startScreencast` jpeg, 411 wide) in d3a/d3b. an.mjs estimates per-frame vertical content shift (SAD over rows 170-650). Raw data per trial: f-<tag>\raw.json (+ frames\ for d3a, d3b); sum.mjs prints per-trial load/gap/step summaries.
    
    ## D3 stall begins while the compositor offset is above 0: PASS (diagnostic, route a; caveat above)
    Observations (two trials with screencast):
    - d3a (start 3500 px above old top, touch 130->745 in 8 steps, 1 ms synthetic): last answered main-thread poll before the stall at host 988 ms: scrollTop -40210 (old top -40391, 181 px above). Next answered poll at 1251 ms (gap 263 ms) shows rows 45 -> 60 and scrollTop -40316, then -40391 (old top) held. Screencast frames kept arriving every 12-20 ms through the gap start: frame shifts at 1002..1049 ms were 108, 106, 105, 75 px (cumulative from the fling start 3196 -> 3482 px); fling start was -36891, so the frame-integrated compositor position was about -40087 at 1002 ms (about 300 px above top) and about -40373 at 1049 ms (about 18 px above top); no further frames until 1389 ms (shift 0, identical). Frame time vs poll time alignment is uncertain by about one frame (about 100 px at 6 px/ms).
    - d3b (start 5000 px above): one mid-fling gap at 784-1153 ms with no load (mounted count unchanged, scrollTop jumped -52411 -> -54694 across the gap; frame integration is invalid across it because frames were dropped) and the load gap at 1239-1505 ms: last poll before it -55088 (153 px above old top -55242); after it rows 60 -> 75, scrollTop -55164 then old top -55241. Frames during 1266-1313 ms (75, 74, 72, 6 px) show the compositor still moving through the first part of the gap and stopping at the top at 1313 ms.
    - In both, the main-thread stall began with the compositor offset still above 0 (about 150-300 px above the old top by the two readings, resolution about one frame); the compositor reached the top during the stall.
    Interpretation (mine): matches D3 PASS for the list that is on screen; the attribution to ShellMessageList's trigger is not established (caveat).
    
    ## D5 one long fling across several loads: INCONCLUSIVE
    Observations (guard-independent CDP touch flings; fling travel measured by main-thread scrollTop):
    | trial | start above old top | touch | travel | loads in the fling | steps toward newer > 0 px |
    |---|---|---|---|---|---|
    | t1 | 2500 | 130..700? (150->700, 8 steps, 3 ms) | 2500 (stopped at old top; load 30->45) | 1 | none |
    | t2 | 14000 | 100->750, 8 x 3 ms | 7828 | 0 (not near top) | none |
    | t3, t4 | 14000 | y0=20 | 0 (touch started in the header; no scroll) | - | - |
    | t5 | 14000 | 130->745, 8 x 1 ms | 7793 | 0 | none |
    | t6 | 14000 | 130->745, 16 x 4 ms | 7793 | 0 | none |
    | d3a | 3500 | as above | 3500 | 1 (45->60) | none |
    | d3b | 5000 | as above | 5000 | 1 (60->75) | none |
    | d5a | 400 | 130->745, 8 x 1 ms | 7793 | 1 (75->90, scrollHeight 69204 -> 84016) | none |
    | d5b | 400 | same | 7794 | 1 (90->105) | none |
    | d5c | 400 | 6 x 1 ms | 7792 | 1 (105->120) | none |
    | d5d | 400 | 12 x 2 ms | 7793 | 1 (120->135) | none |
    - A fling travels about 7.8k px whatever the touch speed (about 7793 in 6 trials); one load adds 13-15k px of scrollHeight (28000 -> 41117 -> 55968 -> 69204 -> 84016 -> 97152 -> 111963 -> 125120). No fling spanned two loads (0 of 8 valid flings; 2 more sent no scroll). The window grew to 135 mounted rows without a cap slide.
    - In d5a-d5d (start 400 px above top) scrollTop kept decreasing past the old top after the load (e.g. d5a -68078 -> -75871, old top -68478) with no step toward newer: motion did not stop at the load, no jump. That is a single-load observation only; the row needs two loads.
    - Verdict: INCONCLUSIVE (no gesture reached 15k px).
    
    ## D7 jump near the window top keeps its 1 s hold: NOT RUN
    - Routes tried: CDP `Input.dispatchKeyEvent` Ctrl+G (rawKeyDown/keyUp, then keyDown/keyUp, modifiers 2) and the Meta variant (modifiers 4), document.activeElement BODY, hasFocus true; screenshots s07, s08 viewed: no sheet; DOM probe `[data-part=chat-sheet-title]` absent. `[data-part=chat-scrubber]` absent (probe), and no search/jump element in the DOM (shell absent, see caveat). No other route tried.
    - Reason: the chat-shell jump sheet/scrubber/search do not exist in the DOM of the classic chat screen present.
    
    ## Deviations
    - The p1b host fixture copy could not be found (only a persona fixture and generators under p1b\fx); the fixture was rebuilt with the generator above, without N10000. Chat rows heavy/light are the same generator bodies.
    - A background host command I started to search for the file by recursion into the repo timed out and was left to complete on its own (read-only Get-ChildItem; no device effect).
    - D3 compositor readings are frame-differencing estimates (no direct compositor API); route (b)/(c) not tried. `Input.synthesizeScrollGesture` not tried (touch events worked).
    - Wall time over the 45 min budget slightly.
    
    ## Cleanup and end state
    - `fixture-push -Remove` of c664-scene.bin: verdict=pass. `forward --remove tcp:6272` exit 0. `reverse --list` empty, `forward --list` empty. net-status end: `wifi_enabled=off associated=no validated=no`.
    - Guard log scan: 0 lines with exit 89, 92-99. No PICK-LOCK. Lease renewed before every step, never released. No host processes spawned beyond short-lived node/pwsh calls; none left running.
    - Device left with the c664-scene import (5 characters), chat C664 N600 open, scrolled to the old top of a 135-row window (scrollTop about -124394). Screenshots viewed: s01 s02 s03 s04 s05 s06 s07 s08; s09 (end) saved.
    
    ## try2 attempt (orchestrator follow-up): STOPPED before any action
    After the first handback I forwarded port 6272 again (own port, exit 0) and read the DOM and a screenshot (t01.png, viewed): the sidebar was open and an alert 'Importing characters d372-large.png - Couldn't import d372-large.png' was on screen. I did not start that import and pushed no such file (my fixture was c664-scene.bin, removed). Per the stop rule for an unexpected state I sent no input, removed the forward (exit 0) and stopped. Try2 (enable 'New chat screen (preview)' in Settings > Display, rerun D3/D5/D7) NOT RUN.

## C #205 second pass (chat shell enabled) (`c205/try2/result.md`)

    STATUS: PARTIAL. With the chat shell enabled: D3 PASS (diagnostic), D5 INCONCLUSIVE (no fling spanned two loads), D7 precondition not reachable (jump never lands near the window top while older rows exist); shell toggle restored OFF.
    
    # c205 try2 (chat shell on), Note 9 phone 1. First-run files kept in the parent folder; raw data here in f-*\raw.json, d7a.json, d7b.json, d5burst*.json.
    
    ## Setup / state
    - Run D's leftover alert "Couldn't import d372-large.png" and the open sidebar were found; alert dismissed with its own OK (fresh locate-css + tap, exit 0, t03 viewed). I did not cause it.
    - Toggle: Menu > Settings > Accessibility > "New chat screen (preview)" (it is under Accessibility, not Display). Previous state: UNCHECKED (localStorage had no risuChatShell key). Tapped on (t09 viewed, checkbox checked, `risuChatShell.enabled` created). Display & Audio page (t06) has no such toggle.
    - Shell confirmed in DOM without relaunch: `[data-part=chat-shell]` true, `[data-part=chat-transcript]` (scroller), `[data-part=chat-message-list]`, `[data-part=chat-scrubber]` true, `article[data-chat-index]` rows (31 mounted 569..599 at start), `[data-part=chat-sheet-title]` after Ctrl+G. Scroller is normal orientation (scrollTop 0 = oldest, larger = newer), clientHeight 665, DPR 2.625. t13 viewed (new chat screen with header, composer).
    - Tools: fling2.mjs (CDP touch fling, scroller = transcript), an2.mjs (frame differencing), sum2.mjs, jw.mjs (watcher: scrollTop, scrollHeight, mounted count, min/max index every ~15 ms), keys.mjs (CDP Input.dispatchKeyEvent Ctrl+G and digit keys).
    
    ## D3: PASS (diagnostic)
    - d3a: start 3000 px below the old top (touch 130->745, 8 x 1 ms). Last answered main-thread poll before the stall: host 681 ms, scrollTop 2393 (2393 px from the old top); next answered poll 972 ms (gap 291 ms) with mounted rows 31 -> 46 and scrollHeight 22009 -> 25609, scrollTop 3831. Frames kept moving during the gap: frame-integrated fling travel 530 px at 680 ms and 2525 px at 971 ms from the start, so the compositor offset from the old top was about 2470 px at stall start and about 475 px at its end, still above 0. Frame time vs poll time alignment uncertain by about one frame.
    - The stall starts about 2400 px from the old top (the shell loads early), not near 0. No load stall began at offset 0.
    
    ## D5: INCONCLUSIVE
    - CDP touch fling travel is capped at about 7.5k px compositor travel in this shell (frame sum 7536 in d3a; 7.5k in d5c).
    - Each shell load adds about 3.6-4.8k px of scrollHeight (22009 -> 25609 -> 30063 -> ... -> 34771 -> 48428 -> 53908 -> 58759) and 15 rows; the window caps at 100 mounted rows (a later load slid: 91 -> 100 with scrollHeight decreasing 68958 -> 67767).
    - Trials (start px below the old top, one load per fling each): d3a 31->46; d5_5000 46->61; d5_5800 61->76; d5c 76->91 (frames: motion continued after the stall, 4827 px before and about 2.7k after, no stop at the load); d5e_1500 91->100 (cap). d5_4200, d5e_1000, d5e_2000: 0 loads counted (mounted count unchanged; position after the setup write differed from the requested value because row heights re-measured). Largest fling: 1 load; 0 of 9 flings spanned 2 loads.
    - scrollTop rises at each load (restore of the added height above, e.g. 2393 -> 3831, 2707 -> 5340, 2791 -> 7430), that is the rows added above, not a motion; frames in d5c show the content kept moving (shifts 75, then 0 for about 90 ms, then 143, 66, 65 ... decaying), no step back toward newer in the frames.
    - `input swipe` bursts: 5 swipes (540 500 -> 1900, 100 ms) back to back with the window already at the first message (no older rows): nothing to load (min idx -1). After "Newest message" jump, 6 swipes in a row travelled 34558 -> 6945 px (27.6k) of scrollTop with no load because they never came near the top (window 500..599, 100 rows). Not a two-load test.
    
    ## D7: not satisfiable as defined (precondition unreachable)
    - Ctrl+G via CDP key events (keyDown/keyUp, modifiers 2) opens the jump sheet (u01 viewed: First message, Newest message, Search in chat, number field, date, bookmarks). Number field typed with CDP digit key events; Go tapped with locate-css + tap.
    - Jump to message 465 (index 464, window was 464..563): window slid to 415..514, landing scrollTop 12791 (landing 12.8k px below the window top; 49 rows). Swipe at host +350 ms after the tap moved scrollTop 12698 -> 12577 (finger only); mounted count 100 and min 415 unchanged through 4 s.
    - Jump to message 4: window 0 (first message) .. 53, 55 rows, landing scrollTop 3381 (3.4k px from the top, no older rows exist). Swipe at +350 ms: scrollTop 3350 -> 3179, count unchanged.
    - Only "First message" lands at the top, and there no older rows exist, so "a load is allowed after the hold" cannot be shown. A landing within a few hundred px of a window top that still has older rows did not occur in these three jumps (interpretation: the jump window leaves the target about 49 rows below its top unless the window starts at 0). Scrubber and search jump routes not tried (time).
    
    ## Restore / cleanup
    - New chat screen (preview) toggled back OFF through the same UI (u08 viewed: unchecked; `risuChatShell.enabled` = "0", was absent). Haptics checkbox untouched (shown checked, was so already).
    - `forward --remove tcp:6272` exit 0; reverse --list and forward --list empty; net-status wifi_enabled=off associated=no validated=no; guard log lines with exit 89/92-98: 0. Lease renewed, not released. Device: app in front on Accessibility settings page; chat window around the newest messages.

## D #372 slower import (stopped on file-chooser exit 7) (`d372/result.md`)

    # d372 (#372 slower import, TalkBack focus on Cancel) - Note 9 phone 1 (29f3cde9193f7ece)
    
    STATUS: BLOCKED/STOPPED at rep 1 (file-chooser exit 7). No valid rep ran. No PASS or FAIL for #372.
    
    ## Summary
    - Chosen route: guard `file-chooser` (CDP-fed file, no system picker). The Samsung My Files route was not tried (stopped first).
    - Gate passed: after the tbdriver session started, `tb.mjs next` returned focus WebView/"RisuTanium", then Add Character dialog items were walked and `tb.mjs focus` returned a non-null a11y node (Button "Import Character", a11yFocused true).
    - Rep 1: `file-chooser` exited 7: "read-back rejected by the page (NotReadableError: The requested file could not be read, typically due to permission problems ...)". The app showed "Importing characters / d372-large.png" and then "Couldn't import d372-large.png" (rep1-after.png, viewed). Per the brief (stop on any non-zero exit of file-chooser) the run stopped; no retry, no second rep, no OK/Undo tap.
    - Settings restored and read back (below). UI language was English throughout (not tried Korean).
    
    ## Setup (commands and outputs)
    - net-status start: `wifi_enabled=off associated=no validated=no`. `reverse --list` start: empty. Settings before: tts_default_synth=null, enabled_accessibility_services=null, accessibility_enabled=0.
    - Fixture: host copy `p1b\fx\card\card-large.png` (60,002,939 B, sha256 BF23C368...EAAC5) pushed with `fixture-push.ps1 -RemoteName d372-large.png -Serial 29f3cde9193f7ece`: `verdict=pass reason=pushed and verified by the device SHA-256`.
    - App already in front (chat C664 N600). `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_21191` exit 0. (A stray `reverse tcp:6271 tcp:6271` was made by mistake and removed at once with `reverse --remove tcp:6271`, exit 0; nothing used it.) `offset x=0 y=63`.
    - Navigation (locate-css + tap, screenshots s01-s03 viewed): Sidebar button -> sidebar; `button[aria-label="Add Character"]` -> "Add Character" dialog with Import Character.
    - `session.ps1 -Action on` exit 0 (read-back: services = TalkBackService + tbdriver DriverService, accessibility_enabled 1, tts_default_synth io.github.yor42.tbdriver, wifi_on 0, mobile_data 0). `tb.mjs ping`: ok, service true.
    - Gate: `tb.mjs next` x1 -> speech "Webview","RisuTanium", focus android.webkit.WebView; more `next` -> "Add Character, heading", "Choose from RisuRealm...", "Import Character, button"; one `next` too far ("Create from Scratch"), `prev` back; `tb.mjs focus` -> a11y Button "Import Character", a11yFocused true. Gate = non-null: passed.
    
    ## Rep 1 (the only one)
    - Poller poll3.mjs (focus every ~100 ms from tbdriver /focus, DOM every ~150 ms; pid 69916, in pids.txt), started 2 s before the call: files rep1-focus.txt, rep1-dom.txt.
    - Command: `adbg.mjs file-chooser --serial 29f3cde9193f7ece --log <run>\adb-commands.log --state <run>\adbg-state.json --own-package io.github.yor42.risutanium --own-ports 6271,6272 --port 6272 --selector button.svelte-1gfqgzq --text "Import Character" --file /sdcard/Download/d372-large.png --timeout-s 20`
      Output: `adbg: file-chooser: read-back rejected by the page (NotReadableError: ...)`; exit 7. Call window epoch ms 1796724305737 to 1796724307201 (rep1-times.txt).
    - Observation (rep1-focus.txt, 413 samples, 29 before the call): a11y focus stayed on Button "Import Character" until about 200 ms before the call returned; one sample on TextView "Importing characters" (at -202 ms relative to call end), then TextView "Couldn't import d372-large.png" for all remaining 383 samples. a11y focus was never on the Cancel button in any sample. DOM (rep1-dom.txt): activeElement BUTTON "Import Character" at -404, H2 "Importing characters" at -325 and -176 (Cancel button visible in DOM through -176 ms), then H3 "Couldn't import d372-large.png" with no Cancel from -32 ms on. The card with Cancel was therefore visible about 150-300 ms and the import then failed.
    - Interpretation kept apart: the pending-card window was cut short by the read failure, so this is not a valid measurement of the ticket's behavior; it only shows that on a file the WebView cannot read, focus goes to the error heading. NotReadableError for a 60 MB file under /sdcard/Download via the CDP file-input route is the blocker; cause not investigated (no further adb probes sent).
    - Screenshot rep1-after.png (viewed): dialog "Importing characters / d372-large.png", "Couldn't import d372-large.png", buttons "Retry the 1 that failed" and "OK". Left on screen, not dismissed.
    
    ## Not run
    Rep 2, Korean-language rep, My Files route, Undo, 45 s post-pick sampling of a successful import. Reason: STOP rule (non-zero file-chooser exit).
    
    ## Cleanup (read back)
    - Poller pid 69916 had ended at its 45 s limit (no process found).
    - `session.ps1 -Action off` exit 0; read-back enabled_accessibility_services null, accessibility_enabled 0, tts_default_synth null; independent guard reads: null / 0 / null (equal to before).
    - `forward --remove tcp:6272` exit 0; `forward --list` and `reverse --list` empty. net-status end: `wifi_enabled=off associated=no validated=no`.
    - Fixture removed: fixture-push.ps1 -Remove -> `removed /sdcard/Download/d372-large.png`.
    - No card was imported (the import failed; nothing in Trash from this run). Phone state left: app in front with the "Couldn't import" card showing, English UI. Lease not released or stop-renewed by me (renewed several times; last ok).
    - Observation for the orchestrator: the p1b run (same 60 MB fixture, real system picker, same app) read the file fine, so the NotReadableError seems specific to the CDP-fed file route for this file; a smaller fixture or the Android/data/io.github.yor42.risutanium/files path (also allowed by file-chooser) was not tried because of the stop rule.
