[APPROVE]

# Gate 2, round 1: an Undo takes no room in the Undo history (#2983)

Commit read: 4eea5c533f180affb2026e437dd7941267ac3b80 (`git diff origin/main...4eea5c533`, merge base 08cb5ba56). PR #3028 text read on 2026-12-26.

## Summary
- No SUBSTANTIVE and no EDITORIAL finding. The counting rule, the lists, the tests, the comments, the wiki and readme lines and the PR text agree with MC-16830, the plan and the addendum.
- None of the named failure scenarios was found in the source, the tests or my random runs.
- All nine planned mutants are killed in my own run. Of eight extra mutants, three survive. They mark small gaps in the selector tests, listed below as non-blocking improvements. The shipped code is right in all three places.
- No Maintainer question. No open hold.

## Findings
None. Plan-level: no.

## Failure scenarios checked

| Scenario | Result | How |
|---|---|---|
| An eviction removes something it should keep | Not found | Same victim search as the base. The stop condition is implied by the old one (slots <= entries, counted bytes <= all bytes), so one pass removes a prefix of the old victims. 0 violations in 12,800 random histories |
| An Undo entry leaves while a change it reverses stays | Not found | `!reversesRemaining` still guards the victim. My mutant X8 without it fails 4 tests. No eviction changed the live effects of an entry that stays |
| A saved own edit leaves earlier than the old rule removes it, in one pass | Not found | Prefix argument above. The "own text" test passes, and fails under M6 |
| The history grows without a bound | Not found | Entries <= 2N + kept moves, and copies <= 2 x B, at rest in all 32 settings. Without the allowance for a redo that ended as a mark, 8 breaches appear in 12,800 histories, all with outside edits. So the exception in the comment and in the PR text is real and rare |
| 0.1.4 or 0.1.5 can't read what this version writes | Not found | Codec section identical in 5c72b686f, 038304591, the base and this commit (equal hashes). The limits code and `capsLink` are the same in both releases and the base, so they trim to their own count as the PR says |
| A kept change can't be reached from a list | Not found | Both lists have no cut. No caller passed a limit (`WorkspaceManager`, `ToolStepList`, `ManagerAssistantWorkspaceUndo`, `ManagerFolderUndo`) |

Also read: `runPlan`, `pin`, `capsLink`, `folderJournalAtBoot`, `listedItems`, `olderGoneRuns`. The index still leaves the store before a copy is deleted. A pass over 1000 entries with nothing to remove takes under 1 ms; removing 950 of them takes about 0.24 s.

## Tests
- **On the commit:** the 7 changed or new test files plus `nodeWorkspaceUndoList.test.ts` pass, 365 of 365 (`r1-head.txt`, `r2-head.txt`).
- **Reproducers on the merge base's `folderUndoPlan.ts` and `folderUndo.ts`:** 26 failed, 326 passed (`b1-base.txt`, `b2-base.txt`). They fail for the intended reason, for example 0 of 10 changes left, `changes-gone`, 50 instead of 60 rows, and 20 instead of 25 entries on the shared server. The guards the coder names pass on both.
- **Changed values of existing tests:** they hide no regression. I recounted J34 (d) by hand: 52 entries after `x0`; after `x1` the move, `partial` and `filler[0]` leave. Both E7 tests pass on the base too, and now check that both undone changes left.
- **Property test:** it checks what its title says. Removals that come from the 2 x B condition are counted apart and must occur at the tight limit. I ran the same model with N = 3, 5, 8 and 15, four byte limits, with and without outside edits, 400 other seeds each: all four checks stay 0, so the result does not depend on the chosen seeds.

### Mutants (Room, RoomModel, Plan, Chain; M8 and M9 with Room and Grant)

| Mutant | Failing tests |
|---|---|
| M1 / M2 / M3 / M4 / M5 / M6 / M7 | 19 / 6 / 8 / 4 / 2 / 11 / 12 |
| M8 and M9 together (list cut at 50) | 3, both lists hit |
| X2 total at 3 x B, X4 pending entries counted, X5 `>=` for slots, X6 free copies left out of the total, X8 no guard for a remaining change | 4 / 8 / 33 / 4 / 4 |
| X1 redos with the same list share a slot, X3 the shared slot uses only the first id, X7 an Undo is free only while all its changes are kept | 0 / 0 / 0: survive |

No run ended with exit code 75.

## Records, documents and PR text
- Addendum items 1 to 8 are done. No `console.log`, no test switch, no history or line number in a comment.
- Wiki: the first Limits line is rewritten and does not contradict itself. Readme: the new sentence is right for an operator limit.
- No app text becomes false. `autoUndo` ("Each new file uses one of the 50 Undo slots") still holds.
- Every behavior claim and every known limitation of the PR text matches the source or a run. "In one pass, nothing leaves that the old count would have kept" has the needed scope.
- The merge of main after the coder's runs changed nothing in the folder, Undo list or document files, apart from one unrelated Manager test.

## Non-blocking improvements (advisory)
1. Two rows in the new block of `folderUndoPlan.test.ts` would kill X7 and X1. Benefit: they pin two sentences of the `roomTaken` comment. Cost: a few lines. I ran both rows against the shipped selector and the mutants, N = 3:
   - `[c1, u of (c0, c1), d0, d1]` removes nothing (X7 removes `c1`). This is an Undo of several edits of one file whose oldest edit has left.
   - `[c0, u0 of c0, r1 of u0, u1 of r1, r2 of u0]` removes `c0, u0` (X1 removes nothing).

   If the shipped code were wrong here, the cost would be about one old change too many or too few, so this does not hold the merge. X3 differs only for chains of moves that have left, which the comment already names.
2. `Agents/stages/2983/` has no `STAGE_HANDOFF.md` yet, which AGENTS.md asks for at the PR stage boundary. The session can add it with this verdict.

## Evidence and limits
- Everything ran in a scratch copy made with `git archive 4eea5c533`, Windows, through the shared queue. `HEAD` is still 4eea5c533 and the worktree is clean.
- Not run by me: `pnpm check`, a build, the full suite, a device. The other suites in the coder's report (runs c to g) were not repeated.
- Artifacts, in this folder: `run.sh`, `mut.py`, `mut.log`, `mut-*.txt`, `r1-head.txt`, `r2-head.txt`, `b1-base.txt`, `b2-base.txt`, `sim.ts`, `sim-nomark.ts`, `row.ts`, `PLAN*.ts`, `head-*.ts`, `base-*.ts`, `c1`, `c2`. The scratch copy is deleted. Only the link to `node_modules` was removed, and the shared folder is intact.
