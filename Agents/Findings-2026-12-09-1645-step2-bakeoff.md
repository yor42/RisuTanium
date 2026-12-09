# Findings 2026-12-09: Step 2 on the device and the Step 3 bake-off (#1545 T2 device rows A6 and A7)

`Refs #1545`, ticket #1645. Measurement only; the code is the PR's. Raw files: `%TEMP%\risu-b715\1645-t2\dev\` (`setup`, `r1` to `r6`, `bake`: `result.md`, `put-status.json`, `bakeoff-*.json`, `ring-poll.jsonl`, `thermal-*.txt`, `adb-commands.log`).

## What was measured

| Item | Value |
|---|---|
| Source | `claude/1645-t2` at `d9533187c`, isolated detached worktree, node_modules junction, generated Android files copied from another checkout (no source copied). `git status` showed only the CRLF-only `AndroidManifest.xml` and `gradlew` entries; `git diff --ignore-cr-at-eol --stat` was empty |
| Measure build | `build-apk.ps1 -Kind release -Measure -MeasureFeature`, unsigned sha256 `7B785135B166CE0DD7261DC31D5C4198F8596401454D0F18C55D05632AD719D6`, test-key signed by `sign-install.ps1` |
| Release build | `build-apk.ps1 -Kind release`, unsigned sha256 `A192E5E6BFB1B62EEFBA25B4361779AFB057E6B5252C8B77014B010B7EDE26B0` |
| Phone | Samsung Note 9 SM-N960N, phone 1, Wi-Fi off, own ports 6270 and 6271. `/data` mount line: `/dev/block/dm-3 /data ext4 rw,seclabel,nosuid,nodev,noatime,journal_checksum,noauto_da_alloc,resgid=5678,i_version 0 0`. `uname -r` was not recorded: `shell uname` is not in the guard's allowlist and the bake-off reply's `kernel` field was null; MC-9760 states 4.9 for this model |
| Fixture | `m2-mix18k.bin`, 1,331,537,701 B, 18,101 entries, synthetic (sha256 `98B1FE45...835367`) |

## Release absence (A: MC-9933)

`node Agents/Tools/device/release-absence.mjs <libalib.so> --expect release` on the release APK's `lib/arm64-v8a/libalib.so`: OK, every marker at 0 hits (`put_status`, `dirSync`, `windowsClosed`, `risu-measure-tmp`, the six `risu-bakeoff-arm-*` markers, `risu-measure-put-step1`, `measure_bakeoff_run`, `measure_put_step1`), controls `write_chunk` (55) and `put_store2_units_b64` (23) present. `--expect measure` on the measure APK: OK, every marker present. So P and S exist in no shipping binary.

## A6: Step 2 on the device (import, alternating, n=3)

Toggle: `measure_put_step1` over CDP after `pm clear`, boot and reload (native state, resets at process restart); read back before the picker and after the import. Page knob left removed (batched puts) in both arms. Order STEP1, STEP2, STEP1, STEP2, STEP1, STEP2 (runs 1 to 6), each after `pm clear`, the thermal gate (battery at most 34.0 C and CPU zone at most 36.0 C) met at the start of every run (start batteries 30.6 to 34.4 C; run 6 started at 34.4 C and cooled to 34.0 C first).

Call counts, native `put_status()["batches"]` rows (last 200 of 208 batch calls, 9,728 units each run):

| Arm | Runs | File syncs | Directory syncs | Renames |
|---|---|---|---|---|
| STEP1 | 1, 3, 5 | 9,728 | 9,728 | 9,728 |
| STEP2 | 2, 4, 6 | 9,728 | 200 | 9,728 |

One file sync per unit in both arms, one directory sync per batch for Step 2 against one per unit for Step 1. The streamed build put 9,887 units, 147,062,144 B in every run, and every run ended on the home screen with 485 characters.

Soft numbers (MC-7895), "ms inside the uploader", streamed build, 9,887 puts:

| Run | Arm | Build total, ms | Inside the uploader, ms | Per put, ms | Native batch wall per unit, ms |
|---|---|---|---|---|---|
| 1 | STEP1 | 136,534 | 96,931 | 9.80 | 8.38 |
| 3 | STEP1 | 117,314 | 86,085 | 8.71 | 7.48 |
| 5 | STEP1 | 138,083 | 98,170 | 9.93 | 8.50 |
| 2 | STEP2 | 93,777 | 62,971 | 6.37 | 5.17 |
| 4 | STEP2 | 92,980 | 62,445 | 6.32 | 5.13 |
| 6 | STEP2 | 94,216 | 63,435 | 6.42 | 5.20 |

STEP1 mean 93,729 ms (spread 12,085 ms), STEP2 mean 62,950 ms (spread 990 ms). Step 2 saves about 30.8 s over 9,887 puts, **3.1 ms per put** by the uploader figure and 3.1 to 3.3 ms per unit by the native batch wall. The plan predicted 2.2 to 2.5 ms; the soft bar is exceeded (higher saving). Median batch wall: STEP1 462 to 526 ms, STEP2 310 to 317 ms; longest 559 to 610 ms and 380 to 385 ms.

## A7: bake-off (synthetic, scratch directory under the app data directory on `/data`)

150 batches of 64 units of 15,360 B per arm (9,600 units), one `measure_bakeoff_run` call per arm, each after the thermal gate. Per-unit figure is the whole arm divided by 9,600 units. Call counts from the native counters:

| # | Arm | Loaded | Per put, ms | Median batch, ms | p95, ms | Longest batch, ms | File syncs | Dir syncs | Kicks | `syncfs` |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | step1 | no | 8.66 | 630 | 689 | 719 | 9,600 | 9,600 | 0 | 0 |
| 2 | step2 | no | 3.91 | 236 | 415 | 445 | 9,600 | 150 | 0 | 0 |
| 9 | step2 (second pass) | no | 6.73 | 439 | 474 | 487 | 9,600 | 150 | 0 | 0 |
| 3 | H | no | 0.72 | 44.5 | 62 | 81 | 9,600 | 150 | 9,600 | 0 |
| 10 | H (second pass) | no | 0.71 | 44.5 | 56 | 86 | 9,600 | 150 | 9,600 | 0 |
| 4 | Hc | no | 0.45 | 27.7 | 38 | 62 | 9,600 | 150 | 9,600 | 0 |
| 11 | Hc (second pass) | no | 0.46 | 28.2 | 36 | 57 | 9,600 | 150 | 9,600 | 0 |
| 5 | P | no | 0.57 | 36.8 | 45 | 62 | 0 | 150 | 0 | 150 |
| 6 | S | no | 0.62 | 38.0 | 56 | 66 | 0 | 150 | 0 | 150 |
| 7 | P | **yes** | 0.72 | 36.8 | 59 | **501** | 0 | 150 | 0 | 150 |
| 8 | S | **yes** | 0.71 | 37.4 | 55 | **628** | 0 | 150 | 0 | 150 |

S also made 9,600 per-file error reads (`waits`). The kick (`sync_file_range`) resolved in H and Hc with no ENOSYS or EPERM. The loaded arm ran P or S while a background thread wrote a large unrelated file.

## A8 inputs (T3 decides; soft, MC-7895)

- W is Hc: faster than H in both passes (0.45 against 0.71 ms per put). Hc and H are not within noise of each other (a 17 ms median batch gap); both are checked per file (9,600 file syncs, 9,600 kicks).
- W against Step 2: 3.4 to 6.3 ms per put saved in this bake-off (Hc 0.45 against Step 2 3.91 and 6.73). The two Step 2 passes differ by 2.8 ms per put on the same scratch tree, so the margin is large against noise whatever the pass. This is well over the rule's 1 ms.
- S's margin over Hc is 0.17 ms per put idle (0.62 against 0.45) and 0.26 loaded (0.71 against 0.45): **below 1 ms, so by the A8 rule the maintainer is not asked about an S design ticket.** P and S are ceilings and ship nowhere.
- Loaded longest batch: P 501 ms and S 628 ms, against 57 to 86 ms for H and Hc idle. H and Hc were not run loaded (the spec loads P or S only), so the comparison under load is open.

## Limits

- One phone, one fixture, three runs per import arm, fixed alternate order; the thermal gate was met at each start, the CPU zone went above 36.0 C at the end of imports (36.7 to 38.3 C), as in the earlier #1545 runs.
- The bake-off is synthetic units in a fresh scratch tree, not an import; its absolute per-put times are far below the import's native 5.1 ms per unit under Step 2. The H and Hc gain comes from the writeback kick overlapping the per-file fsync, which the import may not reproduce. T3 should treat the ratio as a lower bound on uncertainty and confirm the winner on the real import before shipping.
- The ring's last records (`final write end`, `import committed`) were lost to the reload in every run, as in #1545; the commit is evidenced by the 485 characters on the reloaded home screen.
- Three bake-off arms ran twice (Step 2, H, Hc); the others once.
- `uname -r` not recorded (see the table); the kernel is taken as 4.9 from MC-9760.
- The device-runner for the bake-off briefly used a forbidden `Start-Process` for a lease renewer (killed at once, its own PID) and left a renewer loop running, which was stopped from the session; no device effect.
- A foreign forward `tcp:6280` to another WebView existed on the phone before and after every run; it was not used.

## End state

The phone lease was released without `--clean`: the end helper found no start baseline in the folder it was pointed at (the start baseline is under `setup`), so phone 1 stays `needsReset` for the next holder, with the measure APK installed and the fixture on `/sdcard/Download`. The bake-off scratch tree is removed by its Drop guard; a kill mid-run would leave `<app_data>/risu-bakeoff` (cleared by the next `pm clear`).
