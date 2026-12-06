# Stage handoff: #1380 cleanup (Tier 1)

PR: claude/cleanup-1380, closes #1380. Base origin/main 697020c64.

## Done
- Deleted orphans with zero importers: SyntaxHighlightedTextarea.svelte (0 bytes), ChatScreens/Message.svelte, UI/3DLoader.svelte, UI/Googli.svelte, UI/GUI/LazyPortal.svelte.
- Removed the exportLoadout/importLoadout stubs from src/ts/loadout.ts.
- Hid adv.forceProxy, adv.devMode and acc.moveInsteadOfCopyOnCMPConvert with `condition: () => false` on the legacy items (classic pages, shell, search) and added the three ids to SIDEBAR_EXCLUDED_IDS (picker ignores `condition`). advancedShellSettingsData.ts and displayPresentation.ts untouched (sibling #1382).
- hasCache (flag 5) moved to NO_CUSTOM_FLAG_BUTTONS; a stored 5 survives every toggle (guard test). Tests updated.
- Wiki rows updated.
- Kept: every DB field, default, migration, settingsFields/secretFields entry, all locale keys.

## Left out (leftovers)
- `toast` alert type: refuted, it is live.
- "Six fork-retired keys" and "seven type-only fields": not nameable from the repo; the issue's sweep report is needed.
- PatternPrompt: theme-pack registry coupling (popups.ts, sharedTokenConsumers.ts).
- RealmFrame empty preset/module branch: removing it changes which branch runs.
- EmotionBox.svelte and IconButton.svelte: test-only importers.
- Locale keys of hidden rows (forceProxyAsOpenAI, pluginDevelopMode, moveInsteadOfCopyOnCMPConvert, settingsShellAdvForceProxy, settingsShellAdvDevMode): left in place, no test requires removal.
- enableRemoteSaving stale mocks and wiki row.

## Tests
Targeted set, localeParity, svelte-check (0 errors). src/styles/tests/packBase.svelte.test.ts cannot load @tailwindcss/oxide in this container; CI covers it.

## Device rows owed
None.
