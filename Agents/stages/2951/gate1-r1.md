[EDITORIAL]

# Gate 1, round 1: plan-r2 for #2951 + #2938 (base 5d45c6e31)

## Summary
- I could not break the design. The order (copies first, then the index check and the protection in one link) holds on every removal path I read, including those of 0.1.3 and 0.1.5.
- No SUBSTANTIVE finding. Two EDITORIAL findings. They can go into the implementation checklist; the plan needs no new revision.
- One Maintainer question must be answered before the commit: after the new refusal, the next press can still write the in-between version and say "Restored 1 of 1 file." I ran this on the plan's prototype.
- One test row should be added (Improvement 1). A plausible wrong implementation passes every planned row.

## Findings

### E1. EDITORIAL. The "next press" column and one risk line leave out what the next press can do
- **Where:** Stage 1, table "The states in question", rows "Copy gone, change still listed (T5)" and "Copy damaged". Also Risks: "The next press works or names the file."
- **What is wrong:** the next panel does name the file, but it also offers "Restore anyway". Pressing it writes the version between the reply's two edits. Open item 2 describes this only for a copy that was already unreadable when the panel opened. It does not say that the plan's own refusal leads to the same panel.
- **Evidence, run on the prototype through the real step list** (`a.md` = `v0`, the reply writes `v1` and `v2`, the person writes `mine`, the copy of the first edit is lost while the panel is open):
  1. "Restore anyway": "Nothing was restored.", file `mine`. As planned.
  2. "Undo this reply" again: the panel shows "a.md: undo copy can't be read" with **Restore anyway** and **Skip changed files**.
  3. "Restore anyway": "Restored 1 of 1 file." and "a.md: undo copy can't be read", file `v1`.
- **Correction:** say this in the table and in Risks, and link both to Open item 2.
- **Follow-up class:** known-limitation, unless the Maintainer question below is answered with "in this PR".

### E2. EDITORIAL. One more test title becomes false
- `folderUndoEngine.test.ts` has the test "a used ticket is expired and a cancelled one releases its pins". After Stage 1 a waiting or cancelled ticket has no pins. The test still passes, so nothing will flag it.
- **Correction:** add this rename to the list (T12 and T13 already have theirs), for example "a used ticket and a cancelled one are expired".
- **Follow-up class:** known-limitation.

## Maintainer questions

### Q1. When the oldest undo copy of a file can't be read, may "Restore anyway" or "Skip changed files" still write the in-between version?
- **Today and with the plan:** yes. The panel names the file as "undo copy can't be read" and still acts on the newer edits of that file. The person's current content is saved first, so no content is lost. The result says "Restored 1 of 1 file."
- **Why it needs an answer:** MC-8008 item 11 says that "Undo this reply" puts each changed file back to its content from before the reply. The classifier design of #1269 (`Agents/stages/1269/PLAN.md`, classification and choices) skips only the unreadable step and the older ones. I found no ruling that accepts the result for this state. MC-16310 covers only changes known to have left the history, and it shows a notice first.
- **Why I do not list it as a blocking finding:** the behaviour is the same on the base, the plan makes it one press harder to reach, the panel and the result both name the file, and the plan already discloses it and asks for a decision. When to fix it is the open choice.
- **Options:**
  - a. Not in this ticket, build later, with a follow-up issue. Keeps the present scope. Consequence: a person who was just told "Nothing was restored." can get the in-between version on the next press.
  - b. In this PR: a reply Undo leaves a file alone when any of the reply's kept changes to it can't be restored. Consequence: it changes the shared classifier or planner, which `folderUndoPlan` and `folderUndoExhaustive` tests pin. Stage 1 and Gate 1 would reopen for that part.
- **Recommendation:** a. Tell the maintainer the three steps of E1, because the earlier message about Open item 1 ("also restores nothing") covers only the first press.

## Non-blocking improvements
1. **Add a test row for a copy that stays unreadable.** T27 covers a copy that can be read again. No row covers one that is still unreadable at the answer.
   - Mutant X3: rule c asks for every copy of the scope instead of the ticket's `copies`. It fails no planned engine row and none of the existing suites I ran. With that mistake, one damaged copy blocks the reply's whole panel answer on every press.
   - Row: the reply edits `a.md`, `b.md` and `c.md`; `a.md` = `mine`; the copy of `b.md` is deleted before the pre-check; `restore-anyway`. Expect restored 2 of 2, `b.md` skipped as `unrestorable`, texts `v0`, `w1`, `x0`.
   - I ran it. It passes on the prototype and fails with X3. It also passes on the base, so label it CG.
   - Cost: one short test. User cost: none.
2. **Assert that a refused ticket is used up.** The plan states it, but no row checks it. In T3, call `executeFolderUndo` a second time and expect `{ refused: 'expired' }`. It passes on the prototype. Mutant X7 (the ticket stays usable) survives without it. The surfaces close the panel, so this is only a guard.

## Answers to the five challenges

**1. The order of the answer.** Holds.
- Every removal writes the index first and deletes the copy after it: `removeLink`, `capsLink`, `resolveHeld`, `removeOwnedEntries` (workspace and grants), and the boot trim. The boot sweep deletes only copies no entry names. 0.1.3 and 0.1.5 have the same order (read from the tags). 0.1.4 was not read: the local tag `v0.1.4` is an old upstream tag from 2023.
- **Conflict and retry:** a conflicted index write deletes nothing. If an index write landed and its answer was lost, the change is gone and the copy may remain. The answer is then `changes-gone`, which is true.
- The one place that deletes a copy after a failed index write is `appendLink`. Its entry is still pending, and a pending entry is never in a panel's scope.
- **A stale index read:** the page store keeps no cached index, and the server reads the revision and the file under one lock.
- **A change removed between the pre-check's index read and its copy read:** the panel may list a file as unreadable, and the answer then says `changes-gone`. Correct.
- **A change undone on another surface meanwhile:** the file differs from what the pre-check saw, so the existing "a file changed" stop applies.

**2. Protection.** Complete.
- A pre-check that runs the Undo at once keeps its protection to the end (`finally` after `runPlan`). Removing it early fails the existing J34 rows a, b and d.
- The answer sets the protection in the link that read the index, and `finally` removes it on a result, a refusal or a throw. If it leaked, the existing E7 row would fail.
- Workspace and grant tickets use the same `executeTicket`. A cancel no longer touches a running answer.

**3. Other callers.**
- The only production callers of the ticket functions are in `folderUndoRun.svelte.ts`. `workspacePickRefusal` has one more caller, the desktop-only assistant grants.
- No server, runner, Rust or Kotlin code repeats the changed texts.

**4. The #2938 texts.** True in every state I found.
- `io`: the store can't be read, the picker fails, the granted folders can't be listed, or an internal failure. In each of them no folder was linked.
- `unverifiable`: access flags missing, taking the permanent access failed, or a security error (`Denied`). In each of them read and write access was not given.
- The other codes a phone pick can return name no computer and no network. No other model text of the folder tools names a computer.

**5. Tests.** The reproducers fail on the base for the intended reason and the guards are labelled right. T15, T29, T30 and the texts of T17 and T20 are no longer only designed, see Evidence. One coder can build the plan in one pass: I applied stages 1 to 3 in scratch (English only) with no surprise.

## Simpler path
- For #2951: none found. Holding without counting would need this same check on a Node server, and running the pre-check again would need a comparison with what the panel showed.
- For Q1 the cause is structural. The classifier decides per change, but the promise of "Undo this reply" is per file. A later ticket could add one rule per file for reply Undo ("all kept changes of this file, or none"). That would remove the class.

## Evidence
All runs used `lightrun.mjs`, `--maxWorkers=2`, in my own copy of the designer's scratch source. `node_modules` was the main checkout's.

| Run | Result |
|---|---|
| Engine rows T1 to T5, T7 to T11, T22 to T28, `folderUndoShared` with T6, `folderUndoExhaustive`, on the prototype | 63 passed, 1 failed (T13, expected) |
| The same rows without `Exhaustive`, plus my two rows, on the base | 16 failed: T1 to T8 and T22 to T27, the designer's variant of T5, and my "used up" row. The guards passed |
| T15, T29, T30 on the prototype | 3 passed |
| T15, T29, T30 on the base | 3 failed, as the plan predicts. T30 shows "Nothing was restored." plus "a.md: undo copy can't be read" |
| Mutants X1 (protection leaks after an answer), X5 (pre-check unprotected while it runs) | killed by existing rows |
| Mutants X3, X7 | survive, see Improvements 1 and 2 |
| Mutant X4 (the answer does not protect the undo entries of its scope) | survives. By reading, it is equal for the limits: an undo entry is never removed while a change it reverses remains |
| #2938 texts applied, 7 suites: `toolGateFolder`, `WorkspaceFolderSection` (with the T17 rows), `folderShare`, `folderTarget`, `folderclient`, `folderApproval`, `folderHelpers` | 466 passed, 1 failed (the pin T19 changes) |
| Six more surface suites on the prototype: 3 Manager, `ScheduledReplyUndo`, `folderUndoRunGrant`, `folderUndoRunGone` | 83 passed |

- **By reading only:** the Rust and Kotlin causes, the removal order in the old tags, X4.
- **Not run:** `pnpm check`, the full suite, T14, T16 and T18 as written, the locales, a real phone or browser, the old decoders (I7 rests on the designer's run).
- **Accepted limitations checked:** MC-16633 (#2983) and MC-16312. Neither is used against the plan.
- **Rebuttals from an earlier round:** none, this is round 1.

## Artifacts
In `C:\Users\yoonc\AppData\Local\Temp\risu-b715\folderfix\gate1\`:
- `fix\`: scratch source with the prototype and the English texts. I removed its `node_modules` junction.
- New rows: `fix\src\ts\process\mcp\folder\tests\g1.test.ts`, and the `GATE1` blocks in `ToolStepListUndo.svelte.test.ts` and `ScheduledRunsUndoDialog.svelte.test.ts`. The "NEXT press" row fails on purpose, to print the steps of E1.
- `mut.py`, `x3test.py`, `run.sh`
- Logs: `eng-proto`, `eng-base`, `surf-proto`, `surf-base`, `next`, `mut`, `g1-proto`, `g1-x3`, `t2938`, `mgr`

No repository file was written.
