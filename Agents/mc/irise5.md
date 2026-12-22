### MC-15450 — Iris v2 E5 (#2643), 2026-12-23: an Iris delete card may move a private (restricted-license) character to the trash

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Allow", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: a character whose license is private is a valid target for the Iris delete card, as it is for the manual trash. The trash shows no character content. The other delete refusals stay: out of scope, twin, group, already trashed, hidden (`§playground`/`§temp`). E3b's edit cards still read a private target as unusable; this ruling covers only the move to the trash.
- Related: `MC-13894`, `MC-14711`.

### MC-15451 — Iris v2 E5 (#2643), 2026-12-23: no Undo toast for an applied create card in E5

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Not in this ticket, build later", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided only to bound #2643: applying a create card shows no Undo. The user can trash the new character by hand. MC-13894 names Undo for delete only, and E5 ships that Undo.
- Deferred: an Undo for create, to UI-2 (#2648).
- Related: `MC-13894`.
