# Stage handoff: #1675 (#1661 T6a) full-screen asset viewer and Copy tag

- PR: see the PR for branch `claude/1675-t6a` ("Closes #1675"). Tier 1, native route.
- Changed: new `StudioAssetViewer.svelte`; `StudioAssetRow.svelte` (View and Copy tag menu items); `StudioAssetList.svelte` (viewer state, focus restore, clipboard write, viewer mount); `assetPresentation.ts` (`assetTagOf`); 10 `studioAsset*` keys in en.ts and the 7 locales (translator, Korean for the maintainer to review).
- Tests: `StudioAssetList.viewer.svelte.test.ts` (10), `assetPresentation.test.ts` (+2). Mutants killed in scratch: focus not restored (2 tests fail), tag always image (3 tests fail).
- Owed: Note 9 row, Back gesture closes the viewer and not Studio.
- Next in the `StudioAssetList.svelte` chain: T6b (#1661 plan section T6b). The list now owns `viewerKey`, `tagAnswer` and the viewer section under "viewer and copy tag".
