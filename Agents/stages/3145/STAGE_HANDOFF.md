# #3145: plugin list, persona picker and persona module checklist are windowed

- **PR:** #3146, one stage, closes #3145. Code commit 2fa4d474d; later changes are this file, one entry in a test list and one test title. Tier 1.
- **Decisions of the session (no maintainer question was needed):**
  - The windowing helper is unchanged.
  - Plugin rows are keyed per list entry, not by name: names can repeat, and an updated entry starts closed as before.
  - A plugin row with open settings stays mounted, so typed text is kept.
  - A plugin drag does not mount every row, unlike the Personas page (MC-3910). The drop place is each mounted row's place in the whole list.
  - The picker's list elements have `role="none"` inside the menu; the entries carry their place and the count themselves.
  - The sheet form of the picker also starts on the chosen persona, as the issue asks. It used to start on the default row.
  - `ShellSheet.svelte` places the initial focus again when the focus watch put it on the sheet itself during opening.
- **Changed files:** `src/lib/SettingsShell/PluginsShellPage.svelte`, `src/lib/SettingsShell/plugins/PluginRow.svelte`, `src/lib/ChatShell/PersonaSheet.svelte`, `src/lib/ChatShell/ShellSheet.svelte`, `src/lib/SettingsShell/persona/PersonaModuleSection.svelte`, three new `*.window.svelte.test.ts` files beside them, and `PluginsShellPage.svelte.test.ts` (its test DOM has no layout). `src/styles/tests/packBase.svelte.test.ts` pins every shared component the chat screen uses, so `WindowedSegment.svelte` was added there after CI named it.
- **Tests:** 10 of the 21 new tests fail on the base 8d4154ecc. Ten mutants of the session and eleven of the reviewer were caught. The one review: `[APPROVE]`, no findings; its short re-check after the CI fix corrected one count in this file and the PR body. The PR body has the browser measurements with 200 entries.
- **Not tested:** a real phone, a real screen reader.
- **Unresolved:** nothing. MC-17640 to MC-17649 are unused.
- **Next stage:** none.
