# STAGE_HANDOFF #1391 (disable_ui_prompt)

- Change: `loadLoreBookV3Prompt` returns `disabledUIPrompts` (union over the sent entries; entries not activated or cut by the budget contribute nothing). `sendChat` (`src/ts/process/index.svelte.ts`) empties `unformated.main` / `unformated.jailbreak` right after the scan. Custom prompt templates are unaffected (MC-8260).
- Files: `src/ts/process/lorebook.svelte.ts`, `src/ts/process/index.svelte.ts`, new tests `lorebookDisableUiPrompt.svelte.test.ts` (5) and `sendChatDisableUiPrompt.svelte.test.ts` (3). Both fail on the pre-fix base (negative scan cases and 2 send cases; the no-op send guard passes before and after).
- No persisted-format, locale or help-text change.
- Device rows owed: none.
- Leftover: the decorator has no effect for custom prompt templates; the maintainer chose not to extend it (MC-8260).
