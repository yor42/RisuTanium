# #1270 stage H2a handoff: tool-event hooks (in-gate deny, after-tool context, audit key)

## Completed

- Branch `claude/1270-h2a`, PR "Refs #1270". Base origin/main 4254ac99b (H1, PR #1450). Commits: d891db0ad reproducers and guards (written before the code), e5262c627 implementation, 1ac035226 Gate 2 editorial notes.
- New `src/ts/process/utility/workspace/hookEngine.ts`: `hookWorkspaceIdOf` (the folder's workspace for `internal:folder`, the run workspace otherwise), `hookRefuses` (lock first, then the first matching deny rule in list order; its own try/catch turns an exception into a lock), `hookToolAuditKey`, `fitHookContext` (2000 code points, a whole rule that does not fit is left out and later rules are still tried), `withAfterToolContext` (outcomes `ran`/`error` only; appends `\n\n[Workspace rule: <label>] <text>` to the first text part of a copy, or prepends one text part; never mutates the result). `matchRule` is called only from here (the E-R7 seam).
- `toolAuthorize.ts`: `decideToolCall` reads the policy view once and passes it to `denyListRefuses` and then `hookRefuses`, right after the deny list and before `classifyTool`; no await added. `hookRefusal` is the only builder that sets the audit `hook` and `ws`; `recordDecision` passes them only when `hook` is set.
- `toolLoop.ts`: `ToolRefusalReason 'hook'`, `hookDeniedContent` (fixed text plus `Note from the user:` when the rule has a note; the note is the reader's compiled text, cleaned and clipped to 1000 at read by H1's `readHooks`) and `hookLockedContent`, text exactly as PLAN.md section 2.
- `toolAudit.ts`: `AuditWhy 'hook'`, optional `hook` key last in `FIELD_KEYS`, set before the size loop and only when a string. Non-hook entries keep their exact keys and bytes; `v` stays 1.
- `mcp.ts`: `callMCPTool` judges the step outcome on the unmodified result, reports it, then returns `withAfterToolContext(...)`.
- `ToolStepList.svelte`: `reason 'hook'` shows the existing `blockedByRule` string. No new locale key.
- Records: `Agents/mc/1270-h2a.md` MC-8570 (folder-call order against T6-2's awaited check; derived). MC block 8570..8579.

## Decisions and deltas against PLAN.md

- D1 (accepted at Gate 1): W8 is driven through `authorizeToolCall` with the toolGateFolderClass capability stand-in, because no `internal:folder` client exists before T6-2 (an approved folder call rejects with "Unknown internal MCP"). It stays a regression reproducer by assertion.
- MC-8570: for folder calls the hook runs before T6-2's awaited `folder_check_root`. Applies at whichever of H2a and T6-2 merges second.
- Gate 1 E4: workspace runs never set `rememberToolUsage`, so after-tool context never reaches `MCP_TOOL_CALLS_STORE` from a workspace run.

## Gate record

- Stage plan by the designer (Opus). Gate 1 (opus-reviewer) [REJECT] round 1: F1 (W5 leg f not feasible; M27b had no killer) and F2 (reproducers must not import new exports). Designer r2 fixed both and E3-E9. Re-check (Sonnet adversarial-reviewer, test-plan-only fix) [APPROVE] with notes N1 (W12 stub approver answers once) and N2 (W4c and W13 are not RR), both applied.
- Gate 2 (fresh opus-reviewer) [EDITORIAL], 4 notes, all applied in 1ac035226: W8 now pins the folder refusal's `ws` (reviewer mutant X3 survived before, killed after by assertion); final newline restored in toolAudit.test.ts; a no-op `.replace` removed; the toolAuthorize comment names `classifyTool`.
- Dispatch bookkeeping: h2a-designer, h2a-gate1 and h2a-designer-r2 were closed in workflow-control without `--status`, so the controller records them as failed. Their reports exist and were used.

## Tests

- Reproducers on the base (d891db0ad = 4254ac99b plus tests): 6 files, 71 tests, 16 failed by AssertionError (W1, W1a, W1b, W2, W4a, W4b, W5, W5b, W5b2, W5e, W5p A1/O1/G1, W8, W12 leg 2, W14), 55 passed. Run independently by the orchestrator and again by Gate 2.
- At HEAD: the affected folders (mcp, utility/workspace, ToolStepList, providers) 86 files, 1700 tests pass; the repo-wide source-scan set 183 files, 6162 passed, 3 skipped; svelte-check 0 errors, 5 warnings that were already there.
- Mutants: 33 of 33 plan mutants killed in a scratch copy (mutants.md). M24b, M25b and M65 fail by a thrown error in the test body, which is the rejection the plan names for M24b and M65; M25's assertion kill is M25a. M66 is equivalent in production (killed by the W4c harness mock only). Gate 2's own mutants all killed after the W8 addition.

## Next stage

H2b (Tier 2, opus-reviewer): before-send, run-start, after-reply and run-end in utilityConversation.svelte.ts, the Compact now lock check, `SendRefusal` `'hook-blocked'`/`'hooks-unreadable'`, `AuditInput` `hook`/`mode`/`conv`, 4 refusal strings in en.ts plus 7 locales. It reuses `hookEngine.ts` (add `evaluateBeforeSend` there, with its own try/catch for S4) and `fitHookContext` for the 2000-point caps.

## Device rows owed

None for H2a (no UI beyond an existing string). H3 owes D1-D4.

## Unresolved

- Known limitations: E8, appending context to a Google JSON first part turns `{data: object}` into `{data: string}`; W5p drives the non-streaming Anthropic, OpenAI chat and Google loops only (Responses is covered at the `callMCPTool` level by W5b2; the streaming loops are not driven).
- Collision: #1268 S3s had no commits beyond origin/main at review time. S3s plans edits in mcp.ts (`ensureMCP`) and toolAudit.ts (`auditSpawnDecision`), disjoint from H2a's hunks; #1268 S4 inserts refusals above the H2a block in `decideToolCall` and must keep the H2a block whole and right before `classifyTool`. Whichever merges second rebases additively.
