### MC-17150 — Ticket 3001, 2026-12-27: early speech reads DeepSeek replies while they are written, on the documentation

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-27. Sweep ref: none.
- Kind: product ruling. It ends the scope cut of MC-16461.
- Source: sizing of #3001 stage 4 and the check carried over from #2936. DeepSeek's documentation lists `reasoning_content` as its own field of a streamed delta. No real reply was checked.
- Alternatives rejected: not yet, a real reply first; never.
- Related: `MC-16460`, `MC-16461`, `MC-16464`.

**What was decided (maintainer).** DeepSeek's own service joins the early-speech list. A `<think>` mark inside the text also stops reading. That thoughts sent as unmarked text would be read aloud is accepted. The check with a real reply stays on the release list.

### MC-17151 — Ticket 3001, 2026-12-27: a streamed reply estimates every request whose server reports no usage

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-27. Sweep ref: none.
- Kind: product ruling.
- Source: sizing of #3001 stage 4. Some Custom servers report used tokens only without streaming, and the estimate covered the first prompt and the visible text only.
- Alternatives rejected: sending the "include usage" field to Custom servers; leaving it as it is.
- Related: `MC-16720`.

**What was decided (maintainer).** The app estimates each request of such a reply itself, tool rounds included, so that the token limit asks at about the right time. Nothing new is sent to the server, and the number stays an estimate.

### MC-17152 — Ticket 3001, 2026-12-27: a refused follow-up after a tool fails the streamed Hybrid reply on DeepSeek, OpenRouter and Custom too

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-27. Sweep ref: none.
- Kind: product ruling. It extends MC-16762 to these routes.
- Source: sizing of #3001 stage 4.
- Alternatives rejected: finished, with the general alert, as today.
- Related: `MC-16762`.

**What was decided (maintainer).** After the retries the reply is marked failed, keeps its text and shows the server's message. Tools are not run again.

### MC-17153 — Ticket 3072, 2026-12-27: the blank lines are fixed for Google too

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-27. Sweep ref: none.
- Kind: product ruling.
- Source: `google.ts` joins empty parts of a reply that is not streamed in the same way as the OpenAI-style path of #3072.
- Alternatives rejected: a later ticket; never.
- Related: none.

**What was decided (maintainer).** The same PR corrects both. Only the blank lines for empty parts go away; text and saved replies stay as they are.

### MC-17154 — Ticket 3001, 2026-12-27: a Custom server that cannot stream with tools fails, and the way back is named

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-27. Sweep ref: none.
- Kind: product ruling.
- Source: question Q1 of the #3001 stage 4 plan, corrected by an independent question check. llama.cpp refused streaming with tools until May 2025.
- Alternatives rejected: a second try without streaming; a switch with a warning; Custom servers in a later ticket.
- Related: `MC-16760`, `MC-17152`.

**What was decided (maintainer).** Custom servers stream with tools like the other routes. A reply that such a server refuses fails and shows what the server sent. The way back is "Simplified tool usage" on, or Response streaming off for all chats; the release note names both.
