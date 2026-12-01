# #979 stage handoff (single stage)

**PR / commit.** One PR from branch `claude/979-depth-prompt`, based on origin/main 4911bd741 and rebased before push. It closes #979. Nothing is staged after it.

**Architectural decisions.**
- One append-only history registry row `depthPromptFix` in `src/ts/studio/history/fieldRegistry.ts`: `value: 'text'`, holders `character`, `absent: 'delete'`, `editWhenAbsent: true`, `keepForeign: true`, `property: 'depth_prompt.prompt'`. It is the restore slot of the frozen base row `depth_prompt.prompt` (the MC-4869 pattern).
- A flat alias may now give a registered dotted path as its `property`. The compile-time `MissingHolderPropertyOf` checks it like a dotted path. A dotted path that gives a `property` stays a violation. The frozen-facts test pins the exact list of such rows.
- No runtime change to `readHeld`, `writeHeld`, `slotOf`, `restoreSlotOf`, `historyModel` or the store: they already go through `propertyOf`/`slotOf`. The Advanced form edits through the alias.
- Rulings: MC-6530 and MC-6531 in `Agents/mc/979.md`.
  - Absent or null container: the edit creates it, undo leaves `{depth:0,prompt:''}`.
  - Non-object container: the edit replaces it, undo leaves `{depth:0}`.
  - MC-1827 widening for `depthPromptFix`: older builds refuse a record naming it whole and keep its bytes; store version 2 is unchanged.

**Changed files.**
- Application: `fieldRegistry.ts` and `StudioAdvancedForm.svelte`.
- New tests:
  - `studioSetters.depthPromptFix.test.ts`
  - `historySetPaths.legacyRegistry.depthPromptFix.test.ts`
  - `historyModel.depthPromptFixPreS1.test.ts`
  - `depthPromptFix.records.test-helpers.ts`
- Amended registry, slot, focus, form and closure-window tests (`git diff --stat`).

**Test results** (from the implementation report and the Gate 2 rerun; Windows, Node 24):
- Reproducers: 24 failing on the unchanged base, all green after the change.
- `vitest run src/ts/studio src/lib/Studio`: 525 files, 11909 passed and 3 skipped. One timing flake in `GreetingCards.window` passed 4/4 when rerun alone.
- Source-scan set: 16 files, 631 passed.
- `pnpm check` with an 8 GB heap: 0 errors.
- Mutants: 13 of 13 killed, run in scratch copies.
- Gate 1: [EDITORIAL], with E1-E7 applied. Gate 2 (fresh opus-reviewer): [EDITORIAL], with F1 (working-copy line endings) and F2 (rule-comment wording) applied.

**Unresolved issues.** None. No new `en.ts` keys, no device rows owed: the change is Studio-internal history logic, covered by unit tests.

**Next stage.** None. After merge, lane A folds `Agents/mc/979.md` into Maintainer-Context.
