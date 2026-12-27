Block MC-17070..17079. Raised in #3052 (auto-approve switch for tool calls).

### MC-17070 — Tool calls can be auto-approved, chosen per chat or assistant (#3052)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion by lane A, 2026-12-27: "Yes, for everything"). Date: 2026-12-27. Sweep ref: none.
- Decided: "Off by default, chosen per chat or assistant: Ask, Auto-approve file changes, Auto-approve everything. One warning when switched on. Your deny rules and the blocked places (key files, app data) stay."
- The question named what always asks today (overwriting, some deletes, scripts and changes to characters) and the risk: a web page or server with hidden instructions could make the model delete or change files, or send private ones away, and nobody would be asked. There is no AI judge and no "zero wrong approvals" bar.
- Where the user has switched it on, this replaces the "always asks" parts of `MC-7190`, `MC-7191`, `MC-7197`, `MC-7980`, `MC-8290`, `MC-8850`, `MC-8855`, `MC-11770`, `MC-12894`, `MC-12898` and `MC-13892`. With Ask selected they hold unchanged.

### MC-17071 — The choice also counts for scheduled runs (#3052)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Yes, it counts there too", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: with file changes or everything, a scheduled run creates and overwrites files in the assistant's folder without asking and without a count limit. The question said that nobody is there to stop a wrong or tricked run. A scheduled run still never deletes files, runs scripts or starts local programs.
- Rejected: only when the user sends; a separate checkbox.

### MC-17072 — No limit on file changes per reply while auto-approve is on (#3052)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "No limit", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: a reply may change as many files as it wants; Stop and the tool round limit still end it. The limit in Settings keeps applying to saved and this-reply permissions.
- Rejected: refusing further changes at the limit.

### MC-17073 — "Everything" also applies suggestion cards after the reply (#3052)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Yes, apply them after the reply", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: when a reply ends, its cards are applied one after another, including code, deletes to the trash and settings. A card that can't be applied then (for example, the character isn't open) stays a card. Undo works where a card has it today.
- Amends `MC-13892` Q5 where the user chose everything.

### MC-17074 — The control, its place and the full warning (#3052)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion with a preview, 2026-12-27: "Full warning", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: the control sits in the chat's options and on the assistant's page; a chat follows its assistant unless the user chooses something else for that chat; the chat header shows the active choice with an Ask button. The warning appears each time the user switches from Ask to one of the other two. The choice is saved on this device only, so an imported backup or card can't bring it along, and restoring a backup sets it back to Ask.
