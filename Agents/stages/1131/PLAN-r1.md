STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #1131 Native `.bin` export writer (desktop, then Android) - plan r1

Designer plan r1 (2026-12-01). Inputs: brief `%TEMP%\risu-b715\1131\brief-designer.md`, sizing `%TEMP%\risu-b715\1131\sizing.md`, `Agents/mc/1131.md` (MC-6330..6333), template `Agents/stages/1033/PLAN.md`. Snapshot: worktree `.claude/worktrees/1131-rust-export` at origin/main `84305ee89` (`git log -1`; untracked only `Agents/mc/1131.md`). Upstream reader read from the in-tree `upstream` remote ref (`upstream/main` = `edcd687e2`, 2026-11-28; the clone is shallow). Crate facts from the main checkout's untracked `src-tauri/Cargo.lock` (tauri 2.12.1, tauri-plugin-fs 2.6.0, libc 0.2.189, tempfile 3.27.0 transitive only). Read-only; nothing built or run. Labels: V = read in source this session, I = inferred, E = estimate. Paths relative to the worktree.

## Summary

- One native export job per process owns the output (desktop: `std::fs::File` on the dialog path; Android, stage B: one held SAF write descriptor, MC-6332) and an unlinked staging file. The page keeps every prompt, omission, encode and notice; Rust frames and copies `assets/**` file to file, so asset bytes never cross the bridge.
- Order (MC-6330): after the native open the page pushes the asset key list, encodes the database (with the late cold-unit pass) and streams `database.risudat` into staging, then pushes inlays, cold units, stubs and late units into the output, then starts the job. Rust writes the assets, then appends the staged database last, syncs, checks the size and ends. From `start` on the page may sleep.
- Design question 1 settled: `database.risudat` stays the last entry. VERIFIED: upstream's original loader (`4f58a12b4`, an ancestor of `upstream/main`) applies the database the moment it reads that entry and then calls `relaunch()` / sets `location.search`, so entries after it are never read; current `upstream/main` defers the database (`pendingDatabase`) and is order-free. Writing it first would silently lose every later asset on older upstream readers (MC-175).
- Open-time refusal falls back silently to the unchanged JS route (MC-6331); after the first output byte a failure is a failure. Partial files keep today's behaviour (MC-6333).
- Android raw request bodies are not available (the bridge sends bytes as a JSON array, tauriAssetBatch.ts:80-97, V), so page-produced entries go as base64 there (stage B). Desktop uses raw bodies. The bulk, assets, never crosses either bridge.
- Stages: A (Rust core + desktop path + TS route, fallback, reload follow, sweep flag, notice; PC rows), B (Android URI arm and b64 put; Note 9 rows), C (keep-alive reuse after #1033 C merges). Each is its own PR.
- Open product questions: OQ1 reload-follow end text, OQ2 snapshot moment, OQ3 card step order. OQ1 blocks only the reattach strings of stage A.

## Requirements and scope

In scope: MC-326 item 6 "Faster export" and "Background export" for the full `.bin` export on Tauri apps; MC-328 2 (native export after native import); MC-6330..6333; D8 (JS pipeline stays as web, Node and fallback, shared golden vectors); MC-175/MC-223/MC-774/MC-3074/MC-3076 unchanged because every prompt and omission stays in the page before the writer opens (backuplocal.ts:1213-1320, V).

Out of scope: `.rtb` (MC-327, MC-686; zip writer is a different mechanism, not needed for this goal); the partial export (`SavePartialLocalBackup`, stays JS); web and Node writers; hashing (#1132); a resume record (MC-5482 precedent); native inlay-body reads (legacy IndexedDB inlays are page-only, inlayBackupExport.ts:359-363, V; all inlays stay page-pushed); a free-space precheck (none today).

Parity rule: for the same data and key list, the native file holds the same entry multiset as the JS route (same names, same bodies, same framing), with `database.risudat` exactly once and last. Entry order differs only by moving the page-produced non-database entries ahead of the assets; asset order is the page's key order. The missing-asset list, oversize prompts, failure texts and file outcomes (`deleted`/`kept`/`untouched`) match the JS route; the notice adds the MC-6330 sentence.

## Approach and stages

### Entry order and compatibility (question 1)
- Container: `[u32 nameLen][name][u32 dataLen][data]`, lengths in platform byte order (exportWriters.ts:46-81, V), little-endian on every shipped target (I). Rust writes `u32::to_le_bytes`.
- Fork reader: indexes the whole file, then takes the last `database.risudat` (storeImport.ts:294-316, V); order-tolerant.
- Upstream readers: `upstream/main` buffers the database and decodes it after the stream ends (scratch copy of `git show upstream/main:src/ts/drive/backuplocal.ts`, lines 430, 486-488, 532-549, V); cold units and assets are handled per entry, inline (491-520, V). Upstream's 2023 loader (`git show 4f58a12b4:src/ts/drive/backuplocal.ts`, 148-168, V) and the fork's pre-June-2026 copy (`cb16b6c8b^1`, 483-511, V) decode the database on its entry, then `relaunch()` (Tauri) or `location.search = ''` (web). The shallow upstream history shows the deferral arriving in `e81b12038` (2026-11-26) (V for the pickaxe hit; whether an older upstream release already deferred is UNKNOWN because history before the graft is missing). Consequence: database-first loses every later entry on those readers (Tauri: VERIFIED call; web navigation on `location.search` assignment: I). Decision: database held and written last.
- Holding: staged on disk, not in memory, because the page today holds the encoded pieces only briefly (backuplocal.ts:166-183, V) and a legacy database can reach hundreds of MB (sizing Q1). Staging file `<app_data_dir>/export-staging/risu-export-<16hex>.tmp`, created at open; unix: unlinked right after open (the held descriptor keeps it), Windows: opened with `FILE_FLAG_DELETE_ON_CLOSE` (std `OpenOptionsExt::custom_flags`, constant named in code), so a kill leaves nothing (I: OS semantics; R13 tests it per host). `native_export_open` also clears that directory when no job exists (power-loss leftovers). No new crate.
- Non-database page entries move ahead of the assets; every upstream reader handles them per entry with no order dependency (lines above, V); the fork reader is index-based (V). Their relative order is kept: inlays, cold units, stubs, late units.

### Page sequence on the native route (question 2; backuplocal.ts after `writer.init`, 1328-1339)
1. Eligibility: Tauri app, not a server export, stage A: `transportKind() === 'desktop'` (tauriAssetBatch.ts:89-96, V), stage B adds `'android'`. Otherwise the JS route runs as today.
2. `native_export_open_path(path)` (A) / `native_export_open_uri(uri)` (B) -> `{job}`. Refusal of any kind (unknown command, `busy`, path or target refused, provider refuses `wt`, staging not creatable) -> phase note `native export: fallback (<reason>)` and the JS route continues with the same `TauriWriter`; nothing else is shown (MC-6331).
3. `native_export_keys(job, keys[])` in pages of at most 4096 keys / 1 MiB, the page's final filtered `listing.keys` (after `withoutPackAssets` and both oversize filters, backuplocal.ts:1275-1297, V). Rust validates each key at push (rules below); an over-bound answer (192 MiB accounted, E, as 1033) -> `native_export_close` and fallback. Still no output byte.
4. Encode: `encodeDatabaseWithLateColdStorage` exactly as today (backuplocal.ts:105-133, V), moved ahead of the asset phase; this is the snapshot (MC-6330; OQ2). The late pass runs inside it, so it is before handoff by construction (sizing Q6).
5. `writeDatabaseEntry(stagingWriter, dbData)` (166-183, V): framed in TS into staging (`to = db`). Pieces are dropped as today.
6. Into the output (`to = out`), in today's relative order: `writeInlaysToBackup` (1422-1428), cold payloads (1432-1437), `writeStubPayloadsAndRelease` (1447), late payloads (1448-1452). First output byte = point of no return.
7. `native_export_start(job)`: Rust seals staging and starts the thread; the page polls `native_export_status` every 500 ms (a frozen page simply stops polling), maps counts onto the `assets` step and its skipped-items line (1363-1372), and at terminal pages the missing keys, builds `omitted` and the notice exactly as 1463-1522 (V) do, adding the MC-6330 sentence to both the omission notice and the done summary, then `native_export_close`.
- TS seam: `NativeExportWriter implements ExportByteWriter` (4 MiB buffering like `TauriWriter`, exportWriters.ts:380-410, V) with a fixed `to`; two `LocalWriter`s share the job (output and staging). Framing of page entries stays in `writeBackupEntry`/`encodeBackupEntryHeader` (exportWriters.ts:51-81) and the 4 GiB checks in `LocalWriter` (globalApi.svelte.ts:2437-2460, V). Rust treats page bytes as opaque except the staging seal.

### Rust job (question 3)
- One process-static slot (pattern of `native_import::slot()`, native_import.rs:282-302, V), new module, own slot. Random 64-bit token per job; stale token -> `noJob`.
- States, forward only: `open` (accepting keys and puts) -> `writing` (thread) -> terminal `done` | `failed(reason)` | `changed(key)` | `tooLarge(key)`; terminal records `synced`, `sizeChecked`, `removed`.
- Open: refused `busy` while a job is `writing` or `native_import::slot_holds_job()` (read-only call, native_import.rs:302, V; no edit there). A previous `open` job (its page is gone) is aborted first. Staging is created before the output is opened; a staging failure leaves no output created.
- Puts: `to = out | db`; at most 4 MiB per call (`export_append::MAX_CHUNK_BYTES`, export_append.rs:13, V). Refused after `start`. A write error on either file -> job `failed`, desktop file removed.
- Seal at `start`: staging must parse as exactly one entry named `database.risudat` whose declared length tiles the staging length; else `badStaging`, job `failed`.
- Asset rules per key (question 5): key must start with `assets/`, pass `addressable_violation` and `guarded_asset_path` (asset_batch.rs:107-157, V; `guarded_asset_path` becomes `pub(crate)`); a refused key is never opened and counts `missing` (the JS route's batch `invalid` frame then the ranged read also end in `missing`, backuplocal.ts:1384-1388, I). `store2/**`, `store2-commit`, `store2-fence` can never pass the `assets/` rule (store2_gate.rs:54-56, inherited). Open: NotFound or any open error -> `missing`; not a regular file -> `missing` (the store lists links to directories, backuplocal.ts:1268-1272, V); `fstat` size > `u32::MAX` -> terminal `tooLarge(key)` before the header (parity with `BackupAssetTooLargeError`, 724-725, V). Then header with the basename (`\` folded to `/`, last segment; globalApi.svelte.ts:2035-2047, V) and exactly `size` bytes through one reused 1 MiB buffer; a read error or early EOF -> `changed(key)`; a non-empty one-byte probe after `size` bytes or a different size at a closing `fstat` -> `changed(key)` (parity with 772-773, V). A rename over the asset during the read keeps the old inode readable (I; consistent bytes, no worse than the JS ranged reads).
- Finish: append staging (rewound) after the last asset; `sync_all` (failure is not fatal and answers `synced: false`, parity with export_append.rs:63-79, V); `fstat` of the held output: on a regular file a size other than bytes written -> `failed(size)` (parity with exportWriters.ts:311-317, V); not a regular file or unstat-able -> note only (parity with the reopen codes). Then the output and staging handles drop, then the state turns terminal. The file is complete without the page.
- Failure removal: on the path arm the thread removes the output at any failure terminal and records `removed`; the URI arm never removes (a content URI cannot be removed today, sizing Q2/Q5). `native_export_abort(job)` = failure of an `open` job with the same removal rule.
- Close: `native_export_close(job)` releases a terminal job or an `open` job with zero output bytes (the fallback case; no removal, the JS route writes the same target next). Refused `busy` while `writing`; refused `notEmpty` on an `open` job with output bytes (caller must abort).
- `native_export_status(job?, missingFrom?)`: state, total keys, current index, counts `{written, missing}`, bytes written, terminal fields, a page of missing keys (in key order) and `missingNext`.

### Commands and transport (question 4)
- Desktop: `native_export_put(request)` raw body (`asset_batch::raw_body`, asset_batch.rs:91-96, V) with headers `x-risu-export-job`, `x-risu-export-to`, as `write_chunk_raw` reads headers (lib.rs:214-219, V). Android (B): `native_export_put_b64(job, to, data)` through `export_append::decode_chunk` (50-61, V).
- Path arm (A): absolute, NUL-free, allowed by `app.fs_scope()` (the dialog's `save` adds the picked file, plugin-dialog 2.8.1 commands.rs:222-255, V; resolved version inherited from the 1033 plan's lock read), not under `app_data_dir()`, an existing target must be a regular file (unix: not a symlink, `symlink_metadata`); `create + truncate + write`. Same shape as #1033 D's `native_import_open_path` (origin/claude/1033-d, not merged; I), duplicated locally so `native_import.rs` is not edited.
- URI arm (B): `export_append::check_target(uri, identifier)` (22-46, V), then `app.fs().open(FilePath::Url, write+truncate)` on a blocking worker (same options as export_append.rs:132-141, V; plugin mode `wt` inherited). The returned `File` is held in the slot (descriptor-from-fd inherited, sizing Q2).
- Registration: new handlers appended after `native_reply_discard` in lib.rs (707-749, V), away from the 1033-D insertion at 734-735.

### Page outcome, fallback, reload (questions 3-4)
- Outcome mapping: `done` -> notice as today plus the MC-6330 sentence; `changed(key)` -> `BackupAssetChangedError(key)`; `tooLarge(key)` -> `BackupAssetTooLargeError(key)`; `failed` -> `Error(reason)`. `discardFailedExportFile` (exportShell.ts:271-294, V) gains a `NativeExportWriter` branch: no output byte -> `untouched`; path arm -> `deleted` when Rust removed it, else `kept`; URI arm -> `kept`. A page-side failure before `start` calls `native_export_abort` first. No Cancel on Tauri apps (exportShell.ts:221-232, V), so no cancel path.
- Reload (platform-neutral, stage A, pattern of `nativeImportAtBoot`, nativeImport.ts:664-694, V): at boot read `native_export_status()`; `open` -> abort at once, no card (the feeding page is gone; desktop file removed; Android partial kept, as a kill, MC-6333); `writing` -> set `nativeExportJobActive`, begin busy `backupSave`, follow on a card without Cancel; terminal -> the end text (OQ1), close, clear flag, end busy. The flag joins the asset sweep's `shouldStop` (maintenance.ts:92, V), since the busy entry of the exporting page is gone after a reload and the sweep could otherwise delete assets the job is about to read.

### Android keep-alive
- Until C: the exporting page's busy `backupSave` keeps the dataSync service as today; after a reload the follow's busy entry restarts it (same interim as #1033 B). C (after #1033 C merges): JNI `nativeExportActiveBytes()` and the native stop guard and partial wake lock policy of #1033 C extended to a `writing` export.

### Stages
| Stage | Content | Depends on |
|---|---|---|
| A | `native_export.rs` (core, slot, path arm, raw put, keys, start, status, abort, close), `asset_batch.rs` visibility, lib.rs; `nativeExport.ts`, backuplocal native branch, exportShell discard branch, boot follow, sweep flag, en.ts + 7 locales (translator, MC-058); vectors; tests; PC rows | #1033 D merged first, or rebase the lib.rs list |
| B | URI arm, `native_export_put_b64`, Android eligibility; Note 9 rows | A |
| C | JNI + KeepAlive reuse | A, #1033 C merged |

Evidence for Rust PRs (inherited rule from the 1033 plan): host `cargo test` output for `native_export`, `cargo check --target aarch64-linux-android`; `rust-check.yml` is not required and does not build Android. Each stage writes `Agents/stages/1131/STAGE_HANDOFF.md`.

## Expected files

- A: `src-tauri/src/native_export.rs` (new; about 750 + 900 test lines, E); `src-tauri/src/asset_batch.rs` (`guarded_asset_path` visibility, about 2 lines); `src-tauri/src/lib.rs` (mod, handlers); `src/ts/drive/nativeExport.ts` (new; commands, writer, route, poll, boot follow, flag); `src/ts/drive/backuplocal.ts` (native branch after 1339; encode/inlay/cold calls reused, not changed); `src/ts/drive/exportShell.ts` (discard branch); `src/ts/bootstrap.ts` (one call beside `nativeImportAtBoot`, 476); `src/ts/storage/store2/maintenance.ts` (flag in `shouldStop`); `src/lang/en.ts` + 7 locales; `src/ts/drive/tests/binGoldens/native-export/{vectors.json, page-out.bin, page-db.bin, expected.bin}` + README row; tests `src/ts/drive/tests/backuplocalExportNative.test.ts`, `nativeExport.test.ts`, `nativeExportFake.ts`, `nativeExportVectors.test.ts`.
- B: `native_export.rs` (URI arm, b64 put, about 120 + 150 test), lib.rs, `nativeExport.ts` eligibility, tests.
- C: Kotlin KeepAlive files (owned by 1033-c until it merges), lib.rs JNI.
- Collisions: lib.rs handler list (1033-D adds one line at 735; ours go at the end of the list); not touched: `native_import.rs` (V by `git diff --stat origin/main...origin/claude/1033-d`: D changes lib.rs, native_import.rs, backupRouter.ts, backuplocal.ts import region, nativeImport.ts and its tests); backuplocal.ts hunks are disjoint (export 1321-1460 vs import 2148-2550). `nativeImport.ts` is not edited (the export gets its own flag).

## Invariants and compatibility

- I1 `database.risudat` appears exactly once and last in every native file that reaches `done`.
- I2 Every prompt, omission (MC-223, MC-774, MC-3074/3076) and consent happens before the native open; the page entries Rust receives are the bytes the JS route would write for them.
- I3 Rust reads only keys that start with `assets/` and pass the existing key rules; nothing under `store2` or outside `<app_data_dir>/assets` is ever opened.
- I4 Entry header for an asset = `encodeBackupEntryHeader(TextEncoder(getBasename(key)), size)` byte for byte.
- I5 Fallback only before the first output byte; never two writers on one target.
- I6 A terminal state is set only after the output handle is synced (best effort) and dropped.
- I7 The path arm removes its file on failure; the URI arm never removes; no marker, record or format change (MC-6333).
- I8 Web, Node, partial export and `.rtb` code paths are byte-for-byte unchanged.
- I9 While a native export job is `writing`, no asset sweep runs on any page of this process.
- MC-350: no persisted format or stored-data change; the staging file is never part of the store.

## Acceptance scenarios

- S1 Desktop full export, native route: file restores through the fork loader with every asset, inlay, cold unit and the database; no asset byte crossed the invoke bridge.
- S2 Same data through JS and native routes: equal entry multisets except the database body (fresh uuids); database last in both.
- S3 Open refused (each reason) -> JS route runs, valid file, no new UI.
- S4 Failure after the first byte (put error, `changed`, `tooLarge`, size mismatch) -> no route switch; desktop `deleted` (or `kept` if removal failed), Android `kept`, existing failure texts.
- S5 Missing and invalid keys -> listed in the notice as on the JS route; export completes.
- S6 Snapshot: database pushed and encoded before any output byte and before `start`; notice carries the MC-6330 sentence.
- S7 Page reload during `writing` -> job completes, follow card, flag blocks the asset sweep; during `open` -> aborted, no card.
- S8 Kill during `writing` -> partial file, no notice next start; staging leaves nothing.
- S9 Older upstream reader model and current upstream reader decode the native file (PC).
- S10 Android (B): held `wt` descriptor for a long export, screen off, second provider.

## Required tests

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | S1, S6 | regression reproducer, DESIGNED, NOT DEMONSTRATED | `84305ee89`: the real `SaveLocalBackup` on a faked desktop Tauri transport calls `get_assets_batch`/`read_range` and `writeFile` with asset bytes; the assertions "no asset bytes in any invoke, `native_export_open` then `keys` then `put(db)` before any `put(out)` then `start`" fail on the call log (the test imports only modules present on base; the fake answers unknown commands like Tauri) | synthetic db via save-gen helpers, 5 assets incl. a pack asset and an oversize one |
| T2 | S3 | compatibility guard (passes before and after) | passes on base (JS route is the only route) | same; fake refuses open with each reason |
| T3 | S4 | compatibility guard, new contract | n/a pre-fix | fake fails `put(out)` / reports `changed`, `tooLarge`, `failed(size)`; asserts no `writeFile`, outcome texts and `deleted`/`kept` |
| T4 | S5 | compatibility guard | n/a pre-fix | fake status pages missing keys; notice text equals the JS route's for the same missing set |
| T5 | S6 | compatibility guard | n/a pre-fix | call-order log; notice and done summary contain the new string key |
| T6 | S7 | compatibility guard | n/a pre-fix | boot with fake status `open`/`writing`/terminal/`none`; abort, flag, busy, card, close |
| T7 | S7, I9 | compatibility guard | n/a pre-fix | maintenance `shouldStop` true while the export flag is set |
| T8 | I8 | compatibility guard (before and after) | existing `exportWriters.test.ts`, `backuplocalExportTask.test.ts`, `backuplocalExportAndroid.test.ts`, `exportStreamedEntry.test.ts` pass unchanged | existing |
| T9 | S1, S2, I1 | compatibility guard | n/a pre-fix | `nativeExportVectors.test.ts`: generator captures the page bytes of a real `SaveLocalBackup` native run through the fake (MC-329), assembles `expected.bin` = out ++ framed assets in key order ++ staged db, restores it through real `LoadLocalBackup` (binGoldens pattern) and compares db, assets, cold units, inlays; asserts db last and once |
| T10 | I4 | compatibility guard (before and after) | passes on base (pins the JS framing) | `vectors.json` keys: plain, nested, backslash, multi-byte UTF-8, 0-byte, 1 MiB - 1, 1 MiB + 1 bodies |
| R1 | I4 | compatibility guard | n/a | Rust reads the same `vectors.json` (`include_str!`, pattern of asset_batch.rs:1636) and compares header bytes |
| R2 | S1, I1 | compatibility guard | n/a | core with an in-memory sink, asset fixture dir under `std::env::temp_dir()`, page bytes from `page-out.bin`/`page-db.bin`, key order from vectors -> equals `expected.bin`; last entry is the database |
| R3 | S5, I3 | compatibility guard | n/a | absent, directory, `store2/x`, `assets/../store2/x`, absolute, `assets/a/./b`, Windows `:` keys -> `missing`, a recording `FileOps` fake shows no open of a refused key |
| R4 | S4 | compatibility guard | n/a | fake reader short, erroring, growing; closing `fstat` differs -> `changed(key)`, nothing after it |
| R5 | S4 | compatibility guard | n/a | fake metadata `u32::MAX + 1` -> `tooLarge` with output length unchanged |
| R6 | finish | compatibility guard | n/a | counting sink: `sync_all` once; size mismatch -> `failed(size)`; sync error -> `done`, `synced:false` |
| R7 | seal | compatibility guard | n/a | empty, wrong name, short, trailing bytes, two entries -> `badStaging` |
| R8 | states | compatibility guard | n/a | busy close while writing, put after start, double start, stale token, open while writing, open over an `open` job (aborted), open while an import job is held |
| R9 | S4, I7 | compatibility guard | n/a | path arm failure removes the temp-dir file, `removed:true`; pure `removes_on_failure(Arm::Uri) == false` |
| R10 | S3 | compatibility guard | n/a | staging dir unwritable -> open refused, output path not created |
| R11 | path arm | compatibility guard | n/a | relative, NUL, under app data dir, directory, unix symlink -> refused |
| R12 | B | compatibility guard | n/a | URI arm refuses every `check_target` case before any open (cases of export_append.rs tests) |
| R13 | S8 | compatibility guard | n/a | after open the staging dir lists no file (unix) / the file is gone after drop (Windows); open clears leftovers |
| R14 | bound | compatibility guard | n/a | keys over the accounted bound -> `overBound`, job still closable with zero output |
| D1 | perf | diagnostic | n/a | measurement build phase notes: native vs JS wall time on PC1 and N1 |

T1 is the only reproducer: the intended defect is "asset bytes cross the bridge and the page must stay awake for the whole export". Its pre-fix failure must be demonstrated on `84305ee89` before the fix is written.

## Mutants to kill

| id | mutant (one rule broken) | killing test |
|---|---|---|
| M1 | staging appended before the assets | R2, T9 |
| M2 | header name = full key, not basename | R1, R2 |
| M3 | basename without `\` fold | R1 (backslash vector) |
| M4 | big-endian lengths | R1 |
| M5 | short read accepted | R4 |
| M6 | growth not detected (probe and closing `fstat` removed) | R4 |
| M7 | missing asset fails the job | R3 |
| M8 | `assets/` prefix or `guarded_asset_path` check dropped | R3 |
| M9 | `sync_all` not called | R6 |
| M10 | size check skipped | R6 |
| M11 | path arm keeps the file on failure | R9 |
| M12 | URI arm attempts removal | R9 |
| M13 | close accepted while writing | R8 |
| M14 | seal not validated | R7 |
| M15 | output opened before staging | R10 |
| M16 | `tooLarge` not raised | R5 |
| M17 | `check_target` skipped (B) | R12 |
| M18 | staging not unlinked / not delete-on-close | R13 |
| MT1 | no fallback on open refusal | T2 |
| MT2 | fallback after the first output byte | T3 |
| MT3 | keys pushed before pack/oversize filtering | T1 |
| MT4 | database put to `out` | T1, T9 |
| MT5 | encode after `start` | T1, T5 |
| MT6 | missing list dropped from the notice | T4 |
| MT7 | MC-6330 sentence missing | T5 |
| MT8 | boot follow does not set the flag | T6, T7 |
| MT9 | boot does not abort an `open` job | T6 |
| MT10 | Android outcome `deleted` | T3 |
| MT11 | desktop put sent as base64 | T1 (transport assertion) |

Mutants run in scratch copies only (gates.md), never in the worktree.

## Device and PC rows (for lane A; synthetic data only)

- PC1 (stage A, Windows desktop sandbox profile): export a save-gen library (about 2,000 assets, 1.6 GB fixture) native and JS; restore the native file in a fresh profile; compare entry multisets with a scratch script; D1 timings.
- PC2 (stage A): upstream decode in scratch, network blocked (`*.invalid`): the `upstream/main` container walk plus `decodeRisuSave` copied from `git show upstream/main:` into `%TEMP%`, and the 2023 inline-apply walk model, read the PC1 file; every asset entry is seen before the database. No upstream build is loaded (it would contact Realm).
- PC3: kill the desktop process during `writing`; partial file left, no notice at next start, no staging leftover, next export works.
- PC4: replace one asset during `writing` -> `changed`, failure text names it, file deleted.
- N1 (B, Note 9 only; Fold 7 never; Tab S9 only if asked): 4+ GB export to the Downloads provider, held `wt` descriptor for minutes; restores; size equals.
- N2: screen off right after `start`; completes; at wake the notice appears.
- N3: `location.reload()` via CDP during `writing`; follow card, end text, no asset sweep in the phase log.
- N4: force-stop during `writing`; partial document kept, no notice, next export works.
- N5: second SAF provider (internal storage, ExternalStorageProvider) at about 1 GB (MC-6332 needs a row per provider).
- N6: measurement knob forcing open refusal -> JS route, valid file.

## Risks and trade-offs

1. Held `wt` descriptor on providers other than Downloads: UNKNOWN until N1/N5; a refusal at open falls back, a mid-export provider failure is a failed export with a kept partial document (as today).
2. Staging needs free space equal to the database entry; ENOSPC after open is a failure, not a fallback (reading of MC-6331, I).
3. The page still pushes inlays and cold units through the bridge (base64 on Android); only assets are native. Inlay-heavy libraries gain less (E).
4. Snapshot window: edits between the encode and the end are not in the file (accepted, MC-6330); an asset deleted after the snapshot is reported missing.
5. Reload before `start` loses the export (aborted); after `start` the file completes but the detailed omission notice is lost (OQ1).
6. Without stage C, an Android reload may briefly stop the service until the follow's busy entry restarts it (same interim as #1033 B).
7. `sync_all` failure stays non-fatal for parity; a desktop disk that cannot sync still yields `done`.
8. Older upstream readers that apply the database inline: protected by I1 only; PC2 is the evidence.
9. Merge order with #1033 D on lib.rs; small rebase expected.

## Rewrite alternative

Not required (first plan; no Gate 1 verdict).

## Premises

| premise | source | label |
|---|---|---|
| Upstream 2023 loader applies the database inline and relaunches | `git show 4f58a12b4:src/ts/drive/backuplocal.ts` 148-168 | REOPENED (V) |
| `upstream/main` defers the database | scratch copy 430, 486-488, 532-549 | REOPENED (V) |
| Fork reader takes the last database entry, index-based | storeImport.ts:294-316 | REOPENED (V) |
| Today's write order and database encode position | backuplocal.ts:1361-1460, 105-183 | REOPENED (V) |
| Android raw bodies unavailable | tauriAssetBatch.ts:80-97 | REOPENED (V) |
| Failure file outcomes and no Cancel on Tauri | exportShell.ts:221-294 | REOPENED (V) |
| Key rules, read rules, listing order | asset_batch.rs:91-168, 704-714, 798-937 | REOPENED (V) |
| `check_target`, chunk bound, sync parity | export_append.rs:13-80, 117-166 | REOPENED (V) |
| Dialog `save` adds the file to the fs scope | plugin-dialog 2.8.1 commands.rs:222-255 | REOPENED (V; version INHERITED) |
| Boot follow and sweep flag pattern | nativeImport.ts:82-93, 600-694; maintenance.ts:92; bootstrap.ts:476 | REOPENED (V) |
| 1033-D file set | `git diff --stat origin/main...origin/claude/1033-d` | REOPENED (V) |
| `Fs::open(Url)` gives a raw-fd `File`; `wt` mode mapping | plugin-fs android.rs:61-81 | INHERITED FROM SIZING |
| Import slot pattern and `copied_bytes` | native_import.rs:88-302 | INHERITED FROM SIZING (282-302 V) |
| `isPackAssetName`/`withoutPackAssets`, inlay header encode in TS | sizing Q3 | INHERITED FROM SIZING |
| store2 gate prefixes | store2_gate.rs:54-56, 137-157 | INHERITED FROM SIZING |
| Census 383,742 assets (MC-328 4) | sizing Q3 | INHERITED FROM SIZING |
| Crate versions | main checkout Cargo.lock (untracked; may differ from CI) | REOPENED for tauri, plugin-fs, libc, tempfile |

## Open items

### Open product questions
- OQ1 Reload-follow end text (blocks the stage A reattach strings only). Recommended: on `done` one new sentence "A backup export finished while the app reloaded; the file is complete, but the list of skipped items could not be shown." On a failure terminal the existing `backupFailedFileDeleted`/`backupFailedFileKept` texts. Alternative: no end text (as a kill).
- OQ2 Snapshot moment. Recommended: right after the save dialog and the native open succeed (prompts and dialog do not count; a declined dialog costs no encode). Alternative: encode before the prompts (adds the encode to every declined export).
- OQ3 Card step order on the native route. Recommended: keep `fullBackupCard` (backuplocal.ts:1156-1167) and let the native route reach its steps in its own order (`task.step` takes any id, exportShell.ts:118-127, V). Alternative: a native card definition with the real order.

### Other items
- Sequence stage A after #1033 D merges (lib.rs), or rebase.
- No location survey needed.
- T1's pre-fix failure must be demonstrated on `84305ee89` before implementation; until then it is a claim.

Artifacts (scratch, outside the repository): `%TEMP%\risu-b715\1131\scratch\upstream-backuplocal.ts`, `upstream-prev.ts` (empty: shallow parent missing), `pre-cb16.ts`, `orig-2023.ts`.
