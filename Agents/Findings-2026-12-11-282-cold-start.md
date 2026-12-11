# Findings 2026-12-11: cold start re-measure on a Note 9 (#282, CHORE-161)

Docs only. Refs #282; no closing keyword, no application code changed. Raw files stay in `%TEMP%\risu-282\` (not committed): `p1\` (result.md, result-C.md, result-E.md, `nrm-1..6.json`, `msr-1..8.json`, logcat and meminfo per start, `msr-7.cpuprofile`, `msr-8.cpuprofile`, adb-commands.log), scripts `probe282.js`, `read282.js`, `attach282.mjs`, `cold282.ps1`, `an282.mjs`, `sum282.mjs`, `prof282.mjs`. Runners (`device-tester`, one dispatch per phase, registered 282-devP1A..E) recorded observations; every judgement below is the orchestrator's. Perf bars are soft (MC-7895). Labels: MEASURED = read from the raw files of this run; INFERENCE = reasoned, not measured.

## Conditions

- Code: origin/main `340202b1d`. Two release APKs from one detached worktree, same source: NORMAL (unsigned sha256 `17D82A39...8866`, signed `BC3BD65C...5753`) and MEASURE (`VITE_RISU_MEASURE=1`, unsigned `F0406929...C56E`, signed `5EE7ED32...C0EE`), re-signed with the persistent TEST key. `git diff --ignore-cr-at-eol --stat` of the build worktree empty. It contains the #1619 boot work (T1-T7, T11, #1629, #1632) and CHORE-846 / legacy-boot-removal.
- Phone: Note 9 phone 1 (SM-N960N), same model and WebView as 2026-12-04. Battery 31.6-32.1 C throughout. Wi-Fi off (net-status at every phase). Lease `r282-p1`, end helper: census equal, released clean. Fork-only data: the profile was reset (`pm clear`) and re-imported.
- Data: the 485-character synthetic `m2-mix18k.bin` of 2026-12-04, imported through the first-run restore (about 8 min scan + about 3 min restore). No chat was ever opened and nothing in the app was pressed on a measured start: **every one of the 12 measured starts landed on Home** (the 2026-12-04 flaw, a card press that stored a last chat, is avoided).
- Method: `am force-stop`, 6 s, `logcat -c`, `am start -W` (all `LaunchState: COLD`), pid poll, one WebSocket to the ORIGINAL page (no reload, no new-document script), first evaluation installs `PerformanceObserver`s with `buffered: true` for `longtask`, `long-animation-frame` (LoAF, WebView 156 reports it, with script attribution) and `paint`, plus a 20 ms timer and a rAF gap log; read at page time 45 s. n=6 NORMAL, n=6 MEASURE (marks), 2 further MEASURE starts (7, 8) with a CPU profile (1 ms sampling) from page time 29 s to 39.5 s. The observer attached 0.2-1.2 s after the launch call (first evaluation at page time 221-1196 ms; 2026-12-04: 126-169 ms); long tasks and LoAF before that are replayed from the buffer, timer and rAF gaps before it are not covered. Device-clock anchors: `timeOrigin` against the logcat `START u0` line.

## 1. Results (lower-middle value of the 6 as "median", ranges; n=6 each; times in ms of page time; the true medians differ by under 12 ms, e.g. FCP 656 / 650, long-task total 1765 / 1883)

| Quantity | 2026-12-04 Home start (n=1, NORMAL, main 4d4ade8dc) | NORMAL now | MEASURE now |
|---|---|---|---|
| landed on Home | 1 of 5 starts | 6 of 6 | 6 of 6 |
| long tasks to 45 s: count | 13 | 13 (12-16) | 14 (13-15) |
| longest task | 400 | 364 (353-367) | 360 (354-368) |
| long-task total | 1938 | 1748 (1674-1867) | 1880 (1838-1952) |
| of which first group (to about 4.5 s) | about 1.9 s | 1313 (1250-1340) | 1352 (1302-1469) |
| second group at about 32 s: tasks, total, longest | "4-8 tasks of 50-210 ms" (chat starts) | 4 (4-5), 425 (424-478), 141 (128-174) | 4 (4-5), 499 (423-532), 147 (125-196) |
| group start (page time) | 32.1-32.4 s | 32.07 s (31.99-32.38) | 32.25 s (31.42-32.36) |
| largest timer gap | 428 (at 702) | 397 (390-406), at about 1.5 s | 396 (392-407) |
| FCP | 548 | 644 (604-700) | 644 (616-684) |
| document start after the launch intent (device clock) | not measured | 421 (412-497) | 415 (411-420) |
| `loadedStore-set` (page time) | n/a (no marks) | n/a | 1534 (1521-1589) |
| intent to `loadedStore-set` (device clock) | n/a | n/a | 1946 (1939-2009) |
| `home-first-frame` / `home-library-mount` | Home grid seen at 2376 (DOM poll, not the same mark) | n/a | 1968 / 2203 |
| app process TOTAL PSS at +45 s (KiB) | 195,157 | 193,919-200,036 | 187,900-204,818 |

MEASURED. Between-start spread is small (the longest task varies by 14 ms over 6 starts), so n=6 resolves differences above about 30-50 ms here. The NORMAL and MEASURE builds agree within the spread (MEASURE adds about 130 ms of long-task total, the marks and rings); the numbers are not the build's artefact.

Comparison with 2026-12-04 (one clean Home start): the longest task is 9% lower (400 to 353-367), long-task total 4-14% lower, count the same. The boot work of #1619 shrank eager JS by about 34% (Findings-2026-12-09-1619-s1-device), and that shows up as 60-150 ms on the phone's boot marks (S1), not as a change in the long-task picture: the long tasks are dominated by three items that the eager-byte cuts did not remove (section 2). FCP did not improve (644 against 548; 2026-12-04 was n=1 and the first paint is platform-dominated; the 100 ms difference is unexplained, not attributed to a change).

## 2. What the long tasks are (LoAF, MEASURED, same in all 12 starts)

Page time, duration, attribution:

| About | Duration | What |
|---|---|---|
| 0.15 | 420-470 | a frame with no script (document start render); blocking 0, not a long task |
| 0.68-0.76 | 330-350 (task 357-368) | **module-script evaluation of the entry chunk** (`index-*.js`, 302-344 ms in script) |
| 1.27-1.31 | 130-138 | `Response.arrayBuffer.then`, 115-121 ms: a byte read in the store2 boot |
| 1.47-1.53 | 378-394 (task 390-406) | **`IDBRequest.onsuccess` in the `sideStoreConfig` chunk (localforage), 354-369 ms in script, 326-341 ms blocking**; it overlaps `vault-wait-start` (1513) and `loadedStore-set` (1534). It is the largest timer gap in every start (about 400 ms, the same tick the observer sees). The caller is not identified by LoAF |
| 1.9-2.0 | 91-97 | `setTimeout` callback in the entry chunk at `home-first-frame`: the `previousOfTree` build (marks `store2-previousOfTree-start/end` 1968-2049, 81 ms; after the first frame, T6) |
| 2.1-2.2 | 135-147 | `IdleRequestCallback` plus ResizeObserver in the entry chunk at `home-library-mount` |
| 3.1-3.2 | 234-266 (task 190-220) | save-loop first slice: a classic script plus `Scheduler.yield` continuations in the save-loop chunk (named `measureExportHold-*` by the bundler), one 151-161 ms continuation |
| 4.4-6.5, 8.5, 12.7, 18.9, 23.1 | 50-63 each | single 50 ms tasks, not every start |

The first group (about 0.7-4.5 s) is 1.25-1.47 s of long tasks; the three biggest items, about 330 + 390 + 220 ms, are 2/3 of it.

## 3. The second group at about 32 s (MEASURED mechanism; the INFERENCE is only the 30 s trigger arithmetic)

Present in all 12 starts, 4-5 long tasks of 50-196 ms (total 423-532 ms), starting at page time 31.4-32.4 s, followed by nothing until the 60 s quiet cadence. The 8 s to 30 s window holds 0-2 stray 50-54 ms tasks and no steady task (`netScan` cadence of #1624 is not a long task in these starts).

Attribution (LoAF of NORMAL starts 1-3 and the CPU profiles of MEASURE starts 7 and 8, window 29-39.5 s): the LoAF `invoker` fields (not the function or URL fields, which are empty) are chains of `Response.arrayBuffer.then`, `Response.json.then` (57-171 ms each) and `Scheduler.yield.then` in the save-loop chunk (one 126-134 ms continuation). The profile's stacks are in `maintenance-*.js` (`et`, `rt`, the dynamic import through `preload-helper`), `assetKey-*.js` (`addList`, 29-35 ms self), `pass-*.js` (`listStore2`, 25-29 ms self), `format-*.js` (`it`, 23-41 ms self), `tauriStore2Batch` (`R`), `assetHash-*.js` (`block` through `put` and `putParent`, 19 ms), and the idle-net `netScan` (about 27 ms). That is the **startup maintenance step** (it runs only on a boot that did not install the profile, `bootDidNotInstall`; true for all these starts) (`src/ts/storage/store2/maintenance.ts`, started from `bootstrap.ts`): the old-data deletion, the auto collector pass, the asset sweep and the inlay sweep run one after another once the page has been quiet. Its trigger is `startQuietTrigger` (`putBackQuiet.ts`, `IDLE_MS` = 30 000 ms: hidden after a committed save, or 30 s without input), which fires at boot-time (about 2 s) plus 30 s, matching 31.4-32.4 s. The step imports its own chunk on first run (the `preload-helper` frames), lists the stored units and assets, hashes and writes through the store2 batch path, and each stage yields (`Scheduler.yield`), so the longest task is 196 ms and the group is 4-5 tasks. A start in which the user presses something within 30 s would delay it (not tested).

INFERENCE: the step does less on a later boot of the same data (the collector and sweeps age or gate their work); every start here is the first or a repeat of an unchanged profile and all 12 show the same group, so this run does not show a quieter repeat.

## 4. Answers to the ticket questions

- **n >= 5 Home starts:** done (6 NORMAL + 8 MEASURE, all Home).
- **Longest task, long-task totals:** table above. 353-367 ms and 1.67-1.87 s.
- **The 32 s group:** the startup maintenance step after the 30 s quiet trigger (section 3). It is real, constant, 0.4-0.5 s in 4-5 tasks, and runs when the page is idle by construction.
- **Timers stalling while the save loader starts:** the 400 ms timer gap is at about 1.5 s and is the `sideStoreConfig` IDB callback (section 2), before the save loop exists; the save loop's own first slice at 3.1-3.2 s produces a 234-266 ms LoAF with 190-220 ms task, which is the next gap. Neither is the 2.1 s `netScan` task (that one starts after, and is not a long task here).
- **Against the #1619 acceptance targets:** `Agents/stages/1619/PLAN.md` states no numeric cold-start bar. MC-9721 parked the 1 s warm bar of #1287 (the 1.4 s in the plan is a measured cold-warm gap, not a bar) and said to restate it from measured data after S0/S1. This run supplies the Home cold data on phone 1 (loadedStore-set 1.53 s page time, 1.95 s from the intent; on phone 2 with the 965-character shelf S1 measured 2.45 s from the intent). The phone-1 and phone-2 figures differ in data size (485 against 965 characters) and phone; they are not one series.

## 5. State: solved, remaining

Solved or improved since 2026-12-04 (MEASURED against the 2026-12-04 n=1 Home start and the S1 findings): the Home start no longer varies by landing (the flaw was the method); the longest task fell about 9%; the long-task total fell 4-14%; the eager JS and the module graph shrank (S1: -34% bytes, -104 to -150 ms graph); the first-frame `previousOfTree` build runs after the first frame (81 ms, T6); the October 5.9 s timer gap and the 700-800 ms chat-landing task are not seen on Home.

Remains (MEASURED, ranked by long-task time on the path):
1. Entry-chunk module evaluation, 330 ms, a single task at about 0.7 s (the part of the graph that is evaluation, not fetch).
2. The 360-390 ms `IDBRequest.onsuccess` task in the localforage chunk at about 1.5 s, in the vault-wait window of boot, and the largest timer gap. Its caller is not identified.
3. The first save-loop slice, 190-260 ms at 3.1-3.2 s.
4. The startup maintenance step at about 32 s, 0.4-0.5 s in 4-5 tasks, longest 125-196 ms.
5. Smaller: 91-97 ms (`previousOfTree` after first frame), 135-147 ms (idle callback at library mount), 130 ms store2 byte read.

## 6. Proposed tickets (not built here; none filed)

| # | Ticket | Tier | Model | Why / payoff (INFERENCE unless stated) |
|---|---|---|---|---|
| A | Identify and fix the 360-390 ms `IDBRequest.onsuccess` task at about 1.5 s: a 0-3 s CPU profile or LoAF with `sourceFunctionName` on a MEASURE build, find the localforage read during the vault wait and what it deserialises, then defer or shrink it | 1 diagnostic, fix sized after | Sonnet | The largest single task after module eval and the largest timer gap, on the Home path before `loadedStore-set`; up to about 350 ms off the boot window if the read can leave the path (not shown) |
| B | Slice the startup maintenance step into tasks under about 50 ms, or start it only after an input-free window that also excludes a recent input | 2 (deletion and collector order must hold: critical contract, `opus-reviewer`) | Opus | MEASURED 4-5 tasks of 50-196 ms at 32 s; it is idle by trigger, so the payoff is a smoother first 30-35 s of use, not boot time; low priority |
| C | Entry-chunk evaluation: attribute the 300-330 ms module-script task (which modules run at top level) and move top-level work out | 1 | Sonnet | One 330 ms task at 0.7 s; the eager-byte cut did not remove it; unknown share that is real top-level work |
| D | Optional: the first save-loop slice (190-260 ms at 3.1 s) and the 81 ms `previousOfTree` | 2 (save loop, dirty tracking) | Opus | MEASURED sizes only; waits for A and C |
| E | Repeat this row on a larger library (965 characters, phone 2) with the same probe, to add a second Home data point | measurement | Sonnet | The phone-2 library was not measured in this run |

Recommendation: A first (cheap, one diagnostic profile, biggest unexplained item on the Home path), C second; B and D only if the maintainer wants the first minute smoother. None of this changes a stored format.

## 7. Limits

One phone, one build revision, one library (485 characters), n=6 NORMAL, n=6 MEASURE, n=2 profiled. No phone-2 run, no 965-character run, no Tab S9. The observer attached 0.2-1.2 s after the launch call: tasks before it are replayed (buffered observers, as on 2026-12-04), timer and rAF gaps before it are not covered, and the true completeness of the replay cannot be checked against ground truth. The profile windows (29-39.5 s) were taken in separate starts (7 and 8); their attribution is by minified chunk and function names without a source map (names such as `et`, `rt`, `Ri` are not mapped to source), and the stage names come from the chunk names (`maintenance`, `assetKey`, `pass`). A profile adds its own start-up cost at its first sample (not seen in the lt lists of starts 7-8 at 29 s). The 2026-12-04 comparison is against one clean Home start of another build and a profile that had been reset and re-imported since, so small differences (FCP) are not attributable. The `-ProfileRuns 5,6` form did not parse under `pwsh -File` (no profile for starts 5-6); starts 7 and 8 replaced them.
