# #1916 / #1917 / #1918 handoff: folder follow-ups from #1269

## Completed
- One PR on `claude/1916` for all three (the diffs share `folderApproval.ts`; one coherent folder change). Closes #1916, closes #1917, closes #1918.
- Decisions: MC-11350..11352 (`Agents/mc/1916.md`); cap 3 per path, accept the E-a residual, auto-drop orphan bindings on conflict.

## Changed files
- `src/ts/process/mcp/folder/folderApproval.ts`: shared helpers (`folderArgString`, `folderPathArg`, `folderPlainContent`, `folderSharedCodeContent`), the changed-file cap (`FOLDER_CHANGED_CAP`, `folderPathClosed`, `noteFolderChanged`, `FOLDER_PATH_CLOSED_TEXT`), stop kind `closed`.
- `folder/folderGate.ts`: uses the shared readers; `previewFolderWrite` takes the run's `toolLoop`, refuses a closed path before reading and counts a preview-changed stop.
- `src/ts/process/mcp/folderclient.ts`: uses the shared helpers; counts a write-time `changed`.
- `src/ts/process/mcp/toolAuthorize.ts`: passes `toolLoop`, maps stop `closed` to a no-reason refusal.
- `src/ts/process/request/toolLoop.ts`: `ToolLoopState.folderChanged`.
- `folder/folderConsent.ts`: `bad-canon`, optional `workspaceExists` orphan drop. `src/lib/Utility/WorkspaceManager.svelte`: passes `hasWorkspace`, maps `bad-canon`.
- Tests: `folderConsent.test.ts`, `toolGateFolderWrite.test.ts` (G12), new `folderHelpers.test.ts` (differential).

## Tests
- Consent reproducers (x4) fail on origin/main for the intended defect. The cap tests fail on base only at import level (the new constants do not exist), so Gate 2's branch mutants G1-G5 (client count, preview count, closed check, off-by-one, toolLoop not passed) are the defect-level evidence; each is killed. The per-path/per-reply test and the helper differential are compatibility guards.
- Gate 2 (opus-reviewer): round 1 [REJECT] F1 (orphan drop broader than MC-11352), fixed by narrowing to orphans that would block the bind; F2-F4 editorial fixed.

## Unresolved / owed
- None for the tickets. The E-a residual is accepted (MC-11351).
