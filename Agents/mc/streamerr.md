### MC-16880 — Ticket 3005, 2026-12-26: a recovered chat reply that broke off with a server error comes back as interrupted, with the failed note

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling. It amends MC-3557 and MC-3563 Q4 for recovered replies: such a reply no longer counts as arrived normally.
- Source: `Agents/stages/3005/SIZING.md`. The recorded reply is replayed as a finished one, so the half reply looks finished.
- Alternatives rejected: the text as a normal message with the note; as today.
- Related: `MC-3560`, `MC-16752`, `MC-16761`.

**What was decided (maintainer).** The received text comes back marked as interrupted, and the existing "Reply failed" note with the character's name appears once. No output triggers and no voice run. Without any text, only the note appears. This is what a recovered reply with a broken connection already gets.

### MC-16881 — Ticket 3005, 2026-12-26: a scheduled reply that breaks off with a server error fails and its text is dropped

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: `Agents/stages/3005/SIZING.md`; the deferred part of MC-16764.
- Alternatives rejected: keeping the half reply in the conversation as a failed reply; trying again after text had arrived.
- Related: `MC-16764`, `MC-14040`.

**What was decided (maintainer).** The run counts as failed and is reported as such, and nothing is added to the conversation, as after a broken connection. A run in the open app tries again only when no text had arrived. A run that Android did while the app was closed follows the same rule when the app opens; its "reply ready" notification has been shown by then.

### MC-16882 — Ticket 3005, 2026-12-26: the Responses API is part of the ticket

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: `Agents/stages/3005/SIZING.md`. Its own stream reader replaces the received text with the raw JSON of the error, and the reply counts as finished.
- Alternatives rejected: a later ticket; never.
- Related: `MC-3563`, `MC-16761`.

**What was decided (maintainer).** The Responses API gets the same behaviour in this ticket, live, after a restart and in scheduled runs.

**Reading (derived, from the answers given together).** Live, the reply fails, shows the server's message and keeps its text. After a restart it follows MC-16880 (the note, not the server's message). In a scheduled run it follows MC-16881 (reported as failed, no text kept).

### MC-16883 — Ticket 3005, 2026-12-26: recovered Claude replies follow the same rules

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-26. Sweep ref: none.
- Kind: product ruling.
- Source: `Agents/stages/3005/SIZING.md`. After a restart, and after an Android scheduled run, the error is written into the text of the reply.
- Alternatives rejected: a later ticket; never.
- Related: `MC-3563`, `MC-16750`, `MC-16880`, `MC-16881`.

**What was decided (maintainer).** MC-16880 and MC-16881 also apply to Claude replies, so an error never comes back as reply text.
