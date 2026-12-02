[EDITORIAL]

# Gate 1 review, #1145 plan r2 (opus-reviewer, round 1)

## Summary

- Plan reviewed: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1145\PLAN-r2.md` (35,824 bytes). Snapshot read: worktree `C:\Projects\RisuAI\.claude\worktrees\1145-plan`, HEAD `f2133bca9` (git log confirmed), status only `?? Agents/mc/1145-plan.md` (git status confirmed). Rulings MC-6600..6608 read from that file. Resolved dependency source: `wry-0.57.1` (cargo registry), Rust std of rustc 1.98.1 (local sysroot `rust-src`). Versions from the main checkout's untracked `src-tauri/Cargo.lock` (the worktree has none): wry 0.57.1, tauri-plugin-fs 2.6.0, sha2 0.10.9.
- No SUBSTANTIVE finding. The five failure scenarios of the brief were falsified against source, and none holds against the plan as written (Evidence E1-E6). Every load-bearing file:line cite I reopened matches (E7).
- Ten EDITORIAL findings follow. The ones to fix in the plan before stage briefs are written: F1 (O1 and STATUS are stale; MC-6608 answered O1), F3 (what the page does when `copy` answers `busy`, and one shared resolve promise per set), F4 (a test that the native branch runs after the asset-limit check), and F5 (name the three UI-picker sites that are not opted in). Two questions go to the orchestrator: F8 (inlay disk-full coverage under MC-6603) and F9 (what happens to A and K if MC-6605 fails).
- Not executed: no build, test, mutant or device run. This is a plan gate, and the plan's tests do not exist yet. Every pass/fail statement below is source reading, not execution.

## Findings

### F1 EDITORIAL (fix-in-this-PR, plan text): O1 and the STATUS line ignore MC-6608
The plan's line 1 says `OPEN PRODUCT QUESTIONS`, and "Open items" still offers O1 as a choice. MC-6608 (`Agents/mc/1145-plan.md`) settles O1 with the plan's own recommended option: leave desktop whole-file writes of 4 MiB or less unmapped, and name the gap in the PR. Changes needed:
- record MC-6608 in "Changes from r1" or the dispositions;
- delete O1;
- set STATUS to plan ready;
- make the "Desktop gap" bullet in the storage-full section cite MC-6608 rather than O1;
- add a compatibility guard that a desktop plugin-fs `writeFile` failure of 4 MiB or less keeps its raw error. SF4 covers the unprefixed string but not that path by name.

Behaviour is unchanged, because the plan already recommended the chosen option.

### F2 EDITORIAL (fix-in-this-PR): the hand-coded errno table is wrong for EDQUOT on macOS; std already classifies these errors
The plan's classifier uses "Unix and Android: 28 `ENOSPC`, 122 `EDQUOT`". That 122 holds on Linux and Android, but Darwin's EDQUOT is 69. As written, a quota failure in a macOS desktop chunked write keeps the raw error, even though MC-6608 includes desktop chunked writes. ENOSPC (28) is correct on every Unix, so plain disk-full is covered and nothing is lost: the failure is a missed mapping only.

Simpler and correct alternative, verified in the local std source: `std/src/sys/io/error/unix.rs:113,123` maps `libc::EDQUOT => QuotaExceeded` and `libc::ENOSPC => StorageFull`, and `windows.rs:56,58` maps `ERROR_DISK_FULL | ERROR_HANDLE_DISK_FULL => StorageFull` and `ERROR_DISK_QUOTA_EXCEEDED => QuotaExceeded`. `StorageFull` has been stable since 1.83 and `QuotaExceeded` since 1.85 (`core/src/io/error.rs:862-873`); the local toolchain is 1.98.1 and Cargo.toml has no `rust-version`. `matches!(e.kind(), ErrorKind::StorageFull | ErrorKind::QuotaExceeded)` uses each target's own constants, so no table is needed. Fakes can inject the error with `io::Error::from(ErrorKind::StorageFull)`.

Trade-off: RS1's "both families on any host" table test becomes a host-family test. If the designer keeps the pure table, it must use `libc::ENOSPC` and `libc::EDQUOT` under `cfg(unix)` (`libc = "0.2"` is already a direct dependency, Cargo.toml:55) or add a Darwin row. RS1's "122 true" then needs a target condition.

### F3 EDITORIAL (fix-in-this-PR, plan B and A text): the page's reaction to `copy` → `busy`, and concurrent first saves of one set, are unspecified
- A says `copy` "answers `busy` if another source of the set is copying" (RA19). The commit-order table lists `sourceRead`/`changed`/`failed`/`storageFull` for `copy`, but not `busy`. I11 says "a native copy failure closes the set", and `close` "stops a running copy through a flag". If an implementer reads `busy` (or `noJob`/`badState` on a re-save of a finished source) as a copy failure, a second save of the same set closes the set and aborts the first save's running copy.
- Same-set concurrency is reachable in a stage C site. Studio's `retryImportEntry` can run while the batch's `runLoop` is still saving (`studioImport.svelte.ts:87-88`: "the first loop and each retry"; `inFlight` counter). A re-save of an already finished File reaches `copy` for a source whose descriptor was dropped.
- Every interleaving I traced ends on the page route with no loss (E4), so this is not blocking. The plan should still say:
  - `copy` answers `busy`/`noJob`/`badState` → this file takes the page route and the set stays open;
  - only `sourceRead`/`changed`/`failed` close the set;
  - the set's resolution (`takeAll`, `open_set`, sample, map) is one memoised promise shared by concurrent first saves (otherwise the second `takeAll` gets `[]` from the one-shot, or a second `open_set` replaces the first job).
- Add one PB row with two concurrent saves of the same set, and its mutant "busy closes the set".

### F4 EDITORIAL (fix-in-this-PR, tests): no test pins the native branch after `assertBlobWithinAssetLimit`
`saveAssetFromBlob` refuses an over-limit Blob before any read (`globalApi.svelte.ts:664`; MC-755/MC-538, B4 in the dispositions). The plan's gate row lists Android, a registered File, `openWriter` and at least 16 MiB, but not the order against that check. No PB row or mutant pins it. Rust's `overBound` is 1 GiB, which may exceed the store limit, so a native branch placed first would save a file the product refuses. Callers pre-filter with `splitByAssetLimit` (`AssetInput.svelte:177`, `filePicker.ts:77`), so this is a defence-in-depth gap, not a live path.

Add: "registered File above `pickedAssetLimitBytes`: `AssetTooLargeError`, no `native_asset_*` call", with mutant "native branch before the limit check".

### F5 EDITORIAL (plan text): three UI-picker `saveAssetFromBlob` sites are neither opted in nor named as out of scope
MC-6607 puts "the UI pickers" in scope. Stage C opts in `ModuleMenu.svelte:319`, `CharConfigPanel.svelte:695, 1081` and `studio/assets/filePicker.ts`, and B opts in `AssetInput.svelte:172`. Three picker sites also reach `saveAssetFromBlob` through `selectSingleFileObject`, and the plan never mentions them:
- `CustomBackgroundToggle.svelte:18/33`;
- `folderMenu.ts:145/168`;
- `persona.ts:31/42`.

The sizing packet (sizing.md:124) classes them as small-image pickers, so leaving them out is reasonable, but the plan should record it: "not opted in: background, folder, persona (small images; they keep the page route, I9)". The "whole-read `saveAsset` callers" out-of-scope bullet does not cover them, because they call `saveAssetFromBlob`.

### F6 EDITORIAL (plan text): the security section should state why Rust does not bind URIs to the capture
The brief asks about "a URI from another page/origin". The Kotlin capture is bound to a token and cleared by `newPage()` (`ImportPickCapture.kt:73-90`, `MainActivity.kt:344`). But the new Rust commands accept any URI the page names that passes `check_target`, exactly as `native_import_open_uri` does today (`native_import.rs:1318-1331`, `open_with` :564-578). This adds no read capability. `native_import_sample` already returns up to 8 windows of 4096 bytes at page-chosen offsets per call, with no call limit (`native_import.rs:388-399`), from any foreign URI that `check_target` passes. The plan should say this in I7 or the K section: own provider, non-`content:`, non-canonical and over-length URIs are refused before open (RA15, RA18), and the commands add no capability beyond #1033's. Its stated inherited limitation, that the legacy object exposes URI strings to any frame, is accurate (`ImportPickBridge.kt:11-13`).

### F7 EDITORIAL (plan text): small precision items
- (a) `sameWindow` is module-private (`nativeImport.ts:401`, `function sameWindow`, not exported). B must export it or reuse `sampleOffsets` (exported at :302) with its own compare; the plan's "the `sameWindow` rule" leaves that open.
- (b) Stage S lists the failure strings of `write_chunk_final_with` as create `:155`, append `:157-159`, sync and rename. It misses `fs::create_dir_all(directory)` at `chunked_io.rs:139` ("failed to create {dir}"), which can also hit ENOSPC on chunk 0. Prefix that site too, or say why not.
- (c) SF1/SF2 are labelled regression reproducers. They fail on the base `f2133bca9` for the stated reason, because `rethrowStorageFull` rethrows the raw string (`globalApi.svelte.ts:492-500`). But the fake already emits the post-change Rust string. The user-visible defect (a raw ENOSPC string shown on disk-full) is reproduced only by SF1 and RS2 together, and RS2 cannot run on the base because the classifier does not exist there. State that split in the table, so the reproducer claim is not read as end-to-end.
- (d) "Rewrite alternative: Not required (no Gate 1 'Simpler path'; the brief does not ask)": Gate 1 carries the reviewer's Simpler path (below), so the plan's sentence can go.

### F8 QUESTION (not a REJECT; for the orchestrator or maintainer): does MC-6603 cover inlay writes?
MC-6603 says "a disk-full failure in the app gets a new message … mapped on both the native route and today's Tauri page route". The plan maps only `rethrowStorageFull` (asset saves). `inlays.ts:69-80` (`writeInlay`) maps only a browser `QuotaExceededError` to `assetSaveStorageFull`. After S, a Tauri inlay write that runs out of disk shows the raw `storage-full: failed to write …` string. That is unchanged apart from the prefix, but it is not the new text. If MC-6603 is read as asset saves only, the plan should say so in its out-of-scope list. If it covers every app write, inlays need the same arm (small, adjacent). The rulings file does not settle this.

### F9 QUESTION and recommendation (not a REJECT): A and K merge before the MC-6605 go/no-go
DB-6 runs "before B merges", which satisfies MC-6605's literal placement. A and K, though, merge first. If B fails the rule, main is left with five unused Rust IPC commands and an unused Kotlin `takeAll` ("dead code pending a decision", Risks). MC-6605 does not say what happens to A and K in that case. The plan correctly hands this to the orchestrator.

Recommendation: decide it before A's brief, not after. Either run DB-6 on a never-merge S+A+K+B stack (the MC-5489 spike pattern; MC-5572 allows adb picker taps on the Note 9), or record that A and K are reverted if DB-6 fails. Security cost of leaving them: low, because F6 shows the new commands add no read capability. The cost is maintenance only.

### F10 EDITORIAL (advisory): device rows per stage are implicit for S, A and K
S, A and K have no device row, and B carries DB-1..DB-7. That is coherent, because A and K are unreachable without B and S's ENOSPC is unit-tested only ("PC rows: none"). Write "device rows: none" explicitly under S, A and K, so stage briefs do not invent rows.

## Acceptance-criteria walk (gates.md "Gate 1 and Gate 2 acceptance criteria")

| Criterion | Result |
|---|---|
| Premises re-opened | 31 cites re-opened, 31 match (E7). The inherited claims (no persistable grant, export/import key handling) are labelled INHERITED and are not decision-critical against the rulings. The capability-file claim was checked independently: `src-tauri/build.rs` is `tauri_build::build()` with no app manifest, so app commands need no capability entry. |
| Invariants | I1-I11 coherent. I1 holds by construction, because `finish` binds the key to the source's own digest (E2). I3 matches `chunked_io.rs:165-172`. I5 matches `take_or_walk_holding` (`app_fs.rs:318-336`). |
| Acceptance scenarios | S1-S11 cover the five brief scenarios. F3 and F4 add two rows. |
| Stage coherence and serialization | S → A/K (disjoint files) → B → C; the #1154 and #1174 collisions are named. F9 is a sequencing question. |
| Test labels | Correct apart from F7(c). PB1's predicted base count "got 10" checks out: 17 MiB in 4 MiB pieces gives 5 chunk sends per file, with `WRITE_CHUNK_BYTES` ≥ piece size, `tauriByteTransport.ts:402-410`. KC4's existing test name `severalClipItemsOrACancelCaptureNothing` exists (`ImportPickCaptureTest.kt:140`). |
| Mutants | Meaningful, one rule each. Missing: "busy closes the set" (F3) and "native branch before the limit check" (F4). |
| Device rows | DB-1..DB-7 on B; DB-6 is MC-6605 (same-run page route vs native, 64 MiB, Documents provider, 3 runs each, medians, no stall timeout). F10. |
| MC-6605 placement | Before B merges: correct. F9 for A and K. |
| Rulings applied | MC-6600 (stage K required), MC-6601 (silent fallback, console reason), MC-6602 (reload lost silently, temp cleared at next `open_set` or process start), MC-6603 (new key, S), MC-6604 (partial failure: earlier stay, the rest go to the page route), MC-6605, MC-6606 (no wake lock, DB-5 diagnostic), MC-6607 (pickers only), MC-6608 (F1: applied in substance, plan text stale). Native `storageFull` is shown directly, with no page-route retry. MC-6601's examples do not include disk-full, while MC-6603 maps it "on the native route", so this is not an invented decision. |

## Evidence

E1. Scenario "a sweep deletes a live asset because the key is noted after the rename". REFUTED for the plan as written (source reading).
- Plan order: `copy` → key → `await noteAndSettleAssetWrite(key)` → `finish` (is_file/rename). This is the order of `saveAssetFromPieces` (`globalApi.svelte.ts:579-594`; note at :591 before `writer.finish` at :593).
- `noteAndSettleAssetWrite` notes synchronously, then awaits the pending deletion (`globalApi.svelte.ts:220-223`). The store2 sweep reads `writtenThisPage` live (`maintenance.ts:89`).
- The native temp is invisible to the sweep: `list_assets_sized` hides `risu-write-<16 hex>.tmp` at every depth (`asset_batch.rs:2459-2485`).
- Extra margin: AssetInput holds `beginBusy('assetAdd')` across the loop (`AssetInput.svelte:182`), and `shouldStop` includes `busy.isBusy()` (`maintenance.ts:92`).
- Mutant "finish before note" is killed by PB3.

E2. Scenario "wrong File/URI pair gets the other file's key" and "an export carries a key whose bytes don't hash to its name". REFUTED (reasoning).
- `finish` refuses any key that is not `assets/` + that source's own digest + extension (RA5). The digest is computed over exactly the bytes appended to the temp. So a stored key always hashes its stored bytes, and export writes keys verbatim.
- A wrong map could only store another source's bytes under that source's own hash.
- The two-way-unique rule with equal counts prevents it: the lookalike source's true file also matches it, so neither maps (MP3). This relies on a bijection of URIs and Files, which I verified. MainActivity passes the same `checked` Intent to the capture and to `super.onActivityResult` (`MainActivity.kt:294-315`). wry builds the WebView's list from `clipData` items when `clipData != null`, else from `parseResult` (`wry-0.57.1/src/android/kotlin/RustWebChromeClient.kt:419-434`). That is exactly the plan's `takeAll` rule (clip when not empty, else `[dataUri]`).
- Sample windows are spread over the whole file, first at 0 and last at the end (`nativeImport.ts:302-304`).

E3. Scenario "a URI from another page/origin or the app's own provider is opened". REFUTED.
- Kotlin: every clip item passes `isForeignContentUri` or the whole result becomes a cancel (`PickerResultPolicy.kt:40-67`). The capture is token-bound and one-shot (`ImportPickCapture.kt:63-80`), and `newPage()` clears it (`MainActivity.kt:344`). Listener replies go to the main frame only; the legacy-object limitation is named.
- Rust: `check_target` runs before the opener in `open_with` (`native_import.rs:571`). It refuses own provider, non-`content`, host-less, non-canonical, NUL and over-4096 URIs (`export_append.rs:22-46`).
- See F6 for why no Rust-side binding is needed.

E4. Interleavings traced (reasoning), each ending on the page route with no loss:
- `open_set` replace while hashed → temp removed → `finish` fails → page route;
- `close` vs `finish` rename → ENOENT → page route, or NotFound on remove after the rename;
- reload mid-copy → the copy finishes on the worker → `holds_temp` keeps the new page's boot walk out of `assets` (`app_fs.rs:324-336`) → the temp is removed at the next `open_set` or by the startup walk (cutoff = process start, `app_fs.rs:276-286`);
- a second pick during a copy → `busy` → page route;
- same-set concurrency → see F3.

E5. Scenario "a .bin restore job is closed or blocked by an asset save". REFUTED.
- The asset job lives in its own slot. The import slot's `install` closes only its own job (`native_import.rs:357-364`), and the plan never calls it (RA16).
- The shared Kotlin capture is safe: `backupRouter` takes its URI right in `onchange`, before any other arm can happen (`backupRouter.ts:436-455`). A later arm only replaces a capture already consumed.
- `lib.rs:394` changes to an OR, which only widens the hold.

E6. Storage-full path (S).
- Android `write_chunk` rejects with the Rust string (`lib.rs:101-118`). That string reaches `rethrowStorageFull` unwrapped: `createChunkedWriter` rethrows it (`tauriByteTransport.ts:368-373`), `openWriter` passes it through (`tauriFilesStore.ts:253-256`), and `write` → `writeFileAtomic` → `writeChunked` on Android (`tauriAtomicWrite.ts:112-116`).
- Desktop above 4 MiB: `Outcome::Error` becomes `throw new Error(item.message)` (`tauriByteTransport.ts:229-230`).
- The io error keeps its OS code to the format site: `RealOps::append` uses `write_all` (`durable_write.rs:175-185`).
- No TS matcher depends on the text of a storage-full chunk error. A grep of src (non-test) for `failed to (write|create|flush|rename)|No space|ENOSPC|disk full|os error 28` matches only test fakes.

E7. Cites re-opened, 31 of 31 match (COMPLETE for the cites I selected as load-bearing; the plan's other cites were not all opened):
- `globalApi.svelte.ts` :220-223, :388-430, :492-500, :510-518, :579-605, :588, :644, :659-688;
- `util.ts` :94-108, :264-331, :275, :317-320;
- `AssetInput.svelte` :172-207;
- `hostBridge.ts` :560, :587-617;
- `nativeImport.ts` :302, :401;
- `tauriByteTransport.ts` :69, :120-123, :125-130, :220-234, :329;
- `tauriAtomicWrite.ts` :112-120;
- `lib.rs` :101-118, :386-399;
- `chunked_io.rs` :97-196;
- `asset_batch.rs` :66-83;
- `durable_write.rs` :225-230;
- `export_append.rs` :22;
- `native_import.rs` :82-106, :302-304, :357-386;
- `ImportPickCapture.kt` (all); `PickerResultPolicy.kt` (all); `ImportPickBridge.kt` (all); `BridgeScope.kt` :278-298; `HostMessageListener.kt` :192-194; `MainActivity.kt` :290-316;
- `en.ts` :5011.

## Simpler path (MC-777, advisory)

- The plan's complexity comes from the subsystem's structure, not the design. The WebView chooser hands the page `File` objects and hides their URIs, so a native copy has to recover the File-to-URI pairing (capture plus mapping).
- The structural alternative removes the mapping problem: an Android-native pick that returns URIs (the dialog plugin), with Rust copying and naming. But MC-5480 and MC-6601 depend on the page keeping its `File` as the silent fallback, and MC-5480 explicitly rejected `dialog:allow-open`. That alternative therefore trades this failure class for a product reversal. Not recommended.
- Within the chosen mechanism I found no simpler shape that keeps the fallback. One-job-per-file is rejected for a stated reason (U1 grant freshness). Mapping by order would need proof that Chromium keeps ClipData order; DB-7 could gather that, but windows would still be needed as the identity check, so it would not simplify.
- One local simplification: classify storage-full with std's `ErrorKind::StorageFull | QuotaExceeded` instead of a hand errno table (F2).

## Open items

- F8 (inlay coverage of MC-6603) and F9 (A and K if DB-6 fails) go to the orchestrator, and to the maintainer if F8 is a product reading.
- U1 and U2 stay UNKNOWN until DB-4 and DB-1, as the plan says.

## Commands and artifacts

- Commands (read-only): `git -C <worktree> log --oneline -3`; `git -C <worktree> status --short`; `git -C <worktree> ls-files src-tauri/Cargo.lock` (empty); `Select-String` on `C:\Projects\RisuAI\src-tauri\Cargo.lock` for wry/sha2/tauri-plugin-fs; `rustc --version` (1.98.1); `Select-String` over the local std `rust-src` for the StorageFull/QuotaExceeded maps; Grep/Read on the files listed in E7, plus `maintenance.ts`, `app_fs.rs`, `tauriFilesStore.ts`, `studioImport.svelte.ts`, `filePicker.ts`, `backupRouter.ts`, `inlays.ts` and the wry Kotlin sources.
- No repository writes, no index operations, no scratch files apart from this report.
