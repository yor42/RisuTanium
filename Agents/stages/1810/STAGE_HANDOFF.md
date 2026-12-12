# #1810 stage handoff: stream ponyfill out of the eager graph (audit rank 7, C11)

- PR: branch `claude/1810`, "Closes #1810". Decision MC-11100 (`Agents/mc/1810.md`). Tier 1.
- Changed: `src/ts/polyfill.ts` (static ponyfill import replaced by a top-level-await dynamic import guarded by a missing-class check; Buffer, structuredClone and drag-drop order untouched); new `src/ts/polyfill.eagerGraph.test.ts` (red on base, green after).
- Results: new test red on base, green after; `svelte-check` 0 errors.
- Owed device rows (not run; Note 9 via lease only, synthetic data): 1. cold start, chat opens and a streamed reply renders; 2. a .rtb/.bin export still downloads.
