# Stage handoff: #1839 and #1866 (persona label lag)

- Branch `claude/1839`; PR text `Closes #1839, closes #1866`.
- Cause: legacy Settings edits `db.username` (mirror); `personas[selected].name` lags until a switch or save. Tab, drop-up rows and This chat sheet read the entry, the default row read the mirror.
- Change: `shownPersonaName` in `src/ts/personaList.ts`, used by `ShellComposer.svelte`, `PersonaSheet.svelte`, `ThisChatSheet.svelte`, `sidebar/ShellSidebar.svelte` (bulk-persona picker and its ask; added after Gate 2 round 1). No persisted write, no new strings, no locale change. Tier 1.
- Tests: new reproducers in `ShellComposer.personaTab.svelte.test.ts` and `PersonaSheet.dropup.svelte.test.ts` (fail on base, see PR). Fixtures with `username` out of step with `personas[0].name` were aligned to INV-M.
- Device rows owed (not run): on a Note 9 lease, create a persona in Settings, rename it, open the chat tab and drop-up: tab, list row and checked entry show the same name without switching persona (#1866 D1); repeat the Ann/Bea/Long sequence checking aria-checked against the tab (#1839).
- Unresolved: none known.
