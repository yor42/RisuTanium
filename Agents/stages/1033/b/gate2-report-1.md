[REJECT]

# Gate 2 round 1: #1033 stage B (Android wiring, capture, reattach)

## Summary
- Under review: the uncommitted diff in `C:\Projects\RisuAI\.claude\worktrees\1033-b` on base `e66d7bdb0`. That is 21 modified files plus 10 untracked files (`git status --short`: 31 lines, the same before and after my runs). The readable view of `backuplocal.ts` was `git diff -w`.
- **C1: persisted asset lifecycle and commit order of the `.bin` import.** The code holds the contract as specified; I traced it against the source and the Rust slot. Failure scenario checked: something written before `lockCancel`, a commit or inlay write while Rust may still be copying, the sweep deleting during a copy, or `busy` falling back to JS. None of these occurs in the code.
- **C2: security boundary of what the native side may read.** The code holds this contract too. Failure scenario checked: a URI captured for the wrong launch or the wrong token, read before `checkedActivityResult`, or reaching any sink other than `native_import_open_uri`. None of these occurs.
- **Why the verdict is [REJECT]: one SUBSTANTIVE test-evidence gap (S1).** The code is not at fault. Three things in the native branch can be removed without any test failing:
  - the restore of the inlay parts;
  - the `failed` outcome of a refused terminal close (Gate 1 F1);
  - the `failed` outcome of a `failed` copy (plan T16).
- Three of my own mutants show it: G1, G5 and G7 survive the full route file. The binding plan rows (TC1's "close, then first inlay store write, then commit", and T16's `failed` -> `backupRestoreFailed`, `failed`) and coder-brief F1 ("outcome failed") ask for these assertions.
- The fix is test-only and small. plan-level: no.
- Everything else passes or is EDITORIAL.
- No Rust change. Nothing of stage C or D is built.

## Findings

### S1 SUBSTANTIVE (fix-in-this-PR; plan-level: no; plan sections "Required tests" TC1 and T16, Gate 1 F1 as bound by coder-brief.md): the native route's inlay restore and failed outcomes are unguarded
- **What the code does.**
  - The native branch collects the inlay parts after the close (`backuplocal.ts:2973-2985`). It refuses on `'unreadable'` (2980-2983).
  - It throws on `failed` (2960-2962).
  - A refused terminal close throws out of `runNativeCopy` (`nativeImport.ts:591-593`) into the outer catch, which ends `failed`.
  - I read the code as correct.
- **What the tests pin.**
  - `nativeImportRoute.svelte.test.ts` makes no assertion about inlays anywhere: grep `inlay|Inlay` over `nativeImport*.ts` tests returns 1 hit, the file header comment at line 12.
  - TC1 (`:740-764`) checks only `close` before `commit`.
  - The close-reject case (`:766-774`) checks only that there is no commit and that the flag stays set.
  - T16 `failed` (`:787-794`) checks only that there is no commit.
- **Executed proof** (my mutants in my own scratch copy; route file 17/17 pass under each):
  - G1: the native inlay loop iterates an empty list, so every inlay part on the native route is dropped. SURVIVED. If this regressed, a native restore would silently lose chat inlays, which is data loss on restore.
  - G12: the `'unreadable'` refusal is dropped. SURVIVED.
  - G5: a throwing `runNativeCopy` is caught and the restore returns `refused()` instead of `failed`. SURVIVED. This is coder-brief F1's "outcome failed".
  - G7: `failed` maps to `refused()`. SURVIVED. This is plan T16 "`failed`: `backupRestoreFailed`, `failed`".
- **Diagnostic** (scratch edit of the test only, then reverted): `end.detail.inlays` for the committed vectors is the same on both routes. Native T1b and the JS fallback both give `{"written":0,"skipped":[{"label":"risu-inlay-ffff...-0.part","reason":"invalid"}],"changed":false}`. So a one-line facts assertion can already tell G1 apart.
- **Correction (test-only):**
  - (a) In T1b, assert `end.detail.inlays` equals that JS-route value. This kills G1. Better: add a small native-route case with one valid single-part inlay. Assert that it is written, and the plan's TC1 timeline: close resolved, then the first inlay store write, then `commitStore2Import`.
  - (b) In the close-reject case, assert `alertErrorMock` with `language.backupRestoreFailed` (or the run outcome `failed`) and no inlay write. This kills G5.
  - (c) In T16 `failed`, assert the same. This kills G7.
  - Optional: an inlay part shorter than its index entry gives `backupFileChangedWhileReading` and no commit. This kills G12.
  - Re-run G1/G5/G7 with `gmut.cjs` (below) after the fix.

### E1 EDITORIAL (known-limitation, or an optional test): the `finally` close of a pre-copy job is unguarded (brief question)
- Answer to the brief's question, by code trace:
  - A throw between a `ready` open and the copy ends in the outer catch, then `finally`, which closes the job (`closeNativeJobQuietly(nativeJob)`, `backuplocal.ts:3117-3121`). Examples: `heldAssetListing()` at 2576, `buildTauriHeldJudge` at 2583, or a `lockCancel` refusal.
  - A plan fallback or cancel leaves `nativeJob` set after `planNativeImport` has already closed it. The `finally` then gets `noJob`, which counts as `closed`. Harmless.
  - `openNativeImport` and `planNativeImport` close the job on their own exits (`leave`, `nativeImport.ts:391-397, 487-493`).
- Mutant G2 (the `finally` close removed) SURVIVED, so nothing tests this.
- Consequence if it regressed: small. Rust `install` replaces any job that is not copying (`native_import.rs:357-364`), so the next open supersedes it. Only the page's job flag would linger and keep the asset sweep stopped for the rest of that page's life. No data risk.
- Optional test: `heldAssetListing` or the piece source throws after a ready open. Expect a close recorded, the slot `none` and the flag cleared.

### E2 EDITORIAL (fix-in-this-PR wording): `bootstrap.ts` comment placement and "one status call"
- The new comment block (`bootstrap.ts:477-479`) is inserted between `startStore2Maintenance`'s own comment ("A store2 page that found its profile ready deletes the old-format files...", 475-476) and its call. That comment now reads as if it described the native block.
  - Move the native comment and block above line 472's comment group, or move 475-476 down next to the call.
- "One status call; it never throws" (bootstrap and `nativeImportAtBoot`'s doc, `nativeImport.ts:666`) is inexact. A pre-copy job also gets a close call.

### E3 EDITORIAL (wording): Kotlin comments overstate
- `ImportPickCapture.kt:5`: "The URI goes only to the native import's open command; nothing else reads it." In legacy mode any frame can read it, as `ImportPickBridge.kt:11-13` itself says (F5). Reword to "the page hands the URI only to the native import's open command".
- `ImportPickBridge.kt:6`: "so a result delivered to a recreated activity is still seen before onWebViewCreate clears it". UNCERTAIN, by reasoning only:
  - On recreation, `onWebViewCreate` may run before `onActivityResult`. Then `newPage()` clears the binding first and nothing is captured.
  - Either way the fresh page never holds the old token.
  - State the invariant instead: process-wide state that survives a replaced activity object, cleared by every new page.

### E4 EDITORIAL (test hygiene)
- `nativeImportRoute.svelte.test.ts:822`: the test "TJ1: a pick whose link was not captured..." is not plan TJ1 (TJ1 is the held judge, `:930/:944`). Relabel it, for example "S21: ...".
- `:19` and `:21` duplicate `//#region module mocks`.
- The header (`:12`) claims "the copy ends before the first inlay write". That becomes true once S1 is fixed.

### E5 EDITORIAL (deviation, acceptable): T18 is narrower than planned
- Plan T18 asked for the `sweepRunFullChain` live path: delete nothing while the flag is set, delete the orphan once it is cleared.
- `sweepNativeJobStop.test.ts` replaces `runAssetSweep` with a recorder. It checks that `loadSweepFacts`' `shouldStop` reads `nativeImportJobActive()` live, through `runManualCleanUp`.
- That the sweep honours `shouldStop` is an existing, separately tested contract, and M27 is killed. Record the deviation in the PR.

### E6 EDITORIAL (known-limitation, one PR-body line): a JS-route restore is not refused while a Rust copy may still run (risk 4)
- After a status-call failure, the page ends `failed` with the flag set while Rust keeps copying (plan risk 4).
- A second restore on the same page is refused `busy` only on the native route (Rust `open_with`).
- A pick with no capture, or a desktop-style JS route, would run beside the Rust copy. `loadLocalBackupWith` never consults `nativeImportJobActive()`.
- Asset keys are content-named in practice, so a key collision with different bytes is unlikely, and the trigger needs an IPC failure.
- Either name it in the PR body, or (optional) refuse any `.bin` load while the flag is set.

### E7 EDITORIAL (information)
- G9: the follower closing while copying SURVIVED. Rust refuses `close` while `Copying` (`native_import.rs:509-511`), and so does the fake (`nativeImportFake.ts:294-296`). The page's terminal check is defence in depth that only Rust enforces in tests. Fine as is.
- G8: the native `tooLargeNames` path is not exercised. On an Android page the oversize list is empty in the route harness, per tests-result.md's TJ1 note. Fine as is.

### E8 EDITORIAL (owed outside the code)
- The F8 line in the PR body.
- The `Agents/stages/1033/STAGE_HANDOFF.md` B section with R1 (in plan Expected files, not yet in the diff).
- Device rows D1, D2, D5, D6 (plus diagnostics D1L, D3, D7) from the diff.
- Kotlin mutant rows: the session's table shows `BUILD FAILED` for all 7. Only 2 of the 7 (M43, M45b) were spot-checked as test failures rather than compile failures. The substitutions are syntactically valid Kotlin, so the risk is low. I did not re-run them.

## C1 checks (asset lifecycle and commit order); all traced in source unless marked executed

| Requirement | Result |
|---|---|
| Nothing written before `lockCancel` | Open, sample, list, cross-check, held listing, judge and plan all sit before `progress.lockCancel()` (`backuplocal.ts:2532-2582`) and only read. Executed: T15 (cancel from the list and plan hooks, no `lockCancel` mark, no write), M24 killed. |
| Judge built before `lockCancel`, only with a piece source | `buildTauriHeldJudge` returns null when `exportTauriPieceSource()` is null (`:509-515`). It is built only for a `tauri` listing (`:2583`) and is a fresh instance. MJ1 killed. |
| `assetDeletionSettled()` and `writeMayHaveBegun` before the copy (F2) | Moved above the `if` (`:2591-2592`). MD1 killed. |
| Plan keys noted written-this-page before the copy | The planner's `noteWritten` runs inside `planNativeImport`. T20 asserts every planned key is in `listAssetsWrittenThisPage()` at the fake's copy. M25 killed. |
| Status polled to terminal; invalid rows fully paged; close answers `closed` before any inlay or commit; a failed close fails the import (F1) | `runNativeCopy` (`nativeImport.ts:562-596`). The invalid paging loop is guarded against non-advancing cursors. MC1, MC2 and MC3 killed, and G6 (no paging) killed. The `failed` outcome itself is unguarded: S1. |
| `changed`/`sourceRead` give the JS route's message and refuse; `failed` throws | `backuplocal.ts:2956-2962`, matching the JS mapping at 2921-2928. M28 killed; G7 survives (S1). |
| `busy` never falls back | `openNativeImport` gives `busy`, then `alertError(backupLoadWorkInProgress)` and `refused('busy')`. M29 killed. |
| Fallback and cancel paths close the job | `leave` in open and plan. `runNativeCopy` closes when the copy cannot start. `finally` closes otherwise (E1). |
| Sweep stops while the flag is set | `maintenance.ts` `shouldStop` adds `native.nativeImportJobActive()` and reads it live. M27 killed. |
| Reattach before maintenance; pre-copy closed at once; copying never closed; busy held until terminal; `noJob`/`none` end busy (F7) | `bootstrap.ts:480-483` sits before `startStore2Maintenance` (G4 killed by R1). `nativeImportAtBoot` (`nativeImport.ts:668-693`): MR1 and M30 killed. Follow (`:614-662`): `none` breaks, a `noJob` rejection breaks, any other rejection keeps polling (G10 killed by the F7 test). A copying job is closed only at terminal (G9 survives, but Rust enforces it: E7). |
| Rust supersede premise | `Slot::install` refuses only while `copying` and drops any other job (`native_import.rs:357-364`). `close` refuses `busy` only in `Copying` (504-517). |

## C2 checks (capture boundary)

| Requirement | Result |
|---|---|
| GET_CONTENT only | Checked first in `onLaunch` (`ImportPickCapture.kt:50`). M44 killed (session). |
| Arm window, look-back (MC-5740), one binding per arm | Arm window `[arm, arm + 10 s]` (`:54`); look-back `0..2000` of the latest earlier launch (`:38-43`); the arm closes when it binds. Kotlin JUnit run by me: K1 cases pass, including 1 s binds / 3 s does not, latest-only, one arm only, CREATE_DOCUMENT never. M45a and M45b killed (session table). |
| Request-code pairing; single clip item | `onResult` (`:65-71`). The binding is cleared on any result with its code. A cancel, or several clip items, capture nothing. |
| Take once with the token; new arm or `newPage` clears | `take` (`:75-80`) and `newPage` (`:84-90`). `onWebViewCreate` calls it beside `AppUpdateService.shared.newPage()` (`MainActivity.kt:343-344`). |
| Launch path and result order | The three-argument `startActivityForResult` override (`MainActivity.kt:320-328`) is wrapped in try/catch and never blocks the launch. The result is read from `checked` after `checkedActivityResult` (`:294-311`), which turns own-provider, `file:` and disguised links into a cancel (`PickerResultPolicy.kt:40-67`). Compiles against the project's AndroidX: my Gradle run compiled the main sources. |
| Bridge modes | LISTENER: `importPick` commands go through `toCommand` (`BridgeScope.kt`) and `HostMessageListener.run`, behind the listener's existing main-frame/origin gate. Legacy: `ImportPickBridge` is exposed only in `addSeparateHostObjects`, with a proguard keep rule. F5 is recorded in the `ImportPickBridge.kt` and `hostBridge.ts` comments (wording nit: E3). |
| 2 s take bound (F6) | `importPickTake` races the reply against `IMPORT_PICK_TAKE_BOUND_MS` and cancels the pending request (`hostBridge.ts`). G3 (bound times 1000) killed by TH1. |
| URI sinks | The URI flows `PickedRoute.native` -> `LoadPickedLocalBackup` -> `loadLocalBackupWith` -> `openNativeImport` -> `nativeOpenUri` -> `native_import_open_uri`, which runs `check_target` first (`native_import.rs:571`). Notes carry only short reasons, counts and states. `refusalOf` reduces a Rust message to its leading letters, so no URI reaches a note. |

## Other brief checks
- **SB1 / F3:** both keys added to `MEASURE_MARKERS` (`util/checkReleaseDist.mjs:14`). The knobs fold through `MEASURE ? ... : NATIVE_IMPORT_WORKERS`, the same build-time constant pattern as the existing `risu-measure-copy`. The bundle check itself runs in CI's `check:dist`; I did not run a build.
- **Line endings:**
  - `git diff --stat` shows 783+/331-, and `--ignore-cr-at-eol --stat` shows 782+/330-. The only difference is `hostBridge.test.ts`: the base file ended in `})` with no newline (`git show HEAD:` tail `"\n})\n})"`), and the appended block adds the terminator.
  - Every new file is all CRLF (node count: 0 lone LF), matching its siblings (`i/lf w/crlf`).
- **Reproducers:** red1.txt shows T1a, T1b, T1c (channel) and T1c (legacy) failing on base `e66d7bdb0` for the intended reasons:
  - T1a and T1b: `pageAssetWrites()` 5, not 0;
  - T1c (both): `['click']`, not `['arm','click']`.
  - The current test file also imports `nativeImport` and cannot run on base. The red run was a T1-only scratch version (part1.ts/tail1.ts), as the plan designed. I accept it as session evidence; I did not re-run it.
- **Locales:** the 2 keys are in all 7 locales; localeParity passes (my run).
- **UI copy:** the en copy is as planned. F8 stays a PR-body line.
- **Scope:** no `src-tauri/src` change. No keep-alive, wake lock or desktop path-arm code.
- **Hand-back checklist against the diff** (coder-report "Checklist"):
  - F1: code done, test partial (S1).
  - F2: done (MD1 killed).
  - F3: done.
  - F5: done (wording E3).
  - F6: done (G3 killed).
  - F7: done (G10 killed).
  - F8: pending (PR body).
  - MC-5740: done (K1 pass in my run).
  - The coder's deviations 1-8 are accurate. Deviation 6's gaps were later filled by the test writer (T15 route, BOM marker, TJ1 source/no-source), except "cancel after copy start".
- **Process note (not a code finding):** coder-report deviation 2 records shell writes to granted test files and one ungranted file created and then deleted. That is the session's record to disposition.

## Rebuttals from the previous round
None (Gate 2 round 1).

## Evidence (executed by me unless stated otherwise)
- **Snapshot:** worktree `C:\Projects\RisuAI\.claude\worktrees\1033-b`, HEAD `e66d7bdb0`, with the dirty and untracked set listed by `git status --short` (31 lines, unchanged after every run). Node runs used the worktree's `node_modules`; scratch runs used `g2\wt\node_modules`, a junction to `C:\Projects\RisuAI\node_modules`. Vitest 4.1.12.
- **Targeted tests:** I ran this from the worktree:

  ```
  node node_modules/vitest/vitest.mjs run nativeImportRoute.svelte.test.ts nativeImport.test.ts sweepNativeJobStop.test.ts bootstrap.nativeReattachOrder.svelte.test.ts hostBridge.test.ts localeParity.test.ts backuplocalAssetBatchAndroid.test.ts backuplocalAssetBatch.test.ts backuplocalHeldAssetSkip.test.ts backuplocalOpenedSource.test.ts nativeImportPlan.test.ts restoreOpenedBackup.svelte.test.ts sweepRunFullChain.test.ts
  ```

  (full paths in `g2\run1.txt`). Result: exit 0, 13 files, 353 tests passed. The `backupRouter*` and `settingsRestore*` filters in the session's step0.ps1 match no file under `src/ts/drive/tests`, so their counts come from the session's filter run (step0-after: 21 files, 411 passed before the locale fill).
- **pnpm check equivalent:** `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check` gave exit 0, 0 errors, 5 warnings in 3 files, none of them changed files (`g2\check.txt`).
- **Kotlin:** I ran this in my own copy of the session's Gradle project, with `app/src` copied from the worktree, JAVA_HOME temurin-17.0.20:

  ```
  gradlew.bat :app:testUniversalDebugUnitTest --tests *ImportPickCaptureTest* --tests *BridgeScopeTest* --tests *PickerResultPolicyTest* --rerun-tasks
  ```

  Result: BUILD SUCCESSFUL. ImportPickCaptureTest 15/0 failures, BridgeScopeTest 60/0, PickerResultPolicyTest 24/0 (`g2\kt-run.txt` plus the JUnit XML).
- **Reviewer mutants** (`g2\gmut.cjs`, scratch copy `g2\wt`, one substitution each, restored and hash-checked against the worktree afterwards). Base in scratch: 4 files, 144 passed.

  | Mutant | Result | Killing tests |
  |---|---|---|
  | G1 native inlay parts dropped | SURVIVED | none |
  | G2 `finally` close removed | SURVIVED | none |
  | G3 take bound times 1000 | KILLED | TH1 x2 |
  | G4 reattach after maintenance | KILLED | R1 |
  | G5 close-reject gives `refused` | SURVIVED | none |
  | G6 invalid rows not paged | KILLED | paging test |
  | G7 `failed` gives `refused` | SURVIVED | none |
  | G8 `tooLargeNames` dropped | SURVIVED | none (path idle on Android) |
  | G9 follow closes while copying | SURVIVED | none (Rust/fake refuse) |
  | G10 follow ends on a status error | KILLED | F7 |
  | G11 invalid-name label wrong | KILLED | T1b |
  | G12 inlay `unreadable` check dropped | SURVIVED | none |

- **Session mutant table** (mutants-result.md, input, not re-run): all 19 TS rows KILLED and all 7 Kotlin rows KILLED (see E8 on the Kotlin rows).
- **Diagnostic:** the inlay facts of native T1b and the JS fallback, via a temporary scratch edit of the test file, reverted (`g2\diag-inlays.txt`).
- **Reasoning only (not executed):** wry's chooser goes through the overridden three-argument `startActivityForResult` (inherited from SP1, 10/10). The release bundle folds the knob keys (CI `check:dist`). The E3 activity-recreation order is UNCERTAIN. No device run.

## Open items
- S1 remediation (test-only), then a targeted re-check: re-run G1, G5 and G7 (and optionally G12) and the route file. No re-review of the code is needed if only tests change.
- PR body: F8, E6, E5 deviation, F5 known limitation, mocked-command limit.
- STAGE_HANDOFF B section (R1); device rows D1/D2/D5/D6 (+ D1L/D3/D7 diagnostics).

## Artifacts (all outside the repository, my own)
- `C:\Users\yor42\AppData\Local\Temp\risu-1033b\g2\` holds:
  - `bl-w.diff`, `run1.txt`, `check.txt`, `base.txt`;
  - `gmut.cjs`, `gmut-result.txt`, `gmut-run.txt`, `gmut-G*.log`;
  - `diag-inlays.txt`, `kt-run.txt`;
  - the scratch copy `wt\` (node_modules junction);
  - the Gradle copy `gradle\`.
- This report: `C:\Users\yor42\AppData\Local\Temp\risu-1033b\gate2-report-1.md`.
- No repository file, index or session scratch was written. I only read the session's `gradle\`, `mut\` and `redbase\` folders.
