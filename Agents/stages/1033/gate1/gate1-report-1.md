[REJECT]

# Gate 1 plan review, #1033 Rust Slice 1 (plan r1), opus-reviewer, round 1

## Summary

The plan is reviewed at `.claude/worktrees/1033-slice1-plan/Agents/stages/1033/PLAN.md` (uncommitted, 42,297 bytes, worktree at origin/main `6e4ca5df1`). The mechanism is sound: one thin Rust job per import, the page keeps the container rules, assets land before the commit, and there is no journal. The decisions MC-5480..5486 are reflected correctly, and nothing contradicts MC-328 item 2 (see "MC-328 item 2" below).

Five SUBSTANTIVE findings block it. Each correction is bounded and none changes the plan's architecture:
1. The boot temp sweep of a reloading page can delete a live temp of the copy that MC-5481 keeps running.
2. The PR C keep-alive guard depends on a synchronous bridge call that the default (LISTENER) bridge mode cannot provide.
3. Re-arming a reference-counted wake lock every 15 s keeps it held for up to 60 min after the copy ends.
4. Job states, the reattach rules and the stage boundaries leave a softlock in which every restore is refused `busy` until the process restarts.
5. Required tests are missing for the named commit-order and URI-validation failure scenarios, and one listed mutant cannot be killed.

No rebuttals from an earlier round (round 1).

## Findings

### 1. SUBSTANTIVE: the reload boot temp sweep races the copy that survives the reload (fix-in-this-PR; plan sections "Reload reattach", "Failure and rollback", "Required tests")
- Evidence:
  - Every Tauri page boot calls `sweepAllWriteTemps()` before the store2 boot (bootstrap.ts:126-136). The comment there accepts losing "the orphaned write of an earlier page load".
  - On Android and desktop that is `app_fs_sweep_write_temps` (tauriAtomicWrite.ts:208-224, lib.rs:377-394). After the process-start walk it walks fresh and keeps only temps newer than its arrival minus 2 s (app_fs.rs:78-87, 306-315).
  - The native copy writes `risu-write-<16hex>.tmp` under `assets/` (plan, "Copy"). A temp's mtime stops moving while `sync_all` runs on a large asset (Note 9 disk) or while a content-provider read stalls. If either lasts more than 2 s at the moment the reloaded page boots, the sweep unlinks the live temp.
  - The job's `rename_with_retry` then fails, and the job ends `failed`. The target stays intact (I3 holds), but S11 ("the job survives") and MC-5481 ("the copy finishes in the background") are falsified on that interleaving. The plan's I7 guards only the asset GC sweep, not this sweep.
- Smallest correction:
  - Exclude the live job's temps natively. Either `NativeImport` exposes its in-flight temp paths (or a "running" flag that skips `assets/`), and `StartupSweep::take_or_walk`'s fresh walk honours it, or the job's temps get a name the sweep pattern never matches, with their own sweep at job end and at next start.
  - Add a Rust guard: a fresh walk during a running job leaves the job's temp, and the job ends `done`. Add a mutant that removes the exclusion and must fail that guard.
  - Add the job outcome (`done`, not `failed`) to the pass criteria of D5 and P3.

### 2. SUBSTANTIVE: the "synchronous `nativeWorkActive()` on KeepAliveBridge" does not exist in the default bridge mode (fix-in-this-PR; plan section "Android keep-alive and wake lock", tests T2/M26)
- Evidence:
  - `chooseBridgeMode` returns LISTENER whenever WEB_MESSAGE_LISTENER is supported (BridgeScope.kt:30-34). In that mode the page reaches KeepAliveBridge only through `HostMessageListener.onPostMessage`, which dispatches asynchronously and answers through a reply proxy (HostMessageListener.kt:63-72, 133-163; MainActivity.kt:321-338).
  - Every KeepAliveBridge method is `void` and posts to the main thread (KeepAliveBridge.kt:41-164).
  - The boot stop is a synchronous branch at consumer creation (keepAliveService.ts:724-730).
  - So the planned call can only work in the legacy `addJavascriptInterface` mode. S11 ("the Android service is not stopped") would fail on the Note 9's normal mode, and T2's host fake would test a call the real host cannot answer.
- Smallest correction: put the guard on the native side. KeepAliveBridge's page-initiated stops (`stop`, `stopAfter`, the delayed stop) do nothing while the JNI `nativeImportActive()` is true. Kotlin policy plus a JVM test (K3), with a mutant that removes it. MainActivity.onDestroy, `onTimeout`, the NO_PAGE stop and the Stop tap still stop. Then T2/M26 move to K3, or are re-scoped to whatever page change remains. Alternative: make the boot stop await `native_import_status` before deciding.

### 3. SUBSTANTIVE: the re-armed wake lock outlives the copy unless it is non-reference-counted (fix-in-this-PR; plan section "Android keep-alive and wake lock", MC-5483)
- Evidence:
  - The plan acquires "with a 60 min timeout that is re-armed while the job is active" from a 15 s poller.
  - `PowerManager.WakeLock` is reference-counted by default. Each `acquire(timeout)` adds a count and posts its own timed release. One `release()` at the end removes one count, so the lock stays held until the last posted release fires, up to 60 min after the last re-arm.
  - This is exactly the named failure "a wake lock outliving the copy". K2 is a pure-policy test and cannot see the Android API semantics. Source of that semantics: the Android framework, reasoned and not executed here.
- Smallest correction: state `setReferenceCounted(false)` on the one lock, or re-arm as release then acquire. Give D4 an explicit pass criterion: `dumpsys power` shows no app PARTIAL lock within 15 s of the job's end.

### 4. SUBSTANTIVE: job states, reattach rules and stage boundaries leave a `busy` softlock and a misleading card (fix-in-this-PR; plan sections "Identity and the single job", "Reload reattach", "Expected files")
- Evidence: I6 refuses any open while a job exists "running or finished but unclosed" (plan line 92). The reattach only waits "when the copy ends" (lines 158-161). Neither the job states nor the close points are specified.
  - (a) Pre-copy job. A reload during the listing or plan (job open, `native_import_copy` never called) leaves a job whose copy never ends. The reattaching page holds `backupLoad` busy indefinitely, and every restore and opened file is refused until the process restarts.
  - (b) Close point. If the importing page closes the job only after the commit tail (inlays at backuplocal.ts:2873-2887, commit at 2932-2948), a reload during that tail shows the MC-5481 card. The card says "the previous profile is intact", but the commit may have landed.
  - (c) Staging.
    - The boot read and close are in PR C, so PR B alone leaves any job a reload interrupted unclosed, and later imports are refused `busy` until restart.
    - PR D's desktop job has the same exposure without PR C; T19's desktop case lives in C. So "each stage independently mergeable" and "C and D are independent of each other" (line 199) are not true as staged.
  - Related claim (EDITORIAL part): line 163 says a superseded WebView "finishes its own import". MainActivity.kt:305-344 retires and destroys it right after the replacement is installed, and `location.reload()` reuses the same WebView. The conclusion survives for that reason, not the stated one.
- Smallest correction:
  - Name the job states (opened, listed/planned, copying, terminal).
  - Rules: the importing page closes the job as soon as it reads a terminal status, before inlays and commit. A reattaching page closes a non-copying job at once with no card, and shows the card only for a job it saw copying or terminal.
  - Move the minimal boot read, close and sweep flag into PR B. PR C keeps the card UX and the keep-alive.
  - State that D depends on C, or carries the same minimal reattach.
  - Extend T19 with the pre-copy-job and terminal-job cases plus a close-before-commit assertion, and add mutants (reattach waits on a pre-copy job; close after commit).

### 5. SUBSTANTIVE: missing guards for the named contracts, and one mutant cannot be killed (fix-in-this-PR; plan sections "Required tests", "Mutants")
- (a) Durability and commit order (D5).
  - Page side: no test asserts that no inlay write or store2 commit happens while `native_import_status` still answers `copying`. T16 maps terminal states only, and T1 only checks that `native_import_copy` was called. Add a TS guard (status `copying` for N polls, then `done`; commit invoked only after `done`) and a mutant that treats the copy invoke's resolution as done.
  - Rust side: T10 records the FileOps order but not when `done` is published. Add an assertion that the state turns `done` only after the final directory flushes and the closing `fstat` re-check, with a mutant that publishes `done` before the flush.
- (b) Security boundary, Android URI: no test covers `native_import_open_uri`. TW2 covers only the desktop path arm, and `check_target` (export_append.rs:22-46) is tested only for export. Add a pure-core Rust guard: the app's own provider, `file:`, `localhost`, a non-canonical form, NUL and an over-long URI are refused before any open. Add a mutant that drops the `check_target` call.
- (c) M4 is an equivalent mutant.
  - `prepare_put` refuses every key not starting with `assets/` (asset_batch.rs:160-168), and `ungated_write_refusal` refuses no `assets/` key: only the gated keys and `native-reply` (store2_gate.rs:137-166). With the planned order (prepare_put, then the refusal), T8's direct keys `store2-commit`, `Store2-Fence` and `native-reply/x` are refused by `prepare_put` whether or not M4 is applied.
  - Either call the refusal before `prepare_put` and kill M4 with M3 applied, or relabel M4 as defence in depth with no killing test.

### 6. EDITORIAL: parity corners and the Rust marker rule (known-limitation unless the correction is cheap)
- Listing size: `compare` comes from `observe` alone, but the JS judge also requires that the listing size equals the entry length (binAssetHeld.ts:203, 211, 238). Rust compares the on-disk size instead. The facts diverge (`present` against `written`, same bytes) only when the file changed after the pre-PONR listing. Fix: `compare = observe(key) && listingSize(key) === dataLength`.
- Stops before the PONR: a `marker` or `changed` result in the pre-PONR listing writes nothing, whereas the JS route has already written the earlier entries. The parity rule ("same bytes ... for every input") should exclude stop paths explicitly, and state that a listing stop shows the same message and does not fall back to JS.
- Marker rule: the page already decides the marker from the decoded name, with the BOM dropped by `decodeEntryName` (backuplocal.ts:1844-1856). Rust at copy time only needs to compare the header bytes with the listed digest, so the Rust marker logic (T7/M2) can go. Otherwise it must cover the BOM form too. Dropping it removes the one container rule Rust would duplicate.

### 7. EDITORIAL: stale status and Q7 text
Line 1 says "OPEN PRODUCT QUESTIONS" and line 14 makes Q7 blocking. Line 195 has a "Q7 OS gate" and line 238 says "see Q7". MC-5486 settled Q7, and line 406 says none are open. Update all four.

### 8. EDITORIAL: details of the capture bridge (MC-5480)
- The arm and take commands need both bridge modes: a HostMessageListener command and the legacy host object.
- Arming clears any URI not yet taken, and a take returns only a URI captured after that arm (an arm token).
- Capture `data.data`, or the single clipData item when `data.data` is null (wry reads either, RustWebChromeClient.kt:419-434).
- State that an activity recreation loses the capture and the JS route runs.
- Add these cases to K1.

### 9. EDITORIAL: wording and parity notes
- I6 "no JS asset write while one exists" should read "no JS import asset write". Ordinary page asset writes continue.
- The notification Stop tap stops the service for a `busy` kind (keepAliveService.ts:701-712). State that on the native route this ends the service and the lock while the copy continues, as the JS route does today.
- A hung provider read keeps the job `copying`, so the lock is re-armed without end. This is within MC-5483's wording. Optionally re-arm only when the copied bytes advanced.

### 10. EDITORIAL: Windows reparse-point flag and cloud placeholders (UNCERTAIN)
Opening with `FILE_FLAG_OPEN_REPARSE_POINT` on a OneDrive Files-On-Demand placeholder may skip hydration. std treats a cloud tag as a file, because it is not a name surrogate. A failure at sampling falls back to JS before the PONR, but a partly hydrated file could fail after it, giving a refused import. Add a PC row with a placeholder, or record it as a known limitation.

### 11. EDITORIAL: T1 should also assert `facts.assets` against `vectors.json.expected`
Then the page-side merge of Rust `invalid` entries with the page's `tooLarge` list in file order is exercised end to end, not only in T16's mocks.

## MC-328 item 2 (thin task) check
No contradiction found. Rust holds the descriptor, lists headers, copies byte ranges through the existing write path and key rules, and keeps no journal, pause state or persisted progress record (MC-5482). The only container rule Rust would duplicate is the copy-time marker check (finding 6), which can go.

## Decisions check
Nothing in the plan quietly makes a product, persisted-format or security decision outside MC-5480..5486, MC-326/328 and the lane A D1/D5/D7/D8 rulings:
- WAKE_LOCK rests on D7 (MC-5417/5419), which is not yet in the log. The plan flags that it must be recorded before PR C merges.
- Moving the desktop `.rtb` and fallback walk to plugin-fs is a technical consequence of MC-5485, recorded under MC-091.
- No capability or fs-scope change is needed. Verified: the dialog adds its pick to the fs and asset scopes (plugin-dialog 2.8.1 commands.rs:203-214), and app commands from the local origin skip the ACL when there is no app manifest (tauri 2.12.1 webview/mod.rs:2051-2084).

## Simpler path (advisory, MC-777)
- Most PR C complexity comes from MC-5481, the copy surviving a reload. "Stop the copy at reload" was not chosen, so it stands.
- Within that decision, findings 1 and 2 disappear with native-side guards instead of page coordination: the sweep honours the job, and the bridge refuses page stops while the job runs. That removes one cross-layer timing dependency each.
- Dropping the Rust marker rule (finding 6) shrinks the duplicated container logic.
- No bounded rewrite would remove a whole failure class beyond these.

## Evidence (all reading; nothing was executed)
Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1033-slice1-plan`, HEAD `6e4ca5df1`, untracked only `Agents/mc/1033.md` and `Agents/stages/1033/` (`git status --short`). Crate source: `%USERPROFILE%\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\` for wry-0.57.1, tauri-2.12.1, tauri-plugin-dialog-2.8.1 and tauri-plugin-fs-2.6.0. Their versions were checked against the main checkout's `src-tauri/Cargo.lock` (the worktree has no Cargo.lock).

Files read, at the cited lines:
- Decisions: Maintainer-Context.md MC-326 (10627-10651), MC-328 (10685-10707) and MC-1501 (26916-26920); Agents/mc/1033.md.
- Android Kotlin: MainActivity.kt (whole file); PickerResultPolicy.kt; KeepAliveBridge.kt 30-164; KeepAliveService.kt 100-232; BridgeScope.kt 30-34; HostMessageListener.kt (grep); AndroidManifest.xml 1-60 and the service element.
- wry RustWebChromeClient.kt 305-450.
- Rust: asset_batch.rs 1-300; store2_gate.rs 110-166; export_append.rs 1-60; app_fs.rs 60-170 and 255-324; lib.rs 375-404.
- Crate source: plugin-dialog commands.rs 121-218; tauri webview/mod.rs 2040-2089.
- TypeScript: backuplocal.ts 1810-1869, 2150-2194 and 2440-2978; backupRouter.ts 225-329; binAssetHeld.ts (whole file); importSource.ts 230-278; keepAliveService.ts 690-746; maintenance.ts 70-154; tauriAtomicWrite.ts 147-236; bootstrap.ts 100-149.

Greps: `ungated_write_refusal` callers; `sweep_write_temps` and `app_fs_sweep_write_temps` callers; `MC-54(1x)` in Agents (D7 not in the log, as the plan says).

Claims spot-verified as stated in the plan:
- the chooser result reaches `MainActivity.onActivityResult` before the registry dispatch;
- `checkedActivityResult`;
- `check_target`;
- `prepare_put` and `DirState`;
- the PONR order (2494-2527);
- the routing order (2643-2680);
- the held-judge semantics, including the listing covering every `assets/` key, so MC-5481's skip by compare holds;
- the dialog scope grant;
- the ACL skip;
- `completeFirstSetup` (2180);
- `openDesktopImportSource` opens read-only.

Not verified: the Slice 0 probe lines, the variant U numbers, the std Windows line numbers, the plugin-fs scope lines (lib.rs:588-594, commands.rs:1598, desktop.rs:36-43) and the `rename_with_retry` codes. They are inherited from the plan or sizing and are not decision-critical for this verdict.

## Artifacts
- `C:\Users\yor42\AppData\Local\Temp\risu-1033\gate1-report-1.md` (this file). Nothing else written; no repository file touched.
