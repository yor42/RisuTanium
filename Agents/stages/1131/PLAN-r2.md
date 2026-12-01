STATUS: PLAN READY

# #1131 Native `.bin` export writer (desktop, then Android) - plan r2

Designer plan r2 (2026-12-01). It revises `PLAN-r1.md` after `grill.md`, MC-6334..6338 (`Agents/mc/1131.md`) and the #1140 lane A request (`transport-1140.md` section 4 and section 5 bullet 4). The r1 structure is kept. Unchanged r1 content is cited "as r1" / "r1 (V)" and still binds. Snapshot: worktree `.claude/worktrees/1131-rust-export`, base `84305ee89` as in r1 (re-pin T1 to the stage's base). Labels: V = read in source (this session or r1), I = inferred, E = estimate. Paths are relative to the worktree. Read-only; nothing was built or run.

## Summary

- One native job per process owns the output (desktop: a `File` on the dialog path; Android, stage B: one held SAF descriptor, MC-6332). The page keeps every prompt, omission, encode and notice. Rust copies `assets/**` file to file, so no asset byte crosses the bridge.
- r2 change (lane A request): **every page-produced byte crosses through the shared `createChunkedWriter`** (`src/ts/storage/tauriByteTransport.ts:286-434`, V; the brief's "tauriFilesStore.ts" is only its caller). It writes into app-data staging under `derived/export-staging/`. The r1 commands `native_export_put` and `native_export_put_b64` are dropped. The byte-free `native_export_take(job, n)` appends one finished staged piece to the output. Desktop gets simpler too, and stage B needs no byte command.
- Order (MC-6330, MC-6335): dialog, native open, **snapshot encode at once**, database staged whole, keys pushed, page entries staged in bounded pieces and taken, then `start`. Rust writes the assets, then the staged database **last** (I1; r1 question 1 kept).
- Fallback (MC-6331, MC-6337) covers an open or key-bound refusal, and any staging rejection that comes before the first successful take and before stub release begins. Anything later is a failure with the existing texts (MC-6333).
- Reload (MC-6334): if the reload hits `writing` and the job ends done, one new sentence shows. A failure shows the existing deleted/kept texts. A reload during `open` aborts silently.
- Card (MC-6336): its own definition in the real order, with 6 new en.ts keys translated in the same PR. Stages (MC-6338): A, then B, then C, one PR each.
- No open product questions. OQ1-OQ3 are closed by MC-6334..6336.

## Requirements and scope

In scope and out of scope as r1, with these additions. In scope: MC-6334..6338. Out of scope: any change to `tauriByteTransport.ts`, `chunked_io.rs` or the store key set; they are used as they are. Parity rule as r1: the same entry multiset as the JS route; `database.risudat` once and last; page entries ahead of the assets in JS relative order (inlays, cold units, stubs, late units); the same missing list, prompts, failure texts and file outcomes. The done summary adds the MC-6335 sentence.

## Approach and stages

### Entry order (question 1; as r1)
The framing, the fork reader and the upstream readers are as r1 (V). The database is held and written last.

### Staging through the shared chunked writer (new; brief item 6)
- **Location**: `derived/export-staging/`. `derived` is already in the store key set (store_keys.rs:10-11, V), so `write_chunk`/`write_chunk_raw` accept these keys with no change to the boundary set or its fixture (fs_boundary_tests.rs:1613-1623, V). The boot sweep already removes `risu-write-*.tmp` there (tauriAtomicWrite.ts:185-187; app_fs.rs:147-166, V). The only other `derived/` user is `derived/chromemory-vectors/` (grep for `"derived` over `src/ts` and `src-tauri/src`, V). A new top-level directory was rejected because it would change the security boundary set.
- **Names**: Rust picks the job token (16 hex) and returns it at open. The page writes `derived/export-staging/<job>-db.bin` and `<job>-p<n>.bin`. Rust never takes a key or path from the page. It rebuilds paths from `app_data_dir`, the token and `n`, and opens only a regular file (`symlink_metadata`).
- **Writer**: `createChunkedWriter(key, { durable: false })` with the default chunk size: Android sends `WRITE_CHUNK_BYTES` base64 over `write_chunk`, desktop sends `CHUNK_MAX` raw over `write_chunk_raw` (tauriByteTransport.ts:41-44, 286-343, V). It writes to a temp and renames on `finish` (chunked_io.rs:97-196, V) and removes the temp on failure. A later #1140 transport change lands here with no #1131 edit.
- **Pieces**: the database entry is one staging file, finished before any out piece. Out entries go through `LocalWriter` into `NativeExportWriter`. It cuts pieces at `EXPORT_PIECE_BYTES` = 32 MiB (E; not entry-aligned) and forces a cut-and-take right before stub release. Each piece is one chunked writer, `finish`, then `native_export_take(job, n)`.
- **Take (Rust)**: `n` must be the next index. Rust runs one framing parser over the out stream across pieces, appends the piece to the held output, closes it and removes it. A `database.risudat` header in the out stream gives `badStaging` (I1). A missing, non-regular or unreadable piece fails the job.
- **Start (Rust)**: the database file must be exactly one `database.risudat` entry that tiles the file, and the out parser must sit on an entry boundary. Otherwise `badStaging`. Rust opens the database file and removes its name at once. Unix unlinks it. On Windows std's default share mode includes delete, so the name goes at once or at drop (I; R13 per host). r1's `FILE_FLAG_DELETE_ON_CLOSE` is dropped.
- **Clearing**: open clears the directory when no job exists (it aborts a stale `open` job first), and so does `native_export_boot`. Abort and close remove the job's files. Nothing clears while a job is `writing`.

### Page sequence (backuplocal.ts after `writer.init`, 1328-1339, V)
1. Eligibility: stage A when `transportKind() === 'desktop'`, B adds `'android'` (tauriByteTransport.ts:81-94, V); not for a server export. Otherwise the JS route.
2. `native_export_open_path(path)` (A) or `native_export_open_uri(uri)` (B) returns `{job}`. Any refusal gives phase note `native export: fallback (<reason>)` and the JS route with the same `TauriWriter`, silently (MC-6331).
3. Phase `nativeDatabase`. The **snapshot**: `encodeDatabaseWithLateColdStorage` unchanged (backuplocal.ts:105-133, V), immediately after the open (MC-6335). A cancelled dialog costs no encode.
4. `writeDatabaseEntry` (166-183, V) into `<job>-db.bin`, then `finish`.
5. `native_export_keys` in pages (at most 4096 keys / 1 MiB), with the final filtered `listing.keys`; Rust rules as r1. Over the bound (192 MiB, E): close and fall back.
6. Phase `nativePageEntries`: `writeInlaysToBackup`, cold payloads, forced cut-and-take, `writeStubPayloadsAndRelease`, late payloads, final cut-and-take (1422-1452, V). The first successful take is the first output byte.
7. `native_export_start`, then phase `nativeAssets`: poll `native_export_status` every 500 ms and show counts and the skipped-items line (1363-1372). Then `nativeFinish`. At terminal: page the missing keys, build `omitted` and the notice as 1463-1522 (r1 V), add `backupSnapshotNote` to the done summary, `native_export_close`.
- TS seam: `NativeExportWriter implements ExportByteWriter`, with two instances (staging-db and out). Framing and the 4 GiB checks stay in `LocalWriter`/`writeBackupEntry` (r1 V). Shared encode, inlay, cold and stub functions are called, not changed.

### Fallback window (MC-6331, MC-6337)
- Silent fallback (close with zero output bytes, then the JS route continues with the same writer and its own encode) on:
  - an open refusal;
  - a key-bound refusal;
  - any rejection of a staging chunked writer (create, ENOSPC, other) **while no take has succeeded and stub release has not begun**.
- The stub boundary is there because `writeStubPayloadsAndRelease` replaces `cold.stubEntries` and shifts each entry (backuplocal.ts:144-158, V), so a JS rerun after it would lack those stubs. Before it, nothing is consumed: the cold loop only reads (1432-1437, V), and `writeInlaysToBackup` is taken as read-only (I; T11 asserts it).
- Everything else after the open is a failure with the existing texts and outcomes: encode errors (as today), take errors, `badStaging`, write errors, `changed`, `tooLarge`, the size mismatch. Residual edge: see Risks 2.

### Rust job (as r1 except where noted)
- Slot, token, forward-only states, terminal fields, busy rules and stale `open` abort: as r1 (native_import.rs:282-302, V; no edit there). The `open` state accepts `keys` and `take`; both are refused after `start`. The puts, the `to` header and staging creation at open are gone.
- Asset rules and the copy loop (`missing`, `changed`, `tooLarge`, basename header, 1 MiB buffer, probe, closing `fstat`): as r1. Finish: append the staged database after the last asset, then `sync_all` (non-fatal) and the size check. Then drop the handles, remove staging and set the terminal state.
- Removal and close: abort and any failure terminal on the path arm remove the output (`removed`); the URI arm never removes. Close releases a terminal job, or an `open` job with zero output bytes. It is refused `busy` while `writing` and `notEmpty` after a take.
- `native_export_status(job, missingFrom?)` as r1. `native_export_boot()` returns the current status or `none`, and clears staging on `none`. Replies are small JSON, never a raw `Response`, so a frozen Android page still receives them (transport-1140 section 5 bullet 4; lib.rs `read_range_text` doc, V).
- Commands: `open_path`, `open_uri` (B), `keys`, `take`, `start`, `status`, `boot`, `abort`, `close` (each prefixed `native_export_`). `take` is new because no existing command can append to an output that is not an app-data key; it carries no bytes. `boot` keeps the clear out of `status`. The path and URI arms are as r1. Handlers go at the end of the lib.rs list.

### Outcome, reload, card (MC-6334..6336)
- Outcomes as r1 (`changed`, `tooLarge`, `failed`, then the error classes). The discard branch: path arm `deleted`, or `kept` if removal failed; URI arm `untouched` with zero output bytes, else `kept`. A page-side failure before `start` calls `native_export_abort` first. No Cancel on Tauri apps.
- Reload (`nativeExportAtBoot` beside `nativeImportAtBoot`, bootstrap.ts:476) calls `native_export_boot()`:
  - `open`: silent abort with no card or notice. Desktop removes the file, Android leaves the document (MC-6334).
  - `writing`, or a terminal state found: set `nativeExportJobActive`, begin busy `backupSave` and follow on the native card from `nativeAssets`.
    - `done`: `backupFinishedAfterReload`, then `backupSnapshotNote` (MC-6335: "whenever the native route completes").
    - failure: `backupFailedFileDeleted`/`Kept` (asset form for `changed(key)`).
    - Then close, clear the flag and end busy.
  - `none`: nothing to show.
- The flag joins the asset sweep's `shouldStop` (maintenance.ts:92).
- `nativeBackupCard()`, with step ids in real order: `collect`, `sizes` (existing labels; the same pre-writer steps), `nativeDatabase`, `nativePageEntries`, `nativeAssets`, `nativeFinish`. Title and headlines are as `fullBackupCard` (backuplocal.ts:1156-1171, V). The card switches only after a successful open. A fallback reports on `fullBackupCard`.

| new en.ts key | English (proposed) |
|---|---|
| `nativeBackupStepDatabase` | `Snapshot the database` |
| `nativeBackupStepPageEntries` | `Add chat images, video, audio and stored data` |
| `nativeBackupStepAssets` | `Copy assets` |
| `nativeBackupStepFinish` | `Finish the file` |
| `backupSnapshotNote` | `The file reflects your data at the start of the export; changes made while it ran are not included.` (MC-6335) |
| `backupFinishedAfterReload` | `A backup export finished while the app reloaded; the file is complete, but the list of skipped items could not be shown.` (MC-6334) |

The translator role writes cn, zh-Hant, ja, vi, de and es in the same PR (MC-058) and proposes Korean. The session asks the maintainer (AskUserQuestion) before the PR, and `ko.ts` takes only the maintainer's wording or an explicit "use the proposal". localeParity passes in the same PR.

### Stages (MC-6338)
| Stage | Content | Depends on |
|---|---|---|
| A | `native_export.rs` (core, slot, path arm, keys, take, start, status, boot, abort, close), `asset_batch.rs` visibility, lib.rs; `nativeExport.ts`; backuplocal native branch and card; exportShell discard; boot follow; sweep flag; en.ts + 7 locales; vectors; tests; PC rows | #1033 D merged, or rebase lib.rs |
| B | URI arm and Android eligibility. Today's dataSync keep-alive (busy `backupSave`, the follow's busy entry). Android keeps the JS route until B passes N1-N7; the PR states the interim limit | A |
| C | JNI `nativeExportActiveBytes()`, with #1033 C's stop guard and wake-lock policy extended to `writing` | A, #1033 C merged |

Each stage is its own PR with `Agents/stages/1131/STAGE_HANDOFF.md`. Rust evidence as r1: `cargo test` for `native_export`, and `cargo check --target aarch64-linux-android`.

## Expected files

- A: `src-tauri/src/native_export.rs` (new; about 700 + 900 test lines, E); `asset_batch.rs` (`guarded_asset_path` `pub(crate)`); `lib.rs`; `src/ts/drive/nativeExport.ts` (new; `EXPORT_PIECE_BYTES`); `backuplocal.ts`; `exportShell.ts`; `bootstrap.ts`; `store2/maintenance.ts`; `src/lang/en.ts` + 7 locales; `src/ts/drive/tests/binGoldens/native-export/{vectors.json, page-out.bin, page-db.bin, expected.bin}` + README row; tests `backuplocalExportNative.test.ts`, `nativeExport.test.ts`, `nativeExportFake.ts`, `nativeExportVectors.test.ts`.
- B: `native_export.rs` (URI arm, about 100 + 120 test lines), lib.rs, `nativeExport.ts` eligibility, tests. C: Kotlin KeepAlive (owned by 1033-c until merged), lib.rs JNI.
- Not edited: `tauriByteTransport.ts`, `chunked_io.rs`, `store_keys.rs`, `app_fs.rs`, `native_import.rs`, `nativeImport.ts`. Collisions as r1.

## Invariants and compatibility

- I1 `database.risudat` appears once and last in every file that reaches `done`; no out piece carries that name.
- I2 Prompts, omissions and consent all happen before the open. Page entries are the bytes the JS route writes.
- I3 Rust reads assets only by `assets/` keys that pass the rules. Its only other reads are its own staging paths.
- I4 Asset header = `encodeBackupEntryHeader(TextEncoder(getBasename(key)), size)`.
- I5 Fallback only inside the window; never two writers on one target.
- I6 Terminal only after sync (best effort) and drop.
- I7 Path arm removes on failure or abort; URI arm never removes. No marker or format change (MC-6333).
- I8 Web, Node, partial export, `.rtb`, `tauriByteTransport.ts` and the store key set are unchanged.
- I9 While a job is `writing`: no asset sweep in this process, and no staging clear.
- I10 Every page-produced byte goes through `createChunkedWriter` at its default chunk size. Every native export reply is JSON.
- MC-350: no persisted format or stored-data change.

## Acceptance scenarios

- S1 Desktop native export restores fully through the fork loader. No asset byte crosses the bridge; page entries cross only as chunked-writer calls.
- S2 JS and native routes give equal entry multisets except the database body; the database is last in both.
- S3 An open or key-bound refusal runs the JS route with a valid file and no new UI.
- S4 Failure after the window (take error, `changed`, `tooLarge`, size mismatch, `badStaging`): no route switch; existing texts and per-arm outcomes.
- S5 Missing and invalid keys are listed as on the JS route.
- S6 The encode runs right after the open, before keys, staging, takes and `start`. The done summary carries `backupSnapshotNote`.
- S7 Reload during `writing`: the job completes, the follow card shows, and done shows both sentences; a failure shows deleted/kept; the flag blocks the sweep. Reload during `open`: silent abort; desktop removes the file, Android leaves it.
- S8 Kill during `writing`: partial file, no notice. The database staging name is already gone; the next boot clears pieces and temps.
- S9 Older and current upstream reader models decode the native file (PC).
- S10 Android (B): held `wt` for a long export, screen off, second provider, staging over `write_chunk` base64.
- S11 (MC-6337) A staging rejection inside the window falls back silently to the JS route with a valid file. After a take it is a failure.
- S12 (MC-6336) Native card steps appear in route order and never go backwards; the follow card uses the same definition.

## Required tests

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | S1, S6, I10 | regression reproducer, DESIGNED, NOT DEMONSTRATED | `84305ee89` (re-pin): the real `SaveLocalBackup` on a faked desktop transport calls `get_assets_batch`/`read_range` and writes asset bytes via `writeFile`. The assertions "no asset bytes in any invoke; order `native_export_open_path`, `write_chunk_raw` on `<job>-db.bin`, `native_export_keys`, `write_chunk_raw` on `<job>-p0.bin`, `native_export_take`, `native_export_start`" fail on the call log. It imports only base modules; the fake answers unknown commands like Tauri | save-gen db, 5 assets incl. a pack asset and an oversize one |
| T2 | S3 | compatibility guard (passes before and after) | passes on base | open refused per reason; keys over bound |
| T3 | S4 | compatibility guard, new contract | n/a | take error, `changed`, `tooLarge`, `failed(size)`, `badStaging`; no `writeFile`; texts and per-arm outcomes |
| T4 | S5 | compatibility guard | n/a | missing pages; notice equals the JS route's |
| T5 | S6 | compatibility guard | n/a | encode marker before `native_export_keys` and before any `write_chunk*`; `backupSnapshotNote` in the summary |
| T6 | S7 | compatibility guard | n/a | `boot` answers `open`, `writing`→`done`, `writing`→`failed`, terminal, `none`. `open`: abort, no card, no notice. `done`: both sentences. `failed`: deleted/kept. Flag, busy, close |
| T7 | S7, I9 | compatibility guard | n/a | `shouldStop` true while the flag is set |
| T8 | I8 | compatibility guard (before and after) | existing `exportWriters`, `backuplocalExportTask`, `backuplocalExportAndroid`, `exportStreamedEntry`, `tauriByteTransport*` tests pass unchanged | existing |
| T9 | S1, S2, I1 | compatibility guard | n/a | captures the staged bytes of a real native run through the fake (MC-329): `expected.bin` = pieces ++ framed assets ++ staged db; restored through real `LoadLocalBackup`; db once and last |
| T10 | I4 | compatibility guard (before and after) | passes on base | `vectors.json` as r1 |
| T11 | S11, I5 | compatibility guard, new contract (MC-6337) | n/a | Chunked-writer fake rejects with ENOSPC text. (a) On `db`: close with zero output, no take, valid JS file, no notice. (b) On `p0` before a take: same as (a). (c) On `p1` after a take: failure, abort, deleted text. (d) Stub-only library, rejection during stubs: failure. Also asserts that the inlay and cold inputs are intact for the JS rerun |
| T12 | S10, I10 | compatibility guard | n/a | `transportKind` `'android'` with the route forced on: staging only via `write_chunk`, decoded chunks ≤ `WRITE_CHUNK_BYTES`, no other command carries base64 page bytes |
| T13 | S12 | compatibility guard | n/a | `nativeBackupCard` order; the run's `task.step` ids are non-decreasing; a fallback reports on `fullBackupCard` |
| T14 | keys | compatibility guard (existing) | localeParity passes with 6 keys × 7 locales | existing |
| R1, R3-R6, R11, R12, R14 | as r1 | compatibility guard | n/a | as r1 (header vectors, refused keys, read faults, `tooLarge`, sync/size, path arm, `check_target`, bound) |
| R2 | S1, I1 | compatibility guard | n/a | temp-dir app data with `page-db.bin` and pieces cut from `page-out.bin` at odd offsets; output equals `expected.bin` |
| R7 | seal | compatibility guard | n/a | db: empty, wrong name, short, trailing, two entries; out stream: `database.risudat` header in any piece, start mid-entry → `badStaging` |
| R8 | states | compatibility guard | n/a | r1 cases plus take after start, close `notEmpty` after a take |
| R9 | S4, I7 | compatibility guard | n/a | path arm failure and abort remove; `removes_on_failure(Arm::Uri) == false` |
| R10 | S3 | compatibility guard | n/a | open clears leftover staging files and temps; open while `writing` refused and clears nothing |
| R13 | S8, I9 | compatibility guard | n/a | db name gone right after start (unix; Windows per host, readable until drop); piece gone after take; `boot` clears with no job, not with `writing` |
| R15 | take | compatibility guard | n/a | wrong `n`, missing, link, directory piece → failed; output unchanged by the refused piece |
| D1 | perf | diagnostic | n/a | native vs JS wall time, PC1 and N1 |

T1 is the only reproducer. Its pre-fix failure must be demonstrated before the fix is written.

## Mutants to kill

M1-M14, M16, M17 and MT1, MT3, MT6-MT10 stay as r1 with the same killing tests. r1's M15 (output opened before staging) and MT11 (desktop put as base64) are gone with the puts. MT2, MT4 and MT5 are restated below.

| id | mutant | killing test |
|---|---|---|
| M15 | out-stream `database.risudat` check dropped | R7 |
| M18 | db staging name not removed at start | R13 |
| M19 | piece not removed after take | R13 |
| M20 | take index not checked | R15 |
| M21 | boot clears while `writing` | R13 |
| MT2 | fallback after a successful take | T11 (c) |
| MT4 | database staged into an out piece | T1, T9, R7 |
| MT5 | encode after keys push or after `start` | T5, T1 |
| MT11 | staging through a local base64 loop or non-default `chunkBytes` | T12, T1 |
| MT12 | staging rejection inside the window shown as failure | T11 (a), (b) |
| MT13 | no forced cut-and-take before stub release | T11 (d) variant with inlays present |
| MT14 | native route reports on `fullBackupCard` | T13 |
| MT15 | reload-done omits `backupFinishedAfterReload` | T6 |
| MT16 | boot shows a notice for an aborted `open` job | T6 |

Mutants run in scratch copies only, never in the worktree.

## Device and PC rows (synthetic data only)

- PC1-PC4 as r1. PC3 also checks that no `<job>-db.bin` remains after the kill and that the next start clears the pieces and temps.
- PC5 (A): a knob makes the database staging reject. Expect the silent JS route, a valid file, no notice.
- PC6 (A): CDP reload during `writing` shows the follow card in native order and both sentences. During `open`: the file is removed, no card.
- N1-N6 as r1 (Note 9 only; Fold 7 never; Tab S9 only if asked). N3 also checks the MC-6334 texts.
- N7 (B): the staging-reject knob gives the JS route and a valid document. A reload during `open` leaves the document as is, with no notice.

## Risks and trade-offs

1. Held `wt` on providers other than Downloads is UNKNOWN until N1/N5 (r1).
2. Staging space is the database entry plus one 32 MiB piece (E). A rejection inside the window falls back; outside it, the export fails. Residual edge: when stubs are the only out entries and their staging is rejected, the export fails with zero output bytes. Stub release consumes page state (backuplocal.ts:144-158, V). The edge is narrow, since the usually larger database staging succeeded just before, and T11 (d) pins it. Closing it means changing the shared stub-release function (I8).
3. Named plaintext window: from staging until `start` the database sits under its name in app-private `derived/export-staging/`. After a kill in that window it stays until the next open or boot. These are the bytes the output then holds in a user-visible folder, so the exposure class is unchanged. r1's unlinked design had no named window but needed a new byte command.
4. Page entries are written twice on disk; the extra I/O equals their volume (E). On Android they cross at 1 MiB base64 instead of today's 4 MiB `export_append_b64`. #1140 A/B speeds this with no #1131 change.
5. A fallback after the snapshot re-encodes on the JS route (time only).
6. The snapshot leaves out edits made while the export runs (MC-6330).
7. Without stage C an Android reload may briefly stop the service (MC-6338 interim; stated in the B PR).
8. A `sync_all` failure is non-fatal for parity.
9. Older upstream inline-apply readers rely on I1 alone; PC2 is the evidence.
10. lib.rs merge order with #1033 D.

## Rewrite alternative

Not required (no Gate 1 verdict).

## Finding dispositions

This revision answers the grilling step and the brief; there is no Gate 1 verdict.

| item | disposition |
|---|---|
| Brief 1; grill Q1, Q5 (MC-6334) | ADDRESSED: reload section, S7, T6, PC6, N7; OQ1 closed |
| Brief 2; grill Q2, Q6 (MC-6335) | ADDRESSED: encode right after open, sentence always in the summary; S6, T5; OQ2 closed |
| Brief 3; grill Q3 (MC-6336) | ADDRESSED: `nativeBackupCard`, key table, translator and Korean rule; S12, T13, T14; OQ3 closed |
| Brief 4; grill Q4 (MC-6337) | ADDRESSED: fallback window, Risks 2, S11, T11, PC5, N7 |
| Brief 5; grill Q7 (MC-6338) | ADDRESSED: stage table |
| Brief 6 (lane A, #1140) | ADDRESSED: all page bytes through `createChunkedWriter` (I10, T12, MT11); both puts dropped on both platforms; byte-free `take` and `boot` justified |
| Brief 7 | ADDRESSED: r1 decisions kept except staging and the URI-arm `untouched` case (zero output bytes) |

## Premises

| premise | source | label |
|---|---|---|
| r1 premises (readers, write order, encode position, outcomes, key/read rules, `check_target`, dialog scope, boot/sweep pattern, 1033-D set) | PLAN-r1 Premises | REOPENED in r1 (V) |
| `createChunkedWriter` location, chunk selection, temp/rename, failure cleanup | tauriByteTransport.ts:30-119, 243-434 | REOPENED (V) |
| `write_chunk(_raw)` apply the gate refusal, key rules and store set | chunked_io.rs:97-247; durable_write.rs:42-120; lib.rs:92-118, 205-220 | REOPENED (V) |
| `derived` is in the store set and the boot temp sweep; no other user than vectors | store_keys.rs:10-31; tauriAtomicWrite.ts:170-187; app_fs.rs:140-166; grep | REOPENED (V; grep scope as stated) |
| JS order, read-only cold loop, destructive stub release | backuplocal.ts:1340-1460, 144-158 | REOPENED (V) |
| `writeInlaysToBackup` consumes no page state | not read | I (T11 asserts) |
| Existing labels and failure texts | en.ts:767-798, 4349-4354; backuplocal.ts:1156-1171 | REOPENED (V) |
| Windows std default share mode includes delete | not re-read | I (R13 per host) |
| A frozen page receives string replies, not raw ones of 1 KiB or more | lib.rs `read_range_text` doc; transport-1140 section 5 | REOPENED (V, doc) |
| `Fs::open(Url)` raw fd, `wt`, import slot pattern, census | sizing | INHERITED FROM SIZING |

## Open items

- Open product questions: none. MC-6334..6338 settle OQ1-OQ3 and grill Q4-Q7.
- Process: the Korean strings for the 6 keys are the maintainer's, asked before the PR (MC-058).
- For Gate 1: the stub-only edge (Risks 2) against MC-6337's wording, and the named staging window (Risks 3). The recommendation is to keep both as they are. If Gate 1 holds either to be a product or security choice, it goes to the maintainer.
- Sequence A after #1033 D (or rebase). Demonstrate T1's pre-fix failure before implementation. No location survey needed.

Artifacts: this file only.
