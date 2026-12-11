# Findings 2026-12-11: cold start on the 965-character library, Note 9 (#1734, ticket E of #282)

Docs only. Refs #1734; the parent #282 stays open. No application code changed, no maintainer decision, no MC entries. Raw files stay in `%TEMP%\risu-1734\p1\` (not committed): `msr-1..8.json` (marks, long tasks, LoAF, timer and rAF gaps, paint), `msr-N.logcat.txt`, `msr-N.meminfo.txt`, `msr-7.cpuprofile`, `msr-8.cpuprofile` (collected, not analysed), `result-A.md`, `result-B.md`, screenshots `s01..`, `adb-commands.log`, the scripts `cold282.ps1`, `attach282.mjs`, `probe282.js`, `read282.js` (copies of the #282 scripts, unchanged) and the analysis scripts `sum1734.mjs`, `sum.txt`, `an.txt`. Runners (`device-tester`, registered 1734-devA2 and 1734-devB) recorded observations; every judgement below is the orchestrator's. Perf bars are soft (MC-7895). Labels: MEASURED = read from the raw files of this run; INFERENCE = reasoned, not measured.

## Conditions

- Same probe, scripts and MEASURE build as #282 (Findings-2026-12-11-282-cold-start.md): the `VITE_RISU_MEASURE=1` release APK of origin/main `340202b1d`, unsigned sha256 `F04069294C48...C56E` (checked before install), re-signed with the persistent TEST key (`5EE7ED32...C0EE`, recorded by `sign-install.ps1`). The device `base.apk` hash was not read back separately (no pull or hash form is in the guard's allowed list); the install's own verify step passed (`debuggable=False`, package path read back). Main has moved since (`ded0e6c04`); this finding is about that build.
- Phone: Note 9 **phone 1** (`29f3cde9193f7ece`, SM-N960N), the same unit as the first #282 run. The pool granted phone 1 (phone 2 was held by the #1715 device-row session; lane A ruled that #1734 may run on whichever phone the pool grants, because the library size comes from the fixture). So the variable between this run and #282 is the library, not the phone. Lease `r1734-b`; the `start` helper reset the phone (`pm clear`), the `end` helper released clean (end census equals the baseline). Battery 31.7-31.8 C before and after every start. Wi-Fi off (`net-status` `wifi_enabled=off associated=no` at the start, between phases and at the end). `reverse --list` empty at the start and end.
- Data: the synthetic `home-1000-shelf.bin` (965 characters, 45,732,039 bytes, sha256 `95DB6033...1923`), imported through the first-run restore (about 5 min). Home showed "Characters (965)". The first-run "memory use low" info dialog was left open on Home after the import (not pressed); the 8 cold starts relaunch the app, and the captured Home text of start 1 has the same layout as #282's. No chat was ever opened and nothing in the app was pressed on a measured start: **all 8 starts landed on Home** (the Home marks `home-first-frame` and `home-library-mount` are present in every start).
- Method: unchanged from #282: `am force-stop`, 6 s, `logcat -c`, `am start -W` (all `LaunchState: COLD`, TotalTime 193-220 ms), pid poll, one WebSocket to the original page, `PerformanceObserver`s (`longtask`, LoAF, `paint`, buffered) plus a 20 ms timer and rAF gap log, read at page time 45 s. n=6 MEASURE starts (1-6) and 2 further starts (7, 8) with a CPU profile window of 29-39.5 s (1 ms sampling). The observer attached at page time 384-1147 ms (start 2: 1147 ms), so long tasks before it are replayed from the buffer and timer gaps before it are not covered, as in #282. No NORMAL build was run (not in the ticket); #282 showed NORMAL and MEASURE agree within about 130 ms of long-task total.

## 1. Results (lower-middle value of the 6 as "median", ranges; n=6; times in ms of page time)

| Quantity | #282, 485 characters, phone 1, MEASURE (n=6) | #1734, 965 characters, phone 1, MEASURE (n=6) |
|---|---|---|
| landed on Home | 6 of 6 | 6 of 6 (8 of 8 with starts 7, 8) |
| long tasks to 45 s: count | 14 (13-15) | 30 (29-31) |
| longest task | 360 (354-368) | 493 (487-502) |
| long-task total to 45 s | 1880 (1838-1952) | 3278 (3151-3344) |
| long tasks before 8 s: count, total | first group 1352 (1302-1469) to about 4.5 s | 11 (10-12), 1666 (1618-1744) to 8 s (window differs, see below) |
| steady tasks of 50-100 ms between 6 s and 31.9 s | 0-2 stray | 10-12 per start, total 750-933 ms |
| group at about 32 s (31.9-37 s window): tasks, total, longest | 4 (4-5), 499 (423-532), 147 (125-196) | 6 (5-7), 613 (524-685), 170 (149-187) |
| start of that group | 32.25 s (31.42-32.36) | about 32.0-32.2 s (31.9-32.2) |
| largest timer gap | 396 (392-407) at about 1.5 s | 536 (533-554) at 1.6-1.7 s |
| FCP | 644 (616-684) | 632 (620-668) |
| document start after the launch intent (device clock) | 415 (411-420) | 413 (403-445) |
| `loadedStore-set` | 1534 (1521-1589) | 1620 (1579-1691) |
| intent to `loadedStore-set` (device clock) | 1946 (1939-2009) | 2045 (1982-2102) |
| `home-first-frame` | 1968 | 2164 (2110-2227) |
| `home-library-mount` | 2203 | 2407 (2332-2476) |
| `main-body-start` | not tabulated | 969 (940-1000) |
| store2 boot (`store2-boot-start` to `-end`) | not tabulated | 331 (318-370) |
| app process TOTAL PSS at +45 s (KiB) | 187,900-204,818 | 192,558-199,287 (8 starts) |

MEASURED. The 485-character column is the MEASURE column of #282 section 1, copied, not re-measured. The windows are not identical (#282 reports a first group to about 4.5 s; this run reports to 8 s, which also includes the 4.7-6.9 s tasks of 83-86 ms), so only the count, longest task, long-task total and the marks are compared line by line. The between-start spread is small (longest task 487-502 ms), so n=6 resolves differences above about 30-50 ms; every difference in the table except FCP, document start and PSS is larger than that.

## 2. What differs from the 485-character library (MEASURED sizes; the causes marked INFERENCE are not shown)

Long tasks by page time, start 1 (the others match within 5-20 ms; start 5 has a few of the cadence tasks missing): `734:328`, `1274:57`, `1404:105`, **`1653:487`**, `2181:93`, `2428:133`, `3363:57`, `3428:76`, `3565:164`, `4766:86`, `6883:84`, then a task of 67-81 ms every 2.1 s from 13 s to 30 s, then the group at 32.0-34.5 s.

| About | Here (965) | #282 (485) | Note |
|---|---|---|---|
| 0.7 s | 318-357 ms | 357-368 ms | the entry-module task; no change with library size (consistent with #1732: it is parse/compile of the eager graph) |
| 1.6-1.7 s | **487-502 ms** (LoAF 435 ms in script, `shared-*.js`, `user-callback`) | 390-406 ms | the Home first mount (#1731 found this is the `loadedStore.set(true)` flush, not an IDB read); +about 100 ms for 480 more characters. INFERENCE: the grid mount cost grows with the library; the 485 vs 965 comparison is one step, not a slope |
| `home-first-frame`, `home-library-mount` | 2164, 2407 | 1968, 2203 | +196 ms and +204 ms; `loadedStore-set` itself is only +86 ms later |
| 2.4 s | 133-152 ms | 135-147 ms | idle callback at library mount; same |
| 3.3-3.6 s | 52-95 ms, 151-176 ms | 190-260 ms task | the first save-loop slice; here split in a 52 ms, an 87 ms and a 164-175 ms task; no larger than #282's |
| 6-31.9 s | 10-12 tasks of 50-100 ms, 2.1 s apart | none (0-2 stray) | **new on this library.** LoAF shows `classic-script` with the page URL as invoker, no function name, 68-81 ms each (start 1, 15.2-21.5 s). The 2.1 s period matches `IDLE_NET_INTERVAL_MS` = 2000 plus the task's own time (`src/ts/storage/store2/saveLoop.ts`), and #282 attributed `netScan` as about 27 ms per run on 485 characters (CPU profile, not a long task). INFERENCE: this is the idle-net scan, and at 965 characters it is above 50 ms and shows up as a long task; the caller is not identified in this run (the profiles `msr-7/8.cpuprofile` hold the function names for the 29-39.5 s window and were not analysed here) |
| 32 s group | 5-7 tasks, 524-685 ms, longest 149-187 ms | 4-5 tasks, 423-532, longest 125-196 | the startup maintenance step (#282 section 3) after `startQuietTrigger`; one task more and about 100 ms more; the window also catches one cadence task. INFERENCE: it does more on a larger library (more units and assets to list), same shape |
| 38-45 s | 2-4 tasks of 50-77 ms | not reported (#282 read the group to about 36 s and saw single 50-63 ms tasks to 23 s) | the cadence tasks resume after the group in most starts |

The Home first mount (`loadedStore-set` to `home-first-frame`) takes 544 ms here (1620 to 2164) against 434 ms (1534 to 1968) in #282; the 487 ms task is most of it.

## 3. Answers

- **Second Home data point:** 6 MEASURE starts plus 2 profiled starts, all Home, on the 965-character library. Longest task 487-502 ms, long-task total 3.15-3.34 s, 29-31 long tasks, against 354-368 ms, 1.84-1.95 s and 13-15 for 485 characters.
- **Does it scale with the library?** Some items do and some do not, MEASURED between two library sizes: the Home first mount (+100 ms task, +196 ms to the first frame), the steady 2.1 s tasks (absent at 485, 10-12 of 50-100 ms at 965) and the 32 s group (+about 100 ms). The entry-module task, the 2.4 s idle callback, FCP and the document start do not change. INFERENCE: the Home mount and the netScan cost are library-size dependent. Two sizes do not give a slope, and the two libraries are different fixtures (`m2-mix18k` against `home-1000-shelf`), so the size is not the only difference.
- **Against the #1619 and #1287 bars:** no numeric bar applies (MC-9721 parked the 1 s bar; #282 section 4). The intent-to-`loadedStore-set` time is 2.05 s here (1.95 s at 485 characters on the same phone); S1 measured 2.45 s on phone 2 with the same fixture on an earlier build (the builds differ).
- **Which ticket gains most on this library:** the steady 2.1 s tasks are the biggest new item: 750-930 ms of long-task time in the 6-32 s window, from 10-12 tasks of 50-100 ms, which block input every 2 s during the first 30 s of use. They are one more reason to look at the idle-net scan before the 32 s group (ticket B of #282, low priority); a diagnostic CPU profile of one cadence task (the existing profiles cover 29-39.5 s, which includes cadence tasks at 29.8-30 s) would name the function. The Home first mount (#1731 F1-F3) is also about 100 ms larger on this library.

## 4. Limits

One phone (phone 1, the unit of the first run, so no cross-phone comparison), one build revision, one fixture per library size, n=6 starts plus 2 profiled starts. The first run's table is copied from #282, which used a re-imported 485-character profile; phone state (storage fill, thermal) differs between the two runs only through the 8 minutes of import. The observer attached 0.4-1.1 s after the launch call, so timer and rAF gaps before it are not covered (start 2 attached at 1147 ms). The two cpuprofiles were collected and are not analysed here, so the attribution of the 2.1 s tasks to the idle-net scan is by period and by #282's earlier profile, not measured in this run. The info dialog from the first-run restore was open over Home during the import's last minutes and the app was force-stopped before the first start; its effect on the starts was not isolated (no start shows it in the captured text). No NORMAL build was measured.
