STATUS: SIZING PACKET COMPLETE (observations; no design decided; no device or build run)

# #1145 sizing packet: native source for picked asset saves

Scope: read-only in worktree `C:\Projects\RisuAI\.claude\worktrees\1145-plan`, HEAD `f2133bca92c2fafa28cee61ddab2087f300e2d48` (origin/main f2133bca9), 2026-12-02. Commands: Grep over `src/` and `src-tauri/`, Read of the files cited, `git -C <worktree> status --short` for the two named worktrees, `gh pr list --repo yor42/RisuTanium --state open` (answer: `[]`, 0 open PRs). Labels: VERIFIED (source read now), MEASURED (recorded run, cited), ESTIMATED (arithmetic from MEASURED), INFERRED, UNKNOWN. Every file:line below was reopened this session.

## REFUTED PREMISES (read first)

1. "Every UI picker ... what the page holds (File/Blob, path, content URI)": the page holds only a DOM `File` on every platform, desktop included. All pickers go through `selectFileByDom` (`src/ts/util.ts:264-331`), a created `<input type=file>`; `selectSingleFileObject` (`util.ts:94`) and `selectMultipleFileObjects` (`util.ts:105`, comment: "Every platform, the desktop app included, uses the web view's chooser") wrap it. No picker holds a path or content URI today. VERIFIED.
2. "Reuse the #1033 capture for an ordinary picker": the capture as built takes exactly ONE item. `ImportPickCapture.onResult` keeps `dataUri ?: (clipUris.size == 1 ? clipUris[0] : null)` (`ImportPickCapture.kt:70`), so a multi-selection captures nothing and the page falls back to the JS route. Three of the four large-file pickers are multi-select (AssetInput, ModuleMenu assets, CharConfigPanel assets; plus Studio kind `emotion`/`asset`). VERIFIED. Consequence: the capture is reusable in mechanism, not as is.
3. "The Rust job machinery is the copy engine": `native_import.rs` is a `.bin` container engine. Its job lists entry headers and copies planned ranges; it has no "copy whole file and hash" command (command surface `native_import.rs:1317-1400`: open_uri, open_path, sample, list, plan, copy, status, close). Only `open_with`/`open_path_in` (source open and scope rules), `FileSource`/`RangeSource`, `write_one_streamed` and `prepare_put` are reusable pieces. VERIFIED.
4. The `native_import` slot is process-wide and single (`native_import.rs:282-288`, `install` at `:357-386`): a second `open` while no copy runs CLOSES the existing job (`:362-364` eprintln "closing the ... job that a new open replaces"), and while a copy runs it answers `busy`. A picked-asset open that used the same slot could therefore close a `.bin` restore's listed or planned job, or be refused during a restore. VERIFIED. This is a load-bearing shared resource.
5. "Hash is 5-14 % of save time, so Rust hash is not worth it" (MC-6340) is true for the hash alone; #1145 is a different claim (removing the bridge, 86-95 % of the time). MC-6340's reopen clause (ii) "a native importer reads asset bytes that never enter JS" is the clause this ticket relies on, by analogy (the findings doc itself says "a picker save is not an importer", `Agents/Findings-2026-12-01-android-byte-transport.md:36`). VERIFIED (text of `Agents/Maintainer-Context.md:44438`).
6. Today's Android single-file write is NOT 8 MiB chunks. `WRITE_CHUNK_BYTES` is 8 MiB (`tauriByteTransport.ts:48`, #1171) but `saveAssetFromBlob` feeds 4 MiB pieces (`BLOB_PIECE_BYTES`, `globalApi.svelte.ts:644`) and the writer never merges pieces: `write(data)` flushes the previous pending piece then holds the new one (`tauriByteTransport.ts:402-410`). So a picked file crosses in 4 MiB base64 chunks, serially, with read, JS hash and send also serial (read of piece k+1 starts only after `write(k)` returns; `globalApi.svelte.ts:584-587`). VERIFIED by reading. The #1171 8 MiB gain does not reach this path unless `BLOB_PIECE_BYTES` changes (a separate, TS-only lever).

## 1. Entry points today (Q1)

`saveAssetFromBlob` (`globalApi.svelte.ts:659-688`) has 8 non-test call sites in 7 files (grep, COMPLETE for `src/` excluding `*.test.ts`):

| # | Site | Picker | Single/multi | Accepts | Key goes to |
|---|---|---|---|---|---|
| 1 | `ChatScreens/AssetInput.svelte:191` | `selectMultipleFileObjects` (:172) | multi | png webp mp4 mp3 gif | `character.additionalAssets.push([name,key,ext])` |
| 2 | `Setting/Pages/Display/CustomBackgroundToggle.svelte:33` | `selectSingleFileObject` (:18) | single | png webp gif | `db.customBackground` |
| 3 | `Setting/Pages/Module/ModuleMenu.svelte:334` | `selectMultipleFileObjects` (:319) | multi | 15 types incl. mp4 webm ttf | `module.assets` tuple |
| 4 | `SideBars/CharConfigPanel.svelte:710` | `selectMultipleFileObjects` (:695) | multi | same 15 | `additionalAssets` tuple |
| 5 | `SideBars/CharConfigPanel.svelte:1095` | `selectSingleFileObject` (:1081) | single | wav ogg aac mp3 | `gptSoVitsConfig.ref_audio_data.assetId` |
| 6 | `SideBars/folderMenu.ts:168` | `selectSingleFileObject` (:145) | single | png jpg webp | folder entry image |
| 7 | `ts/persona.ts:42` | `selectSingleFileObject` (:31) | single | png | persona icon + `userIcon` |
| 8 | `ts/studio/assets/studioImport.svelte.ts:61` | `pickFiles` (`studio/assets/filePicker.ts:62`) over the same two chooser functions | multi (asset, emotion), single (portrait) | per kind | Studio owner-history insert |

Counts: 8 call sites; 5 are pickers of a multi-capable chooser (1, 3, 4, 8 plus the Studio kinds), 4 are single (2, 5, 6, 7). Sites that can carry a large file (video/audio): 1, 3, 4, 5, 8. VERIFIED.

What each caller does around the save (VERIFIED, sites above): picker returns `File[]`; `pickedAssetLimitBytes()` then `splitByAssetLimit` (`storage/pickedAssetLimit.ts:36`) refuses oversize files with `reportRefusedAssets` BEFORE any read; `beginBusy('assetAdd'|'imageAdd')` brackets the save; the key is written into the DB inside the `try`, before `busy.end()`.

Size rules: the limit is `storeAssetLimitBytes()` = `NODE_ASSET_LIMIT_BYTES` 1 GiB for the Tauri store (`storage/assetLimit.ts:34-35`, `nodeBodyLimit.ts:16`); the Node server store is 100 MiB without piece support. Below `ASSET_PIECE_SAVE_MIN_BYTES` 16 MiB (`assetHash.ts:30`) or without `openWriter` the Blob is read whole and `saveAssetBytes` (`globalApi.svelte.ts:387-430`) hashes with `crypto.subtle` (`assetHash.ts:153-157`). At or above 16 MiB the Blob is sliced 4 MiB at a time into `saveAssetFromPieces` (`:540-606`) which hashes with the owned JS `Sha256` and writes through `store.openWriter('assets/incoming-<uuid>')`.

Returned key (VERIFIED): `assets/<64 lowercase hex SHA-256>.<ext>`; `<ext>` = the part after the last dot of the `fileName` argument if 1-16 ASCII letters/digits, else `png` (`globalApi.svelte.ts:510-518`, `ASSET_EXTENSION` at :433). Trap: callers 2, 5, 6, 7 pass NO file name, so a webp/gif/mp3 pick is keyed `.png`; callers 1, 3, 4, 8 pass `name.split('.').pop().toLowerCase()` as the file name. A Rust-minted key must take the extension from the page's argument, not from the file. Stored at `<app data>/assets/<hash>.<ext>`.

Other `saveAsset(bytes)` callers fed by picked files read the whole file (not on the pieces path): `OtherBotSettings.svelte:589,683,1009` (readPickedFileBytes then saveAsset), `characters.ts:223,326`, `studioImport.svelte.ts:65` (emotion), `persona.ts:146,197`, `presetIcon.ts:7`. These are small images; whether each checks a size limit was not traced (UNKNOWN, not decision-critical). Importer callers of `saveAssetFromPieces` (`characterCards.ts:984`, `process/modules.ts:557`, `processzip.ts:2006`) read entries inside a picked archive and are a different entry class (the archive is the picked file; bytes extracted in the page). Out of this ticket's stated scope; named so the orchestrator can exclude them explicitly.

## 2. Key rules and lifecycle (Q2)

- Note-before-I/O (VERIFIED): `noteAndSettleAssetWrite(key)` (`globalApi.svelte.ts:220-223`) adds the key to `assetsWrittenThisPage` and returns the pending asset-deletion promise. Contract (comment :213-219): note, then await, before any `has`, write or finish of an `assets/` key. `saveAssetBytes` calls it at :407 before `has` (:418); `saveAssetFromPieces` calls it at :591 after the digest is known and before `writer.finish(key)` (:593), "so a sweep never takes the key from under it".
- Dedupe (VERIFIED, :410-420): on Tauri `store.has(key)` true returns the key and writes nothing; "an existing value is kept ... replacing a present file would rename over a file the web view may hold open". On the piece path the writer's final chunk discards its temp when the key exists (`chunked_io.rs:165-172`, `write_chunk_final_with`). A Rust copy must keep an existing file, not rename over it. Note `asset_batch::write_one_streamed` (`:299-359`) DOES rename over an existing target; it would need the discard-if-present rule of `write_chunk_final_with`.
- Why the order matters for a hash-minted key (INFERRED from the comments, consistent with source): an unreferenced old asset with identical content may be mid-sweep; if the new save sees "exists, keep" and the sweep then deletes it, the new reference dangles. So the key must be noted and settled before the exists check and rename. With a native copy the key is unknown until the native hash ends, so the page-side note can only come between "hash known" and "rename or discard" (two native steps) or the whole job must be covered by a stop flag. 1033 chose the flag: `nativeImportJobActive()` is read by the asset sweep's `shouldStop` (`storage/store2/maintenance.ts:92`; flag `drive/nativeImport.ts:85-89`). The sweep also stops while `busy.isBusy()` (same line); the pickers hold `beginBusy` across the save, which a native-copy design inherits. Orchestrator decision, not mine: two-step finish vs flag.
- In-flight registry (VERIFIED): `beginChokePoint('asset')` (`busyActions.ts:189`) brackets `saveAssetBytes` (:388) and the piece path (:579); a native path would have to bracket as well. `assetsWrittenThisPage` only grows; read by the sweep via `writtenThisPage`/`writtenCount` (`maintenance.ts:88-89`).
- Durability class (VERIFIED, `storage/tauriDurableWrite.ts:46-49`): assets are NOT durable keys ("Assets ... keep the plain atomic write"); no directory flush is required for the asset class. `write_one_streamed` does sync the file (`:340`) but no directory flush; `native_import` flushes directories before `done`.
- Temps and boot sweep (VERIFIED): temp name `risu-write-<16 hex>.tmp` in the target's directory (`durable_write.rs:31-32`, `chunked_io.rs:40-41`); `app_fs_sweep_write_temps` removes them at boot but "leaves `assets` out" while `native_import::slot_holds_job()` (`lib.rs:394`). A new native temp created outside the slot is swept at boot (good for a kill) but could be swept by a boot-time call that arrives mid-copy unless the copy is registered with the same hold (the sweep keeps temps newer than its trigger minus a margin, `lib.rs:378-385`; a long copy that began before the trigger is not protected unless it holds the slot). UNCERTAIN: exact margin; named for the plan.
- Rust key rules (VERIFIED): `prepare_put(base, key)` (`asset_batch.rs:160-168`) requires the `assets/` prefix, `resolve_key` plus `guarded_asset_path`; `ungated_write_refusal` (`store2_gate.rs:148`). `process_entry` (`native_import.rs:1133-1142`) shows the pattern; a bad key records `invalid`.
- What a Rust-side copy must honour: (a) note and settle before exists-check or rename; (b) the key equals `assets/<sha256 lowercase hex>.<page ext>` byte for byte; (c) never replace an existing file; (d) temp in `assets/`, flush file, rename, abort removes temp; (e) `beginChokePoint('asset')` and `beginBusy` stay page-side; (f) sweep protection for the job's duration.

## 3. What #1033 stages A-C built (Q3)

Sources: `Agents/stages/1033/STAGE_HANDOFF.md` (stages C, D, B, A, A0 sections), `Agents/Findings-2026-12-01-pc-p6.md`, and the Kotlin/Rust files below, reopened.

How the page names a file to Rust (VERIFIED):
- Android: the page generates a 128-bit token (32 hex), `importPickArm(token)` posts to the host without awaiting and the page calls `input.click()` in the same turn (`backupRouter.ts:335-340, 436-462`; `android/hostBridge.ts:567-581`). Kotlin binds the token to the next `GET_CONTENT` launch inside [arm-2 s, arm+10 s] (`ImportPickCapture.kt:11-12, 30-61`), pairs by request code, keeps the URI from the checked result (`MainActivity.kt:293-316` after `checkedActivityResult`, `PickerResultPolicy.kt:40-67`), and hands it once to the page that holds the token (`take`, :75-80; page waits at most 2 s, `hostBridge.ts:560-604`). Page then calls `native_import_open_uri(uri)`.
- Rust `open_uri` (`native_import.rs:1317-1332`): `export_append::check_target(uri, identifier)` (`export_append.rs:22-46`): `content:` scheme, host present, canonical form, `fs_guard::foreign_content_uri` (not the app's own provider, not localhost), at most 4096 bytes; then read-only `app.fs().open(FilePath::Url, read)` on a blocking worker; size from `fstat` (`FileSource::len`, :103-105); job token returned.
- Desktop: a path from the Tauri dialog, `native_import_open_path` (`:1351-1360`), refusing mobile, app data and local-data roots, links, non-regular files, anything outside the fs scope; the dialog pick adds the file to the scope (`pc-p6.md` P6.2: before pick `refused-path: not in scope`, after pick a job; P6.3: app-root paths `refused-path: under app data` even after a pick). The scope did not survive an app relaunch in one run (`pc-p6.md` line 30, not judged).
- Page verification before trusting the URI: size plus 8 sample windows of 4096 bytes against the page's own `File` (`nativeImport.ts` `openNativeImport`, `nativeSample` :195; `MAX_SAMPLES`/`SAMPLE_BYTES` `native_import.rs:48-49`). For a picked asset the page holds the `File`, so the same identity check is available (INFERRED; I did not read the full body of `openNativeImport`).
- Keep-alive and wake lock for a running copy (stage C): `KeepAliveService`, partial wake lock `risutanium:nativeImport`, JNI `nativeImportCopiedBytes` returning bytes or -1 (`lib.rs:623`, `native_import.rs:292-300`). Keyed to `copied_bytes() >= 0`, i.e. to a slot copy, so a new non-slot copy would not get it unless wired (VERIFIED by reading handoff stage C and `copied_bytes`; the Rust body of the check was read at `native_import.rs:292`).

Device evidence: Findings `dq-r15-device.md` (Note 9, release APK) reports the default-mode hand pick of a 1.56 GB `.bin` through the picker running the native copy, D5/D8 reload mid-copy with the lock held, D10 no lock without import; D4 (screen off, unplugged) NOT RUN (maintainer declined unplug). Observations only; lane A judges. I did not re-run anything.

Reuse for an ordinary image/video picker, what would have to change (VERIFIED facts, no design):
- Multi-selection: capture must return N URIs (Kotlin policy `ImportPickCapture.onResult`, bridge reply shape, `importPickTake`, tests `ImportPickCaptureTest`, `BridgeScopeTest`), and the page must map URIs to `input.files` entries (size plus samples; order correspondence between `ClipData` and `input.files` is UNKNOWN).
- MIME filter: nothing to change for Android: `selectFileByDom` already sets `accept='*/*'` on the Android chooser (`util.ts:275-278`) and the capture only requires action `GET_CONTENT`; the page re-filters by extension (:317-320).
- Persistable permission: none used anywhere (grep `takePersistableUriPermission|FLAG_GRANT` in `src-tauri`: only `AppUpdateService` for its own file). The grant is the activity-result temporary grant; the descriptor is opened immediately and held in the slot, so a held fd outlives the page reload (D8 evidence). A copy that starts later than the pick (queued multi-file) would depend on the temporary grant still being valid: UNKNOWN; the grant normally lasts while the receiving task lives (INFERRED from Android behaviour, not verified in source here).
- Provider types: a Gallery/Photo picker or cloud provider may return non-seekable or sizeless descriptors; `FileSource` reads positioned (`read_at`, `native_import.rs:90-101`) and trusts `fstat` size. UNKNOWN for media providers; DQ-R15 used the Documents provider only.
- Desktop arm: pickers use the DOM input, which gives no path. A path needs the Tauri dialog (as `pickOnDesktop` does for backups, `backupRouter.ts:374-422`), a different picker per call site plus a different cancel/filter path. Desktop already writes raw 4 MiB bodies (`tauriByteTransport.ts:315-336`, `CHUNK_MAX` :41), no base64; no desktop number for a picked-asset save exists in the sources I read (UNKNOWN).
- Slot: see Refuted premise 4.

## 4. Rust side today (Q4)

- Asset write paths (VERIFIED): `write_chunk`/`write_chunk_raw` -> `chunked_io::write_chunk_key` (`lib.rs:101-113, 214-217`), final-key rename-or-discard `chunked_io.rs:97-196`; `put_assets_batch(_b64)` `asset_batch.rs`; `native_import` copy via `write_one_streamed` (temp, 1 MiB pieces, sync, `rename_with_retry`; `asset_batch.rs:299-359`) and `prepare_put`. Directory layout: `<app data>/assets/<key tail>`; flat for hash names.
- Native file-to-app-data copy exists only for `.bin` entries (`native_import.rs` `process_entry`, :1102-1176). #1131 export does native reads for export, not asset ingest (not read in detail; UNKNOWN for its copy path). No command copies a whole file and hashes it.
- Hash crates: `src-tauri/Cargo.toml` has NO direct `sha2` or `ring` dependency (grep). `src-tauri/Cargo.lock` is untracked and absent from the worktree; the main checkout's copy (last written 2026-11-18) resolves `sha2 0.10.9`, `ring 0.17.14`, `digest 0.10.7` (transitive; VERIFIED by grep of `C:\Projects\RisuAI\src-tauri\Cargo.lock`). From `Agents/stages/1132/PLAN.md:13` (not re-verified this session): `sha2 0.10.9` uses its software core on aarch64 unless feature `asm`, and the lock has no `sha2-asm`; `ring` has a hardware path (INFERRED). A direct dependency adds a `Cargo.toml` line and lock change; the lock is untracked, so the pinned version is whatever the build host holds. Rust has no SHA-256 anywhere today (`asset_batch.rs` grep per 1132 plan: 0 matches).
- Capabilities: custom commands are not in capability files (`capabilities/*.json` hold only plugin permissions; `build.rs` is `tauri_build::build()` only, no app manifest). A new `#[tauri::command]` needs only `generate_handler!` registration (`lib.rs:747-754` today). `fs:*` permissions in `android.json:11-17` / `desktop.json:48-62` are for the page's plugin-fs use, not for Rust's `app.fs().open`. VERIFIED by reading; so no capabilities file change is expected for a Rust-only command.

## 5. What a .bin export/import sees (Q5)

- Import: entry name -> key `'assets/' + name` (`drive/nativeImportPlan.ts:90`); Rust takes the page's planned key. Export: referenced keys that start with `assets/` are streamed or read and written under that key (`backuplocal.ts:1746-1774`). So the stored name is the page's key verbatim, and the upstream-compatible form is `assets/<sha256 hex>.<ext>` (MC-175, MC-350: no stored-format change; the stored key format is the same as today). A Rust-minted key must equal `assets/` + lowercase hex of SHA-256 of all bytes + `.` + page-supplied ext. Shared vectors for key parity exist (`asset_batch.rs` `assetKeyParity.json`, per 1132 plan :102; not opened this session). INFERRED sufficient as a parity test seam; the 1132 plan's own S1 (digest identical from Rust, `Sha256`, `subtle`, `node:crypto`) is the proof shape. `assetHash.ts` documents the 64-bit length rule for >= 512 MiB; the limit is 1 GiB (`nodeBodyLimit.ts:16`), so Rust must cover > 512 MiB identically (any standard SHA-256 does).

## 6. Error surfaces today (Q6)

- Cancel: the input's `cancel` event resolves `[]` -> pickers return silently (`util.ts:324`, `finish([])`).
- Oversize: refused before any read, `reportRefusedAssets` shows one notice naming files and the limit in whole MB (`pickedAssetLimit.ts:28-55`); a refusal after a failed save is only `console.warn` (`warnRefusedAssets`). `saveAssetFromBlob` itself throws `AssetTooLargeError` (:69-73) for a direct caller.
- Unreadable or changed file: a failing `blob.slice().arrayBuffer()` is rethrown as the original error (`globalApi.svelte.ts:681-687`); no picker catches it (AssetInput/ModuleMenu/CharConfigPanel catch only to `warnRefusedAssets` and rethrow), so it reaches the page's `unhandledrejection` handler (`bootstrap.ts:649`; what text it shows was not traced: UNKNOWN). Importers use `AssetSourceChangedError`; the picker path does not.
- Storage full: only a browser `DOMException` named `QuotaExceededError` or code 22/1014 becomes `AssetStorageFullError` with the translated text (`globalApi.svelte.ts:724-727, 492-500`). On Tauri a Rust disk-full error is a plain string from `write_chunk` (e.g. `asset_batch.rs` "failed to write ...: <os error>") and is NOT mapped, so today the user sees raw text via the rejection handler (VERIFIED by reading `isQuotaExceededError`; the shown text itself INFERRED). A free-space command exists (`app_data_free_bytes`, `free_space.rs:43`; page `storage/appFreeSpace.ts`) but no picker calls it (grep: only `appFreeSpace.ts`).
- A native copy adds new failure kinds with no UI today: provider denied/revoked, descriptor open failed (`open-failed`), source size changed (`changed`), source read error (`sourceRead`), `busy`, `refused-target`, capture null (the 2 s take bound, `IMPORT_PICK_TAKE_BOUND_MS`), hash/copy failure, app killed mid-copy.

## 7. Numbers (Q7)

MEASURED inputs (Note 9 SM-N960N, one phone, best-case, cited): R2 `write_chunk` base64 serial 4 MiB 6.44 / 7.29 MiB/s (runs A/B), 8 MiB 10.07 / 10.59, per-call 10 ms (`Findings-2026-12-01-phone-measure-run.md:61-74`); 4 in flight ~28-42 MiB/s at 4 MiB, 35-42 at 8 MiB (not applicable: one file's chunks are serial, `Agents/stages/1171/STAGE_HANDOFF.md:6`); JS `Sha256` foreground 78-88 MiB/s (11-13 ms/MiB), screen-off about 7 MiB/s (`stages/1132/PLAN.md:38`); `read_range` 16.3 MiB/s at 1 MiB pieces, 38.5 at 8 MiB (R4, same file :72; Rust->page direction, not the page `Blob.slice` read, which is unmeasured); native copy from an open descriptor about 120 MB/s with sync per file, path n=1, SAF n=1 (`Findings-2026-11-30-rust-slice0-device-rows.md:27-28`, one SAF source type, hidden screen-off window continued).

ESTIMATED wall time, foreground, Note 9 (arithmetic; excludes the page-side `Blob.slice().arrayBuffer()` read of the content URI, UNKNOWN, and excludes the 8 ms-scale per-piece JS work):

| File | Today (4 MiB serial base64 pieces, serial JS hash) | Native copy plus hash, assumption A (copy 114 MiB/s; hash 80 MiB/s sequential in the same thread, the JS rate as a stand-in) | Native, assumption B (hash overlapped or hardware-fast, copy bound) |
|---|---|---|---|
| 64 MiB | bridge 64/7.29 .. 64/6.44 = 8.8 .. 9.9 s; hash 0.73 .. 0.82 s; total about 9.5 .. 10.7 s | 0.56 + 0.80 = about 1.4 s | about 0.6 s |
| 256 MiB | bridge 35.1 .. 39.8 s; hash 2.9 .. 3.3 s; total about 38 .. 43 s | 2.2 + 3.2 = about 5.4 s | about 2.2 s |

So about 7x faster in A and 17x in B (ESTIMATED, ratios only). Screen-off: today is page-driven (JS hash 7 MiB/s = about 9 s / 37 s on its own, and the page freezes while hidden after about 60 s per `stages/1132/PLAN.md:50`, INFERRED there); native copy continued for more than 120 s hidden in N5 (SAF n=1) and has the stage C keep-alive plus wake lock only when run through the slot copy. UNKNOWN (names the row that would measure it): (1) native SHA-256 rate on the Note 9 for `sha2` software vs `sha2`+`asm` vs `ring` (1132 plan P1-P3, scratch bench, ratio baseline); (2) single large-file read rate from a content URI of a Photos/Gallery/Documents provider into a temp file (new row, "N-pick": 64 MiB and 256 MiB from the Documents provider and from a media provider, wall time, `dumpsys power` lock, screen on and off); (3) the page-side `Blob.slice` read cost per 4 MiB piece today (R4 measured Rust `read_range`, not the Blob read). Device numbers are one phone and best case (`memory` note: lower bounds).

## 8. Overlap (Q8)

Files a later implementation would plausibly touch (INFERRED from the mechanism, not a design):
- Rust: `src-tauri/src/native_import.rs` (new whole-file command or a second job kind; the slot) or a new module; `src-tauri/src/lib.rs` (`mod` line and `generate_handler!` at :747-754); `src-tauri/Cargo.toml` (a hash dependency) and the untracked `Cargo.lock`; possibly `asset_batch.rs` (`write_one_streamed` rename-over rule), `chunked_io.rs`.
- Kotlin: `ImportPickCapture.kt`, `ImportPickBridge.kt`, `BridgeScope.kt`, `HostMessageListener.kt`, `MainActivity.kt` hooks, tests `ImportPickCaptureTest.kt`, `BridgeScopeTest.kt`, `PickerResultPolicyTest.kt` (only if multi-URI capture is built).
- TS: `src/ts/util.ts` (`selectFileByDom`), `src/ts/android/hostBridge.ts`, `src/ts/drive/nativeImport.ts` (wrappers, job flag), `src/ts/globalApi.svelte.ts` (`saveAssetFromBlob`), the 7 picker files in section 1, tests, `en.ts` plus 7 locales if any new user text.
- Capabilities JSON: not expected (section 4).

Worktree status (read-only `git -C ... status --short`, 2026-12-02):
- `claude/1154-n1-prereq` (1154-n1-prereq): modified `src-tauri/Cargo.toml` (+2: a `measure = []` feature), `src-tauri/src/lib.rs` (+1: `mod native_measure;`), `src-tauri/src/native_import.rs` (22 lines changed), `Agents/Tools/save-gen/synth-bin-gen.mjs`; untracked `src-tauri/src/native_measure.rs`. OVERLAPS #1145 on `native_import.rs`, `lib.rs` (mod list) and `Cargo.toml`; mergeable textually (different hunks expected) but any #1145 edit to `native_import.rs` should rebase after it merges or serialize. UNCERTAIN: hunk-level collision not diffed against a proposed change.
- `claude/1173-toblob`: modified `src/ts/process/files/inlays.ts`, `stableDiff.ts`, `processzip.ts` (the `toBlob` -> `canvasToBytes` hunk only), three inlays tests, `charxWriterGuards.test.ts`; untracked `src/ts/media/canvasEncode.ts`, `canvasEncode.test.ts`. No overlap with the files in section 8.
- `claude/phone-rows-1203`: clean. `claude/records-1203`: Agents record files only. Open PRs: none (`gh pr list --repo yor42/RisuTanium --state open`: `[]`).
- #1174 (same-file chunk overlap, `tauriByteTransport.ts` writer) is not staged; a #1145 that leaves the page writer alone does not collide, but a `BLOB_PIECE_BYTES` or writer change would.

## 9. Stage split evidence (Q9)

Facts that bound a split (not a decision):
1. Rust engine alone is dead code until wired; 1033 shipped A (Rust, host tests) then B (wiring) as separate PRs, with device rows owed after B. Host-testable Rust (open via `open_with`, whole-file read, SHA-256, temp+rename, keep-existing) can be developed and mutant-tested without a device, as 1033 stage A did (35 tests).
2. The single-URI capture and arm/take exist; for a single-selection pick (including one file chosen in a multi-select chooser, if Android returns `data.data` or a one-item clip: INFERRED) no Kotlin change is needed, only the page arming in `selectFileByDom` (`util.ts:264-331`). Multi-selection support is the only Kotlin work (section 3).
3. The large-file pickers (AssetInput, ModuleMenu, CharConfigPanel assets, Studio assets) are the multi-select ones; single-select pickers (background, folder, persona, audio) are the small-image ones except site 5 (audio).
4. Desktop: raw 4 MiB bodies already avoid base64; desktop needs a per-picker dialog path; no desktop measurement; lowest evidenced gain.
5. The shared `native_import` slot conflicts with a restore (Refused premise 4); any stage that opens through the slot must decide the conflict rule first.
6. The note-before-finish rule decides whether the Rust command is one call or two (hash, then finish); the 1033 job-flag alternative needs `nativeImportJobActive()` generalized or a second flag.

A split the evidence supports: stage 1 Rust command(s) (open reuse, copy+hash, finish/discard, status, abort; host tests; Cargo dep; tests of key parity against `Sha256`/subtle vectors); stage 2 page wiring in `globalApi.svelte.ts` plus `selectFileByDom` arming for Android and the first adopting picker (single-file) with device rows; stage 3 remaining pickers; stage 4 multi-URI capture (Kotlin) if single-selection coverage is judged insufficient; stage 5 desktop arm (optional, lowest gain). Smallest coherent first stage, by evidence: stage 1, because it is host-testable, has no Kotlin or capability change, and fixes the contract (two-step vs flag, slot isolation, key parity) that every later stage depends on. Reason this is not "wiring first": a TS-only stage cannot move bytes natively.

## Product and error choices for the orchestrator (what source shows today, not decided)

1. Failure of the native route: silent fall back to the JS page route (1033 does: capture null or open refused -> JS route, `backupRouter.ts:452-455`) vs a user-visible error. 1033's MC-5480/MC-pending decided "over-bound fallback shows nothing new"; no #1145 ruling exists.
2. Multi-selection beyond one file: native only for single pick, or build multi-URI capture (section 3).
3. Slot rule: share the `.bin` slot, add a second slot, or run the new job outside it (Refused premise 4).
4. Key-note order: two-step finish vs sweep stop flag (section 2).
5. Storage-full text for a Rust disk-full error on Tauri (section 6): unmapped today; a native copy could add a pre-check with `app_data_free_bytes` or map the error. New user text means 8 locales (translator).
6. Cancel and reload semantics mid-copy: 1033 refuses cancel after the point of no return and reattaches after a reload (MC-5481, MC-5484); a picked-asset copy has no such rule. A reload would drop the page's DB reference while Rust finishes: the new file is then orphaned until swept.
7. Files over the page-visible size rule: pickers pre-check `file.size` against the 1 GiB limit from the DOM `File`; the native source's own `fstat` size could differ (media providers).
8. Whether importer entry points (`characterCards`, `modules`, `processzip`) are in scope (MC-6340 reopen clause (ii) applies to them most directly).
9. Screen-off semantics: whether a picked copy needs the keep-alive and wake lock (stage C keys them to the slot's `copied_bytes`).
10. Hash crate choice (`ring` vs `sha2`+`asm` vs software `sha2`) is unmeasured on the phone (MC-6340 note; 1132 PC checks P1-P3 never run).

## Load-bearing risks

- The slot (Refused premise 4) and the sweep protection (section 2) are the two shared contracts; both are write-path/lifecycle critical (`.claude/rules/storage.md`: first review by `opus-reviewer`; changed contract = asset key derivation versus `noteAndSettleAssetWrite`, failure = key noted after rename so a sweep deletes a live asset; same scenario as the 1132 plan section 7).
- The `Cargo.lock` is untracked: the hash crate version is whatever the building machine holds; any citation of crate source must check the actual build's lock.
- Android media providers and non-seekable descriptors are unproven (UNKNOWN).
- Single-file pick in a multi chooser may or may not yield `data.data` (INFERRED only).

## UNCERTAIN (and the observation that settles it)

- Whether `Blob.slice()` read time is a large share of today's serial loop: a Note 9 row timing 4 MiB slice reads of a content-URI File (row 3 above).
- Native hash rate on aarch64 for `sha2` software vs `ring`: scratch bench (1132 P3).
- Single-URI behaviour of a multi-select chooser with one pick: SP1-style instrumented pick (`Agents/stages/1033/PLAN.md` SP1 recipe, adb touch on the picker allowed by MC-5489).
- Boot temp sweep margin vs a copy that starts before the sweep trigger (`lib.rs:378-395` text only).
- Text the user sees for an escaped picker error (`bootstrap.ts:649` handler not traced).
- Hunk-level collision with the #1154 worktree.

## BLAST RADIUS (counts)

- `saveAssetFromBlob`: 8 call sites in 7 files (grep, pattern `saveAssetFromBlob(`, non-test; plus `AssetInput.svelte`, `CustomBackgroundToggle.svelte`, `ModuleMenu.svelte`, `CharConfigPanel.svelte` x2, `folderMenu.ts`, `persona.ts`, `studioImport.svelte.ts`).
- `selectFileByDom` direct or wrapped: `selectSingleFileObject` / `selectMultipleFileObjects` callers 18 sites (grep count of the two names outside tests, excluding their own definitions, listed in the grep output of this session); `selectFileByDom` itself also used by importers (`characterCards.ts:241`, `modules.ts:884`, `plugins.svelte.ts:174`, `PlaygroundSubtitle.svelte:171`, `languageSettingsData.svelte.ts:347`). Arming inside `selectFileByDom` would touch ALL of them unless gated by caller; that is a decision for the plan.
- Whole-file `saveAsset` from picked files: at least 8 sites (section 1), not on the pieces path.

## Scratch artifacts

None besides this file. No repository file was written; no process started; no build or test run.
