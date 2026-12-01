# #980 stage handoff (single stage)

**PR / commit.** One PR from branch `claude/980-greetings`, based on origin/main 323799b3d and rebased before push. It closes #980. Nothing is staged after it.

**Architectural decisions.**
- Two append-only history registry rows in `src/ts/studio/history/fieldRegistry.ts`, `firstMessageFix` and `exampleMessageFix`: `value: 'text'`, holders `character`, `absent: 'delete'`, `editWhenAbsent: true`, `keepForeign: true`, `property` the base path. Each is the restore slot of its frozen base row (the MC-4869 pattern, as `depthPromptFix` in #979).
- `boundGroupOf` in `historyModel.ts` compares a `set` op by restore slot, not by the literal `firstMessage`, so a reverted or restored step holding a first-message set and a greeting list op stays one bound group.
- New `RESTORE_DISPLAY_ORDER` (display only) orders the restore sheet by the first registry row of each alias group (MC-6561). `RESTORE_PATH_ORDER` still drives restore ops, change detection and stored records.
- The first-message and example forms read through `readStored` (absent or non-string shows empty text with the existing `studioModAdvValueForeign` note) and write through the fix rows.
- Swap (`greetingListOps`) and merge (`assetSetters` `pairOpOf`) keep reading the base rows and keep refusing an absent or non-string first message (MC-6560 item 3).
- Rulings: MC-6560 and MC-6561 in `Agents/mc/980.md`. Widening: every first-message or example-message edit, swap and merge now names a fix path in restore points or revert steps; older builds refuse those records whole and keep their bytes; store version 2 unchanged.

**Changed files.**
- Application: `fieldRegistry.ts`, `historyModel.ts`, `StudioCharacterForm.svelte`, `StudioExampleForm.svelte`, `StudioRestoreSheet.svelte`, `assetSetters.ts` (comment only).
- New tests under `src/ts/studio/history/tests/`: `greetingFix.records.test-helpers.ts`, `ownerHistory.greetingFix.svelte.test.ts`, `historyModel.boundStep.slot.test.ts`, `historyModel.greetingFixPreS1.test.ts`, `historySetPaths.legacyRegistry.greetingFix.test.ts`, `storeBytes.pre980.test.ts` with `fixtures/storeBytes.pre980.golden.json` (the pre-#980 bytes as read guard), `historyModel.restoreDisplayOrder.test.ts`.
- Amended registry, restore-key, bound-step, golden, form, sheet and merge tests (`git diff --stat`); `fixtures/storeBytes.golden.json` regenerated (three lines).

**Test results** (Windows, Node 24, from the implementation report and the Gate 2 rerun):
- Reproducers red on the unchanged base, green after (greetingFix 20 of 25, boundStep.slot 2 of 4, pre-S1/legacy 4 of 14, form F1-FM5, X-20/X-21; the rest are labelled compatibility guards).
- `vitest run src/ts/studio src/lib/Studio`: 11973 passed, 3 skipped, 1 failure = the known `GreetingCards.window` timing flake (4/4 alone).
- Source-scan set: 163 files, 5506 passed, 3 skipped.
- svelte-check with an 8 GB heap: 0 errors.
- Mutants: 22 of 23 killed in scratch copies; M23 (`listChangedElsewhere` iterating the display order) survives as advisory: its order is not persisted or observed.
- Gate 1: [REJECT] F1 (restore-sheet order, MC-6561), [REJECT] G2-1 (PO fixture; the reviewer's executed correction accepted by orchestrator arbitration), editorial items applied. Gate 2 (fresh opus-reviewer): [EDITORIAL], E1-E4 applied (comment fixes and the real swap shape in legacy-registry case iii).

**Unresolved issues / leftovers.**
- The `alternateGreetings` container when absent or not an array stays refused (MC-6560 item 2); a follow-up issue if wanted.
- No new `en.ts` keys. No device rows owed: Studio-internal history logic and one existing note line, covered by unit and jsdom tests.

**Next stage.** None. After merge, lane A folds `Agents/mc/980.md` into Maintainer-Context.
