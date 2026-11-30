# MC entries: ticket #1043 B0 (ui-copy mechanical fixes), block 5640..5649

- MC-5640 (2026-11-30): B0 scope applied to src/lang/en.ts only: 7 typos, British to American spelling (favorite, color, canceled, capitalize), "any more" to "anymore" (4 strings; studioLoreEntryGone already read "anymore"). Key names that contain the British spelling (chatShellFavouritesUnreadable, patternTaskCancelled, themePackColoursHeld and the like) are unchanged. "obsucated" became "obfuscated".
- MC-5641 (2026-11-30): The seven non-English locales and ko.ts needed no edit: every grep hit for the old spellings in them is a key name, and no locale text carries the same defect. No ko proposals.
- MC-5642 (2026-11-30): Tests pinning old literals updated in the same PR: editFolderRemoveConfirm.test.ts and GridCatalog.drag.svelte.test.ts ("colour" to "color"). The four audit-named pinned keys are referenced by key in tests, not by literal.
- MC-5643 (2026-11-30): ui-copy skill gained a "Maintainer rulings" section with MC-5630 (sentence case, straight quotes, only for strings written or rewritten), MC-5631, MC-5632, MC-5633.
