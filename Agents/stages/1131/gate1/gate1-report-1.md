[REJECT]

# #1131 Gate 1, plan r2 (opus-reviewer, critical contracts)

## Summary
The r2 mechanism holds: the staging goes through the shared chunked writer, the database is written last, and the fallback window is sound for every case but one. One SUBSTANTIVE gap blocks approval. The handover from the native job to the JS route on the same target has no fence. A native job that was never confirmed released is later stale-aborted, and on the path arm that removes the file the JS route has just completed. That is a silent loss of a finished backup (I5/I7). The fix is small: one page rule, one Rust guard and one test case. It is not a mechanism problem, so r3 can be a narrow revision. Findings 2-8 do not block.

Snapshot: worktree `.claude/worktrees/1131-rust-export` at `84305ee89` (clean except untracked `Agents/mc/1131.md`). Read-only. Nothing was built or run except grep/sed/`git show` reads. Labels: V = read in source by me, I = inferred.

## Findings

1. **SUBSTANTIVE (blocking; follow-up class blocks-merge, data loss): fallback handover to the JS route is not fenced.** Plan sections: "Fallback window", "Page sequence" step 2, "Rust job" (removal and close).
   - Evidence: in the window the page "close[s] with zero output bytes, then the JS route continues with the same writer". Step 2 treats *any* open refusal as fallback. Rust aborts a stale `open` job at the next open, and at boot through `nativeExportAtBoot`. On the path arm an abort removes the output (MC-6334). The plan does not define what happens when `native_export_close` rejects, or when the open invoke rejects on the page after Rust created the job. In both cases the JS route writes the full file at the same path (`TauriWriter.put` uses `writeFile`, exportWriters.ts:336-361, V). The Rust slot still holds an `open` job on that path. The next reload or export then silently deletes the completed backup.
   - A second gap on the same seam: after the native open has created or truncated the target, the JS writer's `touchedFile` is false. `TauriWriter` buffers up to 4 MiB before its first `put` (exportWriters.ts:381-396, V). A JS-route failure in that span therefore reports `untouched` (exportShell.ts:275-278, V). In fact the file is empty, or it is the user's overwritten file truncated to zero.
   - Smallest correction:
     - (a) The page runs the JS route only after `native_export_close` resolves as released. On any other outcome it calls `native_export_abort` and reports a failure with the existing texts (no route switch).
     - (b) Rust guard: a path-arm removal (abort, stale-open abort, failure terminal) removes the file only while the path still names the held file with the job's `bytes_written` length (fstat of the handle against the path's metadata). Otherwise it records `kept`.
     - (c) After an in-window fallback on the path arm, the JS writer counts as touched.
     - Tests: add T11(e) (close rejects: no JS route, abort, failure text) and an R9 variant (a file another writer grew is not removed).

2. **EDITORIAL (non-blocking; known-limitation or fix-in-this-PR at the author's choice): the stub-only edge rests on a false premise.** Plan sections: Risks 2, "Fallback window", T11(d), MT13.
   - The plan says closing the edge "means changing the shared stub-release function". It does not. `writeStubPayloadsAndRelease` only replaces `cold.stubEntries` with a new Map and shifts the array it is given (backuplocal.ts:144-158, V). `unpackStubEntry` does not mutate the entry (exportInline.ts:387-398, V).
   - The native route can keep `const heldStubs = cold.stubEntries`, pass `[...stubPayloads]`, and restore `cold.stubEntries = heldStubs` on an in-window fallback. It drops both references once the first take has put bytes in the output. Peak memory is not raised: every stub was already held when the release began.
   - The window then becomes exactly "zero output bytes", which is the wording of MC-6331 and MC-6337. The "stub release has not begun" clause, the forced cut-and-take before stubs, T11(d) as a failure and MT13 all go. T11(d) flips to "falls back".
   - Strictly, MC-6337 covers the *database* staging, and piece staging is r2's own extension, so keeping the edge does not contradict a decision. No maintainer question is needed either way. If the edge is kept, correct the premise text.

3. **EDITORIAL (non-blocking; security, known-limitation): the named plaintext window is longer than it needs to be.** Plan sections: Risks 3, "Start (Rust)", Open items.
   - The database staging holds the decrypted connection keys: `exportKeyReader` returns the plain values (keyVaultStore.svelte.ts:652-675, V). In r2 the staging file stays named from the db `finish` through every page entry (inlays can take minutes) until `start`.
   - Who can reach it: the app process and any main-frame script, through the store commands, since `derived/` is addressable. Those already hold the plain keys in memory. On desktop, the same OS user. On Android (stage B), app-private storage, which OS backup and device transfer can copy while the window is open. That is in tension with MC-3072 ("transferred keys need re-entry"), though plain leftovers until the next start already exist under MC-3071 and MC-3115.
   - Cheap reduction: seal and unlink the db file in a byte-free step right after its `finish`, either a dedicated `native_export_seal(job)` or the first `keys` call, with the same tiling check `start` does. The named window then shrinks to the db write itself. Fallback, close and abort just drop the handle.
   - Removal: a kill leaves the file until the next boot or open clears it (V by plan design; boot runs at every Tauri start, bootstrap.ts:475-477 pattern, V).
   - Residual race to state as a known limitation: a write_chunk from the dead page that is still in flight can rename `<job>-*.bin` after the new page's boot clear. It is cleared at the next boot or open.
   - My ruling: this is not a maintainer question if the early seal is adopted. If the long window is kept for stage B, ask (see Product questions).

4. **EDITORIAL (non-blocking): the NativeExportWriter buffering contract was dropped from r1.** r1 said "4 MiB buffering like `TauriWriter`". r2's TS-seam bullet replaces that without saying so.
   - `createChunkedWriter.write` sends every call as at least one invoke, and it holds a *view* of the caller's bytes (`pending = data.subarray(...)`) until the next call (tauriByteTransport.ts:384-393, V). `writeBackupEntry` coalesces only within one entry (exportWriters.ts:51-61, V). Thousands of small cold entries would therefore cost thousands of `write_chunk` calls; on Android each is a base64 call.
   - State that NativeExportWriter copies into its own buffer of at least the chunk size (as `TauriWriter` does), then feeds the chunked writer.

5. **EDITORIAL (non-blocking): command threading is not stated.** `take` (up to a 32 MiB copy, SAF on B), `start` and finish I/O must be `async` commands doing blocking I/O off the main thread, as `write_chunk`, `export_append_b64` and `native_import_open_uri` are (lib.rs:100-101; export_append.rs:117-118; native_import.rs:1041-1042, V). A sync `#[tauri::command]` runs on the main thread.

6. **EDITORIAL (non-blocking): the card swap on an in-window fallback is unspecified.** The card switches to `nativeBackupCard` after the open, and a staging rejection can come after `nativeDatabase`/`nativePageEntries` have shown. State that the fallback replaces the card with `fullBackupCard` from its first step. S12's "never backwards" holds per card, and T13 should assert the swap.

7. **EDITORIAL (non-blocking): I1's wording is stronger than the enforcement.** Rust rejects `database.risudat` only in the page stream. An asset key whose basename is `database.risudat` would be framed under that name by the asset loop, as the JS route already does today (globalApi.svelte.ts:2434-2441 basename, V). Either count such a key `missing` in Rust, or restate I1 as "the page stream and the db staging".

8. **EDITORIAL (non-blocking): one premise can be relabelled.** "`writeInlaysToBackup` consumes no page state": it only reads, under `withInlayLock` (inlayBackupExport.ts:359-382, V). Relabel it V; T11 can still assert it.

## Rebuttals from the previous round
None. This is the first Gate 1 round, and r2 answers the grill and the brief.

## Load-bearing premises checked
- An older upstream loader stops at `database.risudat`: `git show 4f58a12b4:src/ts/drive/backuplocal.ts` lines 133-175 decode the database on its entry, then call `relaunch()` (Tauri) or `location.search = ''` (web). **CONFIRMED**, so database-last is required.
- The fork reader keeps the last `database.risudat` and indexes cold entries (storeImport.ts:303-320). **CONFIRMED**.
- `createChunkedWriter` (tauriByteTransport.ts:286-434): page-side key check on desktop only; default chunk 4 MiB raw on desktop or 1 MiB base64 on Android (36-44); the temp is removed after a failed chunk (`flushPending`/`removeTemp`); rename on `finish` (chunked_io.rs:97-196); `durable:false` skips the syncs. **CONFIRMED**. One caveat (finding 4): no coalescing, and it holds the caller's view.
- `derived` is in `STORE_DIRECTORIES` (store_keys.rs:9-11) and in `WRITE_TEMP_DIRECTORIES` (tauriAtomicWrite.ts:185-187). The production temp sweep uses an age cutoff (app_fs.rs:139-160). The other `derived/` users are prefix-scoped to `derived/chromemory-vectors/` (vectorPersist.ts:23, 605-665; sideStoreConfig.ts:32). No whole-store `list('')` caller (grep, 0 hits). **CONFIRMED**: neither a sweep nor a GC path touches `derived/export-staging/`.
- Slot pattern: `native_import::slot()` and `slot_holds_job()` (native_import.rs:273-304); the boot follow is awaited before `startStore2Maintenance` (bootstrap.ts:472-483); `shouldStop` carries the import flag (maintenance.ts:92). **CONFIRMED**. The export flag must join at the same place, before maintenance.
- Windows `std` default share mode includes `FILE_SHARE_DELETE`, and `unlink` = `DeleteFileW` (local stable toolchain `library/std/src/sys/fs/windows.rs:206, 1298-1301`). **CONFIRMED**. R13 per host stays right.
- Stub release is destructive and the cold loop is read-only (backuplocal.ts:144-158, 1430-1437). **CONFIRMED**.
- A fallback re-encode is safe: the native `writeDatabaseEntry` shifts only the native `dbData.pieces` (backuplocal.ts:166-183). The JS route calls `encodeDatabaseWithLateColdStorage` again with a fresh `exportKeyReader` (backuplocal.ts:1442). **CONFIRMED** (by reasoning over source).
- MC-3074/3076: the keys are settled before the writer opens, and the empty-key rule lives inside the unchanged encode. **CONFIRMED** unchanged.

## Product questions
- None blocking. If r3 keeps the long named db window for stage B instead of the early seal (finding 3), ask the maintainer: "A plaintext copy of the export's database (with connection keys) sits in app-private storage, by name, for the page-entry phase; OS backup could copy it in that window." Recommended: adopt the early seal; no question then.
- The stub-only edge (finding 2) needs no question: with the native-local restore it matches MC-6331/6337 exactly.

## Simpler path (MC-777, advisory)
The complexity comes from two settled constraints: snapshot-first (MC-6330) against database-last for older readers (verified above). Together they force a database staging file. No bounded rewrite removes that. Two simplifications fall out of this review:
- (i) Use the window "zero output bytes" with a native-local stub restore. This drops the stub clause, the forced cut-and-take, T11(d) and MT13.
- (ii) Seal the db early. This shrinks the named window and makes `start` a pure "go".
Otherwise: none found.

## Evidence and artifacts
- Commands: `git log -1` (84305ee89), `git status --short`, sed/grep reads of the files cited, `git show 4f58a12b4:src/ts/drive/backuplocal.ts`, a grep of the rustup std source.
- No tests, builds or mutants were run (Gate 1).
- Scratch artifacts: none. Repository writes: none.
