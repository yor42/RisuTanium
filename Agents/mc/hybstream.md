### MC-16760 — Ticket 2999, 2026-12-26: with "Simplified tool usage" on, Hybrid replies with tools keep waiting

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: `Agents/stages/2992/SIZING.md` section 6. The setting leaves out the text written before a tool call; a streamed reply would show that text, perhaps read it aloud, and then remove it.
- Alternatives rejected: streaming and keeping the text; streaming and then removing it.
- Related: `MC-16720`, `MC-16464`.

**What was decided (maintainer).** While the setting is on, a Hybrid reply in a chat that offers tools appears only when it is finished, as today, and early speech does not start. With the setting off it streams.

### MC-16761 — Ticket 2999, 2026-12-26: a server error inside a streamed OpenAI-style reply fails the reply in Hybrid only

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling for Hybrid. Kind: scope cut for the normal chat: deferred, build after #2998; follow-up: #3005.
- Source: probe 4 of the #2992 sizing. The error is ignored and the half reply looks finished. The normal chat uses the same reader.
- Alternatives rejected: both in this ticket; never in the normal chat.
- Related: `MC-16720`, `MC-16752`, `MC-3557`.

**What was decided (maintainer).** A Hybrid reply is marked failed and keeps its text. The normal chat stays as it is until the follow-up.

### MC-16762 — Ticket 2999, 2026-12-26: a refused follow-up after a tool ran fails the streamed Hybrid reply on OpenAI

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling for streamed Hybrid replies on OpenAI's own service. The normal chat on OpenAI stays as it is.
- Source: today a general alert is shown and the reply counts as finished.
- Alternatives rejected: finished with an alert, as today.
- Related: `MC-16750`, `MC-16720`.

**What was decided (maintainer).** After the retries the reply is marked failed, keeps its text and shows the server's own message. Tools are not run again.

### MC-16763 — Ticket 2999, 2026-12-26: a streaming Hybrid reply shows a line while a tool is used

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: question 1 of the independent question check of the #2999 plan. The "waiting" line goes away once text is on screen, so a reply looks frozen while a tool runs.
- Alternatives rejected: a later ticket (recommended); never, because the Stop button is enough.
- Related: `MC-16720`.

**What was decided (maintainer).** The line is part of the #2999 PR and appears below the text of the reply while a tool is used.

### MC-16764 — Ticket 2999, 2026-12-26: a server error inside a streamed scheduled reply is left for later

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: scope cut. Deferred: a scheduled reply that breaks off with a server error counts as failed; follow-up: #3005.
- Source: question 2 of the independent question check of the #2999 plan.
- Alternatives rejected: in the #2999 PR; never.
- Related: `MC-16761`.

**What was decided (maintainer).** Scheduled replies keep today's behaviour in #2999.

### MC-16765 — Ticket 2999, 2026-12-26: the streamed normal chat also runs tool calls with empty arguments

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling for every service that uses the shared OpenAI-style stream loop.
- Source: question 4 of the independent question check of the #2999 plan. With Response streaming on, such a call is skipped and left without an answer; with it off, it runs.
- Alternatives rejected: Hybrid only, with the normal chat later; never in the normal chat.
- Related: `MC-16720`, `MC-16761`.

**What was decided (maintainer).** A call without arguments is run and answered in Hybrid and in the normal chat.

### MC-16766 — Ticket 2999, 2026-12-26: when OpenAI refuses streaming, the Hybrid reply fails with OpenAI's message

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: question 3 of the independent question check of the #2999 plan. That some accounts or models are refused streaming is from memory and was not checked.
- Alternatives rejected: sending the request once more without streaming.
- Related: `MC-16720`.

**What was decided (maintainer).** There is no second attempt without streaming. Turning Response streaming off restores today's behaviour.
