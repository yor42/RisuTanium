### MC-7240 — #1253, 2026-12-04: Iris deletes a lorebook folder only when it is empty

Maintainer, 2026-12-04, AskUserQuestion in the #1253 session (staged by lane A). Iris may delete a folder of the character lorebook only when the folder holds nothing once the card's earlier rows are applied. To drop a full folder, the same card first moves or deletes each entry inside it, each as its own row, so nothing disappears without a row of its own. Studio's own folder delete, which removes the folder with everything inside it, is unchanged.

### MC-7241 — #1253, 2026-12-04: Iris folder operations: create (nested too), rename, move entries and whole folders, create and fill in one card

Maintainer, 2026-12-04, AskUserQuestion in the #1253 session. Besides creating folders and moving entries into, out of and across folders (reordering across folders), Iris may rename a folder, move a whole folder with everything inside it (never into itself), create a folder inside another folder, and, on one card, create a folder and add or move entries into that new folder. Each operation is a row and counts toward the 10-change limit (MC-7061); the I3 stale, all-or-nothing, character-binding and Studio History rules apply (MC-7060, MC-7062, MC-7063).

### MC-7242 — #1253, 2026-12-04: a move row shows From and To, each as folder then position

Maintainer, 2026-12-04, AskUserQuestion in the #1253 session. A move row on an Iris lorebook card shows two lines: From with the folder (or the top level) and the old position, and To with the folder (or the top level) and the new position, for example `From: Weapons, 3rd` and `To: Top level, before "Armor"`. The Korean wording is provisional for the maintainer.
