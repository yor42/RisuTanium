# #1709 stage handoff: S5 (binary store2 put batch through the native stage)

Branch `claude/1709-s5`, PR "Refs #1709". Code commit 3f7c618d2 (rebased from 2656e6ecf, the commit the device APKs were built from; the rebase onto d6e284a8a brought only `blockFrame.ts`, a crc32 test and `pnpm-lock.yaml`, none of which S5 touches). Records commit 6c063b08f (MC-10289).

## Completed in this PR

- Where the binary stage is usable, an Android store2 put batch goes to the native stage as one frame (exactly the `encodeStore2PutFrames` bytes) and commits with the new Tauri command `stage_commit_store2_units {id, length}`.
  - The command takes the staged frame first, then runs `prepare_batch_bytes` and `put_store2_units_core_bytes`: the same key rules and the same held/kick write routine as `put_store2_units_b64`. The base64 entry points now decode, then call the same two functions, so final files and replies are identical (MC-350).
  - No size floor (MC-10289). Hidden saves stay base64.
- The S3 staged-commit helper moved to `src/ts/storage/stagedBatch.ts` and serves both batch routes. The C-I3 resend rule and the C-I6/C-I7 slot rules are unchanged.
- `native_measure.rs` gains `put_batch_routine_bytes` and `run_put_batch_rows`; `measure_bakeoff.rs` is untouched.
- `release-absence` names the new command.

## Gates

- Gate 1: designer plan, `opus-reviewer`. Rounds 1 and 2 were substantive REJECTs on test design (G1S5-1 named release-absence assertion, G1S5-2 MC-350 byte test, G1S5-10 the S5-2b fixture planting a key mid-batch). Round 3 was [EDITORIAL].
- Gate 2: `opus-reviewer` [EDITORIAL], findings G2S5-1..5, all fixed in the code commit.

## Tests

- `cargo test --lib`: 961 pass; `--features measure`: 998 pass.
- S5-R1 reproducer: red on 848fa83ee ("expected 0 put_store2_units_b64 invokes, got 1"), green after.
- Mutants: 26 of 26 killed, plus TM7 after remediation.
- Pre-push on the rebased head: vitest 682 files, 16120 pass, 73 skipped (store2, drive, android, the touched tests and release-absence); svelte-check 0 errors.
- S5-2b's RealOps leg runs on Linux only: its result is the PR CI run.

## Device rows (Note 9 SM-N960, serial 29f3cde9193f7ece, lease r1709-n9j, synthetic data, CDP per MC-10287)

Builds from 2656e6ecf, one lock (Cargo.lock sha256 785D1B4A...):
- RS (`-Kind release -Measure -MeasureFeature`): APK sha256 EBA8DBB4...
- PR (`-Kind release`): APK sha256 05EC8EEF...

| Row | Build | Result |
|---|---|---|
| DV-s5-0 | both | PASS. `release-absence --expect measure` OK on RS and `--expect release` OK on PR; `stage_commit_store2_units` is present in both. `llvm-readelf --dyn-syms`: the only undefined import is `dlsym`, with no `sync_file_range`. |
| R-T1 | RS | PASS, 3 of 3. Each frame of 1048944 bytes was acked 0, then held in `beforeCommit` and killed. After the restart no unit key of the batch exists and the native stage is empty. |
| R-T2 | RS | PASS, 3 of 3. Held in `onCommitAnswered` and killed: all 8 units are byte-exact after the restart. |
| R-T3 | RS | PASS, 3 of 3. Held, reloaded, then `commitStore2Batch(oldId, length)` rejects with exactly "no staged chunk for this write id and offset". No key; same pid. |
| DV-s5m (soft) | RS | PASS. Staged is faster than base64 at every size. Median page wall, staged against base64: 64 KiB 21.9 vs 67 ms; 256 KiB 39.9 vs 76.5 ms; 1 MiB + 1 KiB 76.7 vs 254.8 ms; 4 MiB - 1 KiB 166.5 vs 670.4 ms; 8 MiB - 1 KiB 164.2 vs 962.6 ms. rAF max gap at 8 MiB: 33 vs 184 ms. No size is slower, so nothing goes to the maintainer under MC-10289. |
| DV-s5h | RS | PASS. Hidden page, CDP-issued batch: 0 frames, the `staged` stat unchanged, 1 base64 call, all outcomes ok, units exact. The "UI bulk save requested by the hide" half is NOT RUN (the runner cannot produce one). |
| DV-s5u | PR | PASS. A UI restore of a small synthetic backup (44.7 MB, in-page File, Settings route after the Welcome screen's own "skip setup") posted 5 store2 frames, all acked 0. After a force-stop and restart, 226 of 226 units are sha256-exact. Commits are NOT OBSERVED, because `invoke` cannot be wrapped on the release page; the exact data after the restart stands for them. |
| DV-s5d (diagnostic) | PR | Store2 frame lengths in that restore: under 64 KiB 1, 64-256 KiB 1, 256 KiB-1 MiB 3. Base64 batches NOT OBSERVED (same reason). The RS-side restore capture was not rerun. |

Notes:
- **Temp-file bar.** The "no `risu-write-*.tmp`" check in R-T1 cannot discriminate. Store2 batch temps take a random name, so the page's name probe always reads absent. Separately, `store2` is in `STARTUP_SWEEP_DIRECTORIES` and the boot sweep removes temps older than 2 s, so any leftover is gone after the restart by design. In R-T1 the kill also precedes the commit, so no temp is written at all.
- **Harness defects, not app evidence.** The first runs of the safety rows (part a), DV-s5d on RS (part b) and DV-s5u (part c) failed on harness defects: unit entries built as `{data}` instead of `{bytes}`, a Welcome screen with no settings opener, and status text polluting a PowerShell return value. Each was fixed and the rows were rerun; the results above are the reruns.
- **Unexplained.** Between parts b and c the Welcome screen's selected language moved from Korean to Chinese. The phone held synthetic data only; nothing in the rows depends on it.
- Reset `end` is ok and the lease is released.

## Decisions

- MC-10289: no size floor; every usable Android store2 put batch is staged.
- 2026-12-12, maintainer, by AskUserQuestion: the S5 PR uses "Refs #1709"; next comes a short S6 audit ("Refs + short S6 audit (Recommended)"). The MC id is pending, because block 10280..10289 is used up and lane A is asked for a new one.

## Unresolved

- The F follow-up (#1726) is unchanged.
- The DV-s5h UI-save half is NOT RUN; see the table.

## Instructions for S6 (audit of the remaining #1696 candidates)

1. Start from origin/main after this PR merges, in a new worktree and branch. One PR: "Closes #1709" if every candidate is covered or has its own issue.
2. Read-only audit, Tier 1. For each of export staging, ChroMemory and LTM writes, plugin `saveAsset` and backup page writes, trace the Android write path from the page and name the command it reaches. It either already goes through a staged route (S2 `write_chunk` staging, S3 asset batch, S5 store2 batch) or stays on base64.
3. Each candidate still on base64 becomes its own follow-up issue, with the measured S4/S5 figures as the reason. Ask the maintainer before filing issues if the count is large.
4. The S5 scratch harness stays at `%TEMP%\risu-b715\r1709\device\scripts`: `run-s5.ps1`, `README-s5.md`, `s5-*`, `preludes5.js`, `verdict-s5.mjs`, `cdp-s5cap.mjs`.