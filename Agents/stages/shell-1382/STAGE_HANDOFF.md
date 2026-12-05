# Stage handoff: shell-1382 (#1382)

Tier 1. Restores the streaming-display control and the Show Memory Limit toggle in the shell settings.

- Streaming display (`adv.streamingDisplayOpt`): placed as the first row of the Advanced experimental section (legacy item, same labels, so no en.ts keys; still gated by `useExperimental`). Removed from `ADVANCED_NOT_OFFERED_IDS`.
- Memory limit: `display.showMemoryLimit` and `display.memoryLimitThickness` placed in the Display chat section after the chat copy row; `DEAD_DISPLAY_IDS` is now empty, so both are searchable. Maintainer decision (asked 2026-12-06): keep legacy behavior; the toggle only reveals the thickness slider, the divider stays live from `supaMemoryCoveredId`. No chat code changed.
- `settingDefaults.ts`: defaults `showMemoryLimit: false`, `memoryLimitThickness: 1` (match setDatabase).
- Tests updated: Display/Advanced shell page tests, displayPresentation, displayShellSettingsData, advancedShellSettingsData, settingsSearch.
- Results: src/ts/setting, src/ts/settingsShell, src/lib/SettingsShell all pass; localeParity, fieldRegistry, areaParts, StudioPresetAdvancedForm.provider, fieldNames, shellPagesCoverage pass; `pnpm check` 0 errors. `src/styles/tests/packBase.svelte.test.ts` fails locally in the worktree (cannot load the tailwind oxide scanner through the node_modules junction; no CSS touched).
- No en.ts keys added; no locale work.
- Device rows owed: none required (settings rows only); optional Note 9 check that the toggle reveals the slider.
