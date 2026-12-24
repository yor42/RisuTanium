# fmjump (#2897) decisions

Block MC-16230..16239, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-16230 — A redraw by a card button keeps the scroll position, not the tapped button's place on screen, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2897. Offered "Keep scroll position (Recommended)", "Not now, build later" and "Hold the button in this ticket", the maintainer chose the first, as the final rule with no follow-up: the chat stays at the same distance from its top. When the new page has more or less text above the tapped button, the button moves on screen by that difference. The question gave the measured example: 575 px down with 10 more paragraphs above, 403 px up with 7 fewer.

### MC-16231 — Classic screen, a card button that rewrites its message's text still sends the chat to its end: not in this ticket, build later, 2026-12-25
Kind: scope cut
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2897. Offered "Not in this ticket, later (Recommended)", "Never / not wanted" and "Fix it in this ticket", the maintainer chose the first. Deferred part: keeping the reader's position when the classic screen replaces a whole message because its text changed. v0.1.4 ships without it. Follow-up: #2905.
