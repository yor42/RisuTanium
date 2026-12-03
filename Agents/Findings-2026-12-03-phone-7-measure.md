# Phone 7 measurements: single-file chunk overlap (#1174) and the startup asset sweep at 50k, 100k and 200k files (#1190)

Date: 2026-12-03. Docs only: no application, Rust or rule change. Refs #1174, Refs #1190 (no closing keyword; lane A decides what to close or re-scope).

All raw results sit outside the repository in `%TEMP%\risu-phone-7\` (`d1-result.md`, `d1-raw\`, `d2-result.md`, `d2b-result.md`, `d2c-result.md`, `d3-result.md`, `d4-result.md`, PSS logs, census files). Each row was run by one native Sonnet device-runner subagent that recorded observations only; the judgement below is the orchestrator's and uses the runners' numbers as written in those files. The consequential numbers were read from the result files, not re-measured.

## 1. Build and device

| Item | Value |
|---|---|
| Source | origin/main `3c3cc2909bdcdb99b28d9f204000939526f1545d` (contains #1175), built in a separate scratch worktree, `dirty=false` before and after signing |
| Build | `build-apk.ps1 -Kind release -Measure` (MEASURE-labelled: exposes `__risuImportBench` and `__risuSweepDryRun`) |
| Unsigned APK sha256 | `839EB452745D9E360FD7AE8944C36DB241EF23D77EBC073B9CC093A2609AE791` |
| Signed APK sha256 | `4905EEF59ED6D9CF46A65F16E756CF6D9E8F612E2D74879263C5FFB6F920C181` (signed with the test key `69c387cd...a29aaf`, never the release key; a MEASUREMENT build, not a release) |
| Device | Phone 2, Galaxy Note 9 SM-N960N, serial `2ac80128013f7ece`, Android 10, viewport 411x773, dpr 2.625 |
| Network | `net-status` at every start and end: `wifi_enabled=off associated=no validated=no` |
| Thermal | highest battery reading 36.9 C (d4), 34.8 C (d1); the 38 C wait rule and the 40 C stop were never reached |

Every M2 run used synthetic `.bin` fixtures from `Agents/Tools/save-gen/synth-bin-gen.mjs --scale assets-only` (assets of 2 to 6 KiB), imported through the app's own "Load Backup Locally" UI.

## 2. M1 (#1174): what could same-file chunk overlap gain

### What was done

Run d1. On the #1175 build, the runner drove the same Tauri commands as the production chunked writer from CDP (`__TAURI_INTERNALS__.invoke('write_chunk' ...)`), reproducing `createChunkedWriter`'s protocol (random write id, offset = bytes sent, 8 MiB chunks, `last:true` only on the final chunk, base64 encoded inside the timed loop with a JS copy of `bytesToBase64`). `durable:false` in all main arms, which is what the production asset save sends (`isDurableKey` is false for `assets/` and the scratch keys `modeldata/risu-p7-m1-*`).

- Arm A (serial): one file of S bytes, chunks strictly one after another.
- Arm B (cross-file x4): four files of S/4 each, four writers at once, each writer serial. This is the upper bound for any overlap the harness can show.
- S = 64, 256, 1024 MiB, n = 3 each, alternating A,B; 4096 MiB n = 1. Scratch keys removed by exact key (`app_fs_remove`) and read back absent after every arm. No kill, reload, write error or thermal stop.

### Raw numbers

| Size MiB | Arm A wall ms (3 runs) | A MiB/s | Arm B wall ms (3 runs) | B MiB/s | Median A/B |
|---|---|---|---|---|---|
| 64 | 5044, 4154, 4440 | 12.7, 15.4, 14.4 | 1461, 1525, 1513 | 43.8, 42.0, 42.3 | 2.94x |
| 256 | 16507, 15332, 15900 | 15.5, 16.7, 16.1 | 4540, 4489, 4411 | 56.4, 57.0, 58.0 | 3.54x |
| 1024 | 66615, 64189, 61651 | 15.4, 16.0, 16.6 | 16420, 16434, 16395 | 62.4, 62.3, 62.5 | 3.91x |
| 4096 (n=1) | 269235 | 15.2 | 65338 | 62.7 | 4.12x |

Per-chunk detail (medians): arm A invoke 385 to 524 ms per 8 MiB chunk (max 802 ms) and encode 70 to 125 ms (encode is 14.6 to 18.1 percent of summed encode+invoke time); arm B invoke 454 to 671 ms per chunk with four in flight and encode 37 to 50 ms (7.6 to 9.3 percent). Per-file walls inside one B run agree within 1 to 2 percent at 256 MiB and above. Peak PSS (KiB, app / sandbox): A 264k to 328k / 252k to 347k; B 290k to 370k / 294k to 631k (the sandbox is higher with four in flight). Free space before and after each arm did not change measurably (not sampled during arms) (the temp file lives beside the target and is renamed away at the last chunk); a probe of 4 x 256 KiB chunks showed the temp file's length equal to the bytes sent after each non-last chunk (not re-observed at 8 MiB chunks). Full per-arm table: `d1-result.md`, per-chunk arrays: `d1-raw\`.

M1-0 (`__risuImportBench.run`, `ipcSizes` 1/4/8 MiB x 10 calls, n=1) ran without error: first-chunk p50 241.8 ms (1 MiB), 728.8 ms (4 MiB), 988.9 ms (8 MiB).

### Judgement

- Serial single-file write is flat at about 15 to 16.6 MiB/s at every size (the 64 MiB runs 12.7 to 15.4 include ramp-up). A 1 GiB file costs about 64 s, a 4 GiB file about 270 s.
- With four writers in flight the same bytes take about 16.4 s per GiB (62.4 MiB/s): the cross-file ceiling is **about 3.9x at 1 GiB and 4.1x at 4 GiB** (2.9x at 64 MiB, 3.5x at 256 MiB). A single large file would save at most about 48 s per GiB (64 to 16 s) if overlap reached that ceiling.
- That ceiling is an upper bound, not a prediction. Arm B overlaps **four different files**, so it says nothing about positional writes into one file: the same-file path would need `RealOps::append`'s offset rule (reject an offset not equal to the temp file's current length) replaced by a positional-write contract, and its filesystem cost (sparse temp, out-of-order completion, crash behaviour, rename only when all ranges arrived) was **not measured** because no such command exists and no code change is allowed in this ticket.
- What the numbers do show about the mechanism: per-call invoke latency (about 400 to 450 ms per 8 MiB chunk) hardly rises with four calls in flight at 256 MiB and above (454 to 482 ms; at 64 MiB it rises 20 to 40 percent), and the summed encode+invoke is about 85 percent invoke. So the cost is per-call latency, not a saturated device resource, which is why overlap can pay. The encode share (about 15 percent serial) bounds what hiding encode behind invoke alone could give: about 1.18x with one chunk of look-ahead and no Rust change (inference from the encode share, not measured).
- **Recommendation (the decision is the maintainer's):** do not pay the Rust persisted-write contract change (a Tier 2, critical-contract change: durability and commit order) for the single-file case on this evidence alone. The measured gain is real but is bounded by an unmeasured positional-write cost, and the case it helps (one file of 256 MiB or more) is rare against the 500+ small files per library. If the maintainer wants the number, the cheapest next step is a throwaway prototype on a branch (a `write_at` command used only by a bench) measuring 2 and 4 in flight into one file at 256 MiB and 1 GiB; that is a separate ticket with a Rust change, outside this one. A no-Rust step worth its own ticket: encode chunk N+1 while chunk N is in flight (at most about 1.18x).

### Deviations and gaps (M1)

- No same-file positional arm (cannot be driven without a Rust change). Cross-file x4 is the only overlap measured.
- No `durable:true` arm and no hidden or frozen page arm.
- The page cannot import the transport module, so the runner used a JS copy of `bytesToBase64`; same algorithm and cost class, not the bundled build.
- PSS was sampled at the default 300 ms cadence, which adds adb load; 64 MiB arms have only 5 to 9 samples, so their peaks may miss the true maximum. The midpoint `dumpsys meminfo` (about 9 s per call) fell at or after the end of the short arms; B walls with and without it agree within about 1 percent.
- Temp growth observed with 256 KiB chunks only.

## 3. M2 (#1190): the startup asset sweep at 50k, 100k and 200k files

### What was done

Runs d2 to d4 (d2 and d2b were failed attempts, see below; d2c is the 50k result). The sweep has two paths (read from `maintenance.ts` and `sweep/run.ts`): the automatic pass after a 30 s quiet trigger, once per page load, limited to 50,000 candidates and deleting only after a record at least 24 h old; and the manual Settings > Backup & Files > "Clean Up Unused Files" round, which on Tauri plans, asks, and deletes every fresh candidate with no age wait and no record. The automatic pass over the limit was observed on one load; the manual path was used to run the delete over the limit..

Making real orphans took the longest part of each run: a restore is additive for assets and replaces the profile, so the procedure is (1) import the big fixture, (2) import a tiny 36-asset fixture so the big fixture's assets are no longer referenced, (3) about 20 harmless saved edits (toggling "Show Memory Limit" every 5.4 minutes, restored at the end) because the store keeps the previous manifests as retained heads (`RETAINED_MAX = 20`, admitted at most every 5 minutes), so the assets only become orphans after about 20 further commits. That is about 1.7 to 2 hours of waiting per size.

### Raw numbers

| Item | 50k (d2c) | 100k (d3) | 200k (d4) |
|---|---|---|---|
| Candidates | 49,826 | 100,062 | 200,062 |
| Import of the big fixture (YES to committed) | 6 min 55 s (measured in d2, same fixture) | 21 min 51 s | 2 h 5 min 5 s |
| Orphan census scan (`orphans({measureBytes:false})`, after aging) | 3.4 to 3.8 s | 4.8 to 5.2 s | 8.1 to 8.9 s |
| `run()` dry-run | 2.9 s | 3.6 s | 4.4 s |
| Edits needed to age the retained heads | 20 | 21 | 20 |
| Manual plan (looking popup to confirm popup) | 269.2 s | 565.2 s | 1,123.0 s |
| Manual delete (progress popup to result popup) | 348.0 s | 712.1 s | 1,409.0 s |
| Plan + delete per 1,000 files | 5.40 + 6.98 s | 5.65 + 7.12 s | 5.61 + 7.04 s |
| Confirm text | 49826 files, about 194.9 MiB | 100062 files, about 391.8 MiB | 200062 files, about 781.5 MiB |
| Result text | "Deleted 49826 unused file(s)." | "Deleted 100062 ..." | "Deleted 200062 ..." (no "kept" suffix in any) |
| Longtasks in the plan (count, sum, max) | 3, 467, 305 ms | 4, 944, 534 ms | 4, 1,794, 1,119 ms |
| Longtasks in the delete | 3, 460, 318 ms | 4, 1,079, 638 ms | 5, 2,103, 1,416 ms |
| Input delay in the delete (n, median / p95 / max) | 279, 15.1 / 23.1 / 39.2 ms | 569, 14.6 / 21.8 / 51.4 ms | 1,125, 14.6 / 22.4 / 77.7 ms |
| Sandbox PSS peak in the plan | 330,452 KiB | 343,280 KiB | 408,426 KiB |
| Sandbox PSS peak in the delete | 426,083 KiB | 357,502 KiB | 371,421 KiB |
| App PSS peak, manual path | 257,223 KiB | 289,749 KiB | 384,269 KiB |
| Automatic pass (one load, no input, 6 min) | phase `young` (record 7 h old): nothing recorded or deleted; cluster at page 32.6 to 36 s, 4 to 5 tasks, 506 to 722 ms, max 295 to 390 ms | over limit: record and candidates unchanged; 3 tasks, 293 ms, max 104 ms | over limit: record and candidates unchanged; 2 tasks, 475 ms, max 306 ms; one PSS spike (app 286.5k, sandbox 238.5k KiB) and the sandbox stayed about 59 MB higher |
| After | 36 assets, 0 candidates, Home "Characters (20)" | same | same |

The time for plan and delete is linear in the candidate count across the three sizes (about 2.0x per doubling); the page main thread has at most five long tasks per window (max 1.4 s at 200k), so the time is in asynchronous storage work, not blocked JavaScript. The user feels a modal "Looking for unused files... Still working." and then "Deleting unused files... Still working." popup (both with Cancel) for the whole duration; the page behind the modal has no scrollable element, so a real page scroll could not be measured (CDP touch taps and swipes on the popup were used). Free space delta over each whole dispatch: +303.6 MiB after the 50k delete (d2c); -3.8 MiB (d3) and -10 MiB (d4) net after import and delete (the fixtures were removed from `/sdcard/Download`).

The census scan (3 to 9 s) and `run()` (3 to 4 s) are about 70 to 250 times cheaper than the manual plan (269 to 1,123 s) on the same data: the manual plan does far more than the dry-run's listing. Cause not investigated.

### Judgement and proposed limit

- Cost per file is constant, about **12.4 to 12.8 s per 1,000 files** (plan + delete): about 10.3 min at 50,000, 21 min at 100,000, 42 min at 200,000. Sandbox memory does not grow with the count (app PSS peak does rise, 257,223 to 289,749 to 384,269 KiB at 50k, 100k, 200k, but stays under 400 MiB; sandbox PSS peak in the plan or delete: 426,083, 357,502 and 408,426 KiB at 50k, 100k, 200k) so memory is not the limit; the page stays responsive (median input delay about 15 ms at every size, no stall over 1.5 s).
- What decides the limit is therefore the length of the period the app must stay open and the modal blocks the user, not memory or blocking. The 50,000 limit means a worst case of about 10 to 11 minutes of background or modal work on this phone (and a worse case on slower hardware: this Note 9 is the floor device); 100,000 would be about 21 minutes.
- **Proposed limit: keep `SWEEP_AUTO_LIMIT` at 50,000** for the automatic pass (about 11 minutes at most), and let the manual button remain the way over it, with the confirm already showing the count and size. If the maintainer prefers fewer manual rounds, **100,000 (about 21 minutes) is the highest value this evidence supports**; 200,000 (about 42 minutes, import of the same fixture 2 h) is not supported without cancel-and-resume evidence. This is a recommendation; no rule was changed.
- The 24 h age rule and the over-limit refusal held: the automatic pass wrote no record and deleted nothing over the limit (record `at 1796202319265`, `items 0` before and after at 100k and 200k; candidates unchanged) and at 50k with a young record (`young`, nothing recorded). The manual path deleted all candidates with no age wait, as the code says; no referenced asset was lost (36 referenced assets remained and Home showed 20 characters every time).

### Deviations, gaps and owed rows (M2)

- **The app's `store2 asset sweep` / `store2 inlay sweep` log lines were unreadable** (CDP console capture 0 messages, logcat 0 `CONSOLE` lines, in every run). Plan and delete times come from popup timestamps (`MutationObserver`), counts from the confirm and result popups. `batches`, `kept-live` and `recorded` were never seen, and the automatic pass's over-limit outcome is supported only by the unchanged record and candidates.
- **The record-write cost was not measured**: at 50k the age record was under 24 h old (`young`), at 100k and 200k the pass refuses over limit. The phone's age record (`at 1796202319265`, about 2026-12-02 18:05 KST) is 24 h old from about 2026-12-03 18:05 KST, so a later 50k-or-less fixture run could show the first `recorded` pass and a 24 h delete. Owed row.
- **The automatic pass's own delete cost at 50k was not measured**; the manual round was used as the stand-in, and it may differ (the automatic pass records and deletes in the code's own batches).
- The 24 h wait itself was not observed to expire; only `young` and the over-limit refusal were observed.
- No PSS for the 12-minute 50k window (the first sampler died as a detached `pwsh`); a 160 s repeat gave app 185,751 to 219,514 KiB and sandbox 149,618 to 197,188 KiB with no step at the pass.
- d2 and d2b found 0 candidates (assets referenced; retained heads) and were corrected in d2c.
- Candidates are 100,062 and 200,062, not 100,026 and 200,026: the 36 assets of the previous tiny fixture were also unreferenced after the next tiny import.
- Manual plan at 100k and 200k: my YES tap at 100k came 249 s after the confirm popup (polling lag, so it is not part of the delete time); 200k used a watcher that tapped YES 1.8 s after the popup.
- Automatic pass at 200k: a 59 MB sandbox PSS step that stayed after the pass (not seen at 100k); no cause investigated.

## 4. Defects and observations (evidence, not fixed here)

1. Sweep and storage log lines never reach CDP or logcat in this release build (all runs); the sweep's behaviour can only be observed through the UI and the MEASURE globals.
2. After an import, true orphans do not appear until about 20 further saved commits at least 5 minutes apart (retained heads), so for about 2 hours after a big import every sweep (manual too) finds 0 candidates; the confirm says nothing about this. By design per `commitKey.ts`/`commit.ts` but surprising.
3. The import copy phase is super-linear in the file count (100 MiB per 293 s at the start of the 200k import, 100 MiB per 1,493 s at 600 to 700 MiB): about 7 min at 50k, 22 min at 100k, 2 h 5 min at 200k; import is about 0.5 MiB/s for tiny files at 50k.
4. The manual plan takes 5.4 to 5.7 s per 1,000 files while the dry-run lists the same set in 3 to 4 s in total, an unexplained gap.
5. The first saved edit that comes within 5 minutes of an import is not admitted as a retained head (21 edits at 100k versus 20 at 50k and 200k; but at 200k the first edit came 4 min after the import and 20 still sufficed, so this is not established).

## 5. Incidents and process notes

- Viewing only, no input to another app: in picker crops meant for the search field the runners saw the system picker's "Browse files in other apps" heading and app icons (d3 two crops, d4 one crop). No further crop of that area was made.
- `pm list packages -3` was run once (guard-allowed); only the count was kept. `cat /proc/net/unix` (guard-accepted) was used to find the WebView DevTools socket.
- The runner subagents were registered as `sonnet-coder` in the dispatch controller (no device-runner registration was used); each worked behind the guard and lease and never called lease-release. The phone lease was released by helper `end` with the same run folder as `start` (`needsReset: false`).
- A first 50k import had to be redone with a smaller fixture (see above); the `fixture-push.ps1 -Remove` of the 844 MB fixture needed `-AllowLarge` on the second call.

## 6. State left on the phone

Signed MEASURE build of `3c3cc2909` (signed APK sha256 `4905EEF5...C181`, test key) installed on Phone 2; the profile is the synthetic t3 fixture (36 assets, 20 characters), "Show Memory Limit" restored to its original false. All fixtures (`a50k`, `a100k`, `a200k`, `t1` to `t3`) removed from `/sdcard/Download` by exact name, `forward --list` and `reverse --list` empty, `net-status` Wi-Fi off, helper `end` `needsReset: false`. The scratch APK worktree was removed. Fold 7 and Tab S9 were not touched.
