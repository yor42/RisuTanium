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
