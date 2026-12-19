[EDITORIAL]

# Gate 2 delta review: the R-1a / B-1a hand-merge (ticket #2314)

## Summary
- **Snapshot.** Worktree `C:\Projects\RisuAI\.claude\worktrees\r1a`, branch `claude/r1a`, HEAD `8fb10f29b`.
  - Parents: `dce8db817` (R-1a, approved earlier in `Agents/stages/2314/g2-r2.md`) and `46753e933` (origin/main with B-1a #2317). Merge base `9d4c24f81`.
  - The working tree was clean before and after the review.
- **Scope.** I reviewed only the hand-merge. R-1a itself was not reviewed again.
- **Result.** The merge keeps both features intact on every contract I attacked:
  - B-1a's synchronous seal, then the abort, then the conversion;
  - one composed `release`;
  - both state-step APIs on one chain under one seal;
  - shared-ledger coexistence;
  - the action table;
  - locale keys.
- **The E4 deviation** (the Node module load is started before the clear and awaited after it) is fail-safe, and its reach is practically nil. It needs a PR-body line.
- **Findings.** Three EDITORIAL findings, none blocking:
  - a doc-comment wording slip;
  - an untested branch (the conversion on the Node-failure and load-failure path, mutant M2 survives);
  - the E4 deviation and its copy inaccuracy as a known-limitation line.
- **Blocking caveats.** None.

## Findings

### F1 EDITORIAL (known-limitation, one PR-body line): E4 deviation. A failed Node-store load now answers `ok:false` after the state file's arms were cleared
- **Where.** `src/ts/process/utility/schedules/scheduleRestoreClear.ts:27-58`.
- **Order now:**
  1. `import('./remindArmsLocal')` starts. Its rejection is mapped to `{ok:false, error}`, so the promise never rejects and leaves no unhandled rejection on the early-return path.
  2. Then `clearScheduleArmsForRestore()`, which seals synchronously (`scheduleState.ts:303`).
  3. Then `abortScheduledRunsForRestore()` and `await pending`.
  4. Only then `await loading`.
- **What changed from E4.** A load failure lifts the seal, queues the conversion and answers `ok:false`, but the state file is already `{v:1, arms:{}}`. PLAN-ERRATA E4 said "an import failure leaves the state file untouched".
- **Why the order cannot simply be reverted (executed).**
  - Mutant M5 awaits the load before the clear. It kills 12 tests, including:
    - B-1a's `scheduleClaimRelease` "a run in flight is aborted synchronously, after the seal";
    - `scheduleClaimPort` F1 and the T6c settle row;
    - `rtbBootRestore` T-S1 first life.
  - So the resolver's claim is confirmed: import-first breaks B-1a's synchronous-seal contract.
- **Fail-safe judgement (reasoning).**
  - The direction is disarm, never fire. The restore is refused, so the profile is not replaced.
  - The seal is lifted exactly once (M3 is killed by `scheduleRestoreClearLoadFail` and `scheduleRestoreClearNode`), and nothing double-releases. The failure path returns no `release`.
  - The user re-arms through "Turn on again".
  - This is the same class R-1a already accepted for a failed Node clear (`g2-r2.md`).
- **Reach (traced from source, not executed in a build).**
  - `remindArmsLocal` is statically imported by `remindStore.ts:4`.
  - `remindStore.ts` is reached from `bootstrap.ts` through the static `startReminders` import in the diff (`reminderTimer`).
  - So the dynamic `import()` resolves to a module already in the loaded graph. A load failure is practically limited to a broken build.
  - On the Node page, the state file is never written: every writer refuses unless `getAppStoreKind() === 'tauri'` (`scheduleState.ts:164,213,271`). So the clear there is a read-only no-op, and nothing changes.
- **Copy consequence.** On the near-unreachable Tauri load-failure path, `restoreSchedulesClearFailed` says Reminders "could not be turned off first ... Your current data was not changed" (`en.ts`, unchanged by the merge). In fact the state-file arms are off.
- **PR-body line.** One line covering the E4 deviation and this wording.
- **plan-level:** n/a (not a REJECT). It touches PLAN-ERRATA E4, which the session should mark superseded.

### F2 EDITORIAL (known-limitation or a cheap row): the conversion on the Node-failure and load-failure path is untested
- **Mutant M2.** It replaces `release()` with `lift()` in the `node.ok === false` branch (`scheduleRestoreClear.ts:55-57`). It **survives**: 0 extra failures over the baseline.
- **What is covered.** The seal lift on that path is covered (M3 killed). The conversion is covered on the `ok:true` path (M1 killed by 6 B-1a rows) and on the state-failure path (M7 killed).
- **Consequence if it regressed (reasoning).**
  - The `failed: interrupted` record of a granted, not-in-flight claim is delayed. It is not lost: `convertStrandedClaims` keeps its candidates for the next release (`scheduleClaimRegistry.ts:80-85`), and `resolveAbandonedClaims` converts own-stranded claims later.
  - On the Node page the claim port answers `unsupported`, so there are no grants.
  - This is not a safety seal, so not safety-critical evidence.
- **Optional fix.** One row in `scheduleRestoreClearNode.test.ts` or `scheduleRestoreClearLoadFail.test.ts` that grants a ticket and asserts the conversion after a Node failure would kill M2. The merge report's Uncertain 3 already names this gap.

### F3 EDITORIAL (wording): the doc comment over-generalises "the state file stays cleared"
- **Where.** `scheduleRestoreClear.ts:23-24` reads: "A clear that fails (the state clear or the Node clear) has already lifted the seal ... the state file stays cleared".
- **What is wrong.** For a failed state clear the file is not (necessarily) cleared. The clause applies to the Node clear and the load failure (line 15 states the latter).
- **Suggested wording.** "...answering `ok:false`; after a failed Node clear or load the state file stays cleared, which a later restore attempt tolerates."

## Contract checks (attacked; all hold)

### (1) Restore clear composition: `scheduleRestoreClear.ts`
- **Order is preserved.**
  1. The seal is set synchronously inside the call. `clearScheduleArmsForRestore` sets `sealed = true` before its first await (`scheduleState.ts:303`). The `import()` call before it only starts a promise.
  2. `abortScheduledRunsForRestore()` runs synchronously right after.
  3. The state clear is awaited.
  4. Then the Node clear runs under the still-held seal. `scheduleRestoreClearNode.test.ts` asserts "the seal is already set when the Node clear runs".
- **Release.**
  - One composed `release = lift + void convertStrandedClaims()` (`:38-42`), returned only on `ok:true`.
  - On the Node or load failure it is called once and not returned.
  - On a state failure, `clearScheduleArmsForRestore` releases itself (`:337-339`) and the step queues the conversion once (`:34-36`), as in B-1a.
- **No seal leak and no double lift** on any branch. Executed: M1, M3, M4, M5, M6 and M7 are killed; only M2 survives (F2).
- **Module graph.** The value imports are `./scheduleClaimRegistry` and `./scheduleState`; the only dynamic import is `./remindArmsLocal`. `scheduleModuleGraph.test.ts` asserts this, and it passes.

### (2) `scheduleState.ts`: two step APIs on one chain
- **Exactly one of each piece of state.**
  - One `chain` (`:44`), one `sealed` (`:46`), one `inChain` (`:113`).
  - `clearScheduleArmsForRestore` and `resetScheduleStateForTests` touch only those.
- **Main's `updateScheduleState` (decide/refusals/after/onEnd, `:248-293`).**
  - It is byte-identical to `46753e933`: `git diff 46753e933 8fb10f29b` shows only the header comment and the added `patchScheduleState` block with its types.
  - All 8 of main's callers in `scheduleClaimPort.ts` and the 1 in `scheduleClaimRegistry.ts:93` still bind to it. Grep counts: claim port 8, registry 2 (import plus call).
- **The renamed `patchScheduleState` (`:203-246`).**
  - Body unchanged from R-1a. `git diff dce8db817 8fb10f29b` shows only the name and comment.
  - Callers:
    - `remindStore.ts`: 3 calls at `:95`, `:140` and `:161`, plus the import;
    - comments in `remindArmsLocal.ts:234` and `remindLedger.ts:6`;
    - 25 occurrences in `scheduleStateStep.test.ts`.
  - No stale `updateScheduleState` call uses the patch shape. The types would reject it: `svelte-check` reports 0 errors.
  - No `vi.mock` of `scheduleState` exists anywhere under `src` (0 matches), so no test mocks the old name.
- **Shared `ledger` member: coexistence (traced from source).**
  - **The run port's writes.** It copies the stored ledger and sets only its own id:
    - `withLedgerEntry` (`scheduleClaimPort.ts:126-130`);
    - `resolveAbandonedClaims`, which skips every entry that is not `readRunEntry(...).kind === 'run'` in state `claimed` (`:329-334`);
    - `convertStrandedClaims`, which touches only granted ticket ids with a matching `claimed` entry (`scheduleClaimRegistry.ts:103-119`).
  - **Reminder entries are never touched by the run sweeps.** They are `notified` or `missed` (`remindLedger.ts:31`), never `claimed`.
  - **The reminder patches** (`transitionLedger`, `pruneLedgerPatch`) copy the ledger and set or delete only the reminder's own ids (`remindLedger.ts:132-165`, `:194-208`). Pruning runs only for deleted reminder ids (`remindCommands.ts:362-378`). The `remind` member does not collide with main's `day` and `caps`.
  - **Both writers read fresh inside the chain step,** so neither overwrites the other from a stale copy.
- **Observation, not a finding.** A reminder's `missed` entry parses as a run entry, which main's `scheduleLedger.test.ts:81` acknowledges. A `notified` entry reads `opaque`. These meet only if one id changes action. `updateSchedule` does not refuse an action change (`scheduleStore.ts:129-165`), but no UI changes an action, and ids are fresh. It is unreachable today.

### (3) `scheduleActions.ts`
- `ACTION_RULES = Object.create(null)`, `.run = runRule`, `.remind = REMIND_RULE`, then `Object.freeze` (`:30-39`). Both imports are kept, and the comment names run and remind.
- `remindRule.test.ts`, `scheduleList.test.ts` and `scheduleRunRule.test.ts` all assert keys `['remind','run']`. The first two also assert a null prototype and a frozen table, and they pass.

### (4) Locales (8 files)
- **The change sets were compared per locale (executed).** Two comparisons: base→main against R-1a→merge, and base→R-1a against main→merge. Each locale differs only in `restoreGrantHistoryClearFailed` and `restoreScriptsClearFailed`. Neither side's change was lost, and no keys were duplicated.
- **The inserted text is exact.** For all 8 locales, the text the merge inserts into main's two lines equals, character for character, the reminders sentence R-1a inserted into `restoreFolderClearFailed`.
  - Result: `hist=True scripts=True` for cn, de, en, es, ja, ko, vi and zh-Hant.
  - `restoreSchedulesClearFailed` is unchanged against main.
- **Order makes the sentence accurate.** The disarm runs before the grant-history and script clears, so the new sentence is true for those failures (`rtbRestoreInstall.ts:351-397`, `rtbBootRestore.ts:354-390`).
- **Tests.** localeParity and the other `src/lang` tests pass in the run below.

### (5) `scheduleList.test.ts`
- **The header comment** was updated ("so the reader is tested apart from the shipped table").
- **The shipped-table row** asserts:
  - sorted keys `['remind','run']`;
  - a null prototype;
  - a frozen table;
  - the inert loop for `remind`/`run` on a self-target entry.
- **Main's new `schedulesLeftOut` run row** is kept (`:124-131`).

### The resolver's extra files
- **Method.** `git merge-tree --write-tree --name-only dce8db817 46753e933` names exactly the 12 conflicted files. I then diffed the auto-merge tree `c2aaf012b` against `8fb10f29b`.
- **Result.** The only differences are the 12 files plus the 8 extras the merge report lists:
  - `remindArmsLocal.ts`, `remindLedger.ts` and `remindStore.ts`;
  - `remindRule.test.ts`, `scheduleModuleGraph.test.ts`, `scheduleRestoreClearLoadFail.test.ts`, `scheduleRunRule.test.ts` and `scheduleStateStep.test.ts`.
- No file was touched without being reported.
- `UtilityScreen.svelte` differs from both parents only as a clean auto-merge: both sides' deltas are present.
- **Line endings.** All 20 touched files are `i/lf w/crlf` (`git ls-files --eol`), with no mixed endings.

## Evidence (executed)
- **The brief's Vitest set, in the repository, at snapshot `8fb10f29b`:**
  - command: `node node_modules/vitest/vitest.mjs run src/ts/process/utility/schedules src/lang src/ts/drive/tests/restoreClearsScheduleArms.test.ts src/ts/storage/tests/store2/recoveryController.test.ts`;
  - result: exit 0, **45 files, 987 tests passed**.
- **`svelte-check`, in the repository:**
  - command: `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json`, with `NODE_OPTIONS=--max-old-space-size=8192`;
  - result: exit 0, **0 errors**, 9 warnings in 6 files;
  - the warnings shown are the pre-existing tsconfig "would overwrite input file" warnings;
  - `git status --short` was empty afterwards.
- **Mutants**, run in a scratch copy:
  - copied `src`, `patches`, the configs and `version.json`; `node_modules` is a junction to the worktree's;
  - test set: `src/ts/process/utility/schedules`, `src/ts/drive/tests` and `recoveryController.test.ts`;
  - the baseline in scratch has 52 failures that exist with no mutant applied (dist and build-artifact guards, not present in scratch). Each mutant is compared to that baseline by failing-test name.

| Mutant (`scheduleRestoreClear.ts`) | Extra failures | Result |
|---|---|---|
| M1: `release` without the conversion | 12 lines (6 tests: ClaimPort F1 and T6c, 4 ClaimRelease) | killed |
| M2: Node failure calls `lift()`, not `release()` | 0 | **survives** (F2) |
| M3: Node failure never releases | 2 tests (LoadFail, Node) | killed |
| M4: abort before the clear | 1 test (ClaimRelease "aborted synchronously, after the seal") | killed |
| M5: await the load before the clear (E4 as planned) | 6 tests (ClaimPort, ClaimRelease, rtbBootRestore T-S1) | killed |
| M6: load failure answers ok | 1 test (LoadFail) | killed |
| M7: state failure skips the conversion | 1 test (ClaimRelease "a clear that fails ... still queues the conversion") | killed |

- After the run, the scratch file was byte-identical to the original (`restored=True`).

## Observations (no action)
- **The shared ledger cannot tell actions apart** (main's own documented limit). It matters only if an item's action changes, which nothing does today.
- **`release` sets `sealed = false` unconditionally** (`scheduleState.ts:304-306`), so overlapping restores could lift each other's seal. This comes from main and R-1a, not from the merge.

## Rebuttals from the previous round
- None. This is a fresh delta round, with no earlier merge-review findings.

## Open items
- **PR body:** one line for F1 (the E4 deviation plus the `restoreSchedulesClearFailed` wording on that path). Optionally, one line for F2 if no row is added.
- **Plan docs:** PLAN-ERRATA E4 and S1 still use the old order and the old name `updateScheduleState` for our step (merge report Uncertain 2).

## Artifacts (outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\r1a-g2c\`:
  - `vitest-brief.txt`, `svelte-check.txt`;
  - `run-mutants.ps1`, `mutants-summary.txt`, `mut-M1..M7-*.txt`, `mut-baseline-full.txt`, `mut-base.txt`;
  - `mut\`: the scratch copy, with a `node_modules` junction to the worktree's. Remove only the junction link itself, never recursively.
- **Incident (minor, disclosed).** `git merge-tree --write-tree` stored unreachable tree and blob objects (tree `c2aaf012b`) in the shared object store. It changed no ref, no index and no working tree, and gc removes the objects.
