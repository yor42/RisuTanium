[EDITORIAL]

# Gate 1 round 1: #1033 stage B build plan (B-PLAN.md)

## Summary
- Plan under review: `C:\Users\yor42\AppData\Local\Temp\risu-1033b\B-PLAN.md` (designer, 159 lines). Authority read: `Agents/stages/1033/PLAN.md` r3 (B rows, Android source, job and close rules, header listing and plan, page outcome, reattach, invariants, S1-S21, tests, mutants), `STAGE_HANDOFF.md` (A command surface MC-5612, worker plan, A0 editorials 5/6), `Agents/Findings-2026-11-30-rust-slice1-spike.md`, `Agents/mc/1033.md`, `1033-a0.md`, `1033-a.md`.
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1033-b`, `git log -1` = `e66d7bdb0` (Merge PR #1055), `git status --short` empty. Spike prior art read with `git show 46d5fc454 -- '*MainActivity.kt'` on `claude/1033-spike`.
- Verdict: the plan is faithful to r3 and buildable. Both changed contracts hold as written. C1: open, identity, listing, judge and plan all come before `lockCancel`; the copy is polled to a terminal state and closed before inlays and commit; written-this-page notes precede the copy; the sweep flag is in place; reattach runs before maintenance; `busy` never falls back to JS. C2: the arm is token-bound and limited to GET_CONTENT within 10 s, the result is paired by request code after `checkedActivityResult`, the take returns once, and the URI goes only to `native_import_open_uri`/`check_target`. All 8 findings are EDITORIAL. None of them blocks. Two are worth folding in before the coder starts: F1 (what happens when close does not answer `closed`) and F2 (where `assetDeletionSettled` sits).
- Designer risk 1 checked: the "safe fallback" claim is correct by the policy as specified. A launch that arrives before its arm binds nothing, the result is not captured, the take returns null, and the JS route runs. That costs a missed native route, not data. What happens if D1 fails is still worded too loosely (F4).
- Brief token note: the brief lists `[PASS]`. This role's token set is `[APPROVE]/[EDITORIAL]/[REJECT]`, and `[EDITORIAL]` belongs to both sets.

## Findings

### F1 EDITORIAL (fix-in-this-PR): what happens when the terminal close does not answer `closed`
- Plan Step 1 `runNativeCopy`: "then `nativeClose(job)` (expects `closed`), clear the flag, return". `nativeClose` is typed `'closed' | 'busy'`, with `noJob` mapped to closed. The plan never says what happens when the close at terminal answers `busy` or rejects with another error. I10 in the plan requires close (answer `closed`) before any inlay or commit, but nothing in Step 1 or 2 enforces it, and no mutant targets it.
- Consequence (reasoning): suppose the close is ignored and the page commits while the Rust slot still holds the terminal job. The page then reloads (`reloadOntoRestoredState`), and `nativeImportAtBoot` finds a terminal job. It shows the card and then `nativeImportReattachDone` ("...Your data is unchanged. Restore the same backup file again..."), which is false after a committed restore. Rust answers `busy` only while copying (`native_import.rs:504-517`: `close` checks `State::Copying`), so the trigger is a close rejection at the IPC level: rare, but it lands on a C1 commit-order point.
- Correction: state it explicitly. `runNativeCopy` throws unless the terminal close answers `closed` (or `noJob`), and `nativeClose` rethrows every refusal other than `busy`/`noJob`. The throw reaches the outer catch (`backupRestoreFailed`, `failed`) before any inlay or commit. Add a TC1 case where close rejects: no inlay write, no `commitStore2Import`, outcome `failed`. Add a mutant "close answer ignored" with TC1 as its killer.

### F2 EDITORIAL (fix-in-this-PR): X3 conflicts with pre-PONR step (g); `assetDeletionSettled` has no guard on the native route
- In Step 2, (g) puts `assetDeletionSettled()` and `writeMayHaveBegun = true` (backuplocal.ts:2527-2528, verified) before the native branch. Both lines sit inside the range X3 wraps (2506-2859). X3, however, lists only `skippedAssets`, `skippedInlays` (2506-2507) and `sawInlayPart` (2585) as moving above the `if`, and says `git diff -w` must show only those moves.
- I confirmed by grep over 2860-2986 that the tail reads only `sawInlayPart`, `skippedAssets` and `skippedInlays` from the pass, so that part of X3 is correct. The two statements still have to move above the `if` too, or be duplicated in the native branch. Without them the native copy could race a sweep delete in flight, and an exit after the copy started could be reported `canceled`.
- Correction: add the two statements to X3's moved list, with the `git diff -w` expectation updated. Optionally add a mutant "native branch skips `assetDeletionSettled`". A TC1-style timeline killer would do: the `assetDeletionSettled` spy resolves before `native_import_copy`. Otherwise list it as unguarded.

### F3 EDITORIAL (fix-in-this-PR): enforce SB1 on the built bundle
- The knob gating is right: `MEASURE` is a build-time constant (`src/ts/process/memory/measureFlag.ts:9`), and the pattern matches `copyMeasureLimits` (backuplocal.ts:544-553, verified). A release build therefore cannot reach either knob, and there is no setting and no UI. TK1, though, only tests the pure `parseNativeWorkersKnob(false, ...)`. Under vitest `import.meta.env.DEV` is true, so `MEASURE` is true and no test exercises the release fold (reasoning).
- The repository already enforces this for every measurement key: CI runs `pnpm check:dist` after `pnpm build` (`.github/workflows/ci.yml:135-137`), and `util/checkReleaseDist.mjs` `MEASURE_MARKERS` already lists `risu-measure-copy`.
- Correction: add `risu-measure-native-workers` and `risu-measure-native-identity` to `MEASURE_MARKERS`, add `util/checkReleaseDist.mjs` to Expected files, and name it as SB1's guard.

### F4 EDITORIAL (fix-in-this-PR, wording): risk 1 must spell out what happens if D1 fails
- Verified that SP1 measured only the JavaScript-interface arm. The findings file says "Page flow: `arm(token)` through the JavaScript interface", and the spike registered `__risuDiag1033` with `addJavascriptInterface` in both modes (`git show 46d5fc454`). In the default LISTENER mode, the channel arm reaches `HostMessageListener.onPostMessage` on the main thread (HostMessageListener.kt:61-74, 140-151). Its order against `onShowFileChooser` → `startActivityForResult` is unmeasured, as the designer says.
- Fallback safety verified against the policy as specified. `onLaunch` with no open arm does nothing, the later arm finds no launch, `onResult` has no binding, the take returns null, `native source: none captured` is logged, and the JS route runs. No data risk.
- The gap is in the wording. "If it fails, the stage handoff records it and lane A decides" could be read as allowing a merge with S1 (Load Backup on the native route) failing in the default mode. A failed acceptance row blocks the merge.
- Correction: say that D1 failing in LISTENER mode fails S1, and name the remedy now so it needs no new Gate 1 round. Preferred: r3's pre-approved SP1-inverted option (ii), a GET_CONTENT launch at most 2 s before the arm also binds, with r3's K1 1 s / 3 s cases and the S21 wording. Fallback remedy: the MC-5480 route (opened route only, back to the maintainer). See also "Simpler path".

### F5 EDITORIAL (known-limitation, wording): the "Invariants" claim about the legacy object is too strong
- Plan text: "an iframe without the token can only replace an arm". That is not the only thing it can do. In legacy mode the object reaches every frame (`addSeparateHostObjects`, MainActivity.kt:415-427, is used only when `bridgeMode()` is LEGACY or the listener cannot be installed, MainActivity.kt:321-341). A frame can call `arm(ownToken)` repeatedly, so the GET_CONTENT launch binds the frame's token. The frame then calls `take(ownToken)` and receives the picked `content://` URI string, while the page's take comes back empty and the JS route runs.
- This matches existing exposure: `OpenedFilesBridge.take()` hands opened-file URIs to every frame without any token in legacy mode (OpenedFilesBridge.kt:25-26). LISTENER mode accepts only the main frame from the app origin (BridgeScope.kt:37-39, HostMessageListener.kt:68). Legacy mode is reached only when the WebView lacks listener support, or by the debug-only force extra (BridgeScope.kt:29-33).
- Correction: reword to "in legacy mode, a frame can steal the arm and read the captured URI string (not the bytes), as `OpenedFilesBridge.take()` already exposes opened URIs. LISTENER mode is main-frame-only". Record it as a one-line known limitation.

### F6 EDITORIAL (fix-in-this-PR, small): no time bound on `takeImportPick`
- `hostRequest` waits until a reply with the matching `id` and method arrives, or until `release()` (hostBridge.ts:294-317, 222-235). The `onchange` handler awaits the take before `routePickedBackup`. If a reply is ever dropped (toCommand drops what it cannot parse without replying, HostMessageListener.kt:140-151), Load Backup hangs without a message. No busy entry is held yet at that point, so the user can retry, but the failure is silent.
- Correction: bound the take (for example 2 s → null → `native source: none captured` → JS route), so a lost reply also turns into the safe fallback. Add one TH1 case.

### F7 EDITORIAL (fix-in-this-PR, small): poll failures during reattach are unspecified
- `followNativeImport` polls every 500 ms "never closing a `copying` job", but the plan says nothing about a status rejection, or `noJob` (the slot is empty), during the follow. One coder might end busy while Rust may still be copying. Another might never end busy, which refuses every backup load until a reload. That one is recoverable, because a reload reattaches.
- Correction: state the rule. `noJob` or `state: none` means the job is gone: clear the flag, end busy, leave the card, show the notice. Any other rejection keeps polling and keeps busy. Add a T19 case.

### F8 EDITORIAL (known-limitation): the busy text after a native `busy`
- Open refused `busy` shows `backupLoadWorkInProgress` (en.ts:2084), which ends "Reloading the page also ends all work". For a native copy that is inaccurate: a reload reattaches and the copy continues (MC-5481). In practice the page's own busy entry refuses first. Only the risk-4 path (status failure, then a new attempt) reaches the Rust `busy`, and there a reload does lead to a resolution through the reattach card.
- Correction: one line in the PR body, no new string.

## Contract checks (C1, C2) against source

### C1 persisted asset lifecycle and commit order
- Pre-PONR order (plan Step 2 a-h) checked against backuplocal.ts. The guard check is at 2492 and on Tauri is gated by `releaseExclusiveHold`, which is null there. `heldAssetListing` is at 2497, `lockCancel` at 2503 and `assetDeletionSettled` at 2527. The native open, identity, list, judge and plan run in this gap and only read; noting keys in memory is harmless if a cancel follows. CONFIRMED (reasoning over source).
- Judge before `lockCancel`: X2 extracts the tauri branch at 2540-2556 (the `exportTauriPieceSource` null → no judge rule is kept), and TJ1/MJ1 kill a judge built with no source. CONFIRMED.
- Copy terminal, then close, then inlays, then commit: `native_import_copy` returns `{started:true}` at once (`start_copy`, native_import.rs:981-1032), and Step 1 polls status until terminal. TC1 kills MC1 (one status read) and MC2 (close moved to `finally`). Gap: F1.
- Written-this-page notes before copy: the planner `noteWritten` runs during `planNativeImport`, and T20/M25 guard it. CONFIRMED.
- Sweep flag (I7): `loadSweepFacts` `shouldStop` (maintenance.ts:90) already includes `busy.isBusy()`. The flag is the only stop on a reattached page and after a risk-4 failure. The manual clean-up also uses `loadSweepFacts` (maintenance.ts:348-352), so it is covered too. T18 runs on the live facts path. CONFIRMED.
- Reattach before maintenance: `startStore2Maintenance` is at bootstrap.ts:476 and the drains at 487/493. Busy and the flag are set before `nativeImportAtBoot` resolves, and the order test is patterned on `bootstrap.packSafeOrder.svelte.test.ts` (exists). The await sits after `loadedStore.set(true)` (429), so the UI is live for one fast status call (`status` is synchronous, native_import.rs:521). A restore started in that window is refused `busy` by Rust (`open_with`, native_import.rs:564-576). Acceptable.
- `busy` never falls back: T17/M29. The Rust open refuses while `copying` (native_import.rs:357-361, 573). CONFIRMED.
- Inlay reads after close: `InlayRestoreCollector.add` only reads slices (inlayBackupImport.ts:104-141), so moving it after the copy writes nothing early. CONFIRMED.

### C2 capture boundary
- Launch hook: the spike's three-argument `startActivityForResult` override saw 10 of 10 GET_CONTENT launches (findings SP1). The plan's override is the same shape. Wry's request code is fixed, so pairing identifies the chooser, not the pick (risk 2, carried).
- Result: captured after `checkedActivityResult` (MainActivity.kt:292-303, PickerResultPolicy.kt:40-67), which turns own-provider, `file:` and disguised local URIs into a cancel. `data.data` or exactly one clip item. CONFIRMED by the K1 cases plus the source.
- Token: 128 bits, hex validated, take once, cleared on a new arm and in `onWebViewCreate` next to `AppUpdateService.shared.newPage()` (MainActivity.kt:317). CONFIRMED.
- URI sink: only `native_import_open_uri`, which runs `check_target` before any open (native_import.rs:564-576). Phase notes carry no URI. CONFIRMED.
- Legacy exposure: F5.

## Other brief checks
- Workers knob: the release fold holds by the `MEASURE` constant. Enforcement: F3.
- Extraction guards: Step 0 runs on the unmodified base. All the named test files exist (listed under `src/ts/drive/tests`, `src/ts/android/hostBridge.test.ts`, `src/lang/localeParity.test.ts`). The Kotlin `universal` flavour exists (`buildSrc/.../RustPlugin.kt:30-35`). Kotlin JVM tests are not in CI, so a local run is needed, as stage 603 did.
- Reproducers: T1 fails on `e66d7bdb0` because the JS route sends assets through `put_assets_batch_b64`. T1c fails because no arm is posted. Both reasons are as stated. Vitest strips types, so the extra `native` field does not stop the base run. DESIGNED, NOT DEMONSTRATED (the plan says so).
- Mutants: every listed mutant has a named killer that would bite (reasoning). Missing: F1, F2 (optional).
- MC-058: 2 en keys, 7 locales by the translator, localeParity. The reattach card reuses `restoreStepCopy` (en.ts:804).
- No Rust change in B. C (keep-alive) and D (desktop path arm) are not pulled in. The reattach is platform-neutral, per r3.
- Citations spot-checked, all accurate at `e66d7bdb0`: 2088, 2117-2121, 2175-2179, 2492, 2497, 2503, 2506, 2527, 2585, 2639, 2852, 2859, 2866, 2987; backupRouter.ts 286-328; openedFiles.ts:90; maintenance.ts:90; bootstrap.ts:476; MainActivity.kt:317; BridgeScope.kt:127; proguard-rules.pro:54-56. One minor slip: the global `Window` declaration of `__risuTaniumOpenedFilesHost` is in `src/ts/android/openedFiles.ts:34`, not `hostBridge.ts`.

## Simpler path (advisory, MC-777)
- The one place where B's complexity buys real risk is the arm/launch ordering in LISTENER mode (F4). Building r3's option (ii) now would make capture independent of channel order: a launch counts if it falls within [arm - 2 s, arm + 10 s], one binding per arm. This removes the only unmeasured dependency with one K1 case pair, before any device time is spent. The security difference is small: only one chooser can be open, the take still needs the token, and the page's size, 8-window and listing checks plus Rust `check_target` back it up.
- Optional reduction: legacy mode is reached only on WebViews without listener support, or by the debug force extra. Leaving the legacy object out (no arm in legacy mode, so the JS route runs) would drop `ImportPickBridge.kt`, its proguard rule, the legacy branches in `hostBridge.ts`, T1c's legacy repeat and the F5 exposure. r3 says "both bridge modes", so this is advisory only.
- Otherwise none found: the subsystem's structure (page owns rules, Rust executes a plan) does not create the failure classes reviewed here.

## Rebuttals from a previous round
None (round 1 of B's plan).

## Evidence
- Read-only commands: `git log --oneline -3`, `git status --short` (worktree clean at `e66d7bdb0`). `git show 46d5fc454 -- '*MainActivity.kt'`, `git log --oneline -5 claude/1033-spike`. `sed -n` ranges of backuplocal.ts (450-600, 2030-3043), backupRouter.ts (1-328), maintenance.ts (1-160), bootstrap.ts (100-150, 420-520), hostBridge.ts (20-60, 150-340, 494-551), MainActivity.kt (270-440), HostMessageListener.kt (1-250), BridgeScope.kt (1-60, 110-140), PickerResultPolicy.kt, native_import.rs (330-365, 500-600, 975-1100), inlayBackupImport.ts (100-145), backupContainer.ts (30-60, 117-119, 225-260), measureFlag.ts, util/checkReleaseDist.mjs, ci.yml:133-137.
- `node -e` reading `src/ts/drive/tests/binGoldens/native-copy/vectors.json` keys: `version, entries, held, oversized, plan, planNoJudge, expected`; `expected` holds `heldPlanted, written, present, skipped, stored`; `expected.skipped` = `[{".hidden.png","invalidName"}]`.
- Grep: no tail identifiers other than `sawInlayPart`, `skippedAssets` and `skippedInlays` in backuplocal.ts 2860-2986 (count output: 1, 2, 3).
- Nothing was executed against the app: no tests, no builds. All behaviour claims above are reasoning over the cited source, except the SP1 facts, which come from the findings file.

## Artifacts
- This file only: `C:\Users\yor42\AppData\Local\Temp\risu-1033b\gate1-report-1.md`. No scratch files. No repository file or index touched.
