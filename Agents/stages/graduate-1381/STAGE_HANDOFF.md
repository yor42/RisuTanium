# Stage handoff: #1381 graduate newImageHandlingBeta

Tier 1 (contained logic and UI; no storage-format change, the stored field stays). PR closes #1381.

## Decisions
- The new image handling is the only path. `Database.newImageHandlingBeta` stays declared for the upstream `.bin` round trip (MC-175); nothing reads it. A stored true, false or absent all behave as the new path. No migration is needed because the value is no longer consulted.
- The Advanced settings row (`adv.newImgBeta`), its shell relabel row and the locale keys `newImageHandlingBeta` and `settingsShellAdvNewImgBeta` are removed from all 8 locale files (pure deletions, no new copy). The wiki row is removed.
- `CloseMatchSettings` loses `newImageHandlingBeta`; the `imgSrc` close-match path is always on.

## Changed files
ChatBody.svelte (checkImg gate), CharConfigPanel.svelte, StudioDisplayForm.svelte, StudioAssetList.svelte, emotionList.ts, referenceScan.ts, advancedSettingsData.ts, advancedShellSettingsData.ts, database.svelte.ts (comment), 8 locale files, docs/wiki/Settings-Advanced.md, and the tests that set the flag.

## Evidence
- New reproducer R1 (ChatBody.deferredImages.svelte.test.ts): fails on origin/main for stored false and absent, passes for true; passes after the change for all three.
- Targeted run (ChatBody*, CharConfig*, Studio, studio/assets, setting, moduleToggleReload, lang): only 6 load timeouts; those files pass alone (16 files, 388 tests). Source-scan set (src/styles, fieldNames, fieldRegistry, themePack, areaParts, provider): all pass except `src/styles/tests/packBase.svelte.test.ts`, which cannot resolve `@tailwindcss/oxide` through the worktree's node_modules junction (environment, not the change; CI covers it).
- svelte-check: 0 errors.

## Device rows owed
None gating. Optional Android check: a chat message with a bare `<img src="asset-name">` resolves to the character's asset with the old setting off.

## Unresolved
None. #1380 and #1382 touch nearby settings files; rebase additively.
