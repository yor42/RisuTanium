# #1505 stage handoff

- Change: `src/lib/SideBars/LoreBook/LoreBookList.svelte` windows long lists (see MC-9020). Tests: new `LoreBookList.window.svelte.test.ts`; `LoreBookList.deleteTarget.svelte.test.ts` re-create-wait test rewritten (it pinned the removed rAF wait).
- Results: LoreBook folder 103 tests, localeParity, themePack areaParts, StudioPresetAdvancedForm provider, ModuleMenu, CharConfig, StudioLoreSettings, loreSettingsGate all pass; svelte-check 0 errors, no warnings in changed files.
- Not done: no before/after PC measurement (no Heavy Bench fixture in this session), no device row. Owed to lane A: pcB B4 lorebook rows (3 opens, 4x, wheel scroll gaps, heap delta) and the Note 9 lorebook row.
- Unverified: the jsdom/happy-dom harness shows no rows re-mounted after a drag re-key, for the existing Regex list as well as this one; the live re-mount after a drop needs the PC/device check.
- Leftovers: `CharConfigPanel.svelte` assets and `PersonaSettings.svelte` lists.
