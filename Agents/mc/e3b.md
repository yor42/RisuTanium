### MC-15210 — Iris v2 E3b (#2641), 2026-12-22: E3b ships a minimal suggestion-card list with the Open chip; UI-1 keeps the visual design

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Minimal UI here", recommended). Date: 2026-12-22. Sweep ref: none.
- Decided only to bound #2641: this PR renders a minimal card list on the Hybrid turn (a `live` card reuses the E4 proposal card with its tick; every other read state is one line with its actions), the Open chip, and advertises `app_open_character` with the propose tools, so a model is never told a card was shown that the user cannot see or apply. The issue body and design section 7 item 9 disagreed; this resolves it for this ticket.
- Deferred: the side chat, VN theme and visual design of the cards stay in UI-1 (#2647), which may restyle or replace this list.
- Related: `MC-14711`, `MC-14368`, `MC-14717`.
