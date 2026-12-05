# #1320 handoff: card update sheet and Undo toast polish

Tier 1 (contained UI); PR body closes #1320. MC-8200, MC-8201 in `Agents/mc/fix-1320.md`.

## Changed
- `toastHost.svelte.ts`: optional `durationMs` on an Undo toast (also used when a failed undo keeps the toast); `cardUpdateFlow.ts` posts it at 10 s.
- `CardUpdateSheet.svelte`: focus Cancel with `preventScroll`; scrolling body plus pinned action row; 24 px checkbox in the 44 px row; "nothing new" hint when no offered section changed.
- `dataLine.ts` (new), `PatternTask.svelte`, `taskToastPresenter.ts`: sentence break between the data line and the failure reason.
- `importBatch.ts`: optional `failedHeadline`; card update passes `cardUpdate.readFailed`.
- en.ts keys `cardUpdate.readFailed`, `cardUpdate.nothingNew`, all 7 locales (translator; Korean for maintainer review).

## Tests
importBatch, dataLine, CardUpdateSheet, toastHost, cardUpdateFlow, plus localeParity, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry and src/lib/Nexus, GridCatalog.cardUpdate, src/ts/cardUpdate*: 55 files, 909 tests pass. svelte-check: 0 errors.

## Device rows owed (not run)
1. Real-finger Undo within 10 s, then the success text leaves after about 5 s with no hover or focus left (item 2).
2. Sheet opens at its top with Cancel and Update visible at 411 and 360 px; a section label row toggles by finger.
3. Same file twice shows the "nothing new" line; an unreadable file shows "Couldn't read <file>" with a sentence break.
4. Long Korean strings in the sheet and failure card.

## Unresolved
Item 2 root cause not reproduced in unit tests (see MC-8201).
