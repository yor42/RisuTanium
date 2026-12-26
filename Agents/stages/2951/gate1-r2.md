[REJECT]

# Gate 1, round 2: plan part 4 (`plan-r4-part.md`) for #2951 + #2938

## Summary
- One SUBSTANTIVE finding (F1, defect). On Windows and macOS, the new "Undo the rest" can delete a file whose letter case the AI changed, while the panel and the result say the file was skipped. The fix is a few lines in one function plus one test. I built it in scratch and it works.
- Everything else held: the rule, the offer, the late answers, the other callers, the texts and the tests.
- Reject streak is now 1 (it was 0).
- No Maintainer question.
- Machine rule kept: all runs through `lightrun.mjs`, at most five files each, at most two at once. I wrote nothing in the repository.

## Findings

### F1. SUBSTANTIVE, defect, blocks-merge. "Undo the rest" deletes a file that differs from the listed one only in letter case
- **Contract:** requirement 1 of the plan (a reply Undo ends each file as it was before the reply or leaves it untouched), MC-16636, and requirement 2 (a file left alone is named, not counted as restored). REVIEW-RULE point 2.
- **Steps (Windows or macOS, normal case-insensitive disk):**
  1. The person asks the AI to rename `readme.md` to `README.md`. On a computer `folder_move` refuses this with "A file already exists at the destination; nothing was moved."
  2. The AI deletes `readme.md` and creates `README.md`. Both are allowed calls. Both undo copies are fine, and nobody changes a file.
  3. The person presses "Undo this reply". `readme.md` answers `not-exact`, because `README.md` is there. So it counts as blocked, and the new panel opens: "readme.md: can't be checked safely, skipped".
  4. The person presses "Undo the rest".
- **Expected:** the file is brought back as `readme.md`, or it stays as it is.
- **Observed** (real engine, the write fake with `insensitive: true`, a second fine file `b.md`):
  - The answer is restored 2 of 2, with `readme.md` in the skipped list.
  - `README.md` is deleted and `readme.md` is not created. On disk it was one file, and it is gone.
- **Today:** the panel offers only Close here. So this button makes the state reachable without any other fault. If another file was changed, "Skip changed files" can already do it today.
- **How likely:** rare.
- **What is lost:** the file leaves the folder. Its content is still in the Undo history. A second press of "Undo this reply" brings it back (I ran it). But the app has just said the file was skipped, so a person has no reason to press again. After 30 days or 50 newer changes the content is gone for good.
- **Why it blocks although it is rare:** point 2 counts saved data as lost even when a copy could bring it back. It is also not a case of two faults at once.
- **Cause:** `pathsLeftAlone` ties files only by an equal path. `readme.md` and `README.md` are one file on such a disk but two paths in the history.
- **Affected scope:** `folderUndoPlan.ts`, for workspaces and assistant folders. The sentence in Risks "no case here loses or damages a file" is also wrong for this case.
- **Evidence:** `case-fix.log` (plan), `case-base.log` (base), test `gcase.test.ts`. Native side: `verify` in `src-tauri/src/folder_fs/walk.rs` answers `NotExact` when the name on disk is spelled differently.
- **Not affected:** a rename through a temporary name (two moves). Both moves are tied, all names stay, and only Close is left. This is better than today.
- **Closed when:** with that reply on a case-insensitive disk, no choice deletes `README.md` while `readme.md` is not restored, and both names are listed. One RR row covers it.
- **A fix that works (scratch):** in `pathsLeftAlone`, compare names after `normalize('NFC').toLowerCase()`, as `folderConsent.ts` does for folders. Result: `b.md` is restored, `README.md` stays, both names are listed, and the next press shows Close. The Plan, Exhaustive and Engine suites and my random check still pass (`case-tied.log`). On a disk where the two names are different files, the only effect is that both are left alone.

## Known limitations (one line each for the PR body, no fix needed)
1. **A new file is removed although the file it replaced can't come back.** The AI deletes `a.md` (over 5 MiB, so no copy) and writes a summary `b.md`. "Undo the rest" deletes `b.md`. Occasional. Nothing is lost for good: `b.md` keeps an undo copy, and the panel names `a.md`. This follows MC-16639, which works per file. It is missing from the plan's table.
2. **The late refusal is not exact for a file that is left alone.** If only a change of that file left the history while the panel was open, the text still says "Changes this Undo needs are no longer kept." Rare. Nothing is lost, and the next press works.
3. **"Skip changed files" can restore nothing** when "Restore anyway" stands beside it and the changed file is the only one that can be restored. As today.
4. **A file without a write is counted as restored.** The AI changes a file and changes it back in one reply, another file can't be restored, and the person edits the first one while the panel is open. Rare. Nothing is lost. As today for the changed-files panel. By reading only.

## Answers to the challenges

**1. The rule.** Holds, except for F1.
- I ran 250,000 random histories on four names. They had edits, moves in all directions, creates, deletes, another reply's changes, changes by a person, earlier single and partial Undos (also stopped halfway), marks, lost copies, blocked files and files over 5 MiB.
- In every reply Undo a file went back to before the oldest open change or stayed. Under "Skip changed files" I checked this for files with a reason of their own. No move was split under "Restore anyway". No file had two rows.
- Without a change that can't be restored, every plan was equal to the old planner's. Undo of a single change did the same as today in all cases.
- After "Undo the rest" or "Skip changed files" alone, the next press always showed Close (30,427 of 30,427).

**2. The offer.** Right in all these histories.
- `skip` and `rest` always restore something, and `close` never hides something.
- Without "Restore anyway", the answer `skip` did exactly what the panel was built from.
- If a file changes after the panel opened, the answer uses what the pre-check saw and stops at that file (T61). A file left alone stays so, even if it could be read again by then.

**3. Callers.** The only production users of the changed exports and fields are `folderUndo.ts`, `folderUndoUi.ts`, `folderUndoRun.svelte.ts` and `FolderUndoPanel.svelte`. No server, runner or Rust code uses them. All test fixtures with the old fields are in the plan's list. I found nothing a person loses beyond the rulings.

**4. Title, rows and result.** True in the states I went through, except in F1. The buttons, focus and names of the panel are as the plan says (T58, T59, T62).

**5. Tests.**
- The RR rows fail on the base for the stated reason and pass on the prototype. The labels are right.
- One more wrong version, where the panel lists what Skip would leave out, is caught by the existing rows J25 and J28.
- F1 is the wrong version that passes every planned row, because no planned row uses a case-insensitive disk.
- One coder can build it in one pass. Both diffs applied cleanly to the worktree's source.

## Simpler path
None found. The plan already moves the decision from each change to each group of tied files, which is what round 1 suggested. F1 needs only a wider idea of "the same file" in that one place.

## Evidence

| Run | Result |
|---|---|
| Prototype: Plan, Exhaustive, Engine, Ui, plus my case test | 193 passed |
| Prototype: ToolStepList, GrantUndo, dialog, RunGrant, Manager engine | 121 passed |
| Base with the new tests: Plan, Exhaustive, Engine, Grant, plus my case test | 32 failed, 190 passed. The failures are RR and NEW rows and rows the plan lists as changed |
| Base with the new tests: the five surface suites | 17 failed, 104 passed. The same |
| Random check, 250,000 histories, old planner beside the new one | passed |
| Letter case: base, prototype, prototype with the fix | see F1 |
| Fix for F1 with Plan, Exhaustive, Engine and the random check | 174 passed |

- **Snapshot:** HEAD 723b4f049 plus the uncommitted stages 1 to 3, copied from the worktree, with `proto.diff` and `tests.diff` applied.
- **By reading only:** the native `not-exact` answer, the wiki text, known limitations 2 and 4.
- **Not run:** `pnpm check`, the full suite, the designer's 32 mutants, the Chain suite on the unchanged prototype, the translations, a real Windows, macOS or Android folder.
- **Accepted limitations checked:** MC-16633 (#2983) is not used against the plan. The row text for a file that never had a copy is not raised.
- **Rebuttals from round 1:** none.

## Artifacts
In `C:\Users\yoonc\AppData\Local\Temp\risu-b715\folderfix\gate1b\`:
- `fix\` and `base\`: source copies. I removed their `node_modules` junctions.
- My tests: `fix\src\ts\process\mcp\folder\tests\gcase.test.ts` and `gfuzz.test.ts`, with the old planner beside them as `folderUndoPlanOld.ts`
- `P.bak`, `E.bak`: the prototype's planner and engine, already restored after my experiments
- Logs: `g1`, `g2`, `g2b`, `s-fix`, `s-base`, `case-fix`, `case-base`, `case-tied`, `x3`
