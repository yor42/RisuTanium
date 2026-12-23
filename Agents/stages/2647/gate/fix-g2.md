APPLIED (F1-F3, F5-F8); F4 left to translator

## Summary
All Gate 2 r1 editorial findings assigned to the coder are applied. Line endings kept (CR count equals LF count in every edited file; counts: Novel.svelte 102->106, Novel test 369->389, Layer.svelte 404, Layer test 661->679, en.ts 8425, homeHybrid.test 189, ConversationHistory test 468). No git operations.

## Findings
- F1: SideChatLayer.svelte.test.ts, test renamed "T37: the entry over its own open side chat does not reset a mounted layer". No product change.
- F2: SideChatNovel.svelte, new `waiting` derived (runId !== null || preparing); the waiting span renders only when it is true. New row in SideChatNovel.svelte.test.ts ("the waiting line shows only while a send runs..."): no waiting text with no run and no assistant turn, shown during a held send. Mutant MW (waiting = true, the old condition): row FAILS (1 failed, 9 passed); reverted, hash verified.
- F3: en.ts sideChatNoAssistant is now "The side chat assistant can't start a chat. Add a persona to it or its preset in Assistants." Tests reference language.utility.sideChatNoAssistant, so none asserts the old text. Locales untouched.
- F4: not touched (translator).
- F5: both comments now state the rows fail on the base and pass after (homeHybrid.test.ts T16, ConversationHistory.svelte.test.ts T17).
- F6: T25 held-send row asserts againButton(root)!.disabled directly; the unused `again` const removed.
- F7: new row "while a send is only preparing both buttons are disabled" (sets utilityConversation.preparing, flushSync, asserts clear and again buttons disabled). Mutant MF (chip busy without preparing): FAILS (1 failed, 27 passed); reverted, hash verified.
- F8: aria-label removed from the view-toggle role="group" in SideChatLayer.svelte.

## Evidence
- `pnpm exec vitest run src/lib/SideChat src/lib/UI/Home src/lib/Utility/tests/ConversationHistory.svelte.test.ts src/lang`: 72 files passed, 1250 tests passed, exit 0 (scratch\fixg2-run1.txt).
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: COMPLETED 12418 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS, exit 0 (pre-existing warnings; scratch\fixg2-check.txt).
- Mutant outputs: scratch\fixg2-mW.txt, scratch\fixg2-mF.txt.

## Open items
None. Translator should update the 7 locales for sideChatNoAssistant (and F4 ja/es wording).
