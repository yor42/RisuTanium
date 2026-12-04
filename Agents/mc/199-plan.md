### MC-7350 — #199: changed greetings show live in existing chats, with a preview warning, 2026-12-04

- Tag: decision (maintainer, AskUserQuestion in the #199 plan session). Date: 2026-12-04. Exact times: UNKNOWN. Related: `#199`, `Agents/stages/199/PLAN.md`.

**What the maintainer chose.** "Accept, warn in preview (Recommended)": a character's first message is rendered live from the card, so updating greetings changes the first message shown in every existing chat of that character. Greetings stay ON by default; when they differ, the preview row warns about it. Chats are never rewritten. Alternative: greetings OFF by default.

### MC-7351 — #199: the Trash snapshot before an update is the old card without chats, 2026-12-04

- Tag: decision (maintainer, AskUserQuestion in the #199 plan session). Date: 2026-12-04. Exact times: UNKNOWN. Related: `#199`, `MC-150`.

**What the maintainer chose.** "Card only, no chats (Recommended)": the snapshot is a clone of the old card with one fresh empty chat, a new chaId and the old name. Restoring it from Trash gives the old card as a separate character; the chats stay with the updated character. Alternative: a full copy with chats (doubles stored chat data and duplicates chat ids).

### MC-7352 — #199: the `private` flag is user-owned and never replaced by an update, 2026-12-04

- Tag: decision (maintainer, AskUserQuestion in the #199 plan session). Date: 2026-12-04. Exact times: UNKNOWN. Related: `#199`.

**What the maintainer chose.** "Always keep yours (Recommended)": `private` (library visibility) is kept like folders and order, and is not part of any replaceable section. Alternatives: its own section off by default, or replaced with the advanced section.

### MC-7353 — #199: remaining update-from-file defaults accepted as recommended, 2026-12-04

- Tag: decision (maintainer, AskUserQuestion in the #199 plan session). Date: 2026-12-04. Exact times: UNKNOWN. Related: `#199`, `MC-7350`, `MC-7351`.

**What the maintainer chose.** "Accept all (Recommended)" for: name and nickname card-owned and ON; the snapshot keeps the old name; after Restore the snapshot stays in Trash until purge; Restore refuses with a visible message when an applied field was edited since; emptied sections stay ON and show "will remove N"; refuse when a group listing the character has running work; the import statistics counter behaves as the existing import does; a long-lived Restore toast whose text says the old version is also in Trash; a file with several characters or no card shows the reader's error and no sheet; target and incoming names shown side by side, a mismatch warns but does not block; characterVersion shown old to new, display only; Update disabled when nothing differs or nothing is ticked; import progress with Cancel before the preview; the low-level-access prompt kept at read time; no extra Studio guard (Studio undo already refuses when the live value differs); the target's open chat allowed; menu entry hidden for groups; "changed" is order-sensitive equality on the stored shape with counts; old and new thumbnails shown; the snapshot syncs and exports as an ordinary trashed slot (upstream purges it after 3 days), a known limitation.

### MC-7354 — #199: an embedded charx module is merged as a normal import does, never installed, 2026-12-04

- Tag: decision (maintainer, AskUserQuestion in the #199 plan session, after Gate 1 round 1). Date: 2026-12-04. Exact times: UNKNOWN. Related: `#199`, `MC-7353`.

**What the maintainer chose.** "Merge like import (Recommended)": the module's lorebook, regex and triggers arrive through those sections (untickable); the module itself is never installed; a note says so. Alternative: drop the module content.

### MC-7355 — #199: a card without the RisuAI extension does not offer RisuAI-only sections, 2026-12-04

- Tag: decision (maintainer, AskUserQuestion in the #199 plan session, after Gate 1 round 1). Date: 2026-12-04. Exact times: UNKNOWN. Related: `#199`, `MC-7353`.

**What the maintainer chose.** "Don't offer those sections (Recommended)": for a card without `extensions.risuai`, regex, triggers, advanced and the RisuAI-only look settings are not offered (shown with a reason) and the user's settings stay, the same rule as fields an old-format card cannot carry. Alternatives: offer them unticked, or offer them ticked.

**Orchestrator applications (same session, not new product choices).** Under brief ruling 7 ("any failure writes nothing", chats never rewritten) and this entry: a target unloaded or replaced while the sheet is open is refused with "nothing was updated" (no pin); old-format `postHistoryInstructions` is not offered, because the next open moves it into the chat note; `newGenData` is carried only when the card's `risuai` extension holds it.
