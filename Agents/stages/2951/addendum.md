# Implementation checklist (MC-329) for plan-r2.md, after Gate 1 round 1 [EDITORIAL]

Where this file and plan-r2.md differ, this file wins.

1. Open item 1 is confirmed: a change that is still listed but whose copy can't be read makes the answer restore nothing ("Nothing was restored.").
2. (E1) After that refusal the next panel names the file and still offers "Restore anyway", which can write the version between two edits of the reply. This is the behaviour of the base. Whether it changes is asked separately. Do not change the classifier.
3. (E2) Rename the `folderUndoEngine.test.ts` test "a used ticket is expired and a cancelled one releases its pins" to "a used ticket and a cancelled one are expired".
4. New row T31 (CG): the reply edits `a.md` (v0, v1), `b.md` (w0, w1) and `c.md` (x0, x1); `a.md` = `mine`; the copy of `b.md` is deleted BEFORE the pre-check; `restore-anyway`. Expect restored 2 of 2, `b.md` skipped as `unrestorable`, texts `v0`, `w1`, `x0`. Mutant X3: rule c asks for every copy of the scope instead of the ticket's `copies`; T31 must fail.
5. In T3, call `executeFolderUndo` with the same ticket again and expect `{ refused: 'expired' }`. Mutant X7: a refused ticket stays usable; T3 must fail.
6. The coder writes English only. The translator adds the 7 other locales afterwards, so `localeParity.test.ts` fails until then.
7. Item 2 is superseded by MC-16636 (2026-12-26): the maintainer wants this fixed in this PR. It gets its own plan part and a second Gate 1 round; the coder of stages 1 to 3 did not touch the classifier.

## Part 4 (plan-r4-part.md)

8. Open item 1 of plan-r4-part.md is answered (MC-16637): `folderUndoCopyUnreadable` becomes "no usable undo copy" for every use, including the recent-changes lists. The key and the `unrestorable` reason stay. Wherever a plan table or test literal says "undo copy can't be read", read "no usable undo copy".

### After Gate 1 round 3 (gate1-r3.md, finding F2)

9. `plan-r5-part.md` replaces `plan-r4-part.md`. The diffs to apply are `design6\proto.diff` and `design6\tests.diff`.
10. F2 is outside the app code of part 4: the server's name check. The maintainer wants it fixed in this PR (MC-16636, second bullet). It gets its own plan part and Gate 1 round. Part 4 is built as planned meanwhile.
11. Three sentences of `plan-r5-part.md` hold only once that server part is built: "On a computer its other spelling is then `blocked`" (section A), "two spellings of one name count as one file here, on every platform" (Summary) and "I know of no case in this plan where an answer removes a file and calls it skipped" (Risks). No code comment may claim more than the code does.
12. New planner row T68 (RR): the AI deletes `readme.md`, moves `x.md` to `README.md` and makes a new `x.md`; `readme.md` is blocked; another file `b.md` is fine. All three names stay with one row each and only `b.md` is restored. Mutant N41: the ties are followed by exact names and only the last lookup uses `nameKey`; T68 must fail. Model for the row: `gate1c\fix\src\ts\process\mcp\folder\tests\zmove.test.ts`.

## Server part (plan-server-part.md), after Gate 1 round 4 [EDITORIAL]

13. The diffs to apply are `design7\server.diff` and `design7\server-tests.diff`. With them in, the three sentences of item 11 hold for the disks of finding F2.
14. (E1) Limitation, corrected: a folder the server may enter but not list answers `read-only` for a name without an ASCII letter, and on a disk that ignores letter case for every name. Linux and macOS servers.
15. (E2) Acceptance 4, corrected: on a normal disk an exact name costs one more `lstat` per level. A name without an ASCII letter, and two names that differ only in case, also cost a listing.
16. (E3) The imitated Linux run left out the rows of `deadEnv`. Gate 1 round 4 ran them as Linux; they pass.
17. Taken along (improvement of round 4): `deadEnv` in `nodeWorkspaceEngine.test.ts` runs as Linux on `linuxDisk(..., 'folds')`, so a listing that goes past the call gate fails. Mutant NS8: `verifyNames` lists through the raw `fs.promises`; dead-folder rows must fail.
