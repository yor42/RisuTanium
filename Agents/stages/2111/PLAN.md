# #2111 sizing: why a 41 GB `.rtb` restore ran at 0.2 to 0.8 MiB/s on a Fold 7

Refs #2111 (no closing keyword). Docs only; no application code changed, no device touched in this session. Source read at `origin/main` `c7b5cf164`. Labels: **READ** (source or recorded finding read this session), **MEASURED** (a recorded run, cited), **INFERRED** (reasoning), **UNVERIFIED**. Maintainer facts (not checked here): Fold 7, screen on and app in front throughout, file chosen through the system picker (`content://`), real unsealed `.rtb` with 451,832 assets, 9,212 MiB at about 07:10, 13,518 at about 08:41, 15,627 at about 09:41 of 39,378.7 MiB, restore finished and data correct. Prior evidence: `Agents/Findings-2026-12-16-restore-slow-450k.md` (F16 below), `Findings-2026-12-02-1154-copy-growth.md`, `Findings-2026-12-01-1154-native-copy-slowdown.md`, `Findings-2026-12-04-1131-m1.md`. No decision was taken here, so the MC block 12310-12319 is unused.

## 0. Result

1. **The maintainer's statement (screen on throughout) removes F16's leading candidate** (the stall with the page not in front, F16 section 5). The slowdown must come from something that happens with the page in front. The stall stays a separate, real finding (section 3).
2. **The leading hypothesis (magnitude-only support) is the source read.** Each entry costs three sequential `File.slice().arrayBuffer()` calls (30-byte header, name plus extra, body) with no read-ahead. A recorded Note 9 measurement of a File "from the chooser" cost about 37 to 41 ms per slice. Three slices is 110 to 125 ms per file, 8 to 9 files/s, which at the real mean of about 89 KiB is **0.72 to 0.8 MiB/s, the Fold 7's middle rate**. The Note 9 `.rtb` run used a CDP path File and spent at most 14 ms per file in total (F16 section 4). Whether the 36 to 38 ms was a picker File or a path File is UNVERIFIED (H1).
3. The Fold 7's 0.2 to 0.4 MiB/s needs 75 to 150 ms per slice, 2 to 4 times the Note 9 figure. Nothing recorded says why (H2, H3).
4. **Nothing in the repo can attribute the time**: the release build has no timer on this path. The smallest instrumentation is four accumulators in `rtbRestoreCopy.ts` plus one measure-only timer return from `asset_batch.rs` (section 2.3).
5. The in-app estimate is the `.bin` native-import model reused for `.rtb`: 1.7x too high on the Note 9, clearly too low on the Fold 7 (section 5). Retuning a constant cannot fix it; it needs an observed rate.
6. Recommended order: ask the maintainer two facts (free), run a Note 9 picker-route A/B with a synthetic fixture (E1), add the MEASURE timers (T1), then decide the fix (read-ahead through the existing windowed range reader, T3) and the background question (T4) on the numbers.

## 1. Ranked hypotheses

Conversions: mean entry 91,141 B (F16 section 2), so MiB/s x 11.5 = files/s. 0.2 MiB/s is 2.3 files/s (430 ms per file), 0.4 is 4.6 (220 ms), 0.6 is 6.9 (145 ms), 0.8 is 9.2 (110 ms). From the maintainer's three points, 9,212 to 13,518 MiB over about 91 min is about 0.79 MiB/s and 13,518 to 15,627 over about 60 min is about 0.59 MiB/s (INFERRED; the times are "about"). The rate was not monotonic (about 0.3, then 0.8, then 0.6), which pure directory growth or pure thermal decay does not predict.

The counter counts bytes **read** from the source and handed to the pipeline (`progress` and `reading`, `src/ts/drive/rtbRestoreCopy.ts:182-204`; F16 section 2). It stalls on a slow source read or on write back-pressure (`pipeline.add` waits when 4 batches are in flight: the limit is `ANDROID_ASSET_MAX_FLIGHTS` at `src/ts/drive/backuplocal.ts:602`, the wait is the flush in `src/ts/drive/assetBatchPipeline.ts:504-507`). The counter alone cannot separate them.

### H1 (rank 1): per-slice cost of a `content://` picker File, three sequential slices per entry

- Mechanism (READ). `copyAssets` visits entries one by one (`rtbRestoreCopy.ts:332-366`). `readEntry` calls `readLocal`, which does `source.read(entry.offset, 30)` (`src/ts/drive/rtb/zip64Reader.ts:715`) and `source.read(entry.offset + 30, nameLength + extraLength)` (`:726`), then reads the body in blocks of at most 1 MiB (`BODY_READ_BLOCK`, `:87`, loop at `:796-797`), one read for an 89 KiB entry. `rangeSourceFrom` forwards each to `source.read` (`src/ts/drive/rtb/rangeSource.ts:35-52`), which for a picked `File` is `file.slice(from, to).arrayBuffer()` (`src/ts/importSource.ts:181-184`). The `.rtb` restore does not use `readRanges`, `RangeBatchReader` or `WindowedReader` (grep over `src/ts/drive/rtb*` and `src/ts/drive/rtbRestore*`: no match); those exist for CharX and card reading. Asset local headers are not read at verify (`src/ts/drive/rtb/rtbClassify.ts:182` skips `assets/` and inlays), so no pre-pass hides or shifts this cost.
- For. (a) The repo's comment on the picked-File source says "the cost of a read is per Blob item rather than per byte" and "a body of about 2.4 MiB costs as much as the item it saves" (`importSource.ts:107-111`). (b) The CHORE-601 record (`Agents/Roadmap.md`, row CHORE-601; Note 9 phone 1, release build `48c4b2878`, "a File from the chooser", S0): sequential slices median 4,155 ms for 101 calls, recorded as "about 36 to 38 ms per slice" (Ledger 4660: "about 37 ms per item"; 4,155 / 101 is 41 ms, so the record is internally inconsistent); four parallel composites 1,652 ms; "the cost is per item, not per call". (c) 3 x 37 to 41 ms is 111 to 123 ms per file, 0.72 to 0.8 MiB/s at 89 KiB, the Fold 7's middle rate (INFERRED; a magnitude match, not a fit). (d) The 450k Note 9 run, whose source was a path File, took 6,388 s / 451,832 = 14 ms per file in total including write, CRC and bridge (F16 section 4), so a path File's slice is at most a few ms. The two File kinds would differ by 10x or more (INFERRED).
- Against / gaps. (a) The route of the S0 File is not recorded in the S0 row. The neighbouring Ledger row 4655 (CHORE-396 cell C re-run, which led to CHORE-601) says "picker route only" and "about 38.5 ms per picker read", but marks that figure REASONED, not measured, and order-of-magnitude only against the observed 2 to 3 s; it bears on the route question and is itself unmeasured. The guard's `file-chooser` verb also produces a path File over CDP (`Agents/Tools/device-guard/README.md:31`). If S0 used it, the 36 to 41 ms contradicts the 450k run and the quantitative support for H1 vanishes. UNVERIFIED. (b) The Fold 7 needs 2 to 4 times S0's per-slice figure. (c) How Chromium serves a `content://` Blob slice (a provider `openFileDescriptor` per read versus a cached descriptor) was not read; it is INFERRED from S0 only.
- Separating experiment: E1 (section 2.1), then E3 on the Fold 7.

### H2 (rank 2): the provider or Android version on the Fold 7 makes each `content://` read dearer

- The same mechanism with a larger constant. Candidates, all INFERRED and none in the repo: which document provider served the pick (Downloads/MediaStore through the FUSE layer, ExternalStorageProvider, an SD card, a cloud or sync provider), Android 16 versus the Note 9's Android 10, a Samsung "My Files" layer, a 41 GB file making each open or `fstat` dearer.
- For: explains a per-slice figure 2 to 4x S0 with no code difference. Against: no Fold 7 measurement exists and the provider is not stated (F16 section 6, row Source). A rate that moved 0.3, 0.8, 0.6 would need a provider whose cost varies with load.
- Separation: ask which folder or provider (2.0), repeat the pick from another provider on a synthetic file (E3), and read the per-slice constant with T1.

### H3 (rank 3): the write side on the Fold 7 limits and the counter shows back-pressure

- READ: all 451,832 files go into one flat `assets/` directory (`src/ts/drive/nativeImportPlan.ts:96`; `Findings-2026-12-02-1154-copy-growth.md` section 1); each write is temp file, `write_all`, `sync_all`, `rename` (F16 section 3). MEASURED on the Note 9 for the native `.bin` import (not this path): create and rename grew 4 to 5x from 10k to 150k files, cause unestablished (`copy-growth` verdict). MEASURED for this path on the Note 9: one 23% step at about 140k to 152k files, then flat to 450k (F16 section 4).
- Against: on a comparable file system the whole per-file cost was 14 ms, so the Fold 7's write side would have to be 15 to 30x worse; a modern phone's flash does not suggest that (INFERRED; its file system is UNREAD). The mid-run rate rise from about 0.3 to 0.8 MiB/s is not what directory growth does.
- Separation: T1 timers (source read versus add-wait versus native stages); without a build, E3 with 50k and 450k fixtures through the same route shows whether the rate depends on count.

### H4 (rank 4): Fold 7 thermal or power management

- For: Samsung restricts background work, and a long job on a foldable can throttle (INFERRED); varying rate fits. Against: screen on and app in front per the maintainer; the Note 9 sat at 37 to 39 C on USB power and held 5.7 MiB/s (F16 section 2, row Thermal); a CPU throttle large enough for 20x is not credible when the same code costs 14 ms per file on a slower SoC (INFERRED).
- Separation: E3 records battery temperature and `thermalservice` status by the maintainer's own `adb`; compare a cool start with the state after an hour.

### H5 (rank 5): the real asset-size mix versus the synthetic uniform 44.5 to 133.5 KiB

- The real mean (89.2 KiB) equals the synthetic one (F16 section 6). A long tail of multi-MB entries would make MiB/s look better, many tiny entries worse; either way it changes the shape, not the order of magnitude. Compressed entries (unknown for the real file) add main-thread inflate. Separation: the size histogram and entry methods from the real file's central directory (the maintainer can supply counts only, no content).

### H6 (rank 6): Samsung background restrictions

- Weak given screen on and app in front. Relevant for any later run with the screen off (section 3).

### H7 (rank 7): the page's JS pipeline limits (CRC in JS, 50 ms yield budget, bridge)

- READ: `createYieldBudget` with `RESTORE_YIELD_INTERVAL_MS = 50` (`rtbRestoreCopy.ts:86-97`), CRC-32 in JS per entry (`:261`, `crc32Running`), the Android bridge frame (`src/ts/storage/tauriAssetBatch.ts`). The same code cost 14 ms per file on a Note 9; the Fold 7's SoC is faster (INFERRED), so this is unlikely unless its WebView behaves differently.

### Not yet known

Whether the counter was limited by reads or by writes; which provider served the pick; whether the Fold 7 rate depends on file count; what the 0.3, 0.8, 0.6 swings track (screen, charger, thermal, other apps). The maintainer's three timestamps are all there is.

## 2. Experiment plan, cheapest first

### 2.0 Free: questions to the maintainer (no device, no build)

1. Which folder or provider did you pick the `.rtb` from (Downloads, internal storage root, an SD card, a sync or cloud app)? On a charger?
2. Was a "working" notification visible while it ran? Does the real file hold compressed entries, and what is its size histogram (counts only)?

Asked by the ticket session that runs E1 (AskUserQuestion), not guessed here. They bear on H2, H5 and section 3.

### 2.1 E1 (Note 9, agent-run, synthetic): path File versus real system-picker File, same `.rtb`

- Goal: separate H1 and its constant from every write-side hypothesis. Same build (the 0.1.1 release APK; the counter and wall time suffice), synthetic fixture from `Agents/Tools/save-gen/rtbAssetsFixture.harness.ts` (`RTB_GENERATE=1`), 20k assets of about 89 KiB (about 1.7 GiB): enough to read a rate in minutes, small enough to repeat.
- Arms: A, the guard's `file-chooser` verb from the app-files folder (F16 runD recipe; CDP file chooser is standing policy, MC-10710); B, the real system picker. Interleave A, B, A, B; read the counter every 30 s over CDP as F16 did (`counter-expr.js`); compare files/s over the first 5 minutes of each arm and report per-window rates, not one mean (F16 showed windows from 7.4 to 5.7 MiB/s).
- Driving B on a Note 9, CDP-only and under the guard rules. Facts: the `file-chooser` verb intercepts the chooser, so it cannot test the picker (`Agents/Tools/device-guard/README.md:31`; `Findings-2026-12-07-phone-import-349-inventory.md:50`). The Note 9 profile does not block Back over a picker (same inventory, line 11). An existing recipe taps a picker row by its text through a `uiautomator dump` and a tap at the row's centre, failing with `file-not-in-picker` when absent (`Agents/Tools/device/README.md:666-667`, script `Agents/Tools/device/import-bin.ps1`). The written rule is that a native picker tap is the maintainer's by hand, "adb input to the picker is denied by the permission system" (`live-checks.md:121`, MC-5413); the Note 9 playground relaxation of 2026-11-13 (maintainer memory, not a repo rule) lets agents tap with screenshots. These conflict, so **what needs the maintainer** is one AskUserQuestion: may an agent tap the picker row on the Note 9 with the `import-bin.ps1` row-by-text recipe (stop on PICK-LOCK, never tap by coordinates, `live-checks.md:44`), or will the maintainer tap by hand (two taps, about a minute of their time). This plan assumes the first and keeps the second as the fallback.
- File placement. CDP path Files over `/sdcard/Download` failed with `NotReadableError` for big files (F16 section 2), so arm A uses the app-files path and arm B must browse to a place the picker can reach (`/sdcard/Download`, pushed with `fixture-push.ps1`). The arms therefore also differ in location. An arm C (the picker pointed at the app-files folder, if the picker can browse there) would separate location from route; mark it NOT RUN if it cannot.
- Acceptance: B's files/s over the first 5 minutes at most one third of A means the source route dominates (H1 confirmed; the per-slice constant is B's per-file time divided by 3 minus A's); B within 20% of A means H1 does not explain it on this phone and E3 decides.
- Guard rules: Note 9 only, synthetic data only, lease and census per `live-checks.md`, `device-runner` subagent per MC-5413, Wi-Fi off read back, no Fold 7 serial. No application code, so no gate.

### 2.2 E2 (Note 9, agent-run): offset dependence, only if E1 shows a source cost

Compare 50k and 200k fixtures through arm B. A per-slice constant gives equal files/s; a provider that seeks linearly gives falling files/s toward the end of the file. A 41 GB file read at its far end is the real case; the Note 9 had 97 GiB free (F16). Acceptance: files/s in the last tenth of the file within 20% of the first tenth means offset-independent.

### 2.3 Instrumentation for the MEASURE build (T1)

Existing plumbing covers other paths: `noteImportPhase` (`src/ts/drive/storeImport.ts:119-129`, the `__risuImportPhases` ring, active only in MEASURE builds with `localStorage` `risu-measure-import` = `on`), `IMPORT_COPY_PHASE_EVERY = 5000`, and Rust's `measure` feature with `MeasuredOps` for the native import (`src-tauri/src/native_import.rs:1607-1614`). F16 section 3 records that no `.rtb` code calls them and `put_assets_batch` has no timer.

Smallest change (files named, no code written here):

1. `src/ts/drive/rtbRestoreCopy.ts`: in `copyAssets` (`:332`) and `writeSmall` (`:268`), accumulate `readMs` (around `readEntry`), `sinkMs` (the callback that copies and counts; CRC is inside `readEntry`, so record the entry's total and the callback's share), `addWaitMs` (around `pipeline.add`), `yieldMs` (around `budget.maybeYield()`) and a slice count; every 5,000 entries call `noteImportPhase` with the sums and the index. Gated like the existing calls, so a normal build records nothing.
2. `src/ts/drive/assetBatchPipeline.ts` and `src/ts/storage/tauriAssetBatch.ts`: stamp each batch at hand-off and at the native reply and keep the sum as `bridgeAndWriteMs`.
3. `src-tauri/src/asset_batch.rs` (`put_assets_batch`, `:539`): under `#[cfg(feature = "measure")]` time `create`, `write`, `sync_all`, `rename` and the per-batch directory fsync and add them to the returned `Value`; the page sums them into the same ring.
4. Build recipe: `Agents/Tools/device/build-apk.ps1 -Kind release -Measure` with `sign-install.ps1`, as the earlier measure runs used (`Findings-2026-12-04-1131-m1.md`).

Reading it: `readMs` per file near 100 ms with `addWaitMs` near zero means H1/H2; `addWaitMs` dominant with native create and rename rising means H3; neither means H7. That one table picks the next ticket. Scope guard: nothing about what is read or written changes, and the CRC-before-key invariant (`rtbRestoreCopy.ts:37-38`) is untouched.

### 2.4 E3 (Fold 7, maintainer-run, synthetic file only, never the real backup)

- Why the maintainer: the Fold 7 is the daily phone, never touched by agents (MC-2776), and the guard cannot drive the system picker.
- Method: the maintainer generates a synthetic `.rtb` on the PC with the F16 section 10 recipe (`RTB_ASSETS=50000`), copies it to the phone, installs the T1 MEASURE build (or the plain release for a counter-only version), and restores it through Settings, Backup & Files by hand, screen on, charger noted, on a throw-away profile (a restore replaces the profile; which profile is the maintainer's destructive-cleanup call). A counter reading every few minutes for 20 minutes (a screenshot each) is enough; with the MEASURE build the ring is read afterwards over the maintainer's own `adb`.
- Acceptance: a files/s figure for the Fold 7 on a clean 50k file, per stage with MEASURE. A Fold 7 per-slice constant at or below the Note 9's means H1 does not explain the Fold 7 (go to H3/H4); 2x or more above means H2.

## 3. Product question: may a restore run with the screen off or the app backgrounded?

READ. A restore holds a `backupLoad` busy entry (`backuplocal.ts:3876`, `:3894`); every busy entry holds an in-flight `busy` token (`src/ts/process/memory/busyActions.ts:65-68`, `:124`) that ends itself after 2 hours (`BUSY_TOKEN_MAX_AGE_MS`). The keep-alive foreground service is driven by the in-flight kinds, and `busy` is one of the kinds of its "working" state (`src/ts/android/keepAliveService.ts:460`, `:798`); the manifest declares `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `WAKE_LOCK` and a `dataSync` service (`src-tauri/gen/android/app/src/main/AndroidManifest.xml:4-6`, `:116-120`). So a keep-alive notice **probably already runs during a restore** (INFERRED: the service's start predicate was not traced and no recorded run looked for the notification). MEASURED (F16 section 5; one Note 9, one build): with the screen off or the app in the background the counter stopped within 30 s, flat for 12 consecutive samples, and resumed when the page returned. Either the service did not start for this work or the page's JS (timers, the 50 ms yield, bridge tasks) freezes regardless of the service; which is UNKNOWN. Also INFERRED from the 2 h backstop: a restore longer than 2 hours loses its token mid-run, so even a working service would not cover a Fold 7-length restore.

| Option | What it is | Cost | Risk |
|---|---|---|---|
| A. Say so up front | Dialogs and the progress card say "keep the screen on and the app in front" (0.1.1 body already says it); a keep-screen-on flag for the restore's duration | Tier 1: copy in 8 locales plus one host flag | The user can still switch apps or take a call; the effect is a stall, not loss (resume by re-running was measured for `.bin`; for `.rtb` it is UNVERIFIED) |
| B. Make the existing keep-alive service cover the whole restore | Lift the 2 h backstop for this kind of work, progress notification, partial wake lock | Tier 2 (lifecycle) | Hours of wake lock drain a daily phone; Samsung may still freeze the WebView page (E4 decides); the notification must not leak personal data |
| C. Move the copy out of the page | A native loop reads the `content://` URI itself, as the `.bin` import already does for a content link (`backuplocal.ts:2761`, `NativeSource` kind `contentUri`) | Tier 2 or larger, critical contract, `opus-reviewer` and `senior-advisor` challenge | The largest change; it also removes H1; it duplicates the `.rtb` reader in Rust |

**Recommendation: A now. B only if E4 shows the service keeps the page alive and only the backstop or notification is missing. C only if T3 does not bring the rate to an acceptable level.** The product claim today is "slow but correct"; an honest up-front line plus a keep-screen-on flag is cheap and reversible, while B and C change lifecycle code on one Note 9 run. This is a maintainer product decision, to be asked with AskUserQuestion by the session that implements it.

**E4 (Note 9, agent-run, same session as E1):** a 20k-asset restore, screen off for 3 minutes, reading (a) `dumpsys activity services` for the keep-alive service, (b) the notification list, (c) the counter at wake. Acceptance: a yes or no for (a) and (b) plus the stall length; one run suffices to choose between B and "frozen regardless".

## 4. Staged tickets

| Ticket | Tier (MC-2746) | Depends on | Scope | Acceptance |
|---|---|---|---|---|
| S0: answers | none | | Section 2.0 | answers recorded in the issue or the session's `Agents/mc/<ticket>.md` |
| E1, E2, E4 device row | none (device session, no application code) | S0 optional | Sections 2.1, 2.2, 3 (E4); synthetic fixtures; Note 9 only | files/s per arm with n and per-window rates; keep-alive state; a findings file |
| T1: `.rtb` copy timers in the MEASURE build | Tier 1 (measure-only, no behaviour change; three TS files plus a Rust `cfg(feature = "measure")` block; short in-session plan, independent review) | none | Section 2.3 | targeted test that a MEASURE build records the sums and a normal build records nothing and returns identical results (compatibility guard); a mutant showing the gate is off in release; `pnpm check` clean; a Note 9 run yields a per-5,000 series |
| E3: Fold 7 synthetic run | none (maintainer-run) | T1, E1 | Section 2.4 | files/s and per-stage series on a throw-away profile |
| T3: read-ahead for the `.rtb` copy | **Tier 2**, critical contract (the reader sits above `readEntry` with its CRC-before-key and abort contract, `rtbRestoreCopy.ts:37-38`): designer plan, independent Gate 1, `opus-reviewer`; advisor challenge if the Rust option is chosen | E1 (confirms a source cost), ideally T1 | (i) serve entry reads from windows read with `readRanges` (`importSource.ts:172-189`: four parallel composites, 8 MiB window, 1 MiB gap), since the copy walks entries in plan order and for this writer a window covers about 90 entries instead of 270 slices (the plan order equalling file order is INFERRED and must be checked); (ii) sort the plan by offset if it is not; (iii) the native reader of section 3 option C only if (i) falls short | on the real picker route on a Note 9: files/s at least 5x E1's arm B and within 30% of arm A; every CRC, abort and resume test of `rtbRestoreCopy` stays green; a mutant that serves a stale window byte is killed |
| T4: screen-on and the up-front notice | Tier 1 (copy and one host flag; Tier 2 if option B is chosen) | maintainer decision (section 3) | Option A text in 8 locales (translator, MC-058, localeParity), keep-screen-on for the restore | device row: the screen stays on for a 10-minute restore without touch; copy follows `docs/workflow/ui-copy.md` |
| T5: estimate from the observed rate | Tier 1 (UI) | E1, T1 (T3 changes the rate) | Section 5 | the card shows an estimate from the measured files/s after the first minute; the up-front dialog states no fixed number for `.rtb` on an unmeasured source |

Ordering: S0 and E1 start now in parallel (a question and a Note 9 lease, no shared file); T1 can be built while E1 runs; T3 waits for E1's A/B, because a read-ahead that gains nothing on the real route is wasted risk on a critical contract. T4 waits only for the maintainer's choice.

## 5. What to tell users, and the estimate dialog

- **The 0.1.1 release body** (`gh release view v0.1.1 --repo yor42/RisuTanium`) says: "Restoring a very large backup (hundreds of thousands of files) can take many hours; keep the app open and the screen on". That already discloses time and the screen-on condition. It gives no number and does not say the time depends on the phone and on where the file is picked from. That wording is enough until E1 reports a number; a bigger claim now would be unsupported. A short note "if a large restore is far slower than the estimate it is still working; do not cancel; keep the screen on" is safe: the maintainer's own run completed with correct data.
- **The in-app estimate is misleading for `.rtb` on a slow source.** `.rtb` restore asks the same `confirmImportScale` as the `.bin` import (`src/ts/drive/rtbRestorePlan.ts:246`, `:293`; `src/ts/drive/storeImport.ts:483-506`). The estimate is `entries x 0.001 s + assetBytes / 4.2 MiB/s + 6 s + tail` (`src/ts/drive/importEstimate.ts:20-41`), a model of the native `.bin` copy fitted to 1 KiB runs and two large runs on one Note 9. For the maintainer's 451,832 entries and 39,378.7 MiB (computed; the 480 s tail assumes more than 16 MiB of saved data, not established for the real file), 451,832 x 0.001 + 41.3e9 / (4.2 x 1,048,576) + 6 + 480 is about 10,300 s, rounded up to the next half hour (`importEstimate.ts:50-53`), which shows as "3.0 hours". F16 section 4 recorded that dialog text for the **synthetic** 451,832-entry file (about 9,870 s, also "3.0 hours"); what the maintainer saw was not reported, so ask. Against measurement: the Note 9 `.rtb` run took 1 h 46 min (the 3.0 h shown is 1.7x, and the raw 9,870 s estimate 1.55x, the measured time), the 50k run took 9.5 minutes against a 20-minute estimate (2x too high), and the Fold 7 (the maintainer reports the restore finished, so its true total exists: ask for it) was still at 15,627 of 39,379 MiB after hours (INFERRED lower bound: with 23,751 MiB left at 0.6 to 0.8 MiB/s, at least 8 hours more after 09:41, so the estimate is off by at least 3x on that phone). The text does say it is for a mid-range phone and "a low-end phone can be much slower" (`src/lang/en.ts`, key `store2ImportTimeWarning`); it does not say the source matters.
- **A better estimate needs** a rate measured on the user's own phone and source, in files/s rather than MiB/s (the fixed per-file cost dominates for small files, H1/H5): time the first N entries (N about 200; about 25 s at 110 ms per file), show "about X hours at the speed measured now; this can change", and refresh from the running counter. That is T5, after T1 and E1 say which stage to calibrate. Until then the up-front dialog should not claim a precise number for `.rtb`; the right wording depends on E1's figure, so a copy change before E1 is not recommended.

## 6. Not established

- Whether the 36 to 38 ms per slice (CHORE-601 S0) was a picker File or a path File. If a path File, H1 keeps only its mechanism (three serial reads, no read-ahead) with no cost figure. E1 answers it.
- Which provider served the Fold 7's pick, and its file system, storage and thermal state.
- Whether the keep-alive service starts for a restore at all (start predicate not traced, no run looked for the notification).
- The cause of the Note 9's one 23% step (one observation, F16 section 4).
- How fast a half-done `.rtb` restore resumes when re-run (`targetHolds`, `rtbRestoreCopy.ts:258-266`, reads and CRCs each present file; unmeasured).

## 7. Gate record

Gate 2 on this document: a fresh native `doc-verifier`; its report path and disposition are in the PR body. Documentation only; `Agents/**` is skipped by CI and no CI-covered file imports this file.
