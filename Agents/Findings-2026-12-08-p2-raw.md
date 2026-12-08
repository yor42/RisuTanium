# Raw device-run results, batch P2 (2026-12-08, Note 9 phone 2)

Verbatim hand-back reports of the device-tester runs d1..d8 (scratch folder outside the repo). d1 and d2 ran before the profile was re-imported.

---
## d1

STATUS: NOT RUN (stopped at precondition: the installed app's profile is EMPTY; the lorecalib fixture characters are not there). Observations only.

## Summary
- Rows of #1543 (4 drops on LC E3000 A0, polls, wheel, reopen, small-list leg, adb draganddrop): NOT RUN. Reason: after launching the app, the screen showed the first-run setup ("Step 1 of 6 - Welcome", language list) with a notice "No saved data was found, so RisuTanium created a new empty profile. If you expected your characters here, they are not in this browser's storage..." plus buttons Start setup / Restore a backup / Skip setup / OK. 0 `[data-window-key]` wrappers, 0 `[data-chat-index]` rows.
- The brief says the profile holds the lorecalib-n9 fixture characters and says "Do NOT pm clear, install or uninstall. Do not re-import." Restoring the fixture would be a re-import (forbidden) and tapping through setup would change app state, so I sent no input to the app and stopped.
- I made no change to the app: no tap, no CDP input, no setting changed. Only reads (Runtime.evaluate reads and one Page.captureScreenshot).

## Commands (guard form, serial 2ac80128013f7ece, log BASE\run\adb-commands.log, own ports 6311,6312)
1. `net-status` -> `wifi_enabled=off associated=no validated=no` (rc 0) at start; again before launch (same); again at end (same).
2. `shell getprop ro.product.model` -> `SM-N960N` rc 0.
3. `shell dumpsys battery` -> temperature 313 (31.3 C), level 100, USB powered. At end temperature 313.
4. `shell pidof io.github.yor42.risutanium` -> empty, rc 1 (app was not running before my launch). `reverse --list` -> empty rc 0.
5. `shell am start -n io.github.yor42.risutanium/.MainActivity` -> `Starting: Intent { cmp=io.github.yor42.risutanium/.MainActivity }` rc 0.
6. `shell pidof ...` -> 27586 rc 0. `shell grep webview_devtools /proc/net/unix` -> `@webview_devtools_remote_27586` rc 0.
7. `forward tcp:6311 localabstract:webview_devtools_remote_27586` -> `6311` rc 0. http://127.0.0.1:6311/json: exactly one page, url http://tauri.localhost/, title RisuTanium.
8. CDP read (d1\look.mjs): url http://tauri.localhost/, viewport 411x773, DPR 2.625, visible; visible buttons: Start setup, Restore a backup, Skip setup, OK; wrappers 0; chat rows 0. Screenshot C:\Users\yor42\AppData\Local\Temp\risu-b715\dev-p2-1208\shots\d1-look.png (read: Welcome screen, language radio list with English selected, and the "No saved data was found" notice with an OK button over it).
9. End: `forward --remove tcp:6311` rc 0; `forward --list` empty rc 0; `reverse --list` empty rc 0; `pm list packages -3` includes io.github.yor42.risutanium (rc 0).

## Observations kept apart from interpretation
- Observation: the package is installed and the app opens; its storage reported no saved data at this launch. I do not know why (not investigated; the pm clear/install history of this phone before my run is not visible to me). The earlier owed-1208 d5 result records the same kind of notice after its own `pm clear`, followed by an import.
- Needed to run the dispatch: the fixture characters restored in the profile (an import by the orchestrator, since I may not re-import), or an explicit instruction to import.

## Rows ran / not run
- Ran: preflight, launch, CDP attach, one page read, one screenshot, cleanup.
- NOT run: drops 1-4, polls, tag survival, wheel scroll, reopen, screenshots after drop 1 and 4, small-list leg, real-finger draganddrop extra.

## Incidents
1. I ran `Get-Content` on BASE\devp2-d1.json (the dispatch record) to read its content, and it printed a lease token field into my tool output. I did not read BASE\.pt, did not use the token, did not write it anywhere. The orchestrator may wish to treat that token as exposed in this transcript (it is in my context only; not in the result file).
2. No guard refusals, no PICK-LOCK, no stray input, no temperature at or above 34.0 C, radios off throughout. No PIDs started (pids.txt not needed). No lease calls.

## End state
- Forward 6311 removed; reverse and forward lists empty; net-status `wifi_enabled=off associated=no validated=no`; battery 31.3 C.
- App is in the foreground (pid 27586) showing the Welcome / language step with the "No saved data was found" notice (OK not tapped).
- Scripts: BASE\d1\lib.mjs, look.mjs. Nothing else created.

---
## d2

STATUS: DONE (d2 fixture restored on phone 2; observations only)

## Summary
- Fixture verified (3,145,146 bytes, sha256 ef7084f8...80a93, match). Import over CDP (port 6311, interception + in-page File, no native picker) worked on the first attempt. Home screen then listed 11 LC characters. No pm clear / install / uninstall by me. Settings URLs not read (skipped, see below).

## Steps
1. `net-status` (start) rc 0: `wifi_enabled=off associated=no validated=no`. `reverse --list` rc 0, empty. `shell pidof io.github.yor42.risutanium` rc 0: 27586 (app already running; I did not call am start). `shell cat /proc/net/unix` rc 0 (output 38 KB, saved by the harness): contains `@webview_devtools_remote_27586`.
2. `forward tcp:6311 localabstract:webview_devtools_remote_27586` rc 0 (printed 6311); `forward --list` rc 0: one line `2ac80128013f7ece tcp:6311 localabstract:webview_devtools_remote_27586`.
3. Scripts copied from owed-1208\d5 (import.mjs, lib.mjs, cdp.mjs) to BASE\d2, port 6319->6311, paths to dev-p2-1208\d2 and shots prefix d2-.
4. Screenshot before: shots\d2-pre.png (read): Welcome "Step 1 of 6" language list (English selected, "Browser default"), notice "No saved data was found, so RisuTanium created a new empty profile..." with OK.
5. `node import.mjs` (cwd BASE\d2; log d2\import-console.txt) rc 0: fixture hash matched; buttons before ["Start setup","Restore a backup","Skip setup","OK"]; clicked OK; clicked "Restore a backup"; dialog 1 "Confirm / Load this backup? All current data will be lost." (NO/YES) answered YES; dialog 2 "Confirm / Are you sure? All current data will be lost." answered YES; Page.fileChooserOpened (selectSingle, backendNodeId 8); File set, size 3145146, n 1 (INPUT type file). No retries. Page text right after still the Welcome screen with "Load the backup / Restoring a backup" step text.
6. After 8 s, probe.mjs state: home screen, "Characters (11)"; the 11 listed: LC Long5000 nomem, LC Long5000 mem, LC E1000 A0 d20, LC E3000 A100, LC E1000 A100 norec, LC E1000 A100, LC E1000 A20, LC E3000 A0, LC E1000 A0, LC E250 A0, LC E0. Persona "Synthetic User". Version text "0.1.0-up2026.10.295". A memory-archive notice (text "To keep memory use low, this app now stores each character's full data separately at startup...") with OK; dismissed by DOM click (probe.mjs clickok -> true). After dismissal the buttons list no longer held OK.
7. Screenshots: shots\d2-post-import2.png (CDP capture, read; header drawn squeezed at top = CDP capture artefact), shots\d2-post-import-frame.png (guard screencap exec-out, rc 0, read; clean frame: status bar, RisuTanium header, Roleplay/Hybrid/Utility tabs, "Good afternoon", Characters (11), Continue your story cards).
8. UI language: document lang `en`, UI text English; the Welcome wizard language list had English selected. First-run setup wizard: not shown after the import (home screen displayed; buttons "Start setup/Skip setup" gone). I did not complete or skip it; no need, library reachable.
9. Settings (chat model URL, embedding URL): NOT READ. Skipped; I did not navigate to Settings.

## End
- `forward --remove tcp:6311` rc 0; `forward --list` rc 0 empty; `reverse --list` rc 0 empty; `shell pidof` 27586 (unchanged); net-status rc 0 `wifi_enabled=off associated=no validated=no`.
- App shows: Roleplay home screen with Characters (11) list, no dialogs open.
- My processes: all node scripts ran in the foreground and exited; no PIDs to record or kill (pids.txt not needed). Interception was not explicitly disabled after import (import.mjs exits; session closes with the process).

## Incidents
None: no guard refusals (89/92/93/95/97), no PICK-LOCK, no secrets seen, no *.json under BASE or BASE\.pt read, no lease calls, only phone 2 / port 6311 used.

---
## d3

STATUS: DONE WITH OBSERVATIONS (4 CDP-touch drops, wheel, reopen ran; small-list leg NOT RUN; optional real-touch drag ran once). Observations only, no pass/fail judging.

# d3: #1543 lore reorder re-mount, Note 9 phone 2 (2ac80128013f7ece), measure release of a3ab3a1af (installed by the orchestrator; I did not re-hash it)

## Summary
- 4 separate CDP-touch drops on LC E3000 A0 (3,000 entries), same drag as d5/d7: scrollTop 0, data idx 6 dragged up 3 rows, 500 ms hold, 12 touchMoves 60 ms apart, 400 ms hold, touchEnd.
- In all 4 drops the list did NOT end empty: the old list element was disconnected after the drop (oldListConnected false), the tagged wrappers were all gone (0 survivors) and replaced by new elements. Wrapper count was 17 at the 150 and 350 ms polls (one spacer 143,184 px) and 37 at 700, 1500, 3000 ms (one spacer 142,224 px). Data order matched the mid-drag DOM order in every drop.
- After the 4 drops the 5 wheel steps of 400 px mounted rows near the view each time (68-69 wrappers). Close + reopen once: rows shown (37), order unchanged by reopen.
- Real-touch drag (once): list re-created (37 new elements, old list disconnected) with order unchanged; no empty state.
- Small-list leg: NOT RUN.

## Setup (commands via the guard form; rc = exit status)
1. net-status rc 0: `wifi_enabled=off associated=no validated=no` (start).
2. `reverse --list` rc 0 (empty). `forward --list` rc 0 printed one line for phone 1 (29f3cde9193f7ece tcp:6272 ...remote_10546), not mine, not used. `shell dumpsys battery` rc 0: temperature 314 (31.4 C), level 100. No thermal wait needed.
3. `shell pidof io.github.yor42.risutanium` rc 0 -> 27586. `shell grep webview_devtools /proc/net/unix` rc 0 -> `@webview_devtools_remote_27586`.
4. `forward tcp:6311 localabstract:webview_devtools_remote_27586` rc 0 (printed 6311). /json: exactly one page, `http://tauri.localhost/`, title RisuTanium.
5. One stray guard call by me with no arguments (`adbg.mjs exec-out` without a screencap form) exited 2 before anything reached the device; a screencap attempt with `--out` after `--` was likewise refused (exit 2, "--out goes before --"), nothing sent. I used CDP Page.captureScreenshot for all screenshots instead.
6. Scripts copied from d5 to BASE\d3\ (cdp, lib, open, openchar, cur, wheel, observer.js, nav, goto, clickb) with port 6311 and paths edited. New scripts: drop.mjs, wheel5.mjs, up5.mjs, reopen2.mjs, real.mjs, s0.mjs. JSON per drop: d3\drop-1..4.json, d3\drop-real1.json (file named drop-real1? see real-real1 shot; JSON written as drop-real1... label real1 for real.mjs writes drop-real1.json).
7. Start screen (shots\d3-00-start.png read): home with "Characters (11)", 11 LC characters (E0, E250 A0, E1000 A0, E1000 A20, E1000 A100, E1000 A100 norec, E3000 A0, E3000 A100, E1000 A0 d20, Long5000 mem, Long5000 nomem). Opened LC E3000 A0 (openchar.mjs), Sidebar, Character tab, Lorebook (shots\d3-sb-Lorebook.png read: LB-0.. rows in order, panel top). Before drop 1: 37 mounted rows, one spacer 142,224 px, scrollHeight 143,847, scrollTop 0.

## Drops (each `node drop.mjs <n> 6 3`, rc 0, no console errors/exceptions in any: logs [])
Before each drop (rows tagged `__t=1` on 37 wrappers and inner elements): mounted rows (Remove buttons) 37, data-window-key wrappers 37, spacer 142,224 px, scrollTop 0, scrollHeight 143,847, list element count 1, tagged 37/37, tagged inner 37.
Drag mid state (400 ms hold before touchEnd): 38 wrappers (37 tagged + 1 new, the drag mirror), spacer 142,224, old list connected, scrollTop 0.

| drop | before first 15 (idx:name) | mid first 15 | after (3000 ms) first 15 |
|---|---|---|---|
| 1 | 0..14 = LB-0..LB-14 | LB-0,1,2,6,3,4,5,7,8,9,10,11,12,13,14 | LB-0,1,2,6,3,4,5,7,8,9,...,LB-14 |
| 2 | LB-0,1,2,6,3,4,5,7,8,... | LB-0,1,2,5,6,3,4,7,... | LB-0,1,2,5,6,3,4,7,8,... |
| 3 | LB-0,1,2,5,6,3,4,7,... | LB-0,1,2,4,5,6,3,7,... | LB-0,1,2,4,5,6,3,7,8,... |
| 4 | LB-0,1,2,4,5,6,3,7,... | LB-0,1,2,3,4,5,6,7,... (LB-3 moved up) | LB-0..LB-14 in order (original) |

Polls after touchEnd, identical pattern in all 4 drops (actual ms from touchEnd read in this run; the first poll lands later than 150 ms because the previous read takes time): 
| poll (actual ms drop 1 / 2 / 3 / 4) | wrappers | Remove btns | list count | old list connected | same list | spacer px | scrollTop | tagged survivors | new elements |
|---|---|---|---|---|---|---|---|---|---|
| 150 (335 / 333 / 336 / 311) | 17 | 17 | 1 | false | false | 143,184 | 0 | 0 | 17 |
| 350 (370 / 380 / 367 / 369) | 17 | 17 | 1 | false | false | 143,184 | 0 | 0 | 17 |
| 700 (730 / 742 / 736 / 738) | 37 | 37 | 1 | false | false | 142,224 | 0 | 0 | 37 |
| 1500 (1605 / 1538 / 1577 / 1596) | 37 | 37 | 1 | false | false | 142,224 | 0 | 0 | 37 |
| 3000 (3037 / 3039 / 3043 / 3038) | 37 | 37 | 1 | false | false | 142,224 | 0 | 0 | 37 |
First 15 at every poll in a drop were identical to that drop's "after" column (in each drop the dragged row sits at idx 3 in the order the mid DOM implied: drop 1 LB-6 at 3; drop 2 LB-5 at 3; drop 3 LB-4 at 3; drop 4 LB-3 at 3). Tagged survivors 0 (0/37 wrappers, 0 inner) at every poll; the 17- and 37-wrapper sets were all new elements. Events logged per drop: pointerdown, touchstart, pointerup (listeners accumulate across scripts, so counts repeat 1x, 2x, 3x, 4x); no dragstart/drop. Screenshots after drop 1 (shots\d3-drop-1.png, read: rows LB-0,1,2,6,3,4,5,7.. visible) and drop 4 (shots\d3-drop-4.png, read: LB-0..LB-13 in order).

## Wheel scroll after the 4 drops (`node wheel5.mjs`, Input.dispatchMouseEvent mouseWheel deltaY 400 x5, 800 ms apart, at .setting-area centre x, top+300)
| step | scrollTop | wrappers / Remove | min idx..max idx mounted | spacers (px) |
|---|---|---|---|---|
| before | 0 | 37 / 37 | 0..36 | 142,224 |
| 1 | 400 | 49 / 49 | 0..48 | 141,648 |
| 2 | 800 | 60 / 60 | 0..59 | 141,120 |
| 3 | 1,200 | 68 / 68 | 4..71 | 138; 140,544 |
| 4 | 1,600 | 69 / 69 | 15..83 | 516; 139,968 |
| 5 | 2,000 | 68 / 68 | 27..94 | 929; 139,440 |
Rows mounted around the viewport at every step; list count 1. (Screenshot shots\d3-wheel-after5.png taken, not read.)

## Close and reopen (once, after the above)
My first reopen2.mjs run had a JS syntax error in my read function (no input sent) and, on the second run, the rail buttons were scrolled out of view (scrollTop 2,000 put them at y -1,914; script saw ok:false and sent no click). I scrolled back with 5 wheel steps of -400 (scrollTop 1, 37 wrappers, first 15 LB-0..LB-14) and re-ran: Basic Info click (100, 85.2) -> 0 wrappers; Lorebook click (164, 85.2) -> after 2.5 s 37 wrappers, 37 Remove, first 15 LB-0..LB-14 in order, spacer 142,224 px, scrollTop 1. (shots\d3-reopen.png not read.) So reopening happened once successfully; two earlier attempts sent no clicks.

## Small-list leg (1-60 lore entries)
NOT RUN. I did not open other characters. The profile is the same fixture as d5 R2, where lore counts were read: LC E0, Long5000 nomem and Long5000 mem show "No lorebook"; LC E250 A0 and LC E1000 A20 showed 37 mounted (windowed); the rest are named E1000/E3000. No LC character with 1-60 entries is known (not re-read in this run).

## Optional extra: one real-touch drag (adb)
Command (one call, no retry): `adbg ... -- shell input draganddrop 464 1400 464 1129 600` -> rc 0, no output. Geometry as d7 (row idx 6 centre CSS y 508.7 at scrollTop 1, x 176.8; 62 px offset). Run through `node real.mjs real1 6 3 shot`; the command was issued from the script by execFile of the guard (same argv).
- Before: scrollTop 1, 37 wrappers, 37 Remove, spacer 142,224, first 15 LB-0..LB-14 in order, 37 tagged.
- Events: pointerdown x5 (listener duplicates), touchstart, touchmove 3 (page ms 281063, 281080, 281106), pointerup 281117; hold before first move about 528 ms; no dragstart/drop/cancel.
- Polls (actual ms from end of the adb call: 173, 372, 730, 1541, 3029): wrappers 37 at every poll, Remove 37, list count 1, old list connected false, same list false, tagged survivors 0, new elements 37, spacer 142,224, scrollTop 1, first 15 LB-0..LB-14 in original order. No console errors. So after this real-touch gesture the list element was replaced (all 37 wrappers new, no empty state) while the order was unchanged. I did not record a mid-drag DOM for this one. Screenshot shots\d3-real-real1.png read: LB-0..LB-13 in order.

## State left
- Profile changed by me: lore order in LC E3000 A0 was altered by drops 1-3 and drop 4 restored the original order (LB-0..LB-14 first 15 read in order; positions beyond 15 not read). Real-touch drag left order unchanged.
- App in front on LC E3000 A0, sidebar Character > Lorebook, rows LB-0.. mounted.

## End
- `forward --remove tcp:6311` rc 0; 6311 no longer answers. `reverse --list` rc 0 empty (none created). App pid 27586 unchanged. Battery 31.3 C, level 100 (start 31.4 C). net-status rc 0 `wifi_enabled=off associated=no validated=no`.
- No PIDs of mine to kill (all scripts ran in the foreground; pids.txt not needed). No guard refusal (no 89/92/93/95/97), no PICK-LOCK. The two exit-2 usage refusals above sent nothing. Phone 1 forward line (6272) seen in `forward --list`, untouched.

---
## d4

STATUS: DONE WITH OBSERVATIONS. All 4 rows ran, n=3 each. Observations only, no pass/fail.

# d4: #1531 / #1509 phone send rows, Note 9 phone 2 (SM-N960N, 2ac80128013f7ece)

## Summary
- Build: FIX (release APK of origin/main a3ab3a1af, test-key signed, as installed by the orchestrator; I did not verify the hash, no pm clear/install/import). Viewport 411x773, English UI. 11 "LC ..." characters present.
- Method = d6 (r1-send.mjs, goto.mjs, mock-1463-lb.mjs, same flags), scripts copied to d4\ and d4\drv with serial, CDP port 6311, mock port 6312 and paths edited. CDP: `forward tcp:6311 localabstract:webview_devtools_remote_27586` exit 0; /json showed exactly one page (http://tauri.localhost/). `reverse tcp:6312 tcp:6312` exit 0 (reverse --list before: empty).
- Fresh load: Page.reload via CDP (no beforeunload dialog fired, dialogs []). The page had been alive 414,749 ms before reload; after reload it was alive about 233 s when row 1 rep 1 was clicked (t0 233,470 ms page time; 11 LC icons were present). Rep 1 of Long5000 mem is therefore the first send of this fresh page.
- Per send: composer text set, observer armed, CDP Input.dispatchMouseEvent hit-tested click on Send (no adb input tap); arrival times from the mock corrected by clock skew (-4126.5 ms). "request" = click to chat request arrival at the mock; "textVisible" = click to user-row text visible; LT = longest long task in the send window; gap = longest frame gap in the window; 30 s quiet between sends, goto character + 5 s wait before each row, 30 s between rows.
- Thermal: battery 31.3 / 31.5 / 31.7 / 31.9 C before rows 1-4 (thermal.log), 31.3 at start, 32.1 at end. No waits. Wi-Fi: net-status wifi_enabled=off associated=no validated=no at start, before the row run, and at end.
- Total wall time of the 4 rows 12:23:14 to 12:32:07 (about 9 min).

## Endpoint redirect (through the app's Settings UI, CDP click + Input.insertText; not evaluate)
- Settings > Chat Bot > Model > URL: old `http://127.0.0.1:6271/v1/chat/completions` -> new `http://127.0.0.1:6312/v1/chat/completions` (shots\d4-04-chatbot.png old, d4-05-chat-typed.png new).
- Settings > Other Bots > Long Term Memory > Embedding custom URL: old `http://127.0.0.1:6271/v1` -> new `http://127.0.0.1:6312/v1` (scrolled into view with scrollIntoView, then typed; d4-07-embed-typed.png).
- Restored the same way at the end; both re-read after reopening the panels: chat URL `http://127.0.0.1:6271/v1/chat/completions`, embedding URL `http://127.0.0.1:6271/v1`. Connections entry untouched (not opened). Port 6271 not used on the PC.
- Mock: `node d4\mock-1463-lb.mjs --port 6312 --reply-bytes 2000 --chunk-bytes 4 --chunk-delay-ms 2 --log d4\mock-requests.jsonl --arrival-file d4\arrivals.jsonl`, PID 35096 (in d4\pids.txt). 6312 was free before; `/__ping` answered {"ok":true,"mock":"openai"}.

## Rows (per send, ms)
Raw: d4\out\r1\d4-<label>-<rep>.json, d4\d4-<label>.txt, d4\arrivals.jsonl, d4\mock-requests.jsonl, `node d4\sum.mjs` output. "heap" = JSHeapUsedSize (Performance.getMetrics) right after the send, no GC.

1. LC Long5000 mem (baseline phone 1 debug MEASURE e6f97e94e: median 6,369)
 - rep1 (cold, first send of the page): textVisible 114, request 13,399.1, LT 3,351 (all pre-request), gap 3,341.2, LBMARK 0, embed calls 19 (793 inputs), request bytes 58,750, reply done 21,700.3, heap 94.8 MB
 - rep2: textVisible 96.8, request 2,761.8, LT 882, gap 885.5, LBMARK 0, embed 3, bytes 60,876, done 10,746.4, heap 69.9
 - rep3: textVisible 110.4, request 2,709.1, LT 939, gap 934.1, LBMARK 0, embed 3, bytes 62,964, done 10,706.1, heap 66.8
 - request median 2,761.8 (min-max 2,709.1-13,399.1); reps 2-3 median 2,735.5. LT median 939 (882-3,351); gap median 934.1 (885.5-3,341.2).
2. LC Long5000 nomem (baseline median 982)
 - rep1: textVisible 110.5, request 795.9, LT 645, gap 650.5, LBMARK 0, embed 0, bytes 105,486, done 8,791.1, heap 78.5
 - rep2: 105.8, 592.9, LT 444, gap 431.5, embed 0, bytes 105,805, done 8,550.2, heap 61.9
 - rep3: 68.7, 502.6, LT 411, gap 397.3, embed 0, bytes 106,123, done 8,497.9, heap 67
 - request median 592.9 (502.6-795.9); LT median 444 (411-645); gap median 431.5 (397.3-650.5).
3. LC E0 (#1509 control char; no baseline given for this exact row)
 - rep1: textVisible 102.2, request 351.1, LT 193, gap 183.8, LBMARK 0, embed 0, bytes 99,675, done 8,312.3, heap 58.7
 - rep2: 103.5, 212.6, LT 102 (pre-req 100), gap 100.7, bytes 99,858, done 8,230.4, heap 58.4
 - rep3: 102.4, 259, LT 97, gap 83.5, bytes 100,677, done 8,030, heap 56.2
 - request median 259 (212.6-351.1); LT median 102 (97-193); gap median 100.7 (83.5-183.8).
4. LC E1000 A0
 - rep1: textVisible 114.9, request 397.3, LT 247, gap 232.8, LBMARK 0, embed 0, bytes 100,275, done 8,337.4, heap 57.6
 - rep2: 111.5, 277.2, LT 127, gap 112.6, bytes 100,462, done 8,269.1, heap 50
 - rep3: 110.7, 323.6, LT 159, gap 157.6, bytes 100,661, done 8,257.4, heap 51
 - request median 323.6 (277.2-397.3); LT median 159 (127-247); gap median 157.6 (112.6-232.8).

Each send produced exactly one chat completion request (reqs=1); embedding calls only in row 1 (19/3/3). Baselines named in the brief (Long5000 mem 6,369 ms, nomem 982 ms) are from a different phone and build (phone 1, debug MEASURE e6f97e94e); no comparison judged. Earlier d6 on this phone (build 8288ec0e6) for reference only: mem requests 11,626/3,207.5/3,061, nomem 730.8/498/505.9, E0 301.7/162.5/242.3, E1000 A0 362.3/265.6/255.3.

## JS heap after forced GC (HeapProfiler.collectGarbage, then Performance.getMetrics JSHeapUsedSize; heap.txt)
| point | MB | page alive ms |
|---|---|---|
| row1 before (Long5000 mem) | 45.9 | 232,584 |
| row1 after | 55.3 | 339,896 |
| row2 before (nomem) | 61.7 | 379,672 |
| row2 after | 54.8 | 469,336 |
| row3 before (E0) | 51.5 | 509,003 |
| row3 after | 44.9 | 597,358 |
| row4 before (E1000 A0) | 49.5 | 638,527 |
| row4 after | 44.8 | 727,084 |

## Deviations / incidents (observations)
1. One inline `node -e` call with escaped quotes in my first reload probe hung until the 120 s tool timeout moved it to the background; it exited on its own. The reload itself had worked (page alive 130,673 ms at the next probe). No other node process of mine was left (checked the process list; only mock PID 35096 and my runner).
2. A first click on the Sidebar button hit a hidden duplicate (ok:false, no click sent); I used the visible one. Close with textContent match failed (ok:false, no click); used aria-label.
3. No refusals, no exit 89/97/95/92/93, no stray input, no key-like field printed (typing was only into the two URL fields). `reverse --list` at the very start was empty; `forward --list` after my forward showed a second line for phone 1 (29f3cde9193f7ece tcp:6272), which I did not touch.
4. Chats of the 4 tested characters now hold extra synthetic messages ("r1 d4-..." prefixed); left as is.

## End state
- Mock PID 35096 stopped (verified gone). `reverse --remove tcp:6312` exit 0, `forward --remove tcp:6311` exit 0; `reverse --list` empty; `forward --list` empty; net-status wifi_enabled=off associated=no validated=no; battery 32.1 C.
- URLs restored (re-read in UI). App in front, chat of LC E1000 A0 with the sidebar open (shots\d4-09-end.png); page alive 850 s at last probe, 11 LC icons.
- Screenshots: BASE\shots\d4-01-start.png, d4-02-reloaded.png, d4-03-menu.png, d4-04-chatbot.png, d4-05-chat-typed.png, d4-06-ltm.png, d4-07-embed-typed.png, d4-08-closed.png, d4-09-end.png. All nine files exist (listed).

---
## d5

STATUS: DONE WITH OBSERVATIONS. 3 idle windows ran (E3000 A0 x2, LC E0 send+idle x1). Observations only, no pass/fail.

# d5: #1504 store2 idle-net verdict shadow, Note 9 phone 2 idle rows

## Summary
- Phone 2 (2ac80128013f7ece), build FIX (installed by orchestrator; hash not re-verified by me). English UI, viewport 411x773. No pm clear/install/import. Phone 1 not touched.
- Method = #1463 N6 (idle.mjs from owed-1208\d6\drv, copied to d5\drv; cdp.mjs set to port 6311 and d5 paths; observer.js identical hash to d6/d4). Added scratch scripts setsw.mjs, settle.mjs, tally.mjs, ev.mjs, clk.mjs, xy.mjs, typ.mjs (all in d5\drv). Wrapper d5\a.ps1 = guard form with --own-ports 6311,6312.
- CDP: `forward tcp:6311 localabstract:webview_devtools_remote_27586` exit 0 (pidof 27586); /json showed exactly one page (http://tauri.localhost/).
- localStorage risu-measure-savepass: previous value null (key absent); set to "on" via CDP evaluate, Page.reload (no beforeunload dialog, dialogs []). Page alive 974,128 ms before reload. After reload meters present (savePass meter true, shadowTally and shadowSlots are functions). At the end set back by removeItem (read back null).
- Net-status wifi_enabled=off associated=no validated=no at start, before the E0 window, at end.
- Settle rule: after goto, wait until no long task for 10 s (settle.mjs): E3000A0-1 settled after 21,262 ms (18 long tasks seen before); E0 21,729 ms (43, includes earlier panel use); E3000A0-2 14,014 ms (19).
- shadowTally/shadowSlots: allowlisted numeric/boolean fields only. tally keys: shadowHits, shadowMisses, shadowRefused, shadowClears, shadowTripwireRuns, shadowDisagreements. Slot record keys: verdictShadow, shadowTripwire, shadowTripwireMs (I printed only the count of slots with shadowTripwire true). Tally read right after each window ended (idle.mjs resets the savePass/yield/commit meters at window start; whether it resets the shadow tally is not something I checked).

## Windows (180 s each)
| window | char | send | battery before/after (C) | page alive at window start (ms) | long tasks (s into window, ms) | n | sum ms | max ms | meters |
|---|---|---|---|---|---|---|---|---|---|
| b1 E3000A0-1 | LC E3000 A0 | no | 32.2 / 32.4 | ~48,300 after reload+goto (settle output alive 48,306) | (5.1,193) (15.5,186) (60.3,102) (90.8,221) (121.4,138) (152.0,211) | 6 | 1051 | 221 | savePasses 0, yield 0, commits 0, signal slots 88 |
| e E0send | LC E0 | 1 send, wallclock 9,195 ms to reply done, then 180 s idle (idle.mjs waits 5 s after the reply) | 32.5 / 32.7 | ~391,300 at settle | (1.3,62) (26.1,123) (32.4,185) (86.2,202) (148.4,204) | 5 | 776 | 204 | savePasses 1, yield records 1, commits 0, signal slots 87 |
| b2 E3000A0-2 | LC E3000 A0 | no | 32.7 / 32.7 | ~614,800 at settle | (22.3,225) (105.0,208) (167.0,210) | 3 | 643 | 225 | savePasses 0, yield 0, commits 0, signal slots 87 |

shadowTally at end of each window (read within seconds after the window):
- b1: shadowHits 6, shadowMisses 0, shadowRefused 0, shadowClears 0, shadowTripwireRuns 0, shadowDisagreements 0; shadowSlots length 88. A second read a few minutes later (after my script edit, no further send) gave hits 7, slots 90, others 0, tripwire-true slots 0.
- e: shadowHits 6, shadowMisses 1, refused 0, clears 0, tripwireRuns 0, disagreements 0; shadowSlots length 87; tripwire-true slots 0.
- b2: shadowHits 7, shadowMisses 0, refused 0, clears 0, tripwireRuns 0, disagreements 0; shadowSlots length 87; tripwire-true slots 0.
Page alive at end of b2: 795,918 ms. Raw: d5\out\idle\E3000A0-1.json, E0send.json, E3000A0-2.json; console lines in d5-b1.txt, d5-e.txt, d5-b2.txt.

Baseline cited in brief (phone 1 debug MEASURE e6f97e94e, different phone and build, not compared): E3000 A0 180 s idle 4 long tasks sum 682; E0 after send then 180 s idle 9 long tasks sum 1217 max 219.

## Endpoint redirect (through Settings UI, CDP click + Input.insertText; value read back after each change)
- Mock: `node d5\mock-1463-lb.mjs --port 6312 --reply-bytes 2000 --chunk-bytes 4 --chunk-delay-ms 2 --log d5\mock-requests.jsonl --arrival-file d5\arrivals.jsonl`, PID 44320 (in d5\pids.txt); 6312 free before; /__ping gave {"ok":true,"mock":"openai"}. `reverse tcp:6312 tcp:6312` exit 0. d5\mock-requests.jsonl had 4 lines after the E0 window.
- Chat URL: `http://127.0.0.1:6271/v1/chat/completions` -> `http://127.0.0.1:6312/v1/chat/completions`; Long Term Memory embedding URL `http://127.0.0.1:6271/v1` -> `http://127.0.0.1:6312/v1`.
- Restored at the end both ways; both re-read after reopening the panels: chat `http://127.0.0.1:6271/v1/chat/completions`, embedding `http://127.0.0.1:6271/v1`.
- Deviation from d4: while navigating I mis-tapped (CSS y without the 24 px status bar offset) and opened Settings > Connections once (shots\d5-05-chatbot.png). I tapped only its close X and changed nothing there. It shows one connection entry 127.0.0.1:6271 with a masked key tail; nothing typed or tapped inside. Observation only.

## Screenshots
shots\d5-01-start.png (sidebar open at start), d5-02-e3000.png, d5-03-menu.png, d5-04-settings.png, d5-05-chatbot.png (actually Connections), d5-07-chatbot.png, d5-09-otherbots.png, d5-11-e0.png (settings menu still open, goto failed once: "rail not found", then closed and rerun), d5-12-e0.png, d5-13-restored.png, d5-14-end.png.

## End state
- Killed only PID 44320. `forward --remove tcp:6311` exit 0, `reverse --remove tcp:6312` exit 0, `reverse --list` empty, `forward --list` shows one line for serial 29f3cde9193f7ece tcp:6272 (phone 1, not mine, not touched); nothing of mine. Port 6312 on the PC has 0 connections after kill. net-status wifi_enabled=off associated=no validated=no. Battery 32.7 C. Max temp read in this run 32.7 C, no thermal waits.
- App shows LC E3000 A0 chat (shots\d5-14-end.png), sidebar and settings closed. App was not force-stopped or relaunched.
- Not run: no second send window, no E250/E1000 windows (not asked).

---
## d6

STATUS: DONE WITH OBSERVATIONS. Leg A (A0, A1 x2) and Leg B ran; settings restored. Observations only, no pass/fail.

# d6: #1389 Lore Plus status lines with a mock-log positive control, Note 9 phone 2 (2ac80128013f7ece)

## Summary
- Build as installed by the orchestrator (hash not re-verified by me). English UI, viewport 411x773. App already running (pid 27586), no launch/pm/install/import.
- Observer = the mock's own request log (BASE\d6\mock-requests.jsonl, arrivals.jsonl) plus a CDP Network.enable capture (BASE\d6\net.jsonl; method+host+path only, netcap.mjs, 7000 s limit).
- Positive control (A0, Lore Plus feature unreachable: experimental off): one send on LC Long5000 mem produced at the mock 3x POST /v1/embeddings (bodies 56, 2038, 65 bytes, 1 input each) and 1x POST /v1/chat/completions (65,465 bytes, stream, lbmarks 0). The CDP capture for the same window listed only ipc.localhost fetches (POST/OPTIONS /plugin:__TAURI_CHANNEL__|fetch), no embeddings path and no 127.0.0.1:6312 host.
- A1 (custom URL model, Lore Plus on, experimental on, LC E250 A0), n=2: each send reached the mock as exactly 1 chat request and 0 embeddings requests; lbmarks = 3 in both chat bodies.
- B (hosted openai3small, key empty): 1 chat request, 0 embeddings requests at the mock; lbmarks 3.
- Wi-Fi off the whole time (net-status start, mid-run, end all `wifi_enabled=off associated=no validated=no`). Battery temperature 327 at start, 329/330 before sends, 331 at end (tenths of C); no thermal waits.
- Incidents (own, minor): see Deviations.

## Setup (commands abbreviated; every adb call used the guard form with --own-ports 6311,6312)
- Copied d4\mock-1463-lb.mjs, d4\drv\*, d2\netcap.mjs to BASE\d6\ (cdp.mjs RUN/ARRIVALS paths edited \d4 -> \d6; port already 6311). Added d6\shot.ps1 and d6\drv\send6.mjs (own scripts).
- net-status start: wifi_enabled=off associated=no validated=no, exit 0. dumpsys battery temperature 327. pidof: 27586. `forward --list` (start): only phone 1's line (29f3cde9193f7ece tcp:6272, not touched). `reverse --list` (start): empty.
- `forward tcp:6311 localabstract:webview_devtools_remote_27586` exit 0; `reverse tcp:6312 tcp:6312` exit 0. /json: exactly one page, http://tauri.localhost/.
- Mock: `node d6\mock-1463-lb.mjs --port 6312 --reply-bytes 2000 --chunk-bytes 4 --chunk-delay-ms 2 --log d6\mock-requests.jsonl --arrival-file d6\arrivals.jsonl`, PID 4792. netcap `node d6\netcap.mjs 6311 d6\net.jsonl 7000`, PID 66288. Both in d6\pids.txt. My own `GET /__ping` is the first mock log line (not from the app).
- Endpoint redirect through the Settings UI (CDP hit-tested click + Input.insertText): Settings > Chat Bot URL `http://127.0.0.1:6271/v1/chat/completions` -> `http://127.0.0.1:6312/v1/chat/completions` (shot d6-05-chat-typed.png); Settings > Other Bots > Long Term Memory > custom embedding URL `http://127.0.0.1:6271/v1` -> `http://127.0.0.1:6312/v1` (d6-07-embed-typed.png). Embedding select value at that time: `custom`; password field length 0.

## LEG A (custom URL model)
### A0 positive control (Lore Plus feature not active: Enable Experimental Features was off; LC Long5000 mem's own Lore Plus value was not read because the toggle is hidden while experimental is off)
- Send: composer text `synthetic probe A0 one two three` on LC Long5000 mem (d6-09-long5000.png), hit-tested CDP click on Send at 03:53:37.640Z.
- Mock requests that arrived (arrivals.jsonl / mock-requests.jsonl, UTC 12-08): 03:53:42.202 POST /v1/embeddings (56 B, 1 input); 03:53:42.272 POST /v1/embeddings (2038 B, 1 input); 03:53:42.364 POST /v1/embeddings (65 B, 1 input); 03:53:43.060 POST /v1/chat/completions (65,465 B, stream true, messages 161, auth header present, lbmarks 0); firstchunk 03:53:43.075, streamdone 03:53:50.914. Counts: /v1/embeddings 3, /v1/chat/completions 1.
- CDP capture lines in that window (net.jsonl, from 03:53:40): only `POST ipc.localhost /plugin%3A__TAURI_CHANNEL__%7Cfetch` (Fetch) and `OPTIONS` same path, one every ~2 s (about 20 lines through 03:53:56). No line names an embeddings path, 127.0.0.1:6312 or an external host.
- Screenshot after: d6-10-A0-after.png.
### A1 settings and status
- Settings > Advanced Settings "Enable Experimental Features" (db.useExperimental): previous false -> true (hit-tested click on its label; read back true; d6-12-experimental-on.png).
- LC E250 A0 > sidebar > Character > Lorebook > Settings: "Use Global Settings" checked (previous true, left), "LoreBook+" previous false -> true (read back true). Status line text read from DOM and visible in d6-17-A1-status.png: `Keywords only: custom embedding models aren't supported for matching by meaning.` ("Entries per message" 3 shown.)
- First 3 lore entries' keywords (read from the expanded entries' key fields; entries only expanded/collapsed, not edited): LB-0 `thakgwikeshzor, phythakyel`; LB-1 `oomthakkeshfip, fipkeshgwioom`; LB-2 `yeloomgwi, thakzorxelzor`. Keyword used in messages: `thakgwikeshzor`.
### A1 send 1 (n=1) on LC E250 A0
- Text `synthetic probe A1a thakgwikeshzor one two`; click 03:56:49.067Z.
- Mock: 1 POST /v1/chat/completions at 03:56:50.082Z (99,657 B, stream, messages 155, lbmarks 3), firstchunk 03:56:50.100, streamdone 03:56:57.914; POST /v1/embeddings: 0 (new mock log lines since the previous send: connect + that one request only).
- CDP capture for the window: 17 lines, all ipc.localhost /plugin:__TAURI_CHANNEL__|fetch (POST 13, OPTIONS 4 by line inspection); no embeddings path, no 127.0.0.1:6312, no external host.
- Screenshot d6-20-A1a-after.png. No error dialog (send6 dialog probe `[]`).
### A1 send 2 (n=2) on LC E250 A0
- Text `synthetic probe A1b thakgwikeshzor three four`; click 03:57:38.621Z (20 s after send 1 finished plus script waits).
- Mock: 1 POST /v1/chat/completions at 03:57:39.068Z (99,863 B, stream, messages 154, lbmarks 3), streamdone 03:57:46.967; POST /v1/embeddings: 0.
- CDP capture: 12 lines, all ipc.localhost fetch (POST 9, OPTIONS 3). Screenshot d6-21-A1b-after.png (user text and reply `[mock-reply]` visible).

## LEG B (hosted openai3small, key empty)
- Settings > Other Bots > Long Term Memory > Embedding: previous value `custom`. Opened the select (native popup, d6-22-select-open.png); selected "OpenAI text-embedding-3-small" with one guard `shell input tap 500 1356` (exit 0, coordinates read from the screenshot; popup is the system select list). Select value read: `openai3small`; password field length 0; page shows "OpenAI API key", "No key", empty field, "No connection yet. A key typed here is saved as a new connection." (d6-23b-openai-selected.png). Key was empty so the leg ran. Nothing typed into the key field.
- Status line (DOM and d6-24-B-status.png): `Keywords only: no API key is set for the embedding model.` (LoreBook+ still checked, Entries per message 3.)
- Send: `synthetic probe B thakgwikeshzor five six` on LC E250 A0 (header confirmed in d6-25-B-after.png); click 03:59:10.057Z.
- Mock: 1 POST /v1/chat/completions at 03:59:10.552Z (100,708 B, stream, messages 154, lbmarks 3), streamdone 03:59:18.421; POST /v1/embeddings: 0.
- CDP capture: 12 lines, all ipc.localhost fetch (POST 10, OPTIONS 2); no api.openai.com host, no embeddings path.
- Limit: Wi-Fi is off, so a request to api.openai.com could not arrive anywhere; the mock log shows only what reaches 127.0.0.1:6312. This leg alone cannot show absence beyond the code gate; neither the CDP capture (native/ipc fetches opaque) nor the mock log observes a request to the hosted address.

## Whole-run totals
- Mock (mock-requests.jsonl, request events): 1 GET /__ping (mine), 3 POST /v1/embeddings (all in A0), 4 POST /v1/chat/completions (A0, A1a, A1b, B).
- CDP net.jsonl grouped: 449x ipc.localhost /plugin%3A__TAURI_CHANNEL__%7Cfetch, 8x each tauri.localhost /logo_16.png, /logo_256.png, /logo_32.png, 1x tauri.localhost /assets/privateNetworkConsent-QfB4AxGI.js, 1 attached. No other host and no `failed`/console/log lines in the file.

## Restore (each read back after reopening the panel)
| Setting | Previous | Changed | Restored / read back |
|---|---|---|---|
| Chat Bot URL | http://127.0.0.1:6271/v1/chat/completions | 6312 | read after reopening: http://127.0.0.1:6271/v1/chat/completions |
| LTM embedding URL | http://127.0.0.1:6271/v1 | 6312 | read: http://127.0.0.1:6271/v1 |
| LTM embedding model | custom | openai3small | read: custom (native popup tap `input tap 500 1978`, exit 0); password field length 0 before and after |
| Enable Experimental Features | false | true | read: false |
| LoreBook+ on LC E250 A0 | false | true | turned off (read false) while experimental was temporarily on again, because the toggle is hidden when experimental is off; not re-read after the final experimental off (toggle hidden) |
Left behind: 4 user messages and 4 mock replies (1 on LC Long5000 mem, 3 on LC E250 A0), lore entries expanded/collapsed only. Not touched: connections, keys, other characters.

## Deviations / incidents
1. My first `Menu` click matched the composer's Menu button (350,719) instead of the rail Menu; a popup (Continue Response / Screenshot / Post File / Auto Suggest / Modules, d6-11-menu-mishap.png) opened, no item chosen; I clicked the same button again to close it. No message was sent by it (verified: next chat requests only from my sends).
2. Restore order slip: I turned experimental off before Lore Plus, found the toggle hidden (d6-29-lore-after-exp-off.png shows only "Use Global Settings"), turned experimental on again, Lore Plus off, experimental off again.
3. send6.mjs crashed once at the start of A0 (arrivals.jsonl did not exist yet); the click had already been sent and the send proceeded; I read results from the mock files afterwards.
4. Status bar showed an extra triangle-down icon at 12:59 (d6-25-B-after.png), gone at 1:02 (d6-31-end-final.png); no action taken; net-status at that moment: wifi_enabled=off associated=no validated=no.
5. No refusals (no exit 89/92/93/95/97), no PICK-LOCK, no stray input, no key-like value printed or typed.

## End state
- Killed only PID 4792 (mock) and 66288 (netcap) (both checked as `node` first, verified gone). `forward --remove tcp:6311` exit 0; `reverse --remove tcp:6312` exit 0. `reverse --list`: empty (exit 0). `forward --list`: only the phone-1 line `29f3cde9193f7ece tcp:6272 localabstract:webview_devtools_remote_22133` (not mine). net-status end: wifi_enabled=off associated=no validated=no. Temperature 331 (33.1 C).
- App in front on LC E250 A0 with the left sidebar open at Character > Lorebook > Character sub-tab listing LB-0.. (d6-31-end-final.png); settings panels closed.

## Files
- Screenshots BASE\shots\d6-01-start.png ... d6-31-end-final.png (key: 05, 07, 09, 10, 12, 16, 17, 20, 21, 22, 23b, 24, 25, 26, 29, 30, 31).
- Raw: BASE\d6\mock-requests.jsonl, arrivals.jsonl, net.jsonl, pids.txt, scripts d6\drv\*, d6\netcap.mjs, d6\shot.ps1. Guard log BASE\run\adb-commands.log.

---
## d7

STATUS: DONE WITH OBSERVATIONS. All 4 rows ran, n=3 each, on the BASE build. Observations only, no pass/fail.

# d7: d4 rows repeated on BASE (pre-#1531 ff22509a2, unsigned sha B6CAC605..., test-key signed, data kept), Note 9 phone 2 (2ac80128013f7ece)

## Summary
- Same method, scripts (copied d4 -> d7\, paths/serial/ports 6311/6312 only) and flags as d4 (see d4-result.md). I did not verify the installed hash. Viewport 411x773.
- Start: app was not running (pidof empty); launched with guard `shell am start -n io.github.yor42.risutanium/.MainActivity` (exit 0), pidof 30983, `forward tcp:6311 localabstract:webview_devtools_remote_30983` exit 0, /json one page. `reverse tcp:6312 tcp:6312` exit 0 (reverse list was empty). Mock PID 56524 (d7\pids.txt), same flags as d4, /__ping ok.
- Fresh load: Page.reload (no dialog); page alive 18,711 ms before reload, 126,797 ms (first heap read) and about 115 s at the first send's start. Rep 1 of Long5000 mem is the first send of the fresh page.
- Thermal before rows: 33.2 / 33.5 / 33.6 / 33.6 C (all <= 34.0, no waits); 33.1 at start (331), 33.6 at end. Higher than d4 (31.3-31.9), observation only. Wi-Fi off/no at start, before the run and at end.
- Endpoint redirect through the Settings UI exactly as d4 (chat URL 6271/v1/chat/completions -> 6312/v1/chat/completions; embedding URL 6271/v1 -> 6312/v1) and restored at the end, both re-read in the UI. Clock skew -4107.5 ms. Rows ran 13:08:04-13:16:58.

## Rows (per send, ms; baselines phone 1 debug MEASURE e6f97e94e: mem 6,369, nomem 982; different phone/build, no judging)
1. LC Long5000 mem
 - rep1 (cold): textVisible 108.2, request 7,120, LT 4,763 (all pre-request), gap 4,744.6, LBMARK 0, embed calls 3 (3 inputs; d4 rep1 on FIX had 19), bytes 67,562, reply done 15,099.1, heap 56.6 MB
 - rep2: 104.5, 6,370.1, LT 4,041, gap 4,041.2, embed 3, bytes 69,634, done 14,355.2, heap 73.6
 - rep3: 104.6, 6,431.2, LT 3,856, gap 3,859, embed 3, bytes 71,726, done 14,441.6, heap 55.2
 - request median 6,431.2 (6,370.1-7,120); LT median 4,041 (3,856-4,763); gap median 4,041.2 (3,859-4,744.6).
2. LC Long5000 nomem
 - rep1: 104.6, 958.5, LT 775, gap 735.1, LBMARK 0, embed 0, bytes 106,432, done 8,922.5, heap 68.3
 - rep2: 102.5, 933.7, LT 764, gap 752, bytes 106,750, done 8,915.4, heap 67.6
 - rep3: 96.1, 906.9, LT 786, gap 785.5, bytes 107,313, done 8,883.4, heap 69.4
 - request median 933.7 (906.9-958.5); LT median 775 (764-786); gap median 752 (735.1-785.5).
3. LC E0
 - rep1: 98.3, 429.1, LT 295, gap 299.6, LBMARK 0, embed 0, bytes 101,673, done 8,367.7, heap 59.1
 - rep2: 99.8, 386.9, LT 247, gap 248.5, bytes 101,856, done 8,319.4, heap 51.7
 - rep3: 91.5, 383.9, LT 252, gap 250.6, bytes 102,673, done 8,343.2, heap 47.9
 - request median 386.9 (383.9-429.1); LT median 252 (247-295); gap median 250.6 (248.5-299.6).
4. LC E1000 A0
 - rep1: 98.6, 566.2, LT 438, gap 434.3, LBMARK 0, embed 0, bytes 101,490, done 8,598, heap 56.9
 - rep2: 99, 500.8, LT 375, gap 366.2, bytes 101,673, done 8,437.6, heap 51.8
 - rep3: 100.9, 535.3, LT 408, gap 398.2, bytes 102,493, done 8,442.6, heap 50.9
 - request median 535.3 (500.8-566.2); LT median 408 (375-438); gap median 398.2 (366.2-434.3).

For comparison, d4 on FIX (same phone, same day) request medians: mem 2,761.8, nomem 592.9, E0 259, E1000 A0 323.6.
Each send produced exactly one chat completion request; embedding calls only in row 1 (3/3/3).

## JS heap after forced GC (HeapProfiler.collectGarbage then Performance.getMetrics JSHeapUsedSize; heap.txt)
row1 before 41.1 / after 46.3 MB (alive 126,797 / 234,502 ms); row2 52.3 / 53.3 (274,395 / 365,046); row3 50.1 / 42.6 (404,833 / 493,340); row4 45.7 / 40.7 (532,996 / 621,987).

## Deviations / incidents
1. One foreground tool call (reload + probe + screencap in the same call as the mock start) hit the 90 s timeout and went to the background; it finished on its own, nothing lost. Page state was re-probed afterwards (11 LC icons).
2. No guard refusals, no stray input, no key-like fields printed. Chats of the 4 tested characters hold more synthetic "r1 d7-..." messages; left as is.

## End state
- Mock PID 56524 stopped (verified gone). `reverse --remove tcp:6312` exit 0, `forward --remove tcp:6311` exit 0; reverse --list and forward --list empty; net-status wifi_enabled=off associated=no validated=no; battery 33.6 C.
- URLs restored (chat and embedding re-read in UI). App in front on the LC E1000 A0 chat with the page alive 745 s at the last probe, 11 LC icons (shots\d7-02-end.png, shots\d7-01-reloaded.png). Lease untouched.

---
## d8

STATUS: DONE WITH OBSERVATIONS. 3 idle windows ran on the BASE build (pre-#1531 ff22509a2 as installed by the orchestrator; hash not verified by me). Observations only.

# d8: d5 idle windows repeated on BASE, Note 9 phone 2

## Setup
- pidof io.github.yor42.risutanium: 30983 (new). `forward tcp:6311 localabstract:webview_devtools_remote_30983` exit 0; /json one page (http://tauri.localhost/). forward --list and reverse --list were empty before. net-status wifi_enabled=off associated=no validated=no at start, before E0 window, at end.
- Scripts copied d5 -> d8\drv (cdp.mjs RUN path to d8, port 6311). Method, settle rule (no long task for 10 s), localStorage risu-measure-savepass (previous null, set "on", Page.reload, no dialog; removed at end, read back null), mock flags and Settings-UI redirect exactly as d5. CSS y offset of 24 px used; Connections not opened.
- Function presence on BASE after reload: savePass meter present; `shadowTally` typeof function; `shadowSlots` typeof function (both present on BASE as well; slot record keys verdictShadow, shadowTripwire, shadowTripwireMs; tally keys as in d5). Observation only.

## Windows (180 s each)
| window | char | send | battery before/after (C) | long tasks (s into window, ms) | n | sum ms | max ms | meters |
|---|---|---|---|---|---|---|---|---|
| b1 E3000A0-1 | LC E3000 A0 | no | 33.9 / 33.8 | (19.7,150) (21.9,208) (63.4,220) (94.6,134) (125.6,206) (156.8,134) | 6 | 1052 | 220 | savePasses 0, yield 0, commits 0, signal slots 87 |
| e E0send | LC E0 | 1 send, 9,250 ms wallclock to reply done, then 180 s | 33.8 / 33.6 | (0.3,66) (16.9,126) (31.6,215) (85.5,208) (147.6,202) | 5 | 817 | 215 | savePasses 1, yield records 1, commits 0, signal slots 87 |
| b2 E3000A0-2 | LC E3000 A0 | no | 33.5 / 33.4 | (7.6,63) (22.2,238) (40.9,55) (105.0,216) (136.1,51) (167.1,202) | 6 | 825 | 238 | savePasses 0, yield 0, commits 0, signal slots 87 |

Settle times: b1 25,679 ms (page alive 48,488 ms at settle), E0 10,452 ms (alive 286,304), b2 14,093 ms (alive 505,072). Page alive at end of b2 687,175 ms; before settings restore 731,024 ms. d5 mock-requests analog: d8\mock-requests.jsonl 4 lines after the E0 window.

shadowTally read right after each window:
- b1: hits 6, misses 0, refused 0, clears 0, tripwireRuns 0, disagreements 0; shadowSlots length 87, tripwire-true slots 0.
- E0send: hits 7, misses 1, refused 0, clears 0, tripwireRuns 0, disagreements 0; slots length 87, tripwire-true 0.
- b2: hits 6, misses 1, refused 0, clears 0, tripwireRuns 0, disagreements 0; slots length 87, tripwire-true 0.
Raw: d8\out\idle\*.json, d8-b1.txt, d8-e.txt, d8-b2.txt.

## Endpoint redirect and restore
- Chat URL http://127.0.0.1:6271/v1/chat/completions -> http://127.0.0.1:6312/v1/chat/completions; LTM embedding URL http://127.0.0.1:6271/v1 -> http://127.0.0.1:6312/v1 (values read back after typing). Mock PID 38324 (d8\pids.txt), /__ping ok, `reverse tcp:6312 tcp:6312` exit 0.
- Restored through the UI; reread after reopening: chat http://127.0.0.1:6271/v1/chat/completions, embedding http://127.0.0.1:6271/v1.

## End state
- Killed only PID 38324; `forward --remove tcp:6311` exit 0; `reverse --remove tcp:6312` exit 0; reverse --list and forward --list empty; port 6312 has 0 connections; net-status off/no; battery 33.3 C. Max battery read 33.9 C, no thermal waits. App shows LC E3000 A0 chat (shots\d8-02-end.png); settings and sidebar closed; app not restarted. Lease not touched.
- Screenshots: shots\d8-01-redirected.png (settings menu open after first close click; closed with a second click), d8-02-end.png.
