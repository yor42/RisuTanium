### MC-15540 — Iris v2 E6 (#2645), 2026-12-23: a module card is "open" when the module is attached to the selected character

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Attached to open char", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: MC-15054 (irisv2-P5, "open it to apply") reads, for module cards, as "the module is attached to the selected character". Apply re-checks that rule with the propose-time scope (MC-14362) and binds the module owner only for its own synchronous block. A card whose module is not attached to the selected character stays pending, and its Open chip opens the character the card was proposed through. The literal reading (module selected in Studio's module detail) was not chosen: the chat surface is hidden while Studio is open, so Apply would be unreachable.
- Related: `MC-15054`, `MC-14711`, `MC-14362`, `MC-14713`.

### MC-15541 — Iris v2 E6 (#2645), 2026-12-23: Iris can read personas

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Add persona reads", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: `app_list` and `app_read` gain a persona kind (name, description, note; no icon) under the same "Read app data" opt-in, and the opt-in help text names personas. Write-only persona cards and moving personas out of E6 were not chosen.
- Related: `MC-14713`.

### MC-15542 — Iris v2 E6 (#2645), 2026-12-23: no Undo for applied settings and persona cards in E6

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "OK, Undo later in UI-2", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided only to bound #2645: settings and persona cards apply with no Undo in E6-1. Deferred: Undo for these kinds, built with the Undo/toast UI in UI-2 #2648. This entry is not a spec for #2648.
- Related: `MC-15451`.

### MC-15543 — Iris v2 E6 (#2645), 2026-12-23: turning on a global module whose Low Level Access is on shows a fact line

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Show a fact line", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: a settings card that turns on a global module whose Low Level Access is already on shows the live line "Low Level Access is on for this module". It needs no extra tick and is not refused. Iris still never writes `lowLevelAccess` itself.
- Related: `MC-14713`.

### MC-15544 — Iris v2 E6 (#2645), 2026-12-23: preset cards include the prompt template and the regex list in E6-2

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Include in this PR", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: Iris preset cards cover the MC-14361 non-secret info fields plus the preset's prompt template and its regex list, as the E6 plan states, and they ship in E6-2 itself. The first E6-2 implementation had left the template and regex list out; "Not in this ticket, build later" and "Never" were not chosen.
- Related: `MC-14361`, `MC-14713`.
