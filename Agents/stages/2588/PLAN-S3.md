STATUS: PLAN READY

# #3107 plan, revision 4: how a phone reaches the sync folder (base 4588b40e3)

This file replaces plan-r3.md after the second Gate 1 reject in g1-r2.md. **The pieces work:** the source shows no obstacle to `obj_open`, `obj_write` and `obj_close` on a phone. Labels: REOPENED = read in the source at the base, for r2, r3 or this revision. NEW = opened for r3. NEW IN R4 = opened for this revision. R1 = read by the r1 designer, not reopened since. INHERITED = from the packet, docs.md or stage reports. I ran no build and no test. Every reproducer below is DESIGNED, NOT DEMONSTRATED.

## Summary
- **Record:** the same four fields as today with `kind: "saf"`. On Android the file lies in the no-backup directory, so it does not travel to a new phone. Users keep the backup and transfer they have.
- **Grant:** a second row type `"use":"sync"` in the existing grant store, written before the record. After every crash point either the old or the new folder works. Choosing the same folder again replaces its row in place.
- **Assistant folders:** an overlap is refused in both directions (MC-17360). The skip that PCs have is #3110.
- **Lost access:** one short message for all causes, with the way out for the same folder and for a different one (MC-17361).
- **Password change:** a phone keeps the old key file. A later opening with the new password deletes it (MC-17362).
- **Bytes from the page:** 27 of the 50 commands take bytes from the page. Android's bridge never delivers them raw, so today Rust would refuse every one. The plan adds the text form that `folder_write` already uses on phones.
- **New in this revision: large objects go in pieces.** On a phone no call carries more than 8 MiB of object bytes. A larger object goes through the existing `obj_open`, `obj_write` and `obj_close`. A PC sends what it sends today. Text form and pieces are a stage of their own (stage T).
- **Gates:** 50 commands open, 3 stay closed, 1 stays a measurement command. They open in the last stage.
- **Users see nothing.** Only a measurement build shows a working row on a phone.
- **Size:** one PR in 4 stages, about 710 lines of code and 1,410 of tests. If it must be split, split before stage 3.

**Found for this revision, beyond Gate 1's findings**
1. An answer from Rust to `obj_open` or `obj_write` that is not empty is already the whole result of the object. The page must then send no further piece and no close, or it gets `order` and the Sync stops. T47 and M40 hold this.
2. A phone does not tell the app how much space the sync folder has, so the question about low space never comes up there. A full phone ends the upload with today's write error, and the next Sync goes on. Known limitation.
3. While one large attachment is sent, progress and Cancel stand still, about half a minute to a minute for 300 MB. Known limitation.
4. No existing tool makes chat pictures or attachments, so N8 as planned had no data. See "Made-up data".

**Found for r3**
1. The bytes from the page, as above.
2. A measurement build with its own package name (`risuMeasurePackage=1`) cannot run on the emulator: the guard starts only the normal package there. r2's E1 would have failed. No row uses that package any more.
3. `device-prep.ps1` exempts the app from Android's battery saving. With it, N8 would measure the wrong thing.

**Found while checking r1**
1. The folder picker cannot be confirmed on the emulator: the guard refuses `pick --confirm folder` there (exit 97). r1's emulator rows would have failed. E1 now has a person press the picker (Device rows).
2. The "not flushed" answer of a publish cannot decide who keeps the old key file: a PC gives it too when its folder flush fails. The phone case therefore needs its own flag.
3. r1 left `refuse.rs` alone. Following MC-13055 on phones needs a small change there.

## Requirements and scope
In scope: the 13 handoff points and MC-17360 to MC-17364. Also the bytes from the page, a necessary technical step (MC-091): without it nothing else here works. Out of scope: the visible row, general "this PC" wording and the test with a real sync app (#3097); the overlap as on PCs (#3110); any change to the folder format or to PC behavior. Never on phones: the clean-up (MC-17280), "Save the list of deletes" (MC-17363) and a whole card or drive as the sync folder (MC-17364).

## Approach and stages

### The 13 points in short
| # | Point | Decision |
|---|---|---|
| 1 | Record | `kind:"saf"`, `canon:"saf:<key>"`, label from the record; file in the no-backup directory |
| 2 | Grant | Store row with `use:"sync"`; new functions in `Authority` |
| 3 | Fence | None. Refusal at both picks (MC-17360) |
| 4 | Opener | `open_bound` stays the PC opener; a new `open_bound_in(app, …)` picks the variant |
| 5 | Gates | Table below; opened in stage 3 |
| 6 | Lost access | New code `access-lost`, only from a phone folder |
| 7 | Reload | Android registers `on_page_load`, main window, `Started` |
| 8 | Backup | No rule and no manifest attribute; only the record's location |
| 9 | Interrupted runs | Measure first; one prepared 4-line change with a stated threshold |
| 10 | Texts | See "Texts" |
| 11 | Key vault | Device rows N2 and N3 |
| 12 | Android 11+ | Emulator row E1, picker pressed by a person |
| 13 | Three stage-1 tests | T19 to T21 |
| new | Bytes from the page | Text form on Android, large objects in pieces, see "Bytes from the page" |

### The record (final from the next release on)
```
{"v":1,
 "root":{"kind":"saf","canon":"saf:<32 lowercase hex>","label":"RisuSync","at":1767000000000},
 "deviceTag":"0123abcd",
 "folders":{"<26-char folder id>":{"name":"My phone"}}}
```
- **Location on Android:** `<noBackupFilesDir>/.sync-folder.json`, next to the grant store, whose directory `store::store_path` already validates. PCs keep `<app_local_data>/.sync-folder.json`.
- **The location is a pure function** that host tests call: `record::phone_record_path(reported, app_local_data)` takes the directory that Android reported and answers the record's path. It shares the checks of `store_path`, which is split into "check the directory" and "add the file name" and keeps its signature.
  - `build_authority` calls it next to `store_path` and keeps the result in `Built`. That code runs on the host over the fake provider, so a test sees where the real file lands (T37).
  - `record_path(app)` is the one place that chooses between phone and PC. A source scan keeps every other caller away from the app data directory (T38).
- `canon` is the grant store's own frozen key (`derive_key`). The folder's path is not in the record, as with workspaces.
- Decoding: `root` still has exactly 4 members. For `saf`, `canon` must pass `key_of_canon`. Otherwise the record is unparsable: the page shows "can't be read" and offers Forget.
- `status` for `saf`: label from the record, `driveRoot` false, no call to the folder. The PC branch is unchanged.

| Reader | What it does with a `saf` record |
|---|---|
| 0.1.6 on Android | Never opens the file: every sync command is gated, and it knows no record in that directory |
| 0.1.6 on a PC (only a hand-copied file) | Shown as "newer"; the bytes stay |
| This build on a PC (hand-copied) | Status shows the label; opening is refused with `io`; Forget and choosing again work |
| This build, existing PC record | Unchanged |

### The grant store
`<noBackupFilesDir>/.folder-roots.saf.json`, format v1, unchanged. New row:
```
{"key":"<32 hex>","use":"sync","authority":"com.android.externalstorage.documents","treeDocId":"primary:RisuSync","at":1767000000000}
```
0.1.6 reads such a row, keeps it through every write, never offers it as a workspace, does not release its grant and refuses an overlapping workspace pick. Its one gap is "forget all" over an unreadable store, which drops every grant. That needs a downgrade plus a damaged file: known limitation.

**New functions in `Authority`** (the authority lock is held throughout; the record lock is taken inside it, never the other way round):

**Before the picker opens**, the phone pick answers `busy` if a Sync is running, as the PC pick does, and `io` if the store is unreadable.

`pick_sync(commit)`, after the picker has answered:
1. Read the rows again.
2. `check_sync_pick` over the rows without the `sync` ones (see "Which folders a phone accepts").
3. Take the grant, unless this very tree already has a `sync` row and a held grant.
4. Write the store. A `sync` row with the **same key** is replaced in place: it gets the new spelling. Without one, the new row is added beside the old one.
5. `commit`: `SyncState::pick_root` writes the record.
6. Remove the `sync` rows with another key, if there are any, and release grants that no row names.

**Steps 2 to 4 are shared with `Authority::pick`.** Its find-or-update step already updates a row in place. It moves into one private function that takes the `use`. This matters because the store refuses two rows with the same `use` and key: the whole file becomes unreadable, and all workspace folders are lost with it.

**When a step fails**
- Step 4: the old store stays, and a grant that this pick took is released (as today).
- Step 5: the `sync` rows are written back as they were before the pick. An added row goes, and a replaced row gets its old spelling back. After that, this pick's tree and grant are released only if no row names them.
- The write-back fails too: nothing is released. A replaced row then names the new spelling and its grant is held, so the folder still opens. An added row is a spare row (below).

`forget_sync(commit)`: the record first (`SyncState::forget`; `busy` during a run changes nothing), then every `sync` row and its unnamed grants. The answer is the record's. It needs no grant and no reachable folder, so it works after access was lost. Rows that cannot be removed now are a spare row (below), not an error.

`forget_all_keeping(key)`: `forget_all()` with the key of the bound sync folder. `forget_all()` stays as it is and calls it without a key, so existing tests need no edit. `plugin::forget_all` keeps its signature and reads the key from the record, so the folder command does not change.

`tree_of_key(key)`: goes through the persisted grants and answers the tree whose `derive_key` equals the key and that has read and write. The opener and "forget all" use it, so the opener works while the store is unreadable.

| Stopped between | On disk | What happens |
|---|---|---|
| Grant taken, row not written | A grant without a row | Released by the sweep of the next start (exists today) |
| Row written, record not | New row and old row, old record | The old folder still works. The spare row goes at the next pick or forget |
| Record written, old row not removed | New record, both rows | The new folder works. The old row goes at the next pick or forget |
| Same folder: row replaced, record not written | The row with the new spelling, the old record, both grants | The key is the same, so the folder works. The next start releases the old spelling |
| Forget: record cleared, row left | A row without a record | No folder is bound; the row goes at the next pick or forget |

A spare row blocks one folder for workspaces until then. That needs a kill inside a few milliseconds: known limitation, no repair code.

| Case | Result |
|---|---|
| App start (sweep) | Looks at rows of every use, so it keeps both grants. No change |
| Workspace forget, keep-list, "forget all" over a readable store | Touch only `folder` rows. No change |
| "Forget all", unreadable store | New: if `tree_of_key` finds a grant for the bound record, the new store holds that one row and the grant stays. If the grants cannot be read, it answers the error and writes nothing. Otherwise as today |
| Failed store write | The old store stays, and no grant that was there before is released |
| Same folder chosen after access was lost, or in another letter case | Same key: the row is replaced in place and the grant is taken for the new spelling. The old spelling is released after the record is written. The store holds one `sync` row. Tag and folder entry stay |

### Which folders a phone accepts
| Chosen | Sync pick on a phone | Workspace pick |
|---|---|---|
| Overlaps a workspace folder (equal, inside, around) | Refused, `overlap` | `overlap`, as today |
| Overlaps the sync folder | Not a case: choosing again replaces it | Refused, `sync-folder` (existing code) |
| `.ssh`, `.gnupg`, `.aws`, `.git`, `.docker` and the rest of the floor list | **Accepted** (MC-13055) | Refused, as today |
| Cloud, another provider or a picker shortcut such as Downloads | Refused, new code `pick-place` | As today |
| The whole phone storage, a whole card or a whole drive | **Refused for good** (MC-17364), `pick-place` | As today (`drive-root`) |
| The app's own folders | `app-data` | As today |
| Anything else that cannot be used | `unusable` | As today |

- **Overlap:** no fence is built. The tools can never hold a grant that reaches the sync folder, because both picks refuse. `android_fence()` stays `Open`; only its comment changes, to state this and name #3110. The left-out part is about **240 lines: 90 of code and 150 of tests** (#3110 states the same 240). The authority tells `overlap` from `sync-folder` by checking a second time without the `sync` rows.
- **`.ssh` and the like:** `check_pick` keeps its signature and its floor check for workspaces. Both picks share an inner function, and the new `check_sync_pick` leaves the floor check out. PCs run no floor check for the sync folder either.
  - Nothing below the pick refuses such a folder. The key (`derive_key`), the opener, `AndroidTreeIo` and `SafSink` know no floor list, and neither do the Kotlin files of the plugin. `read_floor` serves the assistant tools only.
  - Not verified: whether Android's picker lists folders whose name starts with a dot. If it hides them, that is Android's choice, and the app adds no refusal.
- **How the page knows `pick-place`:** the phone pick has its own error type `PhonePickCode` (`overlap`, `pick-place` or a `SyncCode`), as `SetNameCode` has for names. The 8 pinned `SyncCode` values and the table that is compared with them stay as they are.

### Password change on a phone (MC-17362)
Today `rewrap` in `syncKeys.ts` writes the new key file, reads it back and prunes at once. `unlock` prunes again after an opening (`pruneAfterOpen`).

**Who decides:** Rust says that this is a phone; the page decides when to ask for the delete, as today. `slots_list` gets one optional member `keepsOldSlots: true`, taken from the sink's existing `leaves_old_files_to_pcs()`. A PC's reply does not contain the member, so it stays the same byte for byte. Which key files may go stays Rust's rule in `slots_prune`, unchanged.

1. **The change:** with the flag, `rewrap` never asks for the delete and answers `kept`.
2. **An opening:** with the flag, `pruneAfterOpen` skips while the opened key file is less than **2 minutes** old by its own `created` time. Later openings delete as today.

Rule 2 answers the opening right after the change. Without it, change, then Sync within seconds, then a power cut would again leave no key file. The time stands in the key file itself, so the rule also holds after a restart of the app and needs no new state. Two minutes are far more than the seconds up to about one minute in which Linux file systems normally write new names (general knowledge, not measured). It is derived from the ruling's reason: the only effect is that an opening in the first 2 minutes does not count yet.

| Case | Result |
|---|---|
| Changed twice within 2 minutes | Three key files; nothing is deleted. One later opening with the newest password deletes both old ones: it replaces the second and is newer than the first |
| Changed again after more than 2 minutes | The change first opens the folder with the second password, which deletes the first file. The second file stays beside the third. At each moment one file is older than 2 minutes |
| Opened with the old password | Works. Deletes nothing, because another key file names it as replaced (exists today) |
| A PC opens with the new password in between | It deletes the old file at once, as today. The new file is then on the PC as well, so one power cut cannot take both |
| A PC opens with the old password in between | Deletes nothing once the new file has arrived. Before that it sees only the old one |
| A PC changes the password before the phone's change has arrived | Two new files; the later one wins at the next opening. As between two PCs today |
| `mayDelete`, `keep-named`, newest key file, at most 8 tried | Unchanged; an extra older file never changes which one is newest |
| The phone's clock is wrong, so `created` lies in the future | The next opening deletes, as the ruling says; the 2 minutes do not apply. Known limitation |

**Rejected:** a memory of the last change in Rust (lost at a restart); a rule on `flushed: false` (changes PCs); a rule in `slots_prune` alone (a slow folder could still delete during the change).

**Text:** "Password changed. Use the new password on every PC." would now be wrong on a phone, because the old one still works. `kept` has its own text (see "Texts").

### Lost access (MC-17361)
- `AccessLost` is answered only when the opener says `RootMissing` **and** the canon starts with `saf:`. A missing folder on a PC stays `io`.
- Removed access, a deleted or moved folder, and a memory card that is out look alike to the app, so one text covers them. The record is not changed. When the card is back, the next Sync opens the folder without a new choice.
- **One wording for every press.** It says "try again", not "sync again", because it also appears after a Check, a password change and during set-up. The existing test that forbids "sync again" there passes unedited. I ran its expression over the new draft: no match.
- The message carries the existing action `choose-folder`. Choosing the same folder takes the grant again; tag, folder entry and unfinished upload stay.
- Choosing a different folder still ends in the late refusal, as ruled. That message already offers Forget.
- **Forget can be reached in this state** (REOPENED). `status` answers `bound` from the record alone, so the row keeps "More", and "Forget this folder" is in it. While set-up is unfinished, the button stands directly in the row. `forget()` on the page reads no status, and `forget_sync` needs no folder.
- Access lost in the middle of a run stays `io`; the next press shows this text.

### Reload, backup, interrupted runs
- **Reload:** the page's restart after a take-over keeps the process alive. Without the reload hook the run lock would stay and every later Sync would say "busy".
- **Manifest and backup rules: no change.** Android leaves the no-backup directory out of cloud backup and device transfer (docs.md 2). Rejected: an exclude rule, which needs two rule files and takes only literal paths (docs.md 5, 7).
- **What still travels, on purpose:** `sync-base-<folderId>.json`, its table files, the stage and the list of deletes. They describe the app data that travels with them, and the base file holds no device tag. Without the base, the new phone would ask more questions.
- **New phone, or a reinstall:** "no sync folder". The user chooses the folder, gets a new tag, joins with the password and continues from the base. An unfinished upload is judged by `run_recover_at`, as after a kill.
- **Flush:** `sync_files` flushes one file after another on Android. Nothing reports the time of the flush alone, so N5 times the whole Sync. If that takes more than **60 s for 2,000 files**, `RealOps::sync_files` gets an Android branch that calls the existing `writeback::sync_concurrently`, and N5 runs once more. The branch stays only if the whole Sync gets at least a quarter shorter. Each file keeps its own checked flush.
- **Long run in the background:** no change now. Row N8 measures it and names the result that leads to a question.
  - A standstill is likely. The code says that a page which Android freezes gets no timer and no byte answer of 1 KiB or more (`tauriByteTransport.ts`, `lib.rs`). A Sync uses such answers. Nothing is lost; it goes on when the app is back in front.

### Bytes from the page (stage T)
**The defect:** Tauri sends every call on Android as JSON text; its source says that raw bodies are not supported there. The 27 sync commands with a byte body read it through `asset_batch::raw_body`, which refuses everything but raw bytes. `session_open` is one of them, so every Sync would end at its first step.

**The fix** is the form that `folder_write` already uses on phones: `{ bodyBase64: "…" }`.
- **Rust:** one helper `sync_body(body, text_allowed)` in `sync_folder/mod.rs` replaces the 7 places that call `raw_body`. Raw bytes pass as today. The text form passes only on Android and only as an object with exactly that field. Anything else gives today's code (`bad-key-body` or `bad-request`). Each command's own size limits then apply to the decoded bytes. `decode_chunk` does not fit, because it stops at 8 MiB and a table can be larger in theory.
- **Page:** one function in `syncNative.ts` turns the bytes into the body, for `raw`, `rawVoid` and the 4 direct calls. On a PC it returns the same bytes, so nothing changes there.
- **Answers need no change.** Tauri delivers bytes to an Android page, and the app already reads files that way.
- **The two folder keys** go to Rust as text on a phone, once per Sync. The page can wipe its byte copy but not the text. It stays inside the app's own memory. Known limitation.
- **Rejected:** number arrays (about 3.6 characters per byte) and the binary stage of #1709 (faster, but much more code). If N8 or N5 shows that the text form is too slow, that is a follow-up.

#### Large objects in pieces (H1)
**The defect:** the page collects objects into one call and closes the call after 4 MiB, but it never splits an object. A 300 MB video in a chat would be one text message of 400 MB, and Android would end the app at every Sync.

**The limit:** at most `WRITE_CHUNK_BYTES` (8 MiB) of object bytes per call. It is defined once, in `tauriByteTransport.ts`, and `syncNative.ts` imports it. It is the size the app already uses for every file it writes on Android. As text, a full call is about 11.2 million characters.

**Where:** inside `putObjects` of `tauriSyncSessionNative` in `syncNative.ts`, and only when `isAndroidTransport()` is true. `syncPush.ts` and every other caller stay as they are.
1. Go through the objects in their order. Collect them for one `put_objects` as long as their bytes together stay within the limit.
2. If the next object does not fit, send what was collected first.
3. An object that is larger than the limit on its own goes as `obj_open`, then `obj_write` for each piece of at most 8 MiB, then `obj_close`.
4. If `obj_open` or an `obj_write` answers with something, that is the result of this object. Send no further piece and no close, and go on with the next object.
5. The answer is all answers in order, as if it had been one call.

| Question | Answer |
|---|---|
| Order with the open batch | The order of the objects never changes. What was collected goes out before the large object is opened, and later objects go after its close. Rust puts them into the same open pack; if the large object does not fit there, Rust closes that pack first, by the same function (`open_object`) that `put_objects` uses |
| Can another call come in between? | No. `serialNative` runs the whole `putObjects` as one step, and closing the session waits for it too. While an object is open, Rust answers `order` to every other upload call |
| Already in the folder, or too large | `obj_open` answers at once, with the same codes as `put_objects` |
| Rust hands objects back | If a pack has to be given up, one answer lists every object of that pack, the current one included. `settle` in `syncPush.ts` matches by object id, and "returned" wins over an earlier "stored". So the page sends all of them again in the next round, as today. The next round reads the attachment again |
| A piece fails | As for `put_objects`: if Rust can cut the file back, the Sync ends with today's write error. If it cannot, the pack is given up and its objects are handed back |
| The app is killed between open and close | Only an unfinished file of this phone is left in `tmp/`. It was never published and the upload record does not name it. The next Sync deletes it (`cleanup_own_temps`, existing test over a phone folder) and sends what is missing |
| Same object as a PC writes? | Yes. Rust cuts every object into its own 1 MiB steps, whatever the size of the pieces (`Sealer::write`). `s3_stream_a_streamed_object_equals_the_whole_buffer_object` compares pack and index byte for byte with fixed random values. In real use these values differ for each upload, also between two PCs |
| Wrong content | Rust checks the hash at `obj_close` and answers "mismatch", as `put_objects` does |
| Phone questions of stage 2a, held stores | No difference. Both go through the same `putObjects` and get the same result codes. An attachment that cannot be read is found before anything is sent |
| A PC | One `put_objects` call with the same bytes as today, and no `obj_*` call |

**Copies in memory**
- **Reading does not change.** The page reads an attachment in pieces of 8 MiB into one buffer and copies it once into the form it uploads. So the peak is twice the attachment, as on a PC today.
- **Sending needs less than on a PC.** A PC makes two more full copies for its one message. A phone takes a view of 8 MiB (`subarray`, no copy) and one text of 11 MB at a time.
- An attachment near the 1 GiB that the app accepts may still be too much for a phone. If the reading fails, the attachment counts as unreadable and the existing question names it. If Android ends the app, no saved data is lost. N11 tests 300 MB.
- **Prepared, only if N11 fails while reading:** read straight into the final buffer, which removes one copy. About 12 lines where the page reads an attachment for the upload. N11 then runs once more.

**All 27 bodies**
| Command | Largest realistic size | Upper bound |
|---|---|---|
| `put_objects`, `obj_write` | 8 MiB on a phone | The limit above, plus 41 bytes per object, at most 64 objects |
| `obj_open`, `session_open`, `stage_read` | 41, 64 and 62 bytes | Fixed |
| `read_objects`, `locate`, `leaf_head`, `need`, `stage_objects` | 17 KB | 512 ids per call |
| `hash_assets`, `put_assets` | 20 KB | 64 or 16 names per call, at most about 265 KB. The images themselves are read in Rust |
| `push_prepare`, `repair_end`, `pull_advance` (the table) | 70 bytes per entry: 1.4 MB for 20,000, 7 MB for 100,000 entries | 256 MiB in Rust |
| `push_verify` | 32 bytes per object: 3.2 MB for 100,000 | 128 MiB in Rust |
| `push_publish_root` | 50 KB | 4 MiB |
| `push_begin` (choice, held stores) | 25 KB | 256 ids and 64 held stores. The stores themselves go through `put_objects` |
| `pull_begin` | A few KB, plus 100 to 200 bytes for each item left out | The list of left-out items |
| `pull_committing` | 16 KB | 256 ids per list |
| `pull_add_replacing`, `pull_landed`, `held_side`, `pull_side_started`, `pull_item_failed` | Under 5 KB | One item per call |
| `pull_flush`, `pull_probe_keys` | A few 100 KB | 4 MiB per call |

**The table stays one call.** It grows with the number of entries, not with their size. 100,000 entries are about 9.3 MB as text, less than one full piece. It would need more than 2 million entries to reach the size at which Gate 1 calculated a crash.

**Order of the stages: 1, T, 2, 3.** Stage T needs nothing from stage 1 or 2. It comes before stage 2 because both change `session.rs`, and because T is small and complete in itself. One coder and one part of Gate 2 can take it alone.

### Stage 1: record, grant rows, location (every command still closed)
| File (`src-tauri/src/`) | Change | Lines |
|---|---|---|
| `saf_tree/mod.rs`, `authority.rs` | `USE_SYNC`; the shared find-or-update step; `pick_sync`, `forget_sync`, `tree_of_key`, `forget_all_keeping`; workspace pick answers `sync-folder` | 150 |
| `saf_tree/store.rs` | `store_path` split in two; the format stays | 8 |
| `saf_tree/refuse.rs` | Inner function; `check_sync_pick` without the floor check | 15 |
| `saf_tree/plugin.rs` | Async wrappers, the check for a running Sync, the record path in `Built`, "forget all" reads the bound key; `transport_of` without its `measure` condition | 62 |
| `sync_folder/record.rs` | `RootRec::saf`, decoding of `saf`, `phone_record_path`, `record_path(app)` as the one place that knows the location | 40 |
| `sync_folder/pick.rs` | Phone pick and forget bodies, status branch, `PhonePickCode` | 60 |
| `folder_fs/commands.rs` | Fence comment | 3 |
| Tests | Additions to `tests_authority.rs`, `tests_refuse.rs`, `tests_plugin.rs`, `tests_record.rs`, `tests_pick.rs` | 500 |

### Stage T: byte transport (every command still closed)
| File | Change | Lines |
|---|---|---|
| `src-tauri/src/sync_folder/mod.rs`, `session.rs`, `view.rs`, `push.rs`, `pull.rs` | `sync_body` and its 7 callers | 35 |
| `src/ts/drive/sync/syncNative.ts` | The body of the 27 calls (15); `putObjects` in pieces on Android (45) | 60 |
| Tests | New `src/ts/drive/sync/tests/syncAndroidTransport.test.ts` (T40, T44 to T48); additions to `tests_push.rs` (T41, T42) and `tests_folder_sink.rs` (T48, T49). `syncNative.test.ts` and `syncNativePull.test.ts` stay unedited as PC guards (T43) | 320 |

`syncPush.ts`, `syncSession.ts`, `pack.rs` and `envelope.rs` do not change.

### Stage 2: opener, lost access, reload (every command still closed)
| File (`src-tauri/src/` unless a `src/` path is given) | Change | Lines |
|---|---|---|
| `sync_folder/folder_sink.rs` | `open_bound_in(app, canon, tag)`: on Android `tree_of_key`, then `SafSink::open`; on a PC `open_bound`, which refuses a `saf:` canon | 35 |
| `sync_folder/session.rs` | `AccessLost`; an `open_at` that takes record path and data directory separately. `open` and `open_using` keep their signatures | 40 |
| `sync_folder/slots.rs` | `AccessLost`; `with_bound_sink` uses the new path and opener; `keepsOldSlots` in `SlotsReply`, left out when false | 25 |
| `lib.rs` | Android: `.on_page_load` calls `session::revoke_on_reload` | 10 |
| Tests | Additions to `tests_folder_sink.rs` (with the one named test rewritten), `tests_session.rs`, `tests_slots.rs`, `tests_sink_saf.rs` | 305 |

### Stage 3: gates, page, texts
| File | Change | Lines |
|---|---|---|
| `sync_folder/mod.rs` and 8 command files | One shared `phone_gate()` (PC or Android) replaces the body of the local gate helpers. `clean.rs` and `removed.rs` keep the PC gate; `removed.rs` today borrows `gate` from `pick.rs` and needs its own | 30 |
| `sync_folder/pick.rs` | `sync_folder_pick` and `sync_folder_forget` take the phone path; no host name on Android, so set-up shows an empty name field | 20 |
| `syncKeys.ts`, `syncNative.ts` | The two password rules; optional `keepsOldSlots`; `kept` in `PruneOutcome` | 16 |
| `DataSyncFolderRow.svelte` | The row works on a phone in a measurement build; "Clean up" and "Save the list of deletes" are not shown there | 12 |
| `syncPush.ts`, `syncPull.ts`, `syncRun.ts`, `texts.ts`, `flow.svelte.ts` | `access-lost`, `overlap`, `pick-place`, `phone`, `kept`. `syncRun.ts` needs one line in each of `PUSH_STOPS` and `PULL_STOPS` (both `unchanged`), or it does not compile | 45 |
| `src/lang/*.ts` | 4 new texts, 1 changed text, 8 languages | 40 |
| `durable_write.rs` | Only if N5 is over its threshold | 4 |
| Tests | Gate table, password, page | 285 |

- **`phone` without touching the shared vectors:** `SweepReply.stop` becomes `SweepStop | 'phone' | null`. The `SweepStop` union is compared with a vector file and stays. `sweepLine` shows nothing for `phone`.
- **`overlap`, `pick-place` and `access-lost`** get a small table of their own that `failed()` reads first, for every kind of press. `FOLDER_TEXTS` stays unchanged.
- **Row condition:** `isDesktopTransport() || (import.meta.env.VITE_RISU_MEASURE === '1' && isAndroidTransport())`. `MEASURE` from `measureFlag.ts` does not fit: it is also true in development and in vitest, where the existing row test mocks only `isDesktopTransport`.

### Gate table (54 commands)
| Commands | Phone | Reason |
|---|---|---|
| `pick`, `forget`, `status`, `set_name` (4) | open | Choosing, leaving, showing, naming |
| `slots_list`, `init_begin`, `init_commit`, `slot_publish`, `slots_prune` (5) | open | Set-up, joining, password change; prune is MC-17320 with the timing of MC-17362 |
| `session_open`, `session_close` (2) | open | Every run |
| `view`, `read_objects`, `need`, `locate`, `leaf_head` (5) | open | Reading the folder |
| `push_begin`, `put_objects`, `obj_open`, `obj_write`, `obj_close`, `hash_assets`, `put_assets`, `base_read`, `recover`, `push_prepare`, `push_publish_root`, `push_verify`, `push_advance`, `repair_begin`, `repair_end` (15) | open | Upload, recovery, repair of the phone's own sync |
| `pull_begin`, `pull_add_replacing`, `pull_drop`, `pull_committing`, `pull_uncommit`, `pull_landed`, `choice_drop`, `held_side`, `pull_side_started`, `pull_item_failed`, `pull_advance`, `stage_objects`, `stage_read`, `pull_free`, `pull_probe_keys`, `pull_flush` (16) | open | Taking over data |
| `check_begin`, `check_step` (2) | open | "Check and repair"; other devices' messages send people there |
| `sweep` (1) | open | Runs after every upload and answers `phone` before it touches the folder |
| `clean_list`, `clean_apply` (2) | **closed for good** | Phones delete no old packs (MC-17280) |
| `removed_save` (1) | **closed for good** | MC-17363 |
| `sync_folder_saf_selftest` (1) | Android measurement builds only | Unchanged |

The coder opens the groups in this order, each with its rows of T15: status, pick, forget and name; slots; session and view; push; pull; check and sweep. `slots` opens only together with the password rules.

### Texts (English drafts; the translator does the other 7)
| Key | Text |
|---|---|
| new `syncFolder.stop.accessLost` | "The app can't open the sync folder. If it is on a memory card or USB drive, connect it and try again. Otherwise choose the same folder again. To use a different one, choose "Forget this folder" first." |
| new `syncFolder.folder.pickPlace` | "Choose a folder on this phone, a memory card or a USB drive. A whole card or drive, cloud locations and shortcuts can't be used." |
| new `syncFolder.folder.workspaceOverlap` | "A workspace uses this folder, a folder inside it or one that contains it. Choose another folder, or remove that folder from the workspace first." |
| new `syncFolder.password.kept` | "Password changed. Use the new password on every device. The old one still works until a later sync." |
| changed `folderRefusedSyncFolder` | "This folder overlaps the app's sync folder, so it can't be used. Choose a different folder." |

The changed text also covers a folder that contains the sync folder, which only a phone refuses. It stays true on a PC.

### One PR or a split
**Recommendation: one PR.** Stages 1, T and 2 are dead code on a phone until stage 3, and the device rows need all four. If Gate 1 wants it smaller: PR A = stages 1, T and 2, PR B = stage 3 with all device rows. A is safe alone, because no command opens in it. One coder per stage, in order.

## Expected files
As in the stage tables. Not touched: `AndroidManifest.xml`, `build.gradle.kts`, backup rules, capabilities, Kotlin, the format in `store.rs`, `asset_batch.rs`, `sink_saf.rs`, `base.rs`, `gc.rs`, `floor.rs`, `pack.rs`, `envelope.rs`, `slots_prune`, the vector file. `syncPush.ts` changes only in stage 3, for a text.

## Invariants and compatibility
1. At every point between two writes, the folder that the record names has exactly one row and, unless the user took it away, a grant. The store never holds two rows with the same `use` and key, so it stays readable.
2. No workspace action releases the sync grant, and no sync action releases a workspace grant.
3. On a phone, no assistant folder grant reaches into the sync folder and no sync folder contains one.
4. Record, device tag and grants lie only in the no-backup directory on Android.
5. No command that touches folder or record is open on a phone before stages 1, T and 2 are in.
6. A phone never deletes a key file during a password change, nor while the key file that opened the folder is younger than 2 minutes.
7. PCs: same record bytes, same location, same request bodies, same codes, same replies, same password change, same texts except the one reworded refusal.
8. The folder format is unchanged. A record that cannot be read is replaced only when the user chooses or forgets a folder, as today.
9. On a phone, no call carries more than `WRITE_CHUNK_BYTES` of object bytes. Every object is sent whole and in its order, and gets exactly one result, whether it went in one call or in pieces.

## Acceptance scenarios
- **S1** Choose a folder on the phone, set it up, restart the app: status shows its name, and Sync opens it.
- **S2** Choose another folder: the old grant is gone. After a failed write or a kill in between, the old or the new folder works.
- **S3** Workspace and sync folder overlap (equal, parent, child), in both orders: refused with the right text; both grants stay.
- **S4** Workspace forgotten, "forget all", app start, unreadable store: the sync folder still opens.
- **S5** Access withdrawn, folder moved, card out: own message; the same folder again, or Forget and a different one. After the same folder is chosen again, the workspace folders still work. Card back: Sync works at once. Unfinished upload and tag are kept.
- **S6** Page reload during a run: the next Sync starts.
- **S7** New phone with the app data but without the no-backup directory: choose, join, continue; new tag.
- **S8** Phone and PC exchange data in both directions; keys work on the PC; both phone questions appear.
- **S9** Normal builds: the row on a phone looks as today. In a measurement build it has neither "Clean up" nor "Save the list of deletes".
- **S10** Existing PC tests pass.
- **S11** Password change on a phone, once or twice: the old key files stay; an opening with the new password 2 minutes later or more removes them. A PC removes at once.
- **S12** Cloud, a whole card or storage, and `.ssh`-like folders at the sync pick: own text, own text, accepted.
- **S13** Every sync command that takes bytes gets them on a phone. A PC sends and accepts the same as today.
- **S14** A chat on the phone holds an attachment of a few hundred MB: Sync uploads it, a PC gets the same bytes, and the phone's next Sync sends nothing. After a failed piece or a kill in the middle, the next Sync finishes.

## Required tests
Classes: R = regression reproducer (DESIGNED, NOT DEMONSTRATED; base 4588b40e3), G = compatibility guard (may pass before and after), N = test of new behavior with no earlier version to fail on. A missing function is not a reproduced failure, so most rows are N and are proven by mutants.

Existing guards for the pieces, unedited: `s3_stream_a_streamed_object_equals_the_whole_buffer_object` (`tests_pack.rs`), `a_streamed_object_equals_the_whole_buffer_object` and `the_session_calls_stream_hash_and_refuse_out_of_order` (`tests_push.rs`), `recovery_over_saf_removes_own_temps_and_leaves_foreign_ones`.

Fixtures: the real `Authority`, `store` and `SyncState` over `FakeTree` or `FakeGrants`; sinks over `FakeProvider`; folders made by the real writers and copied in with `mirror`; key files made by `buildSlotWith` or `TestSlot`.

| Id | Scenario | Class | Test and expected result | Fixture |
|---|---|---|---|---|
| T1 | S1 | N | A `saf` record round-trips to the exact bytes above; a malformed `canon` or a fifth member is unparsable | Bytes from `write_record` |
| T2 | S10 | G | The 0.1.6 PC record decodes and is rewritten byte for byte | Record made by the PC pick |
| T3 | S1 | N | Status of a `saf` root: label from the record, and no `lstat` | `SyncCtx`, counting fake file system |
| T4 | S2 | N | `pick_sync`: the order is take, store write, record write, store write, release | Recording ops |
| T5 | S2 | N | Store write fails; record write fails; run is held: old row, grant and record stay, and only the new grant is released. The write-back fails too: no grant is released. **Same folder again while its grant is held:** no second take; with a failed store write the grant is still there and the folder still opens | Same |
| T6 | S2 | N | Reopening after a stop between each pair of writes: the store loads, `tree_of_key` answers for the record's key, and the sweep keeps the grant. The same for a pick of the same folder in another letter case. `tree_of_key` with a grant that can only read answers nothing | State files taken after each step |
| T7 | S4 | R | `plugin::forget_all` over an unreadable store while a sync folder is bound: its grant stays and the store holds its one row. Base 4588b40e3, call unchanged: the grant is released, so the assertion on the provider's `persisted` fails. New code only: grants that cannot be read give the error and no write | `tests_plugin.rs` rig with `SyncState`; the record as the bytes that T1 pins; store bytes cut in half after a real write |
| T8 | S4 | G | Sweep, workspace forget, keep-list and "forget all" on a readable store keep `sync` row and grant | Rows as `pick_sync` writes them |
| T9 | S3 | N | Both orders for equal, parent, child and another letter case: right code, no take, no release | `FakeGrants` |
| T10 | S5 | N | Same folder chosen again without a grant, beside a workspace row: (a) same spelling, (b) another letter case, (c) as (b) with a failed record write. In all three the store loads with exactly one `sync` row, and `check` of the workspace folder still answers. (a), (b): grant taken, row names the new spelling, tag and `folders` unchanged. (c): the row names the old spelling again and the new grant is released | Real `Authority`, `store` and `SyncState` over `FakeGrants` |
| T11 | S5 | N | Session open and slots list answer `access-lost` for a `saf` folder without a grant or without a root; the pending upload in the base file is unchanged. The root comes back: the same record opens without a pick | `Rig` over the provider, base with a real pending push |
| T12 | S10 | G | The same two calls with a missing PC folder still answer `io` | `Rig` |
| T13 | S10 | G | The PC opener refuses `saf:…`, and nothing is created on disk | Scratch directory |
| T14 | S1 | N | The rewritten opener test: the `Saf` variant is built only in `folder_sink.rs`, inside `open_bound_in`, after `tree_of_key` | Source scan |
| T15 | S9 | N | Gate table: all 54 names with open or closed; each command's helper is the expected one. An unknown command fails | Source scan and `lib.rs` list |
| T16 | S6 | N | A revoke while a session is open over the provider frees the run; the next open works | `Rig` |
| T17 | S6 | N | `lib.rs` registers the reload hook for Android, for label `main` and `Started` | Source scan; N4 is the real proof |
| T18 | S7 | N | Base with a pending upload, record gone: choose, new tag, bind, recover treats the pending upload as after a kill | Base and folder from the real push |
| T19 | point 13 | N | A rival of the same length after a lost move reply gives `io`, and both files stay | `FakeProvider` |
| T20 | point 13 | N | Removal of a half-written own file that holds bytes | `FakeProvider`, write failing after some bytes |
| T21 | point 13 | N | The flush comes before the move of a publish | Call log of the provider |
| T22 | S5, S3, S12 | N | Page: `access-lost` shows the same text and the folder choice in a Sync, a Check, set-up and a password change. The existing test "a clean-up, a Check or a password change never says …" passes unedited over the new code; `overlap` and `pick-place` show theirs | `flow.svelte.test.ts` ports |
| T23 | S9 | G | Row off a PC without the flag: disabled with its reason (existing test, unedited) | Existing |
| T24 | S9, S5 | N | Row on Android with the flag, folder bound: enabled, "Forget this folder" under "More", no "Clean up", no "Save the list of deletes" | `vi.stubEnv`, transport mock |
| T25 | S8 | N | A sweep that answers `phone` adds no line to the result | `texts.test.ts` |
| T26 | S5 | N | `forget_sync` without a grant, without a root and with an unreadable store: the record has no folder, the tag stays. In the first two cases the row is gone and a different folder can be chosen and bound | `FakeGrants`, `Rig` |
| T27 | S11 | R | `rewrap` on a folder that reports `keepsOldSlots`: both key files stay, no prune call, result `kept`. Base: the prune call is in the log and the old file is gone, so the first assertion fails | `FakeFolder` of `syncKeys.test.ts` with the flag |
| T28 | S11 | R | Opening with the new password at 0 s and at 1 min 59 s keeps the old file; at 2 min it goes. A `created` in the future: it goes. Base: it goes at 0 s, so the first assertion fails | Same, `now` option |
| T29 | S11 | N | Two changes within 2 minutes: three files, each password opens; one opening after 2 minutes leaves only the newest. Second change after 3 minutes: the first file goes, the second and third stay | Same |
| T30 | S11 | N | After a change on the phone, a PC opens with the new password: the old file goes. The phone then opens and asks for no delete. Opening with the old password deletes nothing | Same folder, read with and without the flag |
| T31 | S11 | G | A PC's `rewrap` and opening prune at once (existing tests, unedited), and the PC's `slots_list` reply has no new member | Existing; `DesktopSink` |
| T32 | S11 | N | `slots_list` over `SafSink` carries `keepsOldSlots: true` | `FakeProvider` |
| T33 | S11 | N | Page: `kept` shows its text, which does not say that the old password stopped working, and closes the form | `upkeep.svelte.test.ts` |
| T34 | S12 | N | Sync pick of `.ssh`, `.gnupg`, `.aws`, `.git`, `.docker` is accepted, bound and opened | `FakeGrants`, `FakeProvider` |
| T35 | S12 | G | The workspace pick of the same five answers `floor-dir` | `tests_refuse.rs`; add the names its list lacks |
| T36 | S12 | N | A cloud provider, Android's Downloads provider, a `home:` tree id, the phone's root, a card's root and a drive's root answer `pick-place`; no take. The text names a folder on the phone, the card or the drive (MC-17364). The `SyncCode` list still has 8 values | `FakeGrants` |
| T37 | S7 | N | (a) `phone_record_path`: the reported directory in, `<directory>/.sync-folder.json` out; a directory outside the app data, the app data directory itself and a relative one are refused. (b) A pick through the real `build_authority` and `RealOps`: the record file is in the no-backup directory, and none is in the app data directory | `tests_plugin.rs` rig, scratch directory |
| T38 | S7 | N | Source scan: `record_file_path` is called only in `record.rs`, in the desktop fence of `folder_fs/commands.rs` and in the two session openers that keep their signature. `with_sync_ctx`, `with_bound_sink` and `sync_folder_session_open` use `record_path(app)`, whose Android branch does not name the app data directory | Source text |
| T39 | S2 | N | The phone pick while a Sync runs answers `busy`, and with an unreadable store `io`; the picker is not opened | `tests_plugin.rs` rig, call count |
| T40 | S13 | R | With an Android transport, each of the 27 calls hands `invoke` exactly `{ bodyBase64 }` that decodes to the bytes a PC sends; headers are the same. Base 4588b40e3: `invoke` gets a `Uint8Array`, so the first assertion fails | The real encoders of `tauriSyncSessionNative`, mocked `invoke` and OS type |
| T41 | S13 | N | `sync_body`: raw bytes pass on both platforms. The text form passes on a phone and is refused for a PC. Another field, a second field, bad base64, a number array and `null` are refused. A body above 8 MiB passes. The text pinned in T40 decodes to the same bytes | Bodies as the page and Tauri build them |
| T42 | S13 | N | Source scan: every command of `sync_folder` that takes a `Request` reads it through `sync_body`; `raw_body` is called only inside it. Count: 27 | Source text |
| T43 | S13 | G | On a PC `invoke` still gets the same bytes and headers (existing tests, unedited) | `syncNative.test.ts`, `syncNativePull.test.ts` |
| T44 | S14 | R | A whole upload with an Android transport and an attachment of 20 MiB. (a) No call carries more object bytes than the limit. (b) The fake folder holds the same objects as after the same upload by a PC. Base 4588b40e3: one `sync_folder_put_objects` call carries all 20 MiB, so (a) fails. The mock reads both raw bytes and the text form, so the failure is the size and not the form | `FakeSyncNative` behind a mocked `invoke`: the real `putObjects` of `tauriSyncSessionNative` encodes, the mock decodes and calls the fake's own four functions. Attachment made with `addInlay` |
| T45 | S13 | G | The same upload with a PC transport: `put_objects` gets the same frames as today, 20 MiB in one call, and no `obj_*` call happens | Same, OS type `windows` |
| T46 | S14 | N | Order and calls for: small objects before, between and after two large ones; exactly the limit (one `put_objects`); limit plus 1 byte (two pieces); several small ones that pass the limit together (two calls); a leaf and a held store above the limit. The decoded objects are the given ones, each once and in order | Direct calls of `putObjects`, mocked `invoke` |
| T47 | S14 | N | An answer at `obj_open` (already there; too large), at a piece (handed back) and at `obj_close` (mismatch): no further piece and no close after the first two. In an upload, a pack given up in the middle of a large object: all its objects are sent again and the upload finishes. "Too large" gives the same outcome as on a PC | `FakeSyncNative`, the answer set per call |
| T48 | S14 | N | A piece fails with `io`: the Sync stops with `io`, and the next one finishes. Rust: a session is dropped between open and close over a phone folder; the next session deletes the unfinished file and stores the object | `syncAndroidTransport.test.ts`; `tests_folder_sink.rs`, `FakeProvider` |
| T49 | S14 | N | The pieces as text through `sync_body` and `run_obj_write` over a phone folder. A PC session reads the exported folder and gets the same content and length as from `put_objects` | `tests_folder_sink.rs`: the pattern of the existing test in which a PC views what a phone session wrote |

## Mutants to kill
| Id | Broken rule | Test that must fail |
|---|---|---|
| M1 | The record is written before the new row | T4, T6 |
| M2 | The old row is removed before the record is written | T5, T6 |
| M3 | A failed record write leaves the new row | T5, T10 (c) |
| M4 | A failure releases a grant that was held before. Also run with the shared step looking only at `folder` rows, as `honours(row)` does today | T5 (same folder again) |
| M5 | "Forget all" ignores the sync key | T7 |
| M6 | `pick_sync` checks over an empty row list | T9 |
| M7 | A workspace pick meeting a `sync` row answers `overlap` | T9 |
| M8 | Choosing the same folder again takes no grant when it is missing | T10 |
| M9 | `access-lost` also for a PC folder | T12 |
| M10 | A missing grant answers `io` on a phone | T11 |
| M11 | `tree_of_key` accepts a read-only grant | T6 |
| M12 | The PC opener accepts `saf:` | T13 |
| M13 | `clean_apply` or `removed_save` takes the phone gate | T15 |
| M14 | One opened command keeps the PC gate | T15 |
| M15 | Status takes the label from the canon | T3 |
| M16 | `phone_record_path` answers the app data directory | T37 |
| M17 | `access-lost` has no `choose-folder` action | T22 |
| M18 | The row opens on Android without the flag | T23 |
| M19 | `rewrap` ignores `keepsOldSlots` | T27 |
| M20 | `pruneAfterOpen` drops the 2-minute rule | T28 |
| M21 | With the flag, an opening never deletes | T28, T29 |
| M22 | The password rules apply without the flag | T31 |
| M23 | `slots_list` sends the flag for a PC folder, or not for a phone folder | T31, T32 |
| M24 | `kept` shows the text of `done` | T33 |
| M25 | The sync pick runs the floor check | T34 |
| M26 | The workspace pick loses the floor check | T35 |
| M27 | The whole storage answers `unusable` at the sync pick | T36 |
| M28 | `forget_sync` asks for the grant first | T26 |
| M29 | `pick_sync` adds a second row for the same key | T10 (a), (b) |
| M30 | After a failed record write a replaced row keeps the new spelling | T10 (c) |
| M31 | After a failed write-back the grant of the new row is released | T5 |
| M32 | `record_path(app)` takes the app data directory on Android | T38 |
| M33 | The phone pick does not ask whether a Sync runs | T39 |
| M34 | A phone sends raw bytes | T40 |
| M35 | `sync_body` accepts the text form on a PC, or refuses it on a phone | T41 |
| M36 | One command keeps `raw_body` | T42 |
| M37 | A phone sends a large object in one call (no split) | T44 (a), T46 |
| M38 | A PC splits too | T45 |
| M39 | The last piece, or the objects collected after a large one, are not sent | T46 |
| M40 | After an answer to `obj_open` or `obj_write` the page goes on with pieces or close | T47 |
| M41 | The answers of a large object are dropped | T47 |
| M42 | The large object is opened before the collected ones are sent | T46 |
| M43 | An object of exactly the limit, or of limit plus 1, takes the wrong way | T46 |

## Device rows
**Rules for all:** made-up data and keys only, folders named `adbg-synth-*`, every adb call through `adbg.mjs`, a device lease. **On a Note 9:** Wi-Fi off and read back at start and end. The emulator (E1) is exempt: the guard answers 97 to `net-status` there, and `live-checks.md` asks for it only on the Note 9s. It is a throwaway device with made-up data and keys. A row ends with pass, fail or inconclusive, with at most one diagnostic retry. The brief carries the full rules of `live-checks.md`.

**How the hidden feature is reached:** both builds below show the working row under Settings, Data. No command is called by hand, except the self-test of stage 1 in E1.

**Two builds** (`Agents/Tools/device/README.md`, scripts `build-apk.ps1` and `sign-install.ps1`; both with the normal package name):
| Build | How | Rows | Why |
|---|---|---|---|
| D | `-Kind debug -BuildEnv @{ VITE_RISU_MEASURE = '1' }` | N1, N3 | Only a debug build lets adb read and change the app's private files (`run-as`). It also is what the snapshot scripts need |
| M | `-Kind release -Measure -MeasureFeature`, without `-MeasurePackage` | N2, N4 to N11, E1 (`-Target x86_64`) | Close to what users get, and fast enough for the times. The self-test exists only here |

D runs first. M has another signature, so D is uninstalled before M is installed. The sync folder of N1 stays on the phone.

| Row | Build | What, in its simplest form | Data ceiling | Time limit | Pass |
|---|---|---|---|---|---|
| N1 | D | Choose a folder, set it up, Sync, restart the app, Sync. Then list the file names with `run-as … find . -maxdepth 3` for `.sync-folder*`, `.folder-roots.saf*` and `sync-base-*` | 5 chats, 20 images, 1 chat picture, 3 made-up keys, 20 MB | 20 min | Both syncs end without a stop; the row shows the folder. The record and the grant store are only in `no_backup`, the base files are outside it |
| N2 | M | Fresh install: choose N1's folder, join, take over the data. Copy the folder to a PC with its own profile and join there. Change one chat, Sync, copy the folder back, Sync on the phone | N1's data | 50 min | The phone asks to join. The PC has the three keys in plain form; the phone gets the changed chat |
| N3 | D | A made-up key and a file that cannot be read, see below | N1's data, 2 defects | 40 min | See below |
| N4 | M | Reload the page during an upload, then Sync | 100 MB | 15 min | No "busy"; the second Sync finishes |
| N5 | M | Kill the app during a take-over, start it, Sync. Time this whole Sync, from the press to the result | 2,000 files, 200 MB | 40 min | A time is recorded; there is no separate time for the flush. Over 60 s: build with the prepared change, clear the app, same steps once more. The change stays only if the Sync is at least a quarter shorter |
| N6 | M | Rename the sync folder with adb, press Sync; rename it back, press Sync. Then "Forget this folder" and choose a second folder | N1's data | 20 min | The lost-access text; then a finished Sync without a new choice; then the set-up form for the second folder |
| N7 | M | Bind the sync folder. Pick the same folder for a workspace. Bind another folder to a workspace, "Forget all folders", Sync | 2 folders | 15 min | The pick is refused with the right text; Sync still works |
| N8 | M | A Sync with the screen off for at least 10 minutes of its upload, see below | 4 GB of chat pictures (8 GB on the phone) | 120 min | A measurement, see below |
| N9 | M | Change the password; list `keys/`; Sync at once; list; wait 2 minutes; Sync; list | N1's data | 15 min | 2 files, 2 files, 1 file; each Sync ends without a stop |
| N10 | M | Force-stop within 5 s after a take-over, start, Sync | N1's data | 15 min | No question about lost data (#2806) |
| N11 | M | Upload one attachment of about 300 MB, compare it on the PC and again on the phone, see below | 300 MB (1.2 GB on the phone) | 60 min | The same SHA-256 on the PC and on the phone; the app was not ended; the last Sync adds no pack |
| P1 | PC build | On a PC: set-up, Sync, take-over, password change, missing folder | 20 MB | 20 min | As before, with the same texts; one key file after the change |
| E1 | M | Emulator with Android 11 or later: the stage-1 self-test G1 to G8, then N1 without the file list | 50 MB | 45 min | As on the Note 9 |

N1 to N11 run on one Note 9 (Android 10). N1 to N7, N9 to N11 and P1 must pass before the PR is ready; N8 must have run.

**Made-up data**
- **N5:** `node Agents/Tools/save-gen/synth-bin-gen.mjs --scale assets-only --assets 2000 --asset-bytes 100000 --seed 3107 --out <file outside the repository>`. Load it in the PC build and let that PC set up and fill a sync folder. Push the folder to the phone through the guard. The phone joins and takes over.
- **N8 and N11:** no existing tool makes chat pictures or attachments. A small one is planned: `scratch/inlay-bin.mjs` in this ticket's scratch folder, about 100 lines of plain Node. It does not go into the repository.
  - It takes a file made with `synth-bin-gen.mjs --scale small` and adds the attachments as `risu-inlay-…` entries, in the form that `inlayBackupCodec.ts` writes (parts of at most 64 MiB).
  - It puts `{{inlay::<id>}}` into chat messages. A Sync only takes attachments that a chat names.
  - Options: number and size of pictures (N8), or one attachment of a given size with type `video/mp4` (N11). The bytes come from a seed. It prints the SHA-256 of each attachment.
  - Check it first by loading a small file in the PC build: the attachments must be there with the printed SHA-256.
- Files go to the phone with `fixture-push.ps1` (above 600 MiB with `-AllowLarge` and a reason) and are loaded with `import-bin.ps1`. Delete the pushed file after loading; it counts towards the space.

**N11, the steps**
1. Load the file, choose an empty folder, set it up and Sync. Note the app's process id before and after: the same id means Android did not end the app.
2. Copy the sync folder to the PC. Join with a PC profile of its own and take over. Compare the SHA-256 of the stored attachment (`inlays/b-…`, found by its size) with the printed one.
3. On the phone clear the app data, choose the folder, join and take over. One more Sync must add no file to `packs/`. The app names an object by its content, so this shows that the phone holds the same bytes.
4. If the app is ended in step 1 or 3, note whether the sync folder had grown. If not, it happened while reading: build with the prepared change and repeat once. Otherwise the row fails.

The bytes are not a playable video. The row tests the transfer, not the player.

**N3, how the two defects are made**
1. After N1's last Sync: `snapshot.ps1`, uninstall the app, install the same build, `restore-snapshot.ps1`. Uninstalling removes the app's keys from Android's key store and its folder access. The restored data still holds the three made-up keys, but nothing can open them any more.
2. With the app stopped: `run-as … chmod 000` on the stored file of the chat picture (`inlays/b-…`). The app can then list it but not read it. A chat picture is read at every Sync; a normal image that is already in the folder is not, so it would bring no question.
3. Start, Sync. Expected: the lost-access text. Choose the same folder again and type the password. Expected: the question that names the three keys. Cancel.
4. Look at `no_backup/.folder-roots.saf.json`. Expected: exactly one `sync` row (finding F1).
5. Sync again, "Upload anyway". Expected: the question about the chat picture. Cancel.
6. Expected at the end: `snapshots/` has the same files as after N1. Unused packs may be there. Then clear the app data.

**N8, the steps**
1. `device-prep.ps1 -Revert` if it was used, and read back that the app has no exemption from battery saving.
2. **Pace:** a Sync of 300 MB of chat pictures with the screen on. Chat pictures, because they pass through the page and so are slower than normal images, and the page is the part that may pause. A Sync first reads every chat picture, and the folder does not grow meanwhile. So note two times: from the press until the folder grows (reading), and from there to the end (upload). The pace is that of the upload.
3. **Size:** upload pace x 15 minutes, at most 4 GB. Load this data as a made-up backup, forget the folder and set up an empty one, so that no other question appears.
4. Start the Sync with the screen on and wait until the folder grows. The reading takes longer in proportion to the data; its time from step 2 says how long to expect. Then read the pace for 2 minutes. If less than 12 minutes of upload would be left, cancel and enlarge the data once.
5. Only now: `dumpsys battery unplug`, screen off, 12 minutes, screen on, `dumpsys battery reset`. Meanwhile read the size of the sync folder with adb once a minute. That shows the pace without waking the app.

The expected size is about 2 to 3 GB. It is an estimate: chunks sent as text ran at 6.4 to 10.6 MiB/s on a Note 9 (`Findings-2026-12-01-phone-measure-run.md`), and each chat picture is read twice and sent once.

**N8, what counts**
- **Everything is counted from the moment the folder grows.** The reading before it is neither a standstill nor part of the 10 minutes.
- **Inconclusive:** the upload ended before the screen was off for 10 minutes, for whatever reason except a stop or a kill. It does not count as "has run".
- **No question:** it still ran at half the first pace or more after 10 minutes with the screen off.
- **A question to the maintainer:** it stood still for 2 minutes or more, fell below half the pace, ended with a stop, or the app was killed. The options are those of grill item 6a: a line "Keep the app open" on the progress card now, later with an issue, or never.
- In every case one more Sync must finish with nothing missing.
- If 4 GB are not enough to fill the time, the session tells the maintainer the measured pace and asks whether the shorter run is enough. No larger run without that answer.

**E1 and the guard** (I read `adbg.mjs` and its README):
- The emulator must run as `emulator-5580`; any other port is a restricted serial. It has a short allowlist: install, start and stop of the app, `forward`, screenshots, and taps on the app's own controls through `locate-css`. It starts only the package `io.github.yor42.risutanium`, so build M must not use the separate measurement package. Sign with `sign-install.ps1 -SignOnly`, then install through the guard.
- The guard's folder picker route, `run-as`, `mv` and `bmgr` are not available there. Therefore a person creates the folder and presses "Use this folder" and "Allow" by hand in the emulator window, once for each of the two folders. Everything else uses the calls above.

**Every row checked for private files and hand-made faults:** only N1 (names) and N3 (key, picture, store file) need private files, and both run on build D. N6 renames, N5 and N10 stop the app, and N9 lists `keys/`; the guard allows these on a Note 9, and they touch only the shared folder or the app process. I read this in the guard's README and did not run any call.

**Dropped against r1, with the proof that stays**
- Second Note 9: one PC round trip shows the exchange, and T4, T18 and N1 show that the tag does not travel.
- `bmgr` backup and restore: not possible through the guard on the emulator. N1's file list, Android's own documentation (docs.md 2) and T18 stay.
- Reload and lost access on the emulator (N4 and N6 show them on the Note 9), and a cloud entry or the whole storage (the guard confirms only test folders; T36 and T22 stay).
- No row for a real memory card: N6 covers the way a missing folder goes. Whether Android keeps the grant while a card is out is not verified. If it does not, the same text still leads to choosing the folder again.

## Risks and trade-offs
**Risks**
- The reload hook on Android is proven only by reading the libraries. N4 is its real test.
- The text form of the bytes is proven end to end only by N1, and the pieces only by N11. T40, T41, T44 and T49 pin both halves.
- Reading a 300 MB attachment needs about 600 MB in the page for a short time. Whether a Note 9 allows this is not known; N11 shows it, and one prepared change halves it.
- N3 assumes that Android deletes an app's keys when it is uninstalled (general knowledge). If the keys still open after step 1, the row is inconclusive, not passed.
- `derive_key` becomes load-bearing for the record as well. It is already frozen with golden vectors.
- The 2 minutes rest on general knowledge of Linux file systems. A larger number would only keep the old password working a little longer.

**Known limitations** (each one line in the PR body, no mechanism)
- A kill inside a pick can leave a spare row that blocks one folder for workspaces until the next pick or forget.
- Grant store and record both unreadable, or 0.1.6 after a downgrade with a damaged store and "forget all": choose the folder again.
- An unreadable grant store at the sync pick says "Couldn't save the folder choice. Try again." Trying again does not help; "Forget all folders" does. It needs a damaged file.
- On a phone the two folder keys cross to Rust as text that the page cannot wipe. They stay in the app's own memory.
- While one large attachment is sent, progress and Cancel stand still: about 30 to 50 s for 300 MB, calculated from the measured 6.4 to 10.6 MiB/s.
- An attachment near 1 GiB may be too much for a phone to read for a Sync. It is then named as left out, or Android ends the app. No saved data is lost.
- A phone does not warn before the upload that its space is low. A full phone ends the upload with a write error.
- A phone clock that is far wrong can switch off the 2-minute wait.
- A Sync in the background for more than about 2 hours may be stopped; the next one goes on.
- Smart Switch and similar apps are untested.
- A Sync that reads the folder while the sync app is still writing behaves as on a PC. The real test is #3097.

## Maintainer questions
None. The texts go through the normal copy review. One point is derived and should be recorded as such: under MC-17362, an opening in the first 2 minutes after a password change does not delete the old key file yet.

## Decisions proposed
| Decision | Kind |
|---|---|
| Record in the no-backup directory; no backup rule; base files travel | product ruling (engineering; changes nothing users have) |
| The 2-minute wait under MC-17362 | product ruling (derived from MC-17362, none asked) |
| `.ssh`-like folders accepted as the sync folder on phones | follows MC-13055, no new entry |
| A whole card or drive refused on phones | MC-17364 (product ruling, recorded) |
| Bytes from the page as text on Android, at most 8 MiB of object bytes per call | engineering, a necessary technical step (MC-091) |
| Keep-alive unchanged | scope cut, reopened by N8's result |

## Premises
| Premise | Source | Mark |
|---|---|---|
| Record format, pick, forget, bind and status rules | `sync_folder/record.rs`, `pick.rs` | REOPENED |
| Sweep, forget and keep-list respect rows of any use; "forget all" over an unreadable store releases all; `check_pick` compares every use | `authority.rs`, `refuse.rs`, `store.rs` | REOPENED |
| These four files equal 0.1.6 | `git diff --stat 85fd31b75 HEAD` is empty for them | REOPENED |
| `rewrap` prunes at once; `pruneAfterOpen` skips when the opened file is named or nothing may go; `created` is the writing device's clock | `syncKeys.ts` | REOPENED |
| `slots_prune` deletes only what the kept file may delete and refuses a named one; on a phone key files may be deleted | `slots.rs`, `sink_saf.rs` | REOPENED |
| A PC can also answer `flushed: false` | `sink_desktop.rs`, `durable_write.rs` | REOPENED |
| `PRUNE_TEXTS` is compared with the union in the source, so `kept` needs no edit of an existing test | `texts.test.ts` | REOPENED |
| No floor check below the pick on Android | `plugin.rs`, `sink_saf.rs`, `key.rs`, `SafTreePolicy.kt`; search for `floor_dir` and for the folder names in the Kotlin files | REOPENED |
| Forget is shown for a bound, set-up folder and reads no status | `DataSyncFolderRow.svelte`, `flow.svelte.ts` | REOPENED |
| Opener errors become `io`; the session uses one directory for record and base | `session.rs`, `slots.rs` | REOPENED |
| Guard limits on the emulator | `Agents/Tools/device-guard/adbg.mjs`, README | REOPENED |
| Two rows with the same `use` and key make the store unreadable; `Authority::pick` updates a row in place | `store.rs` `decode`, `authority.rs` | REOPENED |
| `build_authority` and the plugin's pick and "forget all" run on the host over a fake provider | `plugin.rs`, `tests_plugin.rs` | NEW |
| Android's bridge sends every call as JSON; raw bodies are not supported there; byte answers are delivered | tauri 2.13.1: `scripts/ipc-protocol.js`, `src/ipc/mod.rs`, `protocol.rs`, `channel.rs` | NEW, not run |
| `raw_body` refuses everything but raw bytes; 27 sync commands use it | `asset_batch.rs` and its test; count over `sync_folder/*.rs` | NEW |
| `folder_write` sends `{ bodyBase64 }` on phones | `folder_fs/commands.rs`, `folderBackend.ts` | NEW |
| A frozen page gets no timer and no byte answer of 1 KiB or more | Comments in `tauriByteTransport.ts` and `lib.rs` | NEW, comments only |
| A batch closes after 4 MiB but takes an object of any size; results are matched by object id, "returned" first | `syncPush.ts` (`memory`, `settle`) | NEW IN R4 |
| `obj_*` and `put_objects` share `open_object`; a non-empty answer ends the object; `order` while an object is open; a given-up pack lists all its objects | `push.rs` | NEW IN R4 |
| The size of the pieces does not change the stored object | `envelope.rs` (`Sealer::write`), `pack.rs`; the existing tests named above, not run | NEW IN R4 |
| `putObjects` is one step for `serialNative` | `syncSession.ts` | NEW IN R4 |
| An empty byte answer reaches an Android page as empty bytes, so "taken" can be read | tauri 2.13.1 `channel.rs` | NEW IN R4, not run |
| `WRITE_CHUNK_BYTES` is the app's Android write size and equals Rust's `MAX_CHUNK_BYTES` | `tauriByteTransport.ts`, `chunked_io.rs` | NEW IN R4 |
| An attachment is read in 8 MiB pieces into one buffer and copied once | `pageDeps.ts`, the inlay store, `encodeInlayPlain` | NEW IN R4 |
| Sizes of the 27 bodies | The encoders in `syncNative.ts` and `syncTable.ts`, the caps in `push.rs`, `pull.rs`, `view.rs` | NEW IN R4, calculated |
| The synthetic backup tool makes no attachments; form of the attachment entries | `synth-bin-gen.mjs`, `inlayBackupCodec.ts` | NEW IN R4 |
| `net-status` works only on the two Note 9s | The guard's README; `live-checks.md` | NEW IN R4 |
| `run-as`, snapshot and restore need a debug build; the measurement flag works in one; `device-prep` exempts the app from battery saving | `Agents/Tools/device/README.md` | NEW |
| The two questions: a key that was readable in the last sync, and a chat picture that is listed but not readable | `syncPush.ts`, `phoneUpload.ts` callers, `keyVaultStore.svelte.ts` | NEW, not run |
| The lost-access draft passes the forbidden-words expression | Run with node: r2's draft matches "sync again", the new one does not | NEW |
| Android's page load handler reaches the app | tauri 2.13.1, tauri-runtime-wry 2.14.0, wry 0.58.2 sources | R1, not run |
| The page cannot read record or base files on Android; the base file holds no device tag; Android's store is the files store | `capabilities/android.json`, `base.rs`, `selectStore()` | R1; N1 checks the store |
| No-backup directory excluded from backup and transfer; service limits | docs.md | INHERITED |
| 0.26 s per small publish on the Note 9; it is per published file, not per image | Stage 1's device run; `policy.rs`, `push.rs` | REOPENED |
| New names reach the disk within about a minute; Android's picker and dot folders; a grant while a card is out; Android stops the app while it copies its data | General knowledge | UNVERIFIED; no failure loses data beyond what the text names |

## Finding dispositions (g1-r2.md)
| Finding | Disposition | Where |
|---|---|---|
| H1 a large attachment crosses as one message | ADDRESSED | "Large objects in pieces"; stage T; S14, invariant 9; T44 to T49; M37 to M43; N11 |
| H2 N8 can take the reading for a standstill | ADDRESSED | N8 steps 2 to 5 and "what counts": all from the moment the folder grows |
| H3 E1 and the Wi-Fi rule | ADDRESSED | "Rules for all": the emulator is exempt, with the reason |
| H4 T5 lacks the same folder with a held grant | ADDRESSED | T5; M4 also with the old filter |
| Advisory: what makes N8's data | ADDRESSED | "Made-up data": `scratch/inlay-bin.mjs` |
| Advisory: where N5's files come from | ADDRESSED | "Made-up data": `synth-bin-gen.mjs` and the PC build |

## Finding dispositions (g1-r1.md, closed by g1-r2)
| Finding | Disposition | Where |
|---|---|---|
| F1 same folder again makes the store unreadable | ADDRESSED | "The grant store", steps 4 to 6 and "When a step fails"; T10, T5, T6; M29 to M31; N3 step 4 |
| F2 N8 does not outlast the screen-off time | ADDRESSED | N8: sized by bytes from the measured pace, ceiling 4 GB, "inconclusive" defined |
| F3 no proof of the record's location; N3 not doable | ADDRESSED | Pure function, T37, T38, M16, M32; build D for N1 and N3; N3's steps |
| F4 lost-access text | ADDRESSED | One wording with "try again"; the existing test stays unedited |
| F5 M11 not killed | ADDRESSED | T6 checks `tree_of_key` directly |
| F6 file lists | ADDRESSED | `syncRun.ts` in stage 3; `forget_all()` stays and `forget_all_keeping` is new |
| F7 how N5 reads the time | ADDRESSED | The whole Sync is timed, and the plan says so |
| Q1 whole card or drive | ANSWERED by MC-17364 | Refused for good; text and T36 |
| Advisory: unreadable store at the pick | ADDRESSED | One line for the PR body, under Known limitations |
| Advisory: running Sync before the picker | ADDRESSED | "Before the picker opens"; T39, M33 |

## What a phone does that no PC does today
I followed each command from the page through Tauri to Rust and back, in the source. Nothing was run.

| Step | Calls | What differs on a phone | Result |
|---|---|---|---|
| Set-up | `pick`, `status`, `init_begin`, `init_commit`, `slot_publish`, `set_name` | Android's picker; key files as base64 text, as on a PC; the password work runs in the page | Works. The app already does the same password work on phones for sealed backups |
| Opening | `slots_list`, `session_open` | The two keys as text, the token in a header | Works with stage T. Headers arrive as plain text values |
| Reading the folder | `view`, `need`, `read_objects`, `locate`, `leaf_head` | Bytes out as text, bytes back | Works with stage T. One answer holds at most 64 MiB |
| Upload, start | `base_read`, `recover`, `push_begin`, `hash_assets`, `put_assets` | Rust reads the images itself | Works |
| Upload, objects | `put_objects`, `obj_open`, `obj_write`, `obj_close` | Large bodies; empty answers | **H1**, closed by the pieces. An empty answer arrives as empty bytes |
| Upload, end | `push_prepare`, `push_publish_root`, `push_verify`, `push_advance`, `sweep` | The table as one text; no clean-up | Works. `sweep` answers `phone` |
| Free space | `pull_free` | Android gives no number for the sync folder | Not a break: the question about low space stays away. Known limitation |
| Take-over | `pull_begin`, `stage_objects`, `stage_read`, `held_side`, `pull_flush`, `pull_probe_keys`, the other `pull_*` calls, `choice_drop` | Large objects come in steps of 1 MiB; files are written in pieces | Works |
| Restart after a take-over | none | The page reloads, the app process stays | Needs the reload hook (stage 2, N4) |
| Check and repair | `check_begin`, `check_step`, `repair_begin`, `repair_end` | Reading runs in Rust; the table as one text | Works |
| Password change | `slots_list`, `slot_publish`, `slots_prune` | Base64 text; `keepsOldSlots` | Works with stage 3 |
| Closing | `session_close` | none | Works |
| All steps | | All commands are registered for every platform; none uses events or streams; the plugin that guards file access does not touch them | Nothing found |

Besides H1, nothing breaks an opened command. Three limits remain and are named above: free space, progress during one large attachment, and memory while reading it.

## Checklist of the brief (r4)
1. **Met.**
   - Limit and its one definition, order, handed-back objects, failed piece, kill, next Sync, same bytes, phone questions, held stores and the PC: "Large objects in pieces".
   - All 27 bodies with size and bound: the table there. Only objects can be large in normal use; the table is 7 MB for 100,000 entries.
   - Reading holds the same number of copies as today, sending fewer.
2. **Met.** Reproducer T44; guards T43, T45 and four existing Rust tests; new behavior T46 to T49; mutants M37 to M43. Files: `syncAndroidTransport.test.ts` (new), `tests_push.rs`, `tests_folder_sink.rs`. T44 is DESIGNED, NOT DEMONSTRATED.
3. **Met.** Stage T, 95 lines of code and 320 of tests, after stage 1 and before stage 2.
4. **Met.** N11: 300 MB, compared on the PC and again on the phone.
5. **Met.** H2: N8 counts from the first growth of the folder. H3: the emulator is exempt. H4: T5 and M4. Advisories: "Made-up data".
6. **Met.** The table "What a phone does that no PC does today".

## Open items
1. For the orchestrator: E1 needs a person at the emulator window for a few presses, and the emulator on port 5580. Please ask the maintainer for that help when build M for the emulator is ready. If it cannot be had, E1 is owed and has to pass before #3097 shows the row to users.
2. For Gate 1: please check "Large objects in pieces" and stage T first; the rest changed only in T5, M4 and the device rows. `STOP_ROWS` in `texts.test.ts` lists every stop code, so `access-lost` adds one row to it. No existing expectation changes.
3. For the orchestrator: the derived 2-minute wait is recorded under MC-17362, nothing is left to add. N8 may lead to one question; see "N8, what counts".
4. For the orchestrator: `scratch/inlay-bin.mjs` has to be written and checked on a PC before the device rows N8 and N11.
5. For #3097: the wording "this PC", and the hint that a sync app must keep the chosen folder up to date.

## Implementation checklist after Gate 1

Gate 1: rounds 1 and 2 `[REJECT]` (`S3-gate1-r1.md`, `S3-gate1-r2.md`), round 3 `[EDITORIAL]` (`S3-gate1-r3.md`). This section overrides the text above it.

1. (J1) `import-bin.ps1` refuses build M. Rows N4, N8 and N11 load their made-up backup with `fixture-push.ps1` and then the app's own "load backup" screen, driven by a small scratch script that connects again after the page reloads.
2. (Round 3, non-blocking) T47: the mock collects the pieces until the close, so that `FakeSyncNative` has no open object when a piece is "handed back".
3. (MC-17362) The 2-minute wait is derived, not ruled.
4. The overlap as on PCs is #3110.
5. (Advisor N2, `S3-advisor.md`) `canon` means the key of the `sync` row. `tree_of_key` looks at that row first: if the row's own tree has a held grant with read and write, that is the answer. Only without such a row, or with an unreadable store, does it search the persisted grants by `derive_key`. T6 gets a case for each way.
6. (Advisor N1) No release build can write these bytes before #3097 shows the row. The formats are treated as final now, and #3097 takes a last look at them after its MEGA and Android 11+ rows.
7. (Advisor) Base files, tables and stage are placed from the data directory, never from the record's parent. The comment in `removed.rs` that says otherwise is true on PCs only; it is corrected in stage 2.
8. (Advisor) Known limitation: a drive whose volume id is not of the form `1A2B-3C4D` is refused with `pick-place`.
9. (Stage 1) One more existing test is edited: in `saf_authority_overlap_folded_nested_and_replacing` the example of an unknown `use` is `other` instead of `sync`, because `sync` is now a known use and answers `sync-folder` there.
10. (Stage 1) T38 lists `slots.rs` as a caller of `record_file_path` until stage 2 moves `with_bound_sink` to `record_path(app)`; stage 2 then removes it from the list. T18 is written in stage 2.

Advisor: `[PROCEED]`, no change to the bytes.
