# iriui1 code A report (stage A0 + A, plan revision 4)

Worktree C:\Projects\RisuAI\.claude\worktrees\iriui1, branch claude/iriui1, base 00b360957. No git writes. Stage B and non-English locales not done.

## Changed files
Modified (24, CRLF kept): src/App.svelte, src/lang/en.ts (9 keys), ChatShell.svelte, ShellFloatingButtons.svelte, IrisProposalCard.svelte, HomeHybrid.svelte, homeHybrid.ts, ConversationHistory.svelte, IrisTurnCards.svelte, UtilityScreen.svelte, utilityGate.ts (comment), irisSession.svelte.ts, sideChat.ts, utilityConversation.svelte.ts, areaParts.ts (SIDE_CHAT_PARTS, 9 A parts), plus tests: ChatShell.irisHandle, ShellFloatingButtons, homeHybrid, IrisTurnCards, ConversationHistory, utilityEagerGraph, appOverlayOrder, sideChat.test, sideChatTarget.svelte.test.
New (LF): src/lib/SideChat/{sideChatLayerState.svelte.ts, sideChatEntry.ts, SideChatLayer.svelte, SideChatReadingChip.svelte}, src/lib/SideChat/tests/{sideChatEntry,SideChatLayer}.svelte.test.ts, src/ts/iris/irisCardView.ts, src/App.sideChat.svelte.test.ts, src/lib/UI/Home/HomeHybrid.sideChat.svelte.test.ts, src/lib/Utility/tests/UtilityScreen.sideChat.svelte.test.ts.
A0: flag sideChatTargetCleared, resets at clearOpenConversation and openUtilityConversation, guarded setSideChatTargetCleared, required targetCleared input of recordTargetOf, read once before the first write in runSendWith and passed to both calls.
F10: no alert on 'refused' while preparing (T3 preparing case added).

## Tests (rows T1-T37, A0/A)
All written and passing: sideChat.test (T15, T31), sideChatTarget (T32-T36), sideChatEntry (21: T1-T6 incl. F10, T37 a-g), SideChatLayer (27: T7-T14, T22, T25, T37 chip rows), IrisTurnCards (T23, T24), homeHybrid (T16), ConversationHistory (T17, T18), ChatShell.irisHandle + ShellFloatingButtons (T20), HomeHybrid.sideChat (T21), UtilityScreen.sideChat (T19), App.sideChat (T26), appOverlayOrder guard, utilityEagerGraph (T27).

## Base-red (DESIGNED, NOT DEMONSTRATED rows), base files via git show 00b360957, restored and diff-stat verified
- A0 (sideChat.ts + utilityConversation.svelte.ts on base): 14 failed / 37 passed. T15 got `{kind:'group',id:'x'}` without removed; T31 got `{kind:'character',chaId:'x'}` instead of none; T32 a/b/c and T35a: base returns the chat text instead of the refusal.
- T16 (base homeHybrid.ts): 1 failed (side chats listed / use limit rows).
- T17 (base ConversationHistory.svelte): 3 failed / 20 passed.
- T19 (base UtilityScreen.svelte): 2 failed / 2 passed.

## Mutants (all restored byte-exactly; git diff --stat unchanged after, hashes checked)
Killed: M1, M2, M3, M3b(F10), M4, M33, M34, M35, M36 (F6 evidence), M24b, M25, M26, M27, M28, M28b, M29, M30, M5, M6, M8, M9, M10a, M10b, M17, M31, M32, M19, M11, M12, M13, M13b, M14, M15, M15b, M16, M18, M18b, M20, M21, M21b.
M7 (close also calls stopUtility): first SURVIVED (27 passed). Fixed by asserting in the T11 test that the held send still completes with its reply (turns.at(-1).content === 'late') after leaving; rerun: KILLED (1 failed, 26 passed).
Survived/equivalent: none remaining.

## Verification
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: COMPLETED 12416 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS (warnings pre-existing tsconfig/fixture).
- Plan pre-report vitest command (node node_modules/vitest/vitest.mjs run, plus src/App.sideChat): 1016 files, 1014 passed, 2 failed; 21287 tests passed, 7 failed, 24 skipped.
  - 7 failed: src/lang/localeParity.test.ts, all 7 non-English locales, expected: the 9 new en.ts keys await the translator.
  - packBase.svelte.test.ts file-level failure: "Cannot find module '@tailwindcss/oxide'" (node_modules junction lacks the native module); environmental, no relation to the diff, not run elsewhere.
- `vitest run src/App`: 13 files, 81 tests passed.
- D1 timing (500 side chats): omitted.

## Deviations
- Leaf named sideChatLayerState.svelte.ts (plan: sideChatLayer.svelte.ts) because the name collides case-insensitively with SideChatLayer.svelte on Windows.
- SIDE_CHAT_PARTS carries only the 9 A parts; B adds its three.
- "earlier" marker shows only when the open conversation is saved.
- T34 held-send seam uses the setter plus a held request; T13 uses a non-pointer assistant for the full record.
- ShellFloatingButtons gains a `sideChat` prop for the label.
- New files LF (index is LF).

## Open issues
- localeParity red until translator runs.
- packBase test not runnable in this checkout (missing native module).
- D1 timing not measured.
