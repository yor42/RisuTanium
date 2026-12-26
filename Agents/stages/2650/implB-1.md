STATUS: PART B IMPLEMENTED; localeParity fails as expected until the translator step

# #2650 Part B implementation report

Worktree C:/Projects/RisuTanium/.claude/worktrees/irisgrants, branch claude/irisgrants. No git writes. The tree was clean at the start, so there were no pre-existing uncommitted edits.
No type check, build, pnpm or live/visual check was run.

## Files (all CRLF, one CR per line, checked)
- src/lib/Others/AlertComp.svelte: fifth button (answer `always`) between the wider button and Yes; `data-count` counts it.
- src/lib/Nexus/pattern/pattern-dialog.css: the count-4 full-row Yes rule also covers count 5.
- src/lib/Manager/ManagerAssistantReadGrants.svelte (new): the list.
- src/lib/Manager/ManagerAssistantDetail.svelte: one import and one template line under the help text. Nothing else.
- src/ts/themePack/areaParts.ts: manager-read-grant-row, manager-read-grants, manager-read-grants-heading, manager-read-grants-note.
- src/ts/themePack/registries/manager.ts: the first three of those in MANAGER_REACH.
- src/lang/en.ts: utility.manager.readGrants.{heading,empty,unreadable,removeFailed}; reworded utility.manager.assistantReadsAppDataHelp as in PLAN.md.
- Tests: new ManagerAssistantReadGrants.svelte.test.ts; ManagerAssistantReadsAppData (memory app store, one "shown only while reading is on" case); AlertComp.askStop (Q2, and the coordinator's type fix); AlertComp.keyAnswers (Q3); restoreClearsNodeWorkspaces (sixth 'cleared'); irisOwnedModule (grantOnce(loop, 'B') in two(), plus the import). No assertion was weakened.
- ManagerAssistants.svelte.test.ts: not changed; it passes as is.

## Coordinator's CI type errors
The three `boolean | 'conversation'` annotations in AlertComp.askStop.svelte.test.ts are now `boolean | 'conversation' | 'always'`. Types only. The errors in appDataClient.ts, appDataAsker.ts and fastForward/peerReads.ts were left alone. Not verified by a type check.

## Results by id (lightrun queue)
| Id | File | Result |
|---|---|---|
| Q2 | AlertComp.askStop | pass |
| Q3 | AlertComp.keyAnswers | pass (compatibility guard; not run on the base) |
| U1 | ManagerAssistantReadGrants, ManagerAssistantReadsAppData | pass |
| - | managerParts, areaParts, mainThreadImports, patternDialogCss, AlertComp.shell | pass |
| - | ManagerAssistants, ManagerAssistantDetail.builtin, ManagerScreen.themeSurface | pass |
| - | restoreClearsNodeWorkspaces, irisOwnedModule (both former known failures) | pass |
| - | irisAssistantKeys, hybridCopy, productName, pluralCounts | pass |
| L1 | localeParity | FAIL, expected: 7 locales, each missing 8 keys |

Runs: 37/37, 77/77, 109/109 (exit 0); locale run 282 pass, 7 fail (the localeParity rows only).
irisOwnedModule's line endings were restored after its run; no content change since.

## Mutants (applied temporarily, bytes restored; git status confirms)
| Mutant | Change | Failed test |
|---|---|---|
| M14 | alertConfirm returns `always` when not offered | Q2 "did not offer always" (['always'] instead of [false]) |
| M21 | focus not moved after a removal | U1 "middle, last and only row" |
| MB-stale (extra) | any read may land, under the current key | U1 "slow read of an earlier epoch" (['Bob'] instead of ['Cara']) |

The first MB-stale run ended with exit 143 while still waiting in the queue (my outer timeout); it was not counted and was rerun.
Driver: mutB.py in the report folder.

## Departures and choices
- "One line" in ManagerAssistantDetail.svelte is the template line plus its import.
- A failed removal does not read the list again, so the row and its focus stay (the plan's failed-remove state). The plan's "after each removal" is read as successful removals.
- While a removal runs the Remove buttons are `aria-disabled` and ignore taps rather than `disabled`, so keyboard focus is not dropped. The detail's busy flag uses `disabled`.
- Focus is not moved if the person has moved it outside the list while the removal ran.
- manager-read-grants-note is used for the empty and unreadable lines; the alert uses manager-alert.

## Unfinished / not verified
- Translator: the 8 missing keys in 7 locales, AND the reworded help sentence in all 7 (localeParity does not detect a changed sentence).
- No test covers the count-5 CSS rule, and the five buttons at 360 px have not been looked at (live check, A10).
- Outside Part B and not touched: implA-1.md's unrun importing-test sweep, the Part A mutants, and the appDataOwner.ts decision.
- No amendment requests.
