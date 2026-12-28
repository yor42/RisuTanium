[EDITORIAL]

# Gate 2, round 1: #2679 second half, sub-tasks use the assistant's folders

## Summary

Snapshot: worktree helperfold, HEAD f556f5c22c2213f491afda4d7cd1f2fc6e5b56fb, tree clean before and after; base fc5259fc5. Windows, vitest 4.1.12, mocked native and model side.

The behavior is accepted. A helper gets no more than its root has, every piece of state named in the contract is read from the root, and pausing works from a helper on the desktop and on the Node server (both executed). One EDITORIAL finding: comments the change made false. No SUBSTANTIVE finding, no new-risk hold, no Maintainer question.

The three questions: saved data at risk: no. Key leak, or an outsider acting through something the user did not allow: no. Stuck app: no.

## Findings

### F1. EDITORIAL, fix-in-this-PR: comments that are now false

Not a behavior finding; no steps or loss. Each says a sub-task has only side-effect-free tools, or keeps its steps to itself.

1. `src/ts/process/utility/schedules/unattendedRun.ts:25-26`: "a sub-task's own calls stay with the sub-task". A helper's folder steps now reach `loop.onStep` and are stored and counted there (probe A below: `folder_write` rows of helpers in the stored reply). Only the pure calls stay with it.
2. `src/ts/process/mcp/toolCapability.ts:157`: "one child request ... with only side-effect-free tools".
3. `src/ts/process/mcp/toolCapability.ts:213-217` and `:220`: "The tools a read-only sub-task may run", "refused in a sub-task", "a sub-task marked read-only". A sub-task is no longer marked `readOnly`; it is `helper` and also runs `internal:folder`. `readOnly` now marks only the tool-free loops of schedules (`scheduledRun.ts:1547`, `:1954`, `schedulePrepare.ts:351`).
4. Same wording in test text: `src/ts/process/utility/tests/subRun.svelte.test.ts:2` and the title at `:588` ("a read-only sub-task runs only the side-effect-free tools"). True only for a turn without folders.

Closure: the wording names the folder tools, and the split between forwarded folder steps and kept pure steps.

## Answers to the nine points

1. **More than the root? No.** `runSubTask` passes the root's own `folder` / `grants` objects and filters by the root's `advertised` (`subRun.ts`, `advertisedFor.ts`). The gate refuses everything that is neither pure nor `internal:folder` (`toolAuthorize.ts:635`), also when the loop's own set names it. After that `folderTargetOf`, the rights check, the consent check, the floor, the deny rules and the root check judge the same objects. `delegateclient.ts:82` also refuses a loop with a parent. Executed: `folder_delete` and an unknown folder name from a helper in a schedule are both refused.
2. **State still read from the child? None that matters.** I went through every `WeakMap`/`WeakSet` keyed by `ToolLoopState` and every use of the loop's fields.
   - Moved to the root: `runIds`, `allowances`, `covers`, `folderChanged`, `authorityCeiling`, `conversation` (journal, audit, card label), `onUserWait`.
   - Already on the root: `budget`, `dispatchGate`, `approve`, `unattended`, `onStop`, `onToolCall`, rounds, errors, `runAutoApprove`.
   - Read from the child and correct there: `folder`, `grants`, `signal` (the root's objects), `advertised`, `helper`, `windDown`.
   - `toolAuthorize.ts:1048` still reads the child's `conversation`, but only for third-party servers, which a helper cannot reach.
   - Keyed by loop and unreachable for a helper: the Iris, app-data, checklist, reminder, delegate, run-server and loose-run maps.
   - The auto-create mirror is keyed by the grant entry, which is the same object.
   - `endAllowance` and `allowanceClasses` are only given the root.
3. **Runs without helpers: unchanged.** `rootOf` returns the state itself without a parent, and `subRun.ts` is the only place that sets one. The `readOnly` branch of `advertisedFor` returns before the new code. `internal:aiaccess`, Iris and plain chat pass the turn's own state.
4. **Ended during a running helper: the next call is refused.** Tests cover removed access, File operations off, Stop, the change limit and the closed path. Deny rules and the restore seal go through `getWorkspacePolicyView` and `folderTargetHolds` on every call, the same way as for the root (by reading).
5. **Schedules.** No dialog: `unattendedOf` and `approverOf` read the root. Pause and going on work on both hosts, see probes A and B. Each refusal was reported once. The step rows of the entry hold what the helper read before the question, and the asked call is not doubled.
6. **Undo and the report.** Two helpers one after another: one run id, one folder with `done: 2`, steps of both in order in the stored reply, one report with the right counts (probe A). Two runs at once in one folder keep different run ids and use the existing write lock and journal (by reading, not executed).
7. **File text reaching the parent.** Paths cannot hold a control character or line feed (`paths.ts` `FORBIDDEN`), are cut to 120 characters and bidi-escaped. The alias is the user's own name for the folder. See improvement I1 for what is left.
8. **Strings.** The four English strings are true and match MC-17350 and MC-17351. The seven translations say the same by my reading; parity test passed. In cn and zh-Hant the helper is called "the party that takes over the task" in the new sentence, because the older sentence uses the assistant's word for the helper; clear enough. No other user string and nothing under docs/ is now false (grep for sub-task, subtask, helper, delegat).
9. **Tests.** They prove the nine plan rows. See Evidence for the base run and mutants.

Commit message claims: checked against the diff, true.

## Improvements (not blocking, no label)

- **I1. Put the list of changed files before the framed answer.** `withChanges` appends it after the helper's text, which has no end mark. A helper that repeats text from a file ending in "File changes the sub-task made: ..." could make the parent believe in a change that was not made. Rare, and it gives no write and no permission. If the list came before `SUB_TASK_RESULT_FRAME`, everything after the frame would be data. `continuationNote` also replaces U+2028, U+2029 and brackets in names (`noteText`); `changeLine` does not.
- **I2. The folder name is missing for a Once folder.** `changeLine` takes it from the Undo reference, which a Once change does not have, so with two folders the parent sees a path without its folder.
- **I3. Two small test gaps.** Mutant `delegtext` survives: nothing asserts that a run with folders offers `DELEGATE_FOLDER_TOOL`. No repository test pauses a schedule from a helper; probes A and B did it and could be turned into tests.

Known limit for the PR body: a stored reply keeps its first 100 steps, so a helper that reads very many files can push later steps into the count. Undo works by run id and is not affected.

## Evidence

All runs through `lightrun.mjs`, from the worktree.

| What | Result |
|---|---|
| subTaskFolder, turnScopeSource, advertisedFor | 88 passed, exit 0 |
| unattendedRun, unattendedContinue, desktopPauseAlways, nodeRunnerContinue, subRun, advertisedFor, advertisedForUnattended, localeParity | 179 passed, exit 0 |
| subTaskFolder against the 11 pre-change sources (loaded from fc5259fc5 by a plugin) | 19 failed, 6 passed: every (NR) fails, every (CG) passes, as labelled |
| Supplied mutants rerun by me: `runid`, `gate` | applied, killed |
| Supplied mutants, author's logs read only: the other 12 | all applied, all with failures |
| Own mutants `purestep`, `gatemiss`, `alias` | applied, killed |
| Own mutant `delegtext` | applied, survived (I3) |
| Own mutant `rootws` (drops the no-workspace check in `subRun.ts`) | applied, survived; unreachable, since delegation is never offered with a workspace |

`gatemiss` is the same change in effect as the supplied `gate`.

**Probe A, desktop** (real runner, claim port, gate, pause store, journal; model and native side fake), 3 passed: a helper reads, then writes without a saved permission. The question is stored with the folder key and the read step, and nothing is written. After "once" the change runs, the run goes on with the "done earlier" note, and repeating the change is refused. After "deny" the file is unchanged and the note says so. No folder run stays open.

**Probe B, Node** (real `server.cjs`), 2 passed: same course for the assistant's server folder, one landing record each, outcomes `ran` and `denied` with reason `user`, undo reference on the run's id.

Not checked: `pnpm check`, CI, a real provider, a real device, the native Rust side.

## Artifacts

Under C:/Users/yoonc/AppData/Local/Temp/risu-b715/helperfold/g2/: `pauseProbe.test.txt`, `nodeProbe.test.txt`, `probe.config.mjs`, `mutant2.config.mjs`, `base.config.mjs`, `base.list`, `base/`, `probe.out`, `node.out`, and the logs `probe1.log`, `node1.log`, `base.log`, `reg.log`, `mm-*.log`. No repository file was changed.
