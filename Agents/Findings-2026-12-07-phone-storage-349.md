# #349 Phone storage and performance batch, Note 9 measurements (2026-12-07)

Record only. No application code changed. Observations and numbers; no PASS/FAIL wording beyond each row's own text. Perf bars are soft (MC-7895).

## Identity of what was measured

- Hardware class: Samsung Galaxy Note 9 SM-N960N ("phone 1"), Exynos 9810, Android 10, 1080x2220 override of a 1440x2960 panel, density 420, WebView Chrome/156.0.8078.47 (V8 15.6.75.19), screen on unless stated.
- Build: MEASURE release APK (`VITE_RISU_MEASURE=1`) of origin/main `a32986c9e`, unsigned input sha256 `2BAA589CD198CA58627039C625B0DB0F45CD3752C78F08C0D0C53466175300F8`, re-signed with the test key by `sign-install.ps1 -Kind release` (first run verdict=fail `signature-mismatch`, nothing changed; rerun with `-AllowClear` per MC-3874: verdict=pass, debuggable=False, test-key sha256 `69c387cd...29aaf`). Device `base.apk` sha256 `1bcde41ba8d6edf6b5262e723394b4a7ab9d3e19a9a8a124faa97acce32d3443` (the re-signed, zipaligned file, so it differs from the unsigned hash by construction). Package `io.github.yor42.risutanium`, versionName 0.1.0.
- Method: one Note 9 lease (request `p349ps-n9`), eight registered device dispatches `349ps-d1..d8`, each at most 28 min, adb only through `Agents/Tools/device-guard/adbg.mjs`, Wi-Fi off (`net-status` wifi_enabled=off associated=no at every start and end), no reverse left behind, synthetic fixtures only. `console.*` is stripped, so every reading is from the page rings (`__risuSweepDryRun`, `__risuImportPhases`, `__risuSavePassMeter`, `__risuChatPhases`, `__risuSanitize`), `/proc/<pid>/stat` ticks (CLK_TCK assumed 100), `dumpsys battery|meminfo|gfxinfo|thermalservice` and `interaction-timer.mjs`. Raw files (rings, screenshots, pss tsv, guard logs) are in `%TEMP%\risu-349ps\run\d1..d8`; they are not committed.
- Fixtures (host-built synthetic, `%TEMP%\risu-349ps\fx`): `assets20k.bin` (20 characters, 20,026 assets), `device500.bin` (500 characters, 164 modules, 514 assets, 20.5 MB), `c664-scene.bin` (6 characters: C664 N30, N300, N600, N600 Prose, R1, N10000; mock at 127.0.0.1:6272), `c04-heavy.bin`, `cssheavy.bin` (one-off, see R5; 2 characters, 2.1 MB). No repo generator exists for a CSS-heavy card: it was made by patching a decoded .bin's first character with a CSS block plus 96 infinitely animated elements per message (30 messages).
- Battery temperature was read before timed rows. It stayed at or below 34.0 C in R1 to R4 and the plain R5 profile, and reached above 34.0 C in the R5 CSS-heavy series, R6 and R7 as listed per row; cooling by screen-off in 30 s steps was done only where stated.

## Row status summary

| Row | Source | Status |
|---|---|---|
| R1 | #214/#261 startup asset sweep multi-boot | PARTLY DONE: boots 0 and 1 done; boot 2 and the 25 h leg NOT RUN (resume steps below) |
| R2 | #191 .bin export cold-collect timing | DONE (3 exports; export 1 PSS not captured) |
| R3 | #192 save-planning re-measure | DONE |
| R4 | #196 prompt script cache memory | DONE with deviations |
| R5 | #217 slow chat open incl. CSS-heavy card | PARTLY DONE: warm series done; cold counts below 5, cold N10000 NOT RUN |
| R6 | #209 heat and battery, card-effects fixes | PARTLY DONE: arms A1 and B1 only; second arms and hidden-page leg NOT RUN |
| R7 | #264 warmth on a long chat, mounted-message cap | PARTLY DONE: three arms ran; matched control not obtained; #205 D1-D7 NOT RUN |

No row is marked STALE (the decision was made from the investigator's source read, not from the device runs): each row's mechanism (startup sweep, cold-collect phase string, save-pass meter, prompt-script cache outcomes, chat-open sanitize, Reduce card effects, mounted-message cap) exists on `a32986c9e`. R2 and R3 had no earlier answer on main; R1's 24 h part had never been observed.

## Common deviations and incidents

- Phone 1 lease: the helper `workflow-device-reset.mjs start` ran in d1 and printed status ok. The helper `end` in d8 exited 3 ("no start baseline for this request and phone in the run folder"): its `--run` pointed at d8 while the baseline sits in d1. It released the lease anyway; `lease-status` now shows phone 1 `needsReset: true`, reason `released-unchecked`. I did not retry with another `--run`. Phone 1 therefore needs the reset check before its next lease. Phone 2 was not used by this session (a `lease-status` read at the end showed it free and `needsReset: false`).
- Profile and setting changes the runs left behind on phone 1: profile = whatever `cssheavy.bin` import left (C04 Chat-Level and CSSHEAVY Card; earlier profiles replaced by `pm clear` plus import); measurement switches `risu-measure-import` and `risu-measure-savepass` were set to `on` in d2 and read `on` through d3 (localStorage, wiped by the `pm clear` calls in d4 and d7; d7 states no switch was set); two letters "x" were typed through the UI in R3 into an Author's Note and a module description (in a profile cleared by the `pm clear` at the start of d4); the R6 runs toggled "Reduce card effects" and "New Settings screen (preview)" on and restored both through the UI to the found state. Nothing was typed into any key field.
- Download hygiene: every pushed fixture was removed by exact name with `fixture-push.ps1 -Remove`; the d2 exports `exp349-1/2/3.bin` were removed with `rm` by exact name and `stat` returned "No such file". The native picker screenshots in d4 and d7 still listed `exp349-*.bin` rows; the cause (stale picker listing or not) was not checked.
- One forward not mine (`2ac80128013f7ece tcp:6312`, another serial) showed in `forward --list` during several dispatches and was never touched.
- Guard: no refusal (exit 89/92/93/95/97/99) occurred in any guard log that was read; one mistaken tap (d2 export 1) and the d8 blind taps are listed in their rows.

## R1 #214/#261 startup asset sweep multi-boot (dispatch d1)

Status: boots 0 and 1 DONE; boot 2 and the 25 h leg NOT RUN (by design: the lease is not held for 25 h).

Commands and steps:
- `pm clear io.github.yor42.risutanium` (own call, Success); `fixture-push.ps1 -Serial 29f3cde9193f7ece` of `assets20k.bin`; `am start -n io.github.yor42.risutanium/.MainActivity`; `forward tcp:6271 localabstract:webview_devtools_remote_<pid>`; `risu-measure-import=on` set over CDP, force-stop, relaunch, read back `on`.
- Import through the app's own load-backup UI. Attempt A (CDP file-chooser interception plus `DOM.setFileInputFiles` with a device path) ended in the app alert "cannot read file, nothing imported", nothing imported (superseded, kept). Attempt B: CDP trusted clicks to the native Downloads picker (shot-native-picker.png), `adb input tap 335 587` on the `assets20k.bin` row identified in that screenshot, native check 18 headers / 18 reads 700 ms, 20,027 entries, second confirm box (~0.7 GB needed, ~105 GB free; shot-confirm2.png), accepted by trusted click at 21:00:43.9. Ring: "native route: copy started, 20027 entries, workers 1" at page t=284306 ms. The page reloaded about 16 s after copy start. My poll did not catch the reload, and I ran `am force-stop` at 21:01:46.5, after the import had finished. No orphan state was produced by an interrupted copy.
- Reads: `await window.__risuSweepDryRun.run()` at T+60, T+120 and T+180 s after each launch.

Numbers (all identical in every read): status done; assets.count 20026; limit 50000, auto true, limitReason within-limit; candidates.count 0; ageRecord state ok, `at` 1796644905566 ms (phone epoch), items 0, stillCandidates 0; Home "Characters (20)".

| Boot | Launch (host) | pid | ageMs at T+60 / T+120 / T+180 | App PSS KiB | Sandbox PSS KiB |
|---|---|---|---|---|---|
| 0 | 21:01:56 | 10122 | 79639 / 139186 / 199650 | 207110 (java 27616, native 30240, graphics 61591) | 182291 |
| 1 | 21:05:14 | 10682 | 278050 / 337642 / 397602 | not taken | not taken |

`ageRecord.at` did not change between boot 0 and boot 1, and `assets.count` stayed 20026. Phone clock (`shell date +%s`) 1796644924 before boot 0, 1796645112 at its end, 1796645307 at the end of boot 1. Battery 32.4 C before install, 32.3 C at the boot ends, level 100.

Observations not made: the quiet-trigger (30 s idle) effect was not separately observed (the first read already showed the record written about 19 s before boot 0 launch); no orphan scenario (the copy took ~16 s).

Resume steps for boot 2 and the 25 h leg (NOT RUN): the profile (20 characters, 20,026 assets) is no longer on the phone because later dispatches ran `pm clear`; re-import `assets20k.bin` first (steps above), read `run()` at T+60/120/180 for boot 0, then idle until the phone clock (`shell date +%s` through the guard) is at least `ageRecord.at/1000 + 86400` plus margin (for this run that would have been 1796731305), relaunch without `pm clear`, idle 3 min, read `run()`. The sweep had 0 candidates in this run, so a 25 h wait on this fixture would not show a deletion: candidates need assets unreferenced for `SWEEP_MIN_AGE_MS` (24 h), which needs a fixture that leaves unreferenced assets, or one real orphan created by an interrupted import (copy of 20k assets takes ~16 s on this phone, so a force-stop must be sent in that window).

Screenshots: shot-boot0-launch.png, shot-importing.png, shot-native-picker.png, shot-confirm2.png, shot-boot0-launch2.png, shot-boot1-launch.png (run folder d1).

## R2 #191 .bin export cold-collect timing (dispatch d2)

Status: DONE. Export 1 PSS not captured.

Setup: `pm clear`, `fixture-push` of `device500.bin` (20,524,769 bytes, sha256 `8BFB3EE1...EB8B`), `risu-measure-import=on` and `risu-measure-savepass=on`, import through the load-backup UI (`adb input tap 335 590` on the row seen in shot-picker.png). Page reload about 148 s after the tap; Home shows Characters (500). Ring: import commit "tail units start, 548 units plus manifest 4477 B"; store2 clean-up `deleted=6`. Profile: 500 characters, 164 modules, 514 assets. Two further boots (pids 14545, 14965), ~3 min idle each. Battery 32.2 to 32.8 C throughout; level 100.

Export route: Settings > Backup & Files > "Save Backup Locally" > confirm YES > native save picker in Download > file name typed with `input text`; every tap position taken from a screenshot of the same step (shot-exp1-c/d/e, shot-exp2-c/e, shot-exp3-a/b/c). Page ring times are page ms from `window.__risuImportPhases`.

| | Export 1 (no restart since boot 3, idle 3 min) | Export 2 (no restart) | Export 3 (after force-stop and relaunch, pid 17700) |
|---|---|---|---|
| export start (page ms) | 198659 | 422495 | 32870 |
| cold collected | 204391 | 428090 | 38751 |
| cold-collect, collected minus start | 5732 ms | 5595 ms | 5881 ms |
| writer opened | 347000 | 459287 | 73478 |
| database encoded / staged | 350484 / 351133 | 462767 / 463522 | 77326 / 78051 |
| page entries staged | 354656 | 466780 | 81365 |
| assets done (native state=done, missing 0) | 355177 | 467307 | 81876 |
| closed | 355182 | 467312 | 81885 |
| total, closed minus start | 156523 ms | 44817 ms | 49015 ms |
| writer opened to closed (pure write) | 8182 ms | 8025 ms | 8407 ms |
| listed to writer opened (includes my picker steps) | 142582 ms | 31173 ms | 34700 ms |
| "native export: fallback" phase | none | none | none |
| heapMiB at records | 45 | 45 | 38 |
| battery before / after (tenths C) | 323 / 323 | 324 / 324 | 324 / 322 |
| file size (`stat`, exact name) | 44,618,449 B | 44,618,425 B | 44,618,406 B |

Cold-collect phase string, export 1 (verbatim fields): stubChars=500 stubReadMs=3007 stubEncodeMs=282 stubEncodeMsMax=23 stubRawBytes=33378036 stubPackedBytes=11825972 stubAhead=3 stubHeldMax=4 stubRetries=0 stubFailed=0 stubColdRootsMs=12 stubLoopMs=4112 legacyCollectMs=25 moduleSnapshotMs=1561 moduleSnapshotCount=164 stubPackWaitMs=581 stubPackDrainMs=13 stubPackFallbacks=0 stubPackHeldMax=4 rangeReads=3 rangeMs=23 rangeWallMs=23 store2Reads=0 store2Ms=0 rangeMaxInFlight=1 store2BatchCalls=661 store2BatchFallbackKeys=0 store2BatchMs=16764 store2BatchOffCalls=0 netHeld=0 netTicks=3 netTickMs=25 residentsAtStart=0. Exports 2 and 3: stubReadMs 2801 / 2865, stubEncodeMs 318 / 280, stubLoopMs 3990 / 4041, moduleSnapshotMs 1554 / 1776, stubPackWaitMs 634 / 663, store2BatchCalls 661 / 661, store2BatchMs 16246 / 17261, residentsAtStart 0 in all three. `store2BatchMs` (16.2 to 17.3 s) is larger than the 5.6 to 5.9 s cold-collect window in all three; not interpreted here.

PSS (`pss-sampler.ps1`, 1 s cycle, KiB): idle baseline about 203,000 app / 175,000 sandbox. Export 2 window (30 samples): app max 295,226, sandbox max 464,159. Export 3 window (29 samples; the window edges are estimated from host-to-phone clock offsets and the sampler started a few seconds after the click): app max 227,345, sandbox max 399,531; whole-file app max 287,359 at phone epoch 1796646488, about 2 s after the estimated window end. Export 1: NOT captured (the sampler ran as a PowerShell job that was lost with the call).

Deviations: export 1 "total" includes my picker steps (a tap at (927,1270) from shot-exp1-d.png landed on the keyboard toolbar because the layout had shifted, shot-exp1-e.png; no input reached another app; I re-tapped 저장 at (927,1043) from a fresh screenshot). A mistaken `__risuImportPhases.reset()` cleared export 1's ring after it had been saved to `ring-export-1.json`. Per-boot sweep reads for boots 2 and 3 were not taken. No cooling was needed. Cleanup: exports removed by exact name, fixture removed, forward removed, reverse list empty.

## R3 #192 save-planning re-measure (dispatch d3)

Status: DONE. Profile from R2 (500 characters, 164 modules) on a settled page (pid 17700, no relaunch). Meter: `window.__risuSavePassMeter.all()`; read with `afterSeq`. Battery 32.3 C at start to 32.0 C at the end (A reads 32.2, 32.1, 32.1), level 100. Page 21:26:50 start inferred from `performance.now()`.

Window A (idle on Home, 21:30:44 to 21:37:05, 6 min 21 s; reads at 21:32:45, 21:35:04, 21:37:05): 1 pass (seq 5, tick, modules=true, ms 244.1, modulesMs 38.9, syncMs 204, frontMs 40.4, listMs 16, scopeMs 21.5, sinkMs 9.1, carriedMs 8, finishTreeMs 61, puts 78, moduleCount 3). Gap seq 4 to seq 5 was 301.2 s; no pass in the last 4 min of A.

Edit window B (21:37:05 to 21:42:33): UI route Characters (500) > row Synthetic 499 > side panel > Character tab > Author's Note, `input text x`; then Settings > Modules > Synthetic Module 0 description, append `x`, "Edit Module". Idle part (3 min from 21:39:33) ran with the Settings menu in front, not Home (shot-d1.png). No pass occurred in those 3 idle minutes. Passes in B: edit 3, tick 4, whole 0, rewriteAll 0.

Every pass (ms; syncMs; split fields all ms):

| seq | kind | modules | chars | ms | syncMs | modulesMs | finishTreeMs | puts |
|---|---|---|---|---|---|---|---|---|
| 1 | edit | true | 0 | 217.8 | 172 | 38.1 | 67.2 | 78 |
| 2 | tick | true | 0 | 134.9 | 113 | 32.9 | 54 | 78 |
| 3 | tick | true | 0 | 132.9 | 98 | 18.5 | 55 | 78 |
| 4 | tick | true | 0 | 257 | 208 | 42.6 | 64 | 78 |
| 5 | tick | true | 0 | 244.1 | 204 | 38.9 | 61 | 78 |
| 6 | edit | false | 1 | 185.8 | 176 | 0.7 | 83 | 65 |
| 7 | tick | true | 1 | 199.8 | 156 | 69.2 | 25 | 54 |
| 8 | edit | false | 1 | 152.6 | 143 | 0 | 48 | 34 |
| 9 | tick | true | 1 | 197.1 | 148 | 60.8 | 23 | 54 |
| 10 | tick | true | 1 | 163.5 | 122 | 43.0 | 24 | 54 |
| 11 | edit | true | 1 | 182.7 | 141 | 64 | 25 | 56 |
| 12 | tick | true | 1 | 184.1 | 138 | 52.9 | 28 | 54 |

Other split fields (scopeMs, sinkMs, listMs, frontMs, carriedMs, planTailMs, charactersMs) are in `meters-all.json` / `passes.csv` (run folder d3). Computed: all 8 module-flagged ticks (seq 2, 3, 4, 5, 7, 9, 10, 12): ms median 190.6, min 132.9, max 257; modulesMs median 42.8, min 18.5, max 69.2. Tick passes with modules=true: 8 of 8 (window A 1 of 1, B 4 of 4, before A 3 of 3). Edit passes (seq 1, 6, 8, 11): ms 217.8, 185.8, 152.6, 182.7 (median 184.3), modules true on 2 of 4. Spacing between module-flagged ticks (s): 5.4, 33.0, 301.2, 259.1, 31.9, 27.0, 50.3. Longest pass A 244.1 ms, B 199.8 ms, overall 257 ms. `moduleCount` 3 on module-flagged passes, 0 on seq 6 and 8.

App PSS once at 21:43 (`dumpsys meminfo`): total 208,822 KiB (Java 8,912, native 44,624, graphics 56,723). Deviations: B1 was first read about 7 min after A3 and carries the passes caused by the UI steps; the first read helper clashed with the `RM` alias and failed before any adb/CDP action. Profile edits (two letters) were through the UI only.

## R4 #196 prompt script cache memory (dispatch d4)

Status: DONE with deviations. Fixture `c664-scene.bin` (6 characters), mock `mock-openai.mjs --port 6272 --delay-ms 200 --reply-bytes 2400` through `mock-reverse.ps1`; 20 requests reached the mock in total (10 R1, 10 N10000). `pm clear` before import (own call). Chat opened from Home list for R1; N10000 and N30 reached through the side-panel character tiles (deviation). No localStorage switch set; `__risuChatPhases` appeared once a chat was open. Battery 32.0 C at start, 33.0 C at hand-back (peak 33.0), level 100.

R1 (30 messages, 10 editoutput + 10 editdisplay scripts, Lua trigger): sends made via `Input.insertText` plus a trusted click on `button[aria-label=Send]`. Labels 5, 7, 9 of the first loop made no request (no Send button found at that moment); three compensating sends (labels 11-13) were added, so 10 requests were made. Checkpoint "r1-after-10" is after 7 requests, "r1-after-10b" after 10.

| checkpoint | JS heap after GC MiB (before GC) | DOM nodes | app PSS KiB | sandbox PSS KiB |
|---|---|---|---|---|
| r1-base | 24.5 (25.0) | 10486 | 192596 | 172825 |
| after 1 request | 28.8 (37.2) | 10765 | 203278 | 222866 |
| after 2 | 30.0 (33.2) | 11117 | 224804 | 235956 |
| after 3 | 30.7 (39.8) | 11394 | 221003 | 239278 |
| after 7 | 32.1 (42.8) | 12508 | 225474 | 241984 |
| after 10 | 31.2 (41.9) | 13315 | 205424 | 226317 |

Prompt-script cache outcomes per snapshot (`__risuChatPhases` script records): `uncached` about 99.5 % of records, `miss` 1 to 4 per request, `hit` 0, `empty` 0, `aborted` 0, scans 0, earlyRejects 0 in every snapshot (13 snapshots, 319 to 1196 records each; labels 5, 7, 9 are the late records of the previous send). The ring holds at most 2000 script records; it was full from the third snapshot, so counts are per-snapshot deltas. Per-request sums: 518 to 1780 ms (label 1: editoutput 998.7, editdisplay 317.3, editprocess 2.7, editinput 17.3).

N10000 (10,000 messages, no scripts): 10 sends, all reached the mock, per-send wall (click to second mock log line) 2523, 1738, 1720, 1662, 2263, 1685, 1697, 1679, 1712, 2148 ms.

| checkpoint | JS heap after GC MiB (before GC) | DOM nodes | app PSS KiB | sandbox PSS KiB |
|---|---|---|---|---|
| n10k-base | 70.5 (89.2) | 10526 | 221519 | 266313 |
| after 1 | 72.8 (85.5) | 10827 | 217570 | 279449 |
| after 2 | 76.2 (117.2) | 11110 | 233775 | 313163 |
| after 3 | 76.4 (92.2) | 11381 | 232081 | 331109 |
| after 10 | 78.2 (134.8) | 16892 | 232890 | 301859 |
| N30 open after (idle 20 s) | 64.7 (87.1) | 10579 | 209218 | 270125 |

Sampler (1 s cycle) peaks: send 1 window app 249,308 / sandbox 329,989 KiB; send 10 window app 257,135 / sandbox 417,673; over sends 2-9 app 269,500 / sandbox 483,799 (includes forced-GC checkpoints). The ring was saturated (2000 `empty` records) in all ten N10000 snapshots, so per-send counts there are lower bounds. Mounted-chat markup: the last N10000 message was not seen on screen after send 10 (view scrolled up); completion is from the mock log and the DOM marker count (2).

Cleanup: fixture removed, mock stopped by recorded PID 51988, `reverse tcp:6272` removed, forward removed.

## R5 #217 slow chat open including a CSS-heavy card (dispatches d5 and d7)

Status: PARTLY DONE. Warm series done on both profiles; cold counts below 5; cold N10000 NOT RUN.

Tool: `interaction-timer.mjs` (`deltaMs` of the interaction timer, ms). Chat screen mounts 30 `.chat-message-container` nodes in every chat; a plain message selector is present at arm, so stop selectors were per-chat table counts (d5: `.chattext table` min-count 15 for N30 and N600, 5 for N10000, with C664 N600 Prose as "other" chat; d7: described below). All timer results: void=false, presentAtArm=false, timedOut=false. Battery d5: 33.1 to 33.7 C; d7: 33.8 to 34.6 C. `wm size` 1080x2220 override, density 420; CDP innerWidth 411, innerHeight 773, dpr 2.625.

Plain profile (d5, `c664-scene.bin`), per-run deltaMs:

| chat | route | n | all deltaMs | median | min | max |
|---|---|---|---|---|---|---|
| N30 | warm sidebar | 5 | 468, 422, 394, 492, 298 | 422 | 298 | 492 |
| N30 | warm Home | 5 | 493, 527, 526, 506, 517 | 517 | 493 | 527 |
| N30 | cold (Home card) | 3 | 566, 667, 672 | 667 | 566 | 672 |
| N600 | warm sidebar | 5 | 524, 395, 398, 399, 378 | 398 | 378 | 524 |
| N600 | warm Home | 5 | 587, 496, 621, 563, 513 | 563 | 496 | 621 |
| N600 | cold (Home card) | 2 | 622, 567 | 594.5 | 567 | 622 |
| N10000 | warm sidebar | 5 | 749, 647, 562, 566, 659 | 647 | 562 | 749 |
| N10000 | warm Home | 5 | 1604, 707, 704, 629, 685 | 704 | 629 | 1604 |
| N10000 | cold (Home card) | 0 | NOT RUN | | | |

Sanitize ring (`__risuSanitize.snapshot()`, reset before each open; total ms = row-empty plus row-run), median ms per open: N30 85 (sidebar), 108 (Home), 120 (cold); N600 72, 88, 112; N10000 40, 45. Median sanitize over median open: N30 20.1 %, 20.9 %, 18.0 %; N600 18.1 %, 15.6 %, 18.8 %; N10000 6.2 %, 6.4 %. Per-run values are in the d5 result file.

Select ring: all 41 post-open snapshots held only `kind: "cbs"` records; no start/flushed/bumped or `sinceStartMs` record appeared on either route. The start-to-flushed-to-bumped deltas are therefore NOT AVAILABLE; the shares above use sanitize only.

Cold route: force-stop, relaunch (the app restores the last chat), 40 s idle, Home via the sidebar, reset rings, arm, tap card. A sidebar cold open was not possible. Cold counts 3, 2 and 0 stopped at the time limit.

CSS-heavy card vs plain control (d7, `cssheavy.bin`, `pm clear` before import; selectors `.x-risu-cssh` min-count 30 for the CSS-heavy card, `.chattext:not(:has(.x-risu-cssh)) table` min-count 30 for C04 Chat-Level; each warm open is a switch from the other chat via Home, arms alternated):

| chat | series | n | all deltaMs | median | min | max |
|---|---|---|---|---|---|---|
| CSSHEAVY Card | warm | 5 | 3651, 3658, 3600, 3728, 3713 | 3658 | 3600 | 3728 |
| C04 Chat-Level | warm | 5 | 773, 511, 606, 607, 619 | 607 | 511 | 773 |
| CSSHEAVY Card | cold | 3 | 5987, 5876, 5831 | 5876 | 5831 | 5987 |
| C04 Chat-Level | cold | 3 | 1039, 1102, 1028 | 1039 | 1028 | 1102 |

presentMs (selector present, before two frames): CSSHEAVY warm 1162, 1159, 1078, 1168, 1184; C04 warm 683, 413, 516, 468, 533; CSSHEAVY cold 1438, 1596, 1383; C04 cold 865, 868, 813. Sanitize total ms: CSSHEAVY warm 468.0, 375.4, 398.8, 452.0, 447.3 (median 447.3, count 95); C04 warm 159.9, 90.5, 142.0, 93.1, 122.1 (median 122.1, count 93); CSSHEAVY cold 442.1, 474.8, 415.0; C04 cold 156.1, 155.2, 153.9. CSSHEAVY warm sources (san-wcss1.json): row-run count 31, ms 444.4, chars 633,588, risuStyleCount 30, risuStyleMs 443.5; `parse` count 2, 23.6 ms. Ratio of median sanitize to median open: CSSHEAVY warm 12.2 %, C04 warm 20.1 %, CSSHEAVY cold 7.5 %, C04 cold 14.9 %. Select ring again held only `cbs` records.

State about 20 s after open (single readings): CSSHEAVY 6102 elements, 2688 running animations (`document.getAnimations()` playState running), `data-card-motion-off` false, heap 30,616,128 / 34,779,136 B, app PSS 202,012 KiB, sandbox PSS 602,375 KiB (privateOther 523,436), battery 34.6 C; C04 2877 elements, 0 running animations, heap 28,241,948 / 31,895,552 B, app PSS 191,704, sandbox 193,249, battery 34.5 C (shot-cssb.png, shot-c04b.png; an earlier C04 reading is in extras-c04.txt).

Limits: temperatures above 34.0 C occurred inside the d7 series (two coolings by screen off: about 5 min before the warm series, 34.3 to 34.0, and once between the series, 34.3 to 33.9 in about 5 min); d7 battery readings ran 33.8 to 34.6 C. Per-open animation counts were not read, only the single readings. Two attempts in d5 failed before any timed tap (quoting error; own forward removed earlier) and produced no measurement. The picker screenshots in d7 showed `exp349-*.bin` rows in Download (see common deviations).

## R6 #209 heat and battery with the card-effects fixes (dispatch d8)

Status: PARTLY DONE: one arm each with the setting off and on; second B arm, second A arm and the hidden-page leg NOT RUN (time limit).

Chat: CSSHEAVY Card, 30 messages mounted. Found state: Low-power mode unchecked, Reduce card effects unchecked, Reduce motion "Follow system", `data-card-motion-off` absent, 2688 running animations (shot-0.png, shot s12.png). "Reduce card effects" is not in the classic Display & Audio screen (searched by DOM text); it is in the new Settings screen > Display & reading > Motion and performance. Reaching it needed the classic Accessibility checkbox "New Settings screen (preview)" turned on (restored at the end).

Sampler: background node job (pids.txt), every 20 s over 240 s (13 samples): battery temperature (tenths C), `/proc/<pid>/stat` utime+stime of app (pid 24581) and sandbox renderer (pid 24631, CLK_TCK assumed 100), CDP running-animation count, `data-card-motion-off`, `usedJSHeapSize`. Window 23:08 to 23:32. Battery level 100 on USB, so battery drain is not readable; temperature and CPU recorded.

| arm | cooling before | start temp C | end | max | app CPU s/min | renderer CPU s/min | running animations (13 samples) | `data-card-motion-off` | gfxinfo (reset at arm start) | PSS app / sandbox KiB start to end |
|---|---|---|---|---|---|---|---|---|---|---|
| A1 (Reduce card effects off) | 6 min screen off, 35.0 to 34.2; 34.0 not reached | 34.2 | 34.8 | 34.8 | 4.03 | 54.49 | 2688 in every sample | false | 0 frames, janky 0.00 | 196,420 / n.r. to 204,539 / 411,114 |
| B1 (on) | 3 min screen off, 35.3 to 34.9; 34.0 not reached | 34.8 | 34.2 | 34.8 | 0.97 | 0.90 | 0 in every sample | true | 0 frames, janky 0.00 | 212,093 / 287,616 to 212,937 / 288,772 |

Zone readings (`dumpsys thermalservice`, first lines): A1 start PA 34.1, CPU zone 39.5, battery 34.2; end PA 37.2, CPU 43.1, battery 34.9. B1 start PA 33.4, CPU 34.6, battery 34.9; end PA 33.0, CPU 34.4, battery 34.2. `usedJSHeapSize` 42,100,000 in every sample of both arms (constant, coarse). gfxinfo read 0 frames rendered in both arms (static screen); a pre-reset read at A1 start (frames since app start) showed 746 frames, 380 janky (50.94 %), p50 16 ms, p90 22 ms, p99 113 ms, which is not an arm figure. The A1 start sandbox PSS is in mem-a1-start.txt (the first call was made without the guard log and failed; a re-run 20 s later was recorded).

Deviations and incidents: settle before each window about 20 to 25 s, not 30 s; 34.0 C not reached before either arm (A1 hit the 6 min cap, B1 shortened by the 28 min wall limit); order run was A1 then B1 only. Blind taps: after toggling "New Settings screen (preview)" I sent `input tap 1027 115` then `input tap 57 125` without a fresh screenshot, which opened the classic "Chat Bot" page (the GoogleAI API key field was empty; nothing typed or tapped in it) and I closed it with X; during restore one tap sequence (57,125 / 105,283 / 308,681) landed on the sidebar panel (tile area and empty space) without a screenshot; the chat was unchanged afterward. Both settings were restored through the UI (r4/r5/r6 screenshots). The chat was left and reopened once between A1 and B1 (same view, shot b1-pre.png vs shot-0.png). Helper end: see common deviations.

## R7 #264 warmth on a long chat with the mounted-message cap (dispatch d6)

Status: PARTLY DONE. The three arms ran; the intended matched control (N30 reaching older messages) was not obtained, and #205 D1-D7 was NOT RUN.

Method: scroll toward older messages with `shell input swipe 540 700 540 1500 300` every 1.5 s, every 10th swipe `540 1500 540 1000 300` back; 160 swipes per arm (144 older), all exit 0 through the guard. Chat opened by sidebar tile (N30 tile 1, N10000 tile 6, N600 tile 3), sidebar closed with X. Flex-col-reverse list: older = negative scrollTop. Sampler every 30 s over 240 s (9 samples; `sampler.mjs` for N30 without scrollTop, `sampler2.mjs` for N10000/N600). Battery 33.5 to 34.3 C; thermalservice PA start to end: N30 32.7 to 34.0, N10000 34.4 to 35.1, N600 33.2 to 34.8 (TYPE_SKIN -99.9 in all reads). Cooling by screen off, 30 s steps, 22:35:36 to 22:39:37 (343 down to 340 tenths C) before N600.

| arm | start temp C | end | max | app CPU s/min | sandbox CPU s/min | mounted `.chat-message-container` min-max | DOM nodes min-max | scrollHeight px start to end |
|---|---|---|---|---|---|---|---|---|
| control N30 | 33.5 | 33.8 | 33.8 | 18.26 | 12.83 | 30-30 | 2169-2169 | 27900 constant |
| N10000 | 33.9 | 34.3 | 34.3 | 31.01 | 22.01 | 45-105 | 2453-5843 | 36252 to 92208 |
| N600 | 33.9 | 34.2 | 34.2 | 31.34 | 21.54 | 30-75 | 2155-4669 | 28000 to 69204 |

N10000 mounted counts at 30 s steps: 45, 45, 60, 60, 75, 90, 90, 105, 105 (start state already scrolled, scrollTop -22449). N600: 30, 30, 30, 30, 45, 60, 60, 75, 75 (scrollTop 0 to -66116). Mounted counts above 100 were reached (105 in N10000). The N30 control has only 30 messages, so after about 100 s the swipes only bounced at the end of the list (app ticks per 30 s fell from about 1600 to 369-857), which means it is not a matched control. App ticks per 30 s: N10000 1590 1531 1615 1623 1510 1532 1479 1524; N600 1557 1568 1642 1583 1610 1527 1530 1521. `usedJSHeapSize` 47,400,000 in every sample (constant). PSS KiB start to end: control app 191,453 to 202,269, sandbox 218,110 to 206,848; N10000 app 205,211 to 204,618, sandbox 295,299 to 253,447; N600 app 190,672 to 208,231, sandbox 219,497 to 235,860.

Probe (`cdp-session.mjs 6271 probe --probe probe-longtask-rebuild.js --seconds 60 --console-filter ^NOMATCH$`, exit 0, one per arm during the loop, overlapping the swipes): control 0 long tasks, 3563 frames, frame gaps over 100 ms 0; N10000 4 long tasks (longest 533 ms), 3431 frames, gaps 0 / 3 / 1 (to 200 / to 500 / over 500 ms), largest rAF gaps 584.7, 434.3, 401 ms; N600 5 long tasks (longest 517 ms), 3438 frames, gaps 0 / 2 / 2, largest 567.8, 501.1, 400.9 ms. The chat-phases ring in the probes held 15 `script` records (editdisplay 7.6 to 11 ms) for N10000 and N600 and none for the control.

Not run: matched control, #205 D1-D7, per-time N30 scrollTop and control PSS. Shots viewed: shot-0, shot-sb1, shot-n30, shot-n30b, shot-n10k, shot-wake.

## Device rows owed (for lane A)

- R1 boot 2 and the 25 h leg (re-import then wait; a fixture with unreferenced assets, or an interrupted import, is needed for any candidate).
- R5 cold N10000, and cold counts below 5 on the plain profile; select-ring start/flushed/bumped records were never produced.
- R6 second B arm, second A arm, hidden-page leg.
- R7 matched control (a chat with at least as many messages as the cap needs, but no scripts) and #205 D1-D7.
- R2 export 1 PSS.
- Phone 1 `needsReset: true` (helper end exit 3), to be cleared before its next lease.
