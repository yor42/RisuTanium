STATUS: PLAN READY

## Summary
- A new `SafSink` implements `SyncSink` over the existing `AndroidTreeIo` and Kotlin verbs. No Kotlin change, no folder format change.
- A: an empty answer is believed only after a second question that a dead folder cannot answer the same way. For the root, the sink asks for each known name by document id. For a sub folder, it asks for the folder's own row.
- B: publish is rename inside `tmp/`, then one move that refuses a taken name. A lost reply is settled by one look, never by a retry. An unproven undo answers `Io`.
- C: `enum FolderSink { Desktop, Saf }` replaces the concrete type in session.rs, slots.rs and push.rs, so host tests run whole sessions over SAF.
- D: `sync_dir` answers `Ok`; every SAF publish says `via: Plain, flushed: false`.
- E: the sink itself refuses every delete except own temps and key files (MC-17320), and every set-aside. The sweep and the clean-up's apply also stop before they start.
- F: all 53 command gates stay; production code never builds the SAF variant.
- Four stages, one coder each, about 900 code and 1,200 test lines.
- No open product question. Three process items for the orchestrator are at the end.

## Requirements and scope
In scope:
- A `SyncSink` that works on a folder reached through the Storage Access Framework (SAF), with every trait promise kept or reported as weaker.
- One sink type for session, slots and push. Desktop behaviour stays the same.
- An engine guard so a phone cannot delete packs, old syncs, or other devices' leftovers (MC-17280). It lets own temps and old key files go (MC-17320).
- Evidence on a Note 9 through a measure-only self-test.

Out of scope:
- Any visible row or text, any page change, and any new value in the sync record. `kind: "saf"` is stage 2 (#3096).
- Uploading from a phone. MC-17281 needs the key step first.
- Any change to workspace folders. `TreeIo::list`, `DocRow::to_entry` and the existing `write_*` answers stay as they are.

Rulings planned against, all product rulings: MC-17280, MC-17281, MC-17320, MC-350, MC-199 item 3, MC-12979 item 10, MC-14740 to MC-14742, MC-14744 to MC-14747, MC-17060.

## Approach and stages

### A. Listings that cannot be trusted
The provider's empty answer is all or nothing per folder, so a non-empty answer is trusted. The sink uses its own strict listing, not `TreeIo::list`.

| Case | Answer | Reason |
|---|---|---|
| File without a size, in an own folder or with the marker's name | `Io` | A size of 0 would reach `delete_if_size` and the damage checks as a fact |
| File without a size at the top level that `classify` ignores | ignored | A foreign file must not stop the sync |
| Row whose name has no text form | skipped, but the folder counts as not empty | Own names are plain ASCII, so such a row is never an own file. Refusing would let one foreign file block the folder |
| Null cursor, too many rows, malformed reply | `Io` (already an error today) | |
| `EXTRA_LOADING`, `EXTRA_ERROR` | not read | The only accepted provider is Android's own external storage, and its cursor never sets them |
| Empty root | ask for `risutanium-sync.json`, `keys`, `packs`, `snapshots`, `tmp` by document id | See below |
| Empty sub folder | ask for the folder's own row, which must exist and be a directory | See below |
| "Not found" for a sub folder its parent has just listed | `Io` | Dead storage looks the same. A retry is cheap |

**Empty root.** The provider answers a query by id with a stat of that one file, not with a listing, so it does not share the listing's silent failure.
- Any row found: the empty answer was false, so `Io`.
- All five "not found": the root's own row must then be a directory. If it is, the folder really is empty.
- Any other error: `Io`, or `RootMissing` when the grant is gone.
- This does no writing, and a new or freshly set-up folder passes, because nothing "must exist".
- There is a second barrier. `createDocument` also checks existence without listing. If a marker or `keys` is there after all, the create gets another name, which is undone and refused.

**Reads.** `read_range` opens directly by id. "Not found" from an open can mean other failures, so it is confirmed by a query: a row there gives `Io`, and only a truly absent file gives `NotFound`. This protects `read_marker`, which turns `NotFound` into "no marker".

**Remaining gap.** A sub folder that exists but cannot be opened still looks empty. What each engine step then does:

| Folder that looks empty | Step | Result |
|---|---|---|
| root | `init_begin`, `init_commit`, session open, slot list | Stopped with `io` by the queries |
| `keys/` | unlock, prune | No key file offered. Prune refuses, because the file to keep is not listed. Nothing is deleted |
| `keys/` | `init_begin` | The marker is in the root listing, so set-up is not offered |
| `packs/` or a shard | view, pull | Objects count as missing; the pull stops as incomplete |
| `packs/` or a shard | push | Objects are uploaded again under new names. Costs space, loses nothing |
| `snapshots/` | push with a base | `NotFastForward`; nothing is published |
| `snapshots/` | first push of a new device | A second line of syncs; the devices ask, as for two PCs that set up at once |
| any | evidence for the sweep | Only this phone's local ages change, and a phone never deletes by them |

This needs a storage fault on one sub folder while the root works, and loses no saved data. It is a known limitation.

**Candidates not taken**
- Probe file: it writes during reads, the sync app would carry it, and a kill leaves it behind.
- Opening the folder's descriptor: unmeasured and version dependent. It is recorded as a diagnostic row on the device.
- "A marker implies these folders": stops a healthy new folder, which has no `packs/` or `snapshots/` yet.
- Comparing with the device's record: PCs remove old syncs, so a difference is normal.

### B. Names and undo
- **`ensure_dir`**:
  1. List the parent. An exact folder is fine. An exact file, or a name that differs only in letter case, answers `BlockedDir` with no create call.
  2. Otherwise create it. On any answer except success, list the parent once more. The exact folder there means success (another device was faster); anything else is `Io`.
  - A stray empty folder such as `packs/ab (1)` may stay. The app never deletes folders.
  - The sink remembers folders it has seen, because listing about 300 shards takes 0.8 to 1.2 s (MEASURED). A publish that fails in a folder forgets it.
- **`create_temp`**: `tmp/<tag>-<random>.part`, up to 3 names on `Exists`. The file is opened "rw", because `truncate` must both cut and move the write position back. Today's create opens "wt" and cannot cut.
- **`publish`**, for packs, indexes and syncs alike:
  1. `ensure_dir` for the target.
  2. Rename `tmp/<tag>-<id>.part` to `tmp/<final name>`.
  3. Move it to the target folder. The final name appears complete, in one step.

  | Outcome | Answer and state |
  |---|---|
  | Rename refused | `Io`; the temp keeps its name |
  | Move finds the name taken | `Exists`; renamed back to the temp name |
  | Move proven not to have happened | `Io` or `RootMissing`; renamed back to the temp name |
  | Reply lost or undo unproven | One look: target has the exact name and length, and the source is gone, means success. Otherwise `Io` and no further change |

  The rename back is best effort. It keeps the trait's promise that a failed publish leaves the temp, and the next Sync removes it by its tag.

  **Why this order.** Move-then-rename leaves `<tag>-<id>.part` in `snapshots/` after a kill. `names_absent_root` in clean.rs then treats the id as a lost sync, so a PC holds that file and never offers it. A leftover in `tmp/` is an ordinary stray there: today's PC builds offer it in the clean-up after their waiting time, and it does not stop a sweep.
- **`create_exclusive`** (marker and key files): created directly under the final name, then written and flushed.
  - Android's create never replaces a file. A move would check first and then rename over, which the trait forbids here.
  - `Exists` is answered only when a listing really shows that name or a case variant. Otherwise `Io`, so an extension added by Android is not read as "someone else set this up".
  - A failed write removes the own file, whatever its size. An unproven removal answers `Io`. A torn marker after a crash is accepted by MC-14741.
- **`set_aside`**: refused with `Io`. Its only caller is the clean-up's apply, which a phone does not run.
- **Error mapping**: `NotFound` to `NotFound`; `Exists` to `Exists`; `IsDir` to `NotFile`; `Revoked` and `Missing` to `RootMissing`; all others, `Unknown` included, to `Io`.

### C. The type
`FolderSink` is an enum with the variants `Desktop(DesktopSink<RealSinkOs>)` and `Saf(SafSink)`. It passes on every trait method, the defaulted ones included. A temp handed to the other variant answers `Io`.
- Preferred over a `cfg` alias, because no CI job compiles the Android Rust.
- Preferred over generics, which would change every signature of session, push and their tests.
- `SessionState::open` and `run_on_bound_sink` keep their signatures. Each passes one shared production opener to an inner function that takes an opener. That opener builds only `Desktop`. Tests pass a SAF opener.
- `SafSink` gets a `Link` with its own outstanding counter. The shared counter is read by the page before an assistant undo, and a sync must not hold that up.

### D. `sync_dir`
- It answers `Ok(())`. SAF has no folder flush, and an error would fail every push after its root is already published (`publish_root`).
- The truth is in `Published`: `via: Plain`, `flushed: false`, always. `capability()` is `Plain`. File bytes are flushed.
- The trait's documentation gets one sentence: a sink without a folder flush answers `Ok` here and `flushed: false` on every publish.
- `free_bytes` stays `None`.

### E. No deletes on a phone
Two layers, both in the engine:
1. **In the sink**, the only way to the folder, so a later caller cannot go round it.
   - `delete_if_size` accepts temps with the own tag, and key files. Key files cover the undo of a failed set-up and `slots_prune` (MC-17320, also after an unlock).
   - Packs, indexes, syncs, the marker and other devices' temps answer `Io` with no provider call.
   - `delete_stray_if_size` and `set_aside` always answer `Io` with no provider call.
   - An accepted delete needs the exact name and a known, equal size.
2. **Before the work starts.** A trait method says whether old files are left to the PCs: false by default, true for SAF.
   - `run_sweep` answers the stop code `phone` before it lists anything.
   - `run_apply` answers `phone` before it lists, moves or deletes.
   - `run_list` stays readable.

No page change is needed now. The code cannot reach the page in this stage, and the page already treats an unknown stop code as a quiet line or its general error text. Stage 2 or 3 adds it to the TypeScript types with a text.

### F. No upload
- All 53 sync folder commands stay behind `platform_gate(cfg!(desktop))`. A test scans the source for it.
- The record accepts only `kind: "path"`, so a phone cannot have a bound SAF folder.
- `FolderSink::Saf` is built only by tests. The self-test uses `SafSink` directly, with no session.

What #3096 has to open, on purpose:
- The gate of each command it needs. The push commands open only together with the key step of MC-17281.
- `kind: "saf"` in the record, and an opener that checks the grant and the provider.
- The stop code `phone`, and the "not flushed" answer of a key change, on the page.
- The device tag must not travel in an Android backup. Two phones with one tag would remove each other's temps.

### Stage 1: strict folder verbs (saf_tree)
- A query-by-id verb constant and call. The Kotlin command and both wire helpers already exist.
- A strict child listing that keeps missing sizes and says whether rows were skipped.
- A create that takes the open mode. The existing create delegates to it with "wt", unchanged.
- A cut that sets the length and moves the write position.
- `FakeProvider`: the `query` verb (stat only, echoing a case variant as Android does), a folder that lists as empty, a missing size, a row without text form, and a hook that makes a folder just before `createDir`.

### Stage 2: `SafSink`
Points A, B and D, and layer 1 of E, in one new file with its tests. Needs stage 1. No engine file changes except the documentation sentence and the new defaulted trait method in sink.rs.

### Stage 3: engine
`FolderSink`, the inner functions with an opener, layer 2 of E, the gate scan, and whole sessions over SAF. Needs stage 2.

### Stage 4: device self-test
A measure-only command, Android only, that runs a script over `SafSink`.
- It runs only on a tree named `adbg-synth-syncsaf`. The device guard's `pick --confirm folder` accepts `adbg-synth-*` names and one other fixed name, so no guard change is needed.
- It refuses the tree when the top level holds anything besides the sink's own names.
- It has its own guard and layout. The existing `RisuSafSelftest` command does not change.
- The script is generic enough to run in a host test over `FakeProvider`.
- Can start after stage 2.

### G. Device rows (Note 9, Android 10, invented files, leased, through the guard)
Limits for the whole run: at most 200 MB of data, 45 minutes, one targeted retry per failed row. Each row passes or fails as written.

| Row | Pass |
|---|---|
| G1 empty folder | Lists as empty; the queries answer not-found |
| G2 temp, append, cut, append, flush, publish of a pack, an index and a sync | Exact names, sizes and bytes; `tmp/` empty |
| G3 marker and key file | Exact names with no added extension; a second create answers `exists`; the first bytes are unchanged; no "(1)" name |
| G4 publish onto a taken name | `exists`; the first file is unchanged; the temp has its name back |
| G5 refused deletes | Pack, index, sync, marker, foreign temp and stray are still there; own temp and own key file are gone |
| G6 a shard folder in another letter case, made beforehand | `blocked-dir`; no second folder |
| G7 force-stop during a publish loop, 10 times | Every file under a final name is complete. Leftovers are only `tmp/<tag>-*.part` or `tmp/<final name>` |
| G8 grant released | `root-missing`; nothing changed |
| G9 times: list with 256 shards, publish of a 32 MB pack, 4 KiB reads | Recorded, no limit |
| G10 diagnostic: open a folder's descriptor | Recorded only |

It also proves that the Android Rust compiles.
It cannot show: a folder that cannot be read, a real sync app, Android 11 or later, an SD card, a power cut, a large library, or the session commands on a phone.

### H. Evidence that the desktop is unchanged
These files pass without edits: `tests_sink`, `tests_session`, `tests_slots`, `tests_push`, `tests_pull`, `tests_view`, `tests_check`, `tests_clean`, `tests_base`, `tests_vectors` and `gc/tests_*`. They cover:
- the desktop publish and race rows, own-temp cleanup, the marker and key rows;
- every delete of the sweep and the clean-up, through the enum.

For workspaces, `tests_write`, `tests_plugin`, `tests_read` and `tests_folder_write` in saf_tree pass without edits.

## Expected files
All under `src-tauri/src/`.

| Stage | Changed | New |
|---|---|---|
| 1 | `saf_tree/wire.rs`, `plugin.rs`, `tree_write.rs`, `fake_provider.rs`, `mod.rs` | `saf_tree/tests_strict.rs` |
| 2 | `sync_folder/sink.rs` (doc sentence, one defaulted method), `mod.rs` | `sync_folder/sink_saf.rs`, `tests_sink_saf.rs` |
| 3 | `sync_folder/session.rs`, `slots.rs`, `push.rs`, `gc.rs`, `clean.rs`, `mod.rs` | `sync_folder/folder_sink.rs`, `tests_folder_sink.rs` |
| 4 | `lib.rs` (one measure-only registration), `sync_folder/mod.rs` | `sync_folder/selftest_saf.rs` |

`pull.rs`, `record.rs`, `view.rs`, `pack.rs`, `base.rs`, every Kotlin file and every page file stay unchanged.

## Invariants and compatibility
1. Desktop and phone read and write the same folder. File names, bytes and folder layout do not change (MC-350).
2. A final name in `packs/` or `snapshots/` never shows an unfinished file.
3. No existing file is ever replaced or deleted by a create or a publish.
4. The phone removes only files that carry its own tag, and key files.
5. An answer that cannot be proven is an error, never "empty" or "absent", except for the named gap in A.
6. Workspace folders for assistants behave as before.
7. No command works on Android that did not work before. The measure build's self-test is the only addition.
8. PCs with today's public builds handle anything a killed phone leaves behind.

## Acceptance scenarios
- S1. A new empty folder is accepted and can be set up; a folder whose listing fails silently is not.
- S2. A pack, an index and a sync are published with exact bytes; a taken name is refused and unchanged.
- S3. A lost reply never produces a second file and never reports a false success.
- S4. Two devices that create the same shard, or set up the folder at the same time, end as on desktop.
- S5. A phone session cannot remove a pack, an index, a sync, the marker, a foreign temp or a stray, through any engine path.
- S6. After a password change on a phone, the old key file is gone (MC-17320).
- S7. A push, a pull view and a recovery run over SAF through a real session.
- S8. Every sync folder command still answers `folder-unsupported` on a phone.
- S9. The desktop behaves as before.
- S10. The sink works on the real Android provider (rows G1 to G8).

## Required tests
None is a regression reproducer: the sink does not exist on base `3fc3b7c04`, and a missing symbol does not count as a failing test. Two classes are used:
- **Diagnostic (new rule)**: no pre-fix run is possible. The proof that it tests something is its mutant below. All are DESIGNED, NOT DEMONSTRATED.
- **Guard**: a compatibility guard; it may pass before and after.

"fd" marks tests that need a file descriptor. They are `#[cfg(unix)]`, so they run in the Linux job only. The fixture is always the real `AndroidTreeIo` over `FakeProvider`, with names and bytes made by the real writers (`put_file`, `PackWriter`, `init_commit`).

| Id | Scenario | Class | Test | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|---|
| T1 | S1 | Diagnostic | Strict listing: missing size kept as unknown; a row without text form reported as skipped; `TreeIo::list` on the same tree answers as before | none | missing-size and no-text rows |
| T2 | S1 | Diagnostic | Query by id: row, not-found, revoked grant, timeout, each distinct | none | scripted `query` |
| T3 | S2 | Diagnostic, fd | Create in "rw", write 10, cut to 4, write 3: file is exactly 7 bytes with no hole | none | |
| T4 | S9 | Guard | Existing `tests_write`, `tests_plugin`, `tests_read`, `tests_folder_write` unedited | passes before and after | existing |
| T5 | S1 | Diagnostic | Empty root with nothing in it lists as empty; no mutating call | none | new folder |
| T6 | S1 | Diagnostic | Root that lists as empty while one known name exists: `Io`, once for each of the five names | none | folder made by the real init |
| T7 | S1 | Diagnostic | Root lists as empty and a query fails: `Io`; grant gone: `RootMissing` | none | |
| T8 | S1 | Diagnostic | Empty shard whose own row is there: empty. Row gone, or "not found" after the parent listed it: `Io` | none | |
| T9 | S1 | Diagnostic | File without a size: `Io` in `packs/xx`, and for the marker; ignored for a foreign top-level file. A no-text name does not stop the listing | none | |
| T10 | S1 | Diagnostic, fd | `read_range`: open answers not-found while the row exists gives `Io`; truly absent gives `NotFound`; past the end gives `PastEof`; a folder gives `NotFile` | none | |
| T11 | S9 | Diagnostic | The same tree through SAF and through the desktop sink gives equal `Listing`s, with strays, marker copies, a blocked folder and a wrong shard | none | one tree in both |
| T12 | S4 | Diagnostic | `ensure_dir`: exact folder; file in the way; case variant with no create call; another device makes the folder in between; lost reply after it was made | none | `Fold::Ascii`, `createDir` hook |
| T13 | S2 | Diagnostic | A removed shard folder fails one publish and the next one makes it again | none | |
| T14 | S2 | Diagnostic, fd | `put_file` of pack, index and sync: exact names and bytes, `tmp/` empty, `via Plain`, `flushed` false, and call order rename then move | none | |
| T15 | S2 | Diagnostic, fd | Taken target: `Exists`, old bytes unchanged, temp back under its own name, own-temp cleanup then removes it | none | |
| T16 | S3 | Diagnostic, fd | Move reply lost: applied gives success with one file; not applied gives `Io`; a target of another length gives `Io`; no delete call in any case | none | timeout with and without apply |
| T17 | S3 | Diagnostic, fd | Rename reply lost, both ways; then the provider picks another name and the undo is lost: `Io` | none | |
| T18 | S2 | Diagnostic, fd | Stopped between rename and move: leftover only in `tmp/`; `classify` calls it a stray; the desktop clean-up offers it once due and does not list it as held | none | leftover made by the real publish, folder read by a desktop session |
| T19 | S4 | Diagnostic, fd | `create_exclusive`: second create `Exists` with first bytes unchanged and no "(1)" file; name changed with no rival gives `Io`; failed write leaves no file; unproven removal gives `Io` | none | `ReturnId`, write failure |
| T20 | S4 | Diagnostic, fd | Set-up race over SAF: the loser joins and its key file is gone (MC-14740) | none | real `init_begin`, `init_commit` |
| T21 | S5 | Diagnostic | Every kind of name through `delete_if_size`: only own temp and key file reach the provider; every stray and every set-aside is refused with no call | none | full folder |
| T22 | S5 | Diagnostic | An accepted delete with another size leaves the file (`SizeChanged`); unknown size gives `Io`; a missing file gives `Absent` | none | |
| T23 | S9 | Diagnostic | `FolderSink` answers as its inner sink for every trait method, the defaulted ones included; a temp from the other variant gives `Io` | none | both variants |
| T24 | S7 | Diagnostic, fd | Through a real session over SAF: set up, open, push, verify, close, open, view; the same folder copied to disk opens in a desktop session with the same view | none | real writers |
| T25 | S7 | Diagnostic, fd | Recovery over SAF removes own temps and leaves foreign ones | none | |
| T26 | S5 | Diagnostic, fd | Sweep after a verified push over SAF, with an old pack, an old sync and a foreign temp all due: stop `phone`, no list, move or delete call | none | the ages a desktop session wrote |
| T27 | S5 | Diagnostic, fd | Clean-up over SAF: the list answers; apply with the listed items gives stop `phone` and no mutating call | none | as T26, with a damaged index |
| T28 | S6 | Diagnostic, fd | `slots_prune` over SAF after a new key file: the old one is gone, the new one and a foreign one stay | none | keys from the test key builder |
| T29 | S8 | Guard | Source scan: every `#[tauri::command]` in sync_folder reaches its platform gate before it uses the sink or the record; the count matches lib.rs | passes before and after | source text |
| T30 | S8 | Diagnostic | Source scan: `FolderSink::Saf` is built only in test files; the shared opener builds `Desktop` | none | source text |
| T31 | S9 | Guard | All desktop files named in H, unedited | passes before and after | existing |
| T32 | S10 | Diagnostic, fd | The device script passes over `FakeProvider`, and refuses a tree with another name or with a foreign file | none | |

## Mutants to kill

| Id | Breaks | Must fail |
|---|---|---|
| M1 | Missing size read as 0 in the strict listing | T1, T9 |
| M2 | Empty root believed without the queries | T6 |
| M3 | One of the five names left out of the queries | T6 |
| M4 | A failed query counted as "not found" | T7 |
| M5 | Own row of an empty sub folder not asked for | T8 |
| M6 | "Not found" for a listed sub folder read as empty | T8 |
| M7 | A no-text row stops the listing | T9 |
| M8 | `read_range` passes on "not found" unconfirmed | T10 |
| M9 | Case variant not noticed in `ensure_dir` | T12 |
| M10 | No second look after a failed `createDir` | T12 |
| M11 | A failed publish does not forget the folder | T13 |
| M12 | Cut without moving the write position | T3 |
| M13 | Move first, then rename | T14, T18 |
| M14 | `flushed: true` on a SAF publish | T14 |
| M15 | No rename back after a taken name | T15 |
| M16 | Lost move reply always counts as success | T16 |
| M17 | Lost move reply always counts as failure | T16 |
| M18 | Length not compared when settling | T16 |
| M19 | Another name from the provider accepted by `create_exclusive` | T19 |
| M20 | `Exists` answered without a rival in the listing | T19 |
| M21 | Own file kept after a failed write | T19 |
| M22 | Packs allowed in `delete_if_size`; the same for index, sync, marker and foreign temp, one mutant each | T21 |
| M23 | Strays allowed; set-aside allowed | T21 |
| M24 | Key files refused | T20, T28 |
| M25 | Size not compared before a delete | T22 |
| M26 | `FolderSink` does not pass on the "left to the PCs" method | T23, T26 |
| M27 | Stop removed from `run_sweep` | T26 (list calls are made) |
| M28 | Stop removed from `run_apply` | T27 (stop code missing) |
| M29 | `sync_dir` answers an error | T24 |
| M30 | One command loses its gate | T29 |
| M31 | The shared opener can build `Saf` | T30 |

## Risks and trade-offs
Known limitations, with no mechanism, test or mutant:
- **Kill in the publish window.** `tmp/<final name>` stays, up to one pack in size. The phone cannot tell it from another phone's running publish, so it leaves it. A PC's clean-up offers it. With phones only it stays, as old packs do (MC-17280).
- **Provider race.** Android's move checks and then renames. Pack and sync names are random, so a clash needs the same name in the same moment.
- **Lost reply while creating the marker.** `init_commit` removes its own key file and reports an error, although the marker may exist. The new folder then has a marker and no key file; empty it and set it up again. No data was in it.
- **A sub folder that exists but cannot be opened** looks empty (table in A).
- **Stray empty folders** such as `packs/ab (1)` may stay.
- **Power cut.** Names may be missing although a publish succeeded. The existing pending-push and head checks handle that, as with desktop's weak flush.
- **Android 11 and later** are read from source only. If one adds an extension to the marker's name, set-up answers an error and a folder set up on a PC still works.
- **Speed.** Each publish lists `tmp/` and its shard. G9 gives the number stage 2 needs.

Trade-offs:
- The enum adds one small file of plain delegation; in return CI tests the Android path.
- Key files are allowed in the sink by kind, not by reason. The rules for which key may go stay in `slots_prune`, where they are tested today.
- Refusing `set_aside` breaks the trait's promise for this sink. It has no caller on a phone, and building it would be unused code.

## Premises

| Premise | Source | Status |
|---|---|---|
| Android lists an unreadable folder as empty, all or nothing | AOSP fsp.java `queryChildDocuments` | REOPENED |
| A query by id is a stat and fails for a missing file | fsp.java, esp.java `getFileForDocId` | REOPENED |
| Create checks existence without listing and never replaces | fsp.java `createDocument` | REOPENED |
| Move and rename check, then rename | fsp.java | REOPENED |
| The provider sets no loading or error extras | fsp.java `DirectoryCursor` | REOPENED |
| Kotlin already has `query`; Rust has its argument and reply helpers | SafTreePlugin.kt, SafTreeOps.kt, wire.rs | REOPENED |
| A no-text row is a name or id with no valid text | wire.rs `decode_row_value` | REOPENED |
| A tagged temp in `snapshots/` is held forever; a stray in `tmp/` is offered when due | clean.rs `names_absent_root`, `offer` | REOPENED |
| `set_aside` has one engine caller | clean.rs `move_aside` | REOPENED |
| `publish_root` fails the push when `sync_dir` fails | push.rs | REOPENED |
| All 53 commands reach the platform gate; three key commands check their arguments first | every command body in sync_folder | REOPENED |
| An unknown stop code is quiet or shows the general error text on the page | texts.ts `sweepLine`, `cleanStopText` | REOPENED |
| Existing tests never name the session's sink type | tests_*.rs search; to be confirmed by `cargo check --all-targets` | REOPENED, not compiled |
| Guard accepts `adbg-synth-*` folders in the picker | adbg.mjs `SAF_FOLDER_OK` | REOPENED |
| Phone times (300 folders 0.8 to 1.2 s, 4 KiB read 1.7 ms) | SIZING section 2 | INHERITED FROM SIZING |
| CI runs the Rust tests on Linux only and never compiles for Android | rust-check.yml | REOPENED |
| The Note 9's Android 10 behaves like the AOSP source read | rows G1 to G6 | ASSUMED until the device run |

## Open items
No product question is open. For the orchestrator:
1. **Tests on this PC.** The fd tests do not run on Windows. Stages 2 and 3 and their mutants need a Linux run, either WSL or the PR's Linux job. Recommended: WSL if it has the toolchain; otherwise push the branch early and run the mutants there.
2. **Newer Android.** An emulator run of G1 to G8 on a recent Android would settle the marker's name there. Recommended: do it in #3096, before anything is visible, not in this stage.
3. **SIZING section 8** says a repair still moves damaged files on a phone. The packet corrects this. Recommended: correct the sentence in this PR's stage handoff.

Decisions proposed for the record:
- "A phone does not run the clean-up's apply; its list stays readable." Kind: product ruling already covered by MC-17280; no new entry needed.
- "The page's text for the stop `phone` comes with the first visible stage." Kind: scope cut, follow-up #3096.

Artifacts: this file only. Nothing in the repository was changed, and no build or test was run.

## Implementation checklist after Gate 1

Gate 1 round 1: `S1-gate1-r1.md`, EDITORIAL, no substantive finding. This section overrides the text above it.

1. (E1) The queries by id narrow the doubt about an empty root, they do not end it: `exists()` is also false when a stat fails. Comments and records say "narrows". Before `read_range` answers `NotFound`, it also asks for the root's own row; a root that does not answer gives `Io` or `RootMissing`.
2. (E2) "All or nothing per folder" is an assumption, not proven by the source read. A listing could be short, or report size 0 for a file that vanished. Consequence as in the gap table; known limitation.
3. (E3) The gap table also covers: verify after a push (the phone's own good sync is recorded as failed and the next Sync replaces it), recover (a landed push counts as absent, its packs are carried on), Check and repair (uploads again). The cause includes the provider failing to open one folder.
4. (E4) `create_exclusive`: a create whose reply was lost, malformed or without text answers `Io`, whatever a listing shows. `Exists` is answered only after a definite other name and a listed rival. T19 gets the row "create reply lost, file made: `Io`, never `Exists`"; mutant M32 answers `Exists` there.
5. (E5) `FakeProvider` additions, all in stage 1: `persisted` and `rootInfo` follow scripted failures and a "grant gone" switch; the root's own row can be missing or no folder; a descriptor that refuses writes; a move that refuses a taken name with `uncertain`; a hook between the listing before a move and the move. New rows: the root's own row fails after five times "not found" gives `Io` (T7; mutant M33 skips that question); a rival appears after the check, `uncertain`, source in place: `Io`, both files unchanged (T15). T16's row "another length" changes the file in `tmp/` between `sync_all` and `publish` and applies the move with its reply lost.
6. (E6) A rename whose reply was lost: one look at `tmp/`. The final name there with the tracked length and the temp name gone means that the rename happened, and `publish` goes on to the move; anything else is `Io` (T17). A call that timed out can still land later; a sync can then appear after a reported failure. Known limitation.
7. (E7) Departures from the issue text: a name without a text form is skipped (MC-17321); a missing size on a foreign top-level file is ignored; a sub folder that cannot be opened can look empty (known limitation).
8. Also taken: `append` and `sync_all` answer `io` after a failed write until a cut (row in T14, mutant M34); `create_temp` forgets the remembered `tmp` folder when it fails (T13).
9. Kept: the rename back after a failed move.
10. Tests on Windows: `FakeProvider` gets an opt-in constructor that hands out real files on every platform. On Windows a test-only table maps the reply's number to a `File`, and `adopt_fd` and `read_at` have a `cfg(all(test, windows))` branch for it. Numbers the table does not hold stay malformed, so the existing tests keep their answers. The "fd" tests use it and carry no `cfg(unix)`.
11. The stop code `phone` gets its text and its place in the TypeScript types in #3096.
