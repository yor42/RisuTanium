# #1845 Utility History paging - stage handoff (2026-12-12)

- Branch `claude/1845`, Tier 1 (one component, one new constant, one locale key). PR `Closes #1845`.
- Decision: MC-10930 in `Agents/mc/1845.md` (page 50, Show more adds 50, total/filter/Delete all unchanged).
- Changed: `src/lib/Utility/ConversationHistory.svelte` (exported `HISTORY_PAGE`, `drawn` state, `matching`/`rows`/`hidden` derived, filter-change reset, Show more button `history-show-more`), `src/lang/*.ts` (`utility.history.showMore(count)` in all 8 locales), `src/lib/Utility/tests/ConversationHistory.svelte.test.ts` (5 rows under "paging (#1845)").
- Tests: the 4 `RR` rows fail on base (no `HISTORY_PAGE`/`showMore`); with the change the History file and `src/lang` pass (17 files, 324 tests).
- Owed device rows (not run): Note 9 release MEASURE build with the 5000-conversation synthetic `.rtb` (`utility-conversations-rtb.harness.ts`): History open time tap-to-total-visible, expecting near the 200-row figure (about 350 ms); Show more taps draw the next 50 without a stall; Delete all and filter still act on all 5000.
- Not touched: `UtilityScreen` (#1805 owns its lazy loading).
