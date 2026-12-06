# STAGE_HANDOFF: fix-1355 (#1355)

Tier 1. PR: claude/fix-1355, closes #1355.

- Finding: the Utility task-preset choice is module state, never saved (MC-3820), so every restart reset it. No reproducer beyond that was needed.
- Decision (maintainer, AskUserQuestion): refill an empty choice from the newest saved conversation whose recorded preset still exists. No new stored field (MC-8400).
- Files: `src/ts/process/utility/utilityConversation.svelte.ts` (`restoreUtilitySelection`), `src/lib/Utility/UtilityScreen.svelte` (call in script init), `src/ts/process/utility/tests/conversationPipeline.svelte.test.ts` (2 tests).
- Tests: conversationPipeline 39/39, `src/lib/Utility` 297/297 with it, localeParity pass, svelte-check 0 errors. No en.ts keys added.
- Gate 2: fresh Sonnet adversarial-reviewer, [APPROVE]; EDITORIAL known limitations: skips newer conversations with a deleted preset (falls back to the next one), no screen-level mount test, a cleared picker refills on next open.
- Device rows owed: Note 9, pick a preset, send, force-stop, relaunch, open Utility: preset shown (not "Task preset").
