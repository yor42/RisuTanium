[EDITORIAL]

# Gate 2, round 2: #2888, older changes gone

Snapshot: worktree `undonote`, HEAD 66924a127e2809059902bab2a427e44d749eb341, sha1 of `git diff` d8a124436545caefe0609eba4f19a7dd1103a7f4 (35 tracked files; the same before and after my runs), plus the untracked `folderUndoRunGone.svelte.test.ts` and `ManagerAssistantWorkspaceUndoEngine.svelte.test.ts`. Reviewer: opus-reviewer, no part in the plan, the code or round 1.

## Summary
- S1, S2 and E1 to E4 are closed. L1 is fixed in code and in jsdom; the live run still has to confirm it.
- No SUBSTANTIVE finding. One EDITORIAL finding: a sentence in a comment.
- I found no new focus or scroll theft in any of the orders the brief names.
- The save-format and persisted read/write/GC contracts are unchanged by this round.

## Findings

### E5. EDITORIAL, known-limitation if left: the panel's header comment is too absolute
- `FolderUndoPanel.svelte`, component comment: "Focus is never taken from a control the person moved to".
- Since E4 this has one intended exception. During a grant's undo, a person who tabs to Cancel loses focus to the result while the panel is still up. The comments on `focusIfFree` and in the effect say so; the header doesn't.
- **Fix:** for example "from a control outside the panel that the person moved to".

## Round 1 items

| Item | Status | Basis |
|---|---|---|
| S1 description of the panel | closed | Ids come from `$props.id()` and only the present ones are listed. The tests resolve each id to the shown text for a notice, a conflict, and a conflict after "Undo the rest". A Close-only panel has no attribute. My rerun of the mutant without the attribute fails those three tests |
| S2 folder and owner filter | closed | I reran both mutants; each fails the new A5 row. The optional `empty-scope` row exists too; I accept its mutant from the implementer's log |
| E1 Korean button | closed | `나머지 변경 실행 취소` names the changes, so it no longer reads as cancelling runs. The two notices keep the English meaning and are plainer. The old strings are gone from the sources |
| E2 comments, dead parameter | closed | The three comments match the code. `begin` takes only the pressed control, and both callers were changed |
| E3 test labels | closed | The three rows are NR and both headers explain RR |
| E4 grant result | closed | A result gets focus and scroll when focus is on Cancel or on the panel. My rerun of the mutant fails both rows |
| L1 Cancel or Close scrolls back | closed in code | My rerun of the mutant without the mark fails the Cancel, notice Cancel and Close tests |

No rebuttal was made in round 1.

## Order of effects
I ran the real panel and controller with a stubbed engine in jsdom: 10 of 10 pass (`t/order.svelte.test.ts`).

| Order | Result |
|---|---|
| Cancel while an undo runs (workspace and grant) | Nothing scrolls, because the opening button is off. The result is then revealed once. The next panel, closed by a new reply, returns focus without a scroll, so the press leaves no mark behind |
| The same, and a new reply comes before the grant's result | Nothing is shown, focused or scrolled |
| Grant panel that comes back after such a Cancel | Comes back without focus or scroll, as the plan accepts. Its ticket is kept. The next Cancel releases it once and returns to the button |
| Cancel on panel A while panel B is open | A's button gets focus and scroll. B stays, and closing B later moves nothing |
| Cancel and a new reply in the same tick | One return to the button; the next close doesn't scroll |
| "Undo the rest", then a conflict panel, then Cancel | No scroll to the button at "Undo the rest"; the first button at Cancel |
| Result while focus is in a text field (workspace and grant) | Focus stays, no scroll, also after the grant panel goes |
| Two notice panels on one page | Different ids; each panel is described by its own notice |

By reading: the press mark is set only where a panel is open, so an effect run always follows and clears it. `$props.id()` in the installed Svelte 5.61.1 counts per page, not per component type. A lost focus caught by a dialog's `watchFocus` comes after this effect, so it doesn't compete with the return to the button.

## Contracts unchanged
- I put the three old Korean strings back into the diff text. Its sha1 is then `0f7ed4afb756089559f3d6c0ea1d7dba3bd69bb7`, the value the implementer recorded before and after each mutant group. So no mutant was left behind and only those strings changed later.
- The implementer's edit script makes one change in `folderUndo.ts`, the `older-gone` comment, and none in `folderUndoPlan.ts`. I read the full current diff of both files and saw nothing beyond the design round 1 accepted. Round 1 recorded no sha1, so this rests on the script and my reading.

## Tests
- `ToolStepListUndo`, `ToolStepListGrantUndo`, `folderUndoPlan`, `folderUndoJournal` and `ScheduledRunsUndoDialog`: 197 of 197 pass on this snapshot.
- Mutants were swapped in at load time; no repository file was touched. E4 with L1, N1 with N3, and N2 with N4 ran as pairs.

| Mutant | Result |
|---|---|
| S1 no `aria-describedby` | killed |
| S2 no folder filter; no owner filter | both killed |
| E4 panel focus not free | killed |
| L1 press not marked | killed |
| N2 a dismissed panel returns focus from anywhere | killed (Cancel after the person moved) |
| N1 a grant result takes focus from anywhere | survives in the repository, fails in my scratch test |
| N3 constant id | survives in the repository, fails in my scratch test |
| N4 disabled opening button not skipped | survives; harmless, since a disabled button takes no focus |

## Maintainer questions
None.

## Non-blocking improvements
- **One test row for N1.** E4 widened the "focus is free" rule, and no repository test holds its edge: a grant result while focus is in a text field outside the panel. The code is right, and acceptance row A12 covers only the pre-check, so I don't require it. My case "a result never takes focus from a field the person moved to" can be copied.

## Known limits, unchanged
- If the opening button is off at the press (a reply or another Undo is running), Cancel neither focuses it nor scrolls to it. The plan limits the return to an enabled button.

## Not checked
- `pnpm check` and the build. The implementer hasn't run them on this code either.
- A real browser, a phone and a screen reader. The live L1 row (52 changes, Cancel) needs a rerun on this snapshot, best with a grant folder in row 7 as round 1 asked.
- The implementer's other mutants and the test files of his last two runs: I only read his logs (120 of 120 and 72 of 72).
- The PR text, the merge with origin/main, and everything round 1 settled about the journal and old versions.

## Incidents
- My first mutant run hit the 30-minute background limit while waiting in the test queue. I ran the remaining mutants again; no process of mine was left.

## Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undonote-gate2b/`: `cfg.mts`, `t/order.svelte.test.ts`, `mut.py`, `mut2.py`, `m.json`, `m3.json`, `mut.txt`, `*.log`, `.vite/`. No repository file was changed.

---
Orchestrator, 2026-12-25: E5 corrected as suggested (comment only). The L1 row was run live on this snapshot and passes (`rows.md`, R3). The optional test row N1 is not added: the code is right and no acceptance row needs it.
