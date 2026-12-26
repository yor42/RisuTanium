### MC-16750 — Ticket 2998, 2026-12-26: a refused follow-up after a Claude tool ran fails the reply and keeps its text

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: question 1 of the #2998 plan. Unstreamed Claude fails and its whole request may be repeated; streamed OpenAI and Google show a general alert and count the reply as finished.
- Alternatives rejected: alert and count the reply as finished, as OpenAI and Google do.
- Related: `MC-16721`, `MC-3557`.

**What was decided (maintainer).** With Response streaming on, only the follow-up request is retried, never the tools. When it stays refused, the reply fails, the text so far stays, and the alert shows the server's own message. Output triggers and voice do not run.

### MC-16751 — Ticket 2998, 2026-12-26: a finished tool call is stored in the streamed Claude reply at once

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling for streamed Claude replies. OpenAI and Google were not asked about.
- Source: the independent question check of the #2998 plan. The streamed OpenAI loop stores the call only once the follow-up is accepted, so a Stop loses it.
- Alternatives rejected: storing it only when Claude goes on.
- Related: `MC-16750`.

**What was decided (maintainer).** With "Remember tool usage" on, each call is written into the reply as soon as its tool ends, so it is still there after a Stop. A call still running at Stop is not stored.

### MC-16752 — Ticket 2998, 2026-12-26: a stream that fails before any text leaves no empty message, and streamed errors follow the setting

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: the independent question check of the #2998 plan. A stream that fails before any text leaves an empty character message, and its error always opens as a dialog, even with the setting that shows errors in the chat. This holds for every provider.
- Alternatives rejected: a later ticket (recommended); keeping today's behaviour.
- Related: `MC-16750`.

**What was decided (maintainer).** Include it in the #2998 PR: the empty message is removed, and streamed errors follow the setting, for every provider.

### MC-16753 — Ticket 2998, 2026-12-26: tools work with Claude Batching, each round as its own batch

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: question 3 of the #2998 plan. With Batching on, tools are offered but a tool call in the result is dropped (found by reading the code).
- Alternatives rejected: a later ticket (recommended); sending requests that offer tools without batching, at the normal price; never.
- Related: `MC-16721`.

**What was decided (maintainer).** Include it in the #2998 PR. Each tool round becomes its own batch at the lower price, and each may take minutes to 24 hours with the app open. It needs its own rules for Stop and usage.
