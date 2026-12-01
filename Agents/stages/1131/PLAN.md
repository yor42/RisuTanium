STATUS: PLAN READY

# #1131 Native `.bin` export writer (desktop, then Android) - plan r3

Designer plan r3 (2026-12-01). Revises `PLAN-r2.md` after Gate 1 round 1 (`gate1/gate1-report-1.md`, [REJECT], finding 1 SUBSTANTIVE), the senior-advisor challenge (`gate1/advisor-1.md`) and MC-6339 (`Agents/mc/1131.md`, MC-6330..6339). r2 structure and evidence are kept; "as r2" / "as r1" content still binds. **Base: worktree `.claude/worktrees/1131-rust-export` at origin/main `2a54dcbc3`** (#1033 D merged, PR #1139). File:line re-pinned: `git diff --stat 84305ee89 2a54dcbc3` leaves every export-side file unchanged except `backuplocal.ts` (changed only after line 2148, import side), `en.ts` (in place, same line count), `lib.rs` (+1 handler) and `native_import.rs` (+804). Labels: V = read in source this session, I = inferred, E = estimate. Read-only; nothing built or run.

## Summary

- Mechanism as r2: one native job owns the output; the page keeps prompts, omissions, encode and notices; page bytes go through the shared `createChunkedWriter` into `derived/export-staging/`; Rust copies `assets/**` and writes the staged database last.
- Handover fence (Gate 1 F1): the JS route runs only after `native_export_close` answers `released`; Rust removes a path-arm file only while the path still names the held file at the job's length; after a fallback the JS writer counts as touched. Same fence on the URI arm in B.
- Fallback window is exactly "zero output bytes" via a native-local stub restore (F2). Early seal (MC-6339): byte-free `native_export_seal` checks and unlinks the db staging right after its `finish`.
- Stage A waits for M1 (Note 9 held `wt`, small files) and M2 (PC bytes by class), with decidable branches; a scratch reorder check precedes any Rust. B waits for #1033 C rows D1, D5, D6. #1140 (PR #1144) is watched, not a blocker for A.
- No open product questions; the M1/M2 branches say when the maintainer rules (MC-6339).

## Requirements and scope

As r2 (scope, out of scope, parity rule), plus MC-6339 and the Gate 1 fences. New in scope: `TauriWriter.claimTouched` (fence (c)) and `file_id` visibility in `native_import.rs` (fence (b)).

## Pre-stage-A measurement rows (MC-6339 decision 2)

Stage A starts only after both rows pass or the maintainer rules on them. Synthetic data only.

- **M1 (Note 9 diagnostic, never-merged spike branch).** Fixture: the slice 1 spike profile (`synth-bin-gen.mjs --scale spike`, seed 1337: 17,000 assets of about 48-130 KiB; Findings-2026-11-30-rust-slice1-spike.md:20, V) imported into app data. A spike command reads those assets and appends framed entries (I4) to **one held `wt` SAF descriptor** from the save picker; one `sync_all` at the end. Providers: Downloads and external storage (the two SP1 used). One run with the screen off. Record MB/s, ms per file, the `sync_all` result, final size against bytes written. Other arm: today's JS export of the same profile on the same device (MEASURE build). Note 9 only; Fold 7 never; Tab S9 only if asked.
- **M2 (PC).** One JS-route export of a real-scale synthetic profile with inlays (save-gen; 500+ characters scale), MEASURE build. Adaptation, named: existing write notes cover only stubs+late, database and close tail, since `takeExportWriteStats()` at backuplocal.ts:1440-1443 drops the earlier writes (V); the never-merged measure branch adds `describeWriteMeasure()` to the assets, inlays and cold notes (1418, 1430, 1438, V). Boundary error: at most one 4 MiB `TauriWriter` buffer per class (exportWriters.ts:84, 391-399, V). Report bytes by class: assets, inlays, cold+stubs+late, database.
- **Branches (decidable):**
  - M1 rate at least 3x the JS arm and held `wt` clean on both providers (no descriptor error, final size equals bytes written, screen-off run completes): proceed A, B, C.
  - Held `wt` fails on a provider but the rate holds: keep the job, reopen in append mode per large batch inside Rust (the per-call reopen that `export_append.rs` ships, V by advisor) and re-ask MC-6332 with AskUserQuestion before A.
  - Rate under 3x: the remaining Android value is completion while asleep; the maintainer rules before A (MC-6339).
  - M2 page entries (inlays + cold + stubs + late) under about 200 MiB and under 5 % of bytes: proceed as planned. Above either: B depends on #1140 slice 1 (larger `WRITE_CHUNK_BYTES`) or on a native inlay-body follow-up (`inlays/b-*` are plain files; the page sends header prefix and key), and the session tells the maintainer that the MC-6334 silent-abort window (reload before `start`) can last minutes.

## Approach and stages

### Entry order (as r1/r2)
Page entries, then assets, then the staged database last (I1). Older upstream loaders decode on the database entry and relaunch (Gate 1 CONFIRMED, `git show 4f58a12b4:src/ts/drive/backuplocal.ts` 133-175).

### Staging through the shared chunked writer (as r2, with early seal)
- Location, names, writer, temp/rename as r2 (store_keys.rs:9-11; temps in the target's directory, chunked_io.rs:5-6; tauriByteTransport.ts:286-434, V). Job-token names never collide across jobs.
- **NativeExportWriter buffering (finding 4).** It copies every write into its own `CHUNK_MAX` (4 MiB, tauriByteTransport.ts:41, V) buffer and hands only full buffers (and a piece's tail) to `write`; it **never reuses a handed buffer nor passes a caller's view**, because `write` keeps a view of the last piece until its next call (398-406, V). At most two buffers live (E). No `chunkBytes` option (I10).
- **Pieces**: the database is one staging file. Out entries go through `LocalWriter` into the out `NativeExportWriter`, cut at `EXPORT_PIECE_BYTES` = 32 MiB (E; not entry-aligned), each piece `finish` then `native_export_take(job, n)`. r2's forced cut-and-take before stub release is dropped (finding 2).
- **Seal (new, MC-6339 decision 1, finding 3).** Right after the db `finish` the page calls byte-free `native_export_seal(job)`. Rust opens `<job>-db.bin` (regular file, `symlink_metadata`), checks one `database.risudat` entry tiling it (else `badStaging`), unlinks the name and holds the handle to the end. Windows allows the unlink while held (default share mode includes delete, Gate 1 CONFIRMED; timing per host, R13). `start` refuses an unsealed job.
- **Take (Rust)**: as r2 (next index, one framing parser across pieces, `database.risudat` in the out stream gives `badStaging`, append, remove the piece).
- **Clearing**: open (aborting a stale `open` job first) and `native_export_boot` with no job remove every regular file in `derived/export-staging/`, temps included; never while `writing`. A kill during the db write leaves it until the next app start (MC-6339). **Known limitation**: a dead page's in-flight `write_chunk` can rename `<oldjob>-*.bin` after the boot clear; the next boot or open clears it.

### Page sequence (backuplocal.ts after `writer.init`, 1328-1339, V)
1. Eligibility as r2 (A: `transportKind() === 'desktop'`; B adds `'android'`; never a server export).
2. `native_export_open_path(path)` (A) / `native_export_open_uri(uri)` (B). JSON reply `{job}` or `{refused: reason}`; refusal checks run before Rust creates or truncates the target; an open failing after that removes it under fence (b) and replies `refused`. A refusal gives the silent JS route (MC-6331). **A rejected invoke** is not a refusal: the page calls `native_export_boot()`; `none` gives the JS route, an `open` job goes through fence (a), anything else gives abort and failure.
3. Phase `nativeDatabase`: the snapshot encode, unchanged (backuplocal.ts:105-133, V), right after the open (MC-6335). The native route keeps `heldStubs = cold.stubEntries` before anything consumes it.
4. `writeDatabaseEntry` (166-183, V) into `<job>-db.bin`, `finish`, then `native_export_seal`.
5. `native_export_keys` as r2.
6. Phase `nativePageEntries`: inlays, cold payloads, stubs (via `writeStubPayloadsAndRelease(writer, cold, [...stubPayloads], ...)`), late payloads, final cut-and-take (JS order of 1422-1452, V). The first successful take is the first output byte; at that point the native route drops `heldStubs`.
7. `native_export_start`, then `nativeAssets` polling, `nativeFinish`, terminal handling and `native_export_close` as r2.

### Fallback window and handover fence (MC-6331, MC-6337; Gate 1 findings 1, 2)
- **Window = zero output bytes.** In-window classes: a structured open refusal; a key-bound refusal; any rejection of a staging chunked writer (create, write, `finish`; ENOSPC or other); an I/O refusal of `seal`. All of these come before the first successful take. `badStaging` (a page defect) is never in the window.
- **Stub restore (F2).** Stub release only replaces `cold.stubEntries` and shifts the array it is given (backuplocal.ts:144-158, V); `unpackStubEntry` does not mutate (exportInline.ts:387, V). On fallback the native route sets `cold.stubEntries = heldStubs` and the JS route re-encodes. Cold, late and inlay steps only read (1432-1452; inlayBackupExport.ts:359-382, V). Peak memory unchanged: release of already-held stubs only waits for the first take.
- **Fence (a), page.** The JS route runs only after `native_export_close(job)` resolves `released`. Any other outcome (rejection, `notEmpty`, `busy`, unknown) calls `native_export_abort(job)` and reports a failure with the existing texts and the abort's per-arm outcome; no route switch. If the abort also rejects, the outcome is `kept`.
- **Fence (b), Rust.** Every path-arm removal (abort, stale-`open` abort at open or boot, failure terminal, failed open) removes the file only while: `symlink_metadata(path)` is a regular file; its `file_id` equals the held handle's `fstat` `file_id` (native_import.rs:615-625, V); its length equals the handle's and the job's `bytes_written`. Otherwise `kept`, nothing removed (residual: Risks 4).
- **Fence (c), page.** After an in-window fallback on the path arm, the page calls a new `TauriWriter.claimTouched()` (sets private `attempted`, exportWriters.ts:254, 270-273, V): Rust's open created or truncated the file, and `TauriWriter` buffers up to 4 MiB before its first `put` (380-399, V), so a JS failure there would report `untouched` (exportShell.ts:271-286, V). `firstWrite` stays true, so the first `put` truncates.
- **Stage B.** (a) applies unchanged on the URI arm; (b) is moot (the URI arm never removes); (c) also applies, since `wt` truncated the document, so a JS failure reports what today's JS route reports after its first write.
- **Card (finding 6).** On an in-window fallback the page replaces the task card with `fullBackupCard()` from its first step; S12's "never backwards" holds per card.
- Everything else after the open is a failure with the existing texts and per-arm outcomes (encode errors, take errors, `badStaging`, write errors, `changed`, `tooLarge`, size mismatch).

### Rust job (as r2 except where noted)
- Slot pattern as `native_import::slot()` (native_import.rs:285-304, V). `open` accepts `seal`, `keys`, `take`; `start` requires sealed; all refused after `start`.
- **Threading (finding 5).** Every command is `async` and runs its blocking I/O in `tauri::async_runtime::spawn_blocking`, as `write_chunk` (lib.rs:101-112) and `native_import_open_uri`/`open_path` (native_import.rs:1318-1357) do (V).
- Asset rules and copy loop as r1. **I1 restated (F7)**: an asset key with basename `database.risudat` is framed as the JS route frames it (globalApi.svelte.ts:2438, V), for parity; the shared hazard is an Open item.
- Finish, sync, size check, `removed`/`kept`/`untouched` as r2, with removal under fence (b). Close releases a terminal job or an `open` job with zero output bytes (handle length 0 and `bytes_written` 0); `busy` while `writing`, `notEmpty` after a take.
- Commands (10): `open_path`, `open_uri` (B), `seal`, `keys`, `take`, `start`, `status`, `boot`, `abort`, `close`, each `native_export_`-prefixed; JSON replies only (I10). Handlers after the `native_import::*` entries in the lib.rs handler list (lib.rs:735-742, V).

### Outcome, reload, card (MC-6334..6336)
As r2 (boot follow beside `nativeImportAtBoot`, bootstrap.ts:476, before `startStore2Maintenance` at 483; flag joins `shouldStop`, maintenance.ts:92, V; `nativeBackupCard` steps, title and headlines as `fullBackupCard`, backuplocal.ts:1156-1171, V). A boot that finds an `open` job aborts it under fence (b).

The 6 new en.ts keys, their English text, the translator rule (cn, zh-Hant, ja, vi, de, es in the same PR, MC-058), the Korean rule (maintainer's wording via AskUserQuestion before the PR) and localeParity: as r2.

### Stages (MC-6338, MC-6339)
| Stage | Content | Starts after |
|---|---|---|
| A0 (scratch, no PR) | T15: reorder `binGoldens/fork-full.bin` and `upstream-full.bin` in %TEMP% (page entries, assets, database last); load through `LoadLocalBackup`, the native import listing (scratch `cargo test`) and the upstream reader models (4f58a12b4 loader; r1 S9 models) | M1, M2 resolved |
| A | Rust core, path arm, 9 commands, fence (b); page branch, stub restore, card swap, fences (a)(c); boot follow; sweep flag; strings; vectors; tests; PC rows | A0 passes |
| B | URI arm, Android eligibility, fences (a)(c) on it, keep-alive as r2; Android keeps the JS route until N1-N7 pass | A merged; #1033 C rows D1, D5, D6 passed; M2 branch where it applies |
| C | JNI `nativeExportActiveBytes()` with #1033 C's stop guard and wake-lock policy extended to `writing` | A, #1033 C merged |

Each stage is its own PR with `Agents/stages/1131/STAGE_HANDOFF.md`. Rust evidence: `cargo test` for `native_export`, `cargo check --target aarch64-linux-android`. #1140 (PR #1144) lands in `createChunkedWriter` with no #1131 edit; watch it, not a blocker for A.

## Expected files

- A: `src-tauri/src/native_export.rs` (new; about 750 + 1000 test lines, E); `native_import.rs` (`file_id`, `meta_of` `pub(crate)` only; duplicate them in `native_export.rs` if #1033 C holds the file); `asset_batch.rs` (`guarded_asset_path` `pub(crate)`); `lib.rs`; `src/ts/drive/nativeExport.ts` (new); `backuplocal.ts`; `src/ts/exportWriters.ts`; `src/ts/drive/exportShell.ts`; `src/ts/bootstrap.ts`; `store2/maintenance.ts`; `en.ts` + 7 locales; `binGoldens/native-export/{vectors.json, page-out.bin, page-db.bin, expected.bin}` + README row; tests `backuplocalExportNative.test.ts`, `nativeExport.test.ts`, `nativeExportFake.ts`, `nativeExportVectors.test.ts`.
- B: URI arm, lib.rs, eligibility, tests. C: Kotlin KeepAlive (1033-c owns it until merged), lib.rs JNI. M1/M2 branches never merge.
- Not edited: `tauriByteTransport.ts`, `chunked_io.rs`, `store_keys.rs`, `app_fs.rs`, `nativeImport.ts`.

## Invariants and compatibility

- I1 `database.risudat` from the db staging appears once and last in every file that reaches `done`; no page-stream piece carries that name. Asset framing is as the JS route (finding 7).
- I2 Prompts, omissions and consent happen before the open. Page entries are the bytes the JS route writes.
- I3 Rust reads assets only by `assets/` keys that pass the rules; its only other reads are its own staging paths.
- I4 Asset header = `encodeBackupEntryHeader(TextEncoder(getBasename(key)), size)`.
- I5 Fallback only with zero output bytes, and only after `close` answered `released`; never two writers on one target.
- I6 Terminal only after sync (best effort) and drop.
- I7 Path arm removes on failure or abort only under fence (b); the URI arm never removes. No marker or format change (MC-6333).
- I8 Web, Node, partial export, `.rtb`, `tauriByteTransport.ts` and the store key set unchanged.
- I9 While a job is `writing`: no asset sweep in this process, no staging clear.
- I10 Every page-produced byte goes through `createChunkedWriter` at its default chunk size, from buffers the NativeExportWriter owns. Every reply is JSON.
- I11 The database staging has a name only from its first chunk to `seal` (MC-6339).
- MC-350: no persisted format or stored-data change. MC-3074/3076: unchanged inside the encode.

## Acceptance scenarios

S1-S10, S12 as r2. Changed or new:
- S4 Failure after the window: no route switch; existing texts; per-arm outcomes under fence (b).
- S8 Kill during `writing`: partial file, no notice, db name gone since `seal`. Kill during the db write: removed at the next app start.
- S11 (MC-6337, finding 2) Any in-window rejection (db or piece staging, seal I/O) with zero output bytes falls back silently, stubs included, with a valid file and a database equivalent to the native snapshot. After a take it is a failure.
- S12 also: an in-window fallback swaps to `fullBackupCard` from its first step.
- S13 (finding 1) Close not `released`: abort and failure, never the JS route. A path whose file grew or was replaced is never removed (`kept`). A JS failure right after a fallback reports `deleted`.

## Required tests

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | S1, S6, I10 | regression reproducer, DESIGNED, NOT DEMONSTRATED | `2a54dcbc3`: the real `SaveLocalBackup` on a faked desktop transport calls `get_assets_batch`/`read_range` and writes asset bytes via `writeFile`; the assertions "no asset bytes in any invoke; order `native_export_open_path`, `write_chunk_raw` on `<job>-db.bin`, `native_export_seal`, `native_export_keys`, `write_chunk_raw` on `<job>-p0.bin`, `native_export_take`, `native_export_start`" fail on the call log. Base modules only; the fake answers unknown commands like Tauri | save-gen db, 5 assets incl. a pack asset and an oversize one |
| T2 | S3 | compatibility guard (passes before and after) | passes on base | each structured refusal; keys over bound; rejected open invoke with boot `none` (JS route) and with boot `open` (close, JS route) |
| T3 | S4 | compatibility guard, new contract | n/a | take error, `changed`, `tooLarge`, `failed(size)`, `badStaging` at seal and at take; no `writeFile`; texts and per-arm outcomes |
| T4-T8, T10, T12, T14 | as r2 | as r2 | as r2 (T5 also: encode before `seal`) | as r2 |
| T9 | S1, S2, I1 | compatibility guard | n/a | as r2, through `seal`: `expected.bin` = pieces ++ framed assets ++ staged db, captured from the real producer (MC-329); restored through real `LoadLocalBackup` |
| T11 | S11, S13, I5 | compatibility guard, new contract | n/a | Chunked-writer fake rejects with ENOSPC text. (a) on `db`: close `released`, no take, valid JS file, no notice; (b) on `p0` before a take: same; (c) on `p1` after a take: failure, abort, deleted text; (d) stub-only library, rejection during stub staging: **falls back**, JS file holds every stub entry; (e) close rejects after (a)'s trigger: no JS route, abort called, failure text; (f) JS `put` fails right after a fallback: outcome `deleted`. Also: inlay, cold and late inputs intact; the JS file's decoded database deep-equals the decoded native staged db (no edits during the run) |
| T13 | S12 | compatibility guard | n/a | `nativeBackupCard` order; `task.step` ids non-decreasing per card; an in-window fallback swaps to `fullBackupCard` starting at its first step |
| T15 | order | diagnostic (A0, scratch; not committed) | n/a | reordered `fork-full.bin`/`upstream-full.bin` load through `LoadLocalBackup`, the native import listing and the upstream reader models |
| T16 | I10 | compatibility guard | n/a | a caller that overwrites its buffer right after each `write` resolves; the staged bytes equal the original bytes; every `write_chunk*` payload but the last of a piece is `CHUNK_MAX` on desktop |
| R1, R3-R6, R11, R12, R14 | as r1 | compatibility guard | n/a | as r1 |
| R2 | S1, I1 | compatibility guard | n/a | as r2, sealed db |
| R7 | seal | compatibility guard | n/a | at seal: db empty, wrong name, short, trailing, two entries; out stream: `database.risudat` in any piece, `start` mid-entry → `badStaging` |
| R8 | states | compatibility guard | n/a | r2 cases plus `start` unsealed, `seal` twice, `seal` after `start` |
| R9 | S4, S13, I7 | compatibility guard | n/a | path-arm failure, abort and stale-`open` abort remove when the path holds the held file at `bytes_written`; **(b1)** another writer grew the file → not removed, `kept`; **(b2)** path renamed away and a different file of the same length put there → not removed; **(b3)** path is a link → not removed; `removes_on_failure(Arm::Uri) == false` |
| R10 | S3 | compatibility guard | n/a | open clears staging files and `risu-write-*.tmp`; open while `writing` refused and clears nothing |
| R13 | S8, I9, I11 | compatibility guard | n/a | db name gone right after `seal` (unix; Windows per host, handle readable until drop); piece gone after take; `boot` clears with no job, not with `writing` |
| R15 | take | compatibility guard | n/a | as r2 |
| R16 | S13 | compatibility guard | n/a | close releases only an `open` job with handle length 0 and `bytes_written` 0; after a take `notEmpty` |
| D1 | perf | diagnostic | n/a | native vs JS wall time, PC1 and N1 |
| M1, M2 | gate rows | diagnostic | n/a | see Pre-stage-A measurement rows |

T1 is the only reproducer; its pre-fix failure must be demonstrated on `2a54dcbc3` (or the stage's base) before the fix is written.

## Mutants to kill

M1-M14, M16, M17 and MT1, MT3, MT6-MT10 stay as r1 with the same killing tests. r2's MT13 is dropped with the forced cut-and-take (finding 2).

| id | mutant | killing test |
|---|---|---|
| M15 | out-stream `database.risudat` check dropped | R7 |
| M18 | db staging name not removed at seal | R13 |
| M19 | piece not removed after take | R13 |
| M20 | take index not checked | R15 |
| M21 | boot clears while `writing` | R13 |
| M22 | seal tiling check dropped | R7 |
| M23 | `start` accepted unsealed | R8 |
| M24 | path-arm removal without the length check | R9 (b1) |
| M25 | path-arm removal without the `file_id` check | R9 (b2) |
| M26 | removal follows a link (`metadata` instead of `symlink_metadata`) | R9 (b3) |
| M27 | close releases after output bytes exist | R16 |
| MT2 | fallback after a successful take | T11 (c) |
| MT4 | database staged into an out piece | T1, T9, R7 |
| MT5 | encode after keys push, `seal` or `start` | T5, T1 |
| MT11 | staging through a local base64 loop or non-default `chunkBytes` | T12, T1 |
| MT12 | staging rejection inside the window shown as failure | T11 (a), (b) |
| MT14 | native route reports on `fullBackupCard` | T13 |
| MT15 | reload-done omits `backupFinishedAfterReload` | T6 |
| MT16 | boot shows a notice for an aborted `open` job | T6 |
| MT17 | JS route runs when close did not answer `released` | T11 (e) |
| MT18 | `claimTouched` not called after a fallback | T11 (f) |
| MT19 | `heldStubs` not restored on fallback | T11 (d) |
| MT20 | no card swap on fallback | T13 |
| MT21 | NativeExportWriter passes the caller's view / reuses a handed buffer | T16 |
| MT22 | seal I/O refusal shown as failure | T11 (a) variant at seal |

Mutants run in scratch copies only, never in the worktree. Stage B adds MB1 (URI arm runs JS without `released`) → B's T11 (e) on `'android'`.

## Device and PC rows (synthetic data only)

- M1, M2 before A. PC1-PC4 as r1 (PC3: no `<job>-db.bin` after a kill past `seal`; next start clears pieces and temps). PC5, PC6 as r2.
- N1-N7 as r2 (Note 9 only; Fold 7 never; Tab S9 only if asked). B runs only after #1033 C's D1, D5, D6 pass.

## Risks and trade-offs

1. Held `wt` beyond Downloads and the Android gain (SP2 measured about 1.0x for small-file import, advisor M): M1 decides before A; under 3x the maintainer rules (MC-6339).
2. Page-entry volume sets the pre-`start` window in which a reload aborts silently (MC-6334); Android staging runs at the 1 MiB default (advisor: about 6.8 MiB/s, M). M2 decides whether B waits for #1140 slice 1.
3. Plaintext staging is named only during the db write (I11, MC-6339). A kill then leaves it until the next app start. Known limitation: an in-flight chunk rename from a dead page can land after the boot clear; cleared at the next boot or open.
4. Fence (b) check-then-unlink is two calls; a second writer changing the file between them could still lose it (I; microseconds, and fence (a) excludes a second writer from this app).
5. Windows `file_id` is size+creation+last-write, not a true identity (native_import.rs:621-625, V); with the explicit length check it covers R9's cases.
6. Page entries are written twice on disk; a fallback re-encodes (time; T11 asserts the decoded database is equivalent).
7. Stage A alone gains little on the PC (advisor E: about 40 s per 4 GB); it is B's offline test bed, and M1 settles B's value first.
8. `sync_all` failure non-fatal for parity; older upstream readers rely on I1 (PC2, T15).

## Rewrite alternative

Not required: Gate 1's "Simpler path" finds no structural cause (snapshot-first against database-last forces the staging); its two simplifications are adopted.

## Finding dispositions

| item | disposition |
|---|---|
| Gate 1 F1 (SUBSTANTIVE, handover fence) | ADDRESSED (adopted): fences (a), (b), (c); rejected-open-invoke rule; same fence on the URI arm in B; S13; T2, T11 (e)(f), R9 (b1-b3), R16; M24-M27, MT17, MT18, MB1 |
| Gate 1 F2 (stub-only premise) | ADDRESSED (adopted): window = zero output bytes; native-local stub restore; forced cut-and-take and MT13 dropped; T11 (d) flips; MT19 |
| Gate 1 F3 (named plaintext window) | ADDRESSED (adopted, MC-6339): `native_export_seal` with tiling check; I11, R13, M18, M22, M23; rename race stated as known limitation |
| Gate 1 F4 (buffering) | ADDRESSED (adopted, extended): owned 4 MiB buffers, never reused once handed, never a caller view; T16, MT21 |
| Gate 1 F5 (threading) | ADDRESSED (adopted): async commands with `spawn_blocking` |
| Gate 1 F6 (card swap) | ADDRESSED (adopted): `fullBackupCard` from its first step; T13, MT20 |
| Gate 1 F7 (I1 wording) | ADDRESSED (adopted-modified): I1 restated; counting such an asset `missing` declined because it breaks missing-list parity with the JS route; shared hazard in Open items |
| Gate 1 F8 (premise label) | ADDRESSED (adopted): relabelled V |
| Advisor insights 1, 3; strategies 1, 2 | adopted: M1, M2 with branches |
| Advisor insight 2 (stale base; #1033 C rows) | adopted: re-pinned to `2a54dcbc3`; B after D1, D5, D6 |
| Advisor insight 4; strategy 3 (plaintext to maintainer) | adopted: settled by MC-6339 decision 1 |
| Advisor strategy 4 (reorder check; second-encode equivalence) | adopted: A0/T15; T11 equivalence |
| Advisor Q1 trim (drop the out-stream parser in `take`) | declined: only enforcement of I1 in the page stream after F7's restatement; kills M15; small |
| Advisor Q3 (B after #1140 slice 1) | adopted-modified: conditional on the M2 branch |
| Advisor DO NOT list | adopted: I10; held-descriptor-only variant not planned; MC-6339 |

## Premises

| premise | source | label |
|---|---|---|
| r1/r2 premises not listed here | PLAN-r1, PLAN-r2 | INHERITED (V at 84305ee89; files unchanged to `2a54dcbc3`) |
| Export-side files unchanged since r2's base | `git diff --stat 84305ee89 2a54dcbc3` | REOPENED (V) |
| Chunked writer holds a view of the caller's last piece; default chunks; temps in the target's directory | tauriByteTransport.ts:41-44, 295, 398-406; chunked_io.rs:5-6, 89-96 | REOPENED (V) |
| `TauriWriter` touched flag, buffering; discard outcomes | exportWriters.ts:247-273, 336-399; exportShell.ts:271-286 | REOPENED (V) |
| Stub release leaves entries intact; cold, late, inlay steps only read | backuplocal.ts:144-158, 1432-1452; exportInline.ts:387; inlayBackupExport.ts:359-382 | REOPENED (V) |
| `file_id` per platform; async + `spawn_blocking`; slot | native_import.rs:285-304, 615-643, 1318-1357; lib.rs:101-112 | REOPENED (V) |
| MEASURE notes drop asset/inlay/cold write stats; spike fixture | backuplocal.ts:1418-1461; Findings-2026-11-30-rust-slice1-spike.md:20 | REOPENED (V) |
| SP2 1.0x, 6.8 MiB/s staging, 13 MB/s JS loop, 87 KiB average | gate1/advisor-1.md | INHERITED FROM ADVISOR (M/E) |
| Windows share mode includes delete; older loader stops at the db | gate1/gate1-report-1.md | INHERITED FROM GATE 1 (CONFIRMED there) |
| `Fs::open(Url)` raw fd, `wt`, census | sizing | INHERITED FROM SIZING |

## Open items

- Open product questions: none. Maintainer rulings come only from the M1/M2 branches (MC-6339; MC-6332 re-ask), via AskUserQuestion.
- Process: Korean strings for the 6 keys are the maintainer's (MC-058).
- Follow-up candidate (both routes, not #1131): an `assets/**` key whose basename is `database.risudat` is framed under that name and older upstream readers would stop at it. Not traced whether asset keys can carry it; check before filing.
- Collision: `native_import.rs` visibility words against #1033 C; duplicate `file_id` if C holds the file.
- Demonstrate T1's pre-fix failure before implementation. No location survey needed.

Artifacts: this file only.
