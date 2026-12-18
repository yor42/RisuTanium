# #2211 checklist tool: implementation stage handoff (2026-12-18)

Campaign #2150 (Hybrid v2), session impl2211, branch `claude/impl2211`, base origin/main abec3e48b (after S0 11b27bac6 and D2-0 #2225). MC block 13020-13029 in `Agents/mc/impl2211.md` (MC-13020 to MC-13023 used). Design authority: `DESIGN.md` r3, `g1-r3.md`, `Agents/mc/plan2211.md`. The design's `STAGE_HANDOFF.md` is kept as written.

## Completed
- One implementation PR, as DESIGN.md "Stages" plans: tool `update_checklist` on client `internal:checklist`, per-loop sink, store writer `writeChecklist`, the `record.checklist` read rule (MC-12985), prompt block, view-only Checklist panel, reserved name, 8 locales.
- Implementation by sonnet-coder, tests by test-warrior, locales by translator (German workspace term corrected by the session), Gate 2 by a fresh opus-reviewer: [EDITORIAL], no substantive finding (`g2-r1.md`, disposition MC-13023).

## Architectural decisions
- D2-0 mapping: the offer flag is a `buildTurnScope` input; `applyTurnScope` stays the only writer of the advertised set (MC-13020). Streaming is unchanged.
- Both the executor and `checklistJson` project stored items to `{text, status}` (I10); `writeChecklist` decides never-overwrite from the stored value (I1).
- `builtinToolsHelp` wording per MC-13021; replace contract recorded as MC-13022.

## Changed files
Production (new): src/ts/process/utility/conversations/checklist.ts, src/ts/process/mcp/checklistclient.ts, src/ts/process/mcp/checklistSink.ts, src/lib/Utility/ChecklistPanel.svelte.
Production (edited): conversationModel.ts, conversationStore.ts, conversationUsage.ts, toolCapability.ts, mcp.ts, advertisedFor.ts, workspace/scriptRecords.ts, runServerTools.ts, utilityPrompt.ts, utilityConversation.svelte.ts, UtilityScreen.svelte.
Locales: src/lang/{en,cn,de,es,ja,ko,vi,zh-Hant}.ts.
Tests (new): utility/tests/checklist.test.ts, mcp/tests/checklistClient.test.ts, src/lib/Utility/tests/UtilityScreen.checklist.svelte.test.ts; plus edits to the existing utility, mcp, store2, drive and UtilityScreen.slash tests.
Records: Agents/mc/impl2211.md, Agents/stages/2211/{g2-r1.md, IMPL_HANDOFF.md}.

## Test results
- Suites (utility, mcp, src/lib/Utility, store2, drive, src/lang): 0 failed, localeParity green; `pnpm check` 0 errors. Run on the shared install, which lags origin/main's lockfile by vite 8.3.5 -> 8.3.7 and semver 7.7.3 -> 7.8.6 (no reinstall by this session; CI uses the real lockfile).
- Base reproducers that fail by assertion on abec3e48b through the real gate: pureToolsRun T1/T3/T4, utilityWorkspaceRun T2/T2d, utilityPrompt T9, runServerTools T15, toolCapability T16, static T17 panel rows. hybridSend rows T3-hybrid, T4n, T5c, T6, T7, T8 are guards of new behaviour, evidenced by the mutants they kill (Gate 2 F1).
- Mutants M1 to M23 (32 runs incl. M22 single-site checks): all killed; M22 single-site mutants are equivalent by design (g1-r3 E1).

## Unresolved / leftovers
- K9 (one deep snapshot per checklist call) unmeasured: soft target; Note 9 at conversation limits is the measuring point if a device run asks.
- T14 fixture uses a simplified usage shape (Gate 2 F3); the reviewer's probe with the real shape at its maxima fits (4,167,604 B of 4,194,304 B).
- Accepted limitation L1: with a view-only panel and no Clear (MC-12982), a wrong or injected item is removed only by the model or by deleting the conversation.
- Executor error order for an input with several defects at once is not pinned by a test.

## Next stage instructions
None planned for #2211 after this PR merges. A device run (Hybrid, synthetic data, never the Fold 7) may observe K3 (chatty models) and V6 (TodoWrite-style statuses get E3) if lane A schedules one.
