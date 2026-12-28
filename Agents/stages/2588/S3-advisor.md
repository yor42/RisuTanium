PROCEED. All three decisions hold; I advise no change to the bytes. Two non-blocking notes: one for the records (when the freeze really starts), one for the opener's contract.

# Advisor challenge of #3107: record, grant row, what travels (plan r4, base 4588b40e3)

## Summary
- Trigger: an expensive-to-reverse plan before implementation (gates, Tier 2). It applies.
- **1. Record `kind:"saf"`, `canon:"saf:<key>"`, four members, no-backup directory: holds.**
- **2. Row `"use":"sync"` in `.folder-roots.saf.json`: holds.** What the plan says 0.1.6 does with it is true in the source.
- **3. Base files and stage travel, the record does not: holds,** and it is the safer of the two ways.
- No later need that I could name (#3097, #3110, Android 11+, several folders, a move to a card, another provider) requires a byte that is missing now. Each one has a way that costs no new kind today.
- No product choice has to go to the maintainer now. One may follow from a device observation (Next investigation, I1).
- I ran no build and no test. Everything is source reading plus the four commands under Evidence.

## MISSED INSIGHT
1. **The freeze starts with #3097, not with the next release.** The plan, the handoff and the brief say "final from the next release on". But no user of a release build can write these bytes until the row is shown on a phone:
   - Today the row is dead on Android (`DataSyncFolderRow.svelte`: `desktop = isDesktopTransport()`, `unavailable = !desktop || …`).
   - The plan opens it only where `VITE_RISU_MEASURE === '1'` (PLAN-S3.md line 295); `ci.yml` line 151 says a release build must not contain measurement code.
   - MC-350 protects data saved by release-signed installs. A file that no release build can write is not such data.
   - Consequence: record and row can still be changed for free until the release that carries #3097, and #3097 is the stage that brings the real evidence (MEGA, Android 11+). Treat the formats as final for discipline, but do not record them as closed before #3097's device rows are in.
2. **A downgrade in place cannot happen on Android.** MC-350 item 2 rules "Auto migrate, no downgrade", and Android keeps app data only when `versionCode` does not go down (MC-350 notes). So "0.1.6 reads and rewrites the row" matters only for debuggable builds. It is still true, which is good, but it is not what the decision rests on. What it rests on: a later build can always read v1 and migrate forward, and the old build never sees the result.
3. **The record has one open place already:** a `folders.<id>` entry is "any object" and unknown members are kept (`record.rs` header, `folders_valid`). Anything per folder can be added later without a version. Only per-root or per-device data needs `v:2`, and on Android `v:2` costs one forward migration and nothing else.
4. **Base and data must travel together, and the base is the protective half.** The base says what this copy of the data last agreed on with the folder. Data without its base means a first Sync without a common state; #3096's question "a key that was readable in the last sync" reads the base. So moving the base to the no-backup directory would be the less safe choice, not the more careful one.

## RECOMMENDED STRATEGY
**Keep the bytes exactly as planned.** Reasons per decision:

1. **Record.**
   - One kind `saf` with an opaque key is the right grain. A later provider needs no new kind: this build would read such a record as valid, fail to open it and show the lost-access text with Forget. A new kind would instead be the "newer" dead end without Choose or Forget.
   - The tree (authority, tree id) is not needed in the record. The row with the same key holds it, and the list of persisted grants gives it back when the store is unreadable.
   - A moved folder (to a card, or a re-formatted card) gets a new key. That works without Forget: `pick_root` keeps `folders`, and the same folder id binds again (`record.rs` `pick_root`, `bind`). Base and stage are named by folder id, not by canon.
   - Strict four members: keep. See Missed insight 3.
2. **Row.**
   - Verified at HEAD, and `git diff --stat 85fd31b75 HEAD` is empty for the files: a row of another `use` is kept by `forget`, `retain` and `forget_all` over a readable store, names its grant for the sweep, is never honoured as a workspace (`honours`), and blocks an overlapping workspace pick (`refuse.rs` rule 6).
   - #3110 fits: an equal tree gives `(folder,K)` and `(sync,K)`, which the codec allows, and grants are released only when no row of any use names them. The fence can take the sync tree from the row.
   - Several sync folders fit: several `sync` rows with different keys are valid today. The record would need `v:2`, as on PCs.
   - Another provider fits: the row has `authority` and a tree id of up to 4,096 bytes. Wider volume ids (see Uncertainty 4) change no existing key, because `derive_key_hex` takes the volume as it is.
3. **What travels.**
   - The device tag is used in one place only, the names of unfinished files (`ObjName::Temp`, `cleanup_own_temps`). The base holds no tag (`base.rs` header; a search for the tag in `sync_folder/*.rs` finds only `record.rs`, `pick.rs`, `session.rs`, `slots.rs`). Packs and syncs are named by their own ids. So a restored base under a new tag is the same as this device after a kill and a long time offline.
   - Android's own agent leaves the no-backup directory out of the backup and ignores such a file at a restore (SDK source android-36, `BackupAgent.java` lines 596, 691, 728 and the check below them). That covers every tool that goes through the agent.
   - The list of deletes is no case on a phone: `sweep` and `clean_apply` answer `phone` before they create it (`gc.rs` 1053, `clean.rs` 341).

**Two notes, neither blocks.**
- **N1, records:** where the plan and the MC entry say "final from the next release on", say when user data first exists (the release that shows the row, #3097). Put "last look at record and row after the MEGA and Android 11+ rows" into #3097's brief.
- **N2, opener contract:** the store's own rule is "the stored key is authoritative; the codec never recomputes a key" (`store.rs` header, `key.rs` header). The plan's `tree_of_key` recomputes `derive_key` at every opening, while the shared pick step reuses a stored key by tree identity. The two only part ways if the derivation ever gives another result for a path, or when a provider has no derivation; then "choose the same folder again" would not repair it, only Forget would. Direction: let `canon` mean "the key of the `sync` row"; open by row first, and keep the search over the grants as the way for an unreadable store or a missing row. This is code, not bytes, so it can also wait; it costs about the same now as later.
- One invariant is worth writing down beside invariant 4: base files, tables and stage are placed from the data directory, never from the record's parent. `removed.rs` `collect` still says "The record and the list lie in the same directory"; that stays true on PCs only. (I did not review the tests for this.)

## NEXT INVESTIGATION
- **I1. Does a Samsung transfer copy the no-backup directory?** The plan lists it as untested. It can be seen without any sync code: 0.1.6 already keeps `.folder-roots.saf.json` there. After a Smart Switch transfer between two phones, look whether the new phone has that file or still lists a workspace folder.
  - It does not arrive: the limitation line can go.
  - It arrives: a copied record keeps its tag, and re-granting the same path gives the same key, so two phones share a tag. The effect is failed uploads on both, not lost saved data. The repair needs no byte change: a pick that finds no held grant for the bound key takes a new tag. That makes the phone a new device for the folder, so it is a **maintainer question** then, before #3097 shows the row.
  - Limit: a Note 9 on Android 10 may not transfer app data of other apps at all, so a "no" there proves little. A newer pair means the Tab S9, which needs the maintainer's yes.
- **I2. #3097's own rows (MEGA, Android 11+).** If a picked tree is not `<volume>:<path>` of the external storage provider: no byte change, only the accepted volumes or a second, separately named derivation. If a row shows a need for data per root: `v:2` with a migration, still free before the row is visible.

## DO NOT
- **Do not put the tree id or the path into the record "for later".** It would be a second truth beside the row and would have to follow every re-spelling of the same folder.
- **Do not move the base or the stage to the no-backup directory.** See Missed insight 4.
- **Do not add a backup rule.** The plan's reasons hold (two rule files, literal paths), and one `<include>` would switch off the default that users have today.
- **Do not give the sync grant its own store file.** The sweep releases every tree grant that no row of this store names; a second registry breaks that, and the overlap check would need two files.
- **Do not make the `saf` root accept unknown members.** Strict shape plus `v` is the migration path, and no older build can meet newer bytes on Android.
- **Do not number sync folders in `use`.** Its alphabet is `[a-z-]`; distinct keys already tell rows apart.
- **Do not design for a downgrade.** MC-350 item 2 excludes it.

## UNCERTAINTY
1. A restore of a backup from a newer app version onto an older one: the manifest sets no `restoreAnyVersion` (search: 0 matches), which by general knowledge makes Android refuse it. Not checked in the platform source, and transfers between phones may differ. The base has its own "newer" state that keeps the bytes, so the cost is a stopped Sync, not loss.
2. Whether Android's unused-app reset drops persisted folder grants: not checked. Either way it ends in the lost-access path, which loses nothing.
3. Missed insight 1 rests on release APKs being built without `VITE_RISU_MEASURE`. I read the CI comment and `measureFlag.ts`, not the release workflow.
4. `is_volume` accepts `primary` and ids like `1A2B-3C4D` only. By general knowledge, drives with other file systems report other ids and would be refused, while the new text names "a USB drive". Not a format matter; widening later is free. Texts were not mine to review.
5. Smart Switch: see I1.

## Evidence
Snapshot: worktree `syncsaf3` at 4588b40e3, six untracked plan files, read-only. Platform source: installed SDK `sources/android-36`.

| Check | Result |
|---|---|
| `git diff --stat 85fd31b75 HEAD -- saf_tree/{authority,refuse,store,key}.rs sync_folder/record.rs` | Empty, exit 0. `git tag --contains 85fd31b75` gives `v0.1.6` |
| Search for `allowBackup`, `fullBackupContent`, `dataExtractionRules`, `restoreAnyVersion`, `backupAgent` in `AndroidManifest.xml` | 0 matches |
| `BackupAgent.java`, android-36 | `getExtraExcludeDirsIfAny` adds `getNoBackupFilesDir()` (596); restore ignores a file in it (doc 691, paths 728 and 737) |
| Search for `device_tag`, `deviceTag`, `.tag()` in `src-tauri/src/sync_folder/*.rs` without tests | Raw 15, listed by file: `record.rs` 10, `pick.rs` 1, `session.rs` 1, `slots.rs` 1, `base.rs` 1 (comment), `push.rs` 1887 (`cleanup_own_temps`). COMPLETE for these patterns |

Read in full: `store.rs`, `key.rs`, `authority.rs`, `refuse.rs`, `record.rs`; `base.rs` lines 1 to 140; `push.rs` `run_recover_at`; `removed.rs` 60 to 165; PLAN-S3.md lines 1 to 345 and 549 to 693; the three Gate 1 summaries; S3-android-docs.md; S2-inv-record.md; STAGE_HANDOFF.md; MC-350, MC-14011, MC-17280, MC-17282, MC-17360 to MC-17364; issues #3097 and #3110 (`gh issue view`, both open).
Not read: stage T, the device rows, the test and mutant tables (outside this brief). MC-17060 was taken from AGENTS.md and gates, not reopened in Maintainer-Context.
