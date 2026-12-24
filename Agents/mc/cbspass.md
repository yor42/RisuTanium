Block MC-16110..16119. Raised in #2868 (port of upstream `76eb848d8`, multi-pass CBS in the regex-script step). Asked through AskUserQuestion on 2026-12-24.

### MC-16110 — The regex-script step shows an engine limit error on screen and never saves it (#2868)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Show on screen, never save", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: when RapidCBS returns `ERROR: Allocation limit reached` or `ERROR: Call stack limit reached` in place of the whole text, chat display still shows the sentence (MC-15958). For typed input, AI replies, Continue and prompt text, the regex-script step keeps the text as it was before the failed parse, with its raw tags.
- Rejected: keeping the text on screen too; showing and saving the sentence, as upstream does.
- Related: `MC-15958`, `MC-16021`.

### MC-16111 — A first parse over the size limit stands, then CBS stops (#2868)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Keep it as today, then stop", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: the first parse of a regex-script call is kept at any size, as today and upstream. If it goes over the call's growth limit (about 8.4 million added characters), no further CBS pass runs in that call. A later pass over the limit is discarded and the text before it is kept. A stop is logged to the console only.
- Rejected: discarding an oversized first parse and keeping the raw tags.
- Related: `MC-16020`, `MC-16021`.

### MC-16112 — The whole-chat variable parse never saves an engine limit error (#2868)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Include in this PR"). Date: 2026-12-24. Sweep ref: none.
- Decided: the parse that runs over every message of the chat on each send and after each finished reply (`index.svelte.ts:expandChatVariables`) keeps a stored message as it is when the engine returns an ERROR sentence in its place. The guard is part of #2868. Upstream has no such guard.
- Rejected: a follow-up ticket; leaving the step as upstream has it.
- Related: `MC-16110`, `MC-15958`.

### MC-16113 — The prompt parses and the whole-chat parse get the same protection in this PR (#2868)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Include in this PR"; "Not in this ticket, build later" was recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: #2868 also adds a guard at the two parses that run over each message while the prompt is built, before the regex-script step, so an engine ERROR sentence does not reach the model in place of a message; and a size limit on the whole-chat parse (`index.svelte.ts:expandChatVariables`), so a self-referencing variable cannot keep growing a stored message. Upstream has neither.
- Rejected: a follow-up issue for both; leaving both as upstream has them.
- Related: `MC-16110`, `MC-16111`, `MC-16112`.

### MC-16114 — A reply too large for the legacy engine is kept, not lost (#2868)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Keep the reply", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: on the legacy CBS engine, when a text's tags expand past the size a string can hold (about 500 million characters) and the parser throws, the regex-script step keeps the text with its raw tags, so the reply is saved. Accepted with it: later sends in that chat fail with `Invalid string length` until that message is edited or deleted.
- Rejected: failing the reply, as today and upstream.
- Related: `MC-16110`.

### MC-16115 — A message whose parse is refused changes no chat variable (#2868)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Undo the changes", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: when the whole-chat parse (`index.svelte.ts:expandChatVariables`) refuses a message's result, for an engine ERROR sentence or for the size limit, the chat variables go back to what they were before that message was parsed, whichever parser rendered it. Its `setvar` and `addvar` take no effect until the message or card is fixed. The same undo applies when the parse of a message throws (derived by the ticket session from this ruling).
- Rejected: letting the writes repeat on every send and reply.
- Related: `MC-15958`, `MC-16112`, `MC-16113`.

### MC-16116 — The two prompt parses use the stored-message size limit (#2868)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Include in this PR", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: the two parses that run over each message while the prompt is built pass the raw message on when its result would grow past 8,388,608 characters and still holds tags, the same rule as for stored messages. Without it, a self-referencing variable runs the legacy engine out of memory one send earlier than before #2868.
- Rejected: a follow-up issue; accepting it as a limit of the legacy engine.
- Related: `MC-16113`, `MC-16021`.

### MC-16117 — Where #2868 sets its size limits

Kind: product ruling

- Tag: decisions (plan value under MC-16021, "the bound is set by the port's plan", and MC-16113; recorded by the ticket session). Date: 2026-12-24. Sweep ref: none.
- Decided: both limits are 8,388,608 characters. In the regex-script step it counts the characters CBS adds over one whole call. For stored messages and the two prompt parses it is the length of the result, and applies only when the text grew and still holds `{{`, so a large result without tags is kept.
- Related: `MC-16021`, `MC-16111`, `MC-16113`, `MC-16116`.

### MC-16118 — The size limit also covers the first parse of prompt text (#2868)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Limit applies to prompt text", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: in a regex-script call that builds the prompt (one that carries a `promptView`), the first parse is dropped like any later one when it goes over the call's growth limit, so the model gets the text before it. Amends MC-16111, which keeps applying to typed input, replies and display.
- Rejected: skipping CBS in the step only for a message the parse before it already refused.
- Related: `MC-16111`, `MC-16116`, `MC-16117`.

### MC-16119 — The stored-message size rule also covers `@@inject` and every prompt pass of the regex-script step (#2868)

Kind: product ruling

- Tag: decisions (the `@@inject` part: maintainer answer via AskUserQuestion, 2026-12-24: "Yes, skip the write", recommended; the prompt part: derived by the ticket session from MC-16116 and MC-16118). Date: 2026-12-24. Sweep ref: none.
- Decided: `@@inject` does not write a text over a stored message when it is an engine ERROR sentence, or is over 8,388,608 characters, longer than the stored message and still holds `{{`. Without this, a display script grew a stored message on every render. The same rule applies to every pass of a prompt call. Without that, the text sent to the model doubled (12.6 instead of 6.3 million characters). With neither half, an `@@inject` script grew the stored message by 6.3 million characters per send.
- Accepted with it: in a message that is already that large and holds tags, an `@@inject` script's own edit is not saved either.
- Rejected: blocking only the ERROR sentence at `@@inject`.
- Not covered, by MC-16111: a Continue and the display keep the first parse at any size.
- Related: `MC-16111`, `MC-16113`, `MC-16116`, `MC-16117`, `MC-16118`.
