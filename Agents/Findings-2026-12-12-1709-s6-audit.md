# #1709 S6: audit of the remaining #1696 candidates (2026-12-12)

Read-only, Tier 1 (MC-11190). Source: origin/main a98431e30 (after PR #1921), worktree `.claude/worktrees/1709-s6`, no uncommitted application changes. Static source trace only; no build, no execution, no device rows. Device figures are quoted from the S5 handoff (`Agents/stages/1709/STAGE_HANDOFF.md`, one Note 9, best-case hardware: the ratios are the claim) and from #1696.

## Staged routes after S5 (Android)

| Route | Entry | Staged when | Otherwise |
|---|---|---|---|
| S2 chunked writer | `createChunkedWriter` (`src/ts/storage/tauriByteTransport.ts`), route fixed by `decideRoute` on the first piece | `binaryCandidate(firstPiece)`: probe on, not latched, page visible, first piece >= `BINARY_MIN_BYTES` (1 MiB, `src/ts/android/stageWriter.ts`) | base64 `write_chunk` |
| S3 asset batch | `writeAssetBatchB64` (`src/ts/storage/tauriAssetBatch.ts`) | `binaryCandidate(batch)`, batch >= 1 MiB | base64 `put_assets_batch_b64` |
| S5 store2 batch | `writeStore2UnitBatch` (`src/ts/storage/tauriStore2Batch.ts`) | `binaryUsable()`, no size floor (MC-10289) | base64 `put_store2_units_b64` |

Every `ByteStore.write` on Android (`src/ts/storage/store/tauriFilesStore.ts`) goes through `writeFileDurable` or `writeFileAtomic`, and both always chunk on Android, so any app-store write inherits S2. A store2 unit outside a batch goes through `writeKey` in `src/ts/storage/store2/backend/tauri.ts`: `store.write` for a unit key (S2), `gate.writeTop` for `store2-commit` and `store2-fence` (always base64 `store2_write_top_chunk`, a few hundred bytes each).

## Candidates

| # | Candidate | Android route today | Status |
|---|---|---|---|
| 1a | Full `.bin` export, native route (default when eligible) | Database and inlay pieces staged to `derived/export-staging/` through `NativeExportWriter` -> `createChunkedWriter` (S2), 4 MiB buffers; Rust appends with `native_export_take`; assets copied by Rust with no page bytes | Covered by S2 |
| 1b | Every picker export: `.rtb` full and settings, partial backup, full `.bin` when the native open is refused, character cards, bulk export, modules, and all `downloadFile` exports (presets, themes, plugins, lorebooks...) | `TauriWriter` (`src/ts/exportWriters.ts`): a `content://` path on Android sets `viaAppendCommand`, and every 4 MiB chunk goes as base64 text to `export_append_b64` (`src-tauri/src/export_append.rs`, 4 MiB decoded cap). No size threshold and no probe | **Still base64.** Not covered |
| 2a | ChroMemory and lore vectors (`derived/chromemory-vectors/`, `vectorPersist.ts`, `loreVectors.ts`) | `getAppStore().write` -> `writeFileAtomic` -> S2. A full chunk (about 3.75 MiB) is staged; the last, partial chunk and the head JSON go base64 when under 1 MiB | Covered by S2 (rebuildable cache) |
| 2b | LTM records | No byte-store write of its own: no store write in `src/ts/process/memory/chroMemory/records.ts`, `modulePutBack.ts` or `vectorSummary.ts`, and `characterPutBack.ts` mutates `DBState.db`. Saved with the database through store2 (S5). Inferred from absence, not traced into the store2 encoder | Covered by S5 (inferred) |
| 3 | Plugin `saveAsset` | `risuai.saveAsset` (V3) -> V2 `saveAsset` -> `saveAssetBytes` (`globalApi.svelte.ts`) -> `store.write` on an `assets/` key -> S2. No plugin-specific route and no size cap in the wrapper | Covered by S2 |
| 4 | Backup page writes (restore) | Asset batches S3, large assets streamed through `createChunkedWriter` (S2), single assets `store.write` (S2), database through store2 (S5, observed in DV-s5u: 5 frames acked, 226 of 226 units exact). With the native restore route, Rust copies the assets with no page bytes; inlays still go through `store.write` (S2). Numbered backups are durable keys (S2) | Covered by S2/S3/S5 |

## What is left on base64

1. **`export_append_b64` (candidate 1b).** The one remaining high-volume page-born base64 path. Every chunk is 4 MiB of bytes sent as about 5.6 MiB of base64 JSON text. A `.rtb` backup or a native-refused `.bin` of several GiB pays this for all of it. Indicative cost from the S5 figures at the same size (store2 batch route, not this command): a 4 MiB - 1 KiB write took a median 670.4 ms of page wall on base64 against 166.5 ms staged, about 4x. #1696's base64 `write_chunk` rate at 8 MiB was 21.8 to 27.3 MiB/s serial. These are the S2/S5 routes, not `export_append_b64` itself: **the export command has no device measurement of its own.**
2. **Writes under 1 MiB on S2 and S3** (`BINARY_MIN_BYTES`). By design. The S5 figures show the staged store2 batch faster even at 64 KiB (21.9 against 67 ms median page wall), so the 1 MiB floor may now be conservative. It is a tuning knob in the shared writer, not a contract. No candidate depends on it for correctness.
3. **`store2_write_top_chunk`** for the commit and fence keys. Tiny, and serialized by generation on purpose. Not worth staging.

## Candidate 1b: cost and risk if built

- **Persisted format:** unchanged. The `.bin`/`.rtb`/card/module bytes are produced before the writer; only the transport changes (MC-175, MC-350 untouched).
- **Critical contract:** yes, the export completeness and order contract. `stage_commit_chunk` writes an AppData temp file and renames it, and it cannot target a `content://` document. A new commit command would stage the frame, then append it to the open document with the exact semantics of `export_append_b64`: `create` truncates on the first call and appends after that, the `written` echo, a sync on `last`, the reopen-size check, strictly serial calls, and the "file incomplete" behaviour of a document that exists from the moment the picker returns. That makes it Tier 2: designer plan, Gate 1, `opus-reviewer`, and a device row on a real document provider. A unit fake is not evidence for SAF.
- **Size:** about one stage, the shape of S5 (one Rust command reusing the existing stage and the `export_append` write core, one TS branch in `TauriWriter.put`, the same resend/latch rules as `stagedBatch.ts`).
- **Data risk today:** none. Base64 is slower, not lossy; the reopen-size check already guards completeness.
- **Missing evidence:** a Note 9 measurement of `export_append_b64` itself (a few-hundred-MiB `.rtb` export, wall time and renderer PSS) to show the 4x carries over to a SAF append, where provider I/O may dominate.

## Recommendation

- #1709 can close: every #1696 candidate is either on a staged route (1a, 2a, 2b, 3, 4) or has a named follow-up (1b). Measuring first is the cheap step. Building the export stage is post-0.1.1 work unless the measurement shows export time is a real complaint.
- Follow-up issue A (recommended): "Android export: stage `export_append_b64` chunks". Measure the SAF append on a Note 9 first; build only if the full path keeps a clear (around 3x, D3) margin.
- Follow-up issue B (optional, soft): "Revisit `BINARY_MIN_BYTES` (1 MiB) for S2/S3 using the S5 small-size figures". Measure-first; post-0.1.1.
- No device row decides this audit, so none was run.

## Decision and follow-ups

The maintainer closed #1709 through follow-ups and filed both (MC-11200, MC-11201): A is #1922 (export staging, measure first) and B is #1923 (the 1 MiB floor review).

## Verification

`doc-verifier` (dispatch `r1709-s6-verify1`, report `%TEMP%\risu-b715\r1709\s6\verify1-report.md`): no claim wrong. It left some claims unverified, and the session checked them:
- `MAX_CHUNK_BYTES` = 4 MiB in `src-tauri/src/export_append.rs`.
- The plugin limiter `SAVE_ASSET_LIMIT` = 4 in `src/ts/plugins/apiV3/v3.svelte.ts` limits concurrent calls, not bytes.
- The S5 figures match the S5 handoff.

The per-feature 1b callers (cards, bulk, modules) were confirmed through `LocalWriter`/`downloadFile` as a group, not one by one. Omission it noted: `storage/nativeAssetSave.ts` sends small base64 sample windows. That is low volume and not a candidate.

## Uncertain

- LTM location (2b) is inferred from the absence of store writes, not traced into the store2 encoder.
- The Rust bodies of `native_export_take` and `stage_commit_chunk` were not read; the claims rest on the TS callers and the Rust constants.
- The trace report is at `%TEMP%\risu-b715\r1709\s6\trace1-report.md` (investigator dispatch `r1709-s6-trace1`), outside the repository.
