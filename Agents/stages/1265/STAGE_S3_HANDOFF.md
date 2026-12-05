# STAGE_S3_HANDOFF #1265 (T2), 2026-12-05

Delivered: S3 of PLAN.md (per-run "allow for this reply" allowance with epoch, the dialog's third action, the Utility chip with End, step `via`, end hooks, the revoke-all and restore epoch bump). PR from `claude/1265-s3`, `Refs #1265` (the issue closes with the last stage). Entries: `Agents/mc/1265-s3.md` (MC-7850..7852; 7853..7859 unused).

## Changed
- New `src/ts/process/mcp/toolAllowance.svelte.ts`: module-private `WeakMap<ToolLoopState, Map<'ws|class', epoch>>`, module epoch, `$state` version counter; `allowanceKey`, `grantAllowance`, `hasAllowance` (epoch must match), `endAllowance`, `bumpAllowanceEpoch`, `allowanceClasses` (reactive read). ToolLoopState has no allowance field.
- `toolAuthorize.ts`: `run` offered only for `internal:workspace`, bound workspace, `cap === base`, elevate (so workspace-write/delete only); allowance lookup at step 6 after the saved grant; an un-offered `run` is a denial; an offered `run` grants after the post-dialog stop check; `via` handed to `callMCPTool` through the optional `ToolCallInfo.onVia` (return contract and `callMCPTool` signature unchanged); `GO` never mutated.
- `toolApproval.ts`, `alert.ts`, `ToolApprovalPrompt.svelte`: `run` decision, `offerRun`, `runClass`; order once, this-reply (else server), always, Deny; the alert honours only the rendered answer.
- `request/toolLoop.ts`: `ToolStep.via` (`dialog|grant|run|server`) on `ran` steps only; `reportToolStep` optional via. `mcp.ts`: passes `onVia`.
- `toolGrants.ts`: `revokeAllToolGrants` bumps the epoch first (whatever the save outcome); `clearToolGrantsForRestore` bumps, seals, clears conversation server grants synchronously, then writes (never rejects).
- New store-free `serverConversationGrants.ts` (conversation-grant state and functions moved from `serverChatGrants.svelte.ts`, which re-exports them; adds `clearServerConversationGrants`). Reason: a lazy import of the store-backed module from the restore clear pulled the stores graph into grants tests (unhandled `$effect` error).
- `utilityConversation.svelte.ts`: module-private plain `heldRun {runId, state}` (never in `$state`), set right after `newToolLoop`; `finally` ends the allowance right after `run.end()` and clears `heldRun` only by identity; New, delete-open and open-other end it at once; `getUtilityAllowance`, `endUtilityAllowance`.
- New `src/lib/Utility/AllowanceChip.svelte` in the `UtilityScreen.svelte` header; `ToolStepList.svelte` via labels.
- `en.ts` + 7 locales: 10 keys (Korean provisional, in the PR body).
- Tests: new `mcp/tests/toolAllowance.test.ts`, `toolAllowanceGate.test.ts`, `toolAllowanceRestore.test.ts`, `utility/tests/allowanceRun.svelte.test.ts` (real run owner), `lib/Utility/tests/AllowanceChip.svelte.test.ts`; rows added to `ToolStepList.svelte.test.ts` and `toolApprovalDialog.svelte.test.ts`.

## Not changed on purpose
Audit and `redactedStepSummary`/X7 (S4), the inert slot (S5), the folder-consent store (S2c: per PLAN amendment C3(a) it may ship with T6 together with its restore clear; nothing sets a folder binding yet, so every `internal:folder` call stays refused `no-folder`). `storedStep` unchanged: T3 already persists `via` as display text.

## Notes for later stages
- Any new owner that binds `toolLoop.workspace` (Hybrid, T8) must show the chip with End, or the `run` offer must be limited to owners that do.
- Known limitation: the epoch is per page; Revoke all in one page of a hosted build does not end a live allowance in another page (ends with that run; PLAN A8).
- M7/M7b (drop `cap === base` alone, drop the elevate flag alone) are equivalent: three overlapping guards; pinning each would need an extracted predicate.
- Leftovers carried, not in S3 by the plan: list_files/search_files result filtering by deny paths and the `denyAllPaths` unprefixed-search edge (MC-7472, a later T2/T4 stage); `ToolLoopFolder {workspaceId}` vs PLAN `folder{canon}` (S2c/T6); S2b E4/E6 optional test strengthenings.

## Gate record
Gate 1 (stage brief): round 1 fresh opus-reviewer [REJECT] (F1 `via` already persisted by T3, F2 chip reference must stay out of `$state`, F3 identity-guarded clear, F4 real-owner rows mandatory; F5-F10 editorial), round 2 fresh opus-reviewer [EDITORIAL] (N1 restore ordering, N2 chip reactivity, N3 delete guard; folded in).
Gate 2: round 1 fresh opus-reviewer [REJECT], test-only (F1 deny list beats an allowance, F2 deletes answer does not cover writes, F3 revoke-all ends allowances at once and on a failed save; E1-E6 editorial); source found correct. Remediation by the implementer (rows for F1-F3, E1, E5, E6; E2 synchronous conversation-grant clear with its own pin; E3 whitespace; E4 locale line endings by the orchestrator). Re-check (fresh adversarial-reviewer): [APPROVE]; G2-13, G2-10, G2-4, G2-9, G2-3 and an E2 deferral mutant killed; 74 files, 1,206 tests passed.

## Device rows owed (not run; S6 rides)
- 360 px phone: dialog with Allow once / Allow file writes for this reply / Always / Deny, all tappable; chip fits the Utility header with End; screen-reader names of the chip and End (acceptance 13).
- "Allow file writes for this reply" in a real Utility run: the next write skips the dialog, an AGENTS.md write still prompts, the chip shows, the run ends and the chip is gone (acceptance 4).
- Revoke all while a run holds an allowance: chip gone, next write prompts (acceptance 7).

## Next stage
S4 (audit store, `redactedStepSummary`, gate emits, restore entry) reads this file; it starts only after the maintainer is asked (MC-3621/3622).
