# MC entries, Iris v2 E3 fixes (#2551, #2552), block MC-14560..14569

### MC-14560 — Iris E3 fix (#2551), 2026-12-21: on Android the assistant's open character is the one Hybrid was opened from

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-21: "Bind from the plus sheet", recommended option). Date: 2026-12-21. Sweep ref: Agents/Findings-2026-12-21-device-row-sweep-2.md, row E3-1.
- Decided: opening Hybrid from the plus sheet of an open character keeps that character as the run's app-data target for the screen's life; the screen shows it as a "Reading <name>" chip the user can clear. With no open character there is no target. The chip is the user's own pointing at the card, so that card is read without a question (MC-14280); every other character and every private card still asks.
- Related: `MC-14280`, `MC-14364`, `MC-14366`.

### MC-14561 — Iris E3 fix (#2552), 2026-12-21: an app-data read question offers a third button, Stop reply

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-21: "Third button 'Stop reply'", recommended option). Date: 2026-12-21. Sweep ref: Agents/Findings-2026-12-21-device-row-sweep-2.md, row E3-2.
- Decided: the app-data read question (widen and private-card kinds) carries No, Yes and Stop reply. Stop reply stops the whole reply, withdraws the question and grants nothing. Back stays No (it refuses that read; the run goes on).
- Related: `MC-14364`, `MC-14367`.

### MC-14562 — Iris E3 fix (#2552), 2026-12-21: Stop stays hidden under other run questions for now

Kind: scope cut

- Tag: decisions (session scope, derived from MC-14561). Date: 2026-12-21. Sweep ref: none.
- Deferred: the same Stop-hidden-by-sheet gap for the token-cap question, delete-oldest question and tool-approval dialog is not fixed here; only the app-data read question gets the button. Follow-up: a new issue filed with the PR.
- Related: `MC-14561`, `MC-14060`.

### MC-14563 — Iris E3 fix (#2551), 2026-12-22: clearing the reading chip or leaving the screen drops the running reply's target at once

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Yes, at once", recommended). Date: 2026-12-22. Sweep ref: none.
- Decided: a reply already running loses its bound target the moment the chip is cleared or the screen is left, for good; its later reads of that card ask. The binding never adds a target mid-run.
- Related: `MC-14560`.

### MC-14564 — Iris E3 fix (#2551), 2026-12-22: the reading chip shows only while the assistant has Read app data on

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Only if assistant reads app data", recommended). Date: 2026-12-22. Sweep ref: none.
- Decided: the chip shows only while the conversation's assistant has "Read app data" on; the binding itself is kept, so switching it on shows the chip again.
- Related: `MC-14560`, `MC-14366`.
