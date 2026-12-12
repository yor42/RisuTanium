# #1709 stage handoff: S4 (store2 put-batch bridge-share measurement, MC-10207)

Date: 2026-12-12. Ticket: yor42/RisuTanium #1709 (parent #1696). Branch `claude/1709-s4`. This PR: "Refs #1709". S2a merged as PR #1725, S2b as PR #1746, S3 as PR #1797 (its handoff, device table and incidents are in that PR's version of this file). Next: S5, the binary store2 put batch (MC-10288).

## Completed in this PR

- Records only; no application code. S4 of plan-r2 ("S4 Store2 batch: measurement and sketch") is a measurement by an orchestrator scratch script, so nothing under `src` or `src-tauri` changes.
- `Agents/mc/1709.md`: MC-10287 (lane A's relay of the maintainer's ruling: CDP, including the file chooser and in-page File for synthetic imports, on every #1709 device run without a per-run ask) and MC-10288 (build the store2 batch as S5).
- This file.

## Measurement (DV-s4)

- Build: release APK with `-Measure -MeasureFeature` (VITE_RISU_MEASURE plus the Rust `measure` feature) from origin/main ce59f1d97, sha256 9167A4C5...BA7451536, verdict pass. The build tree held the gitignored generated Android files (`generated/` and `proguard-tauri.pro`) from the main checkout; `git status --short` and `git diff --ignore-cr-at-eol --stat` were empty after the copy and before the build; after the build `git status` shows only line-ending changes to `gen/android/app/src/main/AndroidManifest.xml` and `gen/android/gradlew`, and the ignore-CR diff stays empty.
- Device: Note 9 SM-N960N, serial 2ac80128013f7ece, lease r1709-n9i, synthetic data, reset helper start `ok` (device-tester report `device\s4-l1\result.md`) and end `"status": "ok"`, lease released (orchestrator run after the device-tester handed back), Wi-Fi off. Battery 29.2 C at start, 29.3 C at end. No incidents.
- Script (scratch, `%TEMP%\risu-b715\r1709\device\scripts\s4-body.js` and `run-s4.ps1`; result `device\s4-l1\ms\s4.json`). Per size, one uncounted warm-up, then per sample:
  - fresh ungated keys `store2/risu-1709-s4/<run>-<size>-<try>-<id>/u0..u7`, 8 units, one new directory per sample;
  - decoded frame bytes 1 MiB, 4 MiB or 8 MiB, each less 1 KiB;
  - `measure_put_reset`, `rafStart`;
  - encode with a verbatim copy of `bytesToBase64`, checked byte-equal to Node's base64 on 8 lengths;
  - `invoke('put_store2_units_b64', {body})`, then `rafStop` and `measure_put_status`.
- A sample counts only when `command.n == 1`, `batches.total == 1` and every unit answers `ok` and flushed. 15 of 15 counted; none discarded.
- Figure: lower-bound bridge share = (encode + round trip - command) / (encode + round trip). It is a lower bound because the Rust base64 decode runs inside `command.us`, so it is subtracted as command time rather than counted as bridge.

| Body | Share median (min-max) | Encode median | Round trip median | Command median | Bridge median (encode + round trip - command) | rAF max gap median (max) |
|---|---|---|---|---|---|---|
| 1 MiB | 0.82 (0.76-0.83) | 38.6 ms | 218.5 ms | 48.3 ms | 217.4 ms | 50.2 ms (100.3) |
| 4 MiB | 0.80 (0.79-0.81) | 84.7 ms | 623.5 ms | 143.9 ms | 546.9 ms | 150.4 ms (150.5) |
| 8 MiB | 0.81 (0.77-0.83) | 86.7 ms | 884.2 ms | 195.7 ms | 797.8 ms | 183.6 ms (183.9) |

- Reading (plan-r2, advisor NI4): above about a half means worth building. The page's own put batch is capped at 1 MiB of unit bytes (`PUT_UNITS_MAX_BYTES`), so the 1 MiB row is the operative one; the 4 and 8 MiB rows show the share holds at the transport cap.
- One Note 9 is a best-case floor for this hardware class, and the share is a ratio on one device. The numbers are soft (perf bars are soft targets).

## Decisions

- MC-10288: the maintainer chose "Build it as S5 (Recommended)" on this evidence.

## Tests

- No application code changed, so no unit tests or mutants. CI skips `Agents/**`; nothing CI-covered imports these files.

## Unresolved

- None for S4. The F follow-up (#1726) is unchanged.

## Instructions for S5 (binary store2 put batch)

1. Start from origin/main after this PR merges, in a new worktree and branch for S5 (one PR, "Refs #1709"; "Closes #1709" only if S5 is the last stage the maintainer wants).
2. It is Tier 2 with a critical contract (durability and commit order of store2 units, key and gated-key rules), so it gets a sizing packet, a `designer` plan from the plan-r2 S4 sketch plus this measurement, Gate 1 by `opus-reviewer`, and a `senior-advisor` challenge if the plan is expensive to reverse.
3. The sketch:
   - `store2_put_batch.rs` gains `prepare_batch_bytes` and `put_store2_units_core_bytes`; the base64 entry points decode, then call them.
   - New command `stage_commit_store2_units(id, length)`: take first, check length and cap, run the RealOps held routine.
   - `tauriStore2Batch.ts` routes through `commitStagedBatch` where the binary stage is usable; hidden saves stay base64.
   - Key and gated-key rules stay in `prepare_batch_bytes`, not generation-gated, as today.
   - About 6 files and 400 lines; rows R-T1/2/3.
4. Reuse S3's mechanics:
   - one frame of at most 8 MiB, committed by id and length;
   - the C-I3 resend rule (base64 only when no commit was sent, or on a `contract.faults` answer);
   - C-I6 slot release on every path;
   - C-I7 (the stage copy is unreachable before a resend).
   - The release-absence list gains the new command.
5. Device rows reuse the S3 harness (`%TEMP%\risu-b715\r1709\device\scripts`, `run-s3.ps1`, `run-s4.ps1`). MC-10287 covers CDP use. Re-measure with `s4-body.js`'s timing on the new route for the before/after figure.
