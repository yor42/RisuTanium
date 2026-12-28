# #3096 rulings (ticket session syncsaf2, 2026-12-28)

Source: maintainer answers through AskUserQuestion in the syncsaf2 session, before the plan. MC block 17340..17349. Quoted text is the option the maintainer picked.

### MC-17340 — #3096 is split in two: what a phone's upload contains, and how a phone reaches the folder, 2026-12-28

Kind: scope cut

- Ruling: "Split in two (Recommended)": "This PR: the upload unlocks the phone's keys and no longer drops items silently. All sync commands stay closed on phones. Second PR, with its own issue and session: folder pick, record, lost access, Android backup, interrupted runs, opening the commands, phone tests. I would file that issue."
- Deferred part: #3107, which now comes before #3097.
- Rejected: "Keep one PR".

### MC-17341 — #3096: a phone asks before an upload that would empty keys it can't unlock, 2026-12-28

Kind: product ruling

- Question: what should the upload do when the phone can't unlock a saved API key any more? Uploading anyway makes that key empty in the new sync, and a PC that takes it over loses its own working key.
- Ruling: "Ask, with a warning (Recommended)": "Before anything is uploaded, the phone names the connections and says that their keys become empty on other devices. You can cancel and enter the keys again, or upload anyway. Backups already ask in a similar way."
- Rejected: "Use the folder's key, else ask" (keep the last sync's key when connection, provider and address match); "Never upload until fixed".
- Related: MC-17281, MC-3074, MC-3076, MC-17060.

### MC-17342 — #3096: a phone asks before a new sync leaves out something the last sync had, 2026-12-28

Kind: product ruling

- Question: a phone can't read one of its own files or saved items and doesn't find it in the sync folder, although the last sync had it. A PC that takes such a sync over removes its own copy of a preset, an alternative reply or a saved Utility conversation.
- Ruling: "Ask first (Recommended)": "Before the new sync is finished, the phone says what would be left out and that other devices can lose it. You can cancel and try again later, for example when the sync app has finished, or upload without it."
- For phones. PCs keep what they do today.
- Rejected: "Always stop"; "Leave it out, as PCs do".
- Related: MC-17280, MC-17060.

### MC-17343 — #3096: the start question about damaged data says that other devices lose the parts too, 2026-12-28

Kind: product ruling

- Question (from Gate 1): after "Open with these parts empty" the next save drops a damaged task preset or alternative reply, and the next sync leaves it out without asking. A PC that takes that sync removes its own copy. The start question names no other device.
- Ruling: "Add a line to it (Recommended)": "The start question also says that, with a sync folder, other devices lose these parts after the next sync. After that warning it works as today. Small change: one sentence in 8 languages. PCs show the line too."
- Effect: opening with the parts empty, after this line, is the person's answer; MC-17342's question does not come again for them.
- Rejected: "Leave it as it is"; "Ask again at the next sync" (a stored note of what was dropped).
