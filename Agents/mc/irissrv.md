### MC-17580 — #2461 on the server: when several runs change the same text before a visit, the newest change wins, 2026-12-29

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, asked by the ticket session of #2461 part 4). Fills in MC-17392. Sweep ref: none.
- Question: a nightly schedule rewrites the same text three nights in a row and the app isn't opened in between; every run then still sees the old text. What should happen when the app is opened?
- Ruling: "Newest change wins (Recommended)": "The last run's text is used. Older ones stay as cards marked "a later run changed this too", and you can still apply them. Works for single texts and settings. For lists (lorebook, regex, greetings, scripts), a later change to the same entry can stay a card; the switch's text says so. About 100 to 140 more lines."
- Rejected: "First change wins"; "Later runs build on earlier ones" (would have become its own ticket).
- Related: MC-17390, MC-17392.

### MC-17581 — #2461 on the server: over plain http a schedule's character and module changes are made too, with a warning, 2026-12-29

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, asked by the ticket session of #2461 part 4). Sweep ref: none.
- Question: on a page opened over plain http the browser can't save the edit history, so a schedule's changes to existing characters and modules would wait as cards. Settings, personas, presets, new characters and the trash are not affected, and neither are https and localhost.
- Ruling: "Make them, with a warning (Recommended)": "The changes are made there too. On an http page, a warning beside the switch says that you can undo changes to characters and modules only until the page reloads. After that, the old text is gone. About 10 lines and one text."
- Rejected: "Leave them as cards".
- Related: MC-17060, MC-17392.
