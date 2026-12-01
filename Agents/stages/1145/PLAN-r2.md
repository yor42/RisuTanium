STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #1145 plan r2: native source for picked asset saves, multi-file (option D)

## Summary

- Worktree `C:\Projects\RisuAI\.claude\worktrees\1145-plan`, HEAD `f2133bca9`, the merge of PR #1175 (`claude/1171-chunk-8mib`). Status: only the untracked `Agents/mc/1145-plan.md`. This revision applies the binding rulings MC-6600..6607.
- Mechanism: Kotlin now hands back every picked URI for the armed token. Rust opens all of them as one "pick set" job, in its own slot, never the `.bin` slot. The page maps each picked `File` to one source by size and sample windows, with a two-way-unique rule, never by order. Then for each mapped file in turn: Rust copies and hashes (SHA-256) into a temp in `assets/`, the page builds the key, notes and settles it, and Rust finishes (rename, or discard if the file is already present). Anything unmapped, refused or failed goes silently to today's page route (MC-6601, MC-6604).
- New user text (MC-6603): one `en.ts` key for app or device storage being full, plus 7 locales. Rust marks disk-full errors with a code it owns, chosen by OS error number. The key is mapped on the native route and on today's Tauri page route.
- Stages: **S** (storage-full text, Tier 2), **A** (Rust pick-set engine, Tier 2 critical), **K** (Kotlin multi-URI capture, Tier 2 security), **B** (page wiring plus AssetInput, Tier 2 critical, gated by MC-6605), **C** (the remaining pickers, Tier 1).
- One question remains for the maintainer: desktop whole-file writes of 4 MiB or less fail inside `tauri-plugin-fs` and carry no Rust code (Open items O1).

## Changes from r1

1. Multi-file is in scope as a required stage (MC-6600). The old optional stage D becomes the required stage K. r1's "associate only when exactly one file" rule is replaced by mutual-unique mapping plus a count-equality rule. The Rust job holds N sources.
2. New stage S carries the new key and the page-route mapping (MC-6603). r1's "existing key, no locale work" was wrong (`en.ts:5011` says "browser storage").
3. Error behaviour now cites the rulings: MC-6601 (silent fallback), MC-6602 (reload or kill lost silently), MC-6604 (partial multi-file failure). r1's "MC-5480 analog" basis and the sizing packet's unverified "over-bound fallback shows nothing new" attribution are dropped.
4. Old stages D and E are removed. MC-6607 keeps importers and a desktop arm out.
5. The go/no-go rule is MC-6605: no stall timeout, and slow providers are recorded. Wake lock: none (MC-6606).
6. The MC-6442 staging condition is met: #1171 is merged (HEAD `f2133bca9` merges PR #1175; `Agents/stages/1171/STAGE_HANDOFF.md`), and MC-6607 confirms it. `BLOB_PIECE_BYTES` stays 4 MiB on the page route (`globalApi.svelte.ts:644`, REOPENED), so the 8 MiB chunk does not reach the go/no-go baseline.
7. All 9 open items of r1 are now settled. The grill items are answered in Finding dispositions.

## Requirements and scope

In scope:
- Android files picked through an opted-in UI picker, single or multi, that reach `saveAssetFromBlob` at or above `ASSET_PIECE_SAVE_MIN_BYTES` (16 MiB). Their bytes never cross the page-to-Rust bridge.
- The key stays byte-identical to today's. Asset lifecycle contracts hold: note before I/O, keep an existing file, temps, sweeps.
- MC-6603's storage-full text, on the native route and on today's Tauri page route (Android completely; desktop see O1).

Out of scope:
- importers: `characterCards.ts`, `modules.ts`, `processzip.ts` (MC-6607);
- a desktop dialog arm (MC-6607);
- whole-read `saveAsset` callers of small images;
- `BLOB_PIECE_BYTES` and the page writer (#1174);
- any wake lock or keep-alive (MC-6606).

Authority:
- MC-6442 and MC-6340 clause (ii), the latter by analogy, confirmed in MC-6607;
- MC-175 and MC-350 (no stored-format change);
- MC-5480 (the page keeps its `File`; identity check);
- MC-5572 (adb picker taps on the Note 9);
- MC-058 (translator).

## Approach and stages

### Kotlin capture (stage K)
- `ImportPickCapture.onResult` (`ImportPickCapture.kt:63-71`, REOPENED) keeps two things from the checked result: the data URI and the clip list in ClipData order.
- `take(token)` keeps today's answer exactly: the data URI, else a one-item clip, else null (`:70`). The #1033 import (`backupRouter.ts`) is unchanged, and the existing test `severalClipItemsOrACancelCaptureNothing` guards it.
- New `takeAll(token)` answers:
  - the clip list when the clip is not empty;
  - else `[dataUri]`;
  - else `[]`.
- `take` and `takeAll` share one one-shot capture: either call clears it. Token binding, the 10 s and 2 s windows, `newPage()` and the `GET_CONTENT`-only rule are untouched (`:27-61, 83-90`).
- Caps:
  - `IMPORT_PICK_MAX_URIS = 64`;
  - a URI longer than 4096 characters, the same bound as Rust `check_target`.
  - Breaking either cap makes `takeAll` answer `[]` for the whole pick, so the reply stays at most about 256 KiB. `take` keeps its own rule.
- Every clip URI has already passed `checkedActivityResult` (`PickerResultPolicy.kt:40-67`, REOPENED). One own-provider or non-content item turns the whole result into a cancel, so the capture only ever holds foreign `content:` URIs. Rust `check_target` re-checks each one (I7).
- Bridge:
  - `BridgeScope.importPickCommand` gains `takeAll`. It needs an integer id and exactly one string argument; a malformed call is answered `uris: []`.
  - A new `encodeImportPickAllReply(id, uris)` encodes each element with `jsonString`.
  - `HostMessageListener` dispatches it (pattern at `:192-194`, REOPENED).
  - `ImportPickBridge.takeAll(token): String` returns a JSON array text. The legacy object's limitation (any frame can read the URI strings, never the bytes; `ImportPickBridge.kt:11-13`, REOPENED) is inherited unchanged and named in the PR.
- TS `importPickTakeAll(token)` (`hostBridge.ts`, beside `importPickTake` `:587-616`, REOPENED) uses the same 2 s bound. It accepts only an array of non-empty strings of at most 64 entries; anything else is `[]`.

Grant lifetime for the later files of a pick:
- VERIFIED: no persistable grant is taken anywhere (sizing section 3, INHERITED FROM SIZING), and the capture holds only the activity-result answer (`MainActivity.kt:290-316`, REOPENED).
- Design: Rust opens every source of the set in one call (`open_set`) at the first eligible save. Later files are then copied from descriptors already held, not reopened by URI, so the copy of file k does not depend on the grant lasting k copies.
- UNKNOWN (U1): whether the temporary grant still lets clip URIs open at `open_set`, which is the first save, about 0.1-1 s after the pick returns. Row DB-4 settles it, including a 30 s MEASURE delay.
- UNKNOWN (U2): whether a held descriptor from a media or cloud provider keeps reading during later copies. DB-4 and DB-1 settle it.
- Both fail into the silent page route (MC-6601).

### Page mapping (stage B)
- Opt-in arming as in r1: `selectSingleFileObject` and `selectMultipleFileObjects` (`util.ts:94-108`, REOPENED) take `{ nativeSource: true }` and pass it to `selectFileByDom` (`util.ts:264-331`, REOPENED). The arm happens in the same turn as `fileInput.click()`, only when `isTauri && isAndroidTransport()` (`:275`).
- On `change`, a new `PickedSet` in `src/ts/storage/pickedNativeSource.ts` records the token and `Array.from(fileInput.files)`: all picked files, before the extension filter. It is registered in a `WeakMap<File, PickedSet>` for each of them. The kept files are the same `File` objects (`:317-320`).
- At the first `saveAssetFromBlob` of a registered file at or above 16 MiB, the set resolves once:
  1. `importPickTakeAll(token)`.
  2. Count rule: if the URI count is not equal to `files.length`, no file of the pick is mapped.
  3. `native_asset_open_set(uris)` gives a per-source `{size}` or `{refused, reason}`.
  4. For each source whose size is 16 MiB or more and equals the size of some picked file of 16 MiB or more: one batched `native_asset_sample(job, [{source, offsets: sampleOffsets(size)}])` (`nativeImport.ts:302`, REOPENED). The page reads the same windows from each candidate `File` and compares them with the `sameWindow` rule (`nativeImport.ts:401`).
  5. Mapping rule (pure function `mapPickedSources`): file f maps to source s only if s is the only source equal to f in size and windows, and f is the only picked file equal to s. Order is never used.
- Why the rule is safe: if f's true source failed to open and another source s looks like f, then s's own file also matches s, so s matches two files and neither maps. With equal counts, a wrong unique match would need a file whose URI was not captured.
- Ambiguous, unmatched, refused or count-mismatched files go to the page route, per file (MC-6601, MC-6604). Duplicates within one pick are ambiguous and go to the page route, which dedupes by key.
- When a set fails to resolve (take empty, open refused, `busy`), every file of the pick takes the page route. The console names the reason (MC-6601).

### Rust slot and per-file order (stage A; stage B drives it)
Choice: one job per pick, holding N sources, copied one at a time. This is preferred over one job per file because every descriptor is opened while the grant is fresh (U1). Copies are sequential because each caller's loop awaits each save (`AssetInput.svelte:184-200`, REOPENED).

The slot lives in a new `native_asset.rs`. The `.bin` import slot (`native_import.rs:357-386`, REOPENED) is never used.

Commands, all on blocking workers:
- `open_set(uris)`:
  - more than 64 URIs answers `tooMany`;
  - each URI goes through `check_target` before any open (`export_append.rs:22`, REOPENED);
  - each source is opened read-only through `app.fs().open(FilePath::Url)` (#1033 pattern), with `fstat` size;
  - a size above 1 GiB answers `overBound` for that source;
  - it replaces a job that has no copy running, closing its descriptors and removing its temps, and answers `busy` while a copy runs.
- `sample(job, requests)`: at most 8 windows of 4096 bytes per source (`MAX_SAMPLES`/`SAMPLE_BYTES` rule).
- `copy(job, source)`:
  - creates a temp `risu-write-<16 hex>.tmp` in `assets/` after `dirs.ensure`;
  - loop: read a piece, update `sha2::Sha256`, append;
  - after the loop: an EOF probe, a `fstat` re-check, and 8 windows of source versus temp;
  - syncs the file;
  - returns `{digest, timings{read,hash,write}}` with the source in state `hashed`;
  - answers `busy` if another source of the set is copying.
- `finish(job, source, key)`:
  - binds the key: it must be `assets/` + this source's own lowercase hex digest + `.` + `[A-Za-z0-9]{1,16}`;
  - runs `prepare_put` and `ungated_write_refusal`;
  - `is_file(target)`: discard and answer `{kept:true}`; else rename. This is the `write_chunk_final_with` keep rule (`chunked_io.rs:165-172`, REOPENED), never `write_one_streamed`, which renames over an existing file;
  - drops that source's descriptor.
- `close(job)`: stops a running copy through a flag, removes the job's own temps and drops its descriptors.

Page order per mapped file, inside `saveAssetFromBlob`:
1. `beginChokePoint('asset')`.
2. `copy`.
3. Key = `assets/${digest}.${assetExtensionOf(fileName)}`, the expression of `globalApi.svelte.ts:588` (REOPENED).
4. `await noteAndSettleAssetWrite(key)`.
5. `finish`.
6. `endInFlight`.

This is the same order as `saveAssetFromPieces` (`:579-605`, REOPENED). No sweep stop flag is added; `nativeImportJobActive` is unchanged.

Set life:
- The page closes the set when every mapped file has been finished or has failed. It also closes it at a new opted-in arm, when the old set is not copying.
- Rust's `open_set` replace rule covers a page that is gone.
- A source that is never saved (the caller returned early) keeps a descriptor until one of these happens. Bounded: at most 64 descriptors, no temp.

Boot temp sweep:
- `sweep_holds_assets() = native_import::slot_holds_job() || native_asset::holds_temp()` replaces the single call at `lib.rs:394` (REOPENED).
- `holds_temp` is true while any source of the set holds a temp.
- Without it, a fresh walk would remove a temp older than its arrival minus the margin (`lib.rs:378-385`).

### Commit order, failures and what is left on disk

| Step | Who | Failure | Left on disk | Outcome |
|---|---|---|---|---|
| gate: Android, registered `File`, `openWriter`, size at least 16 MiB | page | not met | nothing | today's route |
| resolve set: `takeAll`, count, `open_set`, sample, map | page/Rust | empty, mismatch, `tooMany`, `busy`, refused, ambiguous | nothing | that file (or the whole pick) silently to the page route (MC-6601) |
| `copy` | Rust | `sourceRead`, `changed`, `failed` | own temp removed | set closed; this file and every later file of the pick go to the page route (MC-6604, MC-6601) |
| `copy` | Rust | `storageFull` | own temp removed | `AssetStorageFullError` with the new key (MC-6603), shown directly with no page-route retry; set closed; earlier files stay; the caller's loop stops at the throw as today |
| note and settle | page | none | temp held | |
| `finish` | Rust | key refused, rename error | temp removed | set closed; this file goes to the page route |
| reload or kill at any step | | | temp held until the next `open_set` or the next process start | save lost silently (MC-6602); no persisted record (MC-5482) |
| finally | page | | | `endInFlight`; on the last mapped file, `close` |

A reload after `finish` but before the DB write leaves an unreferenced asset, as today (B13).

### Storage-full mapping (stage S, MC-6603)
- Rust classifier: a pure function `storage_full(code, family)`.
  - Unix and Android: 28 `ENOSPC`, 122 `EDQUOT`. Windows: 112 `ERROR_DISK_FULL`, 39 `ERROR_HANDLE_DISK_FULL`.
  - It is fed by `io::Error::raw_os_error()`, with the family chosen by `cfg`. Recognition is by number; the OS message text is never read.
  - The `durable_write.rs:225-230` raw-code pattern is the precedent (REOPENED).
- Page route:
  - The failure strings of `chunked_io::write_chunk_final_with` (create `:155`, append `:157-159`, sync `:180-182`, rename `:185-187`, REOPENED) start with the Rust-owned code `storage-full: ` when the classifier matches.
  - This reaches the page as the `write_chunk` rejection string (Android, `lib.rs:101-118`) and as the `Outcome::Error` message of `write_chunk_raw` (desktop above 4 MiB, `asset_batch.rs:67-82`; page `settleRawOutcome` `tauriByteTransport.ts:220-234`).
  - This is the existing Rust-owned prefix convention (`not-raw:`, checked with `errorText(...).startsWith`, `tauriByteTransport.ts:69, 125-130, 329`, REOPENED).
- Page:
  - `tauriByteTransport.ts` exports `STORAGE_FULL_PREFIX` and `isAppStorageFull(error)`. No new store error type is added, so the `ByteStore` "backend's own error" contract (`store/errors.ts:1-5`, REOPENED) holds for every other caller.
  - `rethrowStorageFull` (`globalApi.svelte.ts:492-500`, REOPENED) gains an arm: `isAppStorageFull(error or error.cause)` gives `AssetStorageFullError(language.assetSaveAppStorageFull(displayName))`. A browser `QuotaExceededError` keeps `assetSaveStorageFull` (MC-754).
  - Both page-route saves already pass through it: `saveAssetBytes :421-425` and `saveAssetFromPieces :602`.
- Native route: the `storageFull` reason maps to the same new key (stage B).
- Proposed English text for the new key (the translator writes the 7 locales): `"${fileName}" could not be saved because the device storage is full. Nothing was saved and your existing data is intact. Free up space on this device (for example, delete old chats, characters or backups, or other files) and try again.`
- Android coverage is complete: every Android asset write is chunked (`shouldChunkWrite`, `tauriByteTransport.ts:120-123`; `writeFileAtomic` `tauriAtomicWrite.ts:112-120`, REOPENED).
- Desktop gap: a write of 4 MiB or less goes through plugin-fs `writeFile` (`tauriAtomicWrite.ts:120`), whose error carries no code Rust owns. See O1.

### `.bin` and compatibility
The key and bytes are the same as today (I1): export writes keys verbatim and import names `'assets/' + name` (INHERITED FROM SIZING section 5). No persisted format change and no persisted state (MC-175, MC-350). Key parity is checked through the shared `sha256Vectors.json`, which Rust reads with `include_str!`.

### Stages, files and sizes
- **S (Tier 2; not a critical contract: no persisted format or order change; native Sonnet review plus translator).** Rust about 40 lines plus 80 of tests: classifier and prefix in `chunked_io.rs`, or a small `storage_full.rs` that A reuses. TS about 40 lines plus 120 of tests: `tauriByteTransport.ts`, `globalApi.svelte.ts`, the new key in `src/lang/en.ts` plus `ko, cn, zh-Hant, ja, vi, de, es`, and localeParity in the same PR. It can merge first; A and B depend on its classifier and key.
- **A (Tier 2, critical: asset write lifecycle, native open of a page-named source; opus-reviewer).** About 650-850 Rust lines, about 400 of them tests:
  - new `src-tauri/src/native_asset.rs`;
  - `lib.rs`: `mod`, 5 handlers, `sweep_holds_assets`;
  - `Cargo.toml`: `sha2 = "0.10"` (`asm` or `ring` only if row M1 shows hash above 30 % of copy wall time; never-merge spike, MC-5489 pattern);
  - `src/ts/storage/tests/sha256Vectors.json` and its test.
  - No `native_import.rs` edit; `FileSource`/`RangeSource` are `pub(crate)` (`native_import.rs:82-88`, REOPENED).
- **K (Tier 2, security enforcement; opus-reviewer).** Kotlin about 60 lines plus 140 of tests:
  - `ImportPickCapture.kt`, `BridgeScope.kt`, `HostMessageListener.kt`, `ImportPickBridge.kt`;
  - `ImportPickCaptureTest.kt`, `BridgeScopeTest.kt`;
  - TS `android/hostBridge.ts` about 40 lines plus 80 of tests.
  - Disjoint from A's files.
- **B (Tier 2, critical; opus-reviewer).** About 300 TS lines plus 500 of tests:
  - `globalApi.svelte.ts` (native branch);
  - new `storage/nativeAssetSave.ts` (invoke wrappers, per-file order);
  - new `storage/pickedNativeSource.ts` (`PickedSet`, `mapPickedSources`);
  - `util.ts` (opt-in arm);
  - `ChatScreens/AssetInput.svelte:172`.
  - Device rows DB-1..DB-7 and the MC-6605 rows run before B merges.
- **C (Tier 1).** Opt-in at `ModuleMenu.svelte:319`, `CharConfigPanel.svelte:695, 1081` and `studio/assets/filePicker.ts`, plus one smoke row per site.

Serialization:
- #1154 edits `lib.rs` (a `mod` line) and `Cargo.toml` (INHERITED FROM SIZING). A starts after #1154 merges, or rebases before Gate 2.
- #1174 (`tauriByteTransport.ts` writer) collides with S's small hunk in the same file. Whichever lands second rebases.
- B's go/no-go baseline is taken on whatever main holds then.

## Expected files
Listed per stage above. Capabilities JSON: none (custom commands need only `generate_handler!`; INHERITED FROM SIZING section 4). Locales: the 7 non-English files in S.

## Invariants and compatibility
- I1: key = `assets/` + lowercase hex SHA-256 of all bytes + `.` + `assetExtensionOf(fileName)`, identical to the page route.
- I2: note and settle before `finish`.
- I3: an existing target is never replaced.
- I4: each failure removes only the job's own temp.
- I5: the boot sweep holds `assets` while any asset temp is held.
- I6: the import slot is never touched; #1033 `take` answers exactly as today.
- I7: a URI refused by `check_target` is never opened; Kotlin captures only checked foreign `content:` URIs, at most 64 of at most 4096 characters.
- I8: no persisted format or new persisted state.
- I9: non-Android platforms, pickers that do not opt in and files under 16 MiB behave as today, except the storage-full text (S).
- I10: a file is mapped only by size plus windows, two-way unique, with equal counts; order is never used.
- I11: a native copy failure closes the set; that file and every later file of the pick use the page route.

## Acceptance scenarios
- S1: a 2-file pick of files of 16 MiB or more, with URIs in the opposite order, is saved with no `write_chunk` carrying their bytes, and with page-route keys.
- S2: note, then finish; a pending deletion settles before finish.
- S3: an existing identical asset is kept.
- S4: each refusal, mismatch or ambiguity takes the page route for that file and leaves no temp.
- S5: native storage full gives the new text; on the page route, a Rust storage-full code gives the new text and a browser quota error the old one.
- S6: no effect on an import job or on `take`.
- S7: a boot sweep during a copy keeps the temp.
- S8: partial failure: earlier files stay, the failed file and the rest use the page route.
- S9: Rust digest equals `Sha256`, `crypto.subtle` and `node:crypto`.
- S10: Kotlin caps, token binding, one-shot.
- S11: device and MC-6605 rows.

## Required tests

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| SF1 | S5 | regression reproducer, DESIGNED, NOT DEMONSTRATED | base `f2133bca9`: `saveAssetFromBlob(17 MiB File)` on `tauriChunkFake` (Android). The fake rejects the 2nd `write_chunk` with the string Rust S emits (`storage-full: failed to write ...`). Expected failure: `rejects.toBeInstanceOf(AssetStorageFullError)` fails, because the raw string escapes. The class is asserted before the text, so the key missing on the base is not the failure. | fake rejection built like `chunked_io`'s format |
| SF2 | S5 | regression reproducer, DESIGNED, NOT DEMONSTRATED | same base, desktop: `tauriDesktopFake` answers `{k:'error', message:'storage-full: ...'}` (shape of `asset_batch.rs:80`). Fails as SF1. | desktop fake |
| SF3 | S5 | compatibility guard (passes before and after) | n/a | `DOMException('QuotaExceededError')` gives the old browser text |
| SF4 | S5 | compatibility guard (passes before and after) | n/a | `failed to write x: disk full` with no prefix is rethrown unchanged |
| SF5 | S5 | guard | n/a | small (whole-read) Android save with the prefixed rejection gives the new text |
| RS1 | S5 | guard (Rust) | n/a | classifier: both families on any host; 28/122 and 112/39 true; 5, 13, 32 false |
| RS2 | S5 | guard (Rust) | n/a | `write_chunk_final_with` with a `FileOps` fake: append fails with the host family's code; Err starts with `storage-full: `; an `Other` error has no prefix |
| LP | S5 | compatibility guard | n/a | existing localeParity with the key in 8 files |
| TV1/RA1 | S9 | guard | n/a | `sha256Vectors.json`: empty, `abc`, 1 MiB, 4 MiB +/- 1, 9 MiB seeded; checked by node:crypto, `Sha256`, `subtle`, and Rust through `include_str!` |
| RA2 | S1 | guard | n/a | 3-source set, `FileOps` plus in-memory `RangeSource`s: copy and finish each give exact bytes |
| RA4 | S3 | guard | n/a | target pre-filled with sentinel bytes |
| RA5 | I1/I7 | guard | n/a | finish keys: another source's digest, uppercase, `..`, 17-char extension, no `assets/` |
| RA6 | state | guard | n/a | finish before copy gives `badState`; second finish gives `noJob` |
| RA7/8/9 | S4 | guard | n/a | short source; growth (EOF probe); `fstat` change; sampled byte flips after its read |
| RA11 | MC-6602 | guard | n/a | close during copy and after hashed removes the temp; `open_set` while hashed replaces; while copying gives `busy` |
| RA13 | S7 | guard | n/a | `sweep_holds_assets()` true while any source holds a temp |
| RA14 | S5 | guard | n/a | append fails with the family's storage-full code: reason `storageFull` |
| RA15 | I7 | guard | n/a | own-provider URI inside a set: the opener closure panics if called; other sources open |
| RA16 | S6 | compatibility guard (passes before and after for #1033) | n/a | import slot holds a planned job; asset `open_set`/`close` leave it |
| RA17 | I1 | guard | n/a | sizes 0, 1, piece-1, piece, piece+1 |
| RA18 | I7 | guard | n/a | 65 URIs gives `tooMany`, nothing opened |
| RA19 | concurrency | guard | n/a | copy of source 2 while source 1 copies gives `busy`; finishing source 1 leaves source 2's descriptor usable |
| KC1 | S10 | guard (Kotlin) | n/a | 3-item clip: `takeAll` gives 3 in clip order; data only gives `[data]` |
| KC2 | S10 | guard | n/a | 65 items, or one URI of 4097 characters: `takeAll` gives `[]` |
| KC3 | S10 | guard | n/a | `takeAll` then `take` gives null, and the reverse; wrong token gives `[]` and keeps the capture; `newPage` clears |
| KC4 | S6 | compatibility guard (existing `severalClipItemsOrACancelCaptureNothing`, passes before and after) | n/a | `take` with 3 items stays null |
| BS1 | S10 | guard | n/a | `takeAll` without an integer id is dropped; malformed args are answered `[]`; reply encoding escapes `"` and `\` |
| HB1 | S10 | guard | n/a | `importPickTakeAll`: non-array, non-string element, empty string, 65 entries all give `[]`; 2 s bound; legacy JSON text |
| MP1 | I10 | guard | n/a | `mapPickedSources`: reversed order maps by windows |
| MP2 | I10 | guard | n/a | two byte-identical files: both unmapped |
| MP3 | I10 | guard | n/a | f's source refused plus a lookalike source of the same size and windows: neither maps (two-way rule) |
| MP4 | I10 | guard | n/a | URI count differs from `files.length`: nothing maps |
| MP5 | I10 | guard | n/a | files under 16 MiB are ignored and never sampled |
| PB1 | S1 | regression reproducer, DESIGNED, NOT DEMONSTRATED | base `f2133bca9`: `selectMultipleFileObjects(exts, {nativeSource:true})` with `isAndroidTransport` mocked. `vi.mock` of `hostBridge` supplies `importPickTakeAll` answering 2 URIs in reversed order (the factory adds the export, so setup does not fail). Then save both 17 MiB files on `tauriChunkFake` extended with `native_asset_*`. Expected failure: "0 `write_chunk` calls" fails (got 10), and "2 `native_asset_copy`" fails (got 0). | jsdom `File`s from seeded bytes; fake with node:crypto digests and real temp semantics |
| PB2 | I1 | compatibility guard | n/a | same bytes, page route and native: same key, including the no-name `png` default |
| PB3 | S2 | guard | n/a | fake records whether the key is in `listAssetsWrittenThisPage` at `finish`; held deletion promise |
| PB4 | S4 | guard | n/a | `takeAll` `[]`, `open_set` `busy`, window mismatch: page route, no temp |
| PB5 | S5 | guard | n/a | copy answers `storageFull`: new text; no `write_chunk` retry for that file |
| PB6 | S8 | guard | n/a | 3-file pick: file 2's copy answers `sourceRead`. File 1 is native; files 2 and 3 use `write_chunk`; `close` was sent |
| PB7 | I9 | compatibility guard (passes before and after) | n/a | 15 MiB: whole read |
| PB8 | I9 | compatibility guard (passes before and after) | n/a | desktop transport: arm never called; picker without opt-in: arm never called |
| PB9 | S2 | guard | n/a | `chokePointInFlight('asset') === 1` during the native save |
| PB10 | S6 | compatibility guard (passes before and after) | n/a | the Load Backup route still calls `importPickTake`, not `takeAll` |

Device rows (Note 9, release-signed MEASURE APK, synthetic files, adb picker taps per MC-5572):
- DB-1: single pick, and 3-file pick, from the Documents provider and from one media provider. Each file's route is recorded (console reason). Also settles U2 and C2.
- DB-2: the same file through a forced page route (`risu-measure-native-asset=off`) and native: same key, second answer `kept`.
- DB-3: reload mid-copy, then cold start: no `risu-write-*.tmp` in `assets/` (MC-6602).
- DB-4: 3 x 64 MiB from the Documents provider. First save immediately, then again with a 30 s MEASURE delay before the first save. Every file native (U1).
- DB-5: screen off during a 256 MiB copy: wall time plus `dumpsys power`; diagnostic for MC-6606's 20 s threshold.
- DB-6: MC-6605 go/no-go. 64 MiB from the Documents provider, from `saveAssetFromBlob` entry to return: native versus forced page route on the same run, 3 runs each, medians. Plus M1 (phase timings) and the 256 MiB and media-provider times, recorded with no stall timeout.
- DB-7: `input.files.length` versus captured URI count per provider (diagnostic for the count rule).

PC rows: none. Desktop disk-full is unit-tested only. A real `ENOSPC` on the phone is not demonstrated; SF1, RS1 and RS2 cover the mapping.

## Mutants to kill

| Mutant (one rule broken) | Test that must fail |
|---|---|
| classifier drops 28 (or 112) | RS1, RA14 |
| prefix also added for a non-storage error | RS2, SF4 |
| `rethrowStorageFull` ignores the app code | SF1, SF2 |
| app code mapped to the browser key | SF1 |
| quota error mapped to the new key | SF3 |
| `finish` renames over an existing target | RA4 |
| `finish` skips the digest-to-key binding, or accepts another source's digest | RA5 |
| copy omits the EOF probe / the end windows | RA8 / RA9 |
| failure keeps the temp | RA7, RA11 |
| `sweep_holds_assets` drops the asset arm | RA13 |
| `check_target` after the opener | RA15 |
| `open_set` uses the import slot | RA16 |
| no URI-count cap (Rust / Kotlin / TS) | RA18 / KC2 / HB1 |
| `takeAll` ignores the token | KC3 |
| `take` returns the first of N | KC4 |
| `takeAll` not one-shot | KC3 |
| mapping by order | MP1 |
| one-way-unique mapping only | MP3 |
| count rule dropped | MP4 |
| page calls `finish` before `noteAndSettleAssetWrite` | PB3 |
| set not closed after a copy failure (later files stay native) | PB6 |
| native `storageFull` retried on the page route | PB5 |
| extension from `file.name` instead of `fileName` | PB2 |
| native branch never taken | PB1 |
| hash piece-boundary off-by-one | RA17, RA1 |

## Risks and trade-offs
- Gain, ESTIMATED from sizing section 7 (INHERITED FROM SIZING): 64 MiB from about 10 s to about 0.6-1.4 s; 256 MiB from about 40 s to about 2.2-5.4 s. If #1174 lands first, the baseline falls and the gain shrinks to about 2-5x. MC-6605 decides on the measured same-run figures. If B fails the rule, B is parked; S stays useful on its own, while A and K stay as dead code pending a decision.
- Media providers may hand non-seekable descriptors (UNKNOWN). They fall back silently and are recorded (B6, MC-6605).
- A held set keeps up to 64 descriptors after a caller returns early, until the next pick or process start. Bounded, with no temp.
- Sample traffic is at most 64 x 8 x 4 KiB, about 2 MiB worst case, in one call. Normally a few KiB.
- The prefix sits on all chunked-write failure strings, durable writes included. Only `rethrowStorageFull` reads it; other callers see the same text, prefixed. Checked by SF4 and the existing transport tests.
- `Cargo.lock` is untracked: A records `cargo tree -i sha2 --target aarch64-linux-android`.

## Rewrite alternative
Not required (no Gate 1 "Simpler path"; the brief does not ask).

## Finding dispositions (grilling list)

| Item | Plan behaviour | Settled by |
|---|---|---|
| D1 | silent page route; console reason | ADDRESSED: MC-6601 |
| D2 | multi-file required (stage K) | ADDRESSED: MC-6600 |
| D3 | reload or kill lost silently; orphan cleaned | ADDRESSED: MC-6602, MC-5482 |
| D4 | no wake lock; DB-5 watches 20 s | ADDRESSED: MC-6606 |
| D5 | new device-storage key, native and page route | ADDRESSED: MC-6603 (desktop small writes: O1) |
| D6, D7 | out | ADDRESSED: MC-6607 |
| D8 | basis confirmed; staging condition met | ADDRESSED: MC-6607, #1171 merged |
| D9 | at most half the same-run time, Documents provider, no stall timeout | ADDRESSED: MC-6605 |
| B1 duplicate pick | full copy, then discard, answer `kept`; normal add | ADDRESSED: page-route keep rule `globalApi.svelte.ts:410-420`, `chunked_io.rs:165-172` |
| B2 second save during a copy | `busy`, then silent page route | ADDRESSED: MC-6601 ("slot busy") |
| B3 cancel during copy | none added | ADDRESSED: none exists today (`util.ts:324` covers only picker cancel); MC-5484 analog |
| B4 oversize | page pre-check owns the text; Rust `overBound`/size mismatch goes silently to the page route | ADDRESSED: MC-755, MC-538, MC-6601 |
| B5 unreadable or revoked | silent page route; its own error as today | ADDRESSED: MC-6601 |
| B6 unsupported provider | silent page route, recorded in DB-1/DB-6 | ADDRESSED: MC-6601, MC-6605 |
| B7 changed during copy | detected, then page route | ADDRESSED: MC-6601 ("file changed"); RA7-9 |
| B8 capture timeout | 2 s bound, now paid once per pick | ADDRESSED: MC-6601; `hostBridge.ts:560` |
| B9 stale token | `[]`, then page route | ADDRESSED: MC-6601 |
| B10 storage full in a multi pick | new text, earlier files stay, loop stops at the throw | ADDRESSED: MC-6603, MC-6604 |
| B11 concurrent restore | separate slot; concurrent as today | ADDRESSED: design (I6, RA16); no MC needed |
| B12 progress card | none; busy state as today | ADDRESSED: MC-6606 |
| B13 reload after finish | unreferenced asset swept, as today | ADDRESSED: MC-6602, MC-350 |
| B14 desktop and web | unchanged (web has no storage) | ADDRESSED: MC-6607, AGENTS.md |
| B15 importers | out; PR body names the speed difference | ADDRESSED: MC-6607 |
| B16 console note | console only | ADDRESSED: MC-6601 |
| C1 busy label | unchanged | ADDRESSED: MC-6601 (nothing new shown) |
| C2 one file in the multi chooser | `takeAll` covers data or a 1-item clip; DB-1 | ADDRESSED: stage K |
| C3 duplicates in one pick | ambiguous, so page route, which dedupes | ADDRESSED: MP2 |
| C4 slow provider | runs to completion, recorded | ADDRESSED: MC-6605 |
| C5 mixed route in one pick | silent | ADDRESSED: MC-6601, MC-6604 |
| Note: storage-full text | r1 wrong; new key in S | ADDRESSED: MC-6603 |
| Note: "over-bound fallback" citation | dropped as UNVERIFIED; MC-6601 is the basis | ADDRESSED |
| Note: MC-6442 staging | met (#1171, HEAD `f2133bca9`, 1171 handoff); 4 MiB pieces remain | ADDRESSED: MC-6607 |

## Premises
- REOPENED this session:
  - `ImportPickCapture.kt` (all); `ImportPickBridge.kt` (all); `BridgeScope.kt:270-298`; `HostMessageListener.kt:189-194`; `MainActivity.kt:290-344`; `PickerResultPolicy.kt` (all); test names in `ImportPickCaptureTest.kt`;
  - `hostBridge.ts:550-616`; `util.ts:90-108, 264-331`;
  - `globalApi.svelte.ts:380-500, 535-727`; `en.ts:5008-5013` and the 8 locale lines of `assetSaveStorageFull`;
  - `lib.rs:95-219, 374-399`; `chunked_io.rs:97-221` (and its `format!` sites); `asset_batch.rs:60-83`; `durable_write.rs:215-240`; grep for `raw_os_error`/`disk full` in `src-tauri/src`;
  - `tauriByteTransport.ts:30-41, 120-130, 200-234, 300-380`; `tauriDurableWrite.ts:25-64`; `tauriAtomicWrite.ts` (grep); `tauriFilesStore.ts:195-275`; `store/errors.ts:1-30`;
  - `nativeImport.ts` (grep: `:88`, `:302`, `:401`); `native_import.rs` (grep: `:82-88`, `:302`, `:357-360`); `export_append.rs:22`;
  - `AssetInput.svelte:165-206`; `Agents/stages/1171/STAGE_HANDOFF.md` (head); `git log` HEAD.
- INHERITED FROM SIZING: the call-site table and caller behaviour; lock versions; export and import key handling; the capability-file conclusion; all MEASURED numbers; the #1154 and #1173 worktree state; no persistable grant anywhere.
- INHERITED FROM r1, not reopened this session (not decision-critical for the rulings): `maintenance.ts:76-96`; `app_fs.rs:78-87, 318-330`; `filePicker.ts:50-79`; `CharConfigPanel.svelte:1076-1105`; `asset_batch.rs:160-168, 299-359`.

## Open items
- O1 (maintainer; MC-6603 coverage, AskUserQuestion-ready). Desktop whole-file writes of 4 MiB or less fail inside `tauri-plugin-fs`, whose error carries no code Rust owns. Recognizing them would need matching the OS message text.
  - "Leave desktop small writes unmapped and name it in the PR; Android and desktop chunked writes are covered (Recommended: Android-first, no text matching)"
  - "Route desktop asset writes of 4 MiB or less through `write_chunk_raw` as one chunk so they carry the code (wider desktop write-path change)"
- Orchestrator only:
  - whether the MC-6605 rows run on a never-merge stack of S+A+K+B before A and K merge, to avoid dead code if the go/no-go fails;
  - #1154 merge state before A;
  - order S first, and the collision with #1174's hunk in `tauriByteTransport.ts`.

Artifacts: this file only. No repository write, no build, no device run.
