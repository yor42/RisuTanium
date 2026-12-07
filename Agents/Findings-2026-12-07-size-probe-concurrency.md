# Sizing the manual clean-up plan with 8 probes in flight (#1474, follow-up of #1459)

Date: 2026-12-07. Base: origin/main `667e7adc5`; code at `633060776` (measure APK built from exactly that commit, clean tree). Decisions: MC-8740, MC-8741 (`Agents/mc/1474.md`). Perf bars are soft (MC-7895); PC numbers would be best-case hardware.

## 1. Answer

Step 1 confirmed the cost and step 2 removed most of it. On a Note 9 with 10,000 synthetic assets, the old one-at-a-time size pass took a median 142.7 s (14.3 ms per file) and `sizeAssets` with 8 probes in flight took a median 7.55 s (0.75 ms per file): **18.9 times faster**, with the same byte total (40,911,706) in every call. At the plan's 49,826 candidates that is about 6.3 s instead of about 11.9 min for the sizing step, by linear scaling of these numbers (ESTIMATED, not run at 50k). A native sized listing is therefore not needed for this step.

## 2. Evidence

Run `1474-dev1`, Note 9 phone 2 (SM-N960N), signed MEASURE APK (test key, sha256 `D17425C3...CCCA4`; unsigned `4342C433...4EA8`), Wi-Fi off, 33.1 to 33.3 C, synthetic data only. Result file `%TEMP%\risu-b715\1474-dev\result.md`. Method: 10,000 scratch files `assets/risu1474-N` (2 to 6 KiB) written through the production `write_chunk` command from CDP, then `__risuSweepDryRun.sizeProbe('sequential' | 'sizeAssets')` alternating, one call at a time; scratch keys removed by exact key and read back absent.

| # | arm | names | ms | bytes |
|---|---|---|---|---|
| warm-up | sizeAssets | 10000 | 7264.9 | 40911706 |
| 1 | sequential | 10000 | 144987.1 | 40911706 |
| 2 | sizeAssets | 10000 | 7549.3 | 40911706 |
| 3 | sequential | 10000 | 142724.7 | 40911706 |
| 4 | sizeAssets | 10000 | 7574.8 | 40911706 |
| 5 | sequential | 10000 | 131726.7 | 40911706 |
| 6 | sizeAssets | 10000 | 7443.0 | 40911706 |

Medians: sequential 142,724.7 ms, `sizeAssets` 7,549.3 ms. The ring's `sweepSize` record agreed with the three timed `sizeAssets` calls (22,566.9 ms over 30,000 names; the step-1 timer row in a measure build).

## 3. Caveats

- The sequential per-file cost here (14.3 ms) is higher than the 5.3 to 5.6 ms the #1459 findings derived from the 12-04 build's plan time. Different build, different file count and a page driven over CDP; the ratio, not the absolute number, is the finding. The speedup (18.9x) exceeds the 3 to 5x estimate in #1459, so the native side (blocking pool) parallelises better than assumed; 8 was not tuned (4 to 16 untested).
- Not the manual plan itself: the row times the size pass over existing assets, not a full plan round over real orphans (aging real orphans takes about 2 h per size, `Agents/Findings-2026-12-03-phone-7-measure.md` section 3). The dry-run part of the plan (3 to 4 s) is unchanged.
- First attempt of the series was contaminated by a 90 s client timeout (sequential outlasts it) and rerun cleanly; the contaminated sizeAssets numbers (8.2 to 8.6 s) agree.
- **PC row not run**: a desktop Tauri row would add a best-case-hardware number only; the Android bridge is the cost being fixed. Owed if the maintainer wants it.
- 10,000 files, not 50,000. 50k scaling above is arithmetic.
- A cancel (Stop) now waits for at most 8 pending probes, each a bridge call; its latency is not measured.

## 4. What changed

`sumPerName` (`store2/sweep/assetSize.ts`) keeps 8 probes pending; sums after each settles; stop ends launching; a rejection gives `bytes: null` after pending probes settle. The measure build gets a `sweepSize` ring record and `__risuSweepDryRun.sizeProbe(arm)`. Delete, GC safety and the 24 h rule are untouched. Delete's 7 s per 1,000 files remains its own critical-contract ticket.
