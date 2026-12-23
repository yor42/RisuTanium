STATUS: 63 mutants run: 56 killed, 7 survived (2 of them equivalent or accepted: M28, M29; 5 with a suggested test: M05, N1, N6, M36b, M35b). No blockers.

Scratch: C:\Users\yor42\AppData\Local\Temp\nodes3b1b\mut (src, server, docs, patches, theme-packs, util, src-tauri/tests/fixtures + configs; node_modules junction removed with `cmd /c rmdir`; target node_modules intact). Runner: ..\mutrun.ps1; logs ..\mutlog\*.txt, results.txt (M rows) and resultsN.txt (N rows). Baseline on the copy: D1 set green (121 tests), D2 set green (165 tests) before mutating. Each mutant is one literal replacement, file restored in a finally block. Tests: D1 = toolGrantsConditional, toolGrantsNodeEpoch, toolGrantsNodeEpochServer, toolGateNodeTier, toolGateNodeFolder, nodeWorkspaceEpoch, nodeWorkspaceApi, nodeWorkspaceAddress; D2 = ManagerAssistantNodeFileChanges, ManagerAssistantNodeWorkspace, WorkspaceToolGrantsAssistantFolder, toolApprovalFileChanges, scheduleToolHost, ScheduleRunCard, ScheduledRunsSection.

Short names: GT = toolGrants.ts, AU = toolAuthorize.ts, NW = nodeWorkspace.ts.

| Mutant | File | Killed by | Result |
|---|---|---|---|
| M01 ifVersion dropped (always unconditional) | GT | toolGrantsConditional | KILLED |
| M02 no retry on conflict | GT | toolGrantsConditional | KILLED |
| M03 cap 6 / M03b cap 4 / M03c cap 2 | GT | toolGrantsConditional | KILLED x3 |
| M04 non-conflict error retried | GT | toolGrantsConditional | KILLED |
| M05 conditional on incapable store (`version !== null` only) | GT | none | SURVIVED |
| M06 restore clear made conditional | GT | toolGrantsConditional | KILLED |
| M07 epochRow ignores assistant scope | GT | toolGateNodeTier, toolGrantsNodeEpoch, ...EpochServer, nodeWorkspaceEpoch | KILLED |
| M08 desktop folder-write accepts epoch key in viewEntry | GT | toolGateNodeTier, toolGrantsNodeEpoch | KILLED |
| M09a/b epoch shape loosened (uppercase / any length) in folderTier | folderTier.ts | toolGrantsNodeEpoch | KILLED x2 |
| M09c/d same in the page parser | NW | nodeWorkspaceEpoch | KILLED x2 |
| M10 writer writes assistant row without epoch (check removed) | GT | toolGrantsNodeEpoch | KILLED |
| M10b row written without epoch key | GT | 5 files | KILLED |
| M11a parser ignores `on` | NW | nodeWorkspaceEpoch | KILLED |
| M11b parser accepts epochs array | NW | nodeWorkspaceEpoch | KILLED |
| N0 (M11c fixed) parser accepts non-200 | NW | nodeWorkspaceEpoch | KILLED |
| M11d `on` not required to be array | NW | nodeWorkspaceEpoch | KILLED |
| M12 epoch cached per id in gate | AU | toolGateNodeTier (8) | KILLED |
| M13 stamp from answer-time read | AU | toolGateNodeTier | KILLED |
| M14a server epoch deterministic (kept across off/on and restore-clear) | workspaceState.cjs | toolGrantsNodeEpochServer, nodeWorkspaceEpoch | KILLED |
| M16 null epoch drops tier ("this reply" lost; epoch read in eligibility) | AU | toolGateNodeFolder, toolGateNodeTier | KILLED |
| M17 K8 always offered without epoch | AU | toolGateNodeFolder, toolGateNodeTier | KILLED |
| M18a post-save re-read removed | AU | toolGateNodeTier | KILLED |
| M18b re-read null treated as equal | AU | toolGateNodeTier | KILLED |
| M19 K7 lookup with null epoch | AU | toolGateNodeTier | KILLED |
| M20 delete slot closed for assistant | AU | toolGateNodeTier | KILLED |
| M21 delete row stamped with workspace epoch | AU | toolGateNodeTier | KILLED |
| M22 delete slot opened without switch (null switch epoch) | AU | toolGateNodeTier | KILLED |
| M23 assistantFolder flag not set | AU | toolGateNodeTier | KILLED |
| M24 null caller epoch honoured at lookup | GT | toolGrantsNodeEpoch | KILLED |
| M25 epoch comparison skipped in lookup | GT | 4 files | KILLED |
| M25b epoch comparison skipped at K7 (gate passes undefined) | AU | toolGateNodeTier | KILLED |
| M26a switch re-read ignored (on:true) | NW | nodeWorkspaceEpoch | KILLED |
| M26b re-read null reported false | NW | nodeWorkspaceEpoch | KILLED |
| M27a setSwitch switch-off take-back dropped | NW | nodeWorkspaceApi, nodeWorkspaceEpoch | KILLED |
| M27b settings switch off removes nothing | NW | ManagerAssistantNodeFileChanges, nodeWorkspaceEpoch | KILLED |
| M28 desktop write with `epochRow` forced true | GT | none | SURVIVED (equivalent: `epoch: undefined` is dropped by JSON.stringify) |
| N1 desktop write given an epoch argument stores it | GT | none | SURVIVED |
| M28b desktop folder-write treated as epoch row | GT | 4 files | KILLED |
| N4 delete slot not an epoch row | GT | toolGateNodeTier, toolGrantsNodeEpoch | KILLED |
| N8 lookup epoch rule applied to delete slot only | GT | 4 files | KILLED |
| M29 per-attempt `sealed` re-check removed | GT | none | SURVIVED (G1-r1 judged equivalent) |
| M30 switch writes wrong root | NW | ManagerAssistantNodeFileChanges, nodeWorkspaceEpoch | KILLED |
| M31 switch stamps a fixed epoch when the read fails | NW | ManagerAssistantNodeFileChanges, nodeWorkspaceEpoch | KILLED |
| M32 readFileChangesGrant ignores epoch | NW | ManagerAssistantNodeFileChanges, nodeWorkspaceEpoch | KILLED |
| N2 non-uuid id still sends a request | NW | nodeWorkspaceEpoch | KILLED |
| N3 page-level cache of fs/bound answer | NW | toolGateNodeTier, EpochServer, nodeWorkspaceEpoch | KILLED |
| N5 switch on without assistantAcceptsWork | NW | nodeWorkspaceEpoch | KILLED |
| M33 switch enabled with workspace off | Manager svelte | ManagerAssistantNodeFileChanges | KILLED |
| N6 `on:null` does not restore previous value | Manager svelte | none | SURVIVED |
| N7 failed set not alerted | Manager svelte | ManagerAssistantNodeFileChanges, WorkspaceToolGrantsAssistantFolder | KILLED |
| M34 list: dead row not marked | WorkspaceToolGrants | WorkspaceToolGrantsAssistantFolder | KILLED |
| M35 list: live row marked dead | WorkspaceToolGrants | same | KILLED |
| M35b list: missing epoch not dead | WorkspaceToolGrants | none | SURVIVED (redundant, see below) |
| M35c list: failed epoch read not dead | WorkspaceToolGrants | same as M34 | KILLED |
| M36 card label ignores assistantFolder | ToolApprovalPrompt | toolApprovalFileChanges | KILLED |
| M36b assistant label also on a grant card | ToolApprovalPrompt | none | SURVIVED |
| M37 fileOperationsAvailable true unconditionally | scheduleToolHost | scheduleToolHost.test | KILLED |
| M37b fileOperationsAvailable catch returns true | scheduleToolHost | scheduleToolHost.test | KILLED |
| M38 card filesHost always true | ScheduleRunCard | ScheduleRunCard.svelte.test | KILLED |

Counts: 54 valid M rows (M11c was a MULTIMATCH and reran as N0) + 9 N rows = 63 run; KILLED 56; SURVIVED 7 (M05, M28, M29, M35b, M36b, N1, N6).

## Survivors and suggested tests

1. M05 conditional on an incapable store. The only spy store in T3b-8b returns `version: null` when `conditionalWrites` is false, so `version !== null` alone is already false: the mutant is equivalent for that fixture. Test: a store with `capabilities.conditionalWrites:false` whose `read` returns a non-null version; assert every `write` receives `'unconditional'`. (Real risk: a Tauri/Android store changing to return versions would start sending `ifVersion` it does not enforce; low.)
2. N1 desktop `addFolderTierGrant(desktopWs, root, 'folder-write', validEpoch)` stores no epoch. No test passes an epoch to a desktop scope. Test: call it and assert the stored entry keys are `at,cap,exp,root`. Production callers never pass an epoch for desktop, so this is a guard, not a live hole.
3. M28 is equivalent (undefined key vanishes in JSON). M29 dropped `sealed` re-check: accepted equivalent in G1-r1 (a restore's clear is a later step on the same chain).
4. M35b: a missing-epoch assistant row is already `stale` through `viewEntry`/`isEpochRow`, so the component's `row.epoch === undefined` arm is redundant; harmless, no test needed (or drop the arm).
5. N6: `{ok:true,on:null}` restore-previous in the Manager switch is not observable because `load()` re-reads the grant afterwards. Test: fetch seam answering `fs/bound` OK for the set, then failing at the reload (so `readFileChangesGrant` is false); assert `aria-checked` stays at the earlier value. Without it the plan statement "on:null keeps the previous value" has no test.
6. M36b: the assistant label on a grant card. The gate never sets `assistantFolder` with a grant card, so unreachable today; test: prompt view with `assistantFolder:true` plus a grant view asserts the grant wording (CG row in T3b-33).

## Checks after the run
- `git -C C:\Projects\RisuAI\.claude\worktrees\nodes3b1b status --short` lists only the D1/D2 production and test files, the 7 locale files (another agent's src/lang edits) and the new test files; none touched by this run (all writes went to the scratch copy).
- node_modules/monaco-editor: 0 `*_patch__*` files. Junction `mut\node_modules` removed; `C:\Projects\RisuAI\node_modules\vitest` still present.

## Limitations
- Mutants are string replacements on the scratch copy of the worktree at the time of copy; the server mutant was a scratch copy of workspaceState.cjs. Kill = any failing test file in the run; the killing file column lists files with failures, not individual tests (logs in mutlog).
- Two mutants (M03c cap 2, M16 variant) are approximations of the plan rows; M03c is stricter than "cap 6" in that it checks fewer attempts.
