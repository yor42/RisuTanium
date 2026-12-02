STATUS: PLAN ACCEPTED (Gate 1 round 3 [EDITORIAL], amendments A1-A5 at the end)

# #1145 plan r4: native source for picked asset saves, multi-file (option D), stateless fill

## Summary

- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1145-plan`, HEAD `f2133bca9` (as recorded by Gate 1 round 2; not re-run here). Applies MC-6600..6607 and MC-6609 (MC-6608 superseded), both MC-6603 clarifications (inlays in; save dialog and restore/copy inlay writers to #1185), and Gate 1 round 2 (G1 substantive, G2-G7 editorial).
- Order: **S** (TS-only disk-full text) → **G0** (device row, no code) → **K** (Kotlin multi-URI capture; rows on K's branch APK before K merges) → **A** (Rust stateless fill) → **B** (page wiring plus a MEASURE-only asset-save meter; MC-6605 rows on B's branch MEASURE APK before B merges) → **C** (remaining pickers).
- Mechanism (A+B) unchanged from r3: an empty chunk 0 creates the writer's temp; one stateless Rust command checks the URI, then fills and hashes the temp; the page notes the key, then `writer.finish(key)` checks the length and keeps or renames.
- New in r4 (G1): MEASURE-only `storage/nativeAssetMeter.ts` (route switch, piece knob, `__risuAssetSaveMeter`). Every device row reads by value over CDP, never the console (every vite build strips `console.*`).
- No open product question.

## Changes from r3

1. G1: B gains `storage/nativeAssetMeter.ts` (knobs `risu-measure-native-asset`, `risu-measure-asset-piece`; global `__risuAssetSaveMeter`), AM1-AM6 and mutants. DB and C rows read the global; DB-6 names the deciding ratio. G0 and K need no MEASURE surface (CDP return values).
2. G2: STATUS is plan ready. P1 is deleted and the out-of-scope bullet cites the second MC-6603 clarification and #1185.
3. G3: A's reload paragraph is corrected (a running fill normally keeps its temp past the walk). DB-3 also records the temp before the cold start.
4. G4: `still_ours` is stated as an optimisation, and the finish append fails with ENOENT anyway. New RF17 covers short reads.
5. G5: B extracts an exported `assetKeyFor(digest, fileName)`, used by `saveAssetFromPieces`, `saveAssetBytes` and the native branch.
6. G6: RF14 is labelled "guard". SF4b is noted as not a compatibility guard.
7. G7: K-1 repeats "no import may be running".

## Requirements and scope

In scope:
- Android files picked through an opted-in UI picker, single or multi, that reach `saveAssetFromBlob` at or above `ASSET_PIECE_SAVE_MIN_BYTES` (16 MiB). Their bytes never cross the page-to-Rust bridge, the key is byte-identical to today's, and the lifecycle contracts hold (note before the decisive call, keep an existing file, temp cleanup).
- Opted-in sites:
  - B: `AssetInput.svelte` (picker `:172`, save `:191`);
  - C: `ModuleMenu.svelte` (`:319`/`:334`), `CharConfigPanel.svelte` (`:695`/`:710`, `:1081`/`:1095`), and `studio/assets/filePicker.ts` (save through `studioImport.svelte.ts:60-61`).
- Not opted in; they keep the page route (I9): `CustomBackgroundToggle.svelte:18/33`, `folderMenu.ts:145/168`, `persona.ts:31/42`.
- MC-6603/6609 text on every Tauri asset save (`rethrowStorageFull`) and on `writeInlay` (`inlays.ts:69-81`), for Android writes, desktop chunked writes and desktop small writes.
- MEASURE-only instrumentation for the rows of B and C (G1).

Out of scope:
- importers and a desktop arm (MC-6607);
- `BLOB_PIECE_BYTES` and the writer's piece pipeline (#1174; the meter's piece knob is MEASURE-only and changes no default);
- wake lock (MC-6606);
- Node-server disk-full (MC-6603 names the Tauri page route);
- the database save-failure dialog and the direct `writeAppInlay` callers (`inlayCopy.ts`, `rtbRestoreCopy.ts`, `inlayBackupImport.ts`): the second MC-6603 clarification (`Agents/mc/1145-plan.md:17`) sends them to follow-up #1185.

Authority:
- MC-6442; MC-6340 (ii) by analogy (MC-6607);
- MC-175/MC-350 (no stored-format change);
- MC-5480 (the page keeps its `File`);
- MC-5572 (adb picker taps);
- MC-058 (translator);
- MC-6600..6607 and MC-6609.

## Approach and stages

### Stage S: disk-full text, TS only (MC-6603, MC-6609); unchanged from r3

- New module `src/ts/storage/appStorageFull.ts`, exporting `isAppStorageFull(error)`:
  - It reads `errorText(error)`, plus `error.cause` one level down.
  - It matches the end-anchored `/\(os error (\d+)\)\s*$/`. This is the shape of `tauriByteTransport.ts:71-76` and `tauriAtomicWrite.ts:43-52`; the localized text is never read.
  - It compares the number with the set for the running family. The family comes from `osType()` in a try/catch, as `transportKind` does (`tauriByteTransport.ts:85-98`).
- Sets per family: `android`/`linux` {28, 122}; `macos`/`ios` {28, 69}; `windows` {112, 39, 1295}; any other family, none. These were REOPENED in r3 from libc 0.2.191, windows-sys 0.61.2 and std `sys/io/error`, and Gate 1 round 2 confirmed them for libc.
- Why the sets are not merged: 39 is ENOTEMPTY on Linux (the fake already emits it, `tauriFsFake.ts:255`), 69 is ESRMNT on Linux, 122 is ERROR_INSUFFICIENT_BUFFER on Windows, and 28 is ERROR_OUT_OF_PAPER on Windows. EDQUOT maps to the same text, the page-side equivalent of std's `StorageFull | QuotaExceeded`.
- Where the suffix comes from:
  - every `chunked_io` failure string (`:139, 155, 159, 182, 187`);
  - the Android `write_chunk` rejection (`lib.rs:111-116`);
  - plugin-fs 2.6.0 write errors (`commands.rs:1162-1167`, `error.rs:49-56`; confirmed by Gate 1 E7).
- Sites:
  - `rethrowStorageFull` (`globalApi.svelte.ts:492-500`) gains one arm after the quota arm. It reaches `saveAssetBytes` (`:421-425`) and `saveAssetFromPieces` (`:602`).
  - A shared `deviceStorageFullError(displayName, cause)` builds the error. B's native `storageFull` uses the same constructor.
  - `writeInlay` (`inlays.ts:76-78`) gains the same arm.
- Key `assetSaveDeviceStorageFull(fileName)` in `en.ts`, beside `:5011`. The text is as in r3. The translator writes the 7 locales, and localeParity runs in the same PR.
- Facts:
  - Tier 2, not a critical contract. Gate 2: native Sonnet reviewer plus the translator.
  - About 60 TS lines, 220 test lines and 8 locale entries.
  - Files: new `appStorageFull.ts`, `globalApi.svelte.ts`, `inlays.ts`, `src/lang/{en,ko,cn,zh-Hant,ja,vi,de,es}.ts`, and tests.
  - Device rows: none.
  - Serialization: none.

### Row G0: grant lifetime of a data URI (no new code)

On the Note 9 MEASURE APK already installed (record its commit), everything runs in **one CDP `Runtime.evaluate` per step** with `userGesture: true`, `awaitPromise: true` and `returnByValue: true`. Every result is the evaluate's return value; the console is not used.

1. **Precondition: no import may be running.** Each open replaces the import job (`native_import.rs:564-578`).
2. Arm through `window.__risuTaniumImportPickHost.arm(token)`. The legacy object is injected unconditionally (`MainActivity.kt:453`) and shares the process-wide capture with the channel path (`ImportPickBridge.kt:7-21`). If `arm` is not a function on that APK, G0 moves onto K's branch APK; that decision belongs to the row and is not an open item.
3. In the same evaluate, create a file input and `click()` it. Pick one synthetic 64 MiB file from the Documents provider with adb taps (MC-5572).
4. Call `__risuTaniumImportPickHost.take(token)`.
5. Call `window.__TAURI_INTERNALS__.invoke('native_import_open_uri', …)` and one `native_import_sample`, at once, after 30 s and after about 5 min. `@tauri-apps/api` `invoke` delegates to that global (`core.js:328`, main checkout node_modules). Each call is timed with `performance.now()` inside the expression.

Return `{ok|error, ms}` per call. Repeat for Downloads and media documents if the picker offers them.

G0 facts: device-runner subagent; diagnostic (no tier, no reviewer); **no MEASURE surface needed**.

### Stage K: Kotlin multi-URI capture (as r3 apart from rows)

- `ImportPickCapture` keeps the data URI and the ClipData list in order.
  - `take(token)` answers exactly as today (#1033).
  - New `takeAll(token)` answers the clip list if it is not empty, else `[dataUri]`, else `[]`.
  - Both share one one-shot capture.
- Caps: 64 URIs, 4096 characters per URI; otherwise `[]`. The caps go through:
  - `BridgeScope.importPickCommand` `takeAll`;
  - `encodeImportPickAllReply`;
  - `HostMessageListener` dispatch;
  - `ImportPickBridge.takeAll` (legacy object, JSON array string);
  - TS `importPickTakeAll`, with a 2 s bound and an array of 1..64 non-empty strings, else `[]`.
- The list matches wry's chooser array (`RustWebChromeClient.kt:422-429`, wry 0.57.1; INHERITED FROM Gate 1).
- Security (F6, unchanged):
  - Kotlin captures only URIs that passed `checkedActivityResult` (foreign `content:` only, `PickerResultPolicy.kt:40-67`).
  - Rust re-checks each URI with `check_target` before any open (I7).
  - The new commands return no source bytes. `native_import_sample` already exposes 8×4 KiB windows, so they add no read capability beyond #1033's.
  - The legacy object's frame exposure of URI strings is inherited and named in the PR.
- **K rows** run on K's branch APK before K merges, for the Documents, Downloads and media providers. They use the same one-evaluate, return-by-value method as G0, through `__risuTaniumImportPickHost.takeAll`. **No import may be running** (each `native_import_open_uri` replaces the import job; G7).
  - K-1: 3-file and 64-file picks of synthetic files with unique headers. For each clip URI, `native_import_open_uri` plus `native_import_sample(0)`, at once, after 30 s and after about 5 min, with each open's `ms`.
  - K-2 (DB-7): `input.files.length` against the URI count, and order. File i's first 4096 bytes (read in the same evaluate) are compared with URI i's sample.
  - K-3: a 1-file pick through the multi chooser.
  - **No MEASURE surface needed**: every value is computed inside the evaluate and returned by value.
- K facts:
  - Tier 2, security enforcement; Gate 2: opus-reviewer.
  - About 60 Kotlin lines plus 140 of tests; TS about 40 plus 80 of tests.
  - Files: `ImportPickCapture.kt`, `BridgeScope.kt`, `HostMessageListener.kt`, `ImportPickBridge.kt`, `ImportPickCaptureTest.kt`, `BridgeScopeTest.kt`, `src/ts/android/hostBridge.ts` and its test.

### Decision rule for A's shape (from the G0 and K rows; unchanged)

| Rows show | A's shape |
|---|---|
| Every URI opens and samples at once and after 30 s, for all three providers | **Stateless fill.** A 5-min failure only makes late files of a long pick fall back silently (MC-6601); the PR names it. |
| Opens succeed at once but fail at 30 s for any provider | Fallback branch: r2's open-early set (held descriptors, own slot, `close`, `busy`, `holds_temp` plus sweep hold), with F3. Designer revision of A and B. |
| Clip URIs do not open even at once | Stop; return to the maintainer under MC-6600. |
| K-2: count or order differs for a provider | That provider uses r2's two-way-unique size-and-window mapping through a stateless `probe(uris)`. Designer revision of B. |

### Stage A: stateless native fill

**Command** `native_asset_fill(key, id, uri, size, windows ≤ 8 × 4096)` in the new `src-tauri/src/native_asset.rs`, run on a blocking worker. The pure core is `fill_with(ops, opener, still_ours, …)`. Steps:

1. Android only (`cfg`), the inverse of `native_import.rs:1353`.
2. Refusals before any disk access:
   - the key starts with `assets/`;
   - `ungated_write_refusal(key)` and `resolve_key` (as `chunked_io.rs:228-231`);
   - `temp_name_for(id)` (`:40-47`); the temp is `parent(target)/risu-write-<id>.tmp`.
3. `check_target(uri, own)` before any open (`export_append.rs:22`; same order as `native_import.rs:571`).
4. The fill opens the **existing** temp for append. It never creates the temp or a directory. A missing temp gives `tempGone`, and a length other than 0 gives `tempState`. It records the temp identity through `still_ours`.
5. Source: opened read-only through `app.fs().open(FilePath::Url)` as `FileSource` (`native_import.rs:88, 1323-1327`). Failure gives `openFailed`. An `fstat` size different from `size` gives `mismatch`; a size above 1 GiB gives `overBound`.
6. Pre-copy: each page window is read from the source; any difference gives `mismatch`, with nothing appended.
7. Copy loop in 1 MiB pieces: read, then hash `update` over **exactly the bytes returned by that read** (short reads included; G4), then `write_all` to the temp. Bytes that overlap a window are compared on the way. `still_ours` is checked after each piece; a failure gives `tempGone`.
8. End: an EOF probe and an `fstat` re-check, then the windows re-read, then a final `still_ours`; a failure gives `changed`. **No `sync_all`**: assets are non-durable (`chunked_io.rs:179-184`).
9. Answer:
   - success: `{status:'ok', length, digest (64 lowercase hex), timings{open, read, hash, write, total}}`;
   - failure: `{status: reason, detail}`.
   - A source read error gives `sourceRead`. A temp write error of `ErrorKind::StorageFull | QuotaExceeded` gives `storageFull`; any other gives `writeFailed`. `detail` is the io display.
   - The fill never removes the temp.

**`still_ours` is an optimisation (G4).** It compares the path's dev and inode with the descriptor's (unix), and only device runs exercise the real function. Without it, a temp removed under a fill still fails cleanly: the finish `append` opens the temp by path (`durable_write.rs:175-176`) and gets ENOENT. All that `still_ours` saves is the I/O of the remaining pieces.

**Hash seam:** a private `AssetHasher` wraps `sha2 0.11`'s `Sha256`.
- sha2 0.11.3 uses runtime dispatch on aarch64 and x86, and its MSRV is 1.88 (confirmed by Gate 1 E8).
- Build check: host `cargo test`, `cargo check --target aarch64-linux-android`, and the APK build.
- `ring = "0.17"`, gated to Android, only if the aarch64 build fails. Never `asm`.
- The PR records `cargo tree -i sha2 --target aarch64-linux-android`.

**Seam with the page writer** (Gate 1 E1-E3: HOLDS):
- B adds `fillFromNative(fill)` to the chunk writer:
  1. Precondition: open, no pending piece, offset 0, Android kind; otherwise it throws before any call.
  2. It sends one empty non-last chunk 0 through `sendChunk` and sets `started`.
  3. It awaits `fill({key, id})`.
  4. On a rejection or a non-`ok` answer, it calls `removeTemp` (`abort_chunked`).
  5. On `ok`, it sets `offset = length` (safe integer) and **returns the answer**, so the caller gets the digest and the timings.
- `finish(key)` sends an empty last chunk at `offset`. `RealOps::append` refuses unless the temp length equals `offset` (`durable_write.rs:175-185`), and the temp is then discarded. Keep-existing and the rename are today's code.

**Reload during a fill (corrected, G3):**
- The page awaits the fill, so its own `abort` cannot interleave. Only a reload or kill leaves a fill running unowned.
- The new page's boot walk keeps every temp whose mtime is at or after arrival − 2 s (`app_fs.rs:102-108`; cutoff `:370`). A running fill appends 1 MiB at a time, and each append refreshes the mtime. So the walk **normally classes that temp `Newer` and keeps it**.
- The fill then usually runs to the end on the worker and leaves a full-size temp (≤ 1 GiB) that no one finishes. A later page's walk, or the next process start (cutoff process start, `app_fs.rs:276-286`), removes it.
- Only a fill stalled for more than 2 s (a slow provider open, the pre-copy reads) is unlinked by the walk. `still_ours` then stops it.
- This is MC-6602's "lost silently; the orphan is cleaned up later". No data is at risk: nothing finishes that temp.
- The current page's temps are created after its own walk, so no hold is needed. **I5 stays dropped:** it protected only a previous page's lost save.

**A facts:**
- Tier 2, critical (asset write lifecycle; native open of a page-named source). Gate 2: opus-reviewer.
- About 250-350 Rust lines plus about 380 test lines.
- Files:
  - new `src-tauri/src/native_asset.rs`;
  - `lib.rs` (`mod` and one handler);
  - `Cargo.toml` (`sha2 = "0.11"`);
  - new `src/ts/storage/tests/sha256Vectors.json` and its TS test.
- No `native_import.rs` edit, and no capability change.
- Device rows: none.
- Serialization: #1154 (`lib.rs`, `Cargo.toml`, `native_import.rs`). A starts after #1154 merges, or rebases before Gate 2.

### Stage B: page wiring and the asset-save meter

**Arming:** `selectSingleFileObject` and `selectMultipleFileObjects` take `{ nativeSource: true }` (`util.ts:94-108`). `selectFileByDom` arms in the same turn as `click()`, only when `isTauri && isAndroidTransport()` (`util.ts:264-331`; INHERITED FROM r2 and Gate 1).

**Pick set:** on `change`, `PickedSet { token, files }` is registered in a `WeakMap<File, PickedSet>` (new `storage/pickedNativeSource.ts`).
- `resolve()` is one memoised promise per set; it calls `importPickTakeAll(token)` once.
- If the URI count differs from `files.length`, the whole pick takes the page route. Otherwise `candidate(i) = uris[i]`.
- Lookalikes: picked files at or above 16 MiB of equal size are compared at the `sampleOffsets(size)` windows (`nativeImport.ts:302`, exported) with a local byte compare. Equal pairs are both excluded.
- `disabled` is set after the first native failure.

**Key helper (G5):** extract one exported `assetKeyFor(digestHex, fileName)` returning `assets/${digestHex}.${assetExtensionOf(fileName)}` (`assetExtensionOf` is at `globalApi.svelte.ts:510-518`). Use it:
- at `saveAssetFromPieces` (`:588`);
- at `saveAssetBytes` (`:397-404`), where it replaces the duplicated extension code (same rule: same regex, `png` default);
- in the native branch.

PB2 and the existing `saveAsset` tests guard the result.

**Native branch:** in the new `storage/nativeAssetSave.ts`, `attemptNativeSave(file, fileName, {note, keyFor, store})`, called by `saveAssetFromBlob` (`:659-688`):
- When it runs: after `assertBlobWithinAssetLimit` (`:664`, F4) and the `openWriter`/threshold gate (`:665`), for a registered `File` on Android whose writer offers `fillFromNative`, and only when the meter's route switch is not `off`.
- It returns `{kind:'saved', key, timings}` or `{kind:'fallback', reason}`, or it throws (storage full).
- Steps:
  1. `resolve()`; with no candidate, `fallback` with reason `noCandidate`, `countMismatch`, `lookalike` or `disabled`.
  2. `beginChokePoint('asset')`; `store.openWriter('assets/incoming-<uuid>')`. The optional `fillFromNative` member is added to `PieceWriter` (`contract.ts:83-96`).
  3. Read the 8 windows from the `File`; `writer.fillFromNative(…invoke('native_asset_fill', …))`.
  4. On `ok` with `length === file.size` and a valid digest: `key = keyFor(digest, fileName)`, `await note(key)`, `writer.finish(key)`, then `saved`.
  5. `storageFull`: throw `deviceStorageFullError(displayName, …)`, with no page-route retry; the set is disabled.
  6. Any other failure (non-`ok`, malformed answer, invoke rejection, finish failure): the temp is removed or aborted, the set is disabled, and the result is `fallback` with the status or `invoke`/`malformed`/`finish` as the reason. The reason also goes to the console (MC-6601; stripped in every build, so the meter is the only readable record).
  7. `finally`: `endInFlight`.
- After a `fallback`, `saveAssetFromBlob` continues on today's page route for this file. Later files of the pick also take it (MC-6604).
- Concurrency (F3): concurrent saves share `resolve()`, and each has its own writer id and temp.

**Meter, MEASURE only (G1), new `src/ts/storage/nativeAssetMeter.ts`:**
- It follows the `nativeImport.ts:79-131` pattern: pure parsers take `measure` as their first argument, and the readers call them only as `MEASURE ? parse(true, readKnob(KEY)) : default`. `MEASURE` is imported from `process/memory/measureFlag.ts:9`.
- Knobs (localStorage, read at each save):
  - `risu-measure-native-asset`: `off` skips `attemptNativeSave` entirely (no `takeAll`, no fill); anything else is normal. Parser: `nativeAssetRouteKnob(measure, raw): 'off' | null`.
  - `risu-measure-asset-piece`: `4` or `8` sets the page route's piece size to 4 or 8 MiB, anything else is the default. Parser: `assetPieceKnob(measure, raw): number | null`. In `saveAssetFromBlob`: `pieceBytes = options.pieceBytes ?? (MEASURE ? assetPieceKnob(true, …) ?? BLOB_PIECE_BYTES : BLOB_PIECE_BYTES)`. Because the native branch falls back into the same slicing code, the knob sizes both the plain page route and the native fallback. A caller's explicit `pieceBytes` wins.
- Global `__risuAssetSaveMeter` with `last()`, `all()` and `reset()`; ring of 1000; installed lazily on the first record. `installAssetSaveMeter(target = globalThis)`, as `commitMeter.ts:72-74, 204`.
- One record per `saveAssetFromBlob` call: `{ route: 'native' | 'page' | 'whole', reason: string | null, size, pieceBytes | null, key | null, outcome: 'ok' | 'threw', ms, rust: {open, read, hash, write, total} | null }`.
  - `whole` is the existing `< threshold` or no-`openWriter` path.
  - `reason` is `forcedOff` when the switch was `off`, the fallback reason after a native fallback, `storageFull` on that throw, and `null` otherwise.
  - `ms` runs from entry to return or throw (`performance.now()`), as `nativeImport.ts:507`.
- Recording happens in `saveAssetFromBlob` only inside `if (MEASURE) { try { … } catch {} }`. A meter failure never reaches the save, and a normal build folds the call and drops the module and the global name (as `commitMeter.ts:5-9`). The `console.log` line is optional and is never the row's source.

**B facts:**
- Tier 2, critical. Gate 2: opus-reviewer.
- About 330 TS lines plus about 560 test lines.
- Files:
  - `globalApi.svelte.ts`;
  - `storage/tauriByteTransport.ts` (`fillFromNative` only);
  - `storage/store/contract.ts`;
  - new `storage/nativeAssetSave.ts`, `storage/pickedNativeSource.ts` and `storage/nativeAssetMeter.ts`;
  - `util.ts`;
  - `ChatScreens/AssetInput.svelte`;
  - `storage/tests/tauriChunkFake.ts` (a `native_asset_fill` emulation built like the Rust command: it refuses a missing or non-empty temp, appends to the existing temp, returns a node:crypto digest, statuses and fixed `timings`);
  - tests, including the new `storage/tests/nativeAssetMeter.test.ts`.
- Device rows: DB-1..DB-7 on B's branch MEASURE APK (`VITE_RISU_MEASURE=1`, release-signed) before B merges.
- Serialization: #1174 edits `tauriByteTransport.ts` and possibly `BLOB_PIECE_BYTES`. Whichever lands second rebases. MC-6605 is measured against main at B's run (MC-6609).
- **The stage-B handoff text must state (F9):** if the MC-6605 rows fail, B is parked, and A and K stay merged but unreachable pending a maintainer ruling on revert.

### Stage C

- Opt-in at `ModuleMenu.svelte:319`, `CharConfigPanel.svelte:695, 1081` and `studio/assets/filePicker.ts`.
- Tier 1; Gate 2: native Sonnet; about 20 lines. No meter change, since every site saves through `saveAssetFromBlob`.
- Device rows: C-1..C-4, one save of a 17 MiB synthetic file per site. The route is read from `__risuAssetSaveMeter.last()` over CDP and must be `native` with `reason: null`.

### Failure table (stateless shape)

| Step | Failure | Left on disk | Outcome |
|---|---|---|---|
| gate (Android, registered File, limit, ≥16 MiB, `fillFromNative`, switch not `off`) | not met | nothing | page route |
| resolve | empty, count mismatch, lookalike, disabled | nothing | silent page route (MC-6601) |
| chunk 0 | any | Rust removes only a temp it created | page route |
| fill | refused, tempGone, tempState, openFailed, overBound, mismatch, changed, sourceRead, writeFailed | temp removed by `abort_chunked` | set disabled; this and later files use the page route (MC-6601, MC-6604) |
| fill | storageFull | temp removed | new text (MC-6603), no retry; earlier files stay |
| note, then finish | length or rename error | temp removed by Rust | page route |
| reload or kill | | full temp usually kept by the next page's walk; removed by a later walk or at process start (G3) | lost silently (MC-6602) |

## Expected files

Listed per stage above. Locales: S only. Capabilities JSON: none.

## Invariants and compatibility

- I1: key = `assets/` + lowercase hex SHA-256 of the stored bytes + `.` + `assetExtensionOf(fileName)`. Rust hashes exactly the bytes each read returned and appended, the finish length check binds the count, and every route builds the key through `assetKeyFor`.
- I2: note and settle before `writer.finish(key)`.
- I3: an existing target is never replaced.
- I4: the fill never creates or removes a temp.
- I6: the import slot is never touched; #1033 `take` answers as today.
- I7: a URI refused by `check_target` is never opened. Kotlin captures only checked foreign `content:` URIs (≤ 64, ≤ 4096 characters). The fill writes only under `assets/`.
- I8: no persisted format and no new persisted state or temp pattern (MC-350, MC-5482). The meter's knobs are MEASURE-only localStorage reads; nothing is written.
- I9: non-Android pages, pickers that do not opt in, and files under 16 MiB behave as today, apart from S's text.
- I10: a file is filled only from URI i of an equal-count pick, after size and windows match in Rust, with no lookalike sibling.
- I11: after the first native failure of a pick, the rest of that pick uses the page route.
- I12 (S): the disk-full match is end-anchored, numeric and per family; a browser `QuotaExceededError` keeps MC-754's text.
- I13 (G1): with `MEASURE` false, no knob is read, `pieceBytes` defaults as today, the native branch is never skipped by a knob, and no global is installed. A meter failure never changes a save's result.

## Acceptance scenarios

- S1: a 2-file pick of 17 MiB files saves with no non-empty `write_chunk`, and the keys equal the page route's.
- S2: note before finish; a held deletion settles before finish.
- S3: an existing identical asset is kept.
- S4: each refusal, mismatch, lookalike or count difference takes the page route and leaves no temp.
- S5: a disk-full error on any Tauri family's write maps to the new text, for assets and `writeInlay`; other numbers and the browser quota error do not.
- S6: no effect on an import job or on `take`.
- S7: an abort or a sweep that removes the temp stops a fill or fails its finish cleanly.
- S8: partial failure: earlier files stay; the failed file and later files use the page route.
- S9: the Rust digest equals `Sha256`, `crypto.subtle` and `node:crypto`, including under short reads.
- S10: Kotlin caps, token binding, one-shot.
- S11: an over-limit File is refused before any native call.
- S12: concurrent saves of one pick resolve once.
- S13: MEASURE build: the switch forces the page route, the piece knob sizes both page paths, and every save leaves one record with route, reason and timings. In a normal build none of this exists.
- S14: G0, K, DB, C and MC-6605 rows, all read by value over CDP.

## Required tests

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| SF1 | S5 | regression reproducer, DESIGNED, NOT DEMONSTRATED | base `f2133bca9`, Android wire: `saveAssetFromBlob(17 MiB File)`; chunk 1 rejects `failed to write <dir>/risu-write-<id>.tmp: No space left on device (os error 28)`. Expects `AssetStorageFullError` (class, then text); on the base the raw string escapes. | `tauriChunkFake` `ChunkFault`, string in the `chunked_io.rs:159` format |
| SF2 | S5 | regression reproducer, DESIGNED, NOT DEMONSTRATED | same base, desktop Windows, 17 MiB: `write_chunk_raw` `Outcome::Error … (os error 112)`; fails as SF1 | `tauriDesktopFake` |
| SF3 | S5 | regression reproducer, DESIGNED, NOT DEMONSTRATED | same base, desktop 1 MiB `saveAsset`: plugin-fs `writeFile` rejects with `OS_ERROR_DISK_FULL`; fails as SF1 (MC-6609) | `tauriFsFake.ts:87` |
| SF4 | I12 | compatibility guard (passes before and after) | | Android/Linux 39 and 69 stay raw; Windows 28 stays raw; macOS 122 stays raw |
| SF4b | S5 | guard (fails on the base because nothing maps; not a compatibility guard) | | macOS 69, Linux 122, Windows 39 and 1295 map; a string error and an `Error` with that `cause` both map |
| SF5 | S5 | compatibility guard (passes before and after) | | `DOMException('QuotaExceededError')` gives the browser text |
| SF6 | S5 | regression reproducer, DESIGNED, NOT DEMONSTRATED | same base: `postInlayAsset` 17 MiB on Android with the SF1 fault; expects an `Error` whose `cause` is the raw rejection and whose message lacks `(os error`; on the base the raw string escapes | as SF1 |
| SF7 | I12 | guard | | `(os error 280)` and `(os error 28) then text` do not map |
| SF8 | S5 | compatibility guard (passes before and after) | | `AssetSourceChangedError` with a disk-full cause stays one |
| LP | S5 | compatibility guard | | localeParity, key in 8 files |
| TV1 | S9 | guard | | `sha256Vectors.json` (empty, `abc`, 1 MiB, 4 MiB ± 1, 9 MiB seeded) against node:crypto, `Sha256`, `subtle` |
| RF1 | S9 | guard (Rust) | | the same vectors through `AssetHasher` (`include_str!`) |
| RF2 | S1 | guard | | chunk 0 by `write_chunk_final_with(0, empty, !last)`, fill, then `write_chunk_final_with(size, empty, last, final)`: exact bytes, digest equal |
| RF3 | S7 | compatibility guard (existing append rule; passes before and after) | | temp one byte longer than the reported length: the final chunk errs, temp gone |
| RF4 | I4 | guard | | missing temp gives `tempGone`; opener panics if called |
| RF5 | I4 | guard | | non-empty temp gives `tempState`; nothing appended |
| RF6 | S7 | guard | | `still_ours` false after piece 2 gives `tempGone`; source reads ≤ 3 pieces |
| RF7/RF8 | S4 | guard | | `fstat` size ≠ `size`, or a pre-copy window differs: `mismatch`, 0 bytes appended |
| RF9/RF10 | S4 | guard | | growth or shrink; a window flipped after its read: `changed` |
| RF11 | S5 | guard | | append `StorageFull`, `QuotaExceeded`, host raw code: `storageFull`; `Other`: `writeFailed` |
| RF12 | I7 | guard | | own provider, `file:`, 4097-character URI: refused; opener panics if called |
| RF13 | I7 | guard | | key `database/x`, a gated key, a bad id: refused before disk access |
| RF14 | S6 | guard (the fill command does not exist on the base) | | import slot with a planned job: `slot_holds_job`/`copied_bytes` unchanged by a fill |
| RF15 | I1 | guard | | sizes 1, piece−1, piece, piece+1 |
| RF16 | I4 | guard | | ops fake: no `sync_file`, `create_empty` or `create_dir_all` during a fill |
| RF17 | S9, I1 | guard (G4) | | a `RangeSource` fake that returns 1-byte reads, then odd lengths (7, 4093, 1 MiB−3) over a 3 MiB+5 seeded source: digest equals the SHA-256 of the bytes in the temp and of the source; `length` equals the size |
| WF1 | S1 | guard | | `fillFromNative`: empty non-last chunk 0, `fill({key,id})`, `finish(k)` sends an empty last chunk at `offset = length`; file at k; the answer is returned |
| WF2 | S7 | guard | | fill rejects or answers non-`ok`: `abort_chunked(key,id)` sent; `write` then throws |
| WF3 | S7 | guard | | fake fill appends L, reports L+1: `finish` rejects, temp gone |
| WF4 | I9 | guard | | after a `write`, or on desktop kind: throws before any invoke |
| KC1-KC4, BS1, HB1 | S6, S10 | as r2 (KC4 compatibility guard, `severalClipItemsOrACancelCaptureNothing`, passes before and after) | | as r2, plus `ImportPickBridge.takeAll` returns the same list as the channel reply |
| PB1 | S1 | regression reproducer, DESIGNED, NOT DEMONSTRATED | base `f2133bca9`: `selectMultipleFileObjects(exts,{nativeSource:true})`, Android mocked; `vi.mock` of `hostBridge` adds `importPickTakeAll` (2 URIs in pick order); the fake has `native_asset_fill`. Save both. "Non-empty `write_chunk` count 0" fails (got 10); "2 fills" fails (got 0) | jsdom Files from seeded bytes; fake per B's files |
| PB2 | I1 | compatibility guard (passes before and after) | | same bytes, native and page route, and `saveAsset`: same key, including the no-name `png` default and a 17-character extension |
| PB3 | S2 | guard | | the fake records `listAssetsWrittenThisPage` at the final chunk; a held deletion resolves first |
| PB4 | S4 | guard | | `takeAll` `[]`, count ≠, fill `mismatch`/`openFailed`, malformed: page route, no temp |
| PB5 | S5 | guard | | fill `storageFull`: new text; no non-empty `write_chunk` for that file |
| PB6 | S8 | guard | | 3 files, file 2 `sourceRead`: file 1 native, files 2-3 page route, no fill for file 3 |
| PB7, PB8, PB10 | I9, S6 | compatibility guards (pass before and after) | | 15 MiB whole read; desktop and non-opted pickers never arm; Load Backup still calls `importPickTake` |
| PB9 | S2 | guard | | `chokePointInFlight('asset') === 1` during the fill |
| PB11 | S11 | guard | | registered File above `pickedAssetLimitBytes`: `AssetTooLargeError`, no `takeAll`, no fill |
| PB12 | S12 | guard | | two saves started together: 1 `takeAll`, 2 fills with distinct ids; file 1's failure does not abort file 2's fill |
| PB13 | I10 | guard | | two 17 MiB files with equal windows, different bytes: neither filled; keys equal the page route's |
| PB14 | I10 | guard | | URIs reversed, different sizes: `mismatch`, set disabled, both page route, keys correct |
| PB15 | I7 | guard | | a 1 MiB file in the pick: its URI is never sent |
| AM1 | S13, I13 | guard | | parsers: `nativeAssetRouteKnob(false,'off')` null; `assetPieceKnob(false,'8')` null; with `true`: `off`, `4`, `8` parsed; `on`, `3`, `16`, `''`, null ignored |
| AM2 | I13 | guard | | `MEASURE` mocked false (`measureBox` pattern, `nativeImport.test.ts:10-16`), knobs set to `off` and `8`, global deleted first: the 17 MiB pick still fills natively; a 17 MiB non-registered File's non-empty `write_chunk` payloads are 4 MiB (decoded); `__risuAssetSaveMeter` stays undefined |
| AM3 | S13 | guard | | `MEASURE` true, `off`: no `takeAll`, no fill, page route; record `{route:'page', reason:'forcedOff'}` with the page route's key |
| AM4 | S13 | guard | | `MEASURE` true, piece `8`: plain page route and a native fallback (`mismatch`) both send 8 MiB payloads; records carry `pieceBytes: 8 MiB`; explicit `options.pieceBytes` wins over the knob |
| AM5 | S13 | guard | | one record per save: native ok `{route:'native', reason:null, rust: fake timings, key, outcome:'ok'}`; fallback `{route:'page', reason:'mismatch', rust:null}`; 1 MiB `{route:'whole'}`; storageFull `{route:'native', reason:'storageFull', outcome:'threw'}`; `size` equals `file.size`; `ms ≥ 0`; `reset()` empties; ring caps at 1000 |
| AM6 | I13 | guard | | a record sink that throws: the save still returns its key, and a failing save still throws its own error |
| D1 | I13 | diagnostic (optional, B's Gate 2) | | a non-MEASURE `vite build` bundle contains none of `risu-measure-native-asset`, `risu-measure-asset-piece` or `__risuAssetSaveMeter`; the MEASURE build contains them |

**Device rows** (Note 9, release-signed MEASURE APK, synthetic files, adb picker taps per MC-5572; one device-runner subagent per run). Every value is read by **CDP `Runtime.evaluate` with `returnByValue`**: from `__risuAssetSaveMeter.all()` for saves, and from the evaluate's own return for G0/K and listings. Never from the console.
- G0, K-1..K-3: above.
- DB-1: single and 3-file picks, Documents and one media provider, through `AssetInput`. Pass needs one record per file with `route:'native'` and `reason:null`. This is the engagement proof (advisor DO-NOT: an MC-6605 pass alone is not proof).
- DB-2: `risu-measure-native-asset=off` set over CDP; save file F; record `{route:'page', reason:'forcedOff', key:K}`. Remove the switch and save F again: record `{route:'native', key:K}`, and the existing file is kept.
- DB-3: reload mid-fill of a 256 MiB file. List `assets/` over CDP (plugin-fs `read_dir` with base AppData, the call `tauriFilesStore.ts:155-157` already makes), returned by value, after the reload and again after the fill's expected end. Then cold-start and list again: no `risu-write-*.tmp` (MC-6602). Record whether the temp was present after the reload (G3 expects yes).
- DB-4: 3 × 64 MiB, Documents, end to end: three records `route:'native'`.
- DB-5: screen off during a 256 MiB native save: the record's `ms` and `rust.total`, plus `dumpsys power` over adb (MC-6606, 20 s).
- DB-6 (MC-6605): 6 distinct 64 MiB synthetic files (unique seeds, so no save hits keep-existing), Documents, through `AssetInput`, in interleaved order. 3 native saves (switch unset) and 3 page saves (switch `off`, piece knob **unset**), followed by 3 page saves at the other piece size.
  - **Deciding ratio:** median `ms` of the native records over median `ms` of the page records with the piece knob unset. With the knob unset, the page route is main's default at B's run (B is rebased on main; MC-6609). Pass is a ratio ≤ 0.5.
  - The other piece size (8 MiB while main's default is 4 MiB; 4 MiB if #1174 has made 8 the default) is recorded for margin only. Each record's `pieceBytes` confirms the knob took effect.
  - Also recorded: `rust` timings, 256 MiB and the media provider, with no stall timeout.
- DB-7: K-2 confirmed end to end. The records' `size` and `key` match each picked file in order.
- C-1..C-4: Stage C above.
- PC rows: none.

## Mutants to kill

| Mutant (one rule broken) | Test that must fail |
|---|---|
| unix set drops 28 / Windows drops 112 / macOS uses 122 | SF1 / SF2, SF3 / SF4b |
| families merged (39 maps on Android) | SF4 |
| matcher not end-anchored | SF7 |
| matcher ignores string errors | SF1 |
| app match uses the browser key / quota uses the new key | SF1 / SF5 |
| `writeInlay` arm missing | SF6 |
| fill creates a missing temp | RF4, RF16 |
| pre-copy window check skipped | RF8 |
| EOF probe or `fstat` re-check skipped / post-copy re-read skipped | RF9 / RF10 |
| `still_ours` check removed | RF6 |
| hash updates over the full buffer length instead of the read count | RF17 |
| QuotaExceeded not classified / storageFull as `writeFailed` | RF11 / RF11, PB5 |
| `check_target` after the opener | RF12 |
| key outside `assets/` accepted | RF13 |
| fill touches the import slot | RF14 |
| fill syncs the temp | RF16 |
| hash piece-boundary off-by-one | RF15, RF1 |
| `fillFromNative` leaves `started` false / offset 0 | WF2 / WF1 |
| finish before note | PB3 |
| native branch before the limit check | PB11 |
| `resolve` not memoised | PB12 |
| failure does not disable the set | PB6 |
| `storageFull` retried on the page route | PB5 |
| lookalike exclusion dropped | PB13 |
| always `uris[0]` | PB1, PB14 |
| native key built inline from `file.name`'s extension, not `assetKeyFor` | PB2 |
| native branch never taken | PB1 |
| knob parser ignores `measure` (route or piece) | AM1, AM2 |
| reader skips the `MEASURE ?` gate (knob read in a normal build) | AM2 |
| meter global installed outside `if (MEASURE)` | AM2 |
| `off` ignored (native still attempted) | AM3 |
| piece knob applied only to the plain page route, not the native fallback | AM4 |
| knob overrides an explicit `options.pieceBytes` | AM4 |
| fallback reason not recorded / route recorded as `native` after a fallback | AM5 |
| Rust timings not copied into the record | AM5 |
| meter exception propagates into the save | AM6 |
| K mutants (cap, token, one-shot, `take` first of N) | KC2, KC3, KC4, HB1 (as r2) |

## Risks and trade-offs

- Gain, ESTIMATED (advisor table): 64 MiB from about 10 s to about 0.65-1.4 s. 8 MiB page pieces alone give about 1.4-1.5x. If #1174's overlap lands first, the margin shrinks. DB-6 decides on main's default and shows the other piece size.
- F9: if the MC-6605 rows fail, B is parked, and A and K stay merged but unreachable pending a maintainer ruling on revert. The cost is maintenance only (no new read capability). The same text goes into the stage-B handoff.
- Grant lifetime (U1) and provider behaviour (U2) stay UNKNOWN until G0 and K; the decision rule routes each outcome.
- Order is INFERRED from wry plus Chromium. A wrong order gives `mismatch` and the page route, never a wrong key (PB14).
- `fillFromNative` collides with #1174 on the writer and adds a state transition, guarded by WF1-WF4.
- The meter puts MEASURE-only code in the save entry, gated like `nativeImport.ts`. Fold-away rests on the `MEASURE` constant (`measureFlag.ts:1-9`) and AM2; D1, the only build-level check, is optional.
- The real `still_ours` and provider short reads run only on the device; RF6 and RF17 pin the rules through seams (G4).
- A reload mid-fill leaves a full temp (≤ 1 GiB) until a later walk or restart (G3), accepted under MC-6602; DB-3 records it.
- Rust tests are not in CI (`ci.yml` has no cargo job). A's and K's Gate 2 must see the session's `cargo test`, Gradle unit-test and aarch64 build output.
- A second `sha2` major may enter the build (recorded from `cargo tree`). `sha2 0.11` might fail the NDK build; the fallback is `ring`, gated to Android.

## Finding dispositions

| Finding | Disposition |
|---|---|
| G1 MEASURE surface for MC-6605 and engagement | ADDRESSED: `nativeAssetMeter.ts` in B; AM1-AM6 plus 10 mutants; DB and C rows read the global by value; DB-6 names the deciding ratio (MC-6609). G0 and K need no MEASURE surface (row G0, stage K). |
| G2 STATUS and P1 stale | ADDRESSED: STATUS is plan ready; P1 deleted; out-of-scope cites `Agents/mc/1145-plan.md:17` and #1185. |
| G3 reload mid-fill text | ADDRESSED: A's paragraph and the failure table corrected (`app_fs.rs:102-108`); DB-3 records the temp after the reload and before the cold start. |
| G4 `still_ours` / short reads | ADDRESSED: stated as an optimisation, with finish's ENOENT as the backstop (`durable_write.rs:175-176`); RF17 plus mutant. |
| G5 key helper | ADDRESSED: exported `assetKeyFor` used at `:588`, `:397-404` and the native branch; PB2 widened. |
| G6 RF14/SF4b labels | ADDRESSED. |
| G7 K-1 import precondition | ADDRESSED: in the K rows and in G0 step 1. |
| Round 1 F1-F10, advisor 1-6 and strategy | Carried unchanged from r3 (Gate 1 round 2: all APPLIED). |

## Premises

- REOPENED this session (worktree `1145-plan`, read-only):
  - `vite.config.ts:31-33`;
  - `commitMeter.ts:1-74, 204-226`;
  - `measureFlag.ts:1-47`;
  - `nativeImport.ts:60-139` and its MEASURE grep (`:20, 127, 131, 503-522`);
  - `nativeImport.test.ts:1-30` plus the knob grep (`:153-161`);
  - `importBench.ts:1-60`;
  - a grep of `src/ts` for `__risu*` globals;
  - `hostBridge.ts:540-619`;
  - `ImportPickBridge.kt:1-21`;
  - `MainActivity.kt:443-453` (grep);
  - `globalApi.svelte.ts:392-427, 433, 510-518, 560-688`;
  - a grep of `saveAssetFromBlob` callers;
  - `durable_write.rs:168-187`;
  - `app_fs.rs:98-110`;
  - `tauriFilesStore.ts` `readDir` grep;
  - main checkout `node_modules/@tauri-apps/api/core.js:328` (installed version not compared with a lock; the device runner checks the global exists).
- INHERITED FROM r3 / Gate 1 round 2 (E1-E9, 20/20 match): S sources and constants, the writer seam, `chunked_io`/`lib.rs`/`native_import.rs` sites, `inlays.ts`, `util.ts`, `AssetInput.svelte`, sha2 0.11.3, plugin-fs 2.6.0, libc 0.2.191.
- INHERITED FROM SIZING: the call-site table; export and import key handling; the capability-file conclusion; the measured device rates; the #1154 overlap; no persistable grant.
- Resolved versions INHERITED FROM Gate 1 (main checkout lock): wry 0.57.1, tauri-plugin-fs 2.6.0.

## Open items

Orchestrator only:
- #1154 merge state before A.
- #1174 ordering against B's writer hunk and `BLOB_PIECE_BYTES`. That ordering decides which piece size DB-6 treats as main's default.
- Route a designer revision of A and B only if a non-stateless branch of the decision rule fires.

Artifacts: this file only. No repository write, build, test or device run.

## Amendments from Gate 1 round 3 (binding; recorded by the gate owner)

Gate 1 round 3 (`gate1/gate1-report-3.md`, fresh opus-reviewer) returned [EDITORIAL] on r4 and closed G1-G7. The plan is accepted with these amendments, which are the reviewer's own fixes H1-H5. Where they disagree with the text above, they win.

- **A1 (H1, DB-6).** DB-6 uses 9 distinct 64 MiB synthetic files with unique seeds, one per save (3 native, 3 page route at the default piece size, 3 page route at the other piece size), so no save hits keep-existing.
- **A2 (H2, AM2 and AM4).** The piece-size assertions read "no payload above 4 MiB, and the first four payloads exactly 4 MiB" for a 17 MiB file at 4 MiB pieces (payloads 4, 4, 4, 4, 1 MiB; the last piece goes as the final chunk at `finish`), and "no payload above 8 MiB, the first two exactly 8 MiB" at 8 MiB pieces (8, 8, 1 MiB).
- **A3 (H3, meter record).** A `saveAssetFromBlob` call that throws before a route is chosen (`assertBlobWithinAssetLimit` throwing `AssetTooLargeError`) makes no meter record; the meter promise is "one record per call that reaches route selection". AM5 pins that an over-limit call leaves the record count unchanged.
- **A4 (H4, knob parser).** `assetPieceKnob` returns bytes: `4` gives 4194304, `8` gives 8388608, anything else gives `null`. AM1 asserts those byte values.
- **A5 (H5, detail restored from r3).**
  - `sha256Vectors.json` holds seeds, lengths and expected hex only; the bytes come from one shared xorshift rule implemented in TS and in Rust, so no large fixture is stored.
  - Only the chunk writer gets `fillFromNative`, so the Node server store is unaffected.
  - If #1174 changes the writer's offset or pending model first, `fillFromNative` follows that model.
  - Disabling the picked set (its `disabled` flag) never stops a fill that is already running (PB12).
  - Seam step 4: on failure the fill records the failure in the writer, so the writer's next `write` or `finish` throws (WF2).
