[REJECT]

# Gate 1 plan review, #1033 Rust Slice 1 (plan r2), opus-reviewer, round 2

## Summary

I reviewed plan r2 at `C:\Projects\RisuAI\.claude\worktrees\1033-slice1-plan\Agents\stages\1033\PLAN.md`. It is uncommitted, 52,668 bytes and 368 lines. The worktree is at origin/main `6e4ca5df1`, and its only untracked files are `Agents/mc/1033.md` and `Agents/stages/1033/`.

- All five SUBSTANTIVE findings from round 1 are CLOSED.
- The ten advisor corrections landed. They brought no new defect in staging, the close rules, the sweep, the stop guard or the wake lock.
- The plan makes no product, persisted-format or security decision outside MC-5480..5489, MC-326/328/1501, MC-5410 and the lane A rulings D1/D5/D7/D8. Q-R2-1 is correctly left open and blocks only the text in PR B.

One SUBSTANTIVE finding remains: the worker branch that SP2 may select groups writes without Unicode normalization. On macOS a pair of NFC and NFD names can then race to the same file, which breaks the plan's own parity rule. A one-sentence plan change plus one test row and one mutant fix it. It is not a mechanism defect. The mechanism itself (a thin job, a Rust-driven listing with a page cross-check, assets before the commit, native guards) is sound. This is the second consecutive SUBSTANTIVE rejection, so I recommend a targeted remediation of finding 1 rather than a redesign. The EDITORIAL findings 2-6 do not block.

## Round 1 closure

| R1 finding | Status | Evidence |
|---|---|---|
| 1 Boot temp sweep against the live copy | CLOSED | Plan "Copy", sweep exclusion; I11; TS1/MS1; D5 and P3 now pass only if the job ends `done` (PLAN.md:130, 183, 228, 266, 299, 307). Checked against source: `take_or_walk_with` takes a walk closure (app_fs.rs:305-321), so the exclusion can live in Rust. The startup walk runs before any job can exist, and a fresh walk keeps temps newer than its arrival minus 2 s (app_fs.rs:270-294, 85-87), so a job opened after a walk began is safe as well. Bootstrap awaits `sweepAllWriteTemps()` before `runStore2Boot` (bootstrap.ts:136-137). The sweep is recursive under `assets/` (app_fs.rs:170-198), so leaving out the `assets` key covers its subfolders. |
| 2 No synchronous `nativeWorkActive` in LISTENER mode | CLOSED | The guard moves into KeepAliveBridge. Both bridge modes reach it: HostMessageListener dispatches `KeepAliveStop`, `StopAfter` and `StopAfterWithOutcome` to the same KeepAliveBridge methods (HostMessageListener.kt:170-176), and the legacy mode calls those `@JavascriptInterface` methods directly (KeepAliveBridge.kt:66-138). K3, MK3 and MK4 test it. The JNI pattern exists (lib.rs:556-607). |
| 3 Reference-counted wake lock | CLOSED | `setReferenceCounted(false)`, re-arm only when progress advanced, release at the first poll that sees no copying job. D4 has the `dumpsys power` pass criterion; K2 and MK2 test it (PLAN.md:150-152, 240, 287, 301). Android API semantics are reasoned, not executed: a non-counted `acquire(timeout)` removes the earlier releaser before it posts a new one. |
| 4 Job states, `busy` softlock, card, staging | CLOSED | States named (PLAN.md:105). An open supersedes a non-copying job, which removes the softlock natively (PLAN.md:108). The page closes the job before the inlays and the commit (PLAN.md:111; I10). The reattach is in B, and D depends on A and B (PLAN.md:57-61). T19 gains the pre-copy and terminal cases; T12, TC1, MR1 and MC2 are added. The superseded-WebView reasoning is corrected (PLAN.md:143); MainActivity.kt:305-344 confirms it. Renderer loss always ends the process (RendererLoss.kt:110-144, `exitProcess` in `finally`), so no unclosed job survives one. |
| 5 Commit-order and URI guards, M4 | CLOSED | TC1 with MC1 and MC2 (page commit order). T10 with M16 (`done` only after the flushes). TU1 with MU1: `check_target` covers empty, over-long, NUL, non-content, no host, non-canonical and non-foreign targets (export_append.rs:22-46). M4 is relabelled as equivalent, which source supports: `prepare_put` refuses any key outside `assets/` (asset_batch.rs:160-163), and `ungated_write_refusal` refuses only the gated keys and `native-reply` keys (store2_gate.rs:137-166). |

Rebuttals and alternative dispositions from round 1:
- Finding 2 takes the native-side option: ACCEPTED.
- Finding 5c takes the relabel option: ACCEPTED.
- Finding 6: the pre-PONR stop corner is answered by "a listing disagreement runs the JS route" instead of a parity exclusion: ACCEPTED, because the JS route then produces its own stop messages.
- Finding 10 becomes known limitation 7: ACCEPTED.

The plan made no rebuttals.

## Findings

### 1. SUBSTANTIVE: the SP2 "workers" branch groups by a key without Unicode normalization, so on macOS an NFC/NFD pair races (fix-in-this-PR; plan sections "Spike" SP2, "Copy", "Required tests" preamble)

**Evidence**
- The plan says that if SP2 is slow, "A adds case-routed workers (the grouping rule of asset_batch.rs:291)" (PLAN.md:75; also :125). It also says "Write order inside the copy is not part of the rule" (PLAN.md:48) and "No test pins write order inside the copy beyond the parity rule" (PLAN.md:211).
- `route_key` is `key.to_uppercase().to_lowercase()`. Its doc says "Unicode normalization is not applied here", and `write_entries` says that aliases it does not merge "are written on separate workers in no defined order" (asset_batch.rs:288-299).
- The JS route serialises collisions by `foldAssetKey`, which applies NFC before and after the case fold (assetBatchPipeline.ts:103-105). The page decides which fold member wins by file order.
- On a normalization-insensitive file system (macOS APFS by default; macOS is in scope under MC-5486), an NFC and NFD pair is one file. With route_key workers the final bytes are whichever worker renames last, not the later entry in file order. The plan's own vectors include an NFC/NFD pair (PLAN.md:216, 250). The native route would then land a different asset than the JS route under the same key. That is the named asset-lifecycle failure ("a native write lands a wrong asset ... or the result diverges from the JS route"), and it breaks the parity rule ("the same bytes under the same `assets/` keys").
- No planned test catches it. T5 runs on Windows, which is case-insensitive but not normalization-insensitive, and nothing asserts that the last entry in plan order wins within a fold group. T5's expected bytes for the case pair on a case-insensitive host are also not defined: a key-by-key comparison would read the same file for both keys.
- Status: reasoned from source; nothing executed. APFS normalization behaviour is platform knowledge, not checked on a host.

**Smallest correction**
- State that any worker split groups entries by the page's `foldAssetKey`. The cheapest form is a fold-group id in each `native_import_plan` entry, computed on the page, so Rust needs no NFC code. Within a group, entries are written in plan order by one worker.
- Replace "Write order inside the copy is not part of the rule" with "Write order across fold groups is not part of the rule; within a fold group, the last entry in plan order is what stays".
- Add a Rust guard, valid whether or not workers ship: a FileOps fake that folds case and normalization. NFC then NFD (and a case pair) in plan order leaves the later entry's bytes.
- Add a mutant: route by `route_key` instead of the plan's group id (if workers ship), or reverse the plan order within a group (sequential). The guard must kill it.
- Define T5's expected bytes per host fold group.

### 2. EDITORIAL: the order of the arm and the chooser launch, and what counts as a "chooser launch" (plan "Android source", SP1, K1)

- The page posts `arm(token)` without awaiting and then calls `input.click()` (PLAN.md:86). In LISTENER mode the arm reaches Kotlin through the WebMessageListener channel, and the chooser reaches it through the WebChromeClient file-chooser path. These are separate renderer-to-browser channels, so the arm is not guaranteed to reach the main thread before the launch. This is inferred from the Chromium architecture; I did not open Chromium source. If the launch comes first, the arm binds nothing and the import falls back to JS silently. That is safe but slow.
- SP1's branches do not cover this inversion. A run with inverted order would take SP1-fail and send MC-5480 back to the maintainer, although a small policy change would fix it.
- The plan binds "the next wry file-chooser launch" but does not say how a launch is recognised. Every launch goes through the overridden `startActivityForResult`, including the dialog plugin's save picker for export. wry launches through its own `StartActivityForResult` launcher with `fileChooserParams.createIntent()`, a GET_CONTENT intent (wry 0.57.1 WryActivity.kt:50-53, 124-128; RustWebChromeClient.kt:407-419). `launchActivityForResult` is final in Kotlin, so the `startActivityForResult` override is the only hook. Wrong-file captures are still caught by the identity check, so this is not a security hole.
- Correction:
  - SP1 records the arm-arrival and launch timestamps over about 10 picks.
  - Add a branch: if the launch ever comes first, the policy pairs an arm with a launch seen up to a short bound before it, or the page awaits the arm's reply before `click()` if SP1 shows user activation survives the round trip.
  - Name the launch criterion (intent action GET_CONTENT from the WebChromeClient path), and add a K1 case: a CREATE_DOCUMENT launch after an arm binds nothing.

### 3. EDITORIAL: the order before the PONR, and which held judge the planner uses (plan "Header listing and plan", "Point of no return")

- PLAN.md:122 lists the order as "listing, cross-check, routing and plan, held listing, `lockCancel`". Routing calls `heldJudge.observe` and `listedSize` (PLAN.md:119), and the judge is built from the held listing. Today the judge is built after the PONR, inside `if (heldListing !== null)`, and is null when `exportTauriPieceSource()` returns null (backuplocal.ts:2540-2556). The held listing itself comes before `lockCancel` (backuplocal.ts:2494-2502).
- Correction:
  - Write the order as "held listing and judge build, then routing and plan".
  - State that with no judge every `compare` is false, as the JS route writes everything then.
  - State that the native route runs only where `createRestoreAssetPipeline` is non-null, so `judgeBytes`'s `> smallLimit` branch (binAssetHeld.ts:211) never separates the routes.
- Also state that routing names come from the Rust listing's raw name bytes through `decodeEntryName`. The page index keeps no names for entries over 64 bytes (backupContainer.ts:225-230, 365-369). That mirrors the JS route, which takes the name from the header re-read at copy time (backuplocal.ts:2627-2634).

### 4. EDITORIAL: `native_import_close` on a copying job (plan "Job states and close rules")

- PLAN.md:112 says a close on a running job "stops between files; it is used only on teardown". No teardown caller is named, and no terminal state is named for a stopped job.
- A page `pagehide` or `finally` that closes a copying job would contradict MC-5481 and S11 (the copy finishes in the background).
- Correction: name the only caller, or refuse close with `busy` while copying (the importing page closes only after terminal, and the reattaching page never closes a copying job). Add that case to T12.

### 5. EDITORIAL: T10's closing `fstat` is a source call, not a FileOps call

T10 says the recording FileOps "reads the job state ... at the closing `fstat`" (PLAN.md:223), but the closing `fstat` re-check runs on the `RangeSource` (PLAN.md:129). Record it on the fake source, so M16 has a hook at both points.

### 6. EDITORIAL: small text corrections

- PLAN.md:154 cites KeepAliveService.kt:147-155 for "entered Stopping". The tap is entered at 147-149, and the Stopping timer is at 262-271.
- The plan cites `importSource.ts` by bare name. The file is `src/ts/importSource.ts`, not under `drive/`.

## Advisor corrections check

| Advisor correction | Landed | New defect? |
|---|---|---|
| 1-2 Restage; close-at-reload ships with the first PR that starts a job | yes: A0, Spike, A, B, C, D (PLAN.md:52-61) | None. A registers commands with no caller. The read reach is equal to the existing plugin-fs open of foreign `content://` URIs (android.json `fs:allow-open/read`; importSource.ts:269-278), and the write reach is equal to `put_assets_batch`. C before B is inert, because nothing can start a job. D depends on A and B. Each stage merges safely alone. |
| 3 Rust-driven listing; slim plan | yes (PLAN.md:116-120) | See finding 3 for the order of name sourcing. The page cross-check matches the JS `checkIndexedEntry` length checks. |
| 4 Memory bound | yes, 192 MiB accounted (PLAN.md:121); visibility is Q-R2-1 | None. |
| 5 Capture: pairing, token, new-page clear, clip item, no result expiry, phase note, R1 | yes (PLAN.md:85-91) | See finding 2 for the arm/launch order. A reload reuses the WebView without `onWebViewCreate`, but the stale capture is unusable without the old page's 128-bit token, and the next arm replaces it. |
| 6 Path arm to D | yes (PLAN.md:97, 185) | None. |
| 7 D3 at real shape; no order pin | yes (PLAN.md:297, 211) | The "no order pin" wording is too wide for fold groups (finding 1). |
| 8 Evidence rule for Rust PRs | yes (PLAN.md:63) | None. |
| 9-10 Risks; I1 wording | yes (PLAN.md:316-317, 173) | None. |
| Spike | Three questions, each with branches that a result decides (PLAN.md:69-79). The adb picker allowance is scoped to the spike per MC-5489, and only the Note 9 is used (D1). | SP1 lacks an arm/launch order branch (finding 2). |

## Tests and mutants check

- The labels are coherent:
  - T3 and T21 are compatibility guards that pass before and after.
  - T1, T1c and TD1 are regression reproducers against `6e4ca5df1`. They fail pre-fix because asset bytes cross through `put_assets_batch(_b64)` and no `native_import_*` call happens.
  - The tests of new modules are guards, and mutants prove they bite.
  - SP, D, P and R rows are diagnostics.
- Every listed mutant has a test that can observe it:
  - MS1 by TS1, M16 by T10 (with finding 5's hook), MU1 by TU1 (recording opener), MC1 and MC2 by TC1, MR1 by T19.
  - MK2 by K2 (the host fake records the flag), MK3 and MK4 by K3, MA1 by T1c.
- Missing: the fold-group guard and mutant (finding 1), and the close-while-copying case (finding 4).

## Decisions check

Nothing quiet was found:
- Deferring page stops during a copy, and the Stop-tap exception, are within MC-5481 and MC-5483 and keep JS-route parity.
- "An open supersedes a non-copying job" is a technical rule.
- The 10 s arm-to-launch window is technical, and its failure is a JS fallback.
- WAKE_LOCK rests on D7 (MC-5415..5419). It is still absent from `Agents/` (grep: only `Agents/mc/1033.md` mentions MC-5417/5419). The plan correctly keeps PR C from merging before D7 is folded into the log.
- MC-328 item 6 ("size + sample" resume) concerns the deferred resume of MC-5482. MC-5481's byte compare governs the re-pick here.

## Simpler path (advisory, MC-777)

- Finding 1 disappears with a fold-group id sent by the page. Rust then never needs its own normalization rule, which keeps the single-sourced container logic of A0.
- If SP2 says one thread is fast enough, keeping one thread removes the class outright.
- Otherwise none found. The remaining complexity comes from MC-5480 (the capture) and MC-5481 (the copy survives a reload), both decided.

## Evidence

Everything below was read; nothing was executed or built.

Snapshot: worktree `6e4ca5df1` (`git log -1`, `git status --short`). Crate source: `%USERPROFILE%\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\wry-0.57.1`.

Files read, at the cited lines:
- Inputs: the plan (whole), gate1-report-1.md, advisor-1.md, sizing.md, Agents/mc/1033.md, Maintainer-Context.md MC-328 (10685-10707) and MC-5410 (43077-43088).
- Rust: app_fs.rs 255-335 (plus a grep for 75-87, 155-198, 338-339); lib.rs 370-400 and 550-612; export_append.rs 1-60; store2_gate.rs 130-170; asset_batch.rs 155-170, 218-232 and 260-300; durable_write.rs 140-155 and 215-240.
- Android Kotlin: KeepAliveBridge.kt 30-170; KeepAliveService.kt 100-235 (plus a grep); HostMessageListener.kt (grep, 170-179); MainActivity.kt 280-400; RendererLoss.kt 85-160; capabilities/android.json.
- wry 0.57.1: WryActivity.kt 35, 45-60, 112-135; RustWebChromeClient.kt 400-440.
- TypeScript: bootstrap.ts 105-150; backuplocal.ts 2178-2182, 2320-2356, 2374-2378, 2440-2562, 2580-2700, 2826-2972; backupContainer.ts 200-236, 340-372 (plus a grep); binAssetHeld.ts 160-250; assetBatchPipeline.ts 103-105; keepAliveService.ts 690-740; maintenance.ts 73-145 (grep); launchTarget.ts 81; inFlightWork.ts 19; importSource.ts 265-280; backupRouter.ts (grep).

Greps:
- `MC-5417|MC-5419` in Agents/
- `stopKeepAlive`
- `WebviewWindowBuilder`: no second app window was found
- `foreign_content_uri`

Citations spot-checked and accurate: backuplocal.ts 2180, 2324, 2352, 2376, 2502, 2526-2527, 2873-2890 and 2932-2948; binAssetHeld.ts 170-175, 201-207, 211 and 238; asset_batch.rs 160-168, 263-284 and 291; store2_gate.rs 148-156; export_append.rs 22-46; app_fs.rs 276-294 and 311-315; lib.rs 385-394 and 556-607; KeepAliveBridge.kt 66-138; KeepAliveService.kt 225-227; MainActivity.kt 290-303, 317 and 305-344; maintenance.ts 90 and 145; launchTarget.ts 81; durable_write.rs 143-153 and 219-239. One drift is noted in finding 6.

Not verified (inherited, not decision-critical for this verdict): the Slice 0 probe and variant U numbers, the std Windows lines, the plugin-fs and plugin-dialog scope lines (accepted in round 1), and androidx routing through `startActivityForResult` (SP1 checks it).

## Artifacts

`C:\Users\yor42\AppData\Local\Temp\risu-1033\gate1-report-2.md` (this file). No other file was written, and no repository file or index was touched.
