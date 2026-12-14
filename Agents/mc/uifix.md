### MC-11810 — #2036: the classic persona tile names the selected persona from the live name field, 2026-12-14

- Tag: session decision, Tier 1. Date: 2026-12-14. Related: #2036, #1839, `Agents/Findings-2026-12-14-devphone2.md` (P1).

**Decision.** In `PersonaSettings.svelte` the name field edits `DBState.db.username`, which reaches `personas[selected].name` only on `saveUserPersona()`. The tile's aria-label read the stored name, so after a rename it kept the old text (for a new persona, "New Persona"). The selected tile now reads `DBState.db.username`; other tiles keep the stored name. No stored shape changes. Regression reproducer: `PersonaSettings.names.svelte.test.ts` (fails on the pre-fix base, passes after).

### MC-11811 — #2037: failed-reply toasts stay until dismissed; kept as designed, 2026-12-14

- Tag: maintainer decision (asked with AskUserQuestion, "Keep behaviour, close #2037"). Date: 2026-12-14. Related: #2037, `Agents/Findings-2026-12-14-devphone2b.md` (P4).

**Decision.** Error and warning toasts are untimed and sticky, at most 2 at once (`toastHost.svelte.ts`, `stickyCap`). The close buttons are 44 px click buttons; no touch defect found in source, so the missed dismissal by coordinate tap is not treated as a bug. No code change; #2037 is closed by hand as intended behaviour.
