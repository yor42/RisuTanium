# #1197 stage handoff

Ticket: `postDeleted` hard-coded the first-message `failedText` for every caller (leftover O5 of #745 stage A).

## Change
- `studioToasts.ts`: `postDeleted(owner, deletedId, text?, restoredText?, failedText?)`; `failedText` falls back to `studioToastRestoreFailed`, so the greeting caller (`GreetingCards.svelte`) is unchanged.
- 4 callers of `postDeleted` besides greetings now pass their own text: `StudioLorePane`, `StudioRegexPane`, `StudioTriggerEvents` (V2 events), and `postRepairToast` in `StudioScriptsForm`.
- New en keys with all 7 locales: `studioLoreToastRestoreFailed`, `studioRegexToastRestoreFailed`, `studioScriptsEventRestoreFailed(n)`, `studioScriptsRowRestoreFailed`. Korean strings are provisional (maintainer's wording).
- The failed text appears only when the Undo run throws or times out; a refused Restore keeps its refusal text.

## Tests
One throwing-Undo test per caller (lore, regex x2 hosts, events, repair row) plus one unit test in `studioToasts.svelte.test.ts`.

## Unresolved
None. No history-core file touched. No device rows.
