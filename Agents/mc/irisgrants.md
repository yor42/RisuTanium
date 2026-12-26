Block MC-16790..16799. Raised in #2650 (Iris v2: remembered read grants and their list; includes the former #2832). Asked through AskUserQuestion on 2026-12-26, before the plan.

### MC-16790 — "Always allow" is a fifth button of the read question (#2650)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Fifth button", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: the question whether an assistant may read a character also offers "Always allow", beside No, Yes, "Allow for this conversation" and "Stop reply". It covers this assistant and this character in every conversation.
- Rejected: adding characters only in the assistant's settings; replacing "Allow for this conversation".
- Related: `MC-14103`, `MC-15055`, `MC-15056`.

### MC-16791 — The remembered read permissions are listed in the assistant's own settings (#2650)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Assistant's settings", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: the list stands under that assistant's "Read app data" switch, shows only that assistant's characters, and each entry can be removed.
- Rejected: one list in Advanced settings beside "Workspace tool approvals"; both places.
- Related: `MC-16790`.

### MC-16792 — Turning "Read app data" off deletes the assistant's remembered permissions (#2650)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Off deletes them", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: after reading is turned off and on again, the assistant asks for each character anew, as conversation permissions already do.
- Rejected: pausing them until reading is on again.
- Related: `MC-15870`, `MC-15872`.

### MC-16793 — "Always allow" is not offered for a character the app knows is private (#2650)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Don't offer it", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: the button is left out when the character is loaded and marked private. For a character that is not loaded the app cannot tell, so the button can appear there; the private question then still comes in every reply.
- Rejected: offering it for private characters; offering it and marking the list row.
- Related: `MC-14364`, `MC-15056`, `MC-16790`.
