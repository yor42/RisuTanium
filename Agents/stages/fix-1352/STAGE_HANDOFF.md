# Stage handoff: fix-1352 (library limit rows at 360 px)

- Ticket: #1352. Branch claude/fix-1352. Tier 1 (one class on one element plus a guard test).
- Premise re-verified on origin/main fb8baaebc: the label column in `LibraryPage.svelte` was `flex min-w-0 flex-1 flex-col` (flex-basis 0) inside a `flex-wrap` row, so wrap never triggered and the label shrank to the leftover width.
- Change: label column gets `basis-40` (10 rem). At a 232 px content width, 160 + 128 (input w-32) + gaps no longer fit one line, so the controls wrap below the label; on wide rows everything stays on one line. Theme tokens unchanged.
- Test: `LibraryPage.svelte.test.ts` guard (jsdom has no layout; labelled a compatibility guard, not a reproducer). 18/18 pass in that file.
- Checks: areaParts, StudioPresetAdvancedForm.provider, localeParity, fieldRegistry: 412 passed; svelte-check 0 errors. No en.ts keys, no locale changes.
- Not measured: the 360 px before/after label-column width (no browser available to the session).

## Device rows owed (not run)
- Note 9 at 360 px, library page limits section: label column width before/after (was 27 px), no label wrap beyond 2 lines, "(bytes)" not overlapping the input, Set button reachable, no horizontal document overflow.
