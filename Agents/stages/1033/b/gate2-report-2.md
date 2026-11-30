[EDITORIAL]

# Gate 2 round 2: #1033 stage B (Android wiring, capture, reattach)

## Summary
- **Under review:** the whole uncommitted diff in `C:\Projects\RisuAI\.claude\worktrees\1033-b` on HEAD `e66d7bdb0`.
  - `git status --short`: 22 modified files and 10 untracked files.
  - The new modified file since round 1 is `Agents/stages/1033/STAGE_HANDOFF.md`, the B section owed by round-1 E8. It is documentation only.
- **C1 (persisted asset lifecycle and commit order of the `.bin` import) and C2 (capture security boundary): unchanged since round 1 and still hold.**
  - I compared the worktree with round 1's scratch snapshot (`g2\wt`). It still holds the round-1 code for every TS file except the test file. The only TS source files that differ are `src/ts/bootstrap.ts` and `src/ts/drive/nativeImport.ts`.
  - In `nativeImport.ts` only the doc comment of `nativeImportAtBoot` changed.
  - In `bootstrap.ts` the native block and its comment moved above an unchanged comment group, and are still directly before `startStore2Maintenance`. So reattach still runs before maintenance (G4b killed).
  - The Kotlin changes are comment-only (see E3 below).
- **S1 is closed.** I re-ran G1, G5 and G7 myself in a fresh scratch copy. Each is killed by an assertion on the outcome itself (inlay facts or the stored inlay, the `failed` outcome, the `backupRestoreFailed` alert), not on a side effect of the test setup. E1's optional test kills G2 meaningfully.
- **Remaining items are EDITORIAL:**
  - N1: a misplaced comment in the test file, the same class as round-1 E2.
  - N2: the wording of one doc comment.
- **Verdict:** no SUBSTANTIVE finding, so the token is [EDITORIAL]. Neither N1 nor N2 needs re-review; check the corrected text against the diff.

## Findings

### N1 EDITORIAL (fix-in-this-PR wording)
- **Where:** the new E1 test is inserted between T14's comment and the T14 test.
- **Evidence:** `nativeImportRoute.svelte.test.ts:1045-1047`. Lines 1045-1046 ("Compatibility guard (T14, marker case with a byte-order mark)...") now sit above "Compatibility guard (E1)" at 1047 and the E1 test at 1048. The T14 test is at 1064 with no comment of its own.
- **Correction:** move lines 1045-1046 down to directly above the T14 test at 1064, or put the E1 test after T14.

### N2 EDITORIAL (optional wording)
- **Where:** `nativeImportAtBoot`'s doc, `src/ts/drive/nativeImport.ts:666-667`: "It asks for the status once and closes only a job that has not started copying".
- **Why it is inexact:** the follower this function starts (`followNativeImport`, `:614-662`) does close a copying job once it reaches a terminal state. Read on its own, "closes only" could suggest a started job is never closed.
- **Correction:** for example, "It asks for the status once, closes at once only a job that never started copying, and leaves a started copy to the follower; never throws."
- **Bootstrap comment:** the `bootstrap.ts` wording ("closes a job that never started copying") is accurate as written.

### Round-1 items verified
- **S1, closed:**
  - (a) T1b asserts `end.detail.inlays` equals the JS-route value (`:737-739`).
  - (a) The new TC1 valid-inlay case (`:826-843`) uses a hand-built single-part inlay in front of the vectors (`arrangeVectorsWithInlay`, `:531-556`). It asserts:
    - the order `close, inlay, commit`, where `inlay` is recorded by a pass-through mock of the real `writeAppInlay` (`:436-446`);
    - `written` 1;
    - the stored body read back through the real store;
    - one commit and outcome `committed`.
  - (b) Close-reject (`:845-856`) asserts outcome `failed`, `alertError(backupRestoreFailed)`, no inlay, no commit and the flag still set. It runs on the valid-inlay file, so "no inlay" is not vacuous: TC1 shows the same file does write one.
  - (c) T16 `failed` (`:869-879`) asserts the same.
- **E1, done:** "a throw after a ready open..." (`:1048-1062`).
  - The throw comes from `exportTauriPieceSource` through `buildTauriHeldJudge` at `backuplocal.ts:2563`. That is after `openNativeImport` set the flag (`nativeImport.ts:390`) and before `lockCancel`.
  - The test asserts the slot is `none` and the flag is false. Under G2 both stay held: only the `finally` close (`backuplocal.ts:3117-3121`) clears them, through `closeNativeJobQuietly` (`nativeImport.ts:276-286`).
  - It is labelled a compatibility guard, which is correct: the `finally` close existed before the remediation.
- **E2, applied:**
  - Recording/maintenance comments: `bootstrap.ts` now matches the base's adjacency. "Recording attaches handlers..." and "A store2 page that found its profile ready..." sit directly above `startStore2Maintenance`, as on `e66d7bdb0`.
  - "One status call": the wording is fixed in both places (see N2 for a nit).
- **E3, applied:** `ImportPickCapture.kt:5`. The invariant is stated at `ImportPickBridge.kt:6`, and `newPage()` (`ImportPickCapture.kt:81-90`) clears the arm, the binding, the capture and the remembered launch, as stated.
- **E4, applied:**
  - The test is relabelled "S21: ..." (`:907`).
  - There is one `//#region module mocks` (`:19`).
  - The header claim at `:12` is now pinned by TC1.
- **E8:** the `STAGE_HANDOFF.md` B section now exists. Its known-limitations list carries F5, E6, F8, G12, E5 and the interim boot-stop gap. Its mutant statement matches my re-run, apart from my extra R13 (equivalent, see below). The "Kotlin 525 tests" figure is session evidence; I did not re-run Kotlin, because the remediation's Kotlin change is comment-only.

## Rebuttals from the previous round
- Omission of the optional S1d (G12 test), with the reason "the page's size and listing cross-checks refuse earlier": ACCEPTED. It was optional in round 1, and the brief lists it as an accepted limitation. My re-run confirms G12 still survives; the PR body or handoff names it.

## Evidence (executed by me unless stated)
- **Snapshot:** worktree `C:\Projects\RisuAI\.claude\worktrees\1033-b`, HEAD `e66d7bdb0`, with the dirty and untracked set above.
  - Scratch copy `g2r2\wt`: `src`, `docs`, `patches`, `util` and the root configs copied with robocopy, plus a `node_modules` junction to `C:\Projects\RisuAI\node_modules`, which is also the worktree's own junction target.
  - `diff -rq src` between worktree and scratch: no differences. `cmp` of every changed non-Kotlin file: identical.
  - Vitest 4.1.12, Node from PATH.
- **Line endings:**
  - `git diff --stat`: 831+/331-. `--ignore-cr-at-eol --stat`: 830+/330-. The one-line difference is round 1's `hostBridge.test.ts` EOF terminator.
  - The remediated `ImportPickCapture.kt` (91/91), `ImportPickBridge.kt` (21/21) and `nativeImportRoute.svelte.test.ts` (1081/1081) are all CRLF (LF count / CRLF count).
- **Targeted tests** (scratch, `g2r2\base-run.txt`): `nativeImportRoute.svelte.test.ts`, `nativeImport.test.ts`, `bootstrap.nativeReattachOrder.svelte.test.ts`, `sweepNativeJobStop.test.ts` and `hostBridge.test.ts`. Result: exit 0, 5 files, 147 passed.
- **svelte-check** (worktree, `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check --output machine`; `g2r2\check.txt`): exit 0, 10243 files, 0 errors, 5 warnings in 3 files. The warnings are pre-existing and none is in a changed file.
- **Reviewer mutants** (`g2r2\rmut.cjs`). Each is one substitution in the scratch copy, run against the named test file, then restored with a sha256 check (no mismatch reported).

  | Mutant | Result | Killing tests |
  |---|---|---|
  | R1 = G1 native inlay parts dropped | KILLED (2/19 fail) | T1b, TC1 valid inlay |
  | R2 = G2 `finally` close removed | KILLED (1/19) | throw after a ready open |
  | R5 = G5 `runNativeCopy` throw gives `refused()` | KILLED (1/19) | TC1 close-reject |
  | R7 = G7 `failed` maps to `refused()` | KILLED (1/19) | T16 failed |
  | R14 (new) `failed` handled as `changed` (wrong message, refused) | KILLED (1/19) | T16 failed |
  | R4b = G4b reattach moved after `startStore2Maintenance` | KILLED (1/2) | R1 boot order |
  | R12 = G12 inlay `unreadable` check dropped | SURVIVED | accepted limitation |
  | R13 (new) native `sawInlayPart = false` | SURVIVED | equivalent mutant |

  - **Why R13 is equivalent:** `sawInlayPart` only selects `progress.phase('files')` (`backuplocal.ts:2999-3002`). `restoreCollectedInlays` runs whatever its value (`:3003`), so writing is unaffected and this is not a gap.
- **Session evidence used as input** (checked as follows):
  - `mutants-result.md` round 2 rows and `mutants-r2.log`: 18 session TS mutants KILLED. `mut\` is byte-identical to the worktree for every changed non-Kotlin file. I did not re-run these; my R-set independently covers the remediated rows.
  - `gmut-r2.cjs`: its G4 pattern no longer matches the moved block, which is why `g4.cjs` (G4b) exists. My R4b reproduces G4b.
- **Reasoning only:** N2 and the E3 wording. No device run; no Kotlin run (comment-only change since round 1, which ran Kotlin on the same code).

## Open items
- N1 and N2 wording (no re-review needed; check the corrected text against the diff).
- Carried for the PR body (unchanged from round 1): F8, E6, the E5 deviation, F5, G12, the mocked-command limit and the interim boot-stop gap.
- Device rows D1, D2, D5, D6 and R1 per `STAGE_HANDOFF.md`.

## Process note
- The session's `gmut-r2.cjs` appended `gmut-result-r2.txt` into round 1's reviewer folder `g2\`. This harms nothing, but it is not that reviewer's artifact.

## Artifacts (outside the repository, mine)
- `C:\Users\yor42\AppData\Local\Temp\risu-1033b\g2r2\`:
  - scratch copy `wt\` (with the `node_modules` junction);
  - `rmut.cjs`, `rmut-result.txt`, `rmut-run.txt`, `rmut-R*.log`;
  - `base-run.txt`, `check.txt`.
- This report: `C:\Users\yor42\AppData\Local\Temp\risu-1033b\gate2-report-2.md`.
- No repository file, index or session scratch was written.
