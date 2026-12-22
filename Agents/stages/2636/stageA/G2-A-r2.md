[APPROVE]

# Gate 2, round 2 (re-check): #2671 Stage A "run producer"

Reviewer: fresh opus-reviewer, 2026-12-22. I stayed read-only in the repository; mutants ran only in a scratch copy under `%TEMP%\folderA\g2r2scratch`. Contract: security boundary, covering MC-14517 (the first production `openFolderRun` caller), MC-13512 (the run probe), MC-14948 (folder-changed) and MC-14940/MC-14946 (the pause rule).

## Summary

- The delta from the reviewed diff is exactly four changes: E1, N1, N2 and N3. Nothing else changed in the 17 tracked non-locale files.
- **E1 is closed.** The comment now states the accepted guarantee.
- **N1 is closed.** The new test A-T4b kills `MX-held-run-after-entries`, which survived round 1. I re-executed this in a scratch copy.
- **N2 is test-only and sound.**
- **N3 is fixed without weakening anything I checked:**
  - IA3: the close still runs in the `finally`, exactly once.
  - The probe count is unchanged.
  - The de-dup still shows a notice once per chat per (grant, reason).
  - No new path lets grants enter a run.
  - Three N3 mutants were all killed, and the pre-fix behavior (`MN3-told-at-open`) is killed by the new A-T10 test, so that test is a true reproducer.
- The 7 locale files each add exactly the 6 `en.ts` keys, with the same signatures and nothing removed. localeParity passes.
- **The brief's run command:** 515 files, 11078 tests, all passed (exit 0).
- **svelte-check:** 0 errors, 9 warnings, all pre-existing and none in changed files.
- I have no findings, no new-risk hold and no Maintainer question. Verdict: **[APPROVE]**.

## Findings

None, either SUBSTANTIVE or EDITORIAL.

## Disposition of round-1 items

These were advisory or editorial items, not rebuttals, so ACCEPTED/NOT ACCEPTED does not apply.

| Item | Status | Evidence |
|---|---|---|
| E1 comment wording | CLOSED | Line 2473 of `utilityConversation.svelte.ts` reads: "The close is issued before the count ends; the run's loop has ended, so no handle of it acts after this." This matches round 1's closure text. It is accurate because `void closeFolderRun(...)` comes before `folderGrantRunEnded`, and MA14b is still killed (below). |
| N1 IA9 untested | CLOSED | See "N1" below. |
| N2 PT-T3c race | CLOSED (test-only) | See "N2" below. |
| N3 de-dup swallows the notice | CLOSED | See "N3" below. |

### N1: A-T4b (`utilityGrantRun.svelte.test.ts`, describe "A-T4b")

- **Rig.** The `folderUndo` mock makes `folderRootKey` reject when `h.rootKeyFails` is set. `grantRunEntries` uses the lazily imported `folderUndo` module (`folderGrants.ts:336`, `:353`), so the mock reaches the `await folderRootKey(view.canon)` inside the entries build. The flag is reset in `beforeEach`.
- **Path.** `openRunGrants` is called at line 2095, inside the inner `try` whose `finally` is at line 2471. The rejection therefore lands in that `finally`.
- **Assertions.** The test checks:
  - one open;
  - `closes()` equal to `[{ run: 'run-1' }]`;
  - the probe false afterwards.
- **Executed result.** `MX-held-run-after-entries` moves `held.run = opened.run` to after `grantRunEntries`. Result: **KILLED**, and only `run_closed_when_the_entries_build_rejects_after_the_open` fails.
- **Classification.** This is a guard against an ordering regression, not a regression reproducer: the pre-fix code already had the right order.

### N2: PT-T3c (`pureToolsRun.svelte.test.ts`)

- **The change.** The test now awaits `import('../schedules/pageCanNotify')`, then one macrotask, before `sendUtility()`. That is the same module specifier UC loads with an unawaited dynamic import (`UC:229`), and the same module the test mocks.
- **Scope.** It is a test-side change only; no application code changed. It matches the round-1 diagnostic that passed under load.
- **Line endings.** The file stays LF in the index and in the working tree (CR=0, LF=590).
- **Execution.** PT-T3c passed in the brief's run. One pass under load is supporting evidence, not proof that the flake is gone; the mechanism was established in round 1.

### N3: the told keys (`utilityConversation.svelte.ts`)

- **What changed.**
  - `openRunGrants` no longer writes `toldGrantRefusals`. It still reads it to skip notices already told, and returns the new keys as `told`.
  - The caller adds those keys only inside `if (opened.notices.length > 0 && utilityConversation.runId === run.id)`, in the same synchronous block that appends the notices (lines 2097-2103).
  - Every early return yields an empty `told`: the list failure, the generic failure, the open failure and "no views".
- **IA3 (close exactly once).** Unchanged:
  - `held.run` is still set immediately after the open's failure return (line 170), before the refusal loop and the entries build.
  - The `finally` close is unchanged.
  - Executed: `MX-close-dropped` is KILLED by 4 tests (A-T4, A-T4b and A-T7 x2).
- **The probe count.** The increment and decrement are untouched. Executed: MA14b (decrement before close) is KILLED by `run_probe_true_from_run_start_to_finally`.
- **De-dup still shows the notice once per chat per (grant, reason).**
  - `told` is non-empty only if `notices` is: the push to `told` precedes the push to `notices` in the same iteration. The keys are therefore added exactly when they are shown.
  - No `await` separates the return from the add, so two overlapping runs of one chat cannot both show the notice: only the run whose id equals `utilityConversation.runId` shows and marks it.
  - A run that lost the conversation shows nothing and marks nothing, so the chat's next send tells the notice once.
  - Executed:
    - `MN3-never-told` (keys never added) is KILLED by `open_failure_notice_named_once_per_chat` (its second send must be empty);
    - `MN3-told-at-open` (the pre-fix behavior) is KILLED by the new test;
    - `MN3-told-before-runid-check` (keys added before the runId check) is KILLED by the new test.
- **No new grant entry path.** The producer condition `grantSubject !== null && grantsPaused === null && grantsAvailable()` is unchanged. `grantsPausedFor` input is unchanged. The single `openFolderRun` caller is unchanged; the delta touches neither of them.
- **A-T10 new test.** It simulates the switch by setting `utilityConversation.runId = null` while keeping the chat id. That is the condition the fix keys on. The real switch also changes the `conversationId`, and with it the key, so the test models the harder case: the same key must stay untold.

## Locale glance (the translator's work, new since `reviewed.diff`)

- **Additions.** `git diff -U0` of each of `cn`, `de`, `es`, `ja`, `ko`, `vi` and `zh-Hant` shows exactly 6 added lines and no removals:
  - `grantFolderMissingNotice`, `grantFolderReplacedNotice` and `grantFolderFailedNotice`, each `(name: string) =>` a template using `${name}`;
  - `grantFoldersUnavailableNotice`, a plain string;
  - `folderAccessChanged` and `folderChanged`, plain strings at the nested positions `en.ts` uses.
- **`en.ts`** is unchanged versus `reviewed.diff`.
- **Line endings.** CRLF is consistent in all 8 files (CR count equals LF count).
- **Parity.** `src/lang/localeParity.test.ts` passed in the run below.
- **Not reviewed.** Copy quality and the ui-copy questions were outside this re-check's brief.

## Accepted limitations carried (not findings)

- **MC-14949** (scope cut, follow-up #2679): schedules and sub-tasks stay grant-free.
- **Plan risk (b):** the probe goes false when the close is issued. E1 now states exactly this.
- **Plan risk (c) and P6:** the "folder access changed" wording.
- **MA12** is EQUIVALENT-UNTIL-C.
- **SA10** is evidenced by the `refused` tag only. The live check is Stage F.
- **The round-1 Gate-1 advisory** (a per-grant `grant-expired` reads "can't be opened") stays optional and unaddressed.

None of their triggers fired in this delta.

## Maintainer questions

None.

## Evidence

### Snapshot

- Worktree `C:\Projects\RisuAI\.claude\worktrees\folderA`, HEAD `c00b489ee18b4aae19a845d963341a154220910e`.
- The uncommitted changes are 25 tracked modified files plus 3 untracked tests (28 status lines). `git status --short` was unchanged by this review.
- The current non-locale diff is in `g2r2scratch\current.diff` (839 lines).
- **Delta versus `g2scratch\reviewed.diff`.** I diffed the two with `diff --strip-trailing-cr`; the output is `g2r2scratch\delta.txt`, 91 lines. It contains:
  - the `pureToolsRun` hunk;
  - the `openRunGrants` `told` changes;
  - the caller's add loop;
  - the E1 comment;
  - nothing else beyond hunk offsets.
- **The untracked tests.**
  - `utilityGrantRun.svelte.test.ts` changed: its SHA-256 is now `676c01d4…2915`, versus round 1's `CF691CA6…`.
  - `folderGrantRunCount` (`9753d9c9…`) and `advertisedForGrants` (`360a2e43…`) are unchanged from round 1.
- The UC SHA-256 is `2D18FCA1…E5C3` in both the worktree and the scratch copy after the mutants.

### Runtime

- Node with vitest 4.1.12.
- `@tauri-apps/api` 2.12.1. `invoke` calls `__TAURI_INTERNALS__.invoke` synchronously (`core.js:327-329`), so the close hook runs before the decrement. That is why the "read inside close" assertion is deterministic.
- svelte-check through `node_modules`, with `NODE_OPTIONS=--max-old-space-size=8192`.

### Commands and results (executed)

1. **The brief's run, in the worktree.** `node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/process/mcp src/lib/Utility src/lib/Setting/Pages/Advanced/ToolApprovalLog.svelte.test.ts src/lang/localeParity.test.ts`
   - Exit 0: **515 files, 11078 tests passed**.
   - Log: `g2r2scratch\broad.txt`.
2. **svelte-check, in the worktree.** `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine`
   - Exit 0: `COMPLETED 12281 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`.
   - Warnings appear only in the `WindowedSegment` harnesses, the `Hold*` fixtures and `tsconfig.json`, the same set as round 1.
   - Log: `g2r2scratch\check.txt`.
3. **Clean scratch run of `utilityGrantRun.svelte.test.ts`.** Exit 0, 18 tests (`g2r2scratch\clean-run2.txt`).
4. **Mutants** (`g2r2scratch\mutate.ps1`; each is an exact-string edit with a single match asserted, and the original bytes are restored).

   | Mutant | Mutation | Result | Failing tests |
   |---|---|---|---|
   | MX-held-run-after-entries | `held.run` after `grantRunEntries` | KILLED | A-T4b |
   | MN3-told-at-open | `toldGrantRefusals.add` inside `openRunGrants` (the pre-fix behavior) | KILLED | A-T10 lost-conversation test |
   | MN3-told-before-runid-check | keys added before the runId check | KILLED | A-T10 lost-conversation test |
   | MN3-never-told | add loop removed | KILLED | `open_failure_notice_named_once_per_chat` |
   | MX-close-dropped | `finally` close removed | KILLED | A-T4, A-T4b, A-T7 x2 |
   | MA14b | decrement before close | KILLED | `run_probe_true_from_run_start_to_finally` |

   The scratch UC hash after the mutants equals the worktree's.

### Incident in my own procedure (no repository effect)

- My first scratch tree lacked `src-tauri`, so the first mutant pass failed at import for every mutant. Those results are invalid and were discarded.
- That pass had not finished when I started the retry, so its MA14b overlapped the retry's clean run and produced one contaminated failure (`clean-run.txt`, 14:19:16 versus MA14b at 14:19:25).
- I added `src-tauri`, restored the scratch UC (hash verified), and re-ran sequentially once nothing else was running. Only the sequential results above are used.
- No repository file was touched.

### Execution versus reasoning

- **Executed:** the test runs, svelte-check and the mutants above.
- **Reasoning (source trace):**
  - the claim that no new grant path exists;
  - the claim that no await separates the notice from the told add;
  - the classification of N2's sufficiency.
- All execution is mocked at the invoke wire. No native or live behavior is proven here.

### Artifacts (all outside the repository)

`C:\Users\yor42\AppData\Local\Temp\folderA\g2r2scratch\`:
- `tree\`: a scratch copy of `src`, `src-tauri` (without `target`), `patches` and the root configs, with a `node_modules` junction to `C:\Projects\RisuAI\node_modules`;
- `mutate.ps1` and `mutants\*.txt`, including `summary.txt`;
- `current.diff`, `delta.txt`, `broad.txt`, `check.txt`, `clean-run.txt` (contaminated, kept for the record) and `clean-run2.txt`.
