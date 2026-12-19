# MC entries from schedui (scheduled runs UI, #2318)

Block MC-13670..MC-13679 (lane A). Lane A folds these into Maintainer-Context. Sizing: `Agents/stages/2318/SIZING.md`; design note and plan: `Agents/stages/2318/`.

**Source.** The maintainer's answers through AskUserQuestion in the #2318 session on 2026-12-19. The chosen option label is quoted verbatim. Each entry is tagged **maintainer ruling**.

### MC-13670 — The run switch ships locked; durable outcome reports (L2) are a separate engine ticket, 2026-12-19

**Maintainer ruling.** Asked how the switch ships, given that the B-1b handoff requires durable outcome reports (leftover L2, including the CAS `ackReport` port op) no later than the switch writer (L5) and that #2318 excludes engine changes, the maintainer chose "Switch locked, L2 separate (Recommended)". #2318 builds every screen including the switch, but the switch stays disabled with a not-yet-available note, and nothing writes `runs.on`. Durable reports and enabling the switch go to a separate engine ticket. Records reading: B-1b leftover L1 (device rows DV-1..DV-6) needs runs that can fire, so it moves with that ticket.

### MC-13671 — Scheduled runs share the Reminders page, renamed "Reminders and scheduled runs", 2026-12-19

**Maintainer ruling.** Asked where the scheduled-runs list lives in Settings, the maintainer chose "Same page, renamed (Recommended)". The existing Reminders page and its navigation label become "Reminders and scheduled runs" (the name MC-13400 gave the shared list) in `en.ts` and the 7 locales, and the page gains a Scheduled runs section with the switch, the caps editor and the run list.

### MC-13672 — A run is created from the Utility screen and uses the conversation's preset, 2026-12-19

**Maintainer ruling.** Asked where a run is created and which preset it uses, the maintainer chose "Utility screen, its preset (Recommended)". A Schedule button beside "Remind me" on a saved Utility conversation opens the set-time card. The run uses the conversation's current preset, shown on the card with no picker. Settings handles edit, pause and delete; it has no create action.

### MC-13673 — The caps editor shows all five caps and refuses out-of-range values, 2026-12-19

**Maintainer ruling.** Asked how the caps editor behaves, the maintainer chose "All five, reject out of range (Recommended)". All five caps are shown with their allowed ranges. Saving refuses an out-of-range value with a message rather than clamping it. Invalid stored values show the defaults with a note (MC-13524), and a Reset to defaults action is included.

### MC-13674 — Run now and Done (by you) stay out of #2318, 2026-12-19

**Maintainer ruling.** Asked whether B-1b leftover L7 is in #2318, the maintainer chose "Leave out, new ticket (Recommended)". #2318 stays UI only. L7 is a follow-up for lane A to file, alongside the L2 engine work.

### MC-13675 — An unreadable day counter gets a banner only, 2026-12-19

**Maintainer ruling.** Asked what Settings does when the state file's day counter is unreadable (MC-13524: every run refuses and the counter is kept), the maintainer chose "Banner only (Recommended)". A banner says runs are paused because today's count can't be read. There is no reset action, and nothing is overwritten (MC-350).

### MC-13676 — A Node server state file is a follow-up; Node's goal is its own always-on agents, 2026-12-19

**Maintainer ruling** (typed answer, not an offered option). Asked how the scheduled-runs section appears on the Node server and in a plain browser, where the state file is Tauri only (MC-13206), the maintainer wrote: "file state file on node as follow up. final goal is node getting their own always on agents." A state file on the Node server is a follow-up ticket, and its direction is Node hosting its own always-on agents. Confirmed in a follow-up message ("read only is fine until always on ships"): until Node's always-on work ships, #2318 shows the list read-only off the app, with a reason line, and no Schedule button.

### MC-13677 — Editing a run reuses the set-time card, and saving re-arms it, 2026-12-19

**Maintainer ruling.** Asked how an edit that changes the confirmation hash is confirmed, the maintainer chose "Edit in the set-time card (Recommended)". Edit reopens the same card, and saving it is the new confirmation: it re-arms the run as a new one would.

### MC-13678 — Hybrid conversations get Schedule; every stored run counts toward the run limit, 2026-12-19

**Maintainer rulings** (two answers, recorded together because the block had two IDs left).
- Asked whether Hybrid-mode saved conversations get the Schedule button, the maintainer chose "Yes, like Remind me (Recommended)": Schedule shows on saved Utility and Hybrid conversations.
- Asked which stored runs count toward `maxSchedules` at creation (B-1b leftover L6), the maintainer chose "Every stored run (Recommended)": readable, paused and newer-version `run` entries all count. Reminders don't count.

### MC-13679 — Restore notices stay as they are; a run row shows only the last outcome's state and time, 2026-12-19

**Maintainer rulings** (two answers, recorded together).
- Asked how the restore notices (`binImportConsent.clearedNotImported` and the four `.rtb` clear-failure texts, 2280 PLAN R5 and E7) stay exact once runs exist, the maintainer chose "Keep notices, 'Turn on again' (Recommended)". The five notices are unchanged. The run's needs-confirmation action is labelled "Turn on again", matching the reminders, so "turn them on again in Settings" stays exact.
- Asked how detailed a run row's last outcome is, the maintainer chose "State and time only (Recommended)". Reason wording for the runner's codes ships with the L2 outcome ticket (MC-13670).

**Session decisions under MC-13672** (no new ruling). A new run stores the conversation's `record.preset` id, or the bound assistant's preset when the conversation is bound. Edit and Turn on again refresh `run.presetId` to the conversation's current preset. A stored `caps` that is not an object is kept: Save and Reset refuse, and the editor shows the defaults with a note (MC-350).
