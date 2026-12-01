# #1171 stage handoff (Android write chunk 8 MiB, 4 batch flights)

PR: see the PR for branch `claude/1171-chunk-8mib` (Refs #1171, #1140, #1145). Base origin/main 42dd04555. Scope: option A of the lane A re-scope (TS only; same-file chunk overlap is #1174, Tier 2).

## Decisions
- `WRITE_CHUNK_BYTES` 1 MiB to 8 MiB (equal to Rust `MAX_CHUNK_BYTES`; exact-size chunk accepted). One file's chunks stay serial because `RealOps::append` accepts only offset == temp length.
- Android asset limits (`backuplocal.ts`): `batchBytes` = chunk - 256 KiB frame reserve, `budgetBytes` = 5 x `batchBytes`, `maxFlights` 4, `maxStreams` 2, `streamSliceBytes` = chunk. `writeAssetBatchB64` rejects a body above 8 MiB (the command cap) before the call.
- Left alone: export writer 4 MiB (`exportWriters.ts`, Rust `export_append.rs`), desktop `CHUNK_MAX` 4 MiB.
- Memory bound: `androidAssetPeakBytes(ANDROID_ASSET_BATCH_LIMITS)` about 227 MiB, test-asserted at most 240 MiB (entries 38.8 + 4 flights x 28.4 incl. frames buffer + 2 streams x 37.3). Before: about 25 MiB scale at 1 MiB.
- Ordering/durability unchanged: no Rust or commit/rename code touched; failure of any batch or chunk aborts as before.

## Changed files
src/ts/storage/tauriByteTransport.ts, tauriAssetBatch.ts, src/ts/drive/backuplocal.ts; tests: androidAssetLimits1171.test.ts (new), backuplocalAssetBatchAndroid, tauriFilesStore.android, tauriByteTransport, tauriAndroidPayloadSize, tauriChunkFake.ts (8 MiB cap mirror). Agents/mc/1171.md (MC-6570..6572).

## Results
Test-warrior report: C:\Users\yor42\AppData\Local\Temp\risu-1171\tests-report.md (mutants M1..M6 red). Scan set + drive/storage test dirs: 872 files pass; one timeout in settingsParts under load passes alone. svelte-check: 0 errors.

## Owed device rows (Note 9, MEASURE build; lane A queues)
1. Peak app PSS with 8 MiB x 4 in flight on a big import and a big export (compare with the ~227 MiB bound; the 4 MiB case was about 70 MB lower).
2. Kill-mid-write check: kill the app during a large restore, confirm the temp files are cleaned at boot and no partial key exists.
