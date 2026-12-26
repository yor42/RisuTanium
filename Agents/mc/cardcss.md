### MC-16710 — Ticket 2957, 2026-12-26: what a card loads from the web stays as in upstream; no block on @import or on other web content

- Tag: decision (maintainer answer via the ask tool, "Leave it like upstream (Recommended)", described there as "Never / not wanted"). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: `Agents/stages/2957/SIZING.md`.
- Alternatives rejected: a setting that blocks all web content of a card (off or on by default); asking once per card; not in this ticket, build later.
- Related: #2957, CHORE-555 (WEB-05), `MC-175`, `MC-908`, `MC-14460`.

**What was decided (maintainer).** Cards may keep loading stylesheets, images, backgrounds, fonts, video, audio and background music from other servers, as in upstream. Nothing is blocked and nothing asks. Existing cards look the same.

- Notes, not the maintainer's words:
  - The question said that such a server sees the reader's network address and can receive chat text that a card puts into an image address, and that a block on `@import` alone would protect very little.
  - The question also said that nothing in the app blocks this. That leaves out Hide All Images, which stops most image kinds but not stylesheets, fonts, video, audio or music, and the release Android app's refusal of plain `http://` addresses.
  - Measured after the answer: chat text can also travel in the address of a stylesheet, a font or a video, and Hide All Images does not stop those (table in the sizing document).
