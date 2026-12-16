# .rtb restore 'Copy files' slowdown on a 450k-asset backup: Note 9 measurement, 2026-12-16

Refs #1825. Measurement and findings only; no application code changed. The one new file besides this report is a test-tool harness (`Agents/Tools/save-gen/rtbAssetsFixture.harness.ts`, opt-in, never collected by `pnpm test`). Raw evidence (guard logs, screenshots, series CSVs, run results) stays in scratch under `%TEMP%\risu-b715\restoreslow\` (`runA` to `runJ`, `fx`) and is not committed. Device runs were done by `device-tester` subagents; this session orchestrated and judged. Where a number comes from a scratch file the file is named. Labels: MEASURED (a run produced it), READ (source reading), INFERRED (reasoning), NOT ESTABLISHED.

## 1. Question and answer

Question (maintainer, 2026-12-16): a real restore of their 0.1.1 `.rtb` (451,832 assets under `a/`, 39,378.7 MiB, 111 unit blocks, 9 side entries; 41,578,136,604 bytes) on their Fold 7 shows 'Copy files' at about 0.2 to 0.4 MiB/s, 9,212 of 39,378.7 MiB after hours. Is it reproducible on a Note 9 with a synthetic `.rtb` of the same shape, how does the rate fall with file count, where does the time go?

Answer.

1. **The slowdown is not reproduced by file count or volume.** A synthetic `.rtb` with 451,832 assets (39,271.0 MiB to copy, mean 89.0 KiB per entry (91,141 B)) restored on a Note 9 in 6,388 s (1 h 46 min), at 7.4 MiB/s at the start and 5.65 to 5.8 MiB/s from about 180k files to the end (mean 6.15 MiB/s). At the Fold 7's reported point (9,212 MiB, about 9.0 GiB, about 105k files) the Note 9 was running at 7.4 MiB/s, 18 to 37 times the Fold 7's rate. The rate fell by about 23% in one sharp step (about 2 minutes) at 12.2 to 13.3 GiB of counter (about 140k to 152k files) and then stayed flat to the last file. There is no super-linear collapse on this path (section 4).
2. **A restore whose page is not in front stops.** In a 100k-asset restore on the same phone the 'Copy files' counter stopped within one 30 s sample of `KEYCODE_SLEEP` (screen off) and again after `KEYCODE_HOME` (app in the background, screen on), stayed flat for the whole window, and was moving again at the first sample after waking or bringing the app back (a burst of 355.6 and 355.7 MiB in that one 30 s gap, then 7.2 to 7.3 MiB/s) (section 5). A multi-hour restore that sits mostly screen-off or backgrounded would show a very low average rate: the 105k files of the Fold 7 report need about 21 minutes of foreground time at the Note 9's rate (9,212 MiB / 7.4 MiB/s), and the app's own estimate dialog says 'keep the app open until it finishes'. This is the strongest candidate for the Fold 7 observation and it is a candidate only: it was measured on one Note 9 with one build, and nothing was observed on the Fold 7 (section 6).
3. **Where the time goes on the Note 9 when the page is in front:** not established per stage. The release APK has no usable timers for this path (section 3). The measured facts are the throughput curve and the stall; the code reading finds nothing on this path whose cost grows with files already written.

## 2. Inputs and method

| Item | Value | Source |
|---|---|---|
| Build under test | draft 0.1.1 release APK `RisuTanium_0.1.1_android-universal.apk`, sha256 `0021772f52719965a672b187fe91f467c6039eaead08408920769e18dca00ab8`; not reinstalled; device `base.apk` hash read back and equal (runA `result.md`, 'base.apk match=yes') | `Agents/Findings-2026-12-15-0.1.1-draft-verify.md` for the hash; runA for the readback |
| Device | Note 9 phone 1 (serial `29f3cde9193f7ece`, model SM-N960N, Android 10, WebView Chrome/156.0.8078.47 from `/json/version`), leased (`restoreslow-1`, `restoreslow-2`), Wi-Fi off read back by `net-status` at start and end of every run, on USB power, screen on except the sleep arm, battery 100% throughout | runE2, runG, runI, runJ `result.md` |
| UI route | the installed APK has the legacy Backup & Files panel (Korean UI), button 로컬 백업 불러오기 (Load local backup), two confirm dialogs, then (for these fixtures) an older-backup warning and a time-estimate dialog, then the progress card (steps 내용 확인 (verify), 파일 복사 (Copy files), 백업 불러오기 (import)). There is no 'Restore from a backup file' row in this build. | runA, runD, runE2 `result.md` |
| File handed to the app | the guard's `file-chooser` verb over CDP, from `/sdcard/Android/data/io.github.yor42.risutanium/files/<name>`. `/sdcard/Download/...` failed three times with `NotReadableError` (4.4 GiB file in runB, 175 MiB file in runC), the known behaviour recorded in earlier findings. This is a page-side `File` over a path, not the system picker's `content://` source (see section 6 on why this matters). | runB, runC, runD `result.md` |
| Fixture | `.rtb` written by the repo's real `writeRtb` through the new harness: entries stored (method 0), one asset per name `a/<sha256 of the body>`, incompressible seeded bodies, sizes uniform 45,568 to 136,704 bytes (44.5 to 133.5 KiB, mean 91,136 B = 89.0 KiB), a real small store2 part (`buildSmall(1)`, one character), no key or connection data. The harness checks the result with `verifyRtb` (passed). Generation of the 451,832-entry file took a few minutes (file mtime 07:59, started about 07:56; not timed exactly). | `rtbAssetsFixture.harness.ts`; `gen450k.log` |
| Fixture hashes | 50k: `f96a2b79112a8e89a064bcafd69f73ff4b311c213c074a50d772bf9097b8aff0` (4,567,097,742 B); 451,832: `23af4eae04198a80376df631a1d1b188fd96564270290157b669071d14db5b46` (41,277,497,692 B); 100k: `0ce9f5a1ed896b872f3ed77b7cd0002e6ea7090318f2c80144f8f8448a709925` (9,135,717,439 B); the 2k probe: `633a6d3f8e41081bbce53f57422ee4754694acd41604fd7552a81e6a7f403684`. Device-side hash match for the `/sdcard/Download` pushes (the 50k and 2k copies, `fixture-push`); the app-files copies that were actually restored (50k, 451,832, 100k) were verified by size only (`ls -l`); size match (`ls -l`) for the 451,832 file (runE2) and the 100k file. | `sha*.txt`, runA/runC/runE2/runH |
| Sampling | one CDP read of the progress card's counter text (`NNN MiB / TOTAL MiB`) every 30 s with the PC epoch ms; battery temperature every 2 min; `thermalservice` status every 2 min; a lease renewal every 4 min. The expression is `runD\counter-expr.js`. | `runD`, `runF`, `runI` `series.csv` |
| File count from the counter | **derived, not observed**: the app cannot list its asset folder on a release build. files = MiB x 1,048,576 / 91,141 (the total 39,271.0 MiB of the plan over 451,832 entries). Entry order is central-directory order and sizes are pseudo-random, so the estimate is within a few percent. The counter counts bytes of archive entries **read** from the source and handed to the pipeline, which lead disk by at most the pipeline budget (about 39 MiB, READ in `rtbRestoreCopy.ts`, see section 3), negligible here. | mechanism report (section 3) |
| Thermal | battery temperature rose 30.9 C to 37.5 C in the first 1,800 s and reached 37.5 C by 1,800 s, then crept to 39.0 C at about 4,100 s and ended at 38.5 C (no further rate change while it rose); `thermalservice` status 0 in 53 of 54 reads, 1 once; the CPU zone value in that service's output was not parsed by the sampler. | `runF\temp.csv`, `thermal.csv` |

Disclosures. (a) The guard's file-chooser cap (2 counted failures per `--state` file) was used up in run A because the brief named the wrong target (the confirm buttons instead of the control that opens the chooser); the maintainer was asked (AskUserQuestion) and allowed a fresh `--state` file for one more attempt, then a one-file small probe, then one more fresh state file for the app-files route; runD's state file was reused by runE2 with zero counted failures. (b) One `lease-renew` with a mistyped token was refused with no effect. (c) The `/sdcard/Download` copies of the 50k and 2k fixtures were removed by exact name in run H, the app-files copies went with `pm clear`. (d) The fixtures on the PC were deleted after the runs; hashes are recorded above.

## 3. Mechanism: read-only trace of the `.rtb` restore copy path

Full trace in `%TEMP%\risu-b715\restoreslow\mech-report.md` (investigator, READ; one consequential claim re-checked by the doc-verifier in section 8). Result in brief.

- The `.rtb` restore is a page-driven JS pipeline, not the native `.bin` import. `copyAssets` (`src/ts/drive/rtbRestoreCopy.ts`) walks the plan sequentially, reads each entry from the page-side source with three `slice().arrayBuffer()` calls (30-byte header, name and extra, body), checks CRC-32 in JS, and hands the body to `RestoreAssetPipeline` (`src/ts/drive/assetBatchPipeline.ts`). The pipeline closes a batch at about 8 MiB or 256 entries and keeps at most 4 batches in flight (Android values in `backuplocal.ts`). Each batch goes over the bridge (`storage/tauriAssetBatch.ts`, staged binary frame or base64) to `put_assets_batch` (`src-tauri/src/asset_batch.rs`), which writes with up to 4 threads, each file as temp file, `write_all`, `sync_all`, `rename` in one flat `assets/` directory, plus one directory fsync per batch.
- **Nothing on this path does work proportional to the number of files already written** (READ): no per-file directory listing, existence check, persistence or manifest write, no linear entry search (assets are indexed by position), per-call directory state only. One-time costs scale with total entries: central-directory sorts at verify, the plan, and one sized listing of existing assets before the copy (which grows only on a resume).
- The per-file kernel calls (create, rename, fsync) happen in one directory that grows to about 450k entries. Earlier native-import measurements showed those calls growing with directory size on this phone (`Agents/Findings-2026-12-02-1154-copy-growth.md`; create 3.6 to 19.5 ms, rename 11.8 to 51.9 ms at 150k files) and that skipping the per-file `sync_all` cut the cost per file (`Findings-2026-12-04-1154-device-rows`). Those findings are about the native `.bin` import; nothing was timed per stage on the `.rtb` path.
- **No diagnostics for this path exist on the release APK.** `__risuImportPhases` is gated by a measure build and no `.rtb` restore code calls it even in one; `put_assets_batch` has no native timer in any build; the draft APK is built without measure flags (workflow file `android-release-apk.yml`). So per-stage attribution (create/sync/rename versus source reads versus CRC versus the bridge) would need new instrumentation, which this report does not add.

Candidate costs, the evidence for or against each, and what is not established:

| Candidate | Evidence | Verdict |
|---|---|---|
| Directory-size growth of create/rename/fsync in the flat `assets/` directory | READ: present on this path. MEASURED: a rate step of about 23% between about 147k and 185k files, flat after to 450k (section 4). On the earlier native path the same calls grew several-fold between 0 and 150k files. | A weak, bounded effect at most here. NOT established that it explains the step. The step has one observation only: the 50k and 100k runs never reached 140k files, so there is no second run to repeat it. Battery temperature reached 37.5 C at the step, but it kept rising to 39.0 C afterwards without any further rate change, which weakens (does not exclude) a purely thermal reading. |
| Thermal or CPU frequency limiting | MEASURED: battery temperature 30.9 to 37.5 C in 1,800 s; step in rate at about 1,700 to 2,300 s; `thermalservice` status 0 in 53 of 54 reads. | NOT established; the temperature reached its plateau near the step, then rose 1.5 C more with no rate change. |
| Source reads (3 Blob reads per file at offsets up to 41 GB) | READ: serial, no read-ahead. MEASURED: none per read. The measured source here was an app-files path, not the picker's `content://` URI. | NOT established either way for the Fold 7 route (section 6). |
| JS CRC, main-thread card updates, base64 bridge fallback | READ only. No timing. | NOT established. |
| Page not in front (screen off or app backgrounded) | MEASURED (section 5): the counter stops. | Established as a stall on the Note 9; its role in the Fold 7 observation is a hypothesis. |

## 4. Rate versus file count (Note 9 phone 1, page in front, screen on)

Counter series from `runD` (50k tier) and `runF` (451,832 tier), files derived as in section 2. The 451,832 run's counter started at 10.8 MiB at epoch ms 1797377294601 and the card was gone at 1797383683079 (6,388 s); the last counter value was 39,140.1 MiB of 39,271.0.

| Tier | Window (since the first sample) | Counter at window end | Files at window end (derived) | Rate in the window |
|---|---|---|---|---|
| 450k x 89 KiB | 0 to 570 s | 4,430 MiB | about 51,000 | 7.40 MiB/s |
| | 570 to 1,140 s | 8,653 MiB | about 99,600 | 7.41 MiB/s |
| | 1,140 to 1,710 s | 12,744 MiB | about 146,600 | 7.18 MiB/s |
| | 1,710 to 2,280 s | 16,040 MiB | about 184,600 | 5.78 MiB/s |
| | 2,280 to 2,850 s | 19,308 MiB | about 222,100 | 5.73 MiB/s |
| | 2,850 to 3,420 s | 22,552 MiB | about 259,500 | 5.69 MiB/s |
| | 3,420 to 3,991 s | 25,831 MiB | about 297,200 | 5.75 MiB/s |
| | 3,991 to 4,561 s | 29,130 MiB | about 335,200 | 5.79 MiB/s |
| | 4,561 to 5,131 s | 32,357 MiB | about 372,300 | 5.66 MiB/s |
| | 5,131 to 5,701 s | 35,582 MiB | about 409,400 | 5.65 MiB/s |
| | 5,701 to 6,271 s | 38,804 MiB | about 446,500 | 5.65 MiB/s |
| | whole run (6,331 s sampled) | 39,140 MiB | | mean 6.15 MiB/s |
| 50k x 89 KiB (`runD`) | whole copy phase, 4,200 MiB between the first (139.1) and last (4,339.1) sample, 570.9 s | 4,345.5 MiB total | about 50,000 | 7.36 MiB/s, no drop |

Time per phase. The card phases before and after Copy files were too short to time reliably with a 30 s poll: in the 451,832 run, from the file chooser call (epoch ms 1797377245628) to the first 'Copy files' counter (1797377294601) is 49 s and includes the save-first step, verify, the older-backup warning and the time-estimate dialog, both answered by the runner; the copy phase is 6,388 s; the import phase after it was not captured (the page reloaded; the card was gone by the next poll). **The app's time-estimate dialog said 'about 3.0 hours or more' for 451,832 files (it adds that the estimate is for a mid-range phone and may be faster or slower); the measured copy phase was 1 h 46 min. For the 50k tier the dialog said about 20 minutes or more and the copy phase took 9.5 minutes.**

Reading the table: there is one step down (7.4 to 5.7 MiB/s, -23%) at about 140k to 152k files (counter 12.2 to 13.3 GiB; 1,620 to 1,800 s) and no further fall over the next 265k files. A slow-down that grew with the number of files, as in the native `.bin` import measurements (a per-100 MiB time that grew five-fold), is not present on this path on this phone.

## 5. The stall when the page is not in front (100k tier)

Run I (`runI\series.csv`, `events.csv`): a 100,000-asset fixture (8,692.0 MiB to copy), the sampler at epoch ms 1797385065210 sending guard `input keyevent` calls at fixed offsets, the counter read every 30 s through CDP. The CDP read answered in every sample (no read error in any sample of the run), so the page's JS thread was alive.

| Offset (s) | Event | Counter during the window | Rate |
|---|---|---|---|
| 0 to 180 | screen on, app in front | 229 to 1,559 MiB | 7.39 MiB/s |
| 181 | `KEYCODE_SLEEP` (screen off) | **1,559.4 MiB at the sleep sample and 1,562.0 MiB at the next (+30 s), then flat until the wake** (the 30 s sampling cannot say how fast it stopped; at most 2.6 MiB were gained); 12 consecutive 30 s samples at 1,562.0 MiB (275 to 635 s) | about 0 |
| 601 | `KEYCODE_WAKEUP` | first sample after the wake read 1,917.6 MiB (+355.6 MiB in one 30 s gap, at least 11.9 MiB/s), then 2,357 MiB a minute later | burst, then 7.3 MiB/s |
| 780 | `KEYCODE_HOME` (app in background, screen on) | **3,224.6 MiB flat for 12 consecutive 30 s samples (875 to 1,235 s)** | 0.00 |
| 1,201 | `am start` of the main activity (app to front) | first sample after the foreground read 3,580.3 MiB (+355.7 MiB in one 30 s gap, at least 11.9 MiB/s), then 4,016 and 4,455 MiB | burst, then 7.3 MiB/s |
| 1,201 to 1,650 | app in front | 3,799 to 6,802 MiB | 7.15 MiB/s |

The sampler ended at 28 min; a following runner (runJ) saw the card continue from 7,383.8 MiB to 8,492.8 MiB at 7.04 MiB/s (7,431.1 to 8,492.8 MiB in 150.8 s) and then the home screen (restore complete, character 'Small 0').

The identical bursts. At the first sample after each resume the counter jumped by 355.6 MiB (1,562.0 to 1,917.6) and 355.7 MiB (3,224.6 to 3,580.3), the same amount to 0.1 MiB, in one 30 s gap (at least 11.9 MiB/s, above the steady 7.3). Both samples were read before the logged `WAKEUP` and `FRONT` event times, because the event time is logged after the guard call returns. This is unexplained; it suggests work (or a progress update) that was pending while the page was away, rather than a pipeline that simply restarts at its normal pace. It also means the stall is not evidence of a disk-bound steady state.

What this establishes. MEASURED, one phone, one build, one run: while the screen is off or the app is in the background, the 'Copy files' counter does not advance, and it advances at the normal rate within a minute of the page returning. It does not establish where the stall sits: the bytes counter is read-from-source progress, so the page's pipeline stopped reading; whether in-flight native writes finished (disk writes are not visible on a release build) was not observed. Candidates (READ, not tested): the restore's yield point (`createYieldBudget` in `src/ts/storage/saveYield.ts`, used by `copyAssets` without the `skip` hook that exists for a hidden Android page), WebView background throttling of message or timer tasks, a suspended bridge. The code comment in `saveYield.ts` already names a hidden Android page whose event loop the system may freeze mid-yield.

## 6. Comparison with the Fold 7 report, and what is not established

| Aspect | Fold 7 (maintainer report) | This run (Note 9) |
|---|---|---|
| Data | their real `.rtb`, 451,832 assets, 39,378.7 MiB, mean 89.2 KiB, 111 unit blocks, 9 side entries (46 MiB vector side file) | synthetic: 451,832 assets, 39,271.0 MiB, uniform 44.5 to 133.5 KiB, one character, no side entries |
| Rate | 0.2 to 0.4 MiB/s, 9,212 MiB after several hours | 7.4 MiB/s at 9.2 GiB, 5.65 MiB/s at the end |
| Entry method | unknown (compressed assets, if any, add main-thread inflate) | stored only |
| Source | the system picker (source type and folder not stated in the report; the file was in the maintainer's Downloads on the PC) | a path-based `File` from the app's own external files folder |
| Page state | overnight; screen state and foreground state not reported | screen on, app in front, USB power, except the run I arms |
| Phone | Fold 7 (daily phone, other apps, real profile) | Note 9, test profile only, 97 GiB free |
| Build | 0.1.1 per the report; not confirmed from the phone | draft 0.1.1 APK, hash above |

NOT established, and not resolvable from this phone: (1) whether the Fold 7's restore ran with the screen off or the app in the background for most of its hours (the report does not say; this is the one fact that would test section 5's hypothesis, and the maintainer can answer it from memory or by watching the counter once with the screen on); (2) whether the picker's `content://` source is slower per read than the path-based source used here (not measured; the guard cannot drive the system picker and its CDP route needs the app-files path, so only a hand pick on a Note 9 would test it); (3) whether real asset content (names, sizes, compression) changes anything; (4) the Fold 7's storage and thermal behaviour; (5) a per-stage attribution of the 23% step. None of the Fold 7's data was touched, copied or restored.

## 7. Device rows (MC-2713; written from the runs, not template-copied)

| Row | Claim | Result | Evidence |
|---|---|---|---|
| RS-1 | 50k x 89 KiB restore through the real UI route: rate flat | PASS (observation): 4,200 MiB between first and last sample in 570.9 s, 7.36 MiB/s (per-30 s rates 7.15 to 7.59), no drop; app home after | `runD\series.csv`, `phases.csv`, `result.md` |
| RS-2 | 451,832 x 89 KiB restore: rate versus file count | PASS (observation): table in section 4; completed, home screen after | `runF\series.csv`, runE2/runG `result.md` |
| RS-3 | 100k restore with screen-off and background arms | PASS (observation): counter flat while off or backgrounded, resumes at the first sample (burst of about 355 MiB) and then runs at 7.2 to 7.3 MiB/s | `runI\series.csv`, `events.csv`, runJ `result.md` |
| RS-4 | `/sdcard/Download` file-chooser read | observation: `NotReadableError` for 4.4 GiB and 175 MiB files; app-files path works | runB, runC, runD |
| RS-5 | start and end state of the phone | clean census at start (helper) and end (`end` helper, baseline absent for the first lease), Wi-Fi off at both ends, forward and reverses removed, fixtures removed, `needsReset` false | runE, runG, runJ `result.md` |

These are measurements, not acceptance gates; no row gates a merge. Single-run caveat for every row: n = 1 per tier, one phone, one build, one thermal history.

## 8. Independent check

Gate 2 by a fresh native Sonnet `doc-verifier` (report `%TEMP%isu-b715estoreslowg2-report.md`): 34 claims, 22 VERIFIED, 12 needing correction (5 WRONG, 4 OVERSTATED, 3 unsupported or incomplete). Every one was applied in this report: the 50k rate wording (4,200 MiB between first and last sample), the mean entry size (89.0 KiB, not 91.1), the MiB/GiB slips, the step location (about 140k to 152k files, not 147k to 185k), 22 to 21 minutes, the identical 355 MiB bursts after each resume (added and marked unexplained), the sampling-resolution wording for the stop (one 30 s sample), the runJ rate (7.04 MiB/s), the flat-sample span (6 of 7 minutes), the temperature plateau and its weaker bearing on a thermal reading, the size-only verification of the app-files pushes, and 6,388 s. Omissions the verifier named are now stated: the step has one observation only, and the 50k estimate dialog overestimated about 2x. Not checked by the verifier: the Fold 7 figures (maintainer-supplied), the harness source and the Android constants in `backuplocal.ts`; the maintainer approval of the fresh state files is stated by the runners, with the AskUserQuestion answers recorded in `Agents/mc/restoreslow.md`.

## 9. Proposed follow-up ticket (not filed)

Title: **Restore from a backup file keeps copying when the screen is off or the app is in the background (or tells the user it will not).**

Body: A 100k-asset `.rtb` restore on a Note 9 (draft 0.1.1 release build) copied at 7.4 MiB/s with the app in front and stopped completely (counter flat in every sample for 6 minutes of each 7-minute arm) after `KEYCODE_SLEEP` and again after `KEYCODE_HOME`, resuming within one 30 s sample of the page coming back (`Agents/Findings-2026-12-16-restore-slow-450k.md`, section 5). A 41 GB restore takes 1 h 46 min with the app in front on that phone, but the maintainer's Fold 7 restore ran for hours at 0.2 to 0.4 MiB/s. Acceptance: (1) decide with the maintainer whether the restore may run while backgrounded (a foreground service or wake lock for the duration, an Android notification with progress) or must instead say so up front (the time-estimate dialog says 'keep the app open', but a locked screen also stops it); (2) first, a reproducer: restore a 20k-asset `.rtb` with the screen off and show the byte counter and the on-disk file count (needs a debuggable build, whose `run-as` can count files) so the stall is located (page yield, WebView throttling or native writers) before any fix; (3) a regression row with the screen-off arm. Out of scope here: the native `.bin` import path, which has its own copy-phase findings. Ask the maintainer first whether the Fold 7 restore had the screen on and the app in front (one question, would confirm or refute the hypothesis without a build).

Second, smaller: add per-stage timing for `.rtb` restore copy to the MEASURE build (create, sync, rename, source read, CRC, bridge) so the 23% step and any future slowdown can be attributed; none exists today.

## 10. Reproduction

```
node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/rtbAssetsFixture.harness.ts
# env: RTB_GENERATE=1 RTB_ASSETS=<n> RTB_ASSET_BYTES=<min>[-<max>] RTB_OUT=<absolute dir outside the repo> RTB_SEED=<n>
```

Free disk is checked before writing (estimated bytes x 1.1). A 451,832-entry file is 38.4 GiB and wrote in a few minutes on the PC.
