# Stage handoff #1677 (T6c, ZIP export and import)

- PR: claude/1677, closes #1677. Third in the StudioAssetList chain; T6d (#1678) follows.
- Decisions: Agents/mc/1677.md (MC-10140..10142).
- Changed: `assetZip.ts` (new: tolerant reader, path rules, planner, clash resolution, export paths, store-only writer), `studioImport.svelte.ts` (startZipImport, exportAssetsZip, picker openZip/exportZip), `assetSetters.ts` + `ownerHistory.svelte.ts` (`assetInsertPlaced`), `StudioAssetList.svelte` (Import ZIP, Export ZIP buttons; `ZipLanding`, `ZipExportRow`), 8 lang files.
- For T6d: call `service.assetInsertPlaced(owner, 'additionalAssets', tuples, placements)` for Paste; placements are `{ folder, names }` and a missing folder is created in the same step. The Finish commit-order contract is untouched.
- Tests: assetZip.test.ts (9), studioImport.zip.svelte.test.ts (5), ownerHistory.assets (N6, 2), StudioAssetList buttons (1); svelte-check 0 errors; localeParity pass.
- Owed: device row (Note 9): import 200 synthetic files from an Android-picked ZIP.
