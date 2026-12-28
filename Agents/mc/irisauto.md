### MC-17470 — #2461: the old value for Undo is kept in the chat, with the card, 2026-12-28

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion). Fills in MC-17391.
- Ruling: "In the chat, with the card (Recommended)": "Undo sits on the card and works after a restart and on a synced PC. The old persona text is then part of that chat, so it is also in the .rtb backup and the sync folder, and deleting the chat deletes the Undo. If an old text is too long to keep, a schedule leaves the change as a card."
- Rejected: "In a separate file on this device".

### MC-17471 — #2461: a changed preset gets the same lasting Undo, 2026-12-28

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion). Question: Undo for a changed preset is lost today when the app closes, unlike for characters and modules.
- Ruling: "Yes, the same Undo (Recommended)": "The card of a changed preset keeps the old text and gets an Undo button, too. Main prompts are long, so chats with such cards grow. If the old text is too long to keep, a schedule leaves the change as a card."
- Rejected: "No, only the warning says so"; "Schedules leave presets as cards".

### MC-17472 — #2461: a run that stopped to ask keeps and applies its changes, 2026-12-28

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion).
- Ruling: "Keep and apply them (Recommended)": "The changes suggested before and after the question are applied when the reply is finished, as in any other run. More work in the files for paused runs, so it may come as a last, separate PR; until then the switch's text says that such runs change nothing."
- Rejected: "Such runs change nothing".

### MC-17473 — #2461: a schedule may also trash the character that is open on screen, 2026-12-28

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, asked after Gate 1 of the switch's plan). The question said that this is only about schedules with the switch on, and only if the character is unchanged since the suggestion and has no reply in progress.
- Ruling: "Trash it like any other (Recommended)": "Same as "Auto-approve everything" in a chat, and it fits your answer that the switch covers everything. The character closes in front of you, and you can restore it from the trash for 30 days. The text beside the switch says so."
- Rejected: "Leave it as a card".
- Related: MC-17391.
