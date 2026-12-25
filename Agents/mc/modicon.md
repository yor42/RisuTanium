### MC-16660 — Module icons (#2962), 2026-12-26: a module's icon can be set in the app and is shown on the Modules page and in the chat's module picker

Kind: product ruling

- Tag: maintainer decisions, AskUserQuestion answers by option label in the ticket session. Date: 2026-12-26. Sweep ref: none.
- Asked with the sizing result: no screen here or in upstream RisuAI draws a module icon, and the CharX export already carries it as the card's picture. The session recommended "Not in this ticket, build later".
- Decided: "Build it now". This ends the parking of CHORE-12 MOD-5 (`MC-501`, `MC-2131`).
- Where it is shown: "Modules page in Settings" (the picker is in the module editor's Basic Info tab) and "Module picker in a chat" (display only). The third option offered, "Studio module list", was not selected; no reason was given.
- A module without an icon: "Same as today", only the name, with no placeholder.
- Related: `MC-501`, `MC-2131`.

### MC-16661 — Module icons (#2962), 2026-12-26: a .risum export leaves the icon out and says so before it starts

Kind: product ruling

- Tag: maintainer decision, AskUserQuestion answer by option label. Date: 2026-12-26. Sweep ref: none.
- Decided: "Leave it out and say so". The `.risum` format stays as it is. Before the export a question says that the icon is not included and that CharX keeps it.
- Alternatives rejected: adding the picture as an extra module asset, which upstream and older versions would list among the module's assets; keeping the file path in the file without a notice.
- Related: `MC-223`.

### MC-16662 — Module icons (#2962), 2026-12-26: replacing a module from a file without an icon keeps the installed icon

Kind: product ruling

- Tag: maintainer decision, AskUserQuestion answer by option label. Date: 2026-12-26. Sweep ref: none. Raised by Gate 2 round 1.
- Decided: "Keep my icon". The installed module keeps its icon unless the file brings its own. A CharX file from a module without an icon counts as having none.
- Known consequence, stated in the question: an author who removed the icon on purpose cannot remove it from the installed copy; the person can do that in the editor.
- Session's reading, not asked: the icon path in a `.json` module or in a `.risum` of an older version is not an icon of the file's own, because the picture is not in the file, so the import drops it.
- Related: `MC-1651`, `MC-16661`.
