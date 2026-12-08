# #1269 stage T6-2b handoff: run owner, restore clear, bind UI and strings (read side lit)

## Completed

- PR on branch `claude/1269-t6-2b` (Refs #1269; the ticket stays open). Scope: the T6-2b row of the PLAN v10 addendum. No scope amendment; the plan's two proposed amendments (`folderConsent.ts`, `UtilityScreen.svelte`) were dropped by orchestrator ruling (MC-9282, MC-9283).
- Edited application files:
  - `utilityConversation.svelte.ts`: `resolveRunFolder` (consent, then `folderRootCheck` from folderGate.ts, one mapping for gate, run owner and UI). The Utility run owner sets `toolLoop.folder` and `advertised` in one synchronous block (MC-9281). It shows a one-shot toast on a missing folder (MC-9283).
  - `advertisedFor.ts`: folder read tools in Utility mode with a folder only; Hybrid none.
  - `drive/rtbRestoreInstall.ts`, `drive/rtbBootRestore.ts`: `clearFolderConsentForRestore` wired after the grants and stdio clears, before staging. A failure stops the restore with `restoreFolderClearFailed(detail)` (MC-9285).
  - `workspaceConfig.ts`: the folder label writer and reader (hostile-text rules, verbatim keep of non-v1 values).
  - `workspaceModel.svelte.ts`: delete drops the folder consent; `deleteWorkspaceSettled` exposes the promise.
  - `WorkspaceManager.svelte`: the folder section, desktop only, covering:
    - A12 states 1-5;
    - pick flow and refusal map;
    - Remove in states 2 (held), 3 and 4, with a confirm;
    - a module-level busy flag over pick, remove and delete;
    - secret note and disclaimer;
    - clipped and bidi-escaped labels and names (MC-9286).
  - `ToolStepList.svelte`, `ToolApprovalLog.svelte`: `blockedBySafetyRule`, `folderMissing`.
  - `en.ts` plus ko, cn, zh-Hant, ja, vi, de, es (translator).
- Tests:
  - New: `utilityFolderRun.svelte.test.ts`, `restoreClearsFolderConsent.test.ts`, `workspaceFolderLabel.svelte.test.ts`, `workspaceDeleteFolder.svelte.test.ts`, `WorkspaceFolderSection.svelte.test.ts` (jsdom).
  - Edited: advertisedFor, ToolStepList, ToolApprovalLog, grantsNotExported, dataLeaveOutSheet; the deps builders in `rtbBootRestore.test.ts` and `rtbRestoreSweepNode.svelte.test.ts`.
- `Agents/mc/1269-t62b.md`: MC-9280..9288.

## Gates

- Gate 1: opus-reviewer, round 1 [EDITORIAL], with 0 substantive and 9 editorial findings. Every finding was applied through the implementation brief, except where it says "known limitation".
- Gate 2: opus-reviewer, round 1 [EDITORIAL], with 0 substantive and 6 editorial findings.
  - Fixed: E1 (mutants R1 and R2 are now killed), E3 (R14 killed), E4 (Remove in state 3), E5 (the name on its own line), E6 (MC-9283 wording).
  - Known limitation: E2, the superseded-runId toast branch (MC-9283).

## Tests and evidence (Windows 11, worktree)

- Coder run:
  - new and edited suites, plus the nine restore suites: green;
  - the folder section suite after remediation: 41 tests; section, WorkspaceManager and localeParity together: 68 passed.
- Mutants, run in scratch copies: all planned T6-2b mutants plus the brief's new ones, with the install and boot restore paths run separately. Totals: 36 in r1 and 5 in r2. All killed (impl-r1.md, impl-r2.md).
- Source-scan set: 186 files, 6217 passed and 3 skipped. svelte-check (8 GB heap): 0 errors. The session reran both after rebasing.

## Carried to later stages

- T6-4 (MC-9284): tag execution-time coded refusals from the folder client as `refused` with their reason. They show `ran` today.
- T6-4 (MC-9287): reword `utility.workspaces.folderRemoveConfirm` once undo history exists.
- Inherited from T6-2a:
  - the E-a forget-failure residual;
  - the T6-4 `writtenTextKey` (`folder_write`) item;
  - the duplicated helpers in folderclient.ts.
- Known limitations (MC-9282, MC-9286):
  - a non-UI `bindFolder('')` caller;
  - a consent binding that names a deleted workspace, which has no UI remedy.
- Risk to follow up outside #1269: the request-log viewer renders fetch logs, which can now hold local folder text, through `alertMd` inside code fences. Fence breakout was not traced.

## Owed device rows (lane A; not run by this session)

- PC D1-D4, D7, D8, D10, D13 if a mapped drive or WSL folder is available, and D14.
- Note 9 N1: the folder feature is hidden.
- Each row's expected result is in the PR body.

## Next stage

- T6-3a (Rust writes) may already be running in parallel. T6-3b follows T6-3a and this stage, since both own `workspaceModel.svelte.ts`; then T6-4.
- Read PLAN.md v10, this file and `Agents/mc/1269-t62b.md`.
- The maintainer is asked before each stage starts (MC-3621, MC-3622).
