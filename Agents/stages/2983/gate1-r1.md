[EDITORIAL]

# Gate 1, round 1: an Undo takes no room in the Undo history (#2983)

Reviewed: `Agents/stages/2983/plan-r1.md` against base d62b8090d, MC-16830, MC-16630/16631, MC-8001 and MC-8008. MC-16633 was not used as a criterion (scope cut).

## Summary
- The counting rule, the removal order, the shared slot, the passes and the list change hold against the source and in my own runs. No SUBSTANTIVE finding.
- Three statements in the plan are wrong or too strong (E1 to E3), and one planned wiki edit would contradict the sentence before it (E4). They go into the implementation checklist; the plan needs no new round.
- No Maintainer question. No open hold.

## Findings

### E1 EDITORIAL, known-limitation: the entry bound has an exception that invariant 4 and T14 do not name
- The plan states "entries <= 2N + kept moves" as invariant 4 and as T14 check 3. Its risk list says only outside edits can break it, and that each case "needs an edit by hand".
- Observed: the bound is also passed without any outside edit. When a redo ends as a mark (the file already holds the target content because of another Undo or change), the change is live again, no slot was taken, and the next Undo of it is a second free entry. Example at N = 3: 9 entries, 2 kept moves, bound 8.
- In 12 settings of 400 seeds each, every breach came after such a redo mark. None occurred without one.
- Steps and likelihood: rare. It needs an Undo, another change to the same file, a redo answered in the panel, and a second Undo. Nothing is lost. The bytes stay within 2 x B. When the change leaves, all its Undo entries share one slot.
- Correct: name "a redo that ended as a mark" as the exception in invariant 4, in the risk line and in the code comment. T14 check 3 should allow one entry per such mark, or skip a run after one. Otherwise another seed or a different order of random calls gives a false failure.

### E2 EDITORIAL, known-limitation: "never more than today" is true for one pass, not over time
- True and confirmed: on the same index and protected set, the new victims are a subset of today's victims.
- Too strong: "An own edit copy never leaves earlier than today", "stay as long as today or longer", and "never more than today" in the risk list. The two rules keep different histories, so later passes differ. Today's rule removes other replies' newer changes during an Undo, and that leaves room in which an older entry of the undone reply survives a little longer.
- Measured by running both rules side by side on the same steps:

| Setting | Undos | Removed entries | Points where today's rule still kept an entry the new rule had removed | Of those, an Undo entry still in effect |
|---|---|---|---|---|
| N = 50, bytes not limiting | 1174 | 16882 | 20 | 0 |
| N = 50, B very tight (25 units) | 8031 | 32084 | 58 | 10 |

- This is the direct result of MC-16830 (oldest first, the Undo takes nothing from others), so it is no defect. Saved own edits still leave only when enough newer changes push them out.
- Correct: write "in any single pass" in the comments, the test titles and the PR text.

### E3 EDITORIAL: the shared slot covers a single move, not every group of moves
- The plan says the two Undo entries of a move share a slot "because their `undoOf` lists are equal". That holds for one move of a file.
- In a chain inside one reply (b to c, then a to b) the three Undo entries have three different lists: `[m1, m2]`, `[m1]`, `[m2]`. After both moves have left they take 3 slots for 2 changes.
- Effect: one extra slot per chain, so one more old change can leave. Occasional (renumbering files), small, and today's rule counts more. No code change needed. One sentence in the helper's comment is enough.
- The reverse error does not occur. Equal lists always name the same changes, so unrelated entries can't share a slot.

### E4 EDITORIAL: the wiki sentence must replace the old one, not follow it
- `docs/wiki/Hybrid-Folder-Tools.md`, Undo, Limits, now says "at most 50 changes and 50 MiB of copies". Adding "the copies can take up to about 100 MiB" after it makes the bullet contradict itself. The grilling noted the same.
- Correct: rewrite the first sentence. State that 50 changes are counted, that an undone change and its Undo count as one, and the real upper size.

## Checked claims

| Claim | Result | How |
|---|---|---|
| Counting rule fits MC-16830 (entries, bytes, redo counts, oldest first) | Confirmed | Source, own implementation written from the plan's table |
| New victims are a prefix of today's | Confirmed | slots <= entries and counted bytes <= all bytes, same candidate search. No violation in any simulation run |
| No eviction changes which kept changes are live | Confirmed | No violation in any simulation run |
| An Undo of a change removes nothing below 2 x B | Confirmed | No violation. With a very tight byte limit, all removals during an Undo came from the 2 x B condition |
| Slots, counted bytes and all bytes are within limits at rest | Confirmed | No violation |
| Entries <= 2N + kept moves | Holds except after a redo mark | E1 |
| Pending, protected and pinned entries | Confirmed | `runAction`, `writeHeld`, `pin`, `executeTicket`. A pending Undo entry is not counted and becomes free when done. The answer checks and pins in one journal link |
| `undoOf` with several ids and extras | Confirmed | `stepScope` extras come from the same run, so one list never mixes changes and Undo entries |
| Launch pass and age trim | Confirmed | `folderJournalAtBoot` trims, then applies the limits. A change trimmed by age hands its slot to its Undo entry |
| Node, several pages | Confirmed | Undo entries take `ws` and owner from the same target as their changes, so a pair is always in one group. My two-page T15 passes with the new rule and fails on the base |
| Lists without a limit | Confirmed | No caller passes a limit. The grouping in `nodeWorkspaceUndoList.ts` has no count assumption |
| 0.1.4 and 0.1.5 can read the new history | Confirmed | Codec and selectors of both releases are byte-identical to the base (equal hashes). There is no count limit in the codec |
| Named UI strings stay true | Confirmed | `nodeWorkspaceHelp`, `folderRemoveConfirm`, `folderUndoOlderGone`, `folderUndoChangesGone`, `autoUndo` read |

The 2 x B exception does limit "an Undo removes nothing" from MC-16830. The same ruling names about 100 MiB as the accepted size, so the plan's reading is sound. It needs over 50 MiB of Undo copies that are not counted. The PR line the plan already has is enough.

## Required tests
- The new values of the existing tests are right. I ran all changed tests with them, including the E7 "skipped" case the designer had not run: all pass.
- E7 hides no regression. With 46 other changes today's rule removes `ids[2]` as well (53 entries, three leave). Both E7 tests with the new order also pass on the base selector, so they stay valid guards.
- T12 and T15, only designed in the plan, work: my versions fail on the base for the intended reason (50 instead of 60 rows; 20 instead of 25 entries) and pass with the new rule.
- All eight T13 rows give the listed victims with my own implementation. M7, which the designer had not run in this form, fails rows 2, 4 and 6.
- M8 and M9 are caught by T11 and T12 by construction (reasoned, not run). The kills of M1 to M6 are taken from the designer's `model.txt` and test drafts; I did not run them again.

## Non-blocking improvements
- T14 at N = 8, B = 40 reaches the 2 x B condition almost never (one removal in the designer's results), so M4 is held mainly by T13. A setting with a much lower B would exercise it. Cost: about a second of test time.

## Simpler path
None found. Counting only changes and redos, with one total limit for everything, would drop the shared slot. An Undo could then again push out other replies' changes once old Undo entries fill the total, which is the defect of this ticket.

## Evidence
- Vitest, through the shared queue, in a scratch copy of d62b8090d with my implementation of the rule and the list change:
  - New rule: 7 files (designer's `zzRoom`, `folderUndoRoom`, `folderUndoPlan`, `folderUndoChain`, `folderUndoEngine`, `folderUndoGrant`, `folderUndoShared`), 344 of 344 passed (`run3.txt`).
  - Base selector and base list limits, same files without Plan and Chain: 14 failed, 178 passed (`run4.txt`). The failures are the 4 sizing reproducers, 7 of the designer's room tests, T12, T15 and T9 of the engine file with its new value. The designer's R4 and R6 (the plan's guards T9 and T10) pass on both.
- Simulations with node over the real plan functions: `sim.ts`, `sim50.ts`, `simB.ts` (against the unchanged base selector) and `simM.ts` (entry bound only; it ran after the scratch copy was patched, so its comparison with today's rule is not used).
- Not run: `pnpm check`, the full suite, a device, the mutants M1 to M6, M8 and M9.
- Two first test starts ran no tests because the scratch copy lacked files (`run1.txt`, `run2.txt`).

## Artifacts
All in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undoroom/gate1/`: `lib.ts` (rule), `cases.ts`, `libM7.ts`, `casesM7.ts`, the four simulations, `patch.py`, `add.py`, `run.sh`, `run1.txt` to `run4.txt`, and `copy/` (scratch copy; its `node_modules` link was removed, the shared folder is intact). The worktree is unchanged.
