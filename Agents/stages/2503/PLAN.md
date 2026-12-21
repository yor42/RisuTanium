STATUS: PLAN READY

# #2503 F1 plan rev 2: Rust `native_rtb_restore` (MC-14400..14404 applied)

Worktree `C:\Projects\RisuAI\.claude\worktrees\nativerestore1`, base `0684f1aa6`, read-only. Tier 2, critical contract: the job writes the `assets/` store that the page-owned store2 commit later trusts (persisted write lifecycle, durability order); Gate 2 `opus-reviewer` names it. Answers Gate 1 round 1 (`g1a/verdict.md`) and advisor (`adv1/advice.md`) under Orchestrator decisions (a)-(f). By reference to rev 1 (`Agents/stages/2503/PLAN.md`) where unchanged.

## Summary

- New `src-tauri/src/native_rtb_restore.rs`: `native_import` job pattern, `asset_batch::write_one_streamed` (temp, fsync, rename).
- Entries >= 1 byte: CRC compared in the piece callback before the last piece returns; on mismatch the final name is never written and the writer removes its temp. 0-byte entries never call the callback (asset_batch.rs:355), so `crc == 0` is required before any write, else `corrupt{crc}`.
- Plan completeness is native: a refused page makes the job non-startable; `start` carries `expect {items, bytes}`; `done` only if `written+present+invalid == planned` and `bytes == plannedBytes`, else `failed{internal}`.
- A shared claim word excludes restore copy and native import start; 4 wrapper lines in `native_import.rs`, none in `open_with`/`start_copy`.
- Status gains `idleMs`; a never-returning `pread` is accepted limitation L1, detach is a scope-cut follow-up.
- Abort mark reset at install, read at publish (abort racing the end gives `aborted`). A corrupt verdict re-stamps first (changed file reports `changed`, not damaged).
- No open product question for F1.

## Requirements and scope

In scope: fd open, plan ingest with completeness, fold-group workers through `write_one_streamed` with CRC before the final name, progress plus `idleMs`, abort, status, close, claim, panic to `failed`, tests, interface. Out: JNI/Kotlin (F2); page route, en.ts, locales (F3); sealed, inflate (F4 #2506); device rows (F5); batched `sync_fs`; bounded detach. No dependency change.

| Id | Decision | Basis / Kind |
|---|---|---|
| D1 | Method 0, `compressedSize == size`, unsealed only; else `unsupported` | MC-14404 (scope cut, #2506) |
| D2 | One fsync per file | MC-14404 (scope cut). Session opens follow-up "Native restore: batched sync_fs commit if F5 rows show a need (MC-14404)" and cites it (verdict 10) |
| D3 | Cause mapping below | MC-14402 plus existing behaviour |
| D4 | Job outlives the page; `status(None)` reattaches | MC-14400 |
| D5 | Stalled `pread` accepted (L1); bounded detach (advisor C3b) deferred | **Kind: scope cut**; session opens "Native restore: bounded detach for a stalled source read (C3b) if F5 sees a hang" and records an MC in `Agents/mc/nativerestore1.md` naming it |
| D6 | Claim widens ownership into `native_import.rs` by exactly 4 wrapper lines | technical (MC-091 prerequisite), STAGE_HANDOFF, no MC |

## Approach and stages

| Step | Content | Files owned |
|---|---|---|
| A | Types, `RestoreSource` (+`len`) and impl for `native_import::FileSource`, `Stamp`, `RestoreItem`, `Expect`, `State` (+`Refused`), `AssetClaim`, Slot/Job/Progress/invalid list, `install` (progress and abort reset), `open_with`, `plan` (guards, `MAX_KEY_BYTES`, charge, refusal to `Refused`), `status` (+`idleMs`), `close`, `abort`, globals. Tests NR-OPEN*, NR-BUSY1..3, NR-INGEST*, NR-KEY1, NR-STATUS1, NR-WL1 idle part | `src-tauri/src/native_rtb_restore.rs` (new) |
| B | `start`, queue builder, runner (1..4 workers, default 4), per-entry algorithm, halt/abort/per-worker panic, stamp checks, flush, terminal publish, `RunKnobs` (`#[cfg(test)]` field only). All remaining tests except NR-IPC1 | same file; `rtb_native.rs` only `pub(crate)` on `local_form_header`, `descriptor_form_header`, `descriptor_record` and a `Dos` constructor |
| C | 6 commands; `lib.rs` (`mod`, handlers after lib.rs:1058-1065, `hold_assets = native_rtb_restore::asset_jobs_held()` at :583); export sites; the 4 `native_import.rs` lines; NR-IPC1; neighbour runs; `cargo check --lib --features measure` | new file, `lib.rs`, `native_export.rs`, `rtb_native.rs`, `native_import.rs` (wrapper lines only) |

Pre-located ranges: rev 1 list, plus `native_import.rs` 1528-1627 (wrappers) and `asset_batch.rs` 343-392.

`start`, one slot-lock section, `copying` set last (verdict 5): (1) token, `noJob`; (2) state `Planned`, else `badState` (incl. `Refused`); (3) `expect` equals ingested totals, else `badPlan` and job to `Refused`; (4) claim CAS 0->2, else `busy`; (5) `other_busy()`, `busy` and release; (6) `stamp()` equals open stamp, else job terminal `changed` (error: `sourceRead`), release, answer that code; (7) take items, state `Copying`, then `copying = true`. Queues are built on the copy thread. Spawn failure: `failed{internal}`, clear `copying`, release, under the lock. Steps 1-3 precede the claim, so a bogus-token start never touches the global claim (keeps `native_import` IPC tests unaffected).

Queue builder (verdict 9): `Vec<u32>` indices sorted stably by `group`, plus `Vec<(first_index, start, end)>` runs sorted by `first_index`; workers claim runs by `fetch_add`, each run in plan order. No HashMap, no `Vec<Vec<_>>`.

Per-entry algorithm, in order: (1) stop/abort check; every 256th processed entry `stamp()` vs open stamp (`changed`; error `sourceRead`). (2) 30-byte local header: signature, `nameLen == nameLength`, `crc32(name) == nameCrc`. (3) checked `dataStart`; `dataStart + compressedSize <= limit <= len` with `len` = `source.len()` read once at start (verdict 8). (4) `size == 0 && crc != 0`: `corrupt{crc}` before any FileOps (verdict 1). (5) mode 1: `is_file`, equal length and streamed CRC: `present`. (6) else `write_one_streamed(target, size, 1 MiB, piece)`; the callback reads with `read_full_at` (short/error `sourceRead`), checks abort, updates CRC and `lastProgress`, compares CRC on the completing piece before returning; mismatch sets `why = Corrupt(crc)` and returns Err. Multi-piece entries do get `create_empty` and earlier appends; the guarantee is the final name, and the writer's own temp removal (asset_batch.rs:385-390) (verdict 3). `Piece` maps via `why`, `Write` to `failed{write}`. (7) before any `corrupt{...}` is recorded, re-stamp: differs gives `changed`, error gives `sourceRead`. First verdict wins; each worker body has `catch_unwind` halting `failed{panic}`. After join, with no verdict and no abort mark: directory flush (`flushFailed` on failure, native_import.rs:1378-1391), then the closing stamp. The whole thread body sits in the outer `catch_unwind`.

Terminal publish, one slot-lock section (verdict 5, C7): verdict, else `aborted` if marked, else `failed{internal}` unless counts and bytes match (C1c), else `done`; drop source `Arc` and items; `copying = false`; claim 2->0.

## Expected files

| File | Change |
|---|---|
| `src-tauri/src/native_rtb_restore.rs` | new, about 750-900 production and 1,100-1,300 test lines |
| `src-tauri/src/lib.rs` | `mod`, 6 handlers, sweep hold (:583) |
| `src-tauri/src/native_export.rs` | `import_held: native_rtb_restore::asset_jobs_held()` at 1468, 1489 |
| `src-tauri/src/rtb_native.rs` | `Ctx::live` :852 likewise; `pub(crate)` fixture builders |
| `src-tauri/src/native_import.rs` | exactly 4 lines: `native_import_open_uri` (1531-1545) adds `crate::native_rtb_restore::refuse_while_restoring()?;` after `use tauri::Manager;`; `native_import_open_path` (1565-1573) same line after the `cfg!(mobile)` refusal; `native_import_copy` non-measure body (1601) and measure body (1614) become `crate::native_rtb_restore::with_import_claim(\|\| start_copy(...))` with the existing args. Nothing else (`open_with`, `open_path_in`, `start_copy`, Slot, tests untouched) |
| `.github/workflows/rust-check.yml` | optional golden path (Open item 1) |

Unchanged on purpose: `asset_batch.rs`, `durable_write.rs`, `store2_gate.rs`, all TS and Kotlin. No `#[cfg(target_os = "android")]` item.

## Interface for F2..F4 (copy into STAGE_HANDOFF)

```rust
pub(crate) trait RestoreSource: Send + Sync {
    fn read_at(&self, offset: u64, buf: &mut [u8]) -> io::Result<usize>; // plain bytes; short = end
    fn len(&self) -> io::Result<u64>;     // logical plain length (F1 file length; F4 plaintext length)
    fn stamp(&self) -> io::Result<Stamp>; // fstat of the underlying file; change detection only
}
pub(crate) struct Stamp { pub(crate) len: u64, pub(crate) modified: Option<SystemTime> } // Copy, Eq
impl RestoreSource for crate::native_import::FileSource { /* pread; metadata len; modified().ok() */ }
#[derive(Deserialize)] #[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RestoreItem { entry: u32, offset: u64, limit: u64, name_length: u16, name_crc: u32,
    method: u16, compressed_size: u64, size: u64, crc: u32, key: String, mode: u8, group: u32 }
#[derive(Deserialize)] #[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Expect { items: u64, bytes: u64 } // page copy-list length and size sum, invalid keys included
pub(crate) enum State { Opened, Planned, Refused, Copying, Done, Changed, SourceRead, Corrupt, Failed, Aborted }
pub(crate) struct AssetClaim { /* AtomicU8: 0 free, 1 import start window, 2 restore copy */ }
impl AssetClaim {
    pub(crate) const fn new() -> AssetClaim;
    pub(crate) fn with_import<T>(&self, f: impl FnOnce() -> Result<T, String>) -> Result<T, String>; // CAS 0->1 else busy; drop guard 1->0
    pub(crate) fn refuse_while_restoring(&self) -> Result<(), String>; // busy while 2
}
pub(crate) fn with_import_claim<T>(f: impl FnOnce() -> Result<T, String>) -> Result<T, String>; // global CLAIM
pub(crate) fn refuse_while_restoring() -> Result<(), String>;
impl Slot { new, with_bound(bytes), holds_job, copied_bytes, planned_bytes,
    plan(job, Vec<RestoreItem>) /* {accepted, refused} */, status(Option<&str>, invalid_from),
    abort(job) /* {stopping, state} */, close(job) }
pub(crate) fn open_with<S: RestoreSource + 'static>(slot: &Slot, claim: &AssetClaim, uri: &str, own: &str,
    base: PathBuf, expected_size: u64, other_busy: impl FnOnce() -> bool,
    opener: impl FnOnce(url::Url) -> io::Result<S>) -> Result<Value, String>;
pub(crate) fn start<O: FileOps + Send + Sync + 'static>(slot: &Arc<Slot>, claim: &'static AssetClaim, job: &str,
    expect: Expect, workers: Option<u32>, other_busy: impl FnOnce() -> bool, ops: Arc<O>) -> Result<Value, String>;
pub(crate) fn slot() -> &'static Arc<Slot>;  pub(crate) fn slot_holds_job() -> bool;
pub(crate) fn copied_bytes() -> i64;  pub(crate) fn planned_bytes() -> i64; // -1 unless copying
pub(crate) fn asset_jobs_held() -> bool;      // native_import::slot_holds_job() || slot_holds_job()
pub(crate) fn other_asset_job_busy() -> bool; // native_import::copied_bytes() >= 0 || native_export::active_bytes() >= 0
#[tauri::command] native_rtb_restore_open_uri(app, uri: String, expected_size: u64)            // {job,size}
#[tauri::command] native_rtb_restore_plan(job: String, entries: Vec<RestoreItem>)             // {accepted,refused}
#[tauri::command] native_rtb_restore_start(job: String, expect: Expect, workers: Option<u32>)  // {started:true}
#[tauri::command] native_rtb_restore_status(job: Option<String>, invalid_from: Option<usize>)
#[tauri::command] native_rtb_restore_abort(job: String)                                       // {stopping,state}
#[tauri::command] native_rtb_restore_close(job: String)
// F4 only: native_rtb_restore_unseal(job, key, header, chunk_size), allowed only in `opened`
```

- Errors: `noJob`, `badState`, `badOrder`, `badItem`, `badKey` (key over `MAX_KEY_BYTES` 4096), `badPlan`, `unsupported`, `overBound`, `busy`, `changed`, `sourceRead` (start), `open-failed`, `refused-target: ...` (host build: `not on this platform`).
- Plan: `unsupported`/`badItem`/`badOrder`/`badKey`/`overBound` on `opened`/`planned` refuse the page and move the job to `refused` (C1a); only `close` or a new `open` follow. `badState`, `noJob` change nothing. Charge per accepted item `2 * size_of::<RestoreItem>() + key.len() + 16` (item, `Vec` growth copy, queue index and run share) against 192 MiB: about 106 MB at 450k with 60-byte keys. `planned` counts every ingested item incl. invalid records; `plannedBytes` sums queued sizes.
- Status: `{job, state, size, planned, plannedBytes, counts:{written,present,invalid}, bytes, idleMs, current, invalid:[{entry,reason}], invalidNext, flushFailed, failure}`. `idleMs`: ms since the last finished piece or entry, `null` unless copying. `failure: null|{cause:"plan"|"changed"|"sourceRead"|"corrupt"|"write"|"panic"|"internal", entry, detail}`; corrupt details `local-header|local-name|overlap|size|crc` (`sealed-auth`, `inflate` reserved for F4); `plan` detail is the refusal code. Empty slot `{state:"none"}`; `status(None)` returns the held job with its token.
- Busy: restore `open` answers `busy` before the opener while this slot copies, the claim is not free, or `other_busy()`; open on a non-copying job replaces it (old token `noJob`); `close` answers `busy` while `Copying`. Import open wrappers answer `busy` while the claim is 2; import `copy` answers `busy` unless CAS 0->1 succeeds, held only across `start_copy`, which sets import `copying` before returning. Race argument (INFERRED, Gate 2 reads): restore CAS 0->2 then reads `native_import::copied_bytes()`; import CAS 0->1, sets its `copying`, releases; SeqCst throughout, so the later CAS fails or sees the other's `copying`.
- Abort: under the slot lock, sets the mark only while state is `Copying` (`{stopping:true}`); else `{stopping:false,state}`; wrong token `noJob`. Workers stop before the next entry and between pieces. Mark reset only in `install`; read at publish (C7).
- Keys and counters: as rev 1 (`prepare_put` then `ungated_write_refusal` at ingest; refused keys become invalid records with no FileOps call). Progress (counts, bytes, invalid list, `flushFailed`) resets only in `install` (verdict 5). `copied_bytes() >= 0` exactly while `copying`; F2 adds it as the third `nativeJobBytes` term, MC-14291 rules unchanged.
- F4: `unseal` swaps in a `SealedSource` while `opened`; `len()` becomes plaintext length; framing as rev 1 (rtb_native.rs:9-10, 187-192); key dropped at terminal, close or replace. F4 may replace the trait with chunk-aligned reads plus a shared chunk cache and change queue claiming (random GCM reads decrypt each 1 MiB chunk about 10 times; C4). Interface wording for STAGE_HANDOFF (C5): "stable unless a later stage finds a defect; an amendment is a targeted Rust remediation under `opus-reviewer`".

Cause mapping for F3 (existing `RtbCopyCause`, rtbRestoreCopy.ts:70-74):

| Native result | Page cause / outcome |
|---|---|
| open `changed` (size), `open-failed`, `refused-target`; any plan refusal (job `refused`, close first); start `badState`/`badPlan`/`noJob` | JS fallback, no stop (never started; MC-14403 for `unsupported`) |
| open or start `busy` | `busy` / nothing-replaced |
| start or runtime `changed`/`sourceRead` | `could-not-read` / nothing-replaced (existing changed-file behaviour) |
| `corrupt` (any detail) | `corrupt-entry` / nothing-replaced, `rtbRestoreDamaged` + copied-kept |
| `failed{write|panic|internal}` | `write-failed` / failed, `restoreWriteFailed` (MC-14402) |
| `aborted` | page's own reason (F3) |
| `flushFailed` | note only, parity with JS (import precedent backuplocal.ts:3836-3838; C6) |
| invalid records | `skippedAssets {reason:'invalidName'}` |
| `noJob` or `{state:"none"}` while supervising a started job | `failed`, never a commit (process restarted, S9) |

Facts: `assetsWritten = counts.written`; `assetsPresent = plan.assets.present + counts.present`.

F3 carried rules: (1) note every planned key before `start` (CHORE-830). (2) never split one restore between native and JS; any deflated asset sends it all to JS (MC-14403). (3) mode 1 only when `mode[n]===1 && size <= chunkMax` (rtbRestoreCopy.ts:381). (4) `start` sends `expect = {items: copy.length, bytes: Σsize}`; before I0 check `written+present+invalid == copy.length` (C1d). (5) I0..I4 only after `done` and `close`; JS fallback only if never started, after `close`. (6) at boot, a held job: `copying` gets the MC-14400 UI; `opened`/`planned`/`refused`/terminal is read once, shown if relevant, then closed (verdict 7a, C8). (7) before any asset-writing start (JS `.rtb`, JS `.bin`, native import, native restore) query `native_rtb_restore_status(None)` and `native_import_status(None)`; refuse while either is `copying` (verdict 7b, C2b). (8) `idleMs` may drive a "not progressing" line; any text via ui-copy and the maintainer. F5 carried row: a cloud-provider-backed source, to observe a stall (C3).

## Invariants and compatibility

- I1 A final asset name holds bytes of length `size` whose CRC-32 matched (>= 1 byte: before the final piece returns; 0 bytes: `crc == 0` before any write), or its earlier bytes, or nothing.
- I2 Only `assets/` keys passing `prepare_put` and `ungated_write_refusal` are written; else only sweepable `risu-write-*.tmp` (a panic unwinding through `write_temp_streamed` can leave one; swept after close).
- I3 Plan order within a fold group; none across groups; a halt's orphan set may differ from JS, the outcome cannot (no commit).
- I4 A source change or read error ends the job; a corrupt verdict is re-stamped first.
- I5 Every exit, panics outside worker bodies included, publishes a terminal state in one lock section with `copying == false`, `copied_bytes() == -1`, source and claim released.
- I6 `done` implies every ingested item is written, present or invalid, and ingested totals equal the page's `expect`.
- I7 Restore copy and native import copy never overlap (claim); exports refuse and the sweep holds `assets/` while a restore job is held.
- I8 No persisted state, no `.bin`/`.rtb` change (MC-175/223/774); literal-name overwrite as JS (MC-350); no recovery design (MC-011).

## Acceptance scenarios

S1 stored entries copy to `done`. S2 CRC mismatch (non-empty and empty) never lands. S3 decisive or traversal keys refused. S4 source changed (size, mtime, header), incl. during a corrupt verdict. S5 read error. S6 low space. S7 failure stops later entries. S8 reload reattach. S9 page killed: whole files and temps only. S10 two restores; restore vs import busy. S11 folded keys. S12 mode 1. S13 panics inside and outside workers. S14 abort, incl. racing the end. S15 wake-lock counter. S16 IPC shape. S17 hidden copy keeps writing (F5). S18 a partial plan never reaches `done`. S19 stalled source visible via `idleMs`.

## Required tests

All rows except R-DEV1 are guards, DESIGNED, NOT DEMONSTRATED: the module is new, so no pre-fix base qualifies (a missing module is a compile failure); each guard's falsification is its mutant. Fixtures: real-disk scratch under the OS temp dir; `Faulty` FileOps over `RealOps` with hooks and parks (pattern `HookedReal`/`parked_ops`); `TestSource` (bytes, mutable `Stamp` and `len`, injectable read error, `stamp()` park/panic hook, drop probe); containers from `rtb_native`'s own header builders (MC-329); golden 5 `src/ts/drive/tests/rtbGoldens/v1-sealed-small.plain.rtb` (real page export, 2 single-piece stored `a/` entries) via a test-only central walker; a local `AssetClaim` leaked as `&'static`; only NR-IPC1 sees the global claim.

| id | scenario: assertion (fixture per the list above) | class | pre-fix base / expected failure: guards n/a; the named mutants make it fail |
|---|---|---|---|
| NR-GOLD1 | S1 golden: byte-equal, written 2, `status.bytes == plannedBytes`, `done`, claim free | compat guard | M1, M40 |
| NR-FORM1 | S1 local-form and descriptor-form (ZIP64 + descriptor), incl. a 3 MiB multi-piece entry | compat guard | M14 |
| NR-CRC1 | S2 bad byte, single piece and first/last piece of >1 MiB: `corrupt{crc}`, key absent, old target identical, no temp, later same-queue entries not started | guard | M1, M2 |
| NR-CRC2 | source ends inside a body: `sourceRead`, no temp | guard | M13 |
| NR-CRC3 | S2 size 0, crc != 0: `corrupt{crc}`, zero create/rename, old target identical; size 0, crc 0: written empty; mode 1, size 0, crc != 0 over empty target: `corrupt` (central record edited after the producer writes it) | guard | M34 |
| NR-LOCAL1..3 | bad signature `local-header`; name CRC `local-name`; extent past `limit` or `len` `overlap`; data start past end `local-header` | guard | M14-M16 |
| NR-KEY1 | S3 rev-1 key list plus a 4,096-byte key: invalid records, zero FileOps calls, valid items written; after `done` `counts.invalid` and list intact | guard | M3, M45 |
| NR-INGEST1 | method 8 `unsupported`; `compressedSize != size` or mode > 1 `badItem`; job `refused` | guard | M17 |
| NR-INGEST2 | descending `badOrder`; 4,097-byte key `badKey`; 4,097 items `overBound`; a bound fitting N short-key but not N long-key items `overBound` | guard | M18, M46, M48 |
| NR-INGEST3 | S18 page 1 ok, page 2 `unsupported`, start with `expect` = page 1 totals: `badState`, no FileOps | guard | M35 |
| NR-INGEST4 | S18 all ok; start with `items+1`, then `bytes+1`: `badPlan`, `refused`, claim free | guard | M36 |
| NR-DONE1 | S18 `RunKnobs{skip_first_run}`: `failed{internal}` | guard | M37 |
| NR-OPEN1 | `check_target` refusals before opener (count 0) | guard | M19 |
| NR-OPEN2 | size differs from `expectedSize`: `changed`, no job; opener/stamp error `open-failed` | guard | M20 |
| NR-STALE1a | S4 workers 1, 600 entries, length changed after entry 10's read: `changed`, `written <= 256`, no create after the 256th | guard | M5 |
| NR-STALE1b | length changed after entry 599's last piece: `changed`, not `done` | guard | M8 |
| NR-STALE2 | same length, new mtime: `changed` | guard | M6 |
| NR-STALE3 | stamp changes between open and start: start `changed`, zero create/rename, job `changed`, claim free | guard | M7 |
| NR-STALE4 | body bytes and mtime changed together after open (before entry 256): `changed`; bytes changed, stamp same: `corrupt{crc}` | guard | M44 |
| NR-READ1 | S5 read error at k: `sourceRead`, before k whole, k no temp, counter -1 | guard | M13 |
| NR-SPACE1 | S6 ENOSPC-like on append and on create: `failed{write}`, target intact, temp removed | guard | M21 |
| NR-FAIL1 | S7 workers 1, failure at k: no event after k | guard | M22 |
| NR-STATUS1 | S8 shape per state incl. `refused` and `idleMs`; `status(None)` token while parked; `{state:"none"}`; invalid paging | guard | M23 |
| NR-IDLE1 | S19 parked >= 300 ms: `idleMs >= 200`; after release and next park, lower than the pre-release reading; `null` when not copying | guard | M43 |
| NR-BUSY1 | open while copying: `busy`, opener count 0 | guard | M24 |
| NR-BUSY2 | close while copying `busy`; open on planned job replaces it | guard | M25 |
| NR-BUSY3 | `other_busy` true: open and start `busy`, claim free after | guard | M26 |
| NR-BUSY4 | S10 local claim: (i) restore parked copying: `with_import(f)` `busy`, `f` not called; `refuse_while_restoring` `busy`; (ii) restore `start` inside `with_import(f)` `busy`, claim free after; (iii) after done, failed, aborted, panic `with_import(f)` runs `f`; (iv) released after `f` Err and `f` panic | guard | M38, M39, M40 |
| NR-FOLD1 | S11 order A(g1), X(g2), Y(g3), Z(g4), C(g1) plus fillers, 4 workers, A parked until C renames or 2 s: rename A then C; duplicate key ends with later bytes | compat guard (assetBatchPipeline.ts:243-247) | M27 |
| NR-MODE1a | equal length and CRC: `present`, no create/rename, bytes counted | compat guard | M28 |
| NR-MODE1b | same length, other bytes: written; absent: written; directory target: `failed{write}` | guard | M29 |
| NR-MODE1c | target differs, entry corrupt: `corrupt`, target identical | guard | M1 |
| NR-PANIC1 | FileOps hook panic inside an entry: `failed{panic}`, copying false, counter -1 | guard | control |
| NR-PANIC2 | panic in 1 of 4 workers: entries started after it <= worker count | guard | M10 |
| NR-PANIC3 | S13 panic in `sync_dir` during the done flush: `failed{panic}`, `copying` false, `copied_bytes()` -1, status answers, claim free | guard | M9a |
| NR-PANIC4 | S13 panic in `stamp()` at the closing check: same assertions | guard | M9a |
| NR-ABORT1 | S14 abort parked at k: `aborted`, before k whole, k absent (writer removed temp), none after; abort on planned job no change; wrong token `noJob` | guard | M11 |
| NR-ABORT2 | abort during a 5-piece entry: < 5 appends, temp removed | guard | M12 |
| NR-ABORT3 | job 1 parked in closing `stamp()`, abort: `{stopping:true}`, ends `aborted`; then job 2 open/plan/start on the same slot: `done` | guard | M41, M42 |
| NR-REL1 | source dropped at done, failed, aborted, changed; close drops the job | guard (F4 key lifetime) | M30 |
| NR-WL1 | S15 counter -1 idle; >= 0 non-decreasing while parked; `status.bytes == plannedBytes` at done; -1 after each terminal kind incl. NR-PANIC3's; after job 2's open `status.bytes == 0`, counter -1 until start; `planned_bytes` likewise | guard | M9b, M31, M45 |
| NR-SWEEP1 | `asset_jobs_held()` true with an opened job in the global slot (module mutex) | guard | M32 |
| NR-IPC1 | S16 mock IPC: camelCase (`expectedSize`, `invalidFrom`, `expect.items`); unknown item/`expect` field refused; bogus job `noJob` on plan, start, abort, close; host open `refused-target: not on this platform` | guard | M33 |
| NR-KILL-D | S9 after halt/abort every final name absent or equal to its entry; leftovers `is_temp_name` | diagnostic | none |
| NR-DIAG1 | 2,000 small entries, 4 workers, files/s printed | diagnostic | none |
| R-DEV1 (F5) | S17 hidden Home and screen off keeps writing | regression reproducer: base `0684f1aa6` writes stop about 60-75 s after Home (MEASURED F-P1, 4 runs); F build DESIGNED, NOT DEMONSTRATED | Note 9, 450k synthetic `.rtb` |

Commands (step C, `src-tauri`): `cargo test --lib native_rtb_restore`; neighbours `native_import`, `asset_batch`, `native_export`, `rtb_native`, `app_fs`, `store2_gate`, `durable_write`; `cargo check --all-targets`; `cargo check --lib --features measure` (CI never builds it, rust-check.yml:76-103); `cargo clippy --all-targets` report only. No `pnpm check` (no TS change).

## Mutants to kill (all DESIGNED, NOT DEMONSTRATED; assert exact failure detail)

Carried from rev 1: M1 no final-piece CRC compare; M2 compare after rename; M3 skip `prepare_put`; M4 skip `ungated_write_refusal` (**equivalent**, Gate 1 verified); M5 no periodic stamp; M6 length only; M7 no stamp at start; M8 no closing check; M10 worker panic does not halt; M11 ignore abort; M12 abort only between entries; M13 short read as success; M14 no signature; M15 no name CRC; M16 no extent; M17 accept method 8; M18 no ascending check; M19 opener before `check_target`; M20 ignore `expectedSize`; M21 continue after write failure; M22 halt does not stop queue; M23 `status(None)` hides token; M24 open ignores copying; M25 close while copying; M26 ignore `other_busy`; M27 distribute items not runs; M28 mode 1 always writes; M29 mode 1 length only; M30 source kept after terminal; M31 counter not reset or counted early; M32 sweep ignores restore slot; M33 no `deny_unknown_fields`/camelCase. Killers as in the test table.

New or split: M9a remove the thread `catch_unwind` (NR-PANIC3/4: bounded wait for a terminal state times out); M9b leave `copying` set on the panic path (NR-WL1); M34 no zero-size CRC check (NR-CRC3); M35 refusal leaves job startable (NR-INGEST3); M36 `start` ignores `expect` (NR-INGEST4); M37 no completeness check at publish (NR-DONE1); M38 restore start skips the claim (NR-BUSY4 i); M39 `with_import` neither checks nor takes (NR-BUSY4 i, ii); M40 publish keeps the claim (NR-BUSY4 iii, NR-GOLD1); M41 no abort reset at install (NR-ABORT3, job 2 `aborted`); M42 publish ignores mark without verdict (NR-ABORT3, job 1 `done`); M43 `lastProgress` never updated (NR-IDLE1); M44 no re-stamp on corrupt (NR-STALE4); M45 progress reset at start not open (NR-KEY1, NR-WL1); M46 no `MAX_KEY_BYTES` (NR-INGEST2); M48 charge omits `key.len()` (NR-INGEST2).

Equivalent in F1: M47 extent bound against `stamp.len` instead of `len()` (equal for a plain file; F4 must kill it with a sealed source). No unit kill, Gate 2 reads the diff: call sites in `lib.rs`, `native_export.rs`, `rtb_native.rs`; the 4 `native_import.rs` lines (a test holding the global claim could flake `native_import`'s parallel IPC tests); `copying` cleared outside the publish lock; `other_busy` evaluated before the CAS.

## Risks and trade-offs

- L1 accepted limitation (verdict 11, C3, D5), carry in the PR body: if a provider fd blocks in `pread` indefinitely, abort cannot act and `copying` stays true; the wake lock goes by the 1 h stall rule; notification, slot, claim, sweep hold and export refusals stay until process restart. `idleMs` makes it visible; detach is the follow-up.
- Two copy paths can drift; Rust guards mirror the named JS rules; F3 should add a TS parity table over golden 5.
- `nameCrc` replaces the local-name byte compare (collision is the only miss); group ids unverified natively (misorder only within the page's own collision set); mtime may be absent (length only, content CRC and re-stamp remain); per-file fsync may be slower (D2).
- Exclusion gaps left to the page: JS `.bin`/`.rtb` routes and the `rtb_native` export slot (F3 rules 6, 7); export open keeps the import precedent's check-then-install window.
- D6 widens ownership into `native_import.rs` thin wrappers only; its IPC tests use a bogus job, so the claim is free for them.
- Advisor answer 1: keep the runner section format-free (queues, halt, panic, publish, counters); optional follow-up "Converge the native_import and native_rtb_restore copy runners after F4" (Kind: scope cut), the session's call.

## Rewrite alternative

Not required: neither "Simpler path" section substantiates a structural cause, and the brief does not ask.

## Finding dispositions

| Finding | Disposition |
|---|---|
| V1 zero-size CRC | ADDRESSED: algorithm step 4, I1, Summary, NR-CRC3, M34 |
| V2 M9 unkillable | ADDRESSED: NR-PANIC3 (flush `sync_dir`), NR-PANIC4 (closing `stamp()`), M9a/M9b split; NR-WL1 covers the panic terminal kind |
| V3 callback wording | ADDRESSED: Summary, algorithm step 6, NR-ABORT1, P3 rewritten |
| V4 NR-STALE1 / NR-WL1 | ADDRESSED: NR-STALE1a (M5), NR-STALE1b (M8); NR-WL1 reads `status.bytes` |
| V5 lock order, abort, reset | ADDRESSED: one-section publish; `copying` last in `start`, queues on the thread; abort reset at install plus NR-ABORT3; progress reset at open only (M45) |
| V6 cause table | ADDRESSED: complete table; `flushFailed` note only; `none`/`noJob` while supervising maps to `failed` |
| V7 F3 rules | ADDRESSED: F3 rules 6, 7; native wrapper refusal adopted via the claim |
| V8 logical length | ADDRESSED: `RestoreSource::len()`, M47 noted for F4 |
| V9 memory | ADDRESSED: charge formula, `MAX_KEY_BYTES`/`badKey`, single index-vector queues; NR-INGEST2, M46, M48 |
| V10 status and records | ADDRESSED: `PLAN READY`, heading cites MC-14400..14404; D2 follow-up issue named for the session |
| V11 limitation | ADDRESSED: L1 |
| V non-blocking re-stamp | ADDRESSED (adopted): step 7, NR-STALE4, M44 |
| V non-blocking CI path | Open item 1 |
| V non-blocking rtb export slot | risk noted, page-guarded |
| C1 plan completeness | ADDRESSED: (a) `Refused`, NR-INGEST3, M35; (b) `expect`, NR-INGEST4, M36; (c) publish check, NR-DONE1, M37; (d) F3 rule 4 |
| C2 exclusion | ADDRESSED: `AssetClaim`, 4 exact wrapper lines, NR-BUSY4, M38-M40; (b) F3 rule 7 |
| C3 stalled read | ADDRESSED: (a) `idleMs`, NR-IDLE1, M43, L1, F5 cloud row; (b) D5 scope cut, follow-up named |
| C4 F4 amplification | ADDRESSED as handoff note (F4 paragraph); contiguous claims not adopted (Orchestrator decision e) |
| C5 frozen interface | ADDRESSED: handoff wording in the F4 paragraph |
| C6 flushFailed | ADDRESSED: note only, JS parity |
| C7 abort race | ADDRESSED: mark only while `Copying` under the lock, reset at install, read at publish; NR-ABORT3; M41, M42 |
| C8 lingering job | ADDRESSED: F3 rule 6 |
| Advisor answer 4 (F2 wake lock into F1) | not adopted; outside the Orchestrator's decisions |

## Premises

- P1 REOPENED: `native_import` Slot/install (288-401), plan with `badKey` (485-517), close/status (519-577), `open_with` (580-597), `start_copy` terminal write and `copying` clear under one lock plus thread `catch_unwind` (1469-1522), wrappers incl. both `native_import_copy` cfg variants (1528-1627).
- P2 REOPENED: `RangeSource`, `FileSource` (`pub(crate)` field), `read_full_at` (native_import.rs:95-138).
- P3 REOPENED: `write_temp_streamed`: single piece calls the callback before `create_synced`; `total == 0` never calls it (355); multi-piece `create_empty` then callback/append per piece (368-377); own temp removed on failure (385-390); rename only after success (309).
- P4 REOPENED: JS CRC check covers empty entries (zip64Reader.ts:866-871).
- P5 REOPENED: lib.rs:583 sweep hold, :818 JNI counter wrapper, :1058-1065 handlers; native_export.rs:1254 `active_bytes`, :1468, :1489; rtb_native.rs:852.
- P6 REOPENED: CI `cargo check --all-targets --locked`, `cargo test --lib --locked`, clippy report only, no `measure` (rust-check.yml:76-103); `measure` feature exists (Cargo.toml:73).
- P7 INHERITED FROM v1 PLAN (reopened there; Gate 1 re-checked all but sealed framing and Kotlin): key guards and M4 equivalence, fold rule, mode-1 `targetHolds`/chunkMax, page causes, golden 5 listing, `planAssets`, sealed framing, KeepAlive.
- P8 INHERITED FROM SIZING / probes: F0 42 MiB/s with per-file `sync_all` and F-P1 negative (MEASURED); fd stall/revoke behaviour, deflated share, 450k listing cost UNMEASURED.
- P9 Inputs: rev 1 plan, verdict, advice, MC-14290..14293, MC-14400..14404; Maintainer-Context not opened.

## Open items

1. Golden 5 in `rust-check.yml` path filters is a CI file edit outside this ownership table: Orchestrator confirms or skips (CI runs anyway on `src-tauri/**`).
2. Follow-up issues the session opens and cites: batched `sync_fs` (MC-14404, D2); bounded detach (D5, scope cut); optionally runner convergence (scope cut).
3. Gate 2 reading items without a unit kill: listed under Mutants.

Artifacts: this file only (`C:\Users\yor42\AppData\Local\Temp\risu-nr1\design2\result.md`). No repository writes, no scratch code; commands were reads, greps and one file-size check.
