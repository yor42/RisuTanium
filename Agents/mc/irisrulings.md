# MC entries, Iris v2 rulings (#2377 tracker; tickets #2374, #2375, #2376), block MC-13890..13899 (MC-13899 unused)

### MC-13890 — Iris v2: Hybrid keeps the Iris propose/apply core as the only write path; cards persist; scheduled runs never advertise write tools
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2377; `Agents/stages/2377/SIZING.md` section 9): the maintainer accepted the recommended option (a) for each question below.
- SIZING.md Q1 (one write path), (a): "Hybrid keeps the Iris propose/apply core (re-bound to a target) as the only write path; the 13 `internal:risuai` mutating tools are censused and retired in a later PR."
- SIZING.md Q16 (card persistence), (a): "Pending cards persist on the turn (modelled on reminder cards) and re-check stale at Apply, so a reload or app switch does not lose them."
- SIZING.md Q17 (scheduled and background runs), (a): "Runs started by a schedule or sub-task never advertise app-data write tools (only reads, if granted)."

### MC-13891 — Iris v2: workspace read scope is a per-assistant grant; chats are readable only for the target's current chat; settings are a read-only allow-list first
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2377; SIZING.md section 9): the maintainer accepted the recommended option (a) for each question below. Q2 amends MC-6893, MC-6897 D11 and MC-7883 and the "Picked scope later" ruling, as SIZING.md Q2 states.
- SIZING.md Q2 (read scope), (a): "Per-assistant read-scope grant in the D1 style (once/session/remembered): the built-in Iris starts with the open character and anything it opens, widening asks."
- SIZING.md Q3 (chats as data), (a): "Chat history readable only for the target character's current chat, capped and ranged; no edits to messages."
- SIZING.md Q4 (settings), (a): "Read-only allow-list of non-secret settings first; writes (temperature, max tokens, theme, line height, global modules) in a later stage with a separate written-key allow-list; keys, plugins, grants, approval policy, MCP/stdio, sync never readable or writable by any model."

### MC-13892 — Iris v2: app-data writes are never auto-approved; opening a character only sets the assistant's target
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2377; SIZING.md section 9): the maintainer accepted the recommended option (a) for each question below.
- SIZING.md Q5 (auto-approval), (a): "Never: app-data writes never get "always", elevation, or the auto-approve slot; every apply is a user tap."
- SIZING.md Q10 (open character), (a): "The tool sets the assistant's target (and shows an "Open" chip the user may tap to navigate); it never navigates on its own."

### MC-13893 — Iris v2: background HTML edits by an assistant are allowed only after the user ticks an explicit confirm, like Lua scripts
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2377; SIZING.md section 9 Q6, background HTML): the maintainer chose option (b), not the recommended (a). Accepted option text: "Allow with an explicit confirm tick like Lua scripts." Consequences for the sizing and design: the user must tick that confirm before a proposal containing background HTML can be applied; nothing is applied without the tick, so the validator still refuses nothing silently. The sizing session's sanitizer and jsdom rules still apply (SIZING.md section 7.3 markup classes; section 10 E4: jsdom sanitizer tests per MC-239 with a proof that an identity sanitizer fails them, and a validator-vs-renderer parity test). Option (a), refusal of script, event-handler attributes, `javascript:`/`data:` URLs, iframes, forms and external stylesheets by the validator, was not accepted as the rule; whether the validator still refuses any markup class outright, and how the confirm is worded, is left to the designer and Gate 1 and is not decided here.

### MC-13894 — Iris v2: delete character is move-to-trash only; create character is a blank card capped at 3 per conversation
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2377; SIZING.md section 9): the maintainer accepted the recommended option (a) for each question below.
- SIZING.md Q7 (delete character), (a): "Move to trash only (existing trash and restore; the boot purge removes it after 30 days), one delete per card, chats and asset references stay with it, card states the counts and the 30 days, Undo toast; permanent delete stays manual."
- SIZING.md Q8 (create character), (a): "Blank card with a short named-field set (name, description, greeting, optional lorebook seed), placed at the end of the top level, not auto-opened, no assets/scripts/import; cap 3 creates per conversation."

### MC-13895 — Iris v2: card-flood limits default to 3 undecided cards plus one pending delete and one pending create, and are user-configurable
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2377; SIZING.md section 9 Q9, caps for card floods): the maintainer accepted the defaults of the recommended option (a): "Keep Iris's 3 undecided cards and add one pending delete, one pending create." The maintainer added that the limits must be user-configurable: a setting that carries those defaults and allows larger values for power users (the substance of option (b), "Larger limits for power users", as a setting rather than a fixed constant). The setting's name, placement, upper bound and copy are not decided here (designer and Gate 1).

### MC-13896 — Iris v2: Iris history is copy-imported once; the built-in record is seeded only when the user turns Iris on; side chat is its own selection; built-in rules
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2377; SIZING.md section 9): the maintainer accepted the recommended option (a) for each question below.
- SIZING.md Q11 (Iris history), (a): "Copy-import each Iris bucket once into a Hybrid conversation bound to the built-in assistant, original `iris_dialogues` kept untouched and still in `.rtb`, import marked outside the store."
- SIZING.md Q12 (opt-in and seeding), (a): "The built-in record and its preset are seeded only when the user turns Iris on (`irisEnabled` stays the privacy opt-in and its help text widens to say workspace reads), so users with it off see no change and Quick Chat is untouched."
- SIZING.md Q13 (side chat vs Quick Chat), (a): "Iris is the default of a new "side chat" selection (its own setting) while Quick Chat keeps `defaultUtilityAssistantId`; any assistant can be chosen for the side chat."
- SIZING.md Q14 (built-in rules), (a): "Not deletable, not duplicable as built-in, persona editable with a "reset to bundled" action, memory off by default, its tools editable only through grants."

### MC-13897 — Iris v2: the visual-novel skin is kept as a theme of the new side chat, using the emotion and status images of the assistant on the planned stage
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2377; SIZING.md section 9 Q15, retirement): the maintainer chose option (b), not the recommended (a). Accepted option text: "Keep the VN skin as a theme of the new side chat (UI-1 scope)." The maintainer added that the visual-novel skin should use the emotion and status images of the assistant that is currently on the planned stage, that is the avatar engine (#2336) and avatar UI (#2354) work, merged: assistant status images and named-emotion images. This is recorded as the answer to the retirement question; it does not amend MC-13883.

### MC-13898 — Iris v2: the lane order E0, E1, E3 (with E2) is accepted; v2 plugin-idea scope as recommended
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2377; SIZING.md section 9): the maintainer accepted the recommended answer for each question below (Q18 and Q19 have no lettered options).
- SIZING.md Q18 (parallel-lane order): the recommended sequence "E0 -> E1 -> E3 (+E2)" is acceptable, "with E2 waiting for #2366, #2344 and E3 for #2372 to merge".
- SIZING.md Q19 (plugin ideas beyond the ticket text), recommended: "search, ranged reads, patch edits, regex dry-run in E1/E3; audit and variables later; personas with settings". The ideas are inspiration only (MC-027); nothing from the community plugin is quoted or copied.
