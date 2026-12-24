### MC-15950 — RapidCBS port (#2842), 2026-12-24: the default engine renders every eligible parse, chat-aware

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24, to "which parses should use the engine?": "All, chat-aware", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: upstream's RapidCBS engine (546b2471e, `panpka` mode) is the default CBS engine for every parse upstream's eligibility admits (no `functions`, `var` or `callStack`), plus the fork's string and non-identity checks; Lua and plugin v3 parses included. The host resolves the owner and chat exactly as the JS parser does (`subject`, `promptView`), buffers variable writes per render, reads them back, and commits them only after a successful render, in insertion order, through `setChatVar(key, value, subject)`, so the owning chat is marked for save. Nothing commits on a JS fallback or a budget error. A `promptView` parse whose template would read messages the JS parser hides, or an unsent greeting, refuses and renders with the JS parser. A parse that starts while an engine render runs discards that render, which then renders with the JS parser once. "Display only" and "exactly as upstream" were not chosen.
- Related: `MC-15954`, `MC-15955`, `MC-15956`.

### MC-15951 — RapidCBS port (#2842), 2026-12-24: a failure guard sits in front of the default engine

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Include in this PR", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: the fork's in-memory negative cache and session breaker are reused in front of the ported engine. A failing text renders with the JS parser, silently; after repeated engine errors the engine stays off for the rest of the session. The engine instance is never dropped in production, and a trip never changes `useLegacyCBS`. "Build later" and "never" were not chosen.
- Related: `MC-15958`, `MC-15706`.

### MC-15952 — RapidCBS port (#2842), 2026-12-24: the default engine runs with the SDK's own memory budget

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Upstream default", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: no `budget` is passed, as upstream does, so results match upstream. A heavy card can briefly hold more memory on the phone (about 129 MiB measured on the Note 9). Supersedes MC-15705 (64 MiB) for the default engine; "keep 64 MiB" was not chosen.
- Related: `MC-15705`.

### MC-15953 — RapidCBS port (#2842), 2026-12-24: `useLegacyCBS` travels in every backup

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24, to "should the switch be in the settings-only .rtb?": "Yes, carry it", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: `useLegacyCBS` (upstream's key, default false) is exported in `.bin` and never left out, travels in the full `.rtb`, and is in the settings-only `.rtb` (`SETTINGS_FIELDS`, boolean rule). The fork-only `rapidCbsEngine` keeps its rules: left out of `.bin`, carried by an old full `.rtb`, which still loads.
- Related: `MC-15704`, `MC-223`, `MC-774`.

### MC-15954 — RapidCBS port (#2842), 2026-12-24: Lua and plugin v3 parses use the default engine

Kind: product ruling

- Tag: decisions (derived from the maintainer's parity ruling of 2026-12-24 recorded in issue #2842 and from MC-15950; recorded by the ticket session). Date: 2026-12-24. Sweep ref: none.
- Decided: Lua and plugin v3 CBS parses follow upstream and are engine-eligible. Supersedes MC-15702.
- Related: `MC-15702`, `MC-15950`.

### MC-15955 — RapidCBS port (#2842), 2026-12-24: engine output follows upstream where it differs from the fork's JS parser

Kind: product ruling

- Tag: decisions (derived from the maintainer's parity ruling of 2026-12-24, issue #2842: cards render like upstream). Date: 2026-12-24. Sweep ref: none.
- Decided: where upstream's engine renders differently from the fork's JS parser, the engine's result stands; the legacy path (`useLegacyCBS`, and every JS fallback) keeps the fork's behaviour. Effects on installed users' cards: (1) a `setvar` in an unselected `#if`/`#when` arm no longer runs (the fix); (2) date macros take millisecond timestamps, so a card passing seconds gets 1970 dates where MC-9110 gave correct ones; (3) `{{// ...}}` comments stay as text instead of being removed (MC-9480); (4) a built no-argument `getglobalvar` renders `null` instead of `{{getglobalvar}}`, also inside stored values; (5) `setvar` then a bare `setvar` of an absent key leaves it absent; (6) date and locale formatting use the device defaults; (7) runaway templates show upstream's ERROR strings (MC-15958); (8) Lua and v3 parses use the engine (MC-15954); (9) model and metadata keys follow upstream's host. One host value follows the fork's JS parser instead of upstream's host: `{{char}}` with no resolvable owner renders empty, as the JS `char` macro does, where upstream's host leaves it unresolved. The JS parser's depth limit of 20 no longer applies to outer engine renders; the engine's own depth budget does.
- Related: `MC-9110`, `MC-9480`, `MC-15950`.

### MC-15956 — RapidCBS port (#2842), 2026-12-24: the opt-in engine rulings are superseded; the licence notice ruling continues

Kind: product ruling

- Tag: decisions (maintainer ruling 2026-12-24 in issue #2842: "Parity release ... supersedes MC-15700/15702/15704 opt-in"). Date: 2026-12-24. Sweep ref: none.
- Decided: MC-15700 (opt-in, off by default), MC-15702 (v3 and Lua always JS) and MC-15704 (the opt-in setting's backup rules) are superseded by the parity ruling; MC-15705 is superseded for the default engine by MC-15952. MC-15707 continues: the new "Use legacy CBS parser" setting's help text links the third-party notices file, which now describes RapidCBS as the default engine; `Legal.svelte` stays untouched.
- Related: `MC-15700`, `MC-15702`, `MC-15704`, `MC-15705`, `MC-15707`.

### MC-15957 — RapidCBS port (#2842), 2026-12-24: the fork's opt-in engine tree is suspended, not deleted

Kind: scope cut

- Tag: decisions (Gate 1 decision on the ticket's open choice, 2026-12-24, accepted by the ticket session). Date: 2026-12-24. Sweep ref: none.
- Decided: in this ticket the opt-in tree's live entries (the boot sync, the Experimental row and its `useExperimental` hook, the shell row) are removed; `src/ts/parser/rcbs/*` and its tests stay dormant, and a structural test fails if any of it becomes live again or if the SDK instance can be dropped outside the test reset. Deferred: deleting the dormant tree and the dispatcher seam; follow-up issue #2857. Not a ruling against deletion.
- Related: `MC-15950`.

### MC-15958 — RapidCBS port (#2842), 2026-12-24: budget errors show upstream's ERROR strings

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Show upstream's ERROR", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: an engine depth or allocation budget error shows `ERROR: Call stack limit reached` or `ERROR: Allocation limit reached` as upstream does, discards the render's writes, and is remembered in the negative cache per text, owner and flags until it is evicted or the app restarts; it does not count toward the breaker. Other engine failures render silently with the JS parser. "Fall back to JS" was not chosen.
- Related: `MC-15951`.

### MC-15959 — RapidCBS port (#2842), 2026-12-24: device checks of the default engine are deferred to #2816

Kind: scope cut

- Tag: decisions (plan scope, ticket session). Date: 2026-12-24. Sweep ref: none.
- Decided: cold-start cost of the wasm now loaded at boot (about 483 KB fetched and compiled before the home screen), the Grayhall-class speed-up and refusal churn on the Note 9 are not measured in this ticket. Deferred to #2816 (S6), which gains these rows.
- Related: `MC-15950`.
