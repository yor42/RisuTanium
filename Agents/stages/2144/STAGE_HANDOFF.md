# #2144 stage handoff: read-ahead for the picked-File `.rtb` restore copy (T3)

Closes #2144. Branch `claude/readahead2144`. Plan: `Agents/stages/2144/PLAN.md` (Gate 1 `[EDITORIAL]` in round 3 after two `[REJECT]` rounds). MC entries: `Agents/mc/2144.md` (MC-12450 to MC-12453).

**Change.** `RangeSource` gets an optional `windowed(ranges)`; `restoreRangeSourceOf` (new `src/ts/drive/rtb/readAheadSource.ts`) offers it only for an import source that declares a window (a picked File), as `rangeSourceFrom` over the existing `RangeBatchReader`. `openRestoreSource` uses it; `copyAssets` makes one windowed source per call over the copy plan's entry extents (`copyRanges`) and passes it to `writeSmall`/`writeLarge`. `readEntry`, `readLocal`, CRC-before-key and the stop classification are untouched; sealed and non-window sources read as before. Files: `rtb/rangeSource.ts`, `rtb/readAheadSource.ts`, `rtbSealedOpen.ts`, `rtbRestoreCopy.ts`, tests `tests/rtb/readAheadSource.test.ts`, `tests/rtbRestoreReadAhead.test.ts`, plan, MC file, this file.

**Tests.** 27 new tests; the plan's 18 existing and new files (662 tests) pass; `svelte-check` 0 errors (coder report, rerun by Gate 2 round 2). Mutants killed in a scratch copy outside the tree (node vitest.mjs, no pnpm; Monaco `_patch__` link and `.pnpm/lock.yaml` `patchedDependencies` checked intact afterwards): M1 (copy ignores the windowed source), M2 (reader cached across passes), M3 (window served outside its segment), M4 (offset +1), M5 (refetch condition), M9 (windowed without a declared window), M10a (extent end - 1), M10b (no sort), M12 (`#parts[0]`), M13 (part-length check dropped); the baseline run is green. Gate 2 also killed the `rtbSealedOpen.ts` revert (5 tests red, T1 among them) and two perf-only wiring mutants. T1 fails 180 > 12 with the wiring reverted.

**Gates.** Gate 1: three `opus-reviewer` rounds (reports in `%TEMP%\risu-b715\ra2144\gate1*.md`). Gate 2: `opus-reviewer`, round 1 `[REJECT]` (the `openRestoreSource` enablement was untested), round 2 `[EDITORIAL]` (one false comment, fixed; four "(guard)" labels whose counts fail on base, noted). Reports `gate2-report.md`, `gate2-r2-report.md`.

## Device rows (MC-2713; written from the runs)

Build: MEASURE APK (`VITE_RISU_MEASURE=1` plus Rust `measure`) built from merge head `4cd47b109` (code commit `07597678f` merged with `origin/main` `c79ca0dc9`), unsigned sha256 `8DD8E169CCFAAAE85AB13DF6A83607A6B445862F70A085D2FDCF6EBC6C2CE2DB`, installed signed with the test key (versionName 0.1.2). Phone: Note 9 phone 2 (`2ac80128013f7ece`, SM-N960N), USB power, screen on, Wi-Fi off read back at start and end of every run, synthetic fixtures (20,000 stored assets, mean 89 KiB, 1.83 GB), file location `/sdcard/Download`, system picker (`com.android.documentsui` PickActivity, `content://`), row chosen by text with the guard `pick --name`, n = 2. Raw evidence stays in `%TEMP%\risu-b715\ra2144\<run>\` (series.jsonl, results, screenshots).

| Row | Claim | Result | Evidence |
|---|---|---|---|
| RA-B1 | picker restore of fixture s2126 on the new build | PASS (observation): 20,000 entries in 55.7 s of copy (native elapsed), about 359 files/s, 1738.3 of 1738.3 MiB; page `sourceRead` 60,058 slices, 24.7 s total, 0.41 ms per slice (max 190 ms), 1.2 ms per file; `entry` 1.6 ms per file; `addWait` 18.9 s, `flightWait` 106 waits, 14.7 s | `ra2144-b1` |
| RA-B2 | the same with fixture s2128 | PASS (observation): about 170 s from first counter to done, about 118 files/s; snapshot at 19,498 entries: `sourceRead` 58,494 slices, 23.4 s, 0.40 ms per slice; `addWait` 130 s and `flightWait` 196 waits, 124 s: the write side limited this run (Rust `create` 55 ms and `rename` 68 ms per file summed over 4 threads, against 10.5 and 15 ms in B1); why B2's write side was slower is NOT ESTABLISHED (battery 28.4 to 29.9 C) | `ra2144-b2` |
| RA-end | fixtures removed by exact name, forward removed, helper end | PASS: both files deleted and confirmed absent, `end` exit 0, lease released, `needsReset` false, Wi-Fi off, 96.1 GB free | `ra2144-end` |

**Against the bar** (at least 47 files/s, at least 58 files/s, soft bars MC-7895): met in both runs (359 and 118 files/s, n = 2). Against the earlier arm B (9.4 to 9.5 files/s, 35.9 to 38.8 ms per slice, phone 1, `01ae0f6c1`): the per-slice source cost fell about 90 times (0.4 ms). The path arm (82 to 89 files/s, phone 1) was not rerun: the cross-phone, cross-build comparison is a caveat (MC-12452); both runs are above the path arm's rate, and the write side, not the source, set B2's speed. The file location (Downloads) is the same as in the A/B; other locations and providers are untested.

## Not covered / follow-ups

- Sealed picked files (MC-12451); arm A (path File) on the new build; a same-phone before-arm; the Fold 7 and a 41 GB file; offsets beyond 1.8 GB.
- T5 (estimate from an observed rate) still stands: the dialog said "about 10 minutes, or longer" and the copy took 1 to 3 minutes.
- `node_modules` in the main checkout is behind this branch's `pnpm-lock.yaml` (vite 8.3.5 against 8.3.7 in the lock): a lane A install is due; tests ran on the main checkout's modules without trouble.
- Incidents: a runner started the B2 sampler with a hidden `Start-Process` instead of the background flag (it stopped on its own); my own lease-renew waiter for the build lease was a hidden process (stopped by pid); some wrapper calls exited 2 with nothing sent.
