# MC entries from b1a (scheduled runs B-1a, #2301)

Block MC-13520..MC-13529 (lane A). Lane A folds these into Maintainer-Context. Sizing: `Agents/stages/2301/SIZING.md`; plan: `Agents/stages/2301/PLAN.md`.

**Source.** The maintainer's answers through AskUserQuestion in the #2301 session on 2026-12-19. The chosen option label is quoted verbatim. Each entry is tagged **maintainer ruling**.

### MC-13520 — B-1a ships the engine only; the scheduled-runs surface moves to B-1b, 2026-12-19

**Maintainer ruling.** Asked whether B-1a ships the user-facing surface that `Agents/stages/2193/DESIGN.md` B9 placed in it (the default-off "Scheduled runs" switch, the caps editor, the set-time confirmation card, the Settings list and locales) or only the engine named by `Agents/stages/2194/PLAN.md` section 10 row 3 and issue #2301, the maintainer chose "Engine only (Recommended)". B-1a ships the `run` rule, `requestTargetIdentity`, the ledger, day and caps data, the ledger owner, the claim port with its state-file implementation, the in-flight set and the `release()` conversion. It stays dormant and adds no `en.ts` keys. The switch, caps editor, card, Settings list and creation of a `run` schedule leave B-1a; MC-13521 says where they go.

### MC-13521 — The scheduled-runs UI is a follow-up designed with the frontend-design skill, 2026-12-19

**Maintainer ruling** (stated in the #2301 session, not an AskUserQuestion answer): "we have separate frontend design skill. so I think UI work could go into follow up with designer using that skill to create UI." The scheduled-runs surface that MC-13520 takes out of B-1a (switch, caps editor, set-time card, Settings list, creation of a `run` schedule, locales) goes to a follow-up whose UI the designer creates using the frontend-design skill; project theme tokens still apply. Records reading: the B-1a PR lists this follow-up as a leftover for lane A to file and order; whether it joins B-1b or is its own ticket is lane A's routing, not decided here.
### MC-13522 — The scheduled-runs switch is `runs: {on: true}` in the device state file, 2026-12-19

**Maintainer ruling.** Asked how the scheduled-runs on/off member (the kill switch every claim checks) is persisted, the maintainer chose "runs: {on: true} (Recommended)": a top-level member of `consent/schedule-state.json`, never in a backup. Absent or any other value reads off, so everything stays dormant until the UI follow-up (MC-13521) writes it. Claims check it inside the locked step.

### MC-13523 — Weekly repeat days are integers 0-6 with 0 = Sunday, 2026-12-19

**Maintainer ruling** (persisted format shared with reminders, R-1a #2314). Asked how weekly schedules store their days, the maintainer chose "Integers 0-6, 0 = Sunday (Recommended)": the JavaScript `Date.getDay()` numbering, in a distinct, non-empty array. Any other shape reads as made by a newer version (inert, Delete only).

### MC-13524 — Malformed caps read defaults; a malformed day counter refuses claims and is kept, 2026-12-19

**Maintainer ruling.** Asked what claims do when the device-local caps or day data is malformed, the maintainer chose "Defaults for caps, refuse on bad day (Recommended)": a missing or invalid cap reads the built-in default and values are clamped to range; a malformed day counter refuses every claim (`day-unreadable`) and is kept untouched (MC-350) until a later build or the UI's banner handles it.