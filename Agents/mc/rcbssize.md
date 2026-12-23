### MC-15700 — RapidCBS (#2794), 2026-12-23: an opt-in experimental RapidCBS engine is wanted, with the JS parser as default and fallback

Kind: product ruling

- Tag: decisions (maintainer answer, 2026-12-23, recorded in the body of issue #2794 by the maintainer: "Maintainer decision 2026-12-23: opt-in experiment is wanted (Refs #2725)"; paraphrased into the sizing session's staging prompt by lane A). Date: 2026-12-23. Sweep ref: none.
- Decided: the fork builds an opt-in experimental CBS engine using RapidCBS (`@panpka/rapidcbs`, wasm) behind a setting that is off by default. The built-in JS parser stays the default engine and is the all-or-nothing fallback: any engine throw re-renders the whole template with the JS parser from the original state. The host does not depend on panpka/rapidcbs#40 (instance reuse after a failed render) being fixed; a fixed SDK must be a drop-in.
- Related: #2725 (evidence thread, stays open), `Agents/Findings-2026-12-23-rapidcbs-phone-timing.md`, `Agents/Findings-2026-12-23-rapidcbs-032-remeasure.md`.

### MC-15701 — RapidCBS (#2794), 2026-12-23: the engine covers both prompt builds and chat display

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23, to "which renders use the engine first?": "Prompt and display"; the recommended option was "Prompt builds only"). Date: 2026-12-23. Sweep ref: none.
- Decided: when the setting is on, the parses that build the prompt and the chat-display renders (including display-mode regex-script `<cbs>` parses) are eligible for the engine, behind one setting. "Display only" and "every caller" (all triggers, Lua and plugins) were not chosen. Staging the two groups as separate build tickets under the one setting is a design choice, not part of this ruling.
- Related: `MC-15700`, `MC-15702`.

### MC-15702 — RapidCBS (#2794), 2026-12-23: plugin (v3 API) and Lua parses always use the JS parser

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Always JS", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: parses made through the v3 plugin API and Lua scripts use the built-in JS parser whatever the setting, so upstream-compatible plugins see unchanged behaviour (MC-175). "Follow the setting" and "Not in this ticket, build later" were not chosen.
- Related: `MC-15701`, `MC-175`.

### MC-15703 — RapidCBS (#2794), 2026-12-23: the setting lives in Advanced > Experimental

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "In Experimental section", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: one checkbox, off by default, in the existing collapsed Experimental section of Advanced settings, which shows only when "Use experimental" is on; the label names the engine and says it is experimental. A standalone row and separate prompt/display switches were not chosen.
- Related: `MC-15700`.

### MC-15704 — RapidCBS (#2794), 2026-12-23: the setting travels in backups like irisEnabled

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Same as irisEnabled", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: the field is left out of `.bin` export silently (upstream has no such field; an import leaves it off), is carried by a full `.rtb` restore, and is not in the settings-only `.rtb` field list. No export-warning line. Carrying it in the settings-only `.rtb`, leaving it out of every backup, and naming it in the `.bin` warning were not chosen.
- Related: `MC-774`, `MC-175`, `MC-350`.

### MC-15705 — RapidCBS (#2794), 2026-12-23: the wasm memory budget stays at the SDK default of 64 MiB

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "64 MiB default", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: the engine runs with the SDK default allocation budget (64 MiB); a template that exceeds it falls back to the JS parser. 128 MiB and "64 then retry once at 128" were not chosen, because a large instance would stay resident on a 4 GB-class phone.
- Related: `MC-15700`, `MC-15706`.

### MC-15706 — RapidCBS (#2794), 2026-12-23: repeated fallbacks are bounded by an in-memory negative cache and a session circuit breaker

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Cache + session breaker", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: templates that fell back for a template-intrinsic reason are remembered in memory and go straight to the JS parser; after a small number of engine errors in a short window the engine is off for the rest of the session. Both are silent, nothing is saved, and both reset on restart or when the setting is toggled. The exact thresholds are a design choice (soft, MC-7895). "Negative cache only" and "no protection" were not chosen.
- Related: `MC-15700`, `MC-7895`.

### MC-15707 — RapidCBS (#2794), 2026-12-23: the RapidCBS licence notice goes in a new third-party notices file

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "New notices file", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: a new, unprotected third-party notices file names the package, version, licence (GPL-3.0-or-later) and source link, and the setting's help text links to it. `src/lib/Others/Legal.svelte` stays untouched (no authorization was given for it). "No in-app notice" was not chosen.
- Related: `MC-15700`.

### MC-15708 — RapidCBS (#2794), 2026-12-23: kill rules for the experiment

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, multi-select, 2026-12-23, to "when should the experiment be removed?": "Engine output differs" and "Upstream stalls/relicenses"). Date: 2026-12-23. Sweep ref: none.
- Decided: the experiment is removed (or the case routed to the JS parser) when an engine-attributed output difference or data bug is found that the routing list cannot cover; it is removed if RapidCBS is abandoned or relicensed incompatibly with GPL-3.0. "Phone memory regression" and "Unused for 6 months" were not chosen as kill rules; a memory finding from the device rows is reported to the maintainer, not an automatic removal.
- Related: `MC-15700`, `MC-15706`.

### MC-15709 — RapidCBS (#2794), 2026-12-23: CBS assembled during a render inside `#each` is routed to the JS parser by text rules

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Route to JS by rules", recommended; asked after the second substantive Gate 1 `[REJECT]` (finding N1) as the product simplification offer for the failing edge case). Date: 2026-12-23. Sweep ref: none.
- Decided: a `{{// ...}}` comment or a `{{date}}`/`{{time}}` with arguments that a template can assemble at render time and that `{{#each}}` re-renders (JSON `\u007b`/`\u007d` escapes, the char-code macros such as `u`/`unicodedecode`, a name token followed directly by `{{`, single braces glued into `{{`) never reaches the engine: text rules send such templates and host strings to the JS parser, including any `#each` string that holds an unpaired brace. Output stays equal to the JS parser; templates iterating JSON-object arrays lose the speed-up (performance only). Accepting the brace-glued case as a known limitation, sending every `#each` to JS, and accepting the engine's output for these cases were not chosen.
- Related: `MC-15700`, `MC-15708`.

### MC-15780 — RapidCBS (#2794), 2026-12-23: keep the Grayhall speed-up; dates always on JS, literal comments on JS, render-time-assembled comments are a known limitation

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Keep the speed-up", recommended; asked after the third consecutive substantive Gate 1 `[REJECT]` and the senior-advisor escalation, which found that the MC-15709 rules also send the Grayhall benchmark, the only large measured gain, to the JS parser). Date: 2026-12-23. Sweep ref: none.
- Decided: supersedes MC-15709 in its whole scope. Every `{{date}}`/`{{time}}`/`{{datetimeformat}}` evaluation renders on the JS parser (caught at evaluation time however the text was built; undated ones too, at a performance cost only). A `{{// ...}}` comment written as text in a template or in text the app hands to the engine renders on the JS parser. A comment that a template assembles while rendering stays visible as text, as upstream renders it: a recorded known limitation, exempt from kill rule 1 of MC-15708 for this case only. Grayhall-class templates that build macros at render time keep the engine. "Keep strict equality", "Not in this ticket, build later" and "Never" were not chosen.
- Accepted risk: residual risk: a card that builds a comment during the render shows the comment text (opt-in, off by default, Experimental section only). Invariant: no data-integrity or write-order effect; the stored-format, commit-order and fallback contracts are unchanged. Reopen triggers: an engine difference outside the recorded list, or a reported real card affected. Review trigger: RapidCBS gains a kept-tag hook or comment option (MC-15781), owned by whoever stages the SDK bump.
- Related: `MC-15709`, `MC-15708`, `MC-15700`, `MC-15781`.

### MC-15781 — RapidCBS (#2794), 2026-12-23: a kept-tag hook request for RapidCBS is drafted for the maintainer to post

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Yes, draft it for me", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: the design records a short draft request to panpka/rapidcbs (an optional callback for tags the engine keeps as written, or a render option to strip comments). The maintainer or lane A posts it; no session posts it. Nothing in the plan depends on the answer.
- Related: `MC-15780`.

### MC-15782 — RapidCBS (#2794), 2026-12-23: a chat-variable value derived from a render-time-assembled comment falls under the MC-15780 limitation

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Yes, same limitation", recommended). Date: 2026-12-23. Sweep ref: none.
- Decided: when a prompt render builds a comment at render time and writes a value computed from it to a chat variable (for example its length), the engine's written value is accepted under the MC-15780 known limitation; a written value that itself contains `{{//` still falls back to the JS parser. "Prompt renders with writes stay strict" was not chosen.
- Accepted risk: the affected value is the card's own chat variable; no effect on save format, commit order or other data. Reopen triggers as MC-15780.
- Related: `MC-15780`.

### MC-15783 — RapidCBS (#2794), 2026-12-23: a render-time-built date with a non-finite or out-of-range timestamp, consumed by another macro, falls under the MC-15780 limitation

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Same known limitation", recommended; asked because Gate 1 on plan v5 found engine difference D-5, which fired the MC-15780 reopen trigger "an engine difference outside the recorded list"). Date: 2026-12-23. Sweep ref: none.
- Decided: a `{{date}}`/`{{time}}`/`{{datetimeformat}}` whose timestamp is non-finite or larger in magnitude than about 8.64e18 makes no host callback; the engine keeps the tag where the JS parser prints `NaN`. Literal and app-supplied text with such a date goes to the JS parser, and a visible or written kept tag is caught by an output check and falls back. The remaining case, a template that builds such a date while rendering and passes it to another macro, is accepted under the MC-15780 known limitation. "Route every render-time-assembling template to JS" and "remove the experiment" were not chosen.
- Accepted risk: realism very low (needs an astronomically large or infinite timestamp built at render time); output and the card's own chat variables only; no save-format, commit-order or fallback effect. Reopen triggers as MC-15780.
- Related: `MC-15780`, `MC-15782`, `MC-15708`.
