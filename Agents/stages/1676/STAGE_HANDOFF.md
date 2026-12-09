# Stage handoff: #1676 (#1661 T6b) bulk rename by matching name

- PR: branch `claude/1676` ("Closes #1676"). Tier 1, native route.
- Changed: new `src/ts/studio/assets/bulkRename.ts` (modes, clash rule, `buildAssetBulkRename`, `countReferencingFields`), new `StudioAssetBulkRename.svelte`; `StudioAssetBulkBar.svelte` (optional Rename button), `StudioAssetList.svelte` (panel mount, `bulkRename`), `ownerHistory.svelte.ts` (`assetBulkRename` intent over existing op kinds); 22 `studioAssetBulk*` keys in en.ts and the 7 locales (translator; Korean for the maintainer to review).
- Tests: `bulkRename.test.ts`, `StudioAssetList.bulkRename.svelte.test.ts`. Mutants killed: flagged hits dropped, macro-only scan, occurrences counted, clash allowed.
- Owed: none named by the plan for T6b.
- Next in the `StudioAssetList.svelte` chain: T6c (ZIP), then T6d. T6d reuses `countReferencingFields`.
