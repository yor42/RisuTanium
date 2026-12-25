### MC-16720 — Ticket 2992, 2026-12-26: Hybrid replies stream while tools are offered, on OpenAI and Claude

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling for OpenAI's own service and Claude. Kind: scope cut for Google, Vertex, DeepSeek, OpenRouter and Custom: deferred, look again after the first two stages; follow-up: #3001.
- Source: `Agents/stages/2992/SIZING.md`. A Hybrid reply streams only when no tool is offered. The gain for early speech is limited to OpenAI models and to Claude with thinking off; the other routes would gain only text on screen while it is written.
- Alternatives rejected: all four stages now; not now, keep it as an issue; never.
- Related: `MC-16460`, `MC-16461`, `MC-16464`, `MC-16721`, `MC-14770`.

**What was decided (maintainer).** Build the shared part with OpenAI first (#2999), then Claude (#3000). Response streaming has to be on, as today, and no tool is removed.

### MC-16721 — Ticket 2992, 2026-12-26: the lost Claude tool call in the normal chat is its own ticket and comes first

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: probe 1 of the #2992 sizing. With Response streaming on, a Claude reply that calls a tool ends and the tool never runs.
- Alternatives rejected: fixing it inside the Claude stage; filing it with no date.
- Related: `MC-16720`.

**What was decided (maintainer).** Fix it in its own bug ticket (#2998) without waiting for the Hybrid work. The Claude stage (#3000) builds on it.
