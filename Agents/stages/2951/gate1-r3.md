[REJECT]

# Gate 1, round 3: plan part 4 (`plan-r5-part.md`) for #2951 + #2938

## Summary
- **One SUBSTANTIVE finding (F2, defect).** F1 is closed on Windows, macOS, a Linux desktop and a phone. It is not closed on one kind of disk that the plan itself names: a Linux server whose workspace folder is on a disk that ignores letter case. There both "Skip changed files" and "Restore anyway" delete the renamed file.
- With a plain rename, "Restore anyway" then says "Restored 3 of 3 files.", and the reply's Undo button is gone.
- **It is not new.** The code before this plan does the same, and this plan does not make it worse. It blocks because REVIEW-RULE point 2 also covers rare loss of saved data, point 2 has no exception for old defects, and F1's closing condition is not met there.
- The fix can be small: a few lines in the server's name check. A trial in scratch closed all four cases, with the planner as it is.
- Everything else held: the new comparison, the rows, the offer, T66 and T67, the texts.
- Reject streak is now 2. No Maintainer question.

## Findings

### F2. SUBSTANTIVE, defect, blocks-merge. On a Linux server with a disk that ignores letter case, two choices still delete the renamed file
- **Contract:** requirement 2 of the plan ("No answer removes a file under one spelling while its other spelling is left alone"), acceptance 10 ("No choice removes `README.md`"), F1's closing condition, REVIEW-RULE point 2.
- **How a user gets there:**
  1. The server runs on Linux and the workspace folder is on a disk that ignores letter case. Examples: the server started in WSL from a folder on `C:`, or `RISU_WORKSPACE_ROOT` on a mounted Windows folder.
  2. The person asks for `readme.md` to be renamed to `README.md`. The AI deletes `readme.md` and creates `README.md` with the same text. It also edits `b.md`. All copies are fine and nobody changes a file.
  3. The person presses "Undo this reply". The panel says "Files changed after the AI's edit" and lists `readme.md`.
  4. The person presses "Restore anyway" or "Skip changed files".
- **How likely:** rare. The default Docker setup uses a named volume, which respects letter case. The steps after the setup are the same as in F1. No fault is needed.
- **Expected:** the file is back as `readme.md`, or `README.md` stays.
- **Observed** (prototype, real Undo engine, real `workspaceFs.cjs`, files on a real disk that ignores letter case):

| `README.md` was made with | Choice | Result |
|---|---|---|
| the same text | Restore anyway | "Restored 3 of 3". The file is gone. The reply has nothing left to undo |
| the same text | Skip changed files | "Restored 2 of 2". The file is gone. A second press brings `readme.md` back |
| another text | Skip changed files | the same as the row above |
| another text | Restore anyway | Stops at `README.md`. The file stays with the old text. A second press and "Restore anyway" deletes it, and nothing is left to undo |

- **What is lost:** the file leaves the folder. The text is still in the Undo history, and the single changes in the list of recent changes can bring it back for 30 days or 50 changes (by reading, not run). But the app has said that all was restored, so a person has no reason to look.
- **Cause:** the plan says that on a computer the other spelling is then `blocked`. That is wrong here.
  - The server compares the name with what `realpath` answers (`checkReal`, `verifyReal` in `server/node/workspaceFs.cjs`).
  - On such a disk Linux answers with the spelling it was asked for. I measured this on `/mnt/c` in WSL: both spellings exist, same file, and libc `realpath` gives each one back as asked.
  - So `readme.md` is seen as a file with the text of `README.md`: changed, not blocked. No change counts as "can't be restored", so the new rule never starts.
  - The desktop app does not have this gap. It looks for the exact name in the folder's listing (`has_name` in `walk.rs`).
- **The rule for "Skip changed files" (your question 3):** this is the real way in which it loses a file through another spelling. Comparing that rule by `nameKey` would not help. It only takes older changes along, and the create of `README.md` is the newer one.
- **Affected scope:** assistant workspaces on such a server. Also three sentences of the plan: "On a computer its other spelling is then `blocked`" (section A), "Letter case: two spellings count as one file here, on every platform" (Summary), and "I know of no case in this plan where an answer removes a file and calls it skipped" (Risks).
- **Closed when:** with that reply on a server whose `realpath` gives the name back as asked, no choice deletes `README.md` while `readme.md` is not restored, and both names are listed. One RR row covers it.
- **One fix that works (scratch):** `verifyReal` also asks whether each name below the workspace root is in its folder's listing, else `not-exact`. Then all four cases end like on Windows: "Some files can't be restored", `b.md` restored, `README.md` stays, both names listed, next press Close. It costs one listing per folder level. I did not run the server's own tests with it, and its cost was not measured. Any other fix is fine.
- **Evidence:** `realpath.py`, `zmount.test.ts`; `zmount-fix.log` (prototype), `zmount-base.log` (code before this plan, same result), `trial.log` (with the trial fix).
- **Not proven by a run:** a real Linux Node server. My test ran on Windows with `realpath` answering as measured in WSL. That Node uses libc's `realpath` on Linux is from my knowledge of Node, not from a run.

## Answers to the five checks

**1. F1: closed, except for F2.**
- On a disk that hides the other spelling, `README.md` stays under "Undo the rest". Under "Restore anyway" and "Skip changed files", beside another changed file, it stays too.
- The second way (missing copy, a disk that shows both names apart) is closed as well.
- Checked with T66, round 2's case test, and my random check: 250,000 histories per kind of disk, names in two spellings, renames and deletes by a person, lost copies. For a file that existed before the reply, that the person did not delete and that no move touched, I found no loss on a computer or a phone.

**2. The new comparison does no harm of its own.**
- With nothing that can't be restored, every plan was equal to the old planner's: round 2's random check, and mine with two spellings on four kinds of disk.
- No name had two rows, and none was missing. Each kept its own spelling.
- The offer matched the answer in all of round 2's 250,000 histories.
- I repeated the designer's count: lower case alone misses 304 of 4,671 pairs, the new form none.
- It also joins a few names that most disks keep apart, for example `straße.md` and `strasse.md`. The only effect is that one more file is left alone.

**3. The exact names in "Skip changed files":** see F2. On a computer with the desktop app and on a phone I found no way.

**4. T66 and T67.**
- On the reviewed prototype exactly these 7 rows fail, because `README.md` is gone or its delete is planned. On the new one they pass.
- One wrong version passes every planned row that I ran (Plan, Engine, Exhaustive, Chain): the ties are followed by exact names, and only the last lookup uses `nameKey`. See Improvements.

**5. Text and claims.**
- "no usable undo copy" is in `en.ts` and in all test literals of the diffs. No old text is left there. The 7 other languages still have the old text; the plan gives them to the translator.
- The known limitations are true as far as I checked. The sentence about saved data in Risks is not, because of F2.

## Known limitations
None new. The plan's table stands.

## Improvements (not blocking)
- **One planner row for a spelling tie together with a move.** The AI deletes `readme.md`, moves `x.md` to `README.md` and makes a new `x.md`; `readme.md` is blocked. All three names must stay. The wrong version of check 4 deletes the new `x.md`. The prototype is right. The row is in `zmove.test.ts`. Rare, and nothing is lost for good.
- **Open item 1 says "everywhere".** The assistant's change list keeps its own text for a copy that was never kept: "No undo copy was kept" (`nodeUndoNoCopy`). The ruling replaces only the old text, so nothing has to change. Only the sentence is too wide.

## Simpler path
The failure comes from who decides that two names are one file. Today the disk code decides it for a single name, and the planner repairs it for a reply. If every place that looks at a file answers `not-exact` for a wrong spelling, as the desktop app does, the planner needs its comparison only for the missing copy. So the fix belongs in the server's name check, not in more planner rules. Advisory.

## Evidence

| Run | Result |
|---|---|
| Both diffs on a fresh copy of the worktree | apply cleanly; all 18 files equal the designer's prototype, CRLF throughout |
| Prototype: Plan, Exhaustive, round 2's random check | 95 passed |
| Prototype: Engine, Chain, Ui, round 2's case test | 167 passed |
| Reviewed prototype: Plan, Engine | 7 failed, T66 and T67 only |
| My random check with two spellings | no difference to the old planner; loss only on the disk of F2 |
| The server case on the prototype and on the old code | F2 on both |
| Trial fix in the server, with Grant, ToolStepList and the dialog | 133 passed |

- **Snapshot:** HEAD 723b4f049 plus the uncommitted stages 1 to 3, copied from the worktree, with `proto.diff` and `tests.diff`.
- **Not run:** `pnpm check`, the full suite, the designer's mutants, RunGrant, RunGone and the Manager engine suite, a real phone, Mac or Linux server.
- **Two first tries failed for reasons of my own copy:** missing fixtures, then a wrong call in my test. They say nothing about the plan.
- **Machine rule:** every vitest run went through `lightrun.mjs`, at most five files each. I started the WSL distribution Ubuntu, which was stopped, for two short commands. I did not shut it down.
- MC-16633 is not used against the plan. Parts accepted in round 2 are not reopened.
- **Rebuttals from round 2:** none. F1's two changes to the proposed fix (the upper-case step, the missing copy in T66): ACCEPTED.

## Artifacts
In `C:\Users\yoonc\AppData\Local\Temp\risu-b715\folderfix\gate1c\`:
- `fix\`: source copy, equal to the prototype again. Its `node_modules` junction is removed.
- My tests in `fix\src\ts\process\mcp\folder\tests\`: `zmount`, `zspell`, `zmove`. `gfuzz` and `gcase` are from round 2.
- `realpath.py`, `bak\`
- Logs: `zmount-fix`, `zmount-base`, `trial`, `zspell`, `zspell2`, `s-fix`, `s-fix2`, `p5`, `mutX`
