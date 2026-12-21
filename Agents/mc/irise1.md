### MC-14100 — Iris v2 E1 (#2374), 2026-12-20: E1 reads characters only; module, preset and enabledModules reads move to a later stage E1b

Kind: scope cut

- Tag: decisions (maintainer answers via AskUserQuestion). Date: 2026-12-20. Sweep ref: none.
- Source: ticket session for stage E1 of the Iris v2 tracker #2377; advisor direction after three Gate 1 rejects (`Agents/stages/2374/STAGE_HANDOFF.md`).
- Maintainer answer: "Not in this ticket, build later" for the question whether module reads, preset reads and the `enabledModules` setting leave E1.
- What is deferred: the module and preset kinds of the read family and `enabledModules` in the settings read, to a later stage of #2374 (E1b). Nothing can reach them until a read-grant asker exists (#2375, UI-2): the run's scope is its target plus what it opens plus grants. E1 answers a `module` or `preset` kind with the single refusal text, so adding the kinds later is additive.
- Ordering constraint carried to E3: if the maintainer rules that a character's attached modules are implicitly in scope (plan question Q3 option b), E1b must merge before E3 advertises the family.
- Related: `MC-13891`, `MC-13892`, `MC-14060`.

### MC-14101 — Iris v2 E1 (#2374), 2026-12-20: a private-license character yields no content to a model; listing shows every listable character; opening an out-of-scope character asks

Kind: product ruling

- Tag: decisions (maintainer answers via AskUserQuestion). Date: 2026-12-20. Sweep ref: none.
- Maintainer answers, each the option named:
  1. Private character (license private): "Nothing, chat included". Every content part and the current chat are refused for a model; name and id stay listable and the character may be made the target by `app_open_character`. The admission predicate keeps the part in its signature, so a later ruling changes one branch.
  2. `app_open_character` on a character outside the read scope: "Ask before widening". E1 has no asker, so it refuses.
  3. `app_list` and `app_search`: "Names and ids of all" for listing. `app_list` shows the name and id of every listable character (not trashed, not a group, one holder of its id) whatever the scope; content stays scope-gated and search reads only in-scope admitted items.
- Consequence: the Hybrid Iris reads less of a private character than the current Iris sheet does (the sheet refuses only a private character's scripts). Parity at E3 is the maintainer's call; the admission branch is the one place to change.
- Related: `MC-13891`, `MC-13892`, `MC-6893`.

### MC-14102 — Iris v2 E1 (#2374), 2026-12-20: the app-data read family is one dark client with a two-phase admission point; the target fallback is removed

Kind: product ruling

- Tag: decisions (session design decisions inside MC-13891 and MC-13892; no new maintainer question). Date: 2026-12-20. Sweep ref: none.
- Source: plan4 and Gate 1 rounds 1-4 in the PR record; `Agents/stages/2374/STAGE_HANDOFF.md`.
- Decided:
  1. One internal client `internal:appdata` with six tools (`app_list`, `app_search`, `app_read`, `app_read_chat`, `app_read_settings`, `app_open_character`). It is not advertised: `getToolList()` returns nothing and no production code sets the `appData` flag; E3 sets it.
  2. Every candidate and every readable source comes from one admission point in two phases: metadata admission (character, not trashed, not a group, exactly one holder; scope for content) before any load, then content admission on the loaded source (private refuses every part; group re-checked). Text is composed, redacted and only then sliced, paged or searched, so a key cannot leak in pieces.
  3. A read names its character through the run's registered target or a granted scope, and the scope check is inside the handler. Grants are per run (`once`); `session` and `remembered` durations and the asker UI are a scope cut to #2375 (UI-2). Without an asker an out-of-scope read is refused.
  4. The target gains the kind `character-id` (set by opening a character); Iris tools treat it as no open character and refuse. A run whose loop has no registered target has no target: the fallback to the call's subject is removed.
  5. Results are a JSON envelope with a fixed data-not-instructions notice; pages are budgeted by serialized bytes below the 64 KiB result cap.
- Alternatives rejected: checking private and trash rules inside each tool (three Gate 1 rejects came from per-tool rules), cutting `app_search` (kept; a fallback cut if Gate 2 finds another search-specific defect), acquiring module stubs through the loader (installs into the live list and may ask a question).
- Related: `MC-13950`, `MC-13891`, `MC-13892`, `MC-13890`.

### MC-14103 — Iris v2 E1 (#2374), 2026-12-20: the grant durations session and remembered, the grant list and the asker are deferred to the UI-2 session of #2375

Kind: scope cut

- Tag: decisions (session design). Date: 2026-12-20. Sweep ref: none.
- Deferred: the `session` and `remembered` read-scope durations, the asker UI, the grant list and revoke, and the clears on restore and import. They need UI and a device-local persisted format (MC-350). Follow-up: #2375 (UI-2). E1 ships only the per-run `once` grant and an asker seam that no production code registers.
- Related: `MC-13891`, `MC-14060`.
