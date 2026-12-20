### MC-13950 — Iris v2 E0 (#2374), 2026-12-20: the propose/apply core is bound to a target ref held by the run; Apply keeps the open-and-sole rule

- Tag: decisions (session design decisions inside the maintainer rulings; no new maintainer question was needed). Date: 2026-12-20. Sweep ref: none.
- Source: ticket session for stage E0 of the Iris v2 tracker #2377; `Agents/stages/2377/SIZING.md` (row E0, S6, section 10); plan and Gate 1 and Gate 2 reports named in `Agents/stages/2374/STAGE_HANDOFF.md`.
- Alternatives rejected: a new `target` field on every card (hand-built proposals in existing tests have none, and freezing a card shape before the persisted-card ruling MC-13890 Q16 would commit a format early); Apply writing a character that is not the open one (Studio History writes only the selected character); folding E0 into E3.
- Related: `MC-13890`, `MC-13892`, `MC-6893`, `MC-350`.

**What was decided (session, within MC-13890).**
1. Every Iris tool resolves the run's target through one helper and never reads the call context's subject itself. A target registered on the run's tool loop is authoritative, including "no target" (reads and proposes nothing); only a loop with no registration falls back to the call's subject, as before.
2. The cross-character refusal (an `id` that names anything but the target) is one shared predicate used at every call site; refusal texts and order are unchanged.
3. The card's target is read from the chaId recorded on the card at proposal time. Apply compares that recorded target, not the character that happens to be open, and still requires it to be the open, non-group, not cold-stored, sole holder of its id, because Studio History writes only the selected character.
4. E0 changes no behaviour, no persisted format and no copy. What happens in a Hybrid run whose target is not the open character is a question for E3/E5 (recommended: refuse with an "open it to apply" result and the MC-13892 Open chip).
