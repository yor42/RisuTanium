STATUS: COMPLETE (read-only; no device or build run; all figures are quoted from repository findings, none re-measured)

## Summary

- Contradiction resolved: #827 IS built and merged. PR #881 (commit bf4888bd7, merged 2026-11-28T00:28Z, issue #827 closed 00:28:51Z) "Read the store2 boot tree and top-level keys once". MC-4252 / PR #830 text ("#827 not built") dates from 2026-11-27 and predates the merge. Ancestry check (git merge-base --is-ancestor): bf4888bd7 IS in cdf3c3824 (owed-rows build) and in e6f97e94e (#1463 build); it is NOT in 41ee73703 (#508 phase 1 build A).
- Consequence: the phase breakdown (830 ms graph + 520 ms store read, build 41ee73703) is PRE-#827. The only post-#827 boot cells (cdf3c3824, Findings-2026-11-28-owed-rows-note9) are end-to-end values; the #881 delta on the Note 9 was never measured ("#881 delta (two builds)" listed Not run). #881's own measurement is desktop-only (memory backend, injected latency): backend calls 41 to 38, median 376 to 317 ms with archive on (honest band 30-90 ms), CPU-only saving 9-15 ms; it says the Note 9 gain is "not measured" and the plan's 75-90 ms of 517 ms is an estimate.
- Files #881 changed (9): src/ts/storage/store2/{bootDispatch,fence,session,tree,treeBytes}.ts and tests bootDispatch/session/tree/treeBytes. It reuses the tree bytes the session judged and the re-flush read for fence/commit classification (Tauri). No write, format or order change. `previousOfTree` after Home (97 ms) deliberately NOT done (product question).
- Best current end-to-end number: Note 9 (phone 1), 1000-char shelf library, warm document reload: boot median 2080 ms (max 2647); true cold start ready median 3441 ms (range 3354-3510). Smaller libraries: 500 chars 1871 warm / 3409 cold.
- No phase breakdown exists for a post-#827 build. No JS-heap number exists for boot on a phone. WebView PSS is measured (below).

## Findings

### (a) Boot phase breakdown

Phase breakdown build: A = main 41ee73703 (PRE-#827), release, Note 9 SM-N960N, 1000 synthetic chars, 4 document reloads, throwaway instrumented marks, median (min-max), ms from document start. Source: Findings-2026-11-27-508-home-boot-phase1.md, Addendum 2 (p0c) and Addendum (P0).

| Phase | Measured | Device/build/fixture/runs | Source | Notes |
|---|---|---|---|---|
| Navigation respEnd | 30 | as above | 508 phase1 Add.2 | |
| Module graph fetch (164 chunks, transferSize 0, local asset protocol) | requested 140-160, last response 490-540 (~350 ms) | as above, n=4 | Add.2 | spread 120-150 ms on late marks; <50 ms diffs are noise |
| Graph compile+evaluate (last response to first import evaluated) | ~275 ms (first import evaluated 775, 760-881) | as above | Add.2 | |
| entry body start / loadData start | 812 / 827 | as above | Add.2 | "about 830 ms" before loadData |
| loadData start to store2Reads start | 172 ms, unattributed | as above | Add.2 | |
| store2Reads total | 517-574 ms (999 to 1516) | as above; 574 in P0 table | Add.2, P0 | contains the two long CPU tasks, not just IO |
| - session open | 205 (owner/backend 24, reflush 50, fence+commit 35, tree read 96) | | Add.2 | |
| - treeBytes | 152 (reads 3-5: 29+49+27=105) | | Add.2 | #881 targets reads 1-3 overlap |
| - assemble | 61 (stub build 12 for 1005 stubs) | | Add.2 | |
| - previousOfTree | 97 | | Add.2 | not moved by #881 |
| awaited byte reads, total | 160-190 ms in 5 calls | | Add.2 | rest of store2Reads is CPU |
| update check + plugin load (sync part, no plugins) | ~12-15 ms | | P0, Add.2 | |
| checkNewFormat | 138-145 (setDatabase2 13, checkCharOrder 14) | | P0, Add.2 | |
| checkNewFormat end to loadedStore | 64 (A) / 17 (B) / 80 in Add.2 | | P0 | |
| loadedStore to HomeShell onMount | ~40 + 121-152 | | P0, Add.2 | onMount at ~1960-1965 |
| Library (GridCatalog) mount | 2124-2247 or 2271-2387 (116 ms) | | P0, Add.2 | after paint |
| Avatar sweep sync prefix; first saveDb | 5; 2 | | P0 | |

Earlier long-task view (build B dae310692, 1000 shelf, 5 runs): task 115-265 ms at 0.6-0.75 s; one synchronous 626-726 ms task starting 1.17-1.45 s; first paint 0.5-0.75 s after it with no long task (async waits); library tasks 95-159 ms at 2.9-3.3 s. Source: 508 phase1, "Boot: what the Long Tasks show". Profile was flat (82% of 7.2 s self time had empty url), so no function-level split.

End-to-end boot values (Note 9, release):

| Cell | Value | Build | Source | Notes |
|---|---|---|---|---|
| Warm reload, 1000 shelf, run value max(T_paint, T_tap) | A 2345 (2040-2379); B 1931 (1844-2229) | 41ee73703 / dae310692, n=5, 29.4-30.0 C | 508 phase1 table | A is 410 ms later than B (A-only embedded library mount, GridCatalog 116 ms, plus ~226 ms later onMount) |
| Warm reload, interleaved A/P4/CM | A 2251, 2186; P4 2134; CM 2641 | n=5 each, 29.5-30.7 C | 508 phase1 Add.3 | A vs A differs 65 ms |
| Warm reload, post-#827 build | 1000 shelf 2080 (1911-2647), T_paint 2042, T_lib 2267; 1000 noshelf 2188 (2063-2395); 500 shelf 1871 (1648-2103) | cdf3c3824 (contains #881), n=5, --pause-ms 8000 | owed-rows-note9 "#508 Home boot cells" | noshelf vs shelf not separable; tap latency 38-86 ms (one 200) |
| True cold start ready | 1000 shelf 3354-3510 (med 3441); noshelf 3405-9469 (med 3995; 9469 outlier unexplained); 500 shelf 3332-3451 (med 3409) | cdf3c3824, phone 1 | same | am start -W TotalTime 274-297 ms (median 292); FCP 540-616 (median 556) |
| Cold, plugins | bimodal 2.8-5 s or 9-16 s with 2 V3 plugins on; off never above 3.4 s | release, Note 9 | Maintainer-Context MC-4657 | cause not established; order effects not separated; warm-reload plugin cell: 2090 vs 1871 (+0.2 s, within spread, n=5) |
| Boot to rows no spinner (small LC library, 11 chars, 3 MB) | 3668 (3508-3758), n=3; 7 long tasks, 1163 ms | DEBUG measure build of e6f97e94e, phone 1 | bottleneck-hunt, Note 9 table | debug build; native share not release-representative; PC 1x 955 ms, 4x 7072 ms (ratio 0.52x of 4x) |
| Heavy Bench PC boot (not phone) | first rows 939 ms 1x / 4.4 s 4x; long tasks first 30 s: 8 (782 ms) 1x, 53 (10.2 s) 4x | i9-13900KF, Chrome 158, e6f97e94e MEASURE | bottleneck-hunt F9 (pcA R0) | best-case hardware; attribution INFERRED: mostly F2 plus findScrollRoot (nearViewport.svelte.ts:108, 1.1 s in ONE 4x profile) |

Cold-start ready (3.4 s) minus warm paint (~2.0 s) is about 1.4 s; not decomposed anywhere (INFERENCE: process/WebView spawn, JS engine cold caches). Not measured.

INFERENCE (from phase table, build 41ee73703): module graph (~830 ms) + store2 read (~520 ms) are ~70% of the ~1960 ms to HomeShell onMount; the author's judgment (not measured) was that removing the whole store read still leaves ~1.4 s.

### (b) WebView memory numbers measured

| Number | Value | Hardware/build/fixture | Source | Notes |
|---|---|---|---|---|
| Settled PSS, 965-char library, 5 cold starts | total 372,772-377,971 KiB; about 185-190 MiB each in app and sandbox | Note 9 phone 1, cdf3c3824 MEASURE release | owed-rows A1 | |
| PSS settled / after 5 flings (A3) | app 183,200-185,617 / 229,526-245,569 (+45 to +60 MiB); sandbox 187,344-188,772 / 200,890-208,920 | same, 70,442 px list scrolled to ~5,900 px | owed-rows A3 | "sandbox" = WebView renderer; end snapshot on 500 library: app 183,439, sandbox 183,584 KiB |
| Prefetch footprint (ChroMemory vector prefetch, #930) | sandbox 292,775 vs 208,130 KiB (+84.6 MiB at idle); app 186,553 vs 191,261 | phone 2, 4,794-unit hybrid library, one run per arm | owed-rows #930 | n=1 per arm |
| Small-library phone memory | app PSS 271-319 MB; sandbox PSS 214-292 MB; JS heap after GC 26-62 MB; sandbox 498 MB peak at 3,000-entry lorebook panel (+80.9 MB JS heap, 142k DOM nodes per open) | phone 1, debug MEASURE build, 3 MB LC fixture | bottleneck-hunt Note 9 "What the phone adds" | debug build; different fixture |
| PC JS heap | 72 MB short char, 106-117 MB Heavy Bench (+91k Svelte sources, 12k proxies); renderer working set 189-290 MB; ~0.8 MB per visited char (bounded only INFERRED); first send adds 31.25 MB wasm + 5.7 MB native module never released (tiktoken, INFERRED) | i9 PC, Chrome 158, e6f97e94e | bottleneck-hunt F5 | PC is best-case hardware; heap snapshot perturbs ~50 MB |
| Lorebook panel (PC) | +40.8 MB heap, 79.6k nodes, freed on close | PC | F3 | |
| JS heap at phone boot on a large (500+/1000-char) library | NONE measured | | | gap |
| Boot-time memory on phone before/after Home paint | NONE measured (only settled PSS) | | | gap |

### (c) Main-thread long tasks measured

| Item | Value | Source |
|---|---|---|
| Boot, 965-char library, 3 cold starts, before 20 s | longest 402, 414, 412 ms; sum over 50 ms 1373, 1478, 1476; big tasks at 0.7 s (~350), 1.4 s (~210), 1.6-1.9 s (~170-200, 402-414), 2.4 s (~145); thereafter 75-85 ms task every 2.1 s after ~6.8 s | owed-rows A2 (cdf3c3824) |
| After 5 flings | longest 81, 107, 93 ms; sum 174, 226, 214 | owed-rows A2 |
| Boot, 1000 chars, build B (pre-#827) | 115-265 ms at ~0.7 s; 626-726 ms at 1.2-1.45 s; library 95-159 ms at 2.9-3.3 s | 508 phase1 |
| Boot, build A | 626-726 block split into ~170, 165, 330, 120 ms; library mount task 100-125 ms | 508 phase1 |
| Small-library boot, debug build | 7 long tasks, 1,163 ms | bottleneck-hunt Note 9 |
| F2 idle store2 verdict slot (phone, 3 MB library) | single idle long tasks of 204-219 ms; 4 tasks 51-216 ms (0.68 s) in 180 s idle w/o send; post-send 215+106+55 ms | bottleneck-hunt "F2 appears on a tiny library" (debug build; INFERENCE that it is the verdict) |
| F2 on PC Heavy Bench | slot 366-372 ms every 61.6-82 s (3 tasks 74-123 ms) at 1x; 1.4-2.4 s per slot at 4x; boot long-task sum 0.8 s 1x vs 10.2 s 4x | F2 |
| Save pass (#301, n=1) | longest 130.4 (edit), 207, 192.5, 207 ms | Findings-2026-11-28-async-measurements Row 2 |
| Lorebook panel open on phone | one long task 3,982-4,265 ms (3,000 entries) | bottleneck-hunt |

### (d) Levers already tried

| Lever | Outcome | Source |
|---|---|---|
| Chunk merging (155 startup files into 2, one 8.8 MB chunk) | Boot SLOWER by ~400-450 ms (2641 vs 2186-2251), paint 2.3-2.6 s vs 2.0-2.2 s; return unchanged. Not shipped. Single device, n=5 interleaved | 508 phase1 Add.3 (MC-4254) |
| P4 (top-k story selection, Simple tab no Grid entries, shared search cache; PR #830) | No resolvable gain: boot 2134 vs 2251/2186; return lib 281 vs 305/282; it is a work reduction | 508 phase1 Add.3 |
| #827 / PR #881 (store2 boot tree read once; merged) | Note 9 effect NOT measured. Desktop sim: backend calls 41 to 38, 376 to 317 ms (band 30-90 ms), CPU-only 9-15 ms. The planned 75-90 ms of ~517 ms is an estimate | PR #881 body; MC-4712 |
| #826 update-check/plugin-load order | Maintainer ruled keep order, no code. No-plugin cost ~12-15 ms measured; with plugins cold ready is bimodal (see (a)) | PR #881 body; 508 phase1; MC-4657 |
| Library tap/return (return-to-Home) | ~196-223 ms; 1482 ms PR 494 baseline retired as unreproducible | 508 phase1 |
| #930 vector prefetch (A/B on same tree, n=5 per cell) | Prefetch helps first send: medians 468/657 ms vs 1419/1434 ms without; costs +84.6 MiB sandbox PSS at idle. Earlier same-APK A/B was inconclusive | owed-rows #930; Findings-2026-11-28-async |
| #1545 Step 1 (PR #1592, merged 2026-12-08 08:31Z, native batch put, store2 import-commit puts) | Device before/after row OWED (PR body "Refs"). Basis: Note 9 import-commit put ~16.6 ms (IPC/hand-offs ~55%, fsync ~37%, file work ~6%); estimate 16.6 to 7.4 ms (INFERENCE, nothing built at ticket time). Affects import-commit, NOT boot | issue #1545; Agents/stages/1545/STAGE_HANDOFF.md |
| Worker for Argon2id (hash-wasm, #931) | 128 MiB t=3: main 1016/799/845 vs worker 980/802/852 ms (same wall time); main-thread gap while hashing on main up to 833-950 ms (some reads 0, timer starved), worker keeps gaps 10-28 ms. 512 MiB t=1 worker 1404 ms gap 43 vs main 1443 gap 1495. 1 GiB worker slower (3903 ms) and still 2.77 s main gap. Worker spawn+first ping ~44 ms; 2 MiB transfer 1.2 ms, clone 4.7 ms. Module worker has OffscreenCanvas, createImageBitmap, WebAssembly, crypto.subtle; crossOriginIsolated false, no SharedArrayBuffer | Findings-2026-11-28-async Row 1 (items 1b, 4, 5); n=3, phone 2 |
| Hash/base64 off-thread | JS Sha256 ~18 ms per 2 MiB (SubtleCrypto 11.6 ms), TextEncoder+crc32 ~14 ms; base64 4 ms/MiB vs ~190 ms/MiB bridge string transport (invoke 16 B 10 ms; 1 MiB 192 ms, n=15). Verdict there: base64 tuning dropped, payload size is the lever | same, items 1, 2 |
| png/jpeg async encode | toBlob/convertToBlob png/jpeg ~4.0 s (64 px) to ~4.1-4.2 s (512 px) regardless of size; webp 23-278 ms; sync toDataURL 1-177 ms (path used since #1173/PR #1177). Cause not isolated | Findings-2026-12-04 Row C, n=5, phone 2 |
| Existing worker | No worker for the grid/library exists ("no worker exists" at #193 baseline); #193 (CHORE-207) is CLOSED; an assetHash.worker exists (named in bottleneck-hunt F2) | owed-rows #193; bottleneck-hunt F2 |
| #1463 candidates F1-F8 | Accepted as follow-ups #1503-#1510 (MC-8630); F9 (defer nearViewport findScrollRoot to idle) is covered by F2 and a separate deferral, NO fix run; no fix measured on phone | mc/1463.md; bottleneck-hunt |
| Phone vs 4x throttle calibration | Note 9 lands at 0.4-0.9x of the CDP 4x CPU throttle on measured rows; 3-5.5x of i9 1x | bottleneck-hunt Note 9 |

### (e) Owed rows and unmeasured gaps, with the existing tool

| Gap | Harness/tool that would measure it |
|---|---|
| #881 (#827) delta on Note 9: two builds (base vs bf4888bd7) via the p0c marks | Agents/Tools/home-bench/home-bench.mjs boot cells + the p0c marks patch (%TEMP%\risu-508\p0c-marks.patch, throwaway; not in repo) + Agents/Tools/device/build-apk.ps1 / sign-install.ps1 |
| Phase split on a post-#827 build; the 172 ms unattributed pre-store2Reads span; cold-vs-warm ~1.4 s gap | same marks, cold-start.ps1 (device/cold-start.ps1) |
| Cold start with the 1000 library: noshelf 9469 ms outlier cause | cold-start.ps1, repeated n |
| checkNewFormat / previousOfTree sub-step marks | scratch build with extra measure marks (owed, Findings-2026-12-04) |
| JS heap at/after boot on phone (large library); WebView PSS during boot, per-phase | device/meminfo-snapshot.ps1, pss-sampler.ps1, heap-read.mjs, cdp.mjs |
| Release-build phone numbers for #1463 rows (all phone rows there are debug builds) | build-apk.ps1 -Measure release; interaction-timer.mjs |
| Heavy Bench (600 MB) on a phone: boot, switch, typing, send | import-bin.ps1 needs run-as (debug); fixture-push.ps1; MC-8632 limits |
| #1545 Step 1 device row (import-commit before/after, knob off vs on, m2-mix18k.bin) | measure build (-Measure -MeasureFeature) per stage handoff |
| nearViewport findScrollRoot cost on the phone | cdp.mjs trace + long-task observer (only one 4x PC profile exists) |
| Android native IO per action | not measured; native_measure.rs / putMeasure.ts measure build (#1489) |
| D-301-SAVE n of 2-5, second ExportWriteCall export | blocked on fixture import (Findings-2026-12-04 owed rows) |
| CPU thermal zone | unreadable without root; only battery gate (<= 34.0 C) applied in every phone run |
| Grid view mode for #193, TalkBack | not run |

Noise and caveats common to all phone numbers: single device model (SM-N960N, Android 10, WebView 156.0.8078.47); n=3-5 per cell; spread 65-150 ms at boot, so differences under ~100 ms are unresolved; warm-reload (document reload) is not process cold start; synthetic fixtures only; battery 29.4-33.6 C. Soft perf bars (MC-7895).

Index of source files (all under C:\Projects\RisuAI\.claude\worktrees\1619-design\Agents\): Findings-2026-11-27-508-home-boot-phase1.md; Findings-2026-11-28-owed-rows-note9.md; Findings-2026-12-07-bottleneck-hunt.md; Findings-2026-11-28-async-measurements.md; Findings-2026-12-04-async-measurements.md; mc/1463.md; mc/1545.md; stages/1545/STAGE_HANDOFF.md; Maintainer-Context.md (MC-4657, MC-4712). Git/gh checks: PR 881, 830, 1592 via gh --repo yor42/RisuTanium; merge-base ancestry for bf4888bd7.
