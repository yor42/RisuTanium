### MC-16920 — Ticket 3024, 2026-12-26: a finished tool call stays after a Stop with Response streaming on too, for every provider

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: question 1 of the independent question check of the #3000 and #3024 plan. The streamed loops of OpenAI chat, Google and the Responses API add the remembered calls only after the whole tool round, so a Stop can lose them and sending again can run the tool again (found by reading the code). `MC-16751` decided this for streamed Claude only.
- Alternatives rejected: a later ticket; never.
- Related: `MC-16751`, `MC-16856`.

**What was decided (maintainer).** Include it in the #3024 PR. With "Remember tool usage" on, a finished call stays after a Stop with streaming on and off, for Claude, OpenAI chat, Google and the Responses API.

### MC-16921 — Ticket 3024, 2026-12-26: with streaming off, a Stop during the first tool call keeps the text

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: question Q2 of the #3024 plan. The issue says "after a tool ran" and does not say whether a running call, or an open approval card, counts.
- Alternatives rejected: keeping the text only once a call has finished, with the rest in a later ticket; never.
- Related: `MC-16751`, `MC-16856`.

**What was decided (maintainer).** The text written so far stays in both cases, as with streaming on. The unfinished call is not recorded as finished.

### MC-16922 — Ticket 3000, 2026-12-26: a Claude overload in a Hybrid reply is retried without the notice

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling for Hybrid. The normal chat keeps its notice.
- Source: question Q1 of the #3000 plan. With "Anti-Server Overload" on, "Overload detected, retrying..." replaces the text on screen and could be read aloud.
- Alternatives rejected: failing the reply and keeping its text; keeping the notice.
- Related: `MC-16464`, `MC-16720`.

**What was decided (maintainer).** Hybrid never shows the notice, also in chats without tools. An unfinished part disappears and is written again, and only the waiting line shows meanwhile. Reading aloud stops if the new text differs.
