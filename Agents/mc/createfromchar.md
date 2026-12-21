### MC-13970 — #2366 UI rulings: where Create from character is offered

Kind: product ruling

Maintainer, 2026-12-20, answered via AskUserQuestion in the #2366 UI-stage session (the recommended option was chosen for each):

- The assistant manager's Create screen opens with a two-way start, "Blank" and "From a character". Blank keeps the existing form unchanged.
- The character-side entry is in the library grid's character menu, shown only when exactly one character is picked; it opens the manager on that character's preview.
- Sources: a character from the library, or a card file imported only as the source. The card is not added to the library; a cancelled or finished create leaves its stored assets unreferenced for the existing sweep (MC-13871).

### MC-13971 — #2366 UI rulings: preview defaults, archived and private-licence sources, Back

Kind: product ruling

Maintainer, 2026-12-20, answered via AskUserQuestion after the designer's plan:

- Default selection: the first 16 usable emotion images start selected as status images; images from additional assets are listed but start off.
- Archived (cold-stored) characters are sources too. The maintainer noted that characters are archived by default, so hiding them would cripple the feature: the screen reads a copy of an archived character without restoring it (as bulk Duplicate does) and lists it like a live one.
- A character with a `private` licence may seed an assistant (a local snapshot; nothing is exported). This differs from bulk Duplicate, which skips private characters.
- Back steps one layer (preview, source, start, list) and drops preview edits without a confirm; nothing is saved before Create.
- Reading a card file reuses the importer unchanged: a low-level-access card still shows its consent prompt and the read counts toward the import statistic, as Update from file does.
