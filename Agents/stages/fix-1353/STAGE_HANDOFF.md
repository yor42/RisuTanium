# STAGE_HANDOFF: #1353 (fix-1353)

- Change: `ConversationHistory.svelte` shows, for a resumable conversation whose workspace id is not in `listWorkspaces()`, a disabled Resume button, a reason line (`history.workspaceGone`, test id `history-workspace-gone`) and a separate Open (read-only) button (`history-open-readonly`). Other rows are unchanged. Opening already sets `readOnly = 'workspace'`.
- Decision: MC-8180 (`Agents/mc/fix-1353.md`). Tier 1; not a critical contract (UI only, no stored data change).
- New en key `utility.history.workspaceGone`, all 7 locales written (Korean included; maintainer reviews).
- Tests: ConversationHistory test added; ConversationHistory, UtilityScreen.conversations, UtilityScreen.hybrid, src/lang, 86 readFileSync/scan files pass; svelte-check 0 errors.
- Device rows owed: none required (row layout on Note 9 is a visual check only).
