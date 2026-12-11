# #1709 stage handoff: S3 (an asset batch goes to the native stage as one binary frame and commits there)

Date: 2026-12-11. Ticket: yor42/RisuTanium #1709 (parent #1696). Branch `claude/1709-s3`. This PR: "Refs #1709" (S3 of S2a, S2b, S3, S4). S2a merged as PR #1725, S2b as PR #1746.

## Completed in this PR

- S3 from plan s3r2 (`%TEMP%\risu-b715\r1709\plan\plan-s3r2.md`, on top of plan-s3.md): rows C-1..C-6, invariants C-I1..C-I7.
- Rust:
  - `asset_batch.rs`: `put_staged_assets_batch_with` takes the staged frame with `take_checked` first, before `app_data_dir` (S-I2), then runs `put_assets_batch` on the taken bytes. Files are byte-identical to the base64 path (MC-350).
  - `lib.rs`: the new command `stage_commit_assets_batch {id, length}`, run in `spawn_blocking` and registered without a cfg, so it ships in release (MC-10283).
  - `chunk_stage.rs`: doc comment only.
- TS:
  - `tauriAssetBatch.ts`: `writeAssetBatchB64` gains a staged branch. Where the binary stage is usable, the batch is posted as ONE frame of at most 8 MiB (MC-10206; streamed frames stay 4 MiB) and committed with the new command.
  - Resend rule (C-I3): the batch is resent as base64 only when no commit was sent (a prepare or encode throw, which does not latch; a post throw, an ack timeout or a non-zero ack, each of which latches), or when the commit answered a `contract.faults` text.
  - A granted slot is released, orphaned or settled on every path (C-I6). The stage copy is unreachable before the base64 resend (C-I7).
  - `tauriByteTransport.ts` exports `randomWriteId`. `stageBench.ts` gains `commitBatch` and `writeAssetBatch`. `stageWriter.ts` and `backuplocal.ts`: comments only.
- CI: `.github/workflows/rust-check.yml` now also triggers on `stageContract.json` and the 6 other out-of-tree Rust inputs (O-3 at full width, 7 inputs). This closes G2-2 from S2a.
- `Agents/Tools/device/release-absence.mjs`: the command joins `CONTROLS`.
- Desktop, web, the Node server and `.bin` are unchanged.

## Decisions

- Gate 1 rulings: O-1 (one frame of at most 8 MiB); O-2(a) reuse `take_checked`; O-2(b) no `stage_drop_id` (K-D); O-8 an encode throw takes a base64 resend with no latch. These stand under MC-10205/10206/10208; Gate 2 asked for no new MC entry.
- MC entries in `Agents/mc/1709.md`:
  - MC-10285: the owed DV-b1 UI write and DV-b16 are carried into the S3 run.
  - MC-10286: for this run, restore rows supply the backup as an in-page File over CDP, through the app's own restore button and file input, instead of the system picker.
- Commits: cb88bd22b (the APK source), 120c5ed4f (Gate 2 editorial fixes: test assertions and comment wording, so the APKs stand), and a records commit (MC-10285/10286 and this file).

## Tests and evidence

- Coder run on cb88bd22b (`%TEMP%\risu-b715\r1709\code\result-s3.md`): C-R1 regression reproducer red before the fix, green after; 18 TS and 4 Rust mutants killed; 673 files / 15872 tests pass; svelte-check 0 errors; `cargo test --lib -- asset_batch:: chunk_stage::` 118 pass.
- Gate 1: round 1 [REJECT] (slot leak on a throw before the commit; restore peak 274 MiB), round 2 [EDITORIAL]. Gate 2: opus-reviewer at xhigh, [EDITORIAL], G2S3-1..9, no blockers. Its own mutants: 25 of 26 TS killed (the survivor S12 is in a measure-only branch, G2S3-8) and 4 of 4 Rust killed.
- G2S3-1, -2, -3, -6 and -7 are fixed in 120c5ed4f. G2S3-4 is reworded in the comment and carried below. G2S3-5 is applied in the device harness: a batch route silently on base64 fails DV-c4, DV-c5 and DV-b1. G2S3-8 is accepted (measure-only). G2S3-9 is this file.
- Pre-push on the head rebased onto b2b601b68: the whole store2, drive/tests and android dirs plus the tauriAssetBatch, tauriByteTransport, androidStageFake, androidAssetLimits, assetBatchPipeline and `release-absence` tests: 685 files, 16382 tests pass and 73 are skipped. svelte-check: 0 errors and 6 warnings, none in files this PR touches.
- APKs built from cb88bd22b; the lock is 27396917... after the build (82BFBCE6... before).

  | APK | sha256 | lib |
  |---|---|---|
  | PR (pure release) | 94DF93E2...D6222EBC | 933C50FF... |
  | RS (`-Measure`) | 088C179C...AF6499CAF584A7B | 51D8D27A... |

- Device rows: Note 9 phone 1, lease r1709-n9h, synthetic data. Results in `%TEMP%\risu-b715\r1709\device\s3-c0`, `s3-l1`, `s3-l6` (DV-b1) and `s3-l7` (DV-c4, c5, b16); `s3-l2` to `s3-l5` are harness failures (see Incidents); harness `device\scripts\run-s3.ps1`, verdicts `verdict-s3.mjs`.

  | Row | Result |
  |---|---|
  | DV-c0 | pass |
  | DV-c1 | HIT-PASS 3/3 |
  | DV-c2 | HIT-PASS 3/3 |
  | DV-c3 | HIT-PASS 3/3 |
  | DV-c4 (soft) | pass. Binary 3/3: 9.6-11.4 s, 65-75 batch frames and 14-32 streamed frames per restore. Base64 3/3: 26.6-29.4 s, 0 frames. All samples exact. Each restore used its own synthetic fixture of about 470-520 MiB. Longest rAF gap 117-134 ms against 284-334 ms. Heap and rAF are not comparable with a picker restore, because the in-page route keeps the fixture in the page |
  | DV-c5 | HIT-PASS: hide mid-restore after 36 frames, 0 after the hide, 0 posted hidden, no route switch, 13/13 samples exact |
  | DV-b1 (PR build) | pass: in-page restore of a 43 MiB synthetic backup. 13 posts including one 8,101,831-byte batch frame, 11 status-0 acks, no refused ack, 10/10 samples exact after a restart. This closes MC-10284's owed UI write |
  | DV-b16 (diagnostic) | captured for backup restore: every streamed large entry of a binary restore framed (13/13, 5/5, 8/8, 7/7); batches as above. The plugin saveAsset and export-staging classes were NOT RUN, because they cannot be driven over CDP |

## Incidents

- The coder saw two store2 failures (ffPresetInUse, backendTauriPutMeasure). The cause was the worktree's `node_modules`, a cache-only folder; with a junction both pass, on bbf904f6e and on cb88bd22b.
- Harness: inside a PowerShell function a parameter `$run` shadowed the script's `$Run` (names are case-insensitive), so the first c4 restore tried to write under a relative `1\` path in the worktree. The write failed, nothing was created, and the runner was stopped. Fixed as `$runNo`.
- The system file picker could not hand a file from `/sdcard/Download` to the page (NotReadableError), so the restore rows moved to the in-page File route (MC-10286).
- Harness, restore route: the in-page driver first missed the home drawer, then the phone-width legacy Settings layout (no `data-part` on its Backup & Files entry or restore button), then a confirm click that landed before the dialog took input (s3-l3 to s3-l5). Each was fixed in the scratch driver; no product defect.
- Harness, fixtures: s3-l6 restored one fixture repeatedly. The `.bin` import skips assets the store already holds (`heldAssetListing`), so every restore after the first wrote nothing and posted 0 frames. s3-l7 gave each restore its own seeded fixture with disjoint asset keys. The DV-b16 aggregator also missed its inputs because `Get-ChildItem -Filter` has no `[45]` class; fixed.
## Known limitations and leftovers

- K-D (no `stage_drop_id`, G1S3-10 wording): in a normal build only an ack timeout (latched; the entry lasts until the next page load's sweep) or K12 (not latched; evicted by the first put after 60 s) leaves a staged batch entry. In a measure build a hook throw after the post can too (not latched, evicted the same way). The Rust caps bound entries at 12 / 64 MiB; the id is never reused, so no commit can take it.
- K-P: the probe proves a 4 MiB + 32 byte frame, while a batch frame can be 8 MiB + 32 bytes. On a WebView that cannot carry it the result is a post throw or no ack, then a latch and a resend: at most one 10 s ack wait per page session.
- K12: an IPC rejection before the command body runs is rethrown with no resend; the entry lasts at most 60 s and the page undercounts by at most one entry of at most 8 MiB. Worst case is a later cap refusal: a fault, a latch, one failed write or one resend, no loss.
- K-GC: C-4(i) relies on V8 collecting under `gc()` in the vitest worker; its control case guards against a vacuous pass.
- G2S3-4: the stage copy is proved unreachable once the post returns, but the WebView channel's native copy is outside the memory model. After an ack timeout the real peak can exceed the 243.08 MiB model by at most one frame-sized native copy per batch in flight, once, because the timeout latches.
- C-6 uses `acquireSlot` as the stand-in for a queued streamed writer (same budget, same queue); a real streamed writer behind a batch slot is not tested.
- K4: CI is blind to Android, Kotlin and `measure`; the device rows cover them.
- A-CI: the PR run must show the Rust job triggering on a `stageContract.json`-only path change; the trigger edit is not proven until then.
- Hold: one encode of about 60 ms per 8 MiB batch on the main thread (MC-10206, accepted).
- DV-b16 classes plugin saveAsset (6 MiB) and export staging stay NOT RUN (diagnostic). Native PSS was not sampled in DV-c4 (no allowed adb meminfo form in this harness), so G2S3-4's native-copy premise stays unmeasured.

## Next stage (S4)

- S4 / DV-s4: the store2 bridge-share measurement for MC-10207. Ask the maintainer before any store2 batch stage.
- The device harness can reuse `run-s3.ps1` and the in-page File route (`restore-inpage.mjs`), keeping the `$runNo` fix and the G2S3-5 batch-size checks.
- Ask the maintainer before starting the next stage (MC-3621).
