STATUS: PLAN READY

# #1033 Rust Slice 1: native thin task for the `.bin` import asset copy (Android and desktop) - plan r3

Designer plan r3 (2026-11-30). Seeded with plan r2 (worktree `Agents/stages/1033/PLAN.md`), Gate 1 round 2 `[REJECT]` (`%TEMP%\risu-1033\gate1-report-2.md`: 1 SUBSTANTIVE, 5 EDITORIAL; round 1 all CLOSED) and `Agents/mc/1033.md` (MC-5480..5489, MC-pending Q-R2-1). Snapshot: worktree `.claude/worktrees/1033-slice1-plan` at origin/main `6e4ca5df1` (`git log -1`; untracked only `Agents/mc/1033.md`, `Agents/stages/1033/`). Crate facts from the main checkout's untracked `src-tauri/Cargo.lock` (tauri 2.12.1, plugin-dialog 2.8.1, plugin-fs 2.6.0, wry 0.57.1); std from rustc 1.98.1. Read-only; nothing built or run. Labels: V = read in source (r1-r3), I = inferred, E = estimate. Headings changed in r3 carry "(r3)".

## Summary (r3)

- Mechanism unchanged: one thin Rust job per import holds the picked document, lists headers and copies the asset ranges of a full page-built plan into `assets/` through the existing key rules and temp+sync+rename write. Asset bytes do not cross the invoke bridge during the copy (MC-328 1 as read by MC-5488). The page keeps every container rule, routing, fold grouping, the held decision and the commit.
- Stages (r2): A0 (TS) -> Spike (Note 9, never merges, MC-5489) -> A (Rust engine, URI arm) -> B (Android wiring, platform-neutral reattach, close rules) -> C (Android keep-alive) -> D (desktop path arm). D depends on A and B.
- r3 fixes finding 1: each plan entry carries a page-computed fold-group id (`foldAssetKey`). Any worker split routes by it, never by Rust's `route_key`; within a group the last plan entry stays. A folding FileOps fake guards the sequential default and the workers branch.
- r3 applies EDITORIAL 2-6: SP1 measures arm/launch order with a decidable branch, launch criterion GET_CONTENT; held judge built before routing; close refused `busy` while copying; T10 hooks the closing `fstat` on the source; citations fixed.
- Q-R2-1 settled (MC-pending: nothing new shown, phase log only). No open product question. R1 lives in PR B's device rows and stage handoff.

## r3 changes

| Input | Answer in this plan |
|---|---|
| G1r2-1 SUBSTANTIVE: workers group by `route_key` without NFC | "Header listing and plan" (fold group); "Copy"; SP2; parity rule; I13; S20; T4, T5, TG1, TG2; M34, MG1, MG2; risk 13 |
| G1r2-2 arm/launch order, launch criterion | SP1 timestamps, branch SP1-inverted; "Android source" criterion; K1; M44; risk 2 |
| G1r2-3 pre-PONR order, judge, names | "Header listing and plan" (order, no-judge rule, pipeline precondition, name source); I4, I5; TJ1, MJ1 |
| G1r2-4 close on a copying job | "Job states and close rules" (refused `busy`); I10; T12; MX1; risk 14 |
| G1r2-5 T10 closing `fstat` hook | T10 (fake source); M16 |
| G1r2-6 citations | "Android keep-alive" (KeepAliveService.kt:147-149, 262-271); `src/ts/importSource.ts` |
| Q-R2-1 answered (MC-pending) | "Page outcome and fallback"; "Decisions settled"; Status line |
| R1 location | "Device and PC rows"; Open item removed |

Mechanism check (second consecutive rejection, AGENTS.md). The fold-group finding is a bounded correction, not a mechanism defect. Its cause is that the optional workers branch borrowed a Rust grouping rule (`route_key`, asset_batch.rs:288-299, V) weaker than the page's `foldAssetKey` (assetBatchPipeline.ts:103-105, V); the sequential default already writes in plan order, so the last fold member wins on any file system. The fix single-sources the fold on the page, which is the mechanism's own principle (the page owns container and naming rules, Rust executes a plan), and Rust needs no Unicode code (no `unicode-normalization` in Cargo.lock, V). The two rejections had unrelated causes (r1 lifecycle and guards; r2 one parity edge in an optional branch), and neither touches the thin job, the Rust listing with page cross-check, assets before commit or the native guards; Gate 1 round 2 says the same. Moving names into Rust would duplicate the container rules A0 keeps in one place.

## Requirements and scope (r3)

In scope: MC-328 1/2/4 (as read by MC-5488); MC-326 9 as amended by MC-5485/5486 (Android plus Windows, macOS, Linux desktop); MC-326 4 with D7 on Android (dataSync service plus a PARTIAL wake lock only while Rust reports copying, MC-5483); D5 = MC-5410 (assets before commit, no journal); D8 = MC-5410 (JS fallback, shared vectors); MC-326 8 unchanged (`confirmImportScale`, backuplocal.ts:2376; desktop free space unix-only, free_space.rs:18, 34); MC-5489 spike; MC-pending (Q-R2-1).

Out of scope: RP-first and keeping the previous profile (MC-326 5/10); native export and D6; `.rtb` restore through the native copy; hashing; the resume-or-discard prompt and record (MC-5482); removing the page walk (MC-5488, follow-up); a desktop boot import (`routeBootPickedBackup` stays JS); desktop OS-opened files (characterCards.ts:142-149); a desktop sleep inhibitor.

Parity rule (r3): for every input, the native route produces the same `facts.assets {written, present, skipped}`, skip-report order, stop messages and outcomes, and the same bytes under the same `assets/` keys as the JS route (backuplocal.ts:2584-2866) on the same host. A listing disagreement before the PONR closes the job and runs the JS route, so pre-PONR stops come from the JS route itself. Write order across fold groups is not part of the rule; within a fold group (the page's `foldAssetKey`) the last entry in plan order is what stays, as the JS route serialises fold collisions in file order (assetBatchPipeline.ts:328-339, 444-458, V).

## Stages (r2)

| Stage | Content | Merges | Depends on |
|---|---|---|---|
| A0 | TS only: shared vectors and generator test, pure `nativeImportPlan.ts` (fold-group ids, r3), the inline JS loop calling it, `listedSize`; T3, T4 | yes, CI-covered | - |
| Spike | Note 9 diagnostic build, synthetic data (MC-5489) | never | A0 vectors (optional) |
| A | Rust engine: pure core, file-backed source, URI open, sample, list, plan, copy, status, close; sweep exclusion; no path command | yes | Spike outcomes |
| B | Android page wiring (opened route first, then capture), identity and cross-check, platform-neutral reattach, close rules, busy entry, sweep flag, reattach card (en plus 7 locales) | yes | A |
| C | Android keep-alive: WAKE_LOCK, wake-lock policy, native stop guard, JNI | yes | A (B for device rows) |
| D | Desktop: path arm and `native_import_open_path`, dialog branch, `routePickedSource`, PC rows | yes | A, B |

No stage that can start a job merges without the code that closes one after a reload (B carries both). Each stage writes `Agents/stages/1033/STAGE_HANDOFF.md` (MC-3621).

Evidence rule for Rust PRs (A, C, D): host `cargo test` output for the touched modules, and `cargo check --target aarch64-linux-android` (`ci.yml` compiles no Rust; `.github/workflows/rust-check.yml` runs Linux `cargo check --all-targets` and `cargo test --lib` only when `src-tauri/**` changes, is not a required check and does not build the Android target; corrected 2026-12-01, the plan said "CI compiles no Rust"). Beside the MC-5486 limitation: the unix open pattern ran on device in Slice 0's N5-path row (inherited), and the Android check compiles the `cfg(unix)` arm. A WSL run is optional extra evidence (not checked).

## Spike (r3; MC-5489)

Branch from the Slice 0 probe pattern (`91644f3bc`), never merged, synthetic data, Note 9 only (Fold 7 never; Tab S9 only if asked); adb touch on the native picker allowed for this spike only. The APK recipe records the resolved wry and tauri versions. Result file under `%TEMP%`; findings become a dated `Agents/` findings file through the session.

- SP1 (Q-A, capture; r3). Override `startActivityForResult(intent, requestCode, options)` in MainActivity to log each launch's request code, intent action and a monotonic timestamp; log the arm's main-thread arrival with its timestamp; log `onActivityResult` after `checkedActivityResult`. About 10 picks in Load Backup by adb touch in LISTENER mode (default, P15); each captured URI goes to the probe's URI open, 4 KiB at 8 offsets compared with the page `File` slices; then `location.reload()` and open the same URI again. Providers: Downloads and internal storage (MC-328 3). Also log one export save-picker launch's action.
  - SP1-pass (every launch after its arm, request code seen, action GET_CONTENT, URI in `data.data` or one clip item, bytes match on both providers): request-code-paired capture in B.
  - SP1-inverted (as pass, but some launch reached the main thread before its arm): B keeps the pairing and changes the order step. Option (i), preferred: the page awaits the arm's reply before `input.click()`, if SP1 shows the chooser still opens after that round trip on every pick. Option (ii): the policy also pairs an arm with a GET_CONTENT launch at most 2 s before it (widened to the largest recorded gap plus margin if larger). K1 and MA1 follow the option.
  - SP1-unpaired (result and open fine, launch not seen through the override): B binds the token to the next result after the arm (still token-bound, cleared on new page or arm, no wall-clock expiry); weaker pairing recorded in B's risks.
  - SP1-fail (no URI, or open or bytes fail on a provider): B ships the opened route only (S2), and MC-5480 returns to the maintainer. C, D unaffected.
- SP2 (Q-B, real-shape rate; r3). About 4,000 ranges near 90 KB (probe range cap 4096, inherited), temp+sync+rename per file, screen on; ms per file and MB/s against today's JS import of the same fixture.
  - Native at or above about 3x the JS rate: A stays sequential.
  - Below: A adds workers routed by the plan's fold-group id (never `route_key`), each group in plan order on one worker; TG2 and MG2 apply; D3 re-measures.
- SP3 (Q-C, walk cost). Today's JS import of the 1.6 GB fixture; `walked, N entries` (backuplocal.ts:2324, V) for picked and opened routes; scaled to 32 GiB (E). Under about 10 % of projected native wall time: keep the page walk (MC-5488). Above: lane A schedules page-walk removal as a follow-up after B; Slice 1 scope does not change.
- A0 may merge before the spike; A waits for SP2's branch, B for SP1's.

## Approach (r3)

### Android source (PR B; MC-5480; r3)
- Load Backup is `loadBackupFromPicker` with a hidden `<input type=file>` (backupRouter.ts:286-328; settingsRestore.ts:49, 114). The opened-file route already has a `content://` URI (backuplocal.ts:2037-2113; src/ts/importSource.ts:269-278) and is wired first (S2).
- Capture (`ImportPickCapture.kt`, pure policy, plus hooks in `MainActivity.kt`):
  - The page creates a 128-bit token, posts `arm(token)` without awaiting and calls `input.click()` in the same turn, so the user activation is not spent on a round trip (I). The arm (WebMessageListener) and the chooser (WebChromeClient) reach Kotlin on separate channels, so their main-thread order is not guaranteed (I, Gate 1 round 2); SP1 measures it and SP1-inverted changes this step if needed.
  - Launch criterion (r3): a launch counts only if its intent action is `Intent.ACTION_GET_CONTENT`. wry launches `fileChooserParams.createIntent()` through `launchActivityForResult` and a `StartActivityForResult` launcher (RustWebChromeClient.kt:407-419; WryActivity.kt:50-53, 124-128; V); GET_CONTENT from `createIntent()` is platform behaviour (I; SP1 records it). Every launch, including the dialog plugin's save picker, passes the override, which is the only hook (`launchActivityForResult` is final). A non-GET_CONTENT launch neither binds nor consumes the arm.
  - Kotlin binds the token to the next GET_CONTENT launch within 10 s after the arm (on SP1-inverted (ii) also one up to 2 s before). The window covers message ordering only, not browsing time. An arm with no launch in the window binds nothing.
  - Only the result with that request code is captured, after `checkedActivityResult` (MainActivity.kt:290-303, V; PickerResultPolicy.kt:40-67): `data.data`, or the single clip item when `data.data` is null (RustWebChromeClient.kt:419-434, V). Several items capture nothing.
  - `take(token)` returns the URI once and clears it; a wrong token gets nothing; a new arm replaces earlier arm and capture; `onWebViewCreate` clears both beside `AppUpdateService.shared.newPage()` (MainActivity.kt:317, V), so a recreation loses the capture and the JS route runs. No wall-clock expiry on the result.
  - Both bridge modes: a `HostMessageListener` command (async reply) and the legacy host object (BridgeScope.kt:30-34; MainActivity.kt:321-341).
  - Silent-fallback evidence: phase note `native source: none captured`, and release-check row R1.
- Rust `native_import_open_uri(uri)`: the pure core calls `export_append::check_target(uri, own)` (export_append.rs:22-46, V: empty, over 4096 bytes, NUL, non-`content`, no host, non-canonical, not foreign) before any open, then opens read-only through `app.fs().open(FilePath::Url, read)` on a blocking worker; `app_data_dir()` resolved once; size from `fstat`.

### Desktop source (PR D; MC-5485..5487; r2, condensed)
- Page: in `loadBackupFromPicker` when `isTauriDesktop` (tauriDesktop.ts:10), plugin-dialog `open` with the `backupPickerAccept` extensions (backuplocal.ts:1963-1965); `null` gives `canceled`; a dialog error falls back to the DOM picker. Then `openDesktopImportSource(path)` (src/ts/importSource.ts:269-278) and `routePickedSource` = `routeOpenedBackup` (backupRouter.ts:257-279) plus `firstRun` and `card`; `completeFirstSetup` (backuplocal.ts:2180) widened to a `picked` source; `.rtb` via `pickedRtbOfSource`; source closed in a `finally`. `OpenedBin.native?: {kind: 'contentUri', uri} | {kind: 'path', path}`.
- MC-5487: the desktop JS fallback and `.rtb` restore read through plugin-fs; P4 measures. No capability, schema or fs-scope change (dialog pick enters the runtime scope, plugin-dialog commands.rs:203-214; local-origin commands skip the ACL, tauri webview/mod.rs:2051-2080; Gate 1 verified).
- Rust `native_import_open_path(path)` (PR D only): absolute, NUL-free, `app.fs_scope().is_allowed(path)` (plugin-fs lib.rs:588-594; desktop `Fs::open` has no scope check, desktop.rs:36-43), canonical path not under `app_data_dir()`. Unix (Slice 0 pattern): `symlink_metadata` regular file, read-only open, after-open regular file, `dev`/`ino` equal. Windows: `symlink_metadata` regular and not a link; plain read-only open, default share mode (MC-5487), no `FILE_FLAG_OPEN_REPARSE_POINT`; after-open regular file; no stable identity (`file_index` unstable, std os/windows/fs.rs:584-603), so identity rests on size, 8 samples and the listing cross-check. Reads `seek_read` / `read_at`.
- Desktop keep-alive: none (no keep-awake code in `src/**` or `src-tauri/src/**`; closing the window kills the job as it kills a JS import).

### Job states and close rules (r3)
- States: `opened` -> `listed` -> `planned` -> `copying` -> terminal (`done`, `changed`, `sourceRead`, `failed`), forward only. A random 64-bit job token names the job in every command; a stale token is refused `noJob`.
- One slot per process (a process static the PR C JNI can read, as lib.rs:561-607 reaches its registries; `.manage` holds a reference). An open while `copying` is refused `busy`. An open while a non-copying job exists closes it first (log line) and proceeds; its page then gets `noJob` and refuses before the PONR, or has nothing to commit after it.
- `native_import_close` (r3, finding 4): refused `busy` on a `copying` job, which continues; closes in any other state. Rust has no stop-between-files path: a copy ends only at terminal (MC-5481, MC-5484). Callers: the importing page (pre-copy exits, or after terminal) and the reattaching page (pre-copy or after terminal). No `pagehide` or `finally` closes a copying job; process death ends it.
- Importing page: any exit before `native_import_copy` closes the job. After the copy starts it polls status every 500 ms; at terminal it reads the facts and paged `invalid` entries, calls `native_import_close`, and only then runs the opened-file check, inlays (backuplocal.ts:2873-2890) and commit (2894-2970).

### Header listing and plan (r3)
- The page walk is unchanged (`indexBackupEntries`, backupContainer.ts:332-429, V); it refuses a marker and a truncated tail first (backuplocal.ts:2352).
- `native_import_list(job, cursor)`: Rust walks headers from the cursor (u32 LE name length, name, u32 LE data length, body; backupContainer.ts:86-106, V). Pages of at most 4096 entries and 1 MiB of names; each entry gives offset, name length, data length and raw name bytes (base64); `next`, `end`, or `truncated` when a header or body runs past `fstat`. Checked u64 arithmetic. Rust keeps per ordinal offset, lengths and a 64-bit name digest under a per-job random key. At copy time the header and first body piece come in one positioned read.
- Page cross-check against its index: same count and order, equal offset, name length and data length; Rust `end`; no listed name that `decodeEntryName` turns into `BACKUP_ENCRYPTION_MARKER_NAME` (backupContainer.ts:40-47). Any disagreement closes the job, notes the reason in the phase log and runs the JS route, which gives its own stop message if the file changed.
- Name source (r3): routing names come from the Rust listing's raw name bytes through `decodeEntryName`, because the page index keeps no name above 64 bytes (backupContainer.ts:225-230, 365-369, V); the JS route likewise takes the name from the copy-time header re-read (backuplocal.ts:2633, V).
- Held judge (r3): the native route runs only where the JS route has a Tauri asset pipeline (`createRestoreAssetPipeline` non-null: batch write mode and store kind `tauri`, backuplocal.ts:555-568, V). There, entries above `batchBytes` are streamed and judged by `judgeStreamed` (size, then bytes; binAssetHeld.ts:238-250, V), so `judgeBytes`' `> smallLimit` branch (211) never separates the routes. The page builds the judge under the JS route's own condition (backuplocal.ts:2540-2556, V): held listing `tauri` and `exportTauriPieceSource()` non-null (read-only, assetPieces.ts:50-62, V). With no judge every `compare` is false, as the JS route then writes everything.
- Routing in the pure `nativeImportPlan.ts` (A0), shared with the inline JS loop, in file order (backuplocal.ts:2643-2677, V): inlay parts to the collector; oversize entries `tooLarge`; database and cold entries skipped; pack names dropped; for an asset `key = 'assets/' + name`, `noteAssetWrittenThisPage(key)`, then `compare = heldJudge.observe(key) && heldJudge.listedSize(key) === dataLength`. `observe` runs for every asset key in order (binAssetHeld.ts:200-207, V); `listedSize` is a new read-only accessor over `sizes` (169-175), matching the JS judges' size tests (211, 238).
- Fold group (r3, finding 1): the planner gives each asset plan entry `group`, a dense u32 assigned in plan order (a new `foldAssetKey(key)` gets the next id; later members reuse it). `foldAssetKey` is the JS route's own collision fold (NFC, upper, lower, NFC), so Rust needs no normalization rule. The inline JS loop ignores `group`.
- `native_import_plan(job, [{ordinal, key, compare, group}])` in pages. Rust checks strictly ascending, listed ordinals and key length. Rust does not check `group`: a wrong id can only misorder writes within the page's own collision set, never widen where they land (I2 per key).
- Memory bound: the job accounts listed entries (24 B each), plan keys (bytes plus 20 B each) and the invalid list; over 192 MiB accounted (E: about 52 MB for the 383,742-asset census at a mean key near 90 B; D3 records RSS), `list` or `plan` answers `overBound`. A single name over 64 KiB also answers `overBound`. The page closes the job, notes `native route: over bound (N bytes)` in the phase log and runs the JS route before the PONR; nothing new is shown (MC-pending).
- Point of no return (r3 order): tab-lock guard check (backuplocal.ts:2491-2493); native open and identity; Rust listing and cross-check; held listing (2496) and judge build (before the PONR on the native route only); routing and plan; `progress.lockCancel()` (2502); `assetDeletionSettled()`, `writeMayHaveBegun = true` (2526-2527); `native_import_copy(job)`. Everything before only reads, as foreground work under the existing card. The JS route's order is untouched.

### Copy (Rust worker; r3)
- One `std::thread` per job, sequential in plan order by default. On SP2's workers branch, a pure `group_queues(plan) -> Vec<Vec<usize>>` seam groups entries by the plan's `group` (the shape of `write_entries`' grouping, asset_batch.rs:303-316, keyed by `group`); workers pull whole groups and write each in plan order; `route_key` is not used. Either way the last plan entry of each fold group is renamed last. One reused 1 MiB buffer per thread.
- Per entry: read header plus first piece at the listed offset; header length or name digest differs -> `changed`, later entries unwritten. No marker logic in Rust (a header equal to a listed header the page cleared cannot be the marker).
- `compare` set: target must be a regular file (`FileOps::is_file`, durable_write.rs:143-153) of exactly `dataLength` bytes, byte-equal -> `present`; any doubt writes. The compare handle is dropped before any write of that key (Windows `rename` is `MoveFileExW`).
- Write: `prepare_put` (asset_batch.rs:160-168, V) and `ungated_write_refusal` (store2_gate.rs:148-156, V), then `write_one_streamed` beside `write_one` (asset_batch.rs:263-284): `risu-write-<16hex>.tmp`, `create_new`, 1 MiB pieces, `sync_all`, `rename_with_retry` (durable_write.rs:219-239). `DirState` records touched and created directories. A refused key is `invalid(reason)` and the job continues; a write error fails the job.
- End: touched directories and created parents flushed (failure reported, not fatal), then the closing `fstat` re-check on the `RangeSource`; only then `done`. `fstat` also every 256 entries (`changed`); a short read gives `sourceRead`.
- Sweep exclusion: `app_fs_sweep_write_temps` (lib.rs:385-394, V) passes `StartupSweep::take_or_walk` (app_fs.rs:311-315, V) a walk that omits the `assets` key while the slot holds any job. The process-start walk (app_fs.rs:276-294) runs before any job exists and is unchanged. The bootstrap comment (bootstrap.ts:126-136) gets one sentence.
- `native_import_status(job?)`: state, counts, bytes copied, current ordinal, paged `invalid`. No events.

### Page outcome and fallback (PR B; r3)
- Outcome mapping (backuplocal.ts:2827-2866): `done` -> `facts.assets` merged with the page's `tooLarge`/`invalid` by ordinal; `changed`/`sourceRead` -> `backupFileChangedWhileReading` and `refused()`; `failed` throws. `storeImport.ts` untouched.
- The JS route runs when: not a Tauri app; no batch write mode or store kind not `tauri`; no native source; command missing or open refused; identity (size, 8 samples) or cross-check fails; `overBound`. Never on `busy` (I6). Fallback reasons go to the phase log only; no new person-facing text, so PR B adds no fallback strings (MC-pending).

### Reload reattach (PR B, platform-neutral; MC-5481; r2)
- At boot on a Tauri app, `native_import_status()` is read before store2 maintenance installs (bootstrap.ts:118-137): none -> nothing; pre-copy -> close at once, no card, no busy; `copying` -> set the sweep flag, open a `backupLoad` busy entry (backupWorkGuard.ts:25; launchTarget.ts:81), show a progress card, poll; at terminal the card says the import was interrupted, the previous profile is intact, and picking the same file again finishes it (no speed promise); then close, clear the flag, end busy; terminal (unclosed) -> the same card, then close.
- A superseded WebView is retired right after its replacement is installed (MainActivity.kt:305-344, V), and `location.reload()` reuses the WebView. A reattaching page never closes a `copying` job (Rust refuses it, r3).
- I7: the asset sweep's live `shouldStop` (maintenance.ts:90, 145) is true while this page's synchronous native-job flag is set (set on open and reattach read, refreshed by polls, cleared on close, re-read before a sweep).
- Interim before C: a reloaded page's boot stop may stop the Android service mid-copy (keepAliveService.ts:724-729, V); the reattach's busy entry starts it again. C closes the gap.

### Android keep-alive (PR C; MC-5483; r3)
- `android.permission.WAKE_LOCK` (AndroidManifest.xml:3-9 has none). JNI `nativeImportCopiedBytes(): Long` (-1 when nothing is `copying`, else bytes copied; no I/O; -1 on panic, as lib.rs:556-607).
- Wake lock (pure `NativeImportKeepAlive.kt`, 15 s poller in `KeepAliveService`): one PARTIAL lock with `setReferenceCounted(false)`; acquired with a 60 min timeout when copying is seen, re-armed only when copied bytes advanced; released at the first poll that sees no copying job, and in `onDestroy` and `onTimeout`.
- Native stop guard: KeepAliveBridge's page `stop`, `stopAfter`, `stopAfterWithOutcome` and the delayed stop (KeepAliveBridge.kt:66-138, V) mark a deferred stop while `nativeImportCopiedBytes() >= 0`; the poller runs it at the first inactive poll; a page `start`/`startState` clears it. Exception: a page stop after a Stop tap (entered in `enterStopTap`, KeepAliveService.kt:147-149, V; Stopping timer `syncStoppingTimer`, 262-271, V) is honoured, as on the JS route (keepAliveService.ts:701-712). Unaffected: `MainActivity.onDestroy`, `onTimeout`, NO_PAGE (KeepAliveService.kt:225-227), `RendererLoss.stopKeepAlive`. No page-side boot-stop change.

### Failure and rollback (D5)
Assets come before the commit; the previous profile is untouched until then. On failure, stop or process death, renamed assets stay as orphans for the aged sweep; temps go at the next process-start sweep (app_fs.rs:271-294). No target is ever partial. No journal.

## Expected files (r3)

- A0: `src/ts/drive/nativeImportPlan.ts` (new, pure, fold groups); `backuplocal.ts` (loop calls it); `binAssetHeld.ts` (`listedSize`); `src/ts/drive/tests/binGoldens/native-copy/{vectors.bin, vectors.json}` (`plan` carries `group`), README row, named generator test (harness folder never run). About 260 + 420 test lines (E).
- A: `src-tauri/src/native_import.rs` (new; `group_queues` only on the workers branch; about 760 + 1,100 test lines, E); `asset_batch.rs` (visibility, `write_one_streamed`, ~80); `app_fs.rs` (walk filter, ~20); `lib.rs` (mod, manage, 7 handlers; sweep command passes slot state).
- B: `src/ts/drive/nativeImport.ts` (new); `backuplocal.ts` (pre-PONR 2491-2502, judge build, copy branch 2530-2866); `backupRouter.ts`; `maintenance.ts`; `bootstrap.ts`; reattach card, `en.ts` plus 7 locales (translator, MC-058); `ImportPickCapture.kt`, `MainActivity.kt`, `HostMessageListener.kt`, legacy host object; Kotlin JVM and TS tests.
- C: `KeepAliveService.kt`, `KeepAliveBridge.kt`, `NativeImportKeepAlive.kt`, `AndroidManifest.xml`, `lib.rs` JNI; Kotlin JVM tests.
- D: `native_import.rs` (path arm, ~120 + 250 test), `lib.rs`; `backupRouter.ts`, `backuplocal.ts`, `nativeImport.ts`; tests.

Total about 2,650 + 3,450 test lines (E).

## Invariants and compatibility (r3)

- I1: on the native route asset bytes never cross the invoke bridge during the copy; only names, 8 x 4 KiB samples, counts and reasons. The page walk still reads the whole file before the PONR (MC-5488).
- I2: every native write goes under `assets/` through `prepare_put` plus `ungated_write_refusal`.
- I3: a target is old, absent or complete; temps carry the sweep name; directories are flushed before `done`.
- I4 (r3): an entry is skipped only on exact length and bytes, only when `observe` cleared it and the listed size equals its length; with no judge nothing is skipped.
- I5 (r3): open, identity, listing, cross-check, held listing, judge build, routing and plan precede `lockCancel`; nothing is written before the PONR.
- I6: one job per process; no open while `copying`; no JS import asset write while `copying` (ordinary page asset writes continue).
- I7: no asset GC sweep deletes while this page's native-job flag is set.
- I8: no persisted state, no format change (MC-175, MC-223, MC-350, MC-5482); upstream-to-fork import works on both routes; export untouched.
- I9: the desktop path arm opens only a runtime-scope path, never under app data; no sharing lock.
- I10 (r3): the importing page closes the job before any inlay write or commit; an existing job implies its page has not begun the commit; a `copying` job cannot be closed.
- I11: no temp sweep of this process removes an `assets/` temp while the slot holds a job.
- I12: the wake lock is never held after the first poll with no copying job; a page stop never ends the service during a copy, except after a Stop tap.
- I13 (r3, new): entries of one page fold group are written in plan order by one thread, so on any file-system fold (case, normalization, both, none) the group's last plan entry stays; Rust never groups by its own fold.
- Security: Android: read-only open of a URI that passed `check_target`; a token-bound, request-code-paired capture of a GET_CONTENT launch after `checkedActivityResult`; WAKE_LOCK (D7); a read-only JNI number. Desktop: no capability change; Rust no wider than the page's plugin-fs reach; `native_import_open_path` registered only with its caller (PR D).

## Acceptance scenarios (r3)

- S1. Android Load Backup (capture) on the native route: assets byte-equal to the JS route, same facts and skip report, no asset-byte invoke.
- S2. The Android opened-file route uses the native path.
- S3. A file changed mid-copy gives `backupFileChangedWhileReading`; nothing replaced.
- S4. A listing disagreement (lengths, offsets, count, truncation, marker name) closes the job and the JS route gives its own result.
- S5. Refused names are reported `invalidName` in file order.
- S6 (r3). Held identical assets are `present`; fold collisions and listed-size mismatches are written; with no judge everything is written.
- S7 (r3). Identity mismatch, missing command or `overBound` takes the JS route with the same result and nothing new shown.
- S8. Cancel before the PONR gives `canceled`, nothing written, job closed; after it Cancel stays refused (MC-5484).
- S9. A write fault or process death leaves no partial target; temps reclaimed at next process start; previous profile intact.
- S10. Android screen off, cable out: no progress stall over 5 s; no app PARTIAL lock within 15 s of the end.
- S11. A reload mid-copy: the job ends `done`, busy held, card asks for a re-pick; on Android with C the service is not stopped during the copy and the lock is released after it.
- S12 (r3). Open while copying is refused, no JS fallback; open while a non-copying job exists closes it and proceeds; close while copying is refused and the copy finishes.
- S13. The asset GC sweep deletes nothing during a job; the reload temp sweep leaves the job's temps.
- S14. Web and Node keep the unchanged JS route.
- S15. Desktop Load Backup (Windows, macOS, Linux) through the OS dialog uses the native route with S1's result; `.rtb` and first-run restore picked the same way behave as today.
- S16. A reload during pre-copy or after terminal never leaves imports refused.
- S17. A desktop path outside the runtime scope, under app data, relative, a link or a directory is refused and the JS route follows.
- S18. No inlay write or commit before the job is terminal and closed.
- S19. A URI the export rules refuse is refused before any open.
- S20 (r3, new). Fold collisions (NFC/NFD pair, case pair) leave the later entry's bytes on a file system that merges them, as the JS route does, sequential or with workers.
- S21 (r3, new). Only a GET_CONTENT chooser launch after an arm is captured; a save-picker launch is not.

## Required tests (r3)

Pre-fix base for reproducers: origin/main `6e4ca5df1`. Every reproducer is DESIGNED, NOT DEMONSTRATED. Tests of new modules cannot run pre-fix (absent module = import failure), so they are guards; mutants prove they bite. Rust tests run on the Windows host; `cfg(unix)` tests run on no available host (MC-5486). No test pins write order across fold groups; TG1/TG2 pin plan order within a group; reports compare by ordinal.

| id | stage | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|---|
| T3 | A0 | S1 | compatibility guard (passes before and after) | JS route on `vectors.bin` equals `vectors.json.expected` | vectors |
| T4 (r3) | A0 | S1/S6/S20 | guard | Planner equals `vectors.json.plan` including `group`: NFC/NFD pair and case pair each share one group, others singletons, ids dense in plan order; BOM name, pack, inlay, cold, database, listed-size mismatch with `compare` false; no judge -> all `compare` false | vectors |
| T21 | A0-D | S14/S15 | compatibility guard (passes before and after) | Existing import, held-skip, opened-restore, `.rtb`, router, first-run, settings-restore, `keepAliveService` TS tests; Rust asset_batch, durable_write, app_fs, fs_boundary_tests, store2_gate stay green | existing |
| T5 (r3) | A | S1/S20 | guard (Rust) | Copy of the plan in a temp dir. Expected per host fold group: the test probes the dir (write `Aa`, stat `aA`; write an NFC name, stat its NFD form); for each multi-member `group`, keys the host merges hold the last member's bytes, unmerged keys their own; singletons hold `vectors.json.expected` bytes | vectors via `CARGO_MANIFEST_DIR` |
| TG1 (r3, new) | A | S20 | guard (Rust; sequential, and workers if shipped) | Full copy through a folding FileOps fake (in-memory; a test map makes the NFC/NFD pair one file and the case pair one file, as APFS): each merged file holds the later plan entry's bytes; its renames are recorded in ascending plan ordinal | fake FileOps, vectors plan |
| TG2 (r3, new) | A | S20 | guard (Rust; workers only) | `group_queues` on the vectors plan: each fold group in one queue, in plan order; precondition assert that the NFC/NFD pair differs under `route_key`, so MG2's split is deterministic | vectors plan |
| T6 | A | S3 | guard (Rust) | Header length, name digest or size change stops `changed`; later entries unwritten | fake `RangeSource` |
| T7 | A | S4 | guard (Rust) | Listing of `vectors.bin` equals the page index; page bounds (4096, 1 MiB), cursor resume; truncated tail; a name length past end gives `truncated`, no panic | vectors, fake source |
| T8 | A | S5 | guard (Rust) | Keys outside `assets/` and `assets/../x` refused; reported `invalid`, job continues | none |
| T9 | A | S6 | guard (Rust) | Identical -> `present`, no write; last byte differs, size differs, `compare=false`, target a directory, read error each write | temp dir |
| T10 (r3) | A | S9/S18 | guard (Rust) | FileOps order create_new, write, sync, rename, dir flush; sync or rename fault keeps the target, removes the temp; temp names pass `is_temp_name`; job state read at each final dir flush (recording FileOps) and at the closing `fstat` (recording fake `RangeSource`) is `copying`, `done` only after | recording FileOps and source |
| T11 | A | S1/S9 | guard (Rust) | 5 MiB entry read in pieces of at most 1 MiB, header with the first; short read -> `sourceRead`, no target | fake source |
| T12 (r3) | A | S12/S16 | guard (Rust) | Open while `copying` refused `busy`; open while pre-copy or terminal closes it, new token; close while `copying` refused `busy`, copy reaches `done`, later close succeeds; stale token `noJob`; states forward only | fake FileOps with a pause hook |
| T13 | A | S7 | guard (Rust) | Unlisted, repeated or descending ordinal refused; `overBound` with an injected small bound on list and plan; 64 KiB+ name `overBound` | none |
| TU1 | A | S19 | guard (Rust) | Recording opener: own provider, `file:`, `content://localhost/...`, non-canonical, NUL, 4097-byte and empty URI refused, opener never called; a foreign `content://` URI reaches it | none |
| TS1 | A | S11/S13 | guard (Rust) | Slot holding a job: the sweep walk leaves an old `assets/` temp and removes a `database/` one; slot empty: both go. A job paused in a write hook while a fresh walk runs ends `done` | temp dir, `StartupSweep` |
| T1 | B | S1/S2 | regression reproducer | Mocked Android Tauri page, opened route with a `content://` path. Pre-fix `put_assets_batch_b64` carries asset bytes, so "no asset-byte invoke; `native_import_copy` called; `facts.assets` equals expected" fails on MC-328 1 | vectors, mocks of `backuplocalAssetBatchAndroid.test.ts` / `restoreOpenedBackup.svelte.test.ts` |
| T1c | B | S1 | regression reproducer | Same via `loadBackupFromPicker` with a capture-bridge mock. Pre-fix no arm is posted and asset bytes cross, so "arm posted before `input.click()` (reply awaited first on SP1-inverted (i)); take with the same token; no asset-byte invoke" fails on MC-5480 | vectors, bridge mock |
| T14 | B | S4/S7 | guard (TS) | Size or sample mismatch, each listing disagreement, a marker name, missing command, `overBound`: job closed, phase note, no new person-facing text, result equals T3, no `native_import_copy` | mocks |
| T15 | B | S8 | guard (TS) | Cancel during list or plan -> `canceled`, job closed; after the PONR refused | mocks |
| T16 | B | S3/S5 | guard (TS) | `changed`/`sourceRead`/`failed`/`invalid` map as on the JS route | mocks |
| TC1 | B | S18 | guard (TS) | Status `copying` for 3 polls then `done`: no inlay write or commit invoke before the `done` poll; close resolves before the first of them | mocks |
| TJ1 (r3, new) | B | S6 | guard (TS) | `tauri` held listing with `exportTauriPieceSource` null: every plan entry `compare` false; judge built before `lockCancel` (call order recorded) | mocks |
| T17 | B | S12 | guard (TS) | Open answered `busy` refuses, no JS asset write | mocks |
| T18 | B | S13 | guard (TS) | Live sweep `shouldStop` true while the flag is set; cleared on close | maintenance seams |
| T19 | B | S11/S16 | guard (TS) | Boot (Android and desktop UA): none -> nothing; pre-copy -> close, no card, no busy; copying -> busy before maintenance, flag, card, no close before terminal, close at terminal, busy ended; terminal -> card, close; another restore refused while copying | mocks |
| T20 | B | S1 | guard (TS) | Every plan key is in `listAssetsWrittenThisPage()` before copy | mocks |
| K1 (r3) | B | S1/S21 | guard (Kotlin JVM) | Unarmed captures nothing; arm binds the next GET_CONTENT launch in the window, not after; a CREATE_DOCUMENT launch after an arm binds nothing and the arm still binds the next GET_CONTENT; other request code nothing; `data.data` or one clip item; several items nothing; `take` once with the right token, nothing with a wrong one; new page and new arm clear; cancel nothing. SP1-inverted (ii) only: GET_CONTENT 1 s before the arm binds, 3 s before does not | pure policy |
| K2 | C | S10/S11 | guard (Kotlin JVM) | Lock non-reference-counted (host fake records it); acquired when copying; re-armed only on advance; released at first inactive poll, stop, timeout, destroy | pure policy, host fake |
| K3 | C | S11 | guard (Kotlin JVM) | Page and delayed stop while copying deferred; run at first inactive poll; start clears; stop after Stop tap honoured; destroy, timeout, NO_PAGE stop at once | pure policy |
| TD1 | D | S15 | regression reproducer | Mocked desktop Tauri page, `loadBackupFromPicker` with a DOM file and a dialog mock returning a path to the vectors. Pre-fix the DOM input is used and `put_assets_batch` carries asset bytes, so "dialog `open`; `native_import_open_path` and `native_import_copy` called; no asset-byte invoke" fails on MC-5485 | vectors, mocks as `saveLoopMocks.svelte.ts:137` |
| TD2 | D | S15 | guard (TS) | `firstRun` `.bin` applies `completeFirstSetup`; `.rtb` gets `firstRun`; cancel `canceled`; dialog error opens the DOM picker; source closes on every exit | mocks |
| TD3 | D | S17 | guard (TS) | Desktop open refused (scope, app data, link) -> JS route over the same source; never while copying | mocks |
| TW2 | D | S17 | guard (Rust) | MockRuntime with the fs plugin (as fs_boundary_tests.rs:181): not allowed refused; allowed after `allow_file`; app-data, relative, NUL refused | temp dir |
| TW3 | D | S17 | guard (Rust; Windows and unix) | Directory refused; file symlink refused (skipped with reason where links cannot be made); unix inode swap refused | temp dir |
| TW4 | D | S6/S9 | guard (Rust, cfg(windows)) | A mismatching held compare then writes and renames over the same target | temp dir |
| SP1-SP3, D1-D8, P1-P5, R1 | Spike/B/C/D | device, PC | diagnostic | see Device and PC rows | synthetic |

Fixture rule (MC-329; r3): the producer-shaped part of `vectors.bin` is written through the real `SaveLocalBackup` framing (hash-like names, an asset over 1 MiB, an inlay part, a cold unit, the database last). A separately named hand-placed section holds names the exporter never writes (BOM, NFC/NFD pair, case pair, invalid key, pack name); the two members of each fold pair carry different bytes, so an order mutant changes the surviving bytes. The D3 fixture uses the same framing.

## Mutants to kill (r3)

Mutant - rule broken - test that must fail. Rust mutants are applied in scratch by in-memory substitution, never by swapping a repository file.

Rust:
- M1 copy-time header re-read skipped - T6. M12 `break` -> `continue` after `changed` - T6. M14 size re-check removed - T6.
- M3 `prepare_put` bypassed - T8. M5 held judged on size only - T9. M6 `compare` ignored - T9.
- M7 `sync_all` dropped - T10. M8 dir flush skipped - T10. M9 write without a temp - T10. M10 temp name off-pattern - T10. M16 `done` before the final flush or the closing `fstat` - T10.
- M11 buffer sized to the entry - T11.
- M13 `busy` not enforced - T12. M17 open supersedes a `copying` job - T12. MX1 (r3) close stops or closes a `copying` job - T12.
- M15 ordinal bounds unchecked - T13. MB1 memory bound not enforced - T13. M18 listing name length unchecked - T7.
- MU1 `check_target` dropped - TU1. MS1 sweep exclusion removed - TS1.
- MG1 (r3) sequential copy against plan order within a fold group (plan iterated in reverse) - TG1 (and T5 on a merging host).
- MG2 (r3, workers only) queues keyed by `route_key(key)` instead of `group` - TG2.
- MW2 `is_allowed` removed - TW2. MW3 app-data exclusion removed - TW2. MW4 after-open regular-file check removed - TW3.

Not listed: M4 (`ungated_write_refusal` in the helper) is equivalent, since `prepare_put` refuses every non-`assets/` key and `ungated_write_refusal` refuses no `assets/` key (accepted by Gate 1 round 2). TW4 has no proven killer (I).

TypeScript:
- M20 `observe` out of order or skipped - T4. M21 pack names kept - T4. M22 inlay parts planned - T4. M32 `listedSize` dropped - T4.
- M34 (r3) planner groups without NFC (upper-lower only, as `route_key`) or without the case fold - T4.
- MJ1 (r3) native route sets `compare` with no judge - TJ1.
- M23 identity skipped - T14. M33 cross-check skipped - T14. M24 list or plan after `lockCancel` - T15. M25 written-this-page notes skipped - T20. M27 sweep ignores the flag - T18. M28 `changed` -> `failed` - T16. M29 JS fallback on `busy` - T17.
- M30 reattach without busy - T19. MR1 reattach waits on a pre-copy job - T19.
- M31 native route never chosen - T1. MA1 arm awaited before `input.click()` (or not awaited, on SP1-inverted (i)), or token not passed to take - T1c.
- MC1 copy invoke's resolution treated as `done` - TC1. MC2 close after commit - TC1.
- MT1 desktop always DOM picker - TD1. MT2 `completeFirstSetup` ignored - TD2. MT3 source left open - TD2.

Kotlin:
- M40 capture without a bound arm or with another request code - K1. M42 take without token check - K1. M43 new page does not clear - K1. M44 (r3) launch criterion dropped - K1 CREATE_DOCUMENT case.
- M41 lock kept while inactive - K2. MK2 lock reference-counted - K2. MK3 page stop not deferred - K3. MK4 deferred stop never run - K3.

## Device and PC rows (r3)

Spike (Note 9; adb touch on the picker, MC-5489): SP1 (about 10 picks with arm and launch timestamps and actions; Downloads, internal storage, after reload; one export save-picker launch), SP2, SP3.

Android, B and C (Note 9 only; outside the spike the maintainer picks by hand, MC-5413; the CDP chooser intercept gives no URI, MC-5414):
- D1 (B): hand pick in Load Backup: native route mark, commit, `adb pull` sha256 of `assets/` against the vectors.
- D2 (B): opened route from the Files app.
- D3 (B, diagnostic): real-shape fixture (tens of thousands of entries near 90 KB, a few over 1 MiB): JS vs native wall time, ms per file, listing and cross-check time, peak RSS.
- D7 (B, diagnostic): identity-mismatch knob takes the JS route.
- D5 (B): `location.reload()` mid-copy: card; outcome `done`; re-pick counts `present`.
- D6 (B): kill mid-copy; next launch: no `risu-write-*.tmp`, previous profile intact.
- D4 (C): hand unplug, screen off 5 min: largest progress gap under 5 s; `dumpsys power` shows the PARTIAL lock during the copy and none within 15 s of the end.
- D8 (C): reload mid-copy with the service up: service stays through the copy, stops after it.
- R1 (B, standing release-check row, r3): a hand pick in Load Backup shows the native route mark; the APK recipe records the resolved wry version. It is one of PR B's device rows, and PR B's `STAGE_HANDOFF.md` carries it as a row every later APK build session runs; no separate checklist.

PC (D; Windows desktop Tauri build; synthetic-data profile; session CDP ports; own-PID kills; live-checks.md "PC browser and desktop rows"; the OS dialog only through named UIA elements with the exact scratch path, or a maintainer pick, else NOT RUN, live-checks.md:93, 99):
- P1: Load Backup of the synthetic `.bin`: native mark, commit, sha256 of named `assets/` files; `.rtb` and Welcome first-run restore through the dialog behave as today.
- P3: CDP reload mid-copy: card, outcome `done`, re-pick counts `present`.
- P4 (diagnostic, MC-5487): wall time of the desktop JS fallback (identity knob) and a `.rtb` restore via plugin-fs against today's DOM `File` route, plus native. Best-case hardware.
- P5: kill own app PID mid-copy; next launch: no `assets/` temps, previous profile intact.

## Risks and trade-offs (r3)

1. Capture may fail or differ per provider, or wry may change its chooser path or intent action later; the spike decides the shape; a later break shows in the phase note and R1.
2. (r3) The arm and the launch travel separate channels; SP1 measures the order, an inversion takes SP1-inverted. A launch beyond 10 s falls back to the JS route.
3. Real-shape copy rate may disappoint against the 4-worker batch path (asset_batch.rs:39, 300, 428); SP2 decides workers, routed by fold group.
4. Pass 1 is foreground page work before the PONR, paused while hidden, possibly dominant at 32 GiB; SP3 measures; removal is a follow-up (MC-5488).
5. The MC-5481 re-pick is a full second pass; the card promises no speed.
6. Desktop Load Backup moves to the OS dialog and plugin-fs reads (MC-5487); P4 measures.
7. Known limitation: a OneDrive placeholder hydrates on the plain open, but a hydration failure after the PONR gives `sourceRead` and a refused import, profile intact. No PC row (needs a cloud folder).
8. Skipping `assets/` in reload sweeps during a job leaves older orphaned temps until the next job-free boot; they never affect a target.
9. A same-name asset with different bytes is overwritten before the commit on both routes (pre-existing).
10. The page tail still pauses while hidden on Android; this slice does not close #190 or #949 alone.
11. Android 15 `onTimeout` is untested. The unix path arm runs no host tests (MC-5486).
12. The 192 MiB bound is an estimate; D3 records RSS; one constant.
13. (r3) No session host has a normalization-insensitive file system (no macOS); fold behaviour there rests on TG1's fake and on `foldAssetKey` folding at least as much as APFS (assetBatchPipeline.ts:97-102). A page fold wider than the file system only serialises more writes.
14. (r3) With close refused while copying, a copy whose provider read hangs holds the slot until process end; the card shows and other restores are refused, as a hung JS import holds its page today. The wake lock lapses after 60 min without progress (C).

## Rewrite alternative

Not required: Gate 1 round 2's "Simpler path" names the page-sent fold-group id (adopted) and one thread if SP2 allows (the default), and no bounded rewrite beyond them.

## Finding dispositions (r3)

Gate 1 round 2:
- 1 (SUBSTANTIVE, fold groups): ADDRESSED with the reviewer's form: page-computed `group`, workers route by it, parity wording, I13, S20; guards T4, T5 (per host fold group), TG1 (sequential default and workers), TG2; mutants M34, MG1, MG2. No Rust check of `group`: it cannot widen where a write lands (I2).
- 2 (EDITORIAL, arm/launch order, criterion): ADDRESSED: SP1 timestamps and actions over about 10 picks; SP1-inverted options (i) await the reply, (ii) 2 s look-back; criterion GET_CONTENT; K1 CREATE_DOCUMENT and look-back cases; M44; T1c/MA1 follow the option.
- 3 (EDITORIAL, pre-PONR order, judge, names): ADDRESSED: order written out with the judge before routing; no-judge rule; pipeline precondition and `judgeStreamed` reasoning; name source. TJ1/MJ1 added beyond the text the reviewer asked for, because a no-judge slip changes `facts.assets`.
- 4 (EDITORIAL, close while copying): ADDRESSED with the reviewer's second option (refused `busy`); callers named; T12; MX1; risk 14.
- 5 (EDITORIAL, T10 hook): ADDRESSED: closing `fstat` recorded on the fake `RangeSource`; M16 covers both points.
- 6 (EDITORIAL, citations): ADDRESSED: KeepAliveService.kt:147-149 and 262-271 (V); `src/ts/importSource.ts` (V).

Gate 1 round 1 findings 1-11 and advisor corrections 1-10: addressed in r2, CLOSED or ACCEPTED in round 2; unchanged except where the r3 table names a section.

## Premises (r3)

REOPENED in r3: P3 held judge `observe`/`seenFolds`, `sizes`, `judgeBytes` (211), `judgeStreamed` (238-250) (binAssetHeld.ts:169-250). P5 citations: Stop tap (KeepAliveService.kt:147-149), Stopping timer (262-271). P8 part: index name retention (backupContainer.ts:225-230, 365-369); pre-PONR order and judge build (backuplocal.ts:2488-2556); copy-time name (2633). P14 wry chooser launch and result (WryActivity.kt:50-53, 124-128; RustWebChromeClient.kt:407-434); androidx routing through `startActivityForResult` and GET_CONTENT from `createIntent()` are I (SP1 checks). P16 `foldAssetKey` (assetBatchPipeline.ts:103-105) and JS fold serialisation (328-339, 444-458); `route_key` and `write_entries` grouping, workers pulling whole groups (asset_batch.rs:288-345); no `unicode-normalization` in the main checkout's Cargo.lock (grep count 0). P17 `createRestoreAssetPipeline` conditions (backuplocal.ts:555-568); `exportTauriPieceSource` read-only (assetPieces.ts:50-62). `src/ts/importSource.ts` path. D7 grep in `Agents/`.

REOPENED in r2 or r1, unchanged: P1 Load Backup DOM input, opened route URI. P4 `prepare_put`, `ungated_write_refusal` (asset_batch.rs:160-168; store2_gate.rs:137-166). P5 boot stop and Stop hook (keepAliveService.ts:701-730), KeepAliveBridge stops (KeepAliveBridge.kt:66-138), NO_PAGE (225-227). P7 sweep walk and command (app_fs.rs:140-330; lib.rs:377-394; bootstrap.ts:110-144). P8 header format and walk (backupContainer.ts:40-106, 210-429), `walked` (2324), `completeFirstSetup` (2180). P9 `check_target` (export_append.rs:15-46). P13 MainActivity result filter, `onWebViewCreate` (MainActivity.kt:290-350); JNI pattern (lib.rs:556-607).

INHERITED: P2 no persisted progress record (FROM SIZING). P6 ACL skip and dialog scope grant (r1, Gate 1 verified). P10 Slice 0 probe, range cap 4096, N5-path row, variant U numbers (FROM SIZING). P11, P12 desktop capability and scope facts, std Windows facts (r1). P15 LISTENER default and async dispatch (Gate 1). Asset GC stop and written set (r1). Plugin-fs mobile URL open (r1).

## Open items (r3)

### Decisions settled
- MC-5480..5486 (capture; reload finishes then re-pick; no resume record; wake lock only while copying; Cancel refused after PONR; desktop native path; all three desktop OSes, `cfg(unix)` untested accepted).
- MC-5487 (no sharing lock; OS dialog and plugin-fs on desktop). MC-5488 (page walk stays; Rust listing cross-checks). MC-5489 (spike before A, never merged, adb touch for the spike's picker only).
- MC-pending, Q-R2-1 (2026-11-30, maintainer; in the worktree's `Agents/mc/1033.md`, ID to be assigned by lane A): an over-bound fallback (or a name over 64 KiB) shows nothing new; the JS route runs as today and the reason goes to the phase log only. Not chosen: a card notice.
- R1 placement (brief): PR B device rows plus PR B's stage handoff for the build session.

### Open questions for the maintainer
- None.

### Other items
- For lane A: D7 (MC-5415..5419) is still only in `Agents/mc/1033.md` at `6e4ca5df1` (grep `MC-5417|MC-5419` in `Agents/`, r3); PR C must not merge before it is folded. The Q-R2-1 MC ID also needs assigning.
- Spike-dependent rows: TG2/MG2 exist only on SP2's workers branch; K1's look-back case and MA1's form follow SP1's branch; the post-spike stage handoff names which apply.
- Gates: Gate 2 for A, C and D uses `opus-reviewer`, naming asset lifecycle (I2, I3, I7, I11, I13), durability and commit order (I3, I10, D5) and the security boundary (URI validation, capture pairing, launch criterion and token, WAKE_LOCK and stop guard, desktop scope check, I9). The senior-advisor challenge has run (advisor-1); a re-challenge is the Orchestrator's call.
- Version check: third-party lines are from the main checkout's untracked lock; re-check against the shipping build's lock (SP1, R1).
- Artifacts: `C:\Users\yor42\AppData\Local\Temp\risu-1033\PLAN.md` (this file, overwritten from r2). No scratch files. Read, not mine: `gate1-report-2.md`, the worktree's `Agents/stages/1033/PLAN.md` and `Agents/mc/1033.md`. No repository file or index touched.
