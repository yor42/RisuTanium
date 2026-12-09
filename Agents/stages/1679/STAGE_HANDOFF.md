# Stage handoff: #1679 (#1661 T7a) lorebook bulk tools

PR "Closes #1679". Tier 1. Writes only the owner open in Studio (`objEdit`).

- Logic: `src/ts/studio/edit/loreBulk.ts` (copy, paste, import sources, regex preview and apply), `loreClipboard.svelte.ts`, `loreRegexCore.ts`, `loreRegex.worker.ts`, `loreRegexClient.ts` (worker with deadline, no in-thread fallback).
- UI: `StudioLoreList.svelte` (select mode, Copy, Paste, Import from character, Find and replace), `StudioLoreFindReplace.svelte`, `StudioLoreImportFrom.svelte`; history label case in `objListCopy.ts`.
- Strings: 45 keys in en.ts and the 7 locales (Korean written by the translator; the maintainer reviews).
- Tests: 4 new files, 59 tests; source-scan set 202 files green; svelte-check 0 errors.
- Gate 2: [APPROVE] (E1 select mode stays on when editing is lost, E2 2 s deadline counts worker start-up, E3 vague "mismatch" copy).
- Not demonstrated: the mutants "restore instead of read-only cold copy", "paste outside objEdit" and "worker not terminated" have kill comments but were not run; the folder-kept mutant is also caught by `appendEntries`, so the service test alone does not show it.
- Owed: no device rows in the plan for T7a; a Note 9 look at the dialogs at 360 px is optional.
