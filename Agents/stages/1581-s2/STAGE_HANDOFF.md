# #1581 S2 stage handoff: activity grid

- PR: branch `claude/1581-s2` (Refs #1581; the ticket stays open for the per-mode Homes S4 to S6). Decisions: MC-9740 to MC-9744 in `Agents/mc/1581-s2.md`.
- Changed: `src/ts/usage/activityGrid.ts` (pure model: window, levels, month labels), `src/lib/UI/Usage/ActivityGrid.svelte` (shared component), `HomeShell.svelte` (compact, own `home-activity` section), `UsageStatisticsPage.svelte` (full, `settings-usage-activity`), `areaParts.ts` and `sharedTokenConsumers.ts` (census), nine `usageStats.activity*` strings in en plus the seven locales.
- Not changed: the daily format and `usageDaily.ts`, `usageCapture.ts`, any token CSS file.
- Owed (device rows, not run): phone 1 visual check at 411 and 360 px; TalkBack reads the summary; the grid after a real send on phone 2.
- Known limitation: a request recorded while Home stays on screen shows at the next refresh (return to front, midnight, clear/import).
