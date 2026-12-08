# Findings 2026-12-08: batched store2 puts against per-unit puts, Note 9 import commit (#1545 Step 1 device row)

`Refs #1545`. Step 1 (PR #1592: `put_store2_units_b64`, 64 units or 1 MiB per call, per-file and directory fsync kept) shipped without a device run; this is that run. Measurement only, no code change. Raw numbers: six device-runner sessions, result files `%TEMP%\risu-b715\1545-device\run1b`, `run2` to `run6` (`result.md`, `ring-poll.jsonl`, `adb-commands.log`, thermal readings, screenshots), cleanup in `run7`. Run 1 (`run1\result.md`) stopped at the new first-run wizard before any import and is superseded by run 1b. Soft numbers only (MC-7895): no acceptance verdict is given here.

## What was measured

| Item | Value |
|---|---|
| Source | `origin/main` at `8ababbf11`, clean scratch worktree (the release build record says `dirty: true`; `git status` showed only CRLF-only changes on `AndroidManifest.xml` and `gradlew`; `git diff --ignore-cr-at-eol --stat` empty), generated Android files copied in, no source copied |
| Build | `build-apk.ps1 -Kind release -Measure -MeasureFeature`, unsigned sha256 `9CF0B418BECCB96B6050561A0967DE751F4B3E72EE8655E0853839161BA3573C`, test-key signed by `sign-install.ps1` |
| Phone | Samsung Note 9 SM-N960N, **phone 1** (`29f3cde9193f7ece`), Wi-Fi off (`net-status`), own ports 6270 and 6271 |
| Fixture | `m2-mix18k.bin`, 1,331,537,701 B, 18,101 entries, synthetic (sha256 `98B1FE45...835367`) |
| Arms | knob `risu-measure-store2-put-batch`: `off` (per-unit puts) against removed (batched puts); page reloaded after setting it and the key read back after the reload; `risu-measure-import` = `on` in both |
| Order | OFF, ON, OFF, ON, OFF, ON (run 1b to run 6), each after `pm clear` |
| Import path | the first-run wizard's "백업 복원" (restore backup), step 1 of 7, which runs the Settings restore flow (`restoreFromBinFileAtFirstRun`); the single onboarding notice of the #1489 recipe no longer exists |
| Thermal | screen off and cooling until battery at most 34.0 C and the CPU zone at most 36.0 C (thermalservice) before each import; see Limits for the readings |

## Binding checks

| Check | Result |
|---|---|
| The import commits | All six runs ended on the home screen with `Characters (485)` / `485 characters` after the page reload. The ring is destroyed by that reload, so `final write end` and `import committed` were never seen by the poller in any run (run 6 lost even `tail units done`); the commit is evidenced by the reloaded home screen, as in #1489 |
| The unit count matches | Streamed build 9,887 puts, 147,062,144 B in every run, both arms. Cumulative after the tail: native 10,234 puts in both arms (OFF: page 10,234 puts; ON: 208 batch calls with 10,233 units plus the manifest put alone = 10,234). Same as the #1489 count |
| A file sync and a directory sync for every unit | The native put status counts `sync` and `dirSync` stage time per unit, not a sync count. ON arm, streamed build, 9,887 native puts: file `sync` 39,141 / 38,795 / 43,570 ms and `dirSync` 25,222 / 25,255 / 27,859 ms, i.e. 3.96 / 3.92 / 4.41 and 2.55 / 2.55 / 2.82 ms per put, in line with the OFF arm (4.31 and 2.39 ms per put). Both stages are nonzero and per-unit-sized in every ON run; an exact fsync call count is not exposed by this build (a skipped sync on some units cannot be excluded by timing alone, only made unlikely by the per-put magnitude) |

## Soft numbers (MC-7895): "ms inside the uploader", streamed build, 9,887 puts

| Run | Arm | Build total, ms | Inside the uploader, ms | Per put, ms |
|---|---|---|---|---|
| 1b | OFF | 263,055 | 228,671 | 23.13 |
| 3 | OFF | 262,029 | 228,342 | 23.09 |
| 5 | OFF | 264,273 | 229,737 | 23.24 |
| 2 | ON | 119,045 | 88,352 | 8.94 |
| 4 | ON | 119,587 | 88,398 | 8.94 |
| 6 | ON | 133,135 | 98,134 | 9.93 |

OFF: mean 228,917 ms, spread 1,395 ms (n=3). ON: mean 91,628 ms, spread 9,782 ms (n=3; run 6 started at battery 34.0 C, runs 2 and 4 at 32.5 and 33.7 C). ON is about 2.5 times faster inside the uploader than OFF on the same build and phone (ratio of means 0.40). The #1489 baseline was 164,403 ms (run 1) and 169,338 ms (run 2) on this phone with a pre-Step-1 build; the OFF arm here, which should be the same per-unit path, took 228 to 230 ms. That difference is **not explained** by this run (candidates: the changed entry flow, thermal state, the extra uploader queue on the OFF path, system state). Compare arms with each other, not with 164,403.

Batch split, ON arm (streamed build, 157 calls, 9,887 units, about 63 per call):

| Run | Encode, ms | Invoke, ms | Native `cmd`, ms | Native `wall`, ms |
|---|---|---|---|---|
| 2 | 965.6 | 86,560.2 | 76,249.5 | 73,548.7 |
| 4 | 1,028.2 | 86,508.0 | 76,071.4 | 73,275.1 |
| 6 | 1,005.4 | 96,287.4 | 85,250.7 | 82,114.8 |

Batch encode is about 1.0 s of 88 s (1.1 %). Invoke minus native `cmd` is about 10 s per run (about 1.1 ms per put). Native `cmd` is the larger part and is the fsync-dominated one: per put, `sync` 3.96, `dirSync` 2.55, the rest 0.9 to 1.4 ms (decode is 0.0 on this path; the batch decodes outside the stage timer). The #1489 expectation of 7.5 to 8.5 ms per put was not met in any run (8.94, 8.94 and 9.93 ms); per MC-7895 these are soft targets.

Tail (346 units plus the manifest), runs where it was seen: ON 6,451 ms (run 2), 6,818 ms (run 4); OFF 14,546 ms (run 1b), 12,705 ms (run 3), 13,773 ms (run 5).

## Limits

- Three runs per arm, one phone, one fixture, fixed alternate order. No run-order or thermal-order control beyond the gate. Absolute times are those of a measurement build on the hardware floor.
- Thermal gate was met by reading at the start of every import; the start readings were battery 30.4 to 34.0 C, CPU 30.3 to 35.6 C, and the end readings (battery 32.4 to 34.9 C, CPU 36.1 to 39.0 C) went above the CPU cap during every run, as in #1489. Runs 4, 5 and 6 began warmer (battery 33.7 to 34.0 C) than runs 1b, 2 and 3.
- The new first-run wizard is the entry path; the pre-commit stages therefore are not comparable with #1489's and are not reported.
- The fsync check is by stage time, not by call count (see above).
- `final write end` and `import committed` are not observed (reload destroys the ring); `tail units done` is missing in run 6 and `tail` figures for it are absent.
- Run 2's poller died with its shell and missed ring records up to t 51,644 ms (before the commit); run 1b used a hidden `Start-Process` for its poller, against the checklist (the run was kept; the poller had no effect on the device). Run 4's mid-import battery sample landed late in the commit.

## End state

The fixture was removed by exact name (run 8, `-AllowLarge` named in the brief after run 7 hit the data ceiling), `pm clear` ran, Wi-Fi was off and both `forward --list` and `reverse --list` empty at the end. The helper `end` stopped (exit 3, no start baseline in its run folder because the grant's `start` ran in run 1) and the lease was released without `--clean`, so phone 1 shows `needsReset` for the next holder. The measurement APK (`9CF0B418...573C`, test key) is still installed on phone 1, data cleared; it was not uninstalled because no brief form allows it. The `android-build` lease and heavy slot A were released after the builds.

## Release absence

- Rust: a normal `build-apk.ps1 -Kind release` at `8ababbf11` (unsigned sha256 `317036CF6CC3633B20E12DEDEC4635B9DFB518AF370DA8A2AFAC108EB121E06E`) has a `lib/arm64-v8a/libalib.so` containing none of `put_status`, `dirSync`, `windowsClosed`, `risu-measure-tmp` (0 hits each); `write_chunk` and `put_store2_units_b64` are present (controls, 2 each). The measurement APK's `.so` contains all four measure strings.
- Page: the release `dist` contains none of `put split`, `measure_put_status`, `measure_put_reset` or `risu-measure-store2-put-batch`; the measurement `dist` contains `put split` and `risu-measure-store2-put-batch` (in `owner` and `tauriStore2Batch` chunks). `write_chunk` is present in the release `dist` (control).

## Not run

- Step 2 and Step 3 variants (batched directory fsync, `syncfs`) do not exist yet; nothing here measures them.
- Phone 2, the Tab S9, the desktop build, a crash-replay run on the device, and a `.rtb` restore were not run.
- The Step 2/3 decision goes to the maintainer after these numbers (stage handoff).
