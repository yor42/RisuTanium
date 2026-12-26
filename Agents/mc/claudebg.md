### MC-16850 — Ticket 3021, 2026-12-26: with Claude Batching on, background tasks are sent without batching

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: lane A's session (AskUserQuestion, 2026-12-26), when it offered #3021. Option chosen: "Without batching (Recommended)".
- Alternatives rejected: waiting for the batch; building it later.
- Related: `MC-16753`.

**What was decided (maintainer).** "These tasks go out as normal requests at the normal price and answer at once. Chat replies still use batching." The tasks are translation, summaries and the other callers that asked for no stream. A chat reply keeps batching also when Response streaming is off.

### MC-16851 — Ticket 3022, 2026-12-26: a refused follow-up fails the unstreamed Claude reply too, and its text stays

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: question 1 of the #3022 sizing. `MC-16750` decided this for Response streaming on only.
- Alternatives rejected: showing only the error and storing no reply, as before.
- Related: `MC-16750`.

**What was decided (maintainer).** With Response streaming off, the chat behaves as with streaming on: the text Claude wrote before the tool and the remembered tool call are kept as the reply, the server's message is shown as an error, and output triggers and voice do not run.

### MC-16852 — Ticket 3022, 2026-12-26: once a tool has run, the whole request is never repeated, for the OpenAI Responses API too

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: question 2 of the #3022 sizing. The unstreamed Responses API returned the refused follow-up as an ordinary failure, so the whole request was sent again (found by reading the code).
- Alternatives rejected: a later ticket; leaving the Responses API as it is.
- Related: `MC-16750`, `MC-16851`.

**What was decided (maintainer).** Include it in the #3022 PR, as one rule in the shared retry code: once a tool has run, the whole request is never repeated and no fallback model takes over. The reply fails with the server's message.

### MC-16853 — Ticket 3022, 2026-12-26: banned characters or a blank reply do not repeat a request whose tool has run

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: question 3 of the #3022 sizing. Both settings repeat the whole request for every provider with streaming off, also after a tool ran (found by reading the code).
- Alternatives rejected: a later ticket; repeating the request although a tool may run again.
- Related: `MC-16852`.

**What was decided (maintainer).** When a tool already ran in that reply, a reply with banned characters, or a blank one, is accepted as it is. Replies without tools behave as before.

### MC-16854 — Ticket 3022, 2026-12-26: a Claude chat reply without streaming keeps the text written before a tool

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: open item 1 of the #3022 plan. The unstreamed success stored only the text after the last tool; streamed Claude, OpenAI and Google keep the earlier text.
- Alternatives rejected: a later ticket; showing only the final answer.
- Related: `MC-16851`.

**What was decided (maintainer).** Include it in the #3022 PR. Chat replies keep the text, as with streaming on. Translations, summaries and other background tasks still return only the final answer.

### MC-16855 — Ticket 3022, 2026-12-26: a refused follow-up on the Responses API keeps the text too

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: open item 2 of the #3022 plan. `MC-16852` did not say what happens to the text.
- Alternatives rejected: a later ticket; showing only the error.
- Related: `MC-16851`, `MC-16852`.

**What was decided (maintainer).** Include it in the #3022 PR. With streaming off, the text and the remembered tool call stay, the server's message is the error, and output triggers and voice do not run, as for Claude.

### MC-16856 — Ticket 3022, 2026-12-26: Stop with streaming off still discards the reply for now

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: scope cut. Deferred part: with streaming off, a Stop after a tool ran keeps the text and the finished calls, for every provider. Follow-up issue: #3024.
- Source: the independent question check of the #3022 plan.
- Alternatives rejected: including it in the #3022 PR, which would wait for PR #3017; never.
- Related: `MC-16751`, `MC-16851`.

**What was decided (maintainer).** Not in this ticket, build later.

### MC-16857 — Ticket 3022, 2026-12-26: a scheduled run's reply keeps the text written before a tool

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: the maintainer question of Gate 1. `MC-16854` keeps the text in chat replies and not for background tasks; a scheduled run's reply lands in its Utility conversation.
- Alternatives rejected: only the final answer, as before; a later ticket.
- Related: `MC-16850`, `MC-16854`.

**What was decided (maintainer).** Keep the text, in the #3022 PR: the reply in the conversation shows everything Claude wrote, like a chat reply. The run still goes out without batching, because it asks for no stream.
