### MC-5250 — #706 stage f spec: mechanism, 2026-11-29

- Tag: records (design; the choice is the maintainer's, see MC-5251). Date: 2026-11-29. Exact times: UNKNOWN. Sweep ref: none. Related: `#706`, `#929`, `MC-5090`..`MC-5096`, `MC-5190`, `MC-4811`, `MC-4812`, `MC-4920`, `MC-4729`, `MC-011`, `docs/design/studio/PRESET_SEPARATE_PARAMS_SPEC.md` (revision 6), `docs/design/studio/PRESET_PROVIDER_SPEC.md` (revision 4).

The stage f spec was revised so four per-task mode rows replace the `presetSepParamsEnabled` row (mechanism merged in #929 S1a, S1b and S2; the flag is derived, MC-5092). Gate 1 (opus-reviewer) ran four rounds: rounds 1 to 3 rejected substantively (F1 to F3: split modes and flag paths; F4: a landed bound step loses an already-in-place op; F5: the bound group "every op of the step" also bound revert and restore steps with regex obj ops). After the third reject a senior-advisor escalation changed the mechanism from two history paths (a bound group, a whole move, a restore unit, a partner op) to **one session-only pair path** `{ taskModes, flag }` whose adapter reading is always foreign and which is written in one assignment, plus one step-shape rule that keeps a mode step's copied value rows with the pair op. Round 4 had no substantive finding (editorial E17 to E24 folded in revision 6). Reports are in the session scratch folder, not the repository; the spec text is the record. All tests in the spec are DESIGNED, NOT DEMONSTRATED; no application code exists.

### MC-5251 — #706 stage f spec: maintainer rulings, 2026-11-29

- Tag: maintainer decision (relayed by lane A through AskUserQuestion). Related: `MC-5250`, `MC-4729`.

- **Q1 (persisted history shape):** ONE session-only pair path `{ taskModes, flag }`, no persisted history change (memory-only owner, `holders: []`, no new value or op kind), accepting the cost that equality is raw: after Studio's first mode step on a preset with no stored `taskModes` (the default state), a classic toggle back makes that undo refuse `precondition` until the mode is set again in classic.
- **Q4 (amends MC-4729 for blocks, display only):** a value row shows a stored `null` as the request sends it: off for the six other slider keys, on at `0` for `temperature`, `frequency_penalty` and `presence_penalty`. The value itself is carried exactly.
- **Q5 (revert copy):** a revert that leaves a mode step refuses `precondition` when nothing else applies, otherwise lands the rest and shows one new note `studioHistoryRevertModeSkipped` (8 locales, translator-owned).

### MC-5252 — #706 stage f spec: lane A acceptances, 2026-11-29

- Tag: lane A acceptance of the ticket session's recommendations (not separate maintainer rulings). Related: `MC-5250`.

- **Q2:** import never changes the mode and is offered only while the task is `own`.
- **Q3:** the Studio section shows the `separateParameters` lock row (MC-4812 Q4's one home stays the panel).
- **Q7:** a click on the mode a task already shows writes and records nothing in Studio (cost: classic refills an `own` task's empty block on such a click; in Studio the user sets `same` then `own`).
- Carried open design defaults (veto stays open): clamp at write only, `deepseek_thinking_type` not creatable, the module's own row type, unknown container keys hidden, the pair row outside `PRESET_FIELDS` (spec 3.4; a discriminated variant inside `PRESET_FIELDS` is the named fallback for Gate 2).

### MC-5253 — #706 stage f spec: supersessions and consistency edits, 2026-11-29

- Tag: records. Related: `MC-5092`, `MC-4043`, `MC-4721`, `MC-4047`, `MC-4811`, `MC-4812`, `MC-4920`.

MC-4043 and MC-4721 are read through MC-5092 for separate parameters (the flag is derived, the per-task mode is the source of truth); MC-4047's disclosure note is superseded for lock groups by MC-4811 / MC-4812 (record MC-4920). `PRESET_PROVIDER_SPEC.md` lines for the scope row, `setPreset` absent rules (five containers, not four; the lock group keeps the working container and flag), load-time anchors, the adapter seed (never `taskModes`; the pair path writes it), P-F5, the stage f row and the inherited decisions were aligned in the same PR.

### MC-5254 — #706 stage f spec: gate disposition and leftovers, 2026-11-29

- Tag: records. Related: `MC-5250`.

Gate 1: round 4 `[EDITORIAL]`, E17 to E24 folded into revision 6; the last edit pass (a 15-replacement diff of revision 5 to 6) was checked line by line by the session, no separate reviewer round. Gate 2 for the build (stage f, `Closes #706`) is an opus-reviewer and must check: the named dispatch points for the pair path (`isPresetPath` in particular; `strict: false` means a missed dispatch fails only at runtime), the `applyReplayMove` comment amended for mode steps, and that the revert pre-decision sits beside the first-message group and after the `holdsRowsAndText` stop. Stage f stays blocked on provider stage c (`subContainer`, not built) and stages a, b, d and e. No follow-up ticket is owed by this PR.
