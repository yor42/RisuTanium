# Findings: phone MEASURE run (#1133 N8, #1140 R1/R2/R4, #1134 thumbnail, #1148-adjacent #148 D2, #1045 DV1..DV4)

Date 2026-12-01. Session: phone-measure-1202 (Sonnet orchestrator; one Sonnet device-runner at a time). Refs #1133, Refs #1140, Refs #1134, Refs #148, Refs #1045. No closing keyword.
Raw files, result files (`pm1202-run1..run4b-result.md`), per-run dirs and screenshots stay in `%TEMP%\risu-phone-measure-1202\` (not committed). The runners recorded observations only; the judgement lines are this session's, marked JUDGEMENT.

## Builds, device, leases

| Build | Source | Kind | sha256 (file installed) | Checks |
|---|---|---|---|---|
| MEASURE release | origin/main `c57013bdcb94cc52edd63cda818e8f7666745c0c` | release, `-Measure`, test-key signed (`sign-install.ps1`) | `5893792EF4A9F8CF27B5571B94F04DE4A9DA0DBE29F82675B63F1A5E0F9CC820` | `commit.head` as listed, `dirty=false`, `git diff --ignore-cr-at-eol --stat` empty, `apk-readback` of the installed `base.apk` matched at the start and end of every dispatch |
| debug, B2 head | `5ff6efa6886d96b283538efd40b2720b072560d0` | debug, `VITE_RISU_MEASURE=1`, debug key | `F2E0F7289BEA97ABE31412DED190058A99D405711BF97211B8E6130CE2447D88` | dirty=false, eol-only status; read back after install |
| debug, base | `5b32d46c3253957f353dfbc61e95d15acb263321` | debug, `VITE_RISU_MEASURE=1`, debug key | `5BEF0AF44CA806B8916DEA1589C54FCE67D3A216FBA96B4C9810655FD6038EB9` | same |

All three are MEASUREMENT builds, not for the release key. Builds ran in scratch worktrees under `%TEMP%` (detached HEAD, `node_modules` junction; the gitignored `generated` Kotlin folder and `proguard-tauri.pro` were copied from the main checkout, nothing else), heavy-job slot B, `android-build` lease `pm1202-build` (released before the phone lease).
The grant for `pm1202-phone2` named phone 1; a second request (`pm1202-phone2b`) was granted phone 2 (the ticket's phone) and the phone 1 request was released at once (its `needsReset` was unchanged, nothing was run on phone 1). Phone 2: SM-N960N (Exynos 9810, Android 10), serial 2ac80128013f7ece, viewport 411x773 CSS px, DPR 2.625, WebView Chrome/156.0.8078.47. The reset (helper `start`) came out `status ok`; helper `end` at the close released with a clean census. Wi-Fi off (`wifi_enabled=off associated=no validated=no`) at every read; `reverse --list` and `forward --list` empty at the end of each dispatch. Fold 7 and Tab S9 were not touched.

## Deviations (named)

1. Ticket text asks for "a debug APK" for D2; two debug builds were made and used. The longtask observer is not in the app (no `longtask` text in `src`): the runner installed `PerformanceObserver({type:'longtask'})` over CDP, which any build allows.
2. The `native listed` note of the #1045 row definition does not exist in the build: `nativeImport.ts` keeps `listed` only as internal state; the ring has `native check`, which follows the listing. Times to `native listed` are therefore not available (DV1/DV2).
3. #1045 DV1 pollers: the run-1 and run-2 pollers kept appending later runs' notes; figures use each run's own block (named in `pm1202-run2a-result.md`).
4. DV2 was split over three dispatches (the copy of 150,070 assets takes 52 min), and a first poller with a 25-minute limit lapsed for about 9 min during the copy; a ring read afterwards showed no note had been missed. Battery reached 39.6 C during DV2(b); recorded, not waited on (mid-copy).
5. N8: the E5 scripts hard-code an older chunk name and DBState export; the runner used edited copies (`fill1b.js`, `set1b.js`). Start 1's JSON file write was lost and re-read from the still-open page (no reload between); its pre-start battery temperature was not captured. N8-D: the first three sends came after the load had finished (superseded, kept); the valid three sent 461 to 466 ms after the load start. The profile gained an 11th vector chunk (1 row) from those sends; the three N8-D loads read 11 chunks, 4803 units.
6. D2: the main prompt textarea renders only with no `promptTemplate`, so the setup step cleared `promptTemplate` (named setup). The seed visit itself made one `firstChange`, so the keep store holds two in total (one from the seed visit, one from the edit visit).
7. #1134: the cited row 5 of `Findings-2026-11-28-async-measurements.md` gives no canvas content, so the image was a seeded noise-plus-gradient canvas (mulberry32 seed 1202, 2,000 4x4 rects, regenerated identically in the worker). Dispatch `run1`'s first memory sampler had a parse defect; its memory logs are superseded and both R2 arms were rerun (timings of run A kept).
8. One guard refusal (exit 97, missing `shell` prefix on an `input tap`), retried once correctly.

## Row A: #1133 N8 (run3a, run3b)

MEASURE release `c57013bdc`, WebView 156, stub on port 6313 (reverse), 5,000-message synthetic chat, hybrid retrieval, 4,802 units, dim 1536, 10 chunk files plus a 254-byte head, 29,952,610 bytes in total (read through `getAppStore().list/read`). App TOTAL PSS 219 MB mid- and end-indexing. All 25 rings carry the `total` and `invokes` notes.

N8-B (5 spaced starts, 120 s idle between, none called cold) and N8-C (5 back to back), ms, median / min / max (N=5 each):

| stage | N8-B | N8-C |
|---|---|---|
| store-ready | 458.4 / 446.5 / 486.6 | 489.2 / 455.6 / 523.9 |
| head-read | 34.1 / 29.6 / 40.0 | 28.7 / 25.3 / 37.2 |
| chunk-read sum (10 chunks) | 271.1 / 266.9 / 277.8 | 274.8 / 259.5 / 283.6 |
| chunk-decode sum | 84.9 / 82.7 / 87.4 | 85.3 / 82.8 / 93.0 |
| merge | 0.1 / 0 / 1.4 | 0.1 / 0 / 1.1 |
| import | 7.4 / 7.2 / 8.0 | 7.7 / 7.5 / 8.4 |
| total | 880.3 / 871.3 / 902.3 | 890.8 / 882.2 / 959.2 |
| `invokes` invokeMs | 288.0 / 271.4 / 293.4 | 298.6 / 275.7 / 334.5 |
| `chromemory-vector-load` duration | 882.9 / 873.8 / 905.0 | 893.5 / 884.9 / 961.8 |

Per chunk: chunk-read about 18 to 39 ms for 3.19 MB across all starts (the last chunk, 1.21 MB: 16 to 22 ms), chunk-decode 3.7 to 17.6 ms (ranges from the per-start tables in the run3a result). The `invokes` window counted 11 or 12 reads (head plus 10 chunks is 11).

N8-D (3 starts, one send 461 to 466 ms after the load start, N=3): load total 2,517.8 / 2,409.9 / 2,864.7 ms (median / min / max; 11 chunks); in each start one chunk read of 1,226 to 1,646 ms (the 8th or 9th chunk) while the other chunk reads stayed in the tens of ms; chunk-read sum 1,888.0 / 1,767.7 / 2,211.5; invokeMs 1,915.3 / 1,813.4 / 2,267.0; the send's `risu:chromemory` 824.8 / 673.0 / 1,015.8 ms (index 237.8 to 348.6, rank 1.6 to 2.4, pack 31.6 to 41.3).

JUDGEMENT (against the n8 brief and #885/#885's open item, which asks for the split):
- Idle load on this build is about 0.88 s, not the 1.6 s of the earlier phone readings (idle 1598 to 1644 ms, `Findings-2026-11-28-885-chromemory-vector-load.md`). Different build (the prefetch and the #1133 stubs are on main) and an unchanged phone class; the 1.6 s readings are not reproduced here and remain unexplained. N is 5 per group and one phone.
- By the arithmetic of the table (store-ready 458 ms, chunk-read 271 ms, decode 85 ms, head 34 ms, import 7 ms of 880 ms), the invoke plus JS copy of the ten chunks is about 31 percent, decode about 10 percent, and `store-ready` (the timed `await getAppStore()` in `vectorPersist.ts`; its internals were not measured, so dynamic import versus store selection versus app-boot contention is inference) about 52 percent of the idle total (arithmetic; n=5, one phone). A resident native index (candidate 4) would act on the chunk-read and decode parts only (about 355 ms); the `store-ready` part stays unless it is moved off the open path. This is the part that was missing from #885's hypothesis; it should be read before candidate 4 is sized.
- The racing case is where the cost is: with a send 0.46 s after the load start the load is 2.4 to 2.9 s and one chunk read takes 1.2 to 1.6 s. That is the interference (main-thread contention or IPC queueing behind the send), which a resident native index would bypass; this run did not separate those two causes.

## Row B: #1140 R1, R2, R4 (run1)

All on the MEASURE release `c57013bdc`, app on the first-run wizard (no UI pressed), battery 28.5 to 29.0 C, `invoke` of the page via CDP.

R1: `invoke('risu_r1_missing', {a:'0123456789abcdef'})` x1000, all rejected (`Command risu_r1_missing not found`): R1a median 10.5 ms, p95 13.3, p99 17.2, min 4.8, max 102.1; R1b (60 s later) median 9.9, p95 11.8, p99 13.8, min 5.2, max 22.1. Warm-up of 50 medians 11.6 and 9.3 ms.

R2 `write_chunk` base64 (the transport module's chunk, two runs A and B; memory only from run B), MiB/s:

| size | serial A / B | 4 in flight (5 rounds, A) | 4 in flight (5 rounds, B) |
|---|---|---|---|
| 1 MiB | 5.33 / 4.93 | 11.3 to 28.7 | 10.6 to 31.1 |
| 2 MiB | 5.13 / 6.25 | 26.7 to 35.8 | 14.0 to 28.1 |
| 4 MiB | 6.44 / 7.29 | 28.4 to 42.1 | 28.1 to 33.3 |
| 8 MiB | 10.07 / 10.59 | 36.7 to 40.6 | 34.7 to 41.8 |

Serial per-call p50: 189/405/635/817 ms (A) for 1/2/4/8 MiB. Peak app TOTAL PSS in the arm windows (run B, main process only; this Android 10 `meminfo` has no TOTAL RSS and does not cover the renderer): serial 222/229/249/346 MB, 4 in flight 223/223/263/337 MB (idle 205 to 239 MB). Native Heap PSS peak at 8 MiB 100 MB (serial) and 116 MB (4 in flight). The 1 and 2 MiB 4-in-flight windows were short (6 to 7 samples, identical readings): read with care. Whether a temp file remains after the aborts was not checked (no directory listing was made).

R4 `read_range` through the module's `readRangedPieces` on a 32 MiB scratch key (written 7.6 s, removed afterwards, absence confirmed): 1 MiB pieces median 63.4 ms (p95 79.3; 16.3 MiB/s over 320 calls; the first ~40 calls took 22 to 50 ms, the rest 45 to 110 ms), 8 MiB pieces median 209.2 ms (38.5 MiB/s), 16 MiB pieces median 324.3 ms (47.9 MiB/s).

JUDGEMENT: the page-to-Rust ceiling is confirmed on a second run: 5 to 10.6 MiB/s serial, up to about 40 MiB/s with four writers in flight at 8 MiB, about 30 MiB/s at 4 MiB. Per-call cost about 10 ms. Reads run 16 to 48 MiB/s, below the 120 MB/s native disk path, so the read side is not free either: "reads need nothing" (the finding's reading) does not hold at 1 MiB pieces (63 ms each). The 4 MiB cap (D5) costs about 25 percent of 4-in-flight throughput against 8 MiB for about 70 MB less peak PSS. The R1 median (about 10 ms) means chunk-count reduction matters for 1 MiB pieces (call cost 10 ms against about 190 ms of bytes per MiB), but is small beside the bytes.

## Row C: #1134 thumbnail (run1)

64x64 and 168x245 seeded-noise canvases, main thread, n=5 per case, ms, call 1 (cold) first; WebView 156 reports `data:image/webp;base64,U` for `toDataURL('image/webp')`.

| call | 64x64 | 168x245 |
|---|---|---|
| `toDataURL` webp 0.85 | 5.2, 4.4, 4.2, 3.8, 3.8 | 65.0, 41.5, 35.4, 34.3, 31.2 |
| `toDataURL` png | 1.4, 0.7, 0.5, 0.7, 0.7 | 16.6, 14.0, 15.4, 16.0, 16.9 |
| `toDataURL` jpeg | 5.5, 0.5, 0.4, 0.4, 0.4 | 12.8, 14.2, 12.6, 11.8, 12.2 |
| `toBlob` webp | 24.4, 21.1, 19.4, 15.4, 15.0 | 46.2, 40.4, 34.1, 34.0, 30.3 |
| `toBlob` png | 4012.3, 4010.5, 4010.6, 4011.5, 4011.3 | 4037.0 to 4039.2 |
| `toBlob` jpeg | 4009.9, 4008.6, 4008.2, 4008.2, 4010.1 | 4025.7 to 4033.1 |
| `OffscreenCanvas.convertToBlob`, main thread, webp | 59.6, 19.1, 20.0, 25.8, 19.2 | 121.1, 52.4, 40.6, 37.4, 36.1 |
| same, png | 4016.4 to 4018.3 | 4038.8 to 4043.3 |
| same, jpeg | 4015.8 to 4017.2 | 4038.4 to 4054.3 |
| `convertToBlob` in a Blob-URL Worker, webp | 70.4, 17.0, 18.0, 17.6, 16.9 | 95.1, 42.8, 36.8, 32.6, 29.3 |
| same, png | 11.6, 15.0, 15.4, 13.2, 12.4 | 13.6, 12.8, 13.5, 13.8, 11.2 |
| same, jpeg | 11.7, 9.9, 8.9, 9.3, 11.4 | 11.5, 10.4, 14.7, 14.9, 14.7 |

JUDGEMENT: the roughly 4.0 s is a fixed cost of the main-thread **blob-encoding** path for png and jpeg (`toBlob` and `OffscreenCanvas.convertToBlob` on the main thread; identical at 64x64 and 168x245, so a wait rather than work), and it is absent for `toDataURL` (png 0.5 to 17 ms, jpeg 0.4 to 14 ms) and for the same `convertToBlob` calls in a worker (9 to 15 ms). Thumbnails (`toDataURL` webp, 4 ms at 64x64, 31 to 65 ms at 168x245) and `encodeAvatar` (`toDataURL` jpeg) do not take it. Per the #1134 finding's branch "main-thread png/jpeg also slow" is only true for the blob routes, which the thumbnail path does not use: **no gap for candidate 6's encode part**, so no native-encode stage is motivated by this measurement. Side finding (not scope): these main-thread `canvas.toBlob` png/jpeg callers would pay about 4 s on this WebView: `inlays.ts:173` (png), `processzip.ts:324` (jpeg), `stableDiff.ts:344` (png) (grep of `src`, not run on the device; `portraitDisplay.ts` encodes webp, which measured 15 to 46 ms, so it is not on the list; no `convertToBlob` caller exists in `src`). That the 4 s is a wait rather than work is inference (64x64 about 4,010 ms, 168x245 about 4,038 ms); lane A decides whether that is a ticket.

## Row D: #148 B2 D2 (run4a, run4b)

Two debug MEASURE APKs, same phone, `pm clear` between runs, synthetic 1 MB-class active preset, 20 `mainPrompt` edits through the real textarea, longtask observer installed over CDP, `IDBObjectStore.put`/`IDBDatabase.transaction` wrappers (code in `run4a\tools`). Longtasks over the 20-edit windows:

| run | count | total ms | per-edit median ms | per-edit max ms | before first edit (count/ms) | firstChange puts |
|---|---|---|---|---|---|---|
| BASE#1 `5b32d46c3` | 73 | 9,227 | 452 | 646 | 10 / 1,590 | n/a (no capture code) |
| HEAD#1 `5ff6efa68` | 79 | 9,843 | 474.5 | 659 | 11 / 1,927 | 1.8 ms, none in edits 2..20 |
| HEAD#2 | 76 | 9,710 | 481.5 | 594 | 12 / 2,195 | 3.9 ms |
| BASE#2 | 76 | 9,873 | 484 | 597 | 11 / 1,874 | n/a |

The keep store (`risuPresetKeep`) held exactly one `firstChange` for the edit visit in each HEAD run (plus one left by the seed visit).

JUDGEMENT against the plan's D2 rule (longtask count not above the base build's): the counts overlap (BASE 73 and 76, HEAD 79 and 76), so there is no separable difference at n=2 per arm; HEAD#1 is 6 above BASE#1 and HEAD#2 equals BASE#2. The count is dominated by the edit itself (about 450 to 480 ms of longtask per edit on a 1 MB preset in both builds); the capture's own cost is the single hand-out put of 1.8 to 3.9 ms. D2 passes on the capture cost (R13: one put, 2 to 4 ms) and is inconclusive on the strict count rule, which a 3-longtask spread cannot decide. The maintainer or lane A should say whether n=2 is enough or whether a larger repeat (n=5 per arm) is wanted.

## Row E: #1045 DV1..DV4 (run2a, run2b, run2c, run2d)

MEASURE release `c57013bdc`, knob `risu-measure-native-check`; `spike.bin` (17,076 entries, 17,070 assets) and `d4-150k.bin` (150,076 entries, 150,070 assets) pushed to `/sdcard/Documents/risu-pm1202/` (device sha256 matched both PC values; about 96 GiB free; both removed by exact name at the end of the last dispatch that used them). Pick by the native picker (one `input tap` per step after a guard screencap), 3 confirms for the spike file.

DV1 (`nowalk`, spike.bin, n=3). ms from the pick tap (first seen by a 500 ms poll):

| item | run 1 | run 2 | run 3 |
|---|---|---|---|
| `native check: 23 headers, 21 reads, X ms` first seen (own ms X) | 4,832 (893) | 3,703 (828) | 3,813 (877) |
| scale question first seen | 4,824 | 3,721 | 3,600 |
| accept tap | 5,381 | 4,385 | 4,287 |
| `database decoded` | 5,895 | 4,905 | 4,871 |
| `native route: copy started, 17076 entries, workers 1` | 7,036 | 5,576 | 5,433 |
| `copy ended done, written 17070 present 0 invalid 0` | 123,139 | 124,168 | 123,698 |
| `import commit start, attempt 1` | 125,311 | 125,635 | 125,255 |
| page's own reload / start-up notice | 134,098 / 135,381 | 138,939 / 140,062 | 136,668 / 137,741 |

End state each run: assets 17,070, `risu-write-*.tmp` 0, missing 0, extras 0. Copy phase by the notes' own `t`: 116.3, 118.4, 118.1 s. No `header differs`, no `listing differs`, no fallback note.

DV3 (`header`, spike.bin, n=1, `pm234`: `pm1202-run2b-result.md`): the note `native route: header differs (forced)` appeared at own t 40,362 ms; no `copy started` note; the walk then the JS copy ran (`walked` 18,155 ms after the forced note; `assets copied` 71,115 ms after `held listing, 0 keys`); end state assets 17,070, tmp 0, missing 0, extras 0.

DV4 (MEASURE default, spike.bin, n=1): note read exactly `measure cross-check: agreed, 17076 entries`; `native check: 23 headers, 21 reads, 880 ms` first seen at 3,651 ms from the pick; end state clean (17,070 / 0 / 0 / 0).

DV2 (d4-150k.bin, 150,070 assets, both runs on one worker):

| run | `native check` | scale question | copy ended after pick | end state |
|---|---|---|---|---|
| (a) `nowalk` | `23 headers, 21 reads, 930 ms` | not seen | 3,145.6 s (52.4 min) | 150,070 / 0 / 0 / 0 |
| (b) MEASURE default | `23 headers, 20 reads, 929 ms`; then `measure cross-check: agreed, 150076 entries` | not seen | 3,151.3 s | 150,070 / 0 / 0 / 0 |

Header-check cost against the walk it replaced: the header check took 929 to 930 ms. The walk's own ms is not a note; the gap between the `native check` note and the cross-check note in (b) is 12,100 ms (own page times 53,028 and 65,128), which holds the walk plus anything else between the notes, so it is an UPPER bound for the walk and 929 / 12,100 = 0.077 is a FLOOR for the check/walk ratio. On the spike file the gap is about the walk (DV3 `walked` 18,155 ms after the forced note; DV4 gap 18,742 ms; ratio 880/18,742 = 0.047), but the 150k gap (12.1 s) is shorter than the 17k one, so it is not shown to be the walk.

JUDGEMENT:
- DV1/DV2/DV3/DV4 end states and notes are as the rows expect (the runners reported observations only; this is the session's reading). The MC-6453 report threshold (check above about 25 percent of the walk it replaced) is exceeded only if the 150k walk was under about 3.7 s. The spike data (walk about 18 s) puts the ratio near 5 percent, but the 150k walk was not measured separately, so "threshold not reached" is shown for the spike file and not established for 150k. Lane A is told this plainly.
- The copy, not the listing or the check, is the cost: 116 to 118 s for 17,070 assets, 3,146 s for 150,070 (about 8.8 times the assets, 26.6 times the time; the files differ in byte mix, spike about 1.49 GiB against 647,507,107 bytes in all for d4-150k, so per-file cost is confounded and the cause is not isolated), so the copy looks superlinear on this phone, which is #1154's open question (`Findings-2026-12-01-1154-native-copy-slowdown.md`). The #1045 stage does not change that (it replaced the walk before the copy).
- The scale question did not appear for the 150k file. Source trigger (read by the verifier): `backuplocal.ts` calls `confirmImportScale(file.size, ...)`; in `storeImport.ts` on Android the time notice is skipped when asset bytes (file size minus database bytes) are at or below `IMPORT_TIME_WARNING_BYTES` (1 GiB, `importEstimate.ts`). `spike.bin` is about 1.49 GiB and asked; `d4-150k.bin` is 647,507,107 bytes and did not. The trigger is bytes, not file count, so a 52-minute import of 150k small files gets no time warning. That is a product question for the maintainer and lane A. A scale-question flash before +8.8 s after the pick is not excluded (the page was busy about 5 s around the header check and the poll skipped; a 100 ms watcher logged nothing).
- The `native listed` stamp the row asks for does not exist (deviation 2). The row text should say `native check`.

## Further deviations (from the runners' notes)

- run1: the first-run wizard was not skipped (the page stayed on it); the transport module was reached through a loaded release chunk; no fresh-canvas-per-format variant; R2 serial used a 64 KiB zero-filled File; in the 4-in-flight arm each writer sent one chunk and the second chunk stayed pending, never finished.
- run3a: the first send showed an "Invalid URL" error dialog (OK pressed; indexing ran); `supaMemory=true` was added to `set1b.js`; the seeded chat came from "Create character"; the ring was `undefined` until a force-stop and relaunch with the measure flag on. run3b: whether the send raised the dialog was not checked.
- run4a/4b: the BASE install failed with INSTALL_FAILED_UPDATE_INCOMPATIBLE (signature mismatch), so the release app was uninstalled (MC-3874, synthetic data) and a fresh install used. Arm order BASE, HEAD, HEAD, BASE. A page reload followed the seeding. The IDB wrappers recorded synchronous call time only. run4b added a runner-made readonly IDB transaction on `risuPresetKeep` at page load.
- run2a: the run-3 first-run pass did nothing and was repeated; the run-1 picker was reached by navigating from root (folder `risu-dq15`). run2c: the dispatch limit was exceeded and a CDP forward and a poller were left up past it.
- The `dirty=false`, eol-only and empty-diff build checks are recorded in the build result files and `adb-commands.log`, not in the run result files.

## Judgement per row against its plan

| Row | Result |
|---|---|
| #1133 N8 A..E | ran in full; numbers above; recorded, split by stage |
| #1140 R1, R2, R4 | ran in full; R3a/R3b not in this run |
| #1134 thumbnail | ran in full; answers recommendation (c): no native encode motivation on the thumbnail path |
| #148 D2 | ran n=2 per arm; capture cost met, strict longtask-count rule undecided at n=2 |
| #1045 DV1, DV2, DV3, DV4 | ran; notes and end states as expected, with the scale-question and `native listed` observations above |

## Rows still owed or open

- #1045 DV5 (reload during the scale question) and PC1 (Windows path arm) were not in this run. DV2 produced no scale question, so DV5 cannot be done on the 150k file.
- #148 D3 to D5 need stage C's UI. D2 may want a bigger n.
- #1133 candidate-4 sizing: the `store-ready` stage (about 52 percent of idle load) and the racing-send interference need their own rows before the decision.
- #1154 N1 (needs the code PR), R3a/R3b (binary channel), #1137 normal-build row: not in this run.
- Leftovers: the phone has the debug base APK (`5bef0af4...`) installed (a different signing key than the test-key release APKs: the next holder's reset reinstalls); `font_scale` and `wm density` were not changed.
