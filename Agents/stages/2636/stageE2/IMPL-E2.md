# Stage E2 (#2677) implementation report

Worktree C:\Projects\RisuAI\.claude\worktrees\folderE2, branch claude/folderE2. Spec: PLAN.md r2 + ARBITRATION-G1r2.md (E1-E3), MC-15510. No git writes. All files CRLF.

## Changed files
Production: src/ts/process/request/toolLoop.ts (ToolLoopGrantEntry.auto, ToolStepVia 'auto-create'); src/ts/process/mcp/folder/folderGrants.ts (FOLDER_AUTO_CREATE_MIN/MAX/DEFAULT 1/50/20, grantRunEntries copies auto); src/ts/process/mcp/folder/folderAutoCreate.ts (NEW: mirror); src/ts/process/mcp/folder/folderApproval.ts (FolderBinding.auto, FOLDER_AUTO_CREATE_REFUSED_TEXT); src/ts/process/mcp/toolAuthorize.ts (auto-create block, grantAlwaysOf noteAutoCreateLimit + listed, autoReadOk, card reason, tier cover now requires !auditBroken); src/ts/process/mcp/toolAudit.ts ('auto-create'); src/ts/process/mcp/toolApproval.ts and src/ts/alert.ts (autoReason/autoLimit); src/ts/process/mcp/folderclient.ts (auto binding check, haltAutoCreate on native invalid, auto passed to write); src/ts/process/mcp/folder/folderUndo.ts (WriteSpec.auto, create branch); src/lib/Others/ToolApprovalPrompt.svelte; src/lib/Setting/Pages/Advanced/ToolApprovalLog.svelte; src/lib/Utility/ToolStepList.svelte; src/ts/manager/assistantFolders.svelte.ts; src/lib/Manager/ManagerAssistantFolders.svelte; src/lang/en.ts (English only).
Tests: folder/tests/folderWriteFake.ts; mcp/tests/toolGateFolderAutoCreate.test.ts (NEW); mcp/tests/folderClientAutoCreate.test.ts (NEW); folder/tests/folderGrants.test.ts (E-T8); ManagerAssistantFolders.svelte.test.ts (E-T7); toolApprovalFileChanges.svelte.test.ts (E-T6c render); ToolApprovalLog.svelte.test.ts (E-T6b); ToolStepList.svelte.test.ts (E-T6d).
Agents/mc/folderE2.md untouched. No data-part names added, so theme registries are unchanged. Other 7 locales untouched.

## Red on unchanged code, then green (behaviour assertions)
Logs: runs\base1.txt, base-ui.txt, base-mgr.txt.
- E-T5a [null,null,null] vs ['auto-create','auto-create',null]; E-T5b/c null vs 'auto-create'; E-T5d ['run',null,null] vs ['auto-create','run',null]; E-T5e asked 2 vs 1; E-T5f (lowered, off) 'grant' vs 'auto-create'; E-T5g null vs 'auto-create'; E-T5h denied text vs grant-changed text; E-T5i 'run' vs null; E-T6a no auto-create entry; E-T6c gate rows reasons undefined / asked 3 vs 2; E-T8 grants lack auto. All red by assertion, green after.
- E-T5j and E-T5k are class C (pass on base, guards). E-T5l: client was already implemented in this tree, so red base was made by temporarily disabling the auto check (4 failed, 1 passed; the Once case is C per E1); reverted, 5/5 green.
- E-T6b/c/d: red by swapping in the git-base components (6 failed, 33 passed), restored. E-T7a/b/c and 5 E-T7d tests red ("control missing", 8 failed), green after (manager 48/48).
- Green: gate + folderGrants 61/61; folderClientAutoCreate 5/5; card/log/step 39/39; manager 48/48.

## Mutants (runs\mutants.txt, harness scratch\mutants.ps1)
KILLED: ME5 (both mirror checks removed, E2), ME6, ME10, ME11, ME12, ME13, ME14, ME15, ME16, ME17, ME18, ME19, ME20, ME21, ME22, ME23, ME24, ME25a, ME25b, ME26-replace, ME26-no-undo, ME26-unarmed, ME27, ME28, ME29, ME30a, ME30b.
SURVIVED, equivalent (E1): ME26-once (the Once clause is redundant: a Once duration never has an Undo copy, so the undo clause already refuses it).
Revert: SHA256 of all 24 changed/new src files equals the pre-mutant hashes; git diff byte length identical to scratch\pre-mutants.diff.

## Results
- pnpm check (8 GB heap): 0 errors, 9 warnings (pre-existing tsconfig warnings), after mutants reverted.
- src/lib: 1347 files, 17531 tests pass. src/ts/storage: 701 passed, 2 skipped files, 16623 pass. src/lang: 16 of 17 files pass; only localeParity fails (7 tests, the 7 non-English locales lack the new en keys); expected until the translator runs.
- src/ts/process: 997 of 1003 files, 5 tests and 6 files failed in the full run (workspaceStdio T13c/T13d/T13s, moduleLoader, scriptings.chatReaders, and three files that failed at load: secretRefProviders, sendChatPromptReads, triggerOriginReads). Rerun of exactly those 6 files: 6/6 files, 646/646 pass. Treated as load flakes; not claimed beyond that rerun.
- A first all-in-one vitest run was killed by the background time limit; the numbers above come from per-directory runs.

## Deviations
- E-T5l in a separate file as the plan lists; base red via temporary client disable (client code lands with the same change set).
- E-T6b/c/d base red via swapping base components.
- GrantForm.autoOn/autoCount optional (keeps existing assistantFolders.svelte.test.ts typechecking); new GrantFormRefusal type adds 'auto-range'; grantNameRefusalText takes it.
- novalidate added to the grant form so native min/max does not pre-empt the 'auto-range' error.
- Failed native-list read sets autoReadOk=false, which suppresses the card reason line (not a plan item; avoids a false reason).
- Grant-expired stop uses folderStopDecision.
- E-T6c "no line" sub-test mixes (G) and (C) parts: unarmed and off parts pass on base; the halted part is red.
- en.ts adds 23 keys, plan said 21.

## New en.ts keys
toolApprovalAutoCreateSpent(count), toolApprovalAutoCreateRunnable, toolApprovalAutoCreateNoUndo, toolApprovalAutoCreateExists; utility.manager.folders: autoToggle, autoCountLabel, autoStatement(count), autoLasts, autoContinue, autoFolders, autoUndo(slots), autoRunnable, autoOutOfRange(min,max), autoRow(count), autoLower, autoLowerFor(name), autoOff, autoOffFor(name), autoRaiseHint, announceAutoLowered, announceAutoOff; utility.toolAudit.decision.autoCreate; utility.steps.via['auto-create'].

## Amendment requests
None. Owed downstream: translator adds the 7 locales (localeParity red until then); PC rows for #2678 per the plan's Risks.
