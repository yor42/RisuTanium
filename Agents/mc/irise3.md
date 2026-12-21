# MC entries, Iris v2 E1b and E3 (#2374), block MC-14360..14369

### MC-14360 — Iris v2 E1b (#2374), 2026-12-21: modules are listed by name and id for every module; only the attached modules are readable

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion). Date: 2026-12-21. Sweep ref: none.
- Maintainer answer: "All modules" for the question which modules an assistant sees when it lists modules. `app_list` shows the name and id of every module whatever the scope, as it does for characters (MC-14101 item 3); content is readable only for the modules attached to the target character, which is MC-14280.
- Related: `MC-14280`, `MC-14101`.

### MC-14361 — Iris v2 E1b (#2374), 2026-12-21: every preset is readable through a field allow-list, with no question

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion; not the recommended option). Date: 2026-12-21. Sweep ref: none.
- Maintainer answer: "All presets" for the question which presets an assistant may read. Every preset is readable through the same positive allow-list of non-secret fields (name, id, sampling values, main prompt, jailbreak, global note, prompt template, regex); the active preset is composed from the working settings as a save would store them. Keys, endpoint URLs, plugin and proxy fields are never composed; the allow-list is the control, the redactor only a backstop.
- Consequence: the opt-in help text of the E3 switch must name presets (Gate 1 finding E3-2).
- Related: `MC-14100`, `MC-14280`.

### MC-14362 — Iris v2 E1b (#2374), 2026-12-21: "attached" means the target character's own module list; a private or unreadable target adds none

Kind: product ruling

- Tag: decisions (session design inside MC-14280; no new maintainer question). Date: 2026-12-21. Sweep ref: none.
- Decided: a module is attached when its id or non-empty namespace is in the `modules` list of a target character that is readable now (an admitted, loaded, non-private, non-group target). Modules reached only through `enabledModules`, a chat, a persona or Module Integration are listable, not readable. A private target adds no attached modules until its card is confirmed (E3). Module scope never includes characters granted for one run.
- Related: `MC-14280`, `MC-14101`, `MC-14102`.

### MC-14363 — Iris v2 E1b (#2374), 2026-12-21: module and preset search, module stub bodies and task presets are left out of E1b

Kind: scope cut

- Tag: decisions (session design). Date: 2026-12-21. Sweep ref: none.
- Deferred: (1) `app_search` over modules and presets (search stays character-only); (2) reading the body of a module that is still a stub (it answers "not loaded"; the loader installs and may ask, MC-14102); (3) `taskPresets` as a read kind. Follow-up: a later stage of #2374 for (1) and (2); #2375 for (3).
- Related: `MC-14100`, `MC-14060`.

### MC-14364 — Iris v2 E3 (#2374), 2026-12-21: a private character's content, chat and attached modules reach a model only after the user confirms that card for the run

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-21: "Ask per card"). Date: 2026-12-21. Sweep ref: none.
- Amends MC-14101 item 1 ("Nothing, chat included"). A private-license character's content parts and its current chat are readable by a model only after the user confirms that one card for the run (question kind `private-character`); with no asker, or on a no, the read is refused. When the private character is the run's target, its attached modules follow the same confirm. Name and id stay listable; search never asks and reads a private card only after its confirm in the run. A module read blocked by an unconfirmed private target answers a fixed refusal that does not depend on the card's module list.
- Related: `MC-14101`, `MC-14362`.

### MC-14365 — Iris v2 E3 (#2374), 2026-12-21: confirmed private content may flow into later turns and assistant memory; the question says so

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-21: "Allow, warn in the prompt"). Date: 2026-12-21. Sweep ref: none.
- The confirmation covers one reply; what the model read may be quoted in its answer and kept in the conversation and, if memory is on, in the assistant's memory. The private-card question states this. No marker or memory block is added.
- Related: `MC-14364`.

### MC-14366 — Iris v2 E3 (#2374), 2026-12-21: app-data reads are a per-assistant switch, off by default, kept on the assistant record

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-21: "Per-assistant switch"). Date: 2026-12-21. Sweep ref: none.
- Decided: the optional `readsAppData` boolean on the open-JSON assistant record (absent or non-boolean means off; it travels in `.rtb`; the `.bin` already leaves the assistant list out with a named warning). It applies to attended foreground Hybrid and Utility runs bound to the assistant. Turning it off during a run latches: the run stays refused and its grants are cleared (MC-14243).
- Related: `MC-13891`, `MC-14243`.

### MC-14367 — Iris v2 E3 (#2374), 2026-12-21: read grants last one run

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-21 via the recommended option; the longer durations stay the scope cut MC-14103). Date: 2026-12-21. Sweep ref: none.
- Widening to another character, and confirming a private card, are per run. The next send and Continue ask again.
- Related: `MC-14103`.

### MC-14368 — Iris v2 E3 (#2374), 2026-12-21: `app_open_character` and the Hybrid proposal cards stay out of E3

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-21: "Hold until the chip"). Date: 2026-12-21. Sweep ref: none.
- Deferred: advertising `app_open_character` until its Open chip exists (follow-up #2376, UI-1), and Hybrid proposal cards, Apply and the "open it to apply" refusal (a later stage under #2375; the Hybrid run has no propose tool yet, so E3 has no Apply caller).
- Related: `MC-13892`, `MC-14060`.

### MC-14369 — Iris v2 E3 (#2374), 2026-12-21: a duplicated assistant does not copy the read switch

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-21: "Copy starts off"). Date: 2026-12-21. Sweep ref: none.
- `duplicateAssistant` keeps its named-field allow-list, so the copy starts with "Read app data" off; the duplicate dialog's "does not get" list names it.
- Related: `MC-14366`.
