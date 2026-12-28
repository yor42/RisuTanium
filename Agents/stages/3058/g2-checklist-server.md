[APPROVE]
Commit e0f847578dd2ccb4bbc498a01dc8cc59f5c20909, against 1efd663ae. Gate 2, round 1, opus-reviewer. The worktree was not changed.

## Summary

**No finding blocks, and there are no false claims to correct.**

- Saved data at risk: no. Key or outsider: no. App stuck: no.
- I found no way for a run's list to replace a list with other content than the one it started from, or a list this build can't read.
- I found no way to lose a waiting list that fits, or a reply.
- **Caveat:** CI was still running its six unit test parts when I last looked. The type check, build and server smoke test had passed. Merge only when the rest is green.
- **Not checked:** the running-app rows, a real browser runner, two real pages with separate data.

## Findings

None.

## Non-blocking improvements

Both are about tests; the code is right today. Neither needs another round.

1. **The order "ask for the reply, then prove the tree" has no test.**
   - I swapped the two steps in `importOne` (`checklistIntake.ts`). All 28 rows of `nodeChecklistIntake.test.ts` still passed.
   - With the swap, a list is lost when another page imports and removes the reply between the two steps. My probe P2 catches it: the reply is removed during `currentTree`, and the list must stay.
   - Benefit: it guards the one ordering that protects a list. Cost: about 10 lines, nothing for the user.
2. **Three smaller checks also have no test.** Removing each left the tests I ran green:
   - `cannotSave` after the save wait;
   - the page limit in `storeRunChecklist`;
   - the restore test in `postChecklist`. The server refuses that record anyway, so this one changes little.

## Maintainer questions

None.

## Answers to the brief

1. **Saved data: holds.**
   - The compare and the store run in one synchronous step, and list and step change in one assignment. The assignment replaces the whole list of chats, like the other writers there.
   - An unreadable list is refused in `listState` and again in `storeRunChecklist`.
2. **Import and removal: holds.**
   - I cut the page off at each of the four requests of an import. A second pass always ended with the list stored once, the step `ran` and an empty outbox.
   - A page that dies after the store and before the save stores the list again.
   - A chat that becomes busy, or whose list changes, during the proof is judged on its new state.
   - Overlapping passes, a failed removal and a deleted chat behave as the checklist says.
   - `ran` in the chat can only come from a stored list, because the server's record always says `refused` for an accepted call.
3. **The run: holds.**
   - Order is reply, list, `done`. Stop during the list's post does not cancel it. A refused or unanswered post leaves the run `done`.
   - A restore between reply and list leaves the reply `dropped` and the list unstored.
   - After a retry, the basis is the list of the retried request. A run that already used a tool is not retried.
   - A run that stops to ask posts no list.
4. **The next run: holds.**
   - A to B to A to C ends at C, with a visit after the second run. A replaced runner still starts from the waiting list.
   - If the chat's list changed after run 1, run 2 starts from the chat's list and is stored; run 1 is refused.
   - An empty list clears the checklist. Lists count no tokens. `fitWaiting` keeps them.
   - An import while run 2 asks the model was only covered by reading and by W1. In my probe both sides share one page state, so the import waited as busy.
5. **Summaries: unchanged.** The loop, sort, hold and log text are the same, and `consume` and `blocked` are only exported. `importSetAside` removes lists before `importSummaries` sees them. On the desktop `serverFolder` was already false, so the changed condition gives the same answer.
6. **Older versions: hold.** I repeated D1 with the tag v0.1.6 and with 865f25d6f. The local v0.1.4 tag was not used.
7. **Merge with #3134: clean.** Git needed no manual resolution in `src/ts`, and the runner and tool tests pass on the merged commit.
8. **Tests: they prove their rows.** See Evidence. As the brief says, R7 fails on the base at the offered-tool assertion, not at the step.
9. **Texts: true.**
   - All 8 languages now say "after the run started", and only that phrase changed. The sentence is true on the desktop and on a server.
   - `server/node/readme.md`, the code comments and the claims in `pr.md` match the source. The two placeholders are still open.

**Accepted limitations checked:** the two-page conflict question (Gate 1, E1) and the lines in `pr.md`. I found no case that needs a new line.

## Evidence

All runs used scratch copies, `lightrun.mjs` and `--maxWorkers=2`, on Windows.

| What | Result |
|---|---|
| Changed test files (8) | All pass. Two first failed to load because my copy lacked files; they passed after I added them |
| Related guards (29 files: runner, intake, summaries, desktop pause, tool gate, locale parity) | 805 passed |
| New runner and server tests on 865f25d6f | 13 failed, 26 passed. R1 to R5, R7 and S1 fail for the stated reasons; R6 passes, as a guard should |
| My import probes P1 to P9 | 9 passed |
| My runner probes Q1 to Q10 | 10 passed. Q10 first failed through my own error: the restore I sent did not raise the generation |
| My mutants (15, beyond the coder's 31) | 11 killed, 4 survived (see Non-blocking improvements) |
| Coder's 31 mutants | Not rerun; I read the script and its log, which shows all killed |
| D1, server of 0.1.6 and of 865f25d6f | New record refused with 400; a stored one is `unreadable`, removal answers 409, file kept |
| D1, page of 0.1.6 and of 865f25d6f | List kept and counted as one unreadable; reply imported; no notice |
| CI run 52358689248 on this commit | In progress; type check, build and release check passed; server smoke test passed |

The save loop and the tree proof are fakes in the import and runner tests. The server, outbox, intake core and conversation store are real.

`Agents/stages/3058/STAGE_HANDOFF.md` became modified in the worktree during this review. That was not me, and it is not part of the reviewed commit.

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedchecksrv-g2`:
- `head`, `base`, `v016`: scratch copies. Their `node_modules` links are removed.
- `scripts/probe.py`, `scripts/mut2.py`, `scripts/d1.py`: probes, mutants, D1.
- `q.txt`, `d1.txt`, `mut2.log`, `base-new.log`, `guards.log`, `run-*.log`: output.
