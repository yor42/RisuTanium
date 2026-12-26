STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Plan part 4 of #2951: "Undo this reply" restores a file fully or leaves it alone, and "Undo the rest" (MC-16636 to MC-16639)

Base: the worktree as it is now (HEAD 723b4f049 plus the uncommitted stages 1 to 3 and their translations). This part replaces `plan-r3-part.md` and stands alone.

## Summary
- **Rule:** when one kept change of a reply to a file can't be restored, the reply Undo carries out no change to that file. Files tied to it by a move go with it. All other files are restored as before.
- **Panel:** the pre-check answers with one field, `offer`, instead of a flag: `restore-or-skip`, `skip`, `rest` or `close`. The panel's title, sentence and buttons follow from it.
- **New panel (MC-16639):** "Some files can't be restored", the files with their reasons, "Undo the rest" and "Cancel". Its answer is the existing choice `skip` on the existing ticket. So the late-answer rules hold without new code.
- Built and run in scratch: all RR rows fail on the base and pass on the prototype, and all 32 mutants are killed.
- One open text question. It does not block the coder (Open items 1).

## Requirements and scope
1. A reply Undo ends each file as it was before the reply (for a trimmed reply: as before its oldest kept change, MC-16310) or leaves it untouched.
   - Exception, unchanged: "Skip changed files" when every copy is fine. It skips a changed file's change and the older ones, not the newer ones (MC-8008 items 2 and 11).
2. A file left alone is named with its reason. It is not counted as restored.
3. The panel offers "Restore anyway" only if it restores at least one changed file (MC-16638).
4. Without such a file, but with another file that can be restored:
   - a file was changed: only "Skip changed files" and "Cancel" (MC-16638);
   - no file was changed: only "Undo the rest" and "Cancel", under the new title (MC-16639).
5. If nothing can be restored: only "Close", as now.
6. Undo of a single change restores the same as today. Only the rows of its Close panel change (see D).

**Decisions, all `Kind: product ruling`:** MC-16636 to MC-16639, MC-16630 to MC-16632, MC-16310, MC-16313, MC-8008 items 2, 5, 6, 8 and 11.
**Not touched:** MC-16633 (scope cut, #2983), the history format, native code, the limits, the ticket checks of stages 1 to 3.

## Approach and stages

One stage, one coder, then the translator. `proto.diff` and `tests.diff` in the scratch folder are the working change against the worktree. The diffs have LF line ends and apply with `git apply --ignore-whitespace`. All touched files have CRLF here, so check after applying that no file has mixed line ends.

### A. The rule, `folderUndoPlan.ts`
- `judgeSteps` (new, private): the present loop, always as if every newer change were carried out. This is what the pre-check does today.
- `pathsLeftAlone` (new, private): the files of every change that is `blocked`, `unrestorable` or `too-large`. Then every file that shares a change with one of them, repeated until nothing is added. Only moves tie two files.
- `classifyFolderUndo`:
  - `all` (the pre-check) returns the judged changes. No change in what it decides.
  - Under a choice, no change that touches a left-alone file is carried out, older or newer.
  - `skip` keeps its present rule for the rest.
- `ClassifiedStep` gets `changed`: a file of this change was changed after it. It is true also when the change can't be restored for another reason. A blocked file does not count, because its state is not known.

| Case | Result |
|---|---|
| First copy damaged or missing, later changes fine | File left alone |
| No copy was ever kept (file over 5 MiB) | The same |
| Edit with a missing copy, then a move, then more edits | Both names left alone |
| Move to a name that is now blocked or over 5 MiB, then a new file at the old name | The new file stays. Today it is deleted |
| A create | Needs no copy, so it is never the cause. It goes with its file |
| One change was undone on its own before | Only the remaining changes count |

### B. What the plan lists, `planFolderUndo`
- A skipped file gets exactly one row: its own reason, else `chained`. If several reasons apply, the order is blocked, unrestorable, too-large, chained.

### C. The offer
**`folderUndoPlan.ts`:** new `FolderUndoOffer` and `folderUndoOffer(classified, plan)`. The input is what "Restore anyway" would really do.

| Asked in this order | Offer |
|---|---|
| A changed file would be restored | `restore-or-skip` |
| Nothing would be restored | `close` |
| A file was changed | `skip` |
| Otherwise | `rest` |

**`folderUndo.ts`:**
- The pre-check answer `choose` gets `offer` and loses `restoreAnyway`.
- `conflicts` now comes from the same plan: first the changed files "Restore anyway" would restore, then every file left alone, as the result will name it. `conflictsOf` and `SEVERITY` go away.
- **The ticket does not change.** For `skip` and `rest`, no changed file is left in the plan. So "Restore anyway" and "Skip" would do exactly the same, and the answer uses `skip`. T53 checks this for every enumerated reply.
- The late-answer rules hold for the new panel without new code, because it is the same ticket and the same function:
  - It reserves nothing (MC-16630).
  - If any change of the ticket left the history, also one of a file left alone, no file changes and the MC-16632 text appears (MC-16631).
  - If a copy the pre-check read is gone, nothing changes: "Nothing was restored."
  - If a file changes after the pre-check, the Undo stops there and says so (MC-8008 item 5).

**`folderUndoUi.ts`:** `ConflictView.choices` becomes `offer`.

| Offer | Title | Sentence | Buttons |
|---|---|---|---|
| `restore-or-skip` | Files changed after the AI's edit | the present one | Restore anyway, Skip changed files, Cancel |
| `skip` | Files changed after the AI's edit | none, it speaks of "Restore anyway" | Skip changed files, Cancel |
| `rest` | Some files can't be restored | none | Undo the rest, Cancel |
| `close` | none | none | Close |

The long 5 MiB sentence is used in every panel without "Restore anyway".

**`folderUndoRun.svelte.ts`:** both paths (workspace and assistant folder) pass `answer.offer` to `conflictView`. Nothing else changes. `choose` still takes only the two present choices.

**`FolderUndoPanel.svelte`:** one derived `offer`. A notice panel counts as `rest`. So there is one "Undo the rest" button in the file. From the notice it goes on, from the new panel it answers with `skip`. It is off while a reply runs and while any Undo runs, as today.

### D. Are the title and the rows true for every reason?

| Why the file is left alone | Row | True? |
|---|---|---|
| Copy damaged or missing | undo copy can't be read | yes |
| No copy was ever kept, because the file was over 5 MiB | undo copy can't be read | **Not exact.** It sounds as if there were a copy. Open item 1 |
| A link, a folder or an unreadable file is at the name now | can't be checked safely, skipped | yes |
| The person changed it to over 5 MiB | {name} is over 5 MiB, so it can't be restored. | yes. Never in the new panel, because the file was changed |
| The other file of a move | skipped, because a related change was skipped | yes |
| The other file of a move, small and changed too, while the moved one is over 5 MiB | over 5 MiB | **No, for this one file.** Rare, unchanged, see Known limitations |

- The title is true for every reason that can appear under it: this Undo can't bring the listed files back, and at least one other file can be restored. The last row of the table can't appear there, because files were changed.
- A blocked file may also have been changed by the person. The app can't see that. The new title is true in both cases; the "changed" title would be a guess.
- With only one file listed the title still says "Some files". That is the ruled text.
- The Close panel of a move now names both files, like the result. Today it names only the one with the cause.

### E. The new panel after the older-changes notice (MC-16310)
1. The person presses "Undo this reply". The notice says that older changes are no longer kept. Buttons: "Undo the rest", "Cancel".
2. "Undo the rest" closes it and runs the pre-check. If all kept changes are fine, the Undo runs and no second panel comes, as today.
3. If a kept change can't be restored and nobody changed a file, the new panel opens: "Some files can't be restored", the files, the notice sentence, "Undo the rest", "Cancel".
4. The second "Undo the rest" restores the others. Result: "Restored 49 of 49 files.", the row of the file left alone, the notice sentence.

- No sentence is false. The notice speaks of the changes that left the history, the title and rows of kept changes that can't be restored. "The rest" means less in the second panel, and the list above the button says what is left out.
- Nothing is restored before the second press. The second panel gets focus, and its button is off until the pre-check has ended.
- For a scheduled run the sentence says "run" (MC-16313, T65).

### F. Undo of a single change
- The new panel never appears there. A single change is restored as a whole or not at all, so if it can't be restored, nothing is left. The offer is `restore-or-skip` or `close`.
- A move is right too: with one bad file, both files stay. Otherwise the file would be deleted at one place and not come back at the other. T55 checks the move, T53 every reply with one change.

### G. All surfaces

| Surface | Undo kinds | New panel |
|---|---|---|
| Chat steps (`ToolStepList`) | single change, reply | yes: T58 to T62 for a workspace, T63 for an assistant folder |
| Workspace manager, Recent folder changes | single change | never |
| Assistant's folders (`ManagerFolderUndo`) | single change | never |
| Assistant's change list (`ManagerAssistantWorkspaceUndo`) | single change, reply, scheduled run | yes: T65 |
| Scheduled reply in the chat (`ScheduledRunUndoRow`) | reply | yes, same component as the next row |
| Dialog of finished scheduled runs | run | yes, in its own row: T64 |

- All of them use the one controller and the one panel. No surface needs a change.
- **After "Undo the rest" in the dialog:** if no change with a readable copy is left, the row says "Undo is no longer available." and the run leaves the list on close. That is the present rule.
- **Focus:** the panel gets focus once when it opens. Cancel gives it back to the button. After "Undo the rest" the result lines get it. This is the present code, which goes by what the panel asks (T58, T59).
- **Screen reader:** the panel is a group named by its title, "Some files can't be restored". Its description is the notice sentence, if there is one, else none. The rows follow in reading order, as in the other panels (T58, T62).

### H. Texts, `en.ts`
| Key | Text |
|---|---|
| `folderUndoPartialTitle` (new, after `folderUndoConflictBody`) | Some files can't be restored |
| `folderUndoSkippedChained` | skipped, because a related change was skipped |

- `folderUndoRest` ("Undo the rest") and `language.cancel` exist.
- The translator adds the new key and changes `folderUndoSkippedChained` in all 7 other languages. Each of them says "later" or "after" now. Until then `localeParity` fails.

### I. Wiki, `docs/wiki/Hybrid-Folder-Tools.md`, section Undo
- Replace "and **Undo this reply** takes back the changes of one reply that have a saved copy." with:
  > and **Undo this reply** takes back the changes of one reply. If one of its changes to a file can't be undone, that file stays as it is, and so does a file it was moved to or from.
- Replace the bullet "If a file changed after the AI edited it, ..." with:
  > - If a file changed after the AI edited it, you see "Files changed after the AI's edit" with **Restore anyway** and **Skip changed files**. **Restore anyway** is missing if none of the changed files can be restored.
  > - If no file changed but some can't be restored, for example because their copy is missing, **Undo this reply** shows "Some files can't be restored" and lists them. **Undo the rest** restores the other files.
  > - If nothing can be restored, you see the reasons and **Close**.

## Expected files
- `src/ts/process/mcp/folder/folderUndoPlan.ts`, `folderUndo.ts`, `folderUndoUi.ts`
- `src/lib/Utility/folderUndoRun.svelte.ts`, `src/lib/Utility/FolderUndoPanel.svelte`
- `src/lang/en.ts`, then `cn`, `de`, `es`, `ja`, `ko`, `vi`, `zh-Hant` by the translator
- `docs/wiki/Hybrid-Folder-Tools.md`
- `src/ts/process/mcp/folder/tests/`: `folderUndoPlan`, `folderUndoExhaustive`, `folderUndoEngine`, `folderUndoChain`, `folderUndoGrant`, `folderUndoUi`
- `src/lib/Utility/tests/`: `ToolStepListUndo`, `ToolStepListGrantUndo`, `ScheduledRunsUndoDialog`, `folderUndoRunGrant`, `folderUndoRunGone`
- `src/lib/Manager/tests/ManagerAssistantWorkspaceUndoEngine`

## Invariants and compatibility
- **I1** Under either choice, no file ends at a version between two kept changes of the reply because one of them can't be restored.
- **I2** The files of a move are both restored or both left alone, when the cause is a change that can't be restored.
- **I3** A left-alone file keeps all its changes open and gets exactly one row.
- **I4** Without a change that can't be restored, every plan is the same as today.
- **I5** The undo history format does not change. No migration, nothing for older versions to read (MC-350).
- **I6** An answer needs every change of its panel to be listed, also those of files left alone (MC-16631).
- **I7** The panel's buttons, title and sentence come from `offer` alone. The files listed as left alone are the files the result names.

## Acceptance scenarios
1. The case of MC-16636: only Close, and the file keeps the person's text.
2. A file the person did not change is not touched by any choice if one of its changes can't be restored. Other files are restored.
3. The changed file can't be restored, another file can: Skip and Cancel, "Restored 1 of 1 file.", the changed file is named.
4. Nobody changed a file, one can't be restored, another can: the new panel. "Undo the rest" restores the other file and names this one. The next Undo of the reply shows only Close.
5. The same after the older-changes notice, for a reply and for a scheduled run.
6. A late "Undo the rest" (a change left the history, a copy is gone, the other file changed) changes no file and says so.
7. A copy is lost while a changed-files panel is open: "Nothing was restored.", and no later press writes the in-between version.
8. A move never leaves one of its two files behind, and both are named.
9. Undo of one change, the immediate Undo and the notice work as before.
10. An assistant folder and the dialog of scheduled runs behave the same.

## Required tests

All rows are written out in `tests.diff`. Classes:
- **RR** regression reproducer: on the base it fails at the behaviour that a ruling changes, not at a missing field or export.
- **CG** compatibility guard: passes before and after.
- **NEW**: checks the new field or panel. It can't pass on the base, and it is no proof of an old defect. In the test names it is `(NR)`.

The base is the worktree as it is. "Base" is what I saw when I ran the row there.

| Id | File | Scenario and expectation | Class | Base |
|---|---|---|---|---|
| T32 | Plan | Two edits, first copy gone, file changed or not, both choices: no action, no mark, total 0, one row | RR | fails, there is an action |
| T33 | Plan | A chain of two moves with edits, first copy gone, `d.md` changed: only `d.md` is restored | RR | fails, newer changes run |
| T34 | Plan, 2 rows | Move a to b, new file at a, b blocked or over 5 MiB: no action, a `chained`, b its own reason | RR | fails, a is deleted |
| T35 | Plan | The newest copy is gone: one row for the file | RR | fails, two rows |
| T36 | Plan | The same move with b only changed, Skip: the new file's change still runs | CG | passes |
| T37 | Exhaustive | Every reply of 1 to 3 changes on 3 names with one fault and one outside change: each file left alone with one row or restored to before the reply; no Undo without a panel. 145,632 cases | RR | fails |
| T38 | Engine, 2 rows | The case of MC-16636, copy missing or damaged, both choices: restored 0, text `mine`, no write, `close` | RR | fails, restored 1 of 1 |
| T39 | Engine, 2 rows | `a.md` unchanged with a missing first copy, `b.md` changed, `c.md` fine. Skip: 1 of 1. Restore anyway: 2 of 2 | RR | fails, 2 of 2 and 3 of 3 |
| T40 | Engine | `a.md` changed and damaged, `b.md` fine: `skip`; only `b.md`'s change is marked undone; then `close` | NEW | fails at the field. T50 is the reproducer |
| T41 | Engine | First edit of a file over 5 MiB, `no-copy` like the real caller: file left alone | RR | fails, 2 of 2 |
| T42 | Engine | Edit (copy gone), move, edit; `c.md` changed. Both names stay, rows in order | RR | fails, 3 of 3 |
| T43 | Engine, 2 rows | T34 through the engine with Skip: the new file stays | RR | fails, 1 of 1 |
| T44 | Engine | Nobody changed a file, one copy gone: no write before the answer; the answer restores `b.md` only; `rest`, then `close` | RR | fails, 2 of 2 |
| T45 | Engine | The second change undone on its own gives `v1`; the reply then restores nothing | CG | passes |
| T46 | Engine | The same with the file changed, through "Restore anyway" | CG | passes |
| T47 | Engine | The first change left the history: notice, then "Undo the rest" gives `v1` | CG | passes |
| T48 | Grant | T39 for an assistant folder with Restore anyway: 1 of 1 | RR | fails (`base3.log`) |
| T49 | Ui | Title, sentence and rows of all four offers, literal texts, the long 5 MiB sentence | NEW | fails at the field |
| T50 | ToolStepList | Skip alone in the real panel, no "Restore anyway" anywhere, two result lines | RR | fails, Restore anyway is there |
| T51 | ToolStepList | Acceptance 7, three presses, ends with Close only | RR | fails, no Close-only panel comes |
| T52 | RunGrant, 3 rows | The assistant-folder panel shows `skip`, `rest`, `close` as answered | NEW | fails at the field |
| T53 | Exhaustive | The offer for every reply of 1 to 3 changes with one fault, against a rule written without the planner. Without `restore-or-skip`, the plan for the panel and the answer's plan are the same. Each offer comes more than 1,000 times | NEW | no such export |
| T54 | Engine, 6 rows | Each cause for `a.md` beside a fine `b.md`: copy gone, copy gone and changed, removed by the AI, over 5 MiB with no copy, now a link, changed to over 5 MiB. Offer `rest` or `skip`, right reason, only `b.md` restored | NEW | fails at the field |
| T55 | Engine, 2 rows | One move that can't be restored (copy gone, new place a link), as single change and as reply: both files named, `close`, no write | NEW | fails, one file named |
| T56 | Engine | The same move beside `c.md`: `rest`; panel and result name both files | NEW | fails, one file named |
| T57 | ToolStepList | One edit, copy gone, changed by the person, beside a fine file: Skip and Cancel (MC-16638) | RR | fails, Close only |
| T58 | ToolStepList | The new panel: exact buttons, title, row, name and no description, focus on open and on the result, one pre-check; the next Undo shows Close | RR | fails, Close only |
| T59 | ToolStepList | Cancel: nothing restored, ticket dropped once, focus back | NEW | fails, no Cancel |
| T60 | ToolStepList | "Undo the rest" is off while a reply runs, Cancel stays on | NEW | fails, no button |
| T61 | ToolStepList, 3 rows | Acceptance 6 with literal texts | NEW | fails, no button |
| T62 | ToolStepList | Section E for a reply with 50 changes: second panel, name, description, exact result lines | RR | fails, no title, Close only |
| T63 | GrantUndo | The new panel for an assistant folder, with an undo run of its own that is closed | RR | fails, Close only |
| T64 | Dialog | The new panel in its own row; the row then says Undo is gone; the run leaves the list on close | RR | fails, Close only |
| T65 | Manager engine | Section E for a scheduled run, sentence with "run" | RR | fails, no title |

**Existing tests that change**

| Test | Change |
|---|---|
| Exhaustive, J37 one-path and two-path oracle | New expectation: one missing copy leaves the whole file alone |
| Exhaustive, J37 enumerated | Expectations stay. Its walker takes the visitor as a parameter |
| Chain, J35 (a) | New expectation: `rest` instead of Close, answered with `skip`. New name |
| Chain, J12, J35 (a2), (b), (c), J43 (f) twice | Field name only |
| Engine: J4 first conflict row, J5 link row, J10 damaged copy row, J12 row | Field name only |
| Ui, two `conflictView` rows | Field name only |
| RunGrant and RunGone fixtures, one view literal in RunGrant | Field name only |

**Runs on the final prototype**
- Final prototype: 252 rows (Plan, Exhaustive, Engine, Chain, Ui), 121 (ToolStepList, GrantUndo, dialog, RunGrant, Manager engine), 147 (Grant, RunGone, Shared, ReplyState, Saf), all passed (`fix5` to `fix7`).
- 39 more (WorkspaceFolderUndo, ManagerAssistantWorkspaceUndo, ManagerFolderUndo, RunImport, BlockedNode) passed before the last edit, which took a small change out of the planner again (`fix4`).
- Base with the final tests: 42 of 301 engine rows and 17 of 121 surface rows fail. They are the RR and NEW rows and the changed rows of the table above, no others (`base3`, `base2`).

**Diagnostic (not for the repository):** design3 compared the old and the new rule on 150,000 random replies: 323,326 comparisons without an unrestorable change and 15,530 with one change, all equal. I did not repeat it. The later changes touch only the new `changed` field and the offer. J37 (137,622 cases) passes on the final prototype and covers I4 again.

## Mutants to kill

Each breaks one rule. Edits and files: `mutants5.py`.

| Mutant | In | Must fail (seen) |
|---|---|---|
| N1 Newer changes of the file still run | `folderUndoPlan.ts` | T32, T33, T34, T37, T38, T39, T40, T41, T42, T43, T44, T53 |
| N2 Files tied by a move are not followed | `folderUndoPlan.ts` | T33, T37, T42, T53 |
| N3 The ties are followed only once | `folderUndoPlan.ts` | T33 |
| N4 A blocked file is no reason | `folderUndoPlan.ts` | T34, T37, T43, T53 |
| N5 A file over the limit is no reason | `folderUndoPlan.ts` | T34, T37, T43, T53 |
| N6 A skipped changed file counts as a reason too | `folderUndoPlan.ts` | J28, J31, T36, T39 |
| N7 A tied file gets the other file's reason | `folderUndoPlan.ts` | T34, T43, T55, T56 |
| N8 The later row wins | `folderUndoPlan.ts` | T32, T33, T35, T38, T39, T40, T41, T42, T44 |
| N9 "Restore anyway" for any changed file | `folderUndoPlan.ts` | T38, T40, T50, T51, T53, T54, T57 |
| N10 A changed file that can't be restored gives Close | `folderUndoPlan.ts` | T40, T50, T51, T53, T54, T57 |
| N11 No changed file gives Close | `folderUndoPlan.ts` | T44, T53, T54, T56, T58, T59, T60, T61, T62 |
| N12 A choice although nothing can be restored | `folderUndoPlan.ts` | T38, T40, T44, T51, T53, T55, T58 |
| N13 The panel does not name tied files | `folderUndo.ts` | T42, T43, T55, T56 |
| N14 The "Restore anyway" sentence stays in the other panels | `folderUndoUi.ts` | T49, T50, T58, T62 |
| N15 Skip alone has no title | `folderUndoUi.ts` | T49, T50, T57 |
| N16 Skip alone also shows "Restore anyway" | `FolderUndoPanel.svelte` | T50, T57 |
| N17 The workspace path drops the offer | `folderUndoRun.svelte.ts` | T50, T51, T57, T58, T59, T60, T61, T62 |
| N18 The assistant-folder path drops the offer | `folderUndoRun.svelte.ts` | T52 |
| N19 The old text for `chained` | `en.ts` | T49 |
| N20 An unreadable change is itself carried out | `folderUndoPlan.ts` | T32, T33, T37, T38, T39, T40, T42, T44, T45, T53, T54, T55, T56 |
| N21 A change behind a missing copy is not seen | `folderUndoPlan.ts` | T53, T54, T57 |
| N22 A blocked file counts as changed | `folderUndoPlan.ts` | T53, T54 |
| N23 A change that goes with another loses its mark | `folderUndoPlan.ts` | T40, T50, T51, T53 |
| N24 The late check asks only for the changes it carries out | `folderUndo.ts` | T61 |
| N25 The new panel has the title about changed files | `folderUndoUi.ts` | T49, T58, T62 |
| N26 The long 5 MiB sentence only with Close | `folderUndoUi.ts` | T49 |
| N27 The new panel shows "Skip changed files" | `FolderUndoPanel.svelte` | T58, T60, T61, T62 |
| N28 "Undo the rest" stays on during a reply | `FolderUndoPanel.svelte` | T60 |
| N29 The panel after the notice loses the notice | `folderUndoRun.svelte.ts` | T62 |
| N31 "Undo the rest" of the new panel only closes it | `FolderUndoPanel.svelte` | T58, T61, T62 |
| N32 A Close panel gets the new title | `folderUndoUi.ts` | T49 |
| N33 The panel is not named by its title | `FolderUndoPanel.svelte` | T58, T62 |

- 32 of 32 killed. N30 is not used. More old rows fail for some; the list names the new ones.
- N1 to N12 and N20 ran while the planner still held a small extra change that I took out again (which files a `too-large` change names). It touches none of these rules, and the failing rows named here do not depend on it.

## Risks and trade-offs

**Where the rule reaches further than the case the maintainer was asked about.** MC-16636 says "when one of the reply's changes to it can't be restored", which covers all of them. Nothing is lost in any of them: the file stays as it is now.

| Case | How a user gets there | How likely |
|---|---|---|
| No copy was ever kept | The AI edits, moves or deletes a file over 5 MiB, then "Undo this reply" | occasional |
| The other file of a move is left alone too | The AI moves a file whose copy is missing, or its new name is now blocked | rare |
| The new file at the old name stays. Today it is deleted | The AI moves `a.md` to `b.md` and makes a new `a.md`. Then `b.md` grows over 5 MiB or becomes a link or folder | rare |
| A file made, deleted and made again by the AI stays | The copy of the delete is missing | rare |

**Known limitations** (for the PR body; no design, test or mutant for them)

| Limitation | Steps | How likely | What is lost |
|---|---|---|---|
| A small file is called "over 5 MiB" | The AI moves `a.md` to `b.md`. The person makes a small new `a.md` and `b.md` grows over 5 MiB. Then Undo | rare | Nothing, one wrong reason. As today |
| "undo copy can't be read" for a file that never had a copy | The AI moves or deletes a file over 5 MiB, then "Undo this reply" | occasional | Nothing, the words are not exact. Open item 1 |
| The Undo button of the reply stays, but a press shows only Close | A reply edits a file twice, the first copy is gone, and nothing else is left to undo | rare | Nothing |
| A file could go back, but is left alone | A reply edits a file three times and only the copy of the second edit is damaged | rare | The one-press way back. The newest change still has its own Undo. #1269 decided this |
| "Restored 1 of 1 file." without a write | The AI changes a file and changes it back in one reply, and another file can't be restored | rare | Nothing. The Undo without a panel counts the same way today |
| "Files changed after the AI's edit" lists a file nobody changed | One file was changed, another can't be restored | occasional | Nothing, the row has its own reason. As today |
| Two presses of "Undo the rest" | Older changes left the history (over 50 changes) and a kept one can't be restored | rare | One more press. One panel less would need a file check before the notice |

- **Saved data:** no case here loses or damages a file. Every overwrite or delete of an Undo keeps a copy first, as today, except for a file over 5 MiB that the person did not change (MC-8008 item 6).
- **The in-between version** can still be reached: the Undo of the single newer change.

## Premises
- REOPENED in source: the planner, both scopes, the pre-check, both answers, `runPlan`, the write path with `no-copy`, the reply state functions, the controller, the panel, the texts, `ScheduledRunUndoRow`, the dialog, the Undo calls of all surfaces, MC-8008, MC-16630 to MC-16639.
- REOPENED by running: every row on the base and on the prototype, all mutants.
- The scratch trees of design4 equal the worktree except for the files of this plan (compared file by file).
- INHERITED: the order of the answer's checks and the protection of a running Undo (plan-r2, Gate 1); the random comparison (design3).
- **Type check:** planner, engine, words and their six test files, with everything they import: no error in a file of this plan. Six errors in two other files (`hostBridge.ts`, `filesystemclient.ts`), because my scratch config lacks some global types. The Svelte files are not covered. `pnpm check` decides.
- **Not run:** `pnpm check`, the full suite, the translations, a phone.

### Scratch
`C:\Users\yoonc\AppData\Local\Temp\risu-b715\folderfix\design5\`
- For the coder: `proto.diff`, `tests.diff`
- Scripts: `edit5.py` and `revert66.py` (what I changed on design4), `mutants5.py`, `mutants5b.py`, `mkdiff.py`, `run.sh`
- Logs: `fix1` to `fix7`, `base1` to `base3`, `dlg-*`, `mutants5`, `mutants5b`, `tsc`
- `base\`, `fix\`, `mut\`, `mut2\`: source copies. **Each has a `node_modules` junction to the main checkout. Remove the junction first, never recursively.**
- Between about 10:44 and 10:48 I had four runs waiting or running at once instead of two. I stopped two of them.

## Open items

1. **Text, for the maintainer. It does not block the coder.** What should the row of a file say when no copy was ever kept, because the file was over 5 MiB? Today: "undo copy can't be read".
   - This matters more now: a big file the AI moved or deleted is a likely reason for the new panel.
   - a. "no usable undo copy" for both cases (recommended). True for a damaged and for a missing copy. No code, 8 texts. The same text also stands in the lists of recent changes.
   - b. A text of its own, for example "no undo copy was kept". More exact, but it needs a new reason in the code and 8 more texts.
   - c. Keep it.
   - The plan is built with c. With a, only the text and the test literals change.
   - Proposed tag: `Kind: product ruling`.
2. **Not a product question: an existing test can fail under load.** In `ScheduledRunsUndoDialog`, "Restore anyway restores the conflicting file; after close ..." failed once on the prototype and passed in my other runs, on both sides.
   - Reason, read in the source, not proven: the test closes the dialog as soon as the result line is there. The row drops the run from the list a moment later. This plan does not touch that code.
   - **For a user:** press Undo in the dialog and close it in the same moment. Rare. The finished run stays listed once more. Nothing is lost.
   - One line in the PR body is enough. No change here.
