# #3001 stage 4 handoff: DeepSeek, OpenRouter, Custom, and #3072, 2026-12-27

## State
- Branch `claude/hybopen`, one PR, closes #3001 and #3072. All routes of #3001 are built.
- Gate 1: `[EDITORIAL]` (`GATE1.md`). `CHECKLIST.md` wins over `PLAN.md`. Gate 2: see `GATE2.md`.

## Decisions (`Agents/mc/hybopen.md`)
- MC-17150: early speech on DeepSeek's own service, on the documentation alone.
- MC-17151: a server that reports no usage gets an estimate for every request; nothing new is sent.
- MC-17152: a refused follow-up fails the reply, keeps the text and shows the server's message.
- MC-17153: the blank lines are fixed for Google too.
- MC-17154: a Custom server that can't stream with tools fails; the ways back are "Simplified tool usage" on, or Response streaming off for all chats.
- MC-17155 to MC-17159 are unused.

## Architecture
- `chatStreamTransform.ts`: `io.received.round` holds what the server sent (text, thoughts by field, `reasoning_details`, calls with their extras). It is outside the emitted chunk, so the plugin hook and recorded replies are unchanged. A call without `index` is told apart by its id.
- `openAI/requests.ts`: `wrapToolStream` builds the assistant message from `received.round`, not from the displayed text. Server messages of a refused follow-up show on OpenAI's own host and whenever tools were offered.
- `usageCapture.ts`: the trail of a live attempt. A rough count that waits for nothing serves the token limit during the loop; the tokenizer counts every request once the reply has settled, and only that reaches the ledger. Reported usage always wins.
- `turnScope.ts`: `streamsWithTools` goes by model id, because Custom and OpenRouter share the provider value `AsIs`. A pinned Custom preset is judged by the format of its connection.
- `toolLoop.ts`: `joinParts` skips empty parts; used by both unstreamed paths and `keepRound`.

## Not proven
No real provider and no device was used. The seven release-check rows are in the PR text and in `PLAN.md`; row 4 also covers Gemini 2.5 (`CHECKLIST.md` item 5).

## Leftovers
None filed. The known limits are in the PR text.
