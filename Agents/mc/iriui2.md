### MC-15570 — Iris v2 UI-2 (#2648), 2026-12-23: applying an Iris create card shows an Undo that moves the new character to the trash

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Undo moves it to trash", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: an applied create card shows the same trash Undo toast as an applied delete card. Undo moves the character the card created to the trash, restorable for 30 days, through the existing trash path. No toast deletes a character permanently.
- Builds the Undo that MC-15451 (scope cut, E5) deferred to this ticket.
- Related: `MC-13894`, `MC-15450`, `MC-15451`.

### MC-15571 — Iris v2 UI-2 (#2648), 2026-12-23: a side-chat reading clear does not end conversation grants of the cleared character

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Note as known limit", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: UI-1's Gate advisory A2 (#2647, `Agents/stages/2647/gate/merge-r2.md`) stays as built. After a clear of character X in a side chat, an "Allow for this conversation" answer about X lets later sends in that conversation read X without asking, while the chip still reads "Not reading X". The grant is the user's own explicit answer after the clear, and the Utility screen's reading clear behaves the same. Recorded as a known limitation in the #2648 PR; no code change.
- Related: `MC-15485`, `MC-15460`.

### MC-15572 — Iris v2 UI-2 (#2648), 2026-12-23: a create Undo trashes the new character even while it is open or busy

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Trash it anyway", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: when Undo on an applied create card runs while the created character is open, or a reply is being written into it, it acts as the library's trash: the work stops, the character is deselected and moved to the trash, with no further prompt. The Undo tap is the confirmation.
- Related: `MC-15570`.

### MC-15573 — Iris v2 UI-2 (#2648), 2026-12-23: no busy line on the Iris delete card in UI-2

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Not in this ticket, build later", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided only to bound #2648: the delete card does not say that the target character has a reply being written (E5 limitation R8).
- Deferred: a reactive busy line, to #2766.
- Related: `MC-15450`.