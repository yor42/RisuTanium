# Findings 2026-12-09: cold-vs-warm gap and idle-task attribution (#1624, T0b of #1619)

Raw files: `%TEMP%\risu-1624\run\` (`result.md`, `result2.md`, `cold-1..5.{json,logcat.txt,atrace}`, `warm-1..5.json`, `idle-1..3.trace.json`, `idle-4.cpuprofile`, `quiet-1.trace.json`, `adb-commands.log`). Analysis scripts: `%TEMP%\risu-1624\{an-cold,tab,tabw,win,sched,threads,an-idle,cyc,prof}.mjs`; their outputs `an-cold-1..5.txt`. Ranges are min-max, medians over n=5. Perf bars are soft (MC-7895).

Confidence labels: MEASURED (read from the raw files of this run), INFERENCE (a reasoned explanation not measured here).

## Conditions

- Hardware: Samsung Galaxy Note 9 SM-N960N, **phone 2** (serial ...013f7ece), Android 10, WebView 156.0.8078.47. Battery 30.5 C at start, 31.4 C at the end, so no cooling waits were needed. Wi-Fi off (net-status read at start, before every cold run and at the end).
- Build: the T0a MEASUREMENT APK (`VITE_RISU_MEASURE=1`, source 96abf1ce8 on main 136dc2554; device base.apk 802f7b73...30ceb, read back). It contains #1504 (`ded87dc4f` is an ancestor of 136dc2554). Current main (8a842082e) is 14 commits newer; its `src` changes since then are #1581 S2 (token activity grid on Home and Statistics), #1578 (Home mode switcher pill) and the #1623 marks (already in the APK as 96abf1ce8). None of them touches `src/ts/storage/store2` or `src-tauri` (`git diff --stat 136dc2554 origin/main -- src src-tauri`). The 2.1 s task therefore still exists on a build that contains #1504; whether #1581's Home grid changes the in-document numbers was not measured.
- Data: the synthetic `home-1000-shelf` library (965 characters) already imported on phone 2 by T0a. No reset, clear or import in this run. The lease was released clean (end census equals the start census).
- Cold cell (`cold-gap.ps1`, n=5): `am force-stop`, 5 s wait, `logcat -c`, `atrace --async_start` (am wm view webview dalvik gfx sched freq binder_driver res input, app tracing on), `am start -W`, attach devtools, wait for `Characters (965)`, then 2 s; stop the atrace, dump logcat with epoch times, read `performance.timeOrigin`, the navigation entry, paint entries and the `risu:boot:*` marks. Every time below is placed on the **device wall clock**: logcat epoch, the atrace `realtime_ts` clock-sync marker and `timeOrigin` share it. No host or adb time enters a cell. Zero is the ActivityManager `START u0` line of the launch intent.
- Warm cell (`warm-quiet.ps1`, n=5, same session, phone and build): `location.reload()` in the live process, then the same read. Marks count from the new document's `timeOrigin`.
- This run did not use `Agents/Tools/device/cold-start.ps1`: that tool measures a host-clock ready time plus PSS, and this split needs device-clock times. Its role (n>=5 cold launches) was taken by `cold-gap.ps1`.

## 1. The cold-vs-warm gap is about 0.7 s, not 1.4 s

| | cold (intent = 0) | warm (reload, `timeOrigin` = 0) |
|---|---|---|
| document start (`timeOrigin`) | **462** (449-561) | 0 |
| `main-body-start` | 462 + 1173 (1154-1335) | 1022 (936-1034) |
| `store2-boot-end` | 462 + 1755 (1697-1944) | 1589 (1552-1643) |
| `checkNewFormat-start` | 462 + 1877 (1837-2022) | 1645 (1622-1720) |
| `loadedStore-set` | 462 + 2103 (2068-2295); intent to mark **2579** (2517-2856) | **1867** (1825-1924) |
| FCP | 462 + 644 (592-716) | 664 (632-704) |

MEASURED: cold (intent to `loadedStore-set`) 2579 ms against warm 1867 ms: a gap of about **710 ms**. About **460 ms** of it falls before the document starts, and about **240 ms** inside the document. Warm excludes the old document's unload between the reload call and the new `timeOrigin`, which was not measured. So the true reload cost is slightly above 1867.

MEASURED: the earlier 1.4 s compared two different anchors: a host-clock cold "ready" read and a home-bench warm value. The host-clock ready read in this run was 3187-3504 ms (median 3336) for the same launches whose device-clock `loadedStore-set` is 2517-2856 ms. About 0.75 s of the old cold figure is therefore host-side time (MEASURED as this difference). Its split into adb, the devtools forward, polling and the wait for the library text was not measured.

Cross-check: T0a measured the same build on the same phone without atrace. Its cold `loadedStore-set` was 2097 ms from `timeOrigin`, against 2103 here, so atrace did not visibly slow the page.

## 2. Before the document: about 460 ms

Median over the 5 cold runs, intent = 0. The atrace slices are on the app's UI thread unless named.

| segment | ms (median, range) | what (MEASURED by trace slice or log line) | reachable? |
|---|---|---|---|
| intent to process start | 0 to 39 (32-74) | `startProcess`, zygote fork (`Start proc`, `am_proc_start`) | platform |
| process start to `activityStart` | 39 to 103 (99-140) | `ActivityThreadMain`, `bindApplication` (34-42 ms: resources, graphics driver) | platform |
| `activityStart` | 77 ms long (74-88) | `MainActivity.onCreate` and the Tauri activity: only small slices are traced inside it (class verify, `inflate` 2 ms). The rest is unattributed | app (unattributed) |
| first frame (splash) | starts at 193 (189-241) | `Choreographer#doFrame` about 34 ms (run 3: 189 to 223); `Displayed +234 ms` (TotalTime 230-292) | app/platform |
| WebView provider load | 246 (236-302), lasting 45-53 ms | `WebViewFactory.getProvider()` (chromium provider class, native library load) | platform |
| Chromium init and page load start, UI thread | about 290 to 430 | untraced at these categories; the UI thread ran 176 of the 222 ms between 240 and 462 (run 3, sched) | platform (mostly) |
| renderer process start | 309 (301-380), n=4 | `Start proc: com.google.android.webview:sandboxed_process0` (run 5 has no such line) | platform |
| navigation to `timeOrigin` | to 462 (449-561) | a 30 ms frame on the UI thread just before it | platform |

MEASURED: `getProvider` starts right after the first `doFrame` (the splash frame) in every run. Whether the WebView creation waits for that frame or is only queued behind it by the activity code was not shown (INFERENCE either way). Between the intent and the WebView provider about 240 ms pass, and the app's own `activityStart` is 74-88 ms of them. Run 1 is the slowest at every step (561 ms to document start); the cause was not examined.

The renderer's main thread (`CrRendererMain`) does not run before `timeOrigin`, so the renderer is not yet the bottleneck at that point.

INFERENCE: of the 460 ms, roughly 100 ms (fork, bind) and 190 ms (WebView provider and Chromium start) are platform work that the app cannot shorten. What the app could change is the order. Starting the WebView provider and Chromium earlier, or in parallel with `onCreate` and the splash frame, could overlap part of the 74-88 ms `activityStart` and the 34 ms splash frame. That is at most about 100 ms, and only if WebView 156 allows that start off the UI path; this run did not check. Of the app-owned 74-88 ms, nothing is attributed yet. The candidates are the Rust library load with the Tauri builder and the `onCreate` services (`AppUpdateService.init`, the pack-safe flag read, bridge setup). They need trace sections to be told apart.

## 3. Inside the document: about 240 ms more on cold

| phase | warm | cold | cold - warm |
|---|---|---|---|
| document start to `main-body-start` (module graph) | 1022 | 1173 | +151 |
| `main-body-start` to `store2-boot-start` | 115 | 136 | +21 |
| store2 boot | 452 | 446 | about 0 to +35 (see note) |
| `store2-boot-end` to `checkNewFormat-start` (update check, plugins) | 56 | 122 | about +66 |
| `checkNewFormat` to `loadedStore-set` | 222 | 226 | about +4 |
| total to `loadedStore-set` | 1867 | 2103 | **+236** |

Method: each row is a difference of the medians of its two marks. For the store2 boot row the median of per-run differences gives warm 415 and cold 450 (one warm run is 578), so that row is about 0 to +35 ms depending on the method, and the `main-body-start` to `store2-boot-start` row is +21 by medians or +8 by per-run differences; the other rows agree within a few ms.

MEASURED: the 236 eager JS requests take the same summed fetch time cold and warm (56.6-61.3 s cold against 59.1-66.3 s warm, summed over parallel requests). FCP is the same within the spread. INFERENCE: the responses come through the app's asset handler in both cases (same `http://tauri.localhost` origin; the handler itself was not traced).

INFERENCE: the +151 ms in the module graph is compile and evaluate without the renderer's in-memory compilation cache, which a fresh renderer process does not have and a reload in the same process keeps. Intercepted responses get no V8 code cache on disk (plan R-8). If so, T1 and T2 (fewer eager bytes) reduce cold time somewhat more than warm time. The +66 ms between `store2-boot-end` and `checkNewFormat-start` is in the same span where T0a saw cold +100 ms (update check, plugins). Its cause is not attributed: there are no marks inside the span.

## 4. The 75-85 ms task every 2.1 s: still present, but only for 60 s after activity

MEASURED (3 idle traces at page time 8-22 s of a cold start, and one CPU profile):

- One main-thread task recurs every 2045-2080 ms. Under tracing it lasts 31-63 ms per cycle (runs 2 and 3: 32-39 ms; run 1: 50-63 ms), and it is the only task of 30 ms or more in the window. The old figure, 75-85 ms on phone 1 by long-task observer on a pre-#1504 build, came from a different phone and method, so the lower reading here is not a comparison.
- Attribution: the sampled stack is `netScan` (save loop chunk) calling minified functions in the `saveLoop`, `shared` and `measureExportHold` chunks (`Xt`, `get`, `$`, `Ri`, `Li`). That is `encoder.netScan(db)` in the idle-net slot (`src/ts/storage/store2/saveLoop.ts`, `IDLE_NET_INTERVAL_MS = 2000`): one pass over the characters that answers the unheld, stub and resident checks. The CPU profile (1.35 ms sampling) shows 80-103 ms of JS per cycle; 414 of its 465 non-idle samples have `netScan` in their stack. INFERENCE: the profile figure is larger than the trace figure because of its own sampling overhead.
- Quiet cadence: a 35 s trace from page time 65 s to 100 s with no input holds exactly **one** such task (53 ms, at about 94 s). This matches the code: after `IDLE_NET_QUIET_AFTER_MS` = 60 s without activity on a visible clean page, `netScan` runs at most every `IDLE_NET_QUIET_INTERVAL_MS` = 30 s.

INFERENCE: that `get` and `$` in the `shared` chunk are the Svelte runtime's reactive reads, so the cost scales with reading 965 proxied character slots. No source map was used. The task matters only during the first minute after boot or after any activity: about 30 cycles of 35-60 ms, so 1-2 s of main-thread time per active minute on this library. After that minute it is negligible.

Note for tool users: starting a CDP trace or profile itself produces one 730-850 ms main-thread task (`CpuProfiler::StartProfiling`) at the start of the window. It is an artifact and is excluded above.

## Ranked levers and follow-ups

| rank | lever | targets (MEASURED) | expected payoff | confidence | proposed ticket |
|---|---|---|---|---|---|
| 1 | Restate the cold and warm bars on the device clock: cold = intent to `loadedStore-set`, warm = reload `timeOrigin` to `loadedStore-set` | the 1.4 s gap was a mismatch of anchors | correct baseline for #1287 (MC-9721) and every S1 ticket | HIGH | none; recorded as MC-9770, used by T1/T2/#1287 |
| 2 | T1 and T2 as planned (fewer eager bytes) | +151 ms cold module graph on top of about 1.0 s warm | INFERENCE: larger on cold than on warm | MEDIUM | existing T1 (#1625), T2 (#1626) |
| 3 | Attribute `activityStart` (74-88 ms) and the update-check/plugin span (+66 ms cold) with measure-only marks: Android `Trace` sections in `MainActivity.onCreate` and the Rust setup; `bootMark`s between `setDatabase-end` and `checkNewFormat-start` | a 74-88 ms span and a 122 ms cold span (56 ms warm) with no attribution | none by itself; decides whether either is worth a fix | HIGH (that the spans are unattributed) | new Tier 1 ticket "T0c: start-path marks" (the JS half can fold into T5) |
| 4 | Start the WebView provider and Chromium earlier or in parallel with `onCreate` and the splash frame | `getProvider` starts after the splash frame (whether it must wait is INFERENCE); about 240 ms from intent to `getProvider` | INFERENCE: at most about 100 ms of cold start; unverified on WebView 156 | LOW | new Tier 2 ticket (Android platform code), only after rank 3 |
| 5 | Make the active-cadence `netScan` cheaper (for example skip the full pass when no character slot changed) or shorten the 60 s active window | 31-63 ms every 2.05 s for 60 s after activity; 1 per 30 s after | INFERENCE: up to about 1-2 s of main-thread time per active minute on 965 characters | MEDIUM | new Tier 2 ticket (dirty-tracking decision path, critical contract); low priority |
| - | Platform pre-document work (fork, bind, provider load, Chromium init: about 290 of the 460 ms) | | not reachable by the app (INFERENCE, as plan R-8) | MEDIUM | none |

## Limits

- Phone 2 only, one library size, n=5 cold and n=5 warm in one session (07:11-07:25 local), battery 30.5-31.4 C.
- The build is 14 commits behind current main (no save-loop or start-path change in between; #1581 adds a Home grid not measured here).
- atrace ran during the cold cells (cross-checked against T0a's cold marks, 2103 against 2097 ms); CDP tracing ran during the idle windows and lengthens what it traces.
- The idle task attribution goes to the `netScan` frame by name; the minified callee names are not mapped to source.
- No warm atrace, so the in-document cold extra is split only by the page's own marks.
