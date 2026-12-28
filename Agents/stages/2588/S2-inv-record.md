STATUS: COMPLETE, with platform-documentation claims marked UNVERIFIED (nested web fetch was refused by a hook)

# #3096 scout: record, grants, lost access, gates, app data, interrupted runs, keep-alive

Base 287bf9dee. TRACED = read end to end; INFERRED = reasoned, not executed. Nothing was run or built. No secrets read.

## Summary: premises that turn out wrong or incomplete (read first)

1. A tree grant for the sync folder that is not named by a row of the #1920 SAF store is RELEASED: by the once-per-process sweep, and by folder_forget_all. The store calls itself "the only registry of persisted tree grants" (saf_tree/authority.rs:12, sweep_locked :114, forget_all :200). TRACED.
2. `root-missing` does not reach the page from open, list or create on a phone. It stops at the sink and becomes `io` (session.rs:579-580; slots.rs `From<SinkError>` :99). The G8 row proves the sink, not the page. TRACED.
3. The page reload revoke of a sync session is desktop-only (lib.rs:984 inside `#[cfg(desktop)]`). On Android a reload of the page leaves the run lock held until the process dies. TRACED (mechanism), not reproduced.
4. Android's app_data_dir and app_local_data_dir are both `Context.getDataDir()` (tauri 2.13.1 PathPlugin.kt:64, path/android.rs). The record, base files, stage and removed list are in the backup's "root" domain, which is backed up by default. TRACED.
5. `status` takes the label from the canon path, not from `root.label` (pick.rs:237, shape_of :158), and lstats it. A SAF record needs its own branch.
6. No sync recovery runs at app start. It runs only on the next Sync the user starts (with password). TRACED.

## Q1. The record
- Shape: `{"v":1,"root":{"kind","canon","label","at"}|null,"deviceTag":8,"folders":{id26:{...}}}`; `<app_local_data>/.sync-folder.json`, cap 64 KiB. Root must have exactly 4 members (record.rs:98), top exactly 4. TRACED.
- Unknown root `kind`: decode (record.rs:131, :147) answers `UnknownKind` before the strict shape, so extra SAF members are tolerated by old builds. Status shows `newer` ("written by a newer version"), bytes kept; pick or forget would write a FRESH record (new tag, empty folders). `update`/`bind`/`device_tag` answer not-honoured; `bound_canon` is None (fence open). TRACED.
- UI consequence: for `newer` the row shows neither "choose another" nor "forget" (DataSyncFolderRow.svelte:42-43), and the flow only shows the message. A dead end for any build older than the kind. TRACED.
- Release 0.1.6 (85fd31b75): record.rs identical to now (not in the diff stat). Release builds offer no row (`syncFolderOffered()` = `import.meta.env.DEV`, src/ts/syncFolder/offered.ts at that commit). On Android every sync command there returns at `gate()` (`platform_gate(cfg!(desktop))`) before the record path is used; the only other reader, the folder fence, sits behind `run()`'s desktop gate, and Android folder verbs use `android_fence() = Fence::Open` without reading it. So 0.1.6 on Android never reads or writes the record. TRACED.
- Fields for `saf`: what `SafSink::open` needs is authority and tree document id (sink_saf.rs:101), plus label and `at` (`bind` compares `at`, record.rs). Alternative seen in the code, not a recommendation: `canon` = `saf:<32 hex>` pointing at a row in the SAF store (key.rs), which already holds authority and treeDocId.
- Keyed by folder id (from the marker), never by canon: `sync-base-<folderId>.json` (holds pending push AND pull) and `.table` files (base.rs:68), `sync-base-<folderId>-removed.log` (removed.rs:51), `sync-stage/<folderId>/<snap>` (stage.rs:49), `record.folders`. Re-picking or re-granting therefore keeps pending state. `pick_root` over an Ok record keeps `folders`, so picking a different sync folder ends in `folder-changed`; `forget` clears root and folders but leaves the base files. TRACED.

## Q2. Workspace folders and grants on Android
- Pick: `folder_pick` -> saf::pick -> ACTION_OPEN_DOCUMENT_TREE (SafTreePlugin.kt, flags read|write|persistable|prefix) -> `Authority::pick` (authority.rs:275): `check_pick` refusals, `takePersistable` with the picker's exact string, then a row in `<noBackupFilesDir>/.folder-roots.saf.json` `{key,use,authority,treeDocId,at}`. TRACED.
- Check: `Authority::check` (:234): honoured row with `use=="folder"`, persisted entry with read+write, root query. List: ContentResolver.persistedUriPermissions.
- Release callers, all in authority.rs: the sweep (every tree grant no row of ANY use names, once per process, first section), `release_unnamed` (after forget/retain/re-bind), `forget_all` (after it drops `use=="folder"` rows, releases every tree grant no remaining row names), pick's rollback when the store write fails, and `measure_release` (measurement builds). `forgetAll` is also called by the page's consent clearing (folderConsent.ts:591, :747-753).
- Rows of another `use` are kept by retain, forget, forget_all and protect their grant. authority.rs, store.rs, refuse.rs are unchanged since 0.1.6, so a release build honours this too. TRACED.
- Unreadable or newer store: `forget_all` replaces it with an empty one and releases all tree grants, the sync one included.
- `check_pick` refuses equal, parent or child of any stored row of any use (refuse.rs rule 6, code `overlap`). `replacing` exempts only `folder` rows.
- If the sync tree is NOT a row there: (a) a workspace pick of the same, parent or child tree is accepted; (b) same tree = one OS permission entry, so forgetting the workspace releases it and the sync folder loses access; a sync-side release of the same URI would break the workspace row (`root-revoked`); (c) the sweep releases it at next start anyway. Parent/child are separate entries, releasing one leaves the other. TRACED for the release code; (b) INFERRED from "one entry per URI".
- Folder tools inside a workspace that contains the sync folder: Android has no fence (commands.rs:514, `Fence::Open`, with the MC-14011 invariant in its comment that it must be replaced before a sync folder is bound). Without a pick refusal or a fence, the tools could list, read, overwrite, move and delete sealed files. TRACED.
- Undo records are keyed by the tree key and need an honoured `folder` row, so a sync row cannot be undone into. The folder write record and the sync run lock are separate; nothing makes a tool write wait for a sync. TRACED / INFERRED.
- Sync pick codes: `SyncCode` has no overlap, drive-root, floor-dir or provider-unsupported; `From<Code>` maps them to `unusable` ("This folder can't be used").
- Desktop: the sync pick never refuses a workspace overlap, it flags `overlap` (pick.rs:173 on); folder tools are then refused (root inside sync folder) or fenced (sync folder below root), and a workspace pick inside the sync folder is refused (sync_fence.rs). Only providers of `com.android.externalstorage.documents` pass `check_pick`.

## Q3. Lost access or missing folder
- Sink: `TreeErr::Revoked|Missing` -> `SinkCode::RootMissing` (sink_saf.rs:78). `open` calls `io.root()`; an empty root listing is believed only after five by-id queries plus the root row (`confirm_empty_root` :159). So a revoked or gone ROOT is never "empty". TRACED.
- Page: set-up path (slots commands) -> `io` -> `folderText('io')` = "Couldn't save the folder choice. Try again." (misleading). Session open and in-run listing -> `io` -> stop group `storage` (texts.ts:58). TRACED.
- Re-grant: a set-up (`bound`+`paired`) phone folder offers no "choose another"; the only path is More > Forget, then choose. Forget keeps the base files, so pending state survives. TRACED.
- Pending state on an open failure: the failure is before any base write; nothing is dropped. TRACED.
- Sub folders: one that cannot be opened looks empty (`list_sub` :171, module header). For a pending push, `recover` then answers `absent`, which the page treats as "nothing to do" (syncPush.ts recoverPending: only `present` acts). But a base root that wrongly looks absent can lead the case table to ask "rollback" (syncCases.ts:395). INFERRED. A phone deletes no packs or syncs (`leaves_old_files_to_pcs`).

## Q4. Commands (count 54)
Search: `#[tauri::command]` in src/sync_folder/*.rs (54; awk over bodies), `sync_folder::` lines in lib.rs (54), `sync_folder_*` names in syncNative.ts (53). Difference: only `sync_folder_saf_selftest` (measurement, Android). COMPLETE. All 53 others are desktop-gated; check.rs and clean.rs use a local `platform()`, gc.rs inlines it, pick/slots gate inside `run()`. Test `every_sync_folder_command_is_gated_before_it_reaches_the_record_or_the_sink` (tests_folder_sink.rs:429) enforces it and compares the set with lib.rs.

| File (n) | Commands (prefix `sync_folder_`) | Phone needs for | Path use |
|---|---|---|---|
| pick.rs (4) | pick | pick | desktop dialog, canonicalize, lstat, overlap: needs a SAF branch |
| | status | status | lstat/label from canon: needs branch; also OS hostname |
| | forget, set_name | forget, set-up | record only; forget must also drop row/grant |
| slots.rs (5) | slots_list, init_begin, init_commit, slot_publish, slots_prune | set-up, unlock, password change | `open_bound(canon)`: needs the Saf branch |
| session.rs (2) | session_open, session_close | unlock, all runs | open: `open_bound` |
| view.rs (5) | view, read_objects, need, locate, leaf_head | push, pull, check | sink only |
| push.rs (15) | push_begin, put_objects, obj_open, obj_write, obj_close, hash_assets, put_assets, base_read, recover, push_prepare, push_publish_root, push_verify, push_advance, repair_begin, repair_end | push, recovery, repair | app data paths only (hash/put_assets); folder via sink |
| pull.rs (16) | pull_begin, pull_add_replacing, pull_drop, pull_committing, pull_uncommit, pull_landed, choice_drop, held_side, pull_side_started, pull_item_failed, pull_advance, stage_objects, stage_read, pull_free, pull_flush, pull_probe_keys | pull, held stores | app data paths; pull_free's folder figure is None on SAF |
| gc.rs (1) | sweep | end of push | sink; phone deletes nothing |
| clean.rs (2) | clean_list, clean_apply | clean-up (optional) | sink; apply answers `phone` |
| check.rs (2) | check_begin, check_step | check | sink only |
| removed.rs (1) | removed_save | saving the delete list (optional) | desktop save dialog, `into_path`, canonicalize parent: will not work on Android as written |
| selftest_saf.rs (1) | saf_selftest | no | workspace canon |

- Capabilities: no capability file lists any `sync_folder_*` command; build.rs is plain `tauri_build::build()`, so app commands are not ACL-gated (INFERRED from Tauri's rule). desktop.json only has fs DENY globs for `.sync-folder*`, `sync-base-*`, `sync-cache*`, `sync-stage*`. android.json's fs allow scope is named `$APPDATA` subfolders only, so the page cannot read those files (no deny entries for them).
- Page gate: `desktop = isDesktopTransport()` disables the whole row on Android and shows "desktop app only" (DataSyncFolderRow.svelte:22, :44).

## Q5. App data and backup
- Location: `/data/user/<n>/io.github.yor42.risutanium/` for record, `sync-base-*`, removed log, `sync-stage/`, and also assets, database, store2 etc. (same directory). `no_backup/` is used by the SAF store, scheduled runs, reminders, exit record.
- AOSP android-36 `BackupAgent.onFullBackup` (installed SDK source, lines ~470-525): "Root dir first" backs up `getDataDir()` as ROOT_TREE_TOKEN, excluding files, databases, shared prefs, lib (handled separately) and framework exclusions. `allowBackup` defaults to true (ParsingPackageUtils :2395). Manifest sets none of allowBackup, fullBackupContent, dataExtractionRules; targetSdk 36, minSdk 24 (build.gradle.kts:51-57). TRACED.
- Over quota: the running backup is halted and rolled back, the previous one stays (BackupAgent.onQuotaExceeded doc). So cloud is all or nothing.
- UNVERIFIED (platform docs, not fetched): cloud quota 25 MB; noBackupFilesDir/cache/code_cache always excluded; on Android 12+ device-to-device transfer has no 25 MB cap, follows `dataExtractionRules` `<device-transfer>`, and `allowBackup=false` does not reliably stop it; `fullBackupContent` still governs cloud/transfer on Android 11 and lower (the source constant IGNORE_FULL_BACKUP_CONTENT_IN_D2D at FullBackup.java:105 confirms it is ignored for D2D from targetSdk 31).
- Size: not measurable from the repo. INFERRED: any install with real characters exceeds 25 MB, so those users get no cloud backup today, but do get direct transfer to a new phone (assets, database, everything except no_backup). A small fresh install fits and gets cloud restore. A rule must not turn either off.
- Keys sealed by the Keystore do not open on a new device (MC-3074 case already exists).
- Workspace grants and their store do not restore (grants are per install; the store is in no_backup).

Comparison (observations for the designer; no decision taken):
| Way | What it covers | What it costs or misses |
|---|---|---|
| Record in `getNoBackupFilesDir()` | record, so tag, root and folders, not restored or transferred | the path must come from the plugin (`noBackupDir`, store::store_path already validates it; async/blocking plugin call); all Rust users of `record_file_path(app_local_data_dir)` change on Android (pick.rs, session.rs, slots.rs, folder_fs/commands.rs, removed.rs, which also places base-side files from `record_path.parent()` for the removed log at removed.rs ~157). Base files still travel |
| Rules excluding named files | the named files | needs both XML forms (API 24-30 and 31+); paths are literal, no wildcard (FullBackup.extractCanonicalFile), so generation- and folder-id-named `sync-base-*` cannot be named one by one, only a directory; record name is fixed and can be named. Nothing else is taken away if only excludes are written (UNVERIFIED) |
| Device-bound second file in no_backup that the record must match | restored record is detectably foreign; no manifest change; all other backup behaviour unchanged | one more file and state (missing or mismatched), and a decision on what a mismatch does (new tag; keep or drop root/base) |
- Note: with a `saf:` key canon the restored record finds no row and no grant, but the device tag and base files would still be restored, so tag reuse is still open (handoff item 6).

## Q6. Interrupted runs
- Kill during push: in the folder, own temps `tmp/<tag>...`, possibly published packs without a root, or `tmp/<final name>`; locally base record with pending push and table files. Kill during pull: pending pull in the base record, `sync-stage` directory, partly written assets/sides. Rust session and run lock die with the process (renderer loss always relaunches or kills, MainActivity exitProcess = killProcess). TRACED.
- Next start: nothing by itself. Next Sync: `recover` (push.rs run_recover_at :1865) removes stale tables, own temps, orphan stages, classifies a pending push; the page's pullRecovery handles a pending pull.
- Flush after an interrupted pull: `pull_flush` -> `ops.sync_files` then `sync_dir` per directory (pull.rs:990). The #2884/#3029 batching overrides `sync_files` ONLY on Windows (durable_write.rs:273, writeback::commit_unsynced, one drive flush per folder where the volume allows). Android uses the default: open-for-write + `sync_all` per file, one after another; `sync_dir` = open + fsync, which is used on Android already (works for app-private dirs; not measured for this).
- What limits it: one fsync per file on the phone's flash; 450,000 files unmeasured on Android (the Windows per-file path took about 525 s).
- Options present in the code base (INFERRED, unmeasured): `writeback.rs` already has `sync_concurrently` (worker threads) and a `sync_file_range` kick for linux/android; `libc` is a dependency of Android builds. `syncfs` has no use in the tree; bionic exports it from API 28 (UNVERIFIED) so minSdk 24 would need a raw syscall or dlsym as the kick does, and `syncfs` reports write errors only on newer kernels (UNVERIFIED) - it would need the same "every result checked" proof the Windows way has. Directory fsync alone does not flush file data.

## Q7. Keep-alive and #2806
- `withBusy('sync')` wraps syncRun, syncPull, syncPush, syncCheck, syncClean, devSyncSandbox -> `beginBusy` -> in-flight `busy` token (busyActions.ts beginBusy) -> keepAliveService starts KeepAliveService (state `working`). Native stage loops are IPC calls inside those runs, so covered. Set-up (init, password derivation), pick, password change, rename and forget are not under `busy`. TRACED (password change: by grep, no withBusy there).
- Limits: `busy` token self-releases after 2 h (BUSY_TOKEN_MAX_AGE_MS; restores get 24 h), after which the service stops while the run continues. `onTimeout` (API 35 dataSync limit) stops the service and tells the page (KeepAliveService.kt:456). `START_NOT_STICKY`, `stopWithTask="true"`: a swipe from recents ends it. The 6 h per 24 h figure is UNVERIFIED (docs).
- No wake lock and no keep-screen-on for sync: the partial wake lock is for native import/export/restore copy (KeepAliveService.kt:687-707), keep-screen-on only for `backupLoad`. With the screen off the page-driven loop may stall. INFERRED.
- #2806 (PR #3092): per Agents/stages/2806/STAGE_HANDOFF.md:18 the TypeScript is shared; the platform must give IndexedDB honouring `durability:'strict'`, a localStorage that reaches disk in write order (receipt in sideDurable.ts), the existing file flush and `held_side`. The vectors are files and go through `pull_flush`. Whether the Android WebView versions in use meet the first two is not verified.

## Blast radius and load-bearing accidents
- Gated commands to open one by one: 53 (search above). Callers of `bound_canon`: folder_fs/sync_fence.rs, slots.rs, plus `record_file_path` users in pick.rs, session.rs, slots.rs, folder_fs/commands.rs:457.
- Accidents that hold today and break with a SAF folder: (1) Android fence is safe only because no sync folder exists; (2) `status` label works only because canon is a path; (3) `bound_canon` consumers use `has_root()` filtering, so a `saf:` canon would be "no sync folder" for the desktop-style fence; (4) the test `only_test_files_build_the_saf_variant...` pins the opener (handoff item 3).

## Uncertain / observations that would settle
- Stuck `busy` after a page reload on Android: start a Sync on a device, reload the page, press Sync again.
- Backup and transfer behaviour, quota, D2D with/without rules: official pages, or `adb shell bmgr` on a test phone.
- Workspace-forget revoking a same-tree grant: covered by design if the sync tree is a store row; otherwise needs a device check.
- Flush time on a phone; IndexedDB strict durability in the WebView.

## Incidents
- The nested `web-fetch` dispatch for Android documentation was blocked by the dispatch-registration hook. It was not retried or worked around; local AOSP sources (Android SDK android-36) were used instead and the rest is marked UNVERIFIED. No scratch files besides this report, except two temporary name lists /tmp/ts.txt and /tmp/rs.txt in Git Bash's tmp.
