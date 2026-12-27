### MC-16990 — Ticket 3001, 2026-12-27: early speech also starts in Google and Vertex chats that offer tools

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-27. Sweep ref: none.
- Kind: product ruling.
- Source: question Q1 of the #3001 stage 3 plan, checked by an independent question check. Google and Vertex are on the early-speech list already, so it follows once their replies stream with tools. The gain is small, because Google replies normally begin with thoughts.
- Alternatives rejected: not in this ticket, build later; never.
- Related: `MC-16460`, `MC-16464`, `MC-16720`, `MC-16760`.

**What was decided (maintainer).** Include it in this PR. The conditions are those of chats without tools: a reply without thoughts is read while it is written, and reading stops with the known notice if a thought arrives after text that was already read.

### MC-16991 — Ticket 3001, 2026-12-27: a Google reply that says nothing more after a tool counts as finished

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-27. Sweep ref: none.
- Kind: product ruling.
- Source: plan revision r1 of #3001 stage 3. With streaming the automatic second try of an empty answer is gone, and the plan would have marked such a reply as failed.
- Alternatives rejected: failed, with "Got empty response" below the text.
- Related: `MC-16762`, `MC-16720`.

**What was decided (maintainer).** In a streamed Hybrid reply, when there is already text and Google reports a normal end, the reply counts as finished, without an alert, and the workspace rules that run after a reply still run. If the whole reply has no text at all, it counts as failed. A reply that Google blocks or breaks off always counts as failed and shows Google's reason.

### MC-16992 — Ticket 3001, 2026-12-27: a Google reply that is cut off in its text stays finished

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-27. Sweep ref: none.
- Kind: product ruling.
- Source: open question Q2 of plan revision r2 of #3001 stage 3. The question behind MC-16991 said that a blocked or broken-off reply "always" counts as failed, which was meant for an empty answer only. This entry gives that sentence its limit.
- Alternatives rejected: failed with Google's reason, in this PR; the same later, with a follow-up issue.
- Related: `MC-16991`, `MC-16880`.

**What was decided (maintainer).** Keep it as today: a Hybrid reply with text that Google cuts off, for example for safety reasons, counts as finished and no reason is shown, with streaming on or off. Only an empty last answer counts as failed under MC-16991. A server error in the middle of a reply is separate: it fails the reply and keeps its text.
