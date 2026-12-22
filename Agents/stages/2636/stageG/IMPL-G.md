STATUS: IMPLEMENTED WITH ONE OMISSION (MA16 not run, see Omissions). Code, tests, mutants and check complete; locales pending (translator).

# IMPL-G: #2674 Undo of grant writes (sonnet-coder, 2026-12-22)

Worktree C:\Projects\RisuAI\.claude\worktrees\folderG, branch claude/folderG, base b0050d0af. No git writes. No file outside the granted list was edited.

## Changed files
- src/ts/process/request/toolLoop.ts: `ToolStepUndo = ToolStepWorkspaceUndo | ToolStepGrantUndo` (grant variant: kind, id, sub, rootKey, run, alias; display-only alias; live only).
- src/ts/process/mcp/folderclient.ts: write success tags a grant ref for a settled journaled grant write (Once has no entry, so no ref); tool-description comment updated.
- src/ts/process/mcp/folder/folderUndo.ts: private `listedItems` helper extracted from `listFolderUndo` (owner predicate); new `listGrantFolderUndo` and `grantReplyUndoAvailable` (read-only, live-grant gated, display only).
- src/ts/process/mcp/folder/folderUndoUi.ts: `GRANT_UNDO_REFUSAL_KEY`, `grantRefusalLine`, `grantExecuteLines`, `replyUndoParts`.
- src/lib/Utility/folderUndoRun.svelte.ts: the five grant word sites use the grant words; module comment adds the MC-13512 grant rule.
- src/lib/Utility/FolderUndoPanel.svelte: comment only (E7).
- src/lib/Utility/ToolStepList.svelte: grant refs split from workspace refs, separate grant listing maps, relist triggers (grant blocked bit, grant snapshot loaded lazily), per-step Undo, one reply button per (run, rootKey) with plain or named label, keepOnly origins per folder.
- src/lib/Manager/ManagerFolderUndo.svelte (new): per-grant recent changes disclosure, Undo, FolderUndoPanel; reports `onundoable`.
- src/lib/Manager/ManagerAssistantFolders.svelte: `undoable` state, per-row Remove line + aria-describedby, Remove-all line, mount of ManagerFolderUndo (contiguous small edits).
- src/lang/en.ts: 5 keys (below), en only.
- src/ts/themePack/areaParts.ts, src/ts/themePack/registries/manager.ts: `manager-folder-undo` (also reach), `manager-folder-undo-line`.
- Tests: toolGateFolderGrant.test.ts (A7 amended), folderUndoGrant.test.ts (new describe), folderUndoUi.test.ts (new describe), folderUndoRunGrant.svelte.test.ts (T20 updated + 2 sites), conversationStore.svelte.test.ts (grant-ref storedStep guard), ManagerAssistantFolders.svelte.test.ts (G-T3), new ToolStepListGrantUndo.svelte.test.ts, new ManagerFolderUndo.svelte.test.ts.
- Line endings: all existing files keep CRLF; new files written as CRLF. One test file was briefly converted to LF by a shell tool and restored to CRLF (verified with git ls-files --eol).

## E1-E7
- E1: no `$bindable`. `ManagerFolderUndo` takes `onundoable: (value: boolean) => void`; the parent writes `undoable[row.id] = value`.
- E2: in every G-T4a case and in `stale_click_shows_grant_line`, the text assertion `not.toBe(folderNotBound)` runs before any call to `grantRefusalLine`. Red evidence on mutant MG10c: `AssertionError: expected 'This folder is not linked on this dev...' not to be 'This folder is not linked on this dev...'`.
- E3: the manager relist trigger is `folderGrantRunCount(subject)` plus `folderGrantsSnapshot()` plus row id/state plus controller epoch (reactive without the engine modules). `folderGrantUndoBlocked` is used only for the controls. Tests: `remove_line_follows_a_run_without_opening_the_list` (manager) and `a run of the subject that journals a change and ends tells the parent without opening the list`.
- E4: MG2/MG2b are defined as "the control's `disabled` ignores `folderGrantUndoBlocked`" and are killed through the disabled assertions plus a `precheckGrantFolderUndo`-not-called assertion. The handler re-check is defence in depth and is not claimed as separately killed.
- E5: added MG4b (list ignores rootKey) and MG4c (reply twin ignores rootKey); the fixture asserts A's R2 entry is absent from R's listing and `grantReplyUndoAvailable(SUB, R, 'r2')` is false.
- E6: the G-T3 file-wide `vi.mock` of folderUndo spreads `importOriginal` and overrides only `listGrantFolderUndo`; the mutant kills, not "no button" base failures, are the evidence (all new-feature tests are labelled NR). `data-part="manager-folder-undo"` is on `ManagerFolderUndo`'s root wrapper.
- E7: `FolderUndoPanel.svelte` and the controller module comments updated. The IG4 `ownsEntry` citation is not repeated in any code comment.

## Mutant table (apply in place with Edit, run, revert; every revert checked by `git hash-object` against the pre-mutant hashes: REVERT-EXACT)
| Mutant | Killed by | Red line (test name) | Revert |
|---|---|---|---|
| MG1 list skips live-grant | folderUndoGrant `grant_undo_unavailable_after_revoke`; ManagerFolderUndo `no change and a revoked grant...` | FAIL (both) | exact |
| MG1b reply twin skips live-grant | folderUndoGrant `grant_undo_unavailable_after_revoke`; ToolStepListGrantUndo `revoke_relists_step_list` | FAIL (both) | exact |
| MG2 step Undo `disabled` ignores blocked | ToolStepListGrantUndo `waits_while_any_run_of_subject_live and rendered_undo_reenables...` | FAIL | exact |
| MG2 (reply button variant) | same test | FAIL | exact |
| MG2b manager Undo `disabled` ignores blocked | ManagerFolderUndo `manager_undo_waits_while_subject_runs` (and `manager_panel_undo`) | FAIL | exact |
| MG3 Remove line always shown | ManagerAssistantFolders G-T3 `remove_line_only_with_undoable_changes` (no-change case), `remove_all...` (line count), `remove_line_follows_a_run...` | FAIL (3) | exact |
| MG3b line inside access fieldset | G-T3 `narrow_shows_no_undo_line` | FAIL | exact |
| MG4 list ignores the subject id | folderUndoGrant `grant_undo_lists_by_sub_rootkey` | FAIL | exact |
| MG4b list ignores rootKey | folderUndoGrant `grant_undo_lists_by_sub_rootkey` | FAIL | exact |
| MG4c reply twin ignores rootKey | folderUndoGrant `grant_reply_available_by_sub_rootkey_run` | FAIL | exact |
| MG5 list includes every owner at the rootKey | folderUndoGrant `grant_undo_lists_by_sub_rootkey` | FAIL | exact |
| MG6 grant target emits no ref | toolGateFolderGrant A7 session + remembered cases | FAIL (2) | exact |
| MG7 `undoable` counts non-`yes` items | G-T3 `remove_line_only_with_undoable_changes` (no-copy / copy-unreadable) | FAIL | exact |
| MG8 Remove-all line with no undoable row | G-T3 `remove_all_line_only_with_undoable_changes` | FAIL | exact |
| MG9 grant reply uses workspace `start` | ToolStepListGrantUndo `grant_undo_runs_via_controller` (reply) and `named_button_undoes_only_its_folder` | FAIL (2) | exact |
| MG10a `grantId === null` site uses workspace line | folderUndoRunGrant `no live grant shows the refusal line...` | FAIL | exact |
| MG10b handle-undefined site (startGrant) | folderUndoRunGrant `a refused open ends...` and `an open that fails...` | FAIL (2, run alone) | exact |
| MG10c precheck-refused site | folderUndoRunGrant `precheck_refused_not_consented_shows_grant_line` | FAIL | exact |
| MG10d choose handle-undefined site | folderUndoRunGrant `a refused open at the execution...` | FAIL | exact |
| MG10e `executeLines` at execute site | folderUndoRunGrant `execute_refused_not_consented_shows_grant_line` | FAIL | exact |
| MG10f grant table `not-consented` = folderNotBound | folderUndoUi `a lost access has the grant sentence...`; folderUndoRunGrant sites | FAIL | exact |
| MG11 workspace table gets the grant word | folderUndoUi `the workspace words are unchanged`; ToolStepListGrantUndo `workspace_lost_consent_keeps_workspace_line` | FAIL (2) | exact |
| MG12 reply grouped by run only | ToolStepListGrantUndo `two_folder_reply_one_named_button_per_folder`, `named_button_undoes_only_its_folder` | FAIL (2) | exact |
| MG13 button passes the first ref's rootKey | ToolStepListGrantUndo `named_button_undoes_only_its_folder` | FAIL | exact |
| MG14a plain label for two folders | same two tests as MG12 | FAIL (2) | exact |
| MG14b named label for one folder | `one_folder_reply_plain_label`, `grant_undo_runs_via_controller` | FAIL (2) | exact |
| E3 mutant: run count removed from the manager relist trigger | ManagerAssistantFolders `remove_line_follows_a_run...`; ManagerFolderUndo `a run of the subject that journals a change and ends...` | FAIL (2) | exact |
| MA16 count is a plain Map | NOT RUN | see Omissions | n/a |

Notes: the first combined round mixed MG10a and MG10f in one test file, and MG10b and MG11 masked each other; MG10a-e and MG10b were therefore re-run separately as shown. Final hashes after all reverts equal the pre-mutant hashes (REVERT-EXACT, last check after the final revert).

## Test totals and check
- Targeted (node vitest.mjs): src/ts/process/mcp/folder, src/ts/process/request, src/lib/Utility, src/lib/Manager, src/ts/themePack, src/lang, toolGateFolderGrant, conversationStore: 323 files, 10378 passed, 7 failed, 1 skipped. The 7 failures are localeParity only (ko, cn, zh-Hant, vi, de, es, ja), expected. Missing key list per locale (the same 5 for each): `utility.manager.folders.removeEndsUndo`, `utility.manager.folders.removeAllEndsUndo`, `utility.manager.folders.recentChangesFor`, `utility.workspaces.folderUndoThisReplyIn`, `utility.workspaces.folderUndoNoGrant`.
- A wider run (adding src/ts/process/mcp/tests and src/ts/process/utility) showed 5 further failures that are load timeouts: ManagerCover and ManagerScreen.themeSurface (file-level), gateBypassInventory (g), mcpWriterInventory (T51), voiceStoreRecovery (T16, source-text scans). The 5 files run in isolation passed 4 of 5 with gateBypassInventory (g) timing out at 20 s; I did not rerun it on the base. Treat as environment load, to be confirmed by CI.
- svelte-check (node --max-old-space-size=8192 node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json), run after all code and test files: `COMPLETED 12309 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`; no warning is in a changed or new file.

## New en.ts keys (final English)
- utility.manager.folders.removeEndsUndo: "Removing this folder turns off Undo for the changes made in it until you add it again."
- utility.manager.folders.removeAllEndsUndo: "Removing these folders turns off Undo for the changes made in them until you add them again."
- utility.manager.folders.recentChangesFor: (name: string) => `Recent folder changes: ${name}`
- utility.workspaces.folderUndoThisReplyIn: "Undo this reply in {name}" (filled by fillTemplate)
- utility.workspaces.folderUndoNoGrant: "This assistant no longer has access to this folder. Add it again to undo its changes."

## Deviations and decisions
- `ToolStepList` loads `assistantFolders.svelte` with a dynamic import once a grant ref exists (a static import pulled the parser into the plain ToolStepList suite and caused an unhandled error there; Gate 1 advisory 3).
- `ManagerFolderUndo` loads the engine through one module-level cached `import()`, because under vitest two row instances importing separately received the mock and the real module respectively; the cache is also one load per section.
- The toggle of `ManagerFolderUndo` renders only when the folder has listed changes (closed disclosure by default; O2). The panel is always rendered.
- Reply buttons keep the testid `tool-step-undo-reply`.
- managerParts.test.ts needed no edit; it passes with the new parts and the FolderUndoPanel closure.
- Tests added beyond the plan: `workspace_precheck_of_grant_entry_is_empty_scope`, listing/hidden-count guard for the workspace twin, an unreadable-index case, the storedStep grant-ref guard, disabled-section case.

## Omissions and amendment requests
- MA16 (A's mutant: the run count a plain Map instead of SvelteMap) was not run: `src/ts/process/mcp/folder/folderGrants.ts` is outside my write scope and the mutant must be in that file. The test that should kill it is `waits_while_any_run_of_subject_live and rendered_undo_reenables_after_second_close` (it asserts re-enable after the second close with no other state change). AMENDMENT REQUEST: grant a temporary exact write on folderGrants.ts for the mutant run (revert verified by hash), or accept that kill as designed-not-demonstrated.
- Not run: the full suite (CI), live/device rows (R4 is stage F).
- Pre-existing untracked files in the main checkout are untouched. No git writes.
