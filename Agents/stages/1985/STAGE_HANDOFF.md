# Stage handoff: #1985 native .rtb asset route (session rtbnative)

Branch `claude/rtbnative`, worktree `.claude/worktrees/rtbnative`, base origin/main a0e32c832. MC block 11510-11519: MC-11510 to MC-11517 used, in Agents/mc/rtbnative.md.

## Status (2026-12-13)

- Measurement done (rtbn-dev1; Note 9 29f3): unchanged 44.3 and 44.4 s; no assets 23.4 and 24.2 s; no transport 27.8 and 27.0 s; both 21.0 and 20.4 s.
- Maintainer decisions:
  - MC-11510: build, sealed too.
  - MC-11511: the payload key goes to Rust once per export and lives in a stateful native job.
  - MC-11512: Android and desktop.
  - MC-11513: reload or kill keeps today's partial-file outcome.
  - MC-11514: ship whatever is measurably faster, per platform and mode.
- MC-11515: orchestrator rulings on the remaining grilling items.
- Plan v1 (scratch plan-v1.md, sha256 4333AAFF..., stateless per-batch command) is superseded on the key and desktop points.
- Plan v2 is done: %TEMP%\risu-rtbnative\plan-v2.md, sha256 A6BA0EED.... A stateful rtb_native.rs job owns the output file. The page sends non-asset bytes with put, and Rust copies the assets and seals every byte. The key is handed over in prepareSeal. The per-platform and per-mode route table ships all-off until the S4 rows. MC-11516 settles the key timing, best-effort zeroing and no idle timeout.
- Gate 1 round 1 (rtbn-g1a, opus-reviewer): [REJECT], verdict %TEMP%\risu-rtbnative\g1-v2-verdict.md, sha256 A5DDE076.... It has six substantive fix-in-this-PR findings: F1 unbounded boot and cancel wait behind the slot lock; F2 X1/R9 fixture missing the suffix and the descriptor form, and not in the rust-check paths; F3 per-entry versionNeeded at >= 0xFFFFFFFF (orchestrator verified zip64Format.ts); F4 zeroing probe and volatile wipe; F5 guard mutant and dangling-link wording; F6 exportBusy and busy at the plain opener (orchestrator verified native_export.rs). Editorials E1-E6. No product questions. Reject streak 1.
- Plan v3 is done: %TEMP%\risu-rtbnative\plan-v3.md, sha256 8B20AF1B.... It addresses F1-F6 and E1-E6: a stop epoch with try_lock, a committed cross-language fixture in the rust-check paths, the per-entry versionNeeded with 4 GiB boundary tests, a cfg(test) zeroing probe in Drop, exportBusy and busy refused always, and the reopen size returned from finish.
- Gate 1 round 2 (rtbn-g1b): [REJECT], verdict %TEMP%\risu-rtbnative\g1-v3-verdict.md, sha256 2AF00CAC.... Round 1 is closed except F1, which is PARTLY. N1: a stop during the last write slice is lost and a sealed job keeps its key past a reload. N2: Tauri .rtb export has no user Cancel (verified at src/ts/drive/exportShell.ts), so the cancel rows have no user path. N3-N7 are editorial. Reject streak 2: the mechanism was reconsidered (the reviewer saw no rewrite needed), and the product simplification was offered to the maintainer and declined (MC-11517: parked disposer).
- Plan v4 is done: %TEMP%\risu-rtbnative\plan-v4.md, sha256 7CF4B13A.... It adds the coalesced parked waiter with a post-unlock re-check, reload-only stop rows, the boot call before loadedStore.set, local-form change parity, and the W1/R7/D6b tightening.
- Gate 1 round 3 (rtbn-g1c): [EDITORIAL] - Gate 1 passed on plan v4. Verdict %TEMP%\risu-rtbnative\g1-v4-verdict.md, sha256 C3AFE55B.... N1-N7 are closed. Implementation checklist (must be carried into S2/S3):
  - V1: the waiter guard clears `parked` only on an unwind before step 4; catch_unwind wraps only the step 3 drop, then steps 4-5 run; extend R12f with a coalesced abort on J2 during a panicking drop.
  - V2: the key is wiped before the output's close and reopen (Job declares KeyBytes/SealKey before the output, or an explicit Drop takes the key first), plus a W-row; tokens come from random_token(). Known limitation: a hung reopen in the waiter defers later stops.
  - V3: R12d run 2 drives `finish` on stopped J1 and expects {cancelled}; keep the `put` leg.
  - V4: I5 is narrowed to the page's per-entry read; the page's batch read would include the bytes it read (known limitation).
  - V5: D6b requires the pulled partial's length to lie strictly inside the large entry's range and names the baseline boot count; P4 runs in separate fresh profiles, one at a time.
- Overlap check (2026-12-13, later): claude/storesave changes only src/ts/storage/** (dbChangeEffects, deepRead, store2 codec/savePassMeter, tests). There is no overlap with this plan's files. A third substantive reject requires senior-advisor before any fourth revision.
- Stage 1 bench done (rtbn-bench1, Note 9 29f3, lease rtbn-n9b released with end census, baseline equal). The input set was 714 synthetic files of 315152303 bytes: the generator overshot, and the 514 small files are empty. Medians of reps 2 and 3: read+CRC 0.09 s (warm page cache); read+CRC+framed write+fsync to /sdcard 1.59 s (189 MiB/s); the same plus AES-256-GCM 1.62 s; seal of 58 MiB in memory 1.24 ms/MiB (page noble about 74.6 ms/MiB). This is a go for S2. Caveats: warm cache, /sdcard rather than the SAF fd. Results: %TEMP%\risu-rtbnative\device\bench1\result.md.
- No application code changed yet.

## Next

Senior-advisor challenge (rtbn-sa2) done: PROCEED-WITH-CHANGES, %TEMP%\risu-rtbnative\sa1-verdict.md, sha256 504FBC75.... C1 take/return ownership replaces the waiter (MC-11518). C2: the app seals with WebCrypto at about 1.8 ms/MiB, not 74.6; the maintainer kept sealed native on the corrected facts (MC-11519). C3: Gate 2 before S4. C4 a-f: checklist. C5: P0 desktop baseline. The rtbn-sa1 registration was misrouted and never dispatched.

Now: plan-v5.md is done (rtbn-design5, sha256 E6545699..., 53.5 KB). The Gate 1 delta review rtbn-g1d is running, verdict to %TEMP%\risu-rtbnative\g1-v5-verdict.md. That is the Gate 1 delta review (opus-reviewer) of the stop section and the C2-C5 changes, then S2 Rust, S3 TS, mutants, pnpm check, Gate 2 with all route cells off, then S4 device/PC rows (P0 first) and the cell-flip commit. MC block 11510-11519 is used up; ask lane A for more if needed.

## Progress (2026-12-13, later)

- Gate 1 delta (rtbn-g1d) on plan-v5: [EDITORIAL], %TEMP%\risu-rtbnative\g1-v5-verdict.md, sha256 31BF8E18.... Take/return is sound, so the MC-11518 fallback does not apply. E1-E4 are checklist items, passed to S2.
- The branch was fast-forwarded to origin/main a7dc394f8 (storage-only changes, no overlap). node_modules junctions were made to the main checkout (lockfile matches).
- P0: a MEASURE desktop exe of origin/main is building in the scratch worktree .claude/worktrees/rtbn-p0 (detached, no edits), target %TEMP%\risu-rtbnative\p0\target, log p0\build.log. Remove that worktree (non-recursive junction rmdir first) after P0.
- S2 (rtbn-s2, sonnet-coder) is running: the Android arm and shared core, with the desktop opener held until P0. Report to %TEMP%\risu-rtbnative\s2-report.md. The rtbn-s2a registration is unused (superseded by rtbn-s2 for the write scope).
- P0 build done: RisuTanium.exe 82,997,760 B, sha256 AD0E88D6..., MEASURE build of a7dc394f8 (3 m 32 s). The P0 run (rtbn-p0, device-runner, PC sandbox profile, CDP port 9971) is running: 3 CTRL and 3 asset-less A reps of the run1 library (synth-bin-gen seed 1337, 200 assets). Result to %TEMP%\risu-rtbnative\p0\run\result.md.
- P0 result (rtbn-p0): %TEMP%\risu-rtbnative\p0\run\result.md, sha256 21DD598B.... Desktop plain .rtb, wall minus the save dialog: CTRL median 9.84 s, asset-less A median 5.80 s, so assets cost 4.04 s (41%). The ranges do not overlap, and the output is 368,568,960 B (equal to the Note 9 run1). This is far above the 1 s / 10% bar: the desktop arm is built (MC-11512), with no maintainer question. Harness note for S4: Tauri IPC on desktop goes through fetch, not window.ipc.postMessage. The sandbox profile still holds older synthetic assets (3055 listed, 437 MB). The P0 worktree has been removed; the exe stays in %TEMP%\risu-rtbnative\p0\target.
- Next: after the S2 Android arm report, dispatch S2b for the desktop arm (open_path, put_raw, checked_output_path extraction, T1d, R10).
- S2 Android arm and shared core done (rtbn-s2): %TEMP%\risu-rtbnative\s2-report.md, sha256 A0F9A996.... The orchestrator re-ran cargo test --lib (rtb_native, native_export): 123 passed, 1 ignored (R9, TODO(S3) fixture), 0 failed. The aarch64-linux-android check is clean per the report. The report fixes the reply shapes S3 must match and proposes the R9 fixture schema. KeyBytes is kept in Job per the plan; Gate 2 may weigh dropping it.
- S2b desktop arm (rtbn-s2b) is running; report to %TEMP%\risu-rtbnative\s2b-report.md. Then S3 (TS), which must match the s2-report reply shapes and the R9 fixture schema.
- S2b desktop arm done (rtbn-s2b): %TEMP%\risu-rtbnative\s2b-result.md, sha256 E6CC5D68.... checked_output_path was extracted verbatim and the .bin tests are unchanged. The orchestrator re-ran cargo test --lib (rtb_native, native_export, fs_boundary): 184 passed, 1 ignored, 0 failed. Unix FakeFs ids are first exercised on CI Linux. Desktop put_raw uses the x-risu-job header.
- S3 TS (rtbn-s3, sonnet-coder) is running; report to %TEMP%\risu-rtbnative\s3-report.md. Then Gate 2 (opus-reviewer) on S2+S3 with all cells off.
- S3 TS done (rtbn-s3): %TEMP%\risu-rtbnative\s3-report.md, sha256 BA059278.... The coder reports all TS tests, R9 and pnpm check green, and 11 mutants killed. The orchestrator added the T10 marker (util/checkReleaseDist.mjs) and its case in exportMeasureRelease.test.ts; T10 is red without the marker and green with it. The orchestrator's vitest run on the 9 touched TS test files: 156 passed.
- Gate 2 (rtbn-g2a, opus-reviewer) is running on diff snapshot %TEMP%\risu-rtbnative\g2\diff.patch, sha256 FD7B1290... (25 files, +5692/-59). New files are marked intent-to-add. Verdict to %TEMP%\risu-rtbnative\g2-verdict.md.
- Gate 2 (rtbn-g2a, opus-reviewer): [EDITORIAL], %TEMP%\risu-rtbnative\g2-verdict.md, sha256 F80AB7FD.... There are no substantive findings. The reviewer ran cargo 185/0/0, vitest 167 passed (11 files), svelte-check 0 errors, 9 Rust and 11 TS mutants (TM2 and TM6 are equivalent through a backstop), and the T10 red check. Dispositions:
  - F1 (T1/T1d mislabelled as reproducers): fixed by the orchestrator (header relabelled as acceptance guards with a same-snapshot baseline).
  - F2 (TM9/TM13 survived): fixed by test-warrior rtbn-g2f2 (%TEMP%\risu-rtbnative\g2f2-report.md); two rows in rtbNative.failures.test.ts, each red under its mutant. The orchestrator re-ran: 65 passed.
  - F3 (desktop put_raw has no not-raw base64 fallback): known limitation; a checklist item before the desktop cell flips (decide by P1 on Windows, note non-Windows desktop).
  - F4 (pageAssetReadable re-lists per name-problem key; A1's 0 get_assets_batch holds only without name-problem keys): known limitation; word A1 that way in the rows.
  - Open: the Android target compile and the unix FakeFs rows are first checked on CI (rust-check runs Linux).
- Next: commit, then S4 (measurement APK through Agents/Tools/device/build-apk.ps1 -Kind release -Measure from an isolated worktree under the android-build lease, then the Note 9 lease; a desktop MEASURE exe for P1-P4), the cell-flip commit, PR, then lane A.