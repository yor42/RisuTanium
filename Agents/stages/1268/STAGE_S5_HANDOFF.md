# #1268 (T5) STAGE_S5_HANDOFF: server library UI, editor, sheet, workspace section, Windows npx scope

## Completed
- Stage PR from `claude/1268-s5` (`Refs #1268` or `Closes #1268`: see the PR body; `Refs #1455`), base origin/main 2558dcc5c. All prerequisites S1, S2a, S3h, S3s, S4, S2b-1, S2b-2 were merged. Rulings: Agents/mc/1268-s5.md (MC-9380 to MC-9382).

## Architectural decisions
- UI only over the merged model: `McpServerLibrary.svelte`, `McpServerEditor.svelte`, `McpServerSheet.svelte`, `WorkspaceServers.svelte`, pure seam `mcpServerRows.ts`. Writers are the model, config mutators and sign-in/out and consent APIs only; the inventory test pins this (T51).
- Secrets are never read or rendered; only typed values or Clear enter a change.
- LAN consent, toggle and Sign in act on the stored record, re-read after each await, and follow a re-read of the consent.
- `workspaceStdioDeclined` (read-only) in stdioApproval.ts powers "Ask again".
- Filesystem starter pinned to 2.4.2 (MC-9381).
- Windows `npx`: capability split (MC-9380); no Rust or Cargo change.

## Gate record
- Plan: PLAN-S5.md, PLAN-S5-r2.md (with round 2 amendments), PLAN-S5-en-keys*.md. Gate 1 round 1 adversarial-reviewer [REJECT] (Windows npx clause, consent URL, shared-id revoke), round 2 opus-reviewer [REJECT] (F1 consent state after a failed save), amendments A1-A6 applied.
- Implementation: Sonnet coders C0 (capabilities), C1 (starter, decline query, rows seam, en.ts), C2 (library, editor), C3 (sheet, workspace section, manager, inventory); translator for 7 locales.
- Gate 2 round 1: opus-reviewer [EDITORIAL] (no substantive finding; 26 of 28 scratch mutants killed, MU27 equivalent under the dirty-draft guard, one A1 sign-in branch untested). Applied: `lanSeq++` before the sign-in consent display, stale plan note. Left: sign-in-holds test (optional), `editor.failed` copy reused for a LAN change that did not take effect (plan A1), decline query granularity inherited from S3s.

## Unresolved and owed
- Device rows owed to lane A (not run here): see the PR body (D7, P3a-e, D8a, D9b, D8b, S5-U1 to S5-U4).
- #1455 module-stdio framing and notification wait stay open (this PR is `Refs #1455`).
- `npm` on Windows stays unmapped.

## Changed files
- Capabilities: src-tauri/capabilities/{desktop,desktop-npx-windows,desktop-npx-unix}.json, src-tauri/gen/schemas/capabilities.json, src/ts/tauriCapabilities.test.ts.
- UI: src/lib/Utility/{McpServerLibrary,McpServerEditor,McpServerSheet,WorkspaceServers}.svelte, WorkspaceManager.svelte, mcpServerRows.ts; stdioApproval.ts (read-only decline query), mcpStarters.ts (2.4.2).
- Copy: src/lang/en.ts and the 7 locales (new keys under language.utility.servers; `declinedOnPage` changed).
- Tests: five new UI/seam test files, mcpServerModel, stdioApprovalStore, mcpWriterInventory, tauriCapabilities.
- Records: Agents/mc/1268-s5.md, PLAN-S5*.md, this file.

## Test results
- Source-scan set (localeParity, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry, every readFileSync test): 190 files, 6472 passed, 3 skipped. svelte-check 0 errors. Gate 2 ran 16 targeted files, 299 tests.

## Next stage
None: S5 is the last stage. After the device rows pass and the PR merges, lane A closes #1268 if every row and leftover is dispositioned; #1455 module half stays open.