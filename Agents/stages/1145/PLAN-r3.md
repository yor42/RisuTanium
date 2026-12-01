STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #1145 plan r3: native source for picked asset saves, multi-file (option D), stateless fill

## Summary

- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1145-plan`, HEAD `f2133bca9` (git log), status only `?? Agents/mc/1145-plan.md`. Applies MC-6600..6607 and MC-6609 (MC-6608 superseded), Gate 1 round 1 (F1-F10), the advisor's challenge and the orchestrator's dispositions 1-8.
- Order: **S** (TS-only disk-full text) → **G0** (device row, no code) → **K** (Kotlin multi-URI capture; its rows run on K's branch MEASURE build before K merges) → **A** (Rust stateless fill; shape fixed by G0+K rows) → **B** (page wiring; MC-6605 rows on B's branch APK before B merges) → **C** (remaining pickers).
- Mechanism (A+B): the page opens today's chunk writer for `assets/incoming-<uuid>`. It sends one empty chunk 0, which creates the temp through today's code. One stateless Rust command opens the candidate URI, checks size and the page's sample windows, and copies and hashes into that temp. The page then notes the key and calls `writer.finish(key)`, whose empty last chunk at `offset = file.size` checks the length, then keeps an existing file or renames. Finish, keep-existing, abort and sweep stay today's `chunked_io` code. No slot, held descriptors, `busy` or sweep hold.
- Mapping: pick order is the hint (file i ↔ URI i, equal counts only). Size and windows checked in Rust are the proof. Byte-identical lookalikes among the picked Files are excluded page-side before any native call. Only candidate URIs are opened.
- Disk-full (MC-6603/6609) is recognized page-side by the trailing `(os error N)` and the OS family, for asset saves and `writeInlay`. The native route classifies by std `ErrorKind` and carries that classification.
- One product question is open (P1: whether MC-6603 also covers the main-database save-failure dialog and the restore/copy inlay writers). It does not block S's asset and inlay scope.

## Changes from r2

1. Stage S is TS-only (MC-6609). No `storage-full:` prefix and no Rust classifier on the page route. A family-aware numeric suffix matcher sits in a new module, so S no longer touches `tauriByteTransport.ts` (#1174). Desktop small writes are now mapped. O1 is removed (F1). EDQUOT is handled per family (F2). `writeInlay` is mapped (F8, MC-6603 clarification).
2. Stage A is rewritten as the advisor's stateless "native fill of the chunk writer's temp". The r2 stateful pick set (`open_set`, slot, `close`, `busy`, `holds_temp`, `sweep_holds_assets`) is kept only as the named fallback branch, with its decision rule. I5 is dropped; the reason is under Invariants.
3. Mapping uses order as a hint, with proof by size and windows (disposition 5). The r2 two-way-unique `mapPickedSources` is kept only for the "order differs" branch of DB-7.
4. Hash: `sha2 = "0.11"` (default features, runtime-detected ARMv8 SHA2) behind one private seam, from the first commit. `ring` is gated to Android only if 0.11 fails the aarch64 build. Never `asm`. The native copy adds no file sync, matching the page route.
5. Order S → G0 → K(+rows) → A → B(+MC-6605) → C. No never-merge stack. F9 is stated in Risks and in the stage-B handoff text.
6. DB-6 records native against 4 MiB and 8 MiB page pieces (the `pieceBytes` MEASURE knob); `BLOB_PIECE_BYTES` is unchanged (MC-6609).
7. Every stage lists tier, reviewer, size, files, device rows ("none" where none) and serialization (F10).
8. New tests and mutants: F3 (memoised resolve, concurrent saves), F4 (limit check first), F7(c) (SF1 is now an end-to-end page reproducer, because S has no Rust change).

## Requirements and scope

In scope:
- Android files picked through an opted-in UI picker, single or multi, that reach `saveAssetFromBlob` at or above `ASSET_PIECE_SAVE_MIN_BYTES` (16 MiB). Their bytes never cross the page-to-Rust bridge, the key is byte-identical to today's, and lifecycle contracts hold (note before the decisive call, keep an existing file, temp cleanup).
- Opted-in sites:
  - B: `AssetInput.svelte:172`;
  - C: `ModuleMenu.svelte:319`, `CharConfigPanel.svelte:695, 1081`, `studio/assets/filePicker.ts`.
- Not opted in (small-image pickers; they keep the page route, I9; F5): `CustomBackgroundToggle.svelte:18/33`, `folderMenu.ts:145/168`, `persona.ts:31/42` (INHERITED FROM Gate 1 F5 / sizing.md:124).
- MC-6603/6609 text on every Tauri asset save (`rethrowStorageFull`) and on `writeInlay` (`inlays.ts:69-81`), on Android, desktop chunked writes and desktop small writes.

Out of scope:
- importers and a desktop arm (MC-6607);
- `BLOB_PIECE_BYTES` and the writer's piece pipeline (#1174);
- wake lock (MC-6606);
- Node-server disk-full (MC-6603 names the Tauri page route);
- the database save-failure dialog and the direct `writeAppInlay` callers, pending P1.

Authority: MC-6442, MC-6340 (ii) by analogy (MC-6607); MC-175/MC-350 (no stored-format change); MC-5480 (the page keeps its `File`); MC-5572 (adb picker taps); MC-058 (translator); MC-6600..6607, MC-6609.

## Approach and stages

### Stage S: disk-full text, TS only (MC-6603, MC-6609)

- **New module** `src/ts/storage/appStorageFull.ts`, exporting `isAppStorageFull(error)`:
  - It reads `errorText(error)`, and `error.cause` one level down, as `rethrowStorageFull` does for quota.
  - It matches `/\(os error (\d+)\)\s*$/`, the end-anchored shape of `MISSING_FILE_ERROR` (`tauriByteTransport.ts:71-76`) and `RETRYABLE_RENAME_ERROR`/`TEMP_ALREADY_EXISTS_ERROR` (`tauriAtomicWrite.ts:43-52`). The localized text is never read.
  - It compares the number with the set for the running family. The family comes from `osType()` of `@tauri-apps/plugin-os` in a try/catch, as `transportKind` does (`tauriByteTransport.ts:85-98`).
- **Disk-full numbers per family.** All REOPENED in libc 0.2.191 / windows-sys 0.61.2 registry source and in std `sys/io/error/{unix,windows}.rs`.

  | Family | Numbers | Which constants |
  |---|---|---|
  | `android`, `linux` | 28, 122 | ENOSPC 28; EDQUOT 122 (android `mod.rs:1106`, linux x86_64/aarch64) |
  | `macos`, `ios` | 28, 69 | ENOSPC 28; EDQUOT 69 (apple `mod.rs:2584`) |
  | `windows` | 112, 39, 1295 | ERROR_DISK_FULL 112, ERROR_HANDLE_DISK_FULL 39, ERROR_DISK_QUOTA_EXCEEDED 1295 |
  | anything else | none | |

- **Why the sets are per family and not merged** (unlike the 2|3 and 17|80 matchers):
  - 39 is ENOTEMPTY on Linux, and today's fake already emits `Directory not empty (os error 39)` on a remove (`tauriFsFake.ts:255`).
  - 69 is ESRMNT on Linux, 122 is ERROR_INSUFFICIENT_BUFFER on Windows, and 28 is ERROR_OUT_OF_PAPER on Windows.
- **EDQUOT handling (F2):** a quota failure maps to the same new text in every family. This is the page-side equivalent of std's `StorageFull | QuotaExceeded` (`unix.rs:113,123`; `windows.rs:56,58`).
- **Where the suffix comes from** (REOPENED):
  - Every `chunked_io` failure string ends in the io error display, including `create_dir_all` (`chunked_io.rs:139`, F7b, covered without a per-site change), create `:155`, append `:159`, flush `:182` and rename `:187`.
  - The Android `write_chunk` rejection is that string (`lib.rs:111-116`).
  - plugin-fs 2.6.0 ends its write errors with `{e}` (`commands.rs:1062, 1165`) and serializes `to_string()` (`error.rs:49`).
  - The std `Os` display ends `(os error N)`.
- **Mapping sites:**
  - `rethrowStorageFull` (`globalApi.svelte.ts:492-500`) gains one arm after the quota arm. `isAppStorageFull(error)` gives `AssetStorageFullError(language.assetSaveDeviceStorageFull(displayName), { cause })`. The existing order holds: `AssetStorageFullError` and `AssetSourceChangedError` pass first.
  - The arm reaches `saveAssetBytes` (`:421-425`, small writes, including desktop plugin-fs) and `saveAssetFromPieces` (`:602`).
  - A shared `deviceStorageFullError(displayName, cause)` builds the error, so B's native `storageFull` uses the identical constructor.
  - `writeInlay` (`inlays.ts:76-78`) gains the same arm with `language.assetSaveDeviceStorageFull(name)`. Its raw errors arrive unwrapped from `writeAppInlay` → store `write`/`writeBlob` (`inlayStore.ts:337-345`, `tauriFilesStore.ts:279-281`).
- **Key** `assetSaveDeviceStorageFull(fileName)` in `en.ts`, beside `:5011`. Proposed text: `"${fileName}" could not be saved because the device storage is full. Nothing was saved and your existing data is intact. Free up space on this device (for example, delete old chats, characters or backups, or other files) and try again.` The translator writes `ko, cn, zh-Hant, ja, vi, de, es`; localeParity runs in the same PR.
- **S facts:**
  - Tier 2, not a critical contract: no format, order or persisted-state change.
  - Gate 2: fresh native Sonnet reviewer, plus the translator for locales.
  - Size: about 60 TS lines, about 220 test lines and 8 locale entries.
  - Files: new `appStorageFull.ts`; `globalApi.svelte.ts`; `inlays.ts`; `src/lang/{en,ko,cn,zh-Hant,ja,vi,de,es}.ts`; tests.
  - Device rows: none. A real ENOSPC is not demonstrated; SF1-SF3 use the producers' exact strings.
  - Serialization: none. It no longer edits `tauriByteTransport.ts`.

### Row G0: grant lifetime of a data URI (no new code)
On the Note 9 MEASURE APK already installed (record its commit), over CDP:
1. Arm through the reachable host handle (`window.__risuTaniumImportPickHost.arm` or the channel; `hostBridge.ts:567-581`).
2. Open a file input with a user-gesture `Runtime.evaluate` and pick one synthetic 64 MiB file from the Documents provider with adb taps (MC-5572).
3. Take the URI (`importPickTake` semantics, `:587-616`).
4. Call `native_import_open_uri` and one `native_import_sample` at once, after 30 s and after about 5 min (`native_import.rs:1318-1368`). Each open replaces the import job; no import may be running.

Record success or error and the wall time of each open. Repeat for Downloads and media documents if the picker offers them. If no host handle is reachable from CDP on that APK, G0 moves onto K's MEASURE build (orchestrator item).

G0 facts: device-runner subagent; no tier or reviewer (diagnostic).

### Stage K: Kotlin multi-URI capture (INHERITED FROM r2 design, unchanged apart from rows)
- `ImportPickCapture` keeps the data URI and the ClipData list in order. `take(token)` answers exactly as today (#1033). New `takeAll(token)` answers the clip list if not empty, else `[dataUri]`, else `[]`. Both share one one-shot capture.
- Caps: 64 URIs and 4096 characters per URI, else `[]`. These go with `BridgeScope.importPickCommand` `takeAll`, `encodeImportPickAllReply`, `HostMessageListener` dispatch, `ImportPickBridge.takeAll`, and TS `importPickTakeAll` (2 s bound, array of 1..64 non-empty strings, else `[]`).
- That list matches wry's own rule for the chooser array (`wry-0.57.1 RustWebChromeClient.kt:422-429`, REOPENED: clip items in index order, else `parseResult`). The resolved wry version is INHERITED from Gate 1 (0.57.1).
- Security (F6):
  - Kotlin captures only URIs that passed `checkedActivityResult`, which accepts foreign `content:` only (`PickerResultPolicy.kt:40-67`).
  - Rust re-checks each URI with `check_target` before any open (I7): own provider, non-`content`, host-less, non-canonical, NUL and over-4096 are refused.
  - The new command accepts any URI that passes, exactly like `native_import_open_uri`, and returns no source bytes. `native_import_sample` already exposes 8×4 KiB windows of any such URI. The commands therefore add no read capability beyond #1033's.
  - The legacy object's frame exposure of URI strings is inherited and named in the PR.
- **K rows (on K's branch MEASURE build, before K merges), providers Documents, Downloads and media documents:**
  - K-1: 3-file and 64-file picks of synthetic files with unique headers. Call `takeAll`, then for each clip URI `native_import_open_uri` + `native_import_sample(0)` at once, after 30 s and after about 5 min, with the open wall time per URI.
  - K-2 (DB-7): `input.files.length` against the URI count, and order. File i's first 4096 bytes are compared with URI i's sample.
  - K-3: a 1-file pick through the multi chooser (data or 1-item clip).
- K facts:
  - Tier 2, security enforcement; Gate 2: opus-reviewer.
  - Size: about 60 Kotlin lines plus 140 of tests; TS about 40 plus 80 of tests.
  - Files: `ImportPickCapture.kt`, `BridgeScope.kt`, `HostMessageListener.kt`, `ImportPickBridge.kt`, `ImportPickCaptureTest.kt`, `BridgeScopeTest.kt`, `src/ts/android/hostBridge.ts` and its test.
  - Serialization: none known.

### Decision rule for A's shape (from G0 and K rows)

| Rows show | A's shape |
|---|---|
| Every clip and data URI opens and samples at once and after 30 s, for all three providers | **Stateless fill (below).** If only the 5-min sample fails, stateless stays: late files of a very long pick fall back silently (MC-6601). The limitation is named in the PR. |
| Opens succeed at once but fail at 30 s for any of the three providers | **Fallback branch:** r2's open-early set (`open_set` at the first save, held descriptors, own slot, `close`, `busy` that never closes the set, `holds_temp` with sweep hold). F3 still applies: memoised resolve, order hint, open only candidates. Designer revision of A and B only. |
| Clip URIs do not open even at once | Stop. Return to the maintainer under MC-6600. |
| K-2: count or order differs for a provider | Order hint unusable there. That provider's picks use r2's two-way-unique size-and-window mapping through a stateless `probe(uris)` (size plus windows), with no held state. Designer revision of B. |

### Stage A: stateless native fill (preferred shape, written in full)

**Command** `native_asset_fill(key, id, uri, size, windows: [{offset, data_b64}] ≤ 8 × 4096)`, in a new `src-tauri/src/native_asset.rs`. It runs on a blocking worker. The pure core is `fill_with(ops, opener, still_ours, …)`, so every step is testable on the host. Steps:
1. Platform: refused except on Android (`cfg`), the inverse of `native_import_open_path`'s gate (`native_import.rs:1353`).
2. Key and id (refusals are answered before any disk access):
   - the key must start with `assets/`;
   - `ungated_write_refusal(key)` and `resolve_key(base, key)`, as `write_chunk_key` does (`chunked_io.rs:228-231`);
   - `temp_name_for(id)` (`:40-47`);
   - temp = `parent(target)/risu-write-<id>.tmp`.
3. `check_target(uri, own)` runs before any open (`export_append.rs:22`; same order as `open_with`, `native_import.rs:571`).
4. Temp: the fill opens the **existing** temp for append; it never creates it and never creates directories. Missing gives `tempGone`. A length other than 0 gives `tempState`. It records the temp's identity (device and inode on unix, through the `still_ours` seam).
5. Source: opened read-only through `app.fs().open(FilePath::Url)` as `FileSource` (`native_import.rs:88, 1323-1327`). Failure gives `openFailed`. The `fstat` size must equal `size`, else `mismatch`; above 1 GiB gives `overBound` (r2 bound; the page limit check runs first, F4).
6. Pre-copy: read each page window from the source. Any difference gives `mismatch`, and nothing is appended.
7. Copy loop in 1 MiB pieces: read → hash `update` → `write_all` to the temp descriptor; piece bytes that overlap a page window are compared on the way. After each piece, `still_ours` is checked: the temp path still names the recorded identity. If not, `tempGone`, and the loop stops reading.
8. End:
   - an EOF probe (read at `size` gives 0) and an `fstat` re-check, else `changed`;
   - the page windows re-read from the source, else `changed`;
   - a final `still_ours`.
   - **No `sync_all`**: assets are non-durable, and the page route never syncs them (`chunked_io.rs:179-184` is `durable`-only). The advisor's Slice 0 rate includes a sync, so the estimate is conservative.
9. Answer: `{status:'ok', length, digest (64 lowercase hex), timings{open, read, hash, write, total}}`, or `{status: reason, detail}`.
   - A source read error gives `sourceRead`.
   - A temp write error with `ErrorKind::StorageFull | QuotaExceeded` gives `storageFull`, classified by std inside this module (F2, disposition 1). Any other write error gives `writeFailed`.
   - `detail` is the io error display, ending in `(os error N)` for OS errors.
   - The fill never removes the temp. Its owner is the page writer (`abort_chunked`) or the boot sweep.

**Hash seam:** a private `AssetHasher` (new/update/hex) wraps `sha2 0.11`'s `Sha256`.
- REOPENED in registry source: 0.11.3 dispatches at run time through `cpufeatures` on aarch64 and x86 (`sha256.rs:60-64`), and its MSRV is 1.88 (`Cargo.toml:14`). Host rustc is 1.98.1. `sha2` is not a direct dependency today (src-tauri `Cargo.toml`).
- Build check:
  - host `cargo test` in `src-tauri`;
  - `cargo check --target aarch64-linux-android` with the NDK environment the APK build uses;
  - the MEASURE APK build of A's branch.
- Only if the aarch64 build fails: `ring = "0.17"` under `[target.'cfg(target_os = "android")'.dependencies]` behind the same seam. Never `sha2` `asm`.
- `Cargo.lock` is untracked (`git ls-files` empty, Gate 1). A records `cargo tree -i sha2 --target aarch64-linux-android` and the resolved version from the generated lock in the PR.

**The seam with the page writer (advisor's open seam, checked against source):**
- Start: the writer's `started` is set only after a chunk succeeds, and `removeTemp` does nothing while `!started` (`tauriByteTransport.ts:349-381`).
- So B adds one writer method, `fillFromNative(fill)`. Order:
  1. Precondition: open, no pending piece, offset 0, Android kind. Otherwise it throws before any call.
  2. It sends one **empty non-last chunk 0** through the existing `sendChunk`. Rust creates the directories and the temp with `create_new` and appends nothing (`chunked_io.rs:129-162`; `decode_chunk("")` is empty and valid, `:49-60`). The writer sets `started`.
  3. It awaits `fill({key, id})`.
  4. On rejection or non-`ok`, it records the failure and calls `removeTemp` (`abort_chunked`, `:349-359`).
  5. On `ok`, it sets `offset = length`, after checking that `length` is a safe integer.
- Length check: `finish(finalKey)` sends `pending ??= new Uint8Array(0)` at `offset` (`:412-427`). Rust `RealOps::append` opens the temp by path and refuses unless its length equals `offset` (`durable_write.rs:175-185`), then discards the temp. A fill that wrote more or fewer bytes than it reported therefore fails at finish with the temp removed. Keep-existing (`chunked_io.rs:164-171`) and the rename are today's code.
- Abort during a fill: the page awaits the fill, so its own `abort` cannot interleave. Only a reload can leave a fill running unowned.
  - The new page's boot walk removes the temp only if it is older than arrival minus 2 s (`app_fs.rs:81-87, 370`; `lib.rs:386-399`). The walk runs once per page load (`bootstrap.androidBoot.test.ts:268`).
  - On Android the unlink succeeds on an open file. `still_ours` then fails on the next piece and the fill stops: no wasted I/O, and the orphan inode is freed at close.
  - Had the fill reported `ok` anyway, the finish append would hit ENOENT and fail with the temp gone.
- Boot sweep versus a running fill of the **current** page:
  - The startup walk's cutoff is process start (`app_fs.rs:276-286, 318-323`).
  - A page's walk keeps temps newer than its arrival minus 2 s. The current page's temps are created by chunk 0 after its boot call, the same exposure as every chunked page write today.
  - No hold is needed. **I5 is dropped:** it protected only a previous page's lost save (MC-6602), whose removal is the wanted outcome. Nothing a user can observe depends on it.

**A facts:**
- Tier 2, critical: asset write lifecycle, native open of a page-named source. Gate 2: opus-reviewer.
- Size: about 250-350 Rust lines plus about 350 test lines (r2: 650-850).
- Files:
  - new `src-tauri/src/native_asset.rs`;
  - `lib.rs` (`mod` and one handler in `generate_handler!`);
  - `Cargo.toml` (`sha2 = "0.11"`);
  - new `src/ts/storage/tests/sha256Vectors.json` (seeds, lengths and expected hex; bytes generated by one shared xorshift rule in TS and Rust, so no large fixture is stored) and its TS test.
- No `native_import.rs` edit: `FileSource`/`RangeSource` are `pub(crate)` (`native_import.rs:82-88`).
- Capabilities: none (custom commands; INHERITED FROM SIZING section 4, checked by Gate 1).
- Device rows: none. A is unreachable without B; the Android target build is a host check.
- Serialization: #1154 edits `lib.rs`, `Cargo.toml` and `native_import.rs` (INHERITED FROM SIZING). A starts after #1154 merges, or rebases before Gate 2.

### Stage B: page wiring
- Arming as in r2: `selectSingleFileObject` and `selectMultipleFileObjects` take `{ nativeSource: true }` (`util.ts:94-108`). `selectFileByDom` arms in the same turn as `click()`, only when `isTauri && isAndroidTransport()` (`util.ts:264-331`; INHERITED FROM r2, confirmed by Gate 1 E7).
- On `change`, `PickedSet { token, files: Array.from(input.files) }` (all picked, in order) is registered in a `WeakMap<File, PickedSet>` (new `src/ts/storage/pickedNativeSource.ts`).
- `resolve()` is **one memoised promise per set** (F3). It calls `importPickTakeAll(token)` once.
  - URI count ≠ `files.length` puts the whole pick on the page route.
  - Otherwise `candidate(file i) = uris[i]`.
  - Lookalikes: among picked files at or above 16 MiB of equal size, the page reads `sampleOffsets(size)` windows (`nativeImport.ts:302`, exported) and compares them with a local byte compare (F7a: `sameWindow` stays private). Any two files equal in size and windows are both excluded.
  - `disabled` is set after the first native failure of the pick.
- Native branch in `saveAssetFromBlob` (`globalApi.svelte.ts:659-688`), inside a new `src/ts/storage/nativeAssetSave.ts`. It takes `note` and `keyFor` from the caller to avoid an import cycle. It runs only after `assertBlobWithinAssetLimit` (`:664`, F4) and the `openWriter`/threshold gate (`:665`), for a registered `File` on Android whose writer offers `fillFromNative`. Steps:
  1. `resolve()` and get the candidate; none → page route.
  2. `beginChokePoint('asset')`; `writer = store.openWriter('assets/incoming-<uuid>')`. The optional `fillFromNative` member is added to `PieceWriter` in `contract.ts:83-96`; only the chunk writer has it, so the Node store is unaffected.
  3. Read the 8 windows from the `File`; `writer.fillFromNative(({key,id}) => invoke('native_asset_fill', …))`.
  4. `ok` with `length === file.size` and a valid digest gives `key = keyFor(digest, fileName)`. That is the shared helper of `globalApi.svelte.ts:588`, `assets/${digest}.${assetExtensionOf(fileName)}`.
  5. `await note(key)` (`noteAndSettleAssetWrite`, `:220-223`), then `writer.finish(key)`, then return the key. This is the order of `saveAssetFromPieces` (`:588-594`).
  6. `storageFull`: `deviceStorageFullError(displayName, …)` (S's constructor), thrown with no page-route retry; the set is disabled.
  7. Any other non-`ok`, a malformed answer, an invoke rejection, or a finish failure: the writer has removed or aborts the temp, the set is disabled, the reason goes to the console (MC-6601), then `endInFlight` and today's `saveAssetFromPieces` route for this file. Later files of the pick also take the page route (MC-6604).
  8. `finally`: `endInFlight`.
- Concurrency (F3): concurrent saves of one set share `resolve()`. Each save has its own writer id and temp, so fills are independent. Disabling the set never stops a running fill; it only routes later saves.
- B facts:
  - Tier 2, critical; Gate 2: opus-reviewer.
  - Size: about 250 TS lines plus about 450 test lines.
  - Files:
    - `globalApi.svelte.ts`;
    - `storage/tauriByteTransport.ts` (`fillFromNative` only);
    - `storage/store/contract.ts`;
    - new `storage/nativeAssetSave.ts` and `storage/pickedNativeSource.ts`;
    - `util.ts`;
    - `ChatScreens/AssetInput.svelte`;
    - `storage/tests/tauriChunkFake.ts` (a `native_asset_fill` emulation built like the Rust command: refuses a missing or non-empty temp, appends to the existing temp, returns a node:crypto digest and the statuses);
    - tests.
  - Device rows: DB-1..DB-7 on B's branch APK before B merges.
  - Serialization: #1174 edits `tauriByteTransport.ts`. Whichever lands second rebases; if #1174 changes the writer's offset or pending model, `fillFromNative` follows it. MC-6605 is measured against main at B's run (MC-6609).
- **Stage-B handoff text must state (F9):** if the MC-6605 rows fail on B's branch, B is parked, and A and K stay merged but unreachable pending a maintainer ruling on revert.

### Stage C
- Opt-in at `ModuleMenu.svelte:319`, `CharConfigPanel.svelte:695, 1081` and `studio/assets/filePicker.ts`.
- Tier 1; Gate 2: native Sonnet. About 20 lines.
- Device rows: C-1..C-4, one smoke row per site (route recorded in the console).

### Failure table (stateless shape)

| Step | Failure | Left on disk | Outcome |
|---|---|---|---|
| gate (Android, registered File, limit, ≥16 MiB, `fillFromNative`) | not met | nothing | page route |
| resolve (takeAll, count, lookalike, disabled) | empty, mismatch, excluded | nothing | silent page route (MC-6601) |
| chunk 0 | any | Rust removes only a temp it created (`chunked_io.rs:153-160`) | page route |
| fill | refused, tempGone, tempState, openFailed, overBound, mismatch, changed, sourceRead, writeFailed | temp removed by `abort_chunked` | set disabled; this and later files use the page route (MC-6601, MC-6604) |
| fill | storageFull | temp removed | new text (MC-6603); no retry; earlier files stay |
| note, then finish | length or rename error | temp removed by Rust (`chunked_io.rs:157-160, 185-188`) | page route |
| reload or kill | | temp until the next page's walk or process start | lost silently (MC-6602) |

## Expected files
Listed per stage above. Locales: S only. Capabilities JSON: none.

## Invariants and compatibility
- I1: key = `assets/` + lowercase hex SHA-256 of the stored bytes + `.` + `assetExtensionOf(fileName)`, the same as the page route. Rust hashes exactly the bytes it appended, the finish length check binds the count, and the page derives the key through the one shared helper.
- I2: note and settle before `writer.finish(key)`.
- I3: an existing target is never replaced (today's `write_chunk_final_with` keep rule).
- I4: the fill never creates or removes a temp. Its temp is the writer's, removed by `abort_chunked`, a failed chunk, or the sweep.
- I6: the import slot is never touched. #1033 `take` answers as today.
- I7: a URI refused by `check_target` is never opened. Kotlin captures only checked foreign `content:` URIs, at most 64 of at most 4096 characters. The fill writes only under `assets/`.
- I8: no persisted format and no new persisted state or temp pattern (MC-350, MC-5482).
- I9: non-Android pages, pickers that do not opt in, and files under 16 MiB behave as today, apart from S's text.
- I10: a file is filled only from URI i of an equal-count pick, after size and windows match in Rust and no equal-size, equal-window sibling exists.
- I11: after the first native failure of a pick, the rest of that pick uses the page route.
- I12 (S): the disk-full match is end-anchored, numeric and per family. A browser `QuotaExceededError` keeps MC-754's text.
- (I5 dropped: see the boot sweep paragraph above.)

## Acceptance scenarios
- S1: a 2-file pick of 17 MiB files saves with no non-empty `write_chunk`, with keys equal to the page route's.
- S2: note before finish; a held deletion settles before finish.
- S3: an existing identical asset is kept.
- S4: each refusal, mismatch, lookalike or count difference takes the page route and leaves no temp.
- S5: a disk-full error on any Tauri family's write maps to the new text, both for assets and for `writeInlay`; other numbers and the browser quota error do not.
- S6: no effect on an import job or on `take`.
- S7: an abort or a sweep removing the temp stops a fill, and finish fails cleanly.
- S8: partial failure: earlier files stay; the failed file and later files use the page route.
- S9: Rust digest equals `Sha256`, `crypto.subtle` and `node:crypto`.
- S10: Kotlin caps, token binding, one-shot.
- S11: an over-limit File is refused before any native call.
- S12: concurrent saves of one pick resolve once.
- S13: G0, K, DB and MC-6605 rows.

## Required tests

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| SF1 | S5 | regression reproducer, DESIGNED, NOT DEMONSTRATED | base `f2133bca9`, Android wire: `saveAssetFromBlob(17 MiB File)`. Chunk 1 rejects `failed to write <dir>/risu-write-<id>.tmp: No space left on device (os error 28)`. Expects `AssetStorageFullError`; on the base the raw string escapes. Class asserted first, then text. End-to-end on the page, since S has no Rust change (F7c). | `tauriChunkFake` `ChunkFault`, string in the `chunked_io.rs:159` format |
| SF2 | S5 | regression reproducer, DESIGNED, NOT DEMONSTRATED | same base, desktop Windows, 17 MiB: `write_chunk_raw` answers `Outcome::Error` `… There is not enough space on the disk. (os error 112)`. Fails as SF1. | `tauriDesktopFake` |
| SF3 | S5 | regression reproducer, DESIGNED, NOT DEMONSTRATED | same base, desktop small write (1 MiB `saveAsset`): plugin-fs `writeFile` rejects with `OS_ERROR_DISK_FULL`. Fails as SF1 (MC-6609). | `tauriFsFake.ts:87` write fault |
| SF4 | I12 | compatibility guard (passes before and after) | | Android/Linux `(os error 39)` ENOTEMPTY and `(os error 69)` stay raw; Windows `(os error 28)` stays raw; macOS `(os error 122)` stays raw |
| SF4b | S5 | guard | | macOS 69, Linux 122, Windows 39 and 1295 map; a string error and an `Error` with that `cause` both map |
| SF5 | S5 | compatibility guard (passes before and after) | | `DOMException('QuotaExceededError')` gives the browser text |
| SF6 | S5 | regression reproducer, DESIGNED, NOT DEMONSTRATED | same base: `postInlayAsset` 17 MiB on Android with the SF1 fault. Expects an `Error` whose `cause` is the raw rejection and whose message lacks `(os error`; on the base the raw string escapes. | as SF1 |
| SF7 | I12 | guard | | `(os error 280)`, and `(os error 28) then text`, do not map |
| SF8 | S5 | compatibility guard (passes before and after) | | `AssetSourceChangedError` whose cause is disk-full stays one |
| LP | S5 | compatibility guard | | localeParity with the key in 8 files |
| TV1 | S9 | guard | | `sha256Vectors.json` (empty, `abc`, 1 MiB, 4 MiB ± 1, 9 MiB seeded) against node:crypto, `Sha256`, `subtle` |
| RF1 | S9 | guard (Rust) | | the same vectors through `AssetHasher` (`include_str!`) |
| RF2 | S1 | guard | | chunk 0 by `write_chunk_final_with(offset 0, empty, !last)`, then fill, then `write_chunk_final_with(offset=size, empty, last, final)`: exact bytes at final, digest equal |
| RF3 | S7 | compatibility guard (passes before and after; existing append rule) | | temp one byte longer than the reported length: the final chunk errs and the temp is gone |
| RF4 | I4 | guard | | missing temp gives `tempGone`; the opener closure panics if called |
| RF5 | I4 | guard | | non-empty temp gives `tempState`; nothing appended |
| RF6 | S7 | guard | | `still_ours` false after piece 2 gives `tempGone`; source reads ≤ 3 pieces |
| RF7/RF8 | S4 | guard | | `fstat` size ≠ `size`, or a pre-copy window differs: `mismatch`, 0 bytes appended |
| RF9/RF10 | S4 | guard | | growth or shrink (EOF probe, `fstat`); a window flipped after its read: `changed` |
| RF11 | S5 | guard | | append fails with `ErrorKind::StorageFull`, `QuotaExceeded`, and the host family's raw code: `storageFull`, `detail` ends `(os error N)` for the raw case; `Other` gives `writeFailed` |
| RF12 | I7 | guard | | own provider, `file:`, 4097-character URI: refused; opener panics if called |
| RF13 | I7 | guard | | key `database/x`, a gated key, a bad id: refused before any disk access |
| RF14 | S6 | compatibility guard (passes before and after) | | import slot with a planned job: `slot_holds_job`/`copied_bytes` unchanged by a fill |
| RF15 | I1 | guard | | sizes 1, piece-1, piece, piece+1 (threshold seam) |
| RF16 | I4 | guard | | ops fake: no `sync_file`, no `create_empty`, no `create_dir_all` during a fill |
| WF1 | S1 | guard | | `fillFromNative`: empty non-last chunk 0, `fill({key,id})`, then `finish(k)` sends an empty last chunk at `offset = length`; file at k |
| WF2 | S7 | guard | | fill rejects or answers non-`ok`: `abort_chunked(key,id)` is sent; `write` then throws |
| WF3 | S7 | guard | | fake fill appends L but reports L+1: `finish` rejects and the temp is gone |
| WF4 | I9 | guard | | after a `write`, or on desktop kind: throws before any invoke |
| KC1-KC4, BS1, HB1 | S6, S10 | as r2 (KC4 compatibility guard, existing `severalClipItemsOrACancelCaptureNothing`, passes before and after) | | as r2 |
| PB1 | S1 | regression reproducer, DESIGNED, NOT DEMONSTRATED | base `f2133bca9`: `selectMultipleFileObjects(exts,{nativeSource:true})` with Android mocked. A `vi.mock` of `hostBridge` adds `importPickTakeAll` (2 URIs in pick order); the fake has `native_asset_fill`. Save both files. "Non-empty `write_chunk` count 0" fails (got 10) and "2 fills" fails (got 0). | jsdom Files from seeded bytes; fake per B's files |
| PB2 | I1 | compatibility guard | | same bytes native and page route give the same key, including the no-name `png` default |
| PB3 | S2 | guard | | the fake records `listAssetsWrittenThisPage` at the final chunk; a held deletion resolves first |
| PB4 | S4 | guard | | `takeAll` `[]`, count ≠, fill `mismatch`/`openFailed`, malformed answer: page route, no temp left |
| PB5 | S5 | guard | | fill `storageFull`: new text; no non-empty `write_chunk` for that file |
| PB6 | S8 | guard | | 3 files: file 2's fill gives `sourceRead`; file 1 native, files 2 and 3 page route; no fill for file 3 |
| PB7, PB8, PB10 | I9, S6 | compatibility guards (pass before and after) | | 15 MiB whole read; desktop and non-opted pickers never arm; Load Backup still calls `importPickTake` |
| PB9 | S2 | guard | | `chokePointInFlight('asset') === 1` during the fill |
| PB11 | S11 | guard | | registered File above `pickedAssetLimitBytes`: `AssetTooLargeError`, no `takeAll`, no fill |
| PB12 | S12 | guard | | two saves of one pick started together: 1 `takeAll`, 2 fills with distinct ids; file 1's failure does not abort file 2's running fill |
| PB13 | I10 | guard | | two 17 MiB files with equal windows but different bytes: neither filled; both keys equal the page route's |
| PB14 | I10 | guard | | URIs reversed with different sizes: fill `mismatch`, set disabled, both page route, keys correct |
| PB15 | I7 | guard | | a 1 MiB file in the pick: its URI is never sent |

Device rows (Note 9, release-signed MEASURE APK, synthetic files, adb picker taps per MC-5572; one device-runner subagent per run):
- G0, K-1..K-3: above.
- DB-1: single and 3-file picks, Documents and one media provider; each file's route is recorded from the console (DO-NOT: an MC-6605 pass is not proof of engagement).
- DB-2: forced page route (`risu-measure-native-asset=off`) then native, same file: same key; the second answer is kept.
- DB-3: reload mid-fill, then cold start: no `risu-write-*.tmp` in `assets/` (MC-6602).
- DB-4: 3 × 64 MiB, Documents, end to end, all native.
- DB-5: screen off during a 256 MiB fill: wall time plus `dumpsys power` (MC-6606, 20 s).
- DB-6 (MC-6605): 64 MiB from Documents, `saveAssetFromBlob` entry to return. Native against the page route at 4 MiB and at 8 MiB `pieceBytes`, same run, 3 each, medians. The baseline is main at B's run (MC-6609). Recorded with the fill timings (M1), 256 MiB and the media provider, with no stall timeout.
- DB-7: confirmed by K-2; recorded again end to end.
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
| QuotaExceeded not classified / storageFull classified as `writeFailed` | RF11 / RF11, PB5 |
| `check_target` after the opener | RF12 |
| fill accepts a key outside `assets/` | RF13 |
| fill touches the import slot | RF14 |
| fill syncs the temp | RF16 |
| hash piece-boundary off-by-one | RF15, RF1 |
| `fillFromNative` leaves `started` false | WF2 |
| `fillFromNative` leaves offset 0 | WF1 |
| finish before note | PB3 |
| native branch before the limit check | PB11 |
| `resolve` not memoised | PB12 |
| failure does not disable the set | PB6 |
| `storageFull` retried on the page route | PB5 |
| lookalike exclusion dropped | PB13 |
| URI chosen without index (always `uris[0]`) | PB1, PB14 |
| extension from `file.name` | PB2 |
| native branch never taken | PB1 |
| K mutants (cap, token, one-shot, `take` first of N) | KC2, KC3, KC4, HB1 (as r2) |

## Risks and trade-offs
- Gain, ESTIMATED (advisor table, from recorded device rates): 64 MiB from about 10 s to about 0.65-1.4 s. The 8 MiB page pieces alone give about 1.4-1.5x; DB-6 shows both margins. If #1174's same-file overlap lands first, the margin shrinks (software hash 1.1-1.9x, hardware 2-4x). The hardware-capable hash is taken for this reason.
- **F9:** if the MC-6605 rows fail on B's branch, B is parked, and A and K stay merged but unreachable pending a maintainer ruling on revert. Security cost is low (F6: no new read capability); the cost is maintenance only. The same text goes into the stage-B handoff.
- Grant lifetime (U1) and held-descriptor behaviour of media and cloud providers (U2) are UNKNOWN until G0 and K. The decision rule above routes each outcome. The stateless shape opens each URI at its own save, so a grant that expires within a long pick turns late files into silent page-route saves (MC-6601), not errors.
- Order is INFERRED from wry plus Chromium. A wrong order yields `mismatch` and the page route, never a wrong key (I1 and I10; PB14).
- `fillFromNative` is a new method on the shared chunk writer, which collides with #1174. It adds a state transition (`started` and `offset` set from outside), guarded by WF1-WF4.
- Rust tests are not in CI (`ci.yml` has no cargo job). A's and K's Gate 2 must see the session's `cargo test` and Gradle unit-test output plus the aarch64 build. CI only covers TS.
- A second `sha2` major may enter the build next to tauri's (to be recorded from `cargo tree`). It is small.
- `sha2 0.11` might fail the NDK build. The `ring` fallback is gated to Android; never `asm`.

## Finding dispositions

| Finding | Disposition |
|---|---|
| F1 O1/STATUS stale | ADDRESSED: MC-6609 supersedes MC-6608; O1 deleted; desktop small writes mapped (SF3). STATUS now carries only P1, a new question. |
| F2 errno table / EDQUOT | ADDRESSED: page sets per family with Darwin 69, Windows 1295 (SF4, SF4b); native route uses std `ErrorKind` (RF11). |
| F3 busy / concurrent resolve | ADDRESSED: stateless fill has no `busy`; memoised `resolve`; PB12 plus mutant. |
| F4 limit-check order | ADDRESSED: PB11 plus mutant. |
| F5 three picker sites | ADDRESSED: named as not opted in. |
| F6 security statement | ADDRESSED: in K's section and I7. |
| F7a `sameWindow` | ADDRESSED: windows compared in Rust; local compare for lookalikes. |
| F7b `create_dir_all` | ADDRESSED: covered by the suffix matcher with no per-site change. |
| F7c reproducer split | ADDRESSED: S has no Rust change, so SF1-SF3 and SF6 are page end-to-end reproducers using the producers' current strings. |
| F7d rewrite sentence | ADDRESSED: removed; the Simpler path is answered in Advisor item 1 below. |
| F8 inlays | ADDRESSED: MC-6603 clarification; `writeInlay` arm, SF6. |
| F9 A and K if MC-6605 fails | ADDRESSED: Risks and the stage-B handoff text (disposition 7). |
| F10 device rows per stage | ADDRESSED: each stage lists its rows or "none". |
| Advisor 1, D stays | ACCEPTED (no change). |
| Advisor 2, stateless fill | ADDRESSED: stage A; seam checked; I5 dropped. |
| Advisor 3, order hint | ADDRESSED. |
| Advisor 4, hash crate and sync | ADDRESSED: sha2 0.11; no sync. |
| Advisor 5, S shape | ADDRESSED via MC-6609. |
| Advisor 6, both piece sizes | ADDRESSED: DB-6. |
| Advisor strategy | ADDRESSED: order; no stack. |

## Premises
- REOPENED this session:
  - `tauriByteTransport.ts:60-139, 240-458`; `tauriAtomicWrite.ts:30-125`; `contract.ts:77-96`; `tauriFilesStore.ts:245-282`, plus a grep of its catch sites;
  - `chunked_io.rs:1-253`; `durable_write.rs` (grep: `:32-40, 128-223`); `app_fs.rs:76-115, 300-376`; `lib.rs:90-128, 368-399`; `native_import.rs:76-111, 560-595, 1310-1368`;
  - `globalApi.svelte.ts:400-430, 480-518, 535-688, 1470-1495`; `inlays.ts:50-90`; `inlayStore.ts:300-354`; `hostBridge.ts:548-617`; `nativeImport.ts:302-304, 401-407`; `en.ts:5011-5012`; grep of `assetSaveStorageFull` and `writeAppInlay` call sites;
  - `tauriFsFake.ts` os-error strings; `tauriChunkFake.ts` header and `ChunkFault`;
  - `src-tauri/Cargo.toml` (grep); `ci.yml` (grep);
  - registry source: libc 0.2.191 errno constants; windows-sys 0.61.2 disk constants; std `sys/io/error/{unix,windows}.rs` (rustc 1.98.1); tauri-plugin-fs 2.6.0 `commands.rs:1040-1170`, `error.rs:49`; sha2 0.11.3 `Cargo.toml`, `sha256.rs`; wry 0.57.1 `RustWebChromeClient.kt:422-429`.
- INHERITED FROM SIZING: the call-site table; export and import key handling; capability-file conclusion; measured device rates; #1154 file overlap; no persistable grant.
- INHERITED FROM r2 / Gate 1 E7 (reopened there, not decision-critical for r3's changes): `util.ts:94-108, 264-331`; `AssetInput.svelte:165-207`; the Kotlin files of K; `PickerResultPolicy.kt:40-67`; `export_append.rs:22-46`.
- Resolved versions INHERITED FROM Gate 1 (main checkout lock, untracked): wry 0.57.1, tauri-plugin-fs 2.6.0. Not read here (outside the brief's read scope).

## Open items
- **P1 (maintainer, product; AskUserQuestion-ready).** MC-6603's clarification says "every app disk-full shows it", but two surfaces stay unmapped after S:
  - the main-database save-failure dialog (`reportFailure`/`reportUncountedFailure`, `globalApi.svelte.ts:1482-1490`), whose storage-full flag is browser-quota only;
  - the restore and copy inlay writers that call `writeAppInlay` directly (`inlayCopy.ts:156`, `rtbRestoreCopy.ts:472`, `inlayBackupImport.ts:258`).

  Options:
  - "Keep #1145 to asset saves and `writeInlay`; file a follow-up for the save dialog and the restore/copy writers (Recommended: keeps S small; the save dialog has its own failure-class contract)."
  - "Map them in S too (wider S; touches the save-failure classifier)."
- Orchestrator only:
  - #1154 merge state before A;
  - #1174 ordering against B's writer hunk;
  - whether G0's host handle is reachable over CDP on the installed MEASURE APK (else G0 moves onto K's build);
  - routing a designer revision of A and B only if a non-stateless branch of the decision rule fires.

Artifacts: this file only. No repository write, build, test or device run.
