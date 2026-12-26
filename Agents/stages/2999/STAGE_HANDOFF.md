# #2999 stage handoff: Hybrid streaming with tools, stage 1 (shared part and OpenAI), 2026-12-26

## State

- PR #3017, branch `claude/hybstream`, closes #2999. Gate 1 (`GATE1.md`) and Gate 2 (`GATE2.md`) gave `[EDITORIAL]`, nothing blocking.
- Gate 2 read 4ea42e400, and CI passed on that commit.
- 445432a26 then merged main e83f831b7. #2998 (PR #3010) had changed `readStream` too; this ticket's copy of the wait after a Stop was kept. A second short review of that merge gave `[EDITORIAL]`, no code change (`GATE2-MERGE.md`). Later commits change only files under `Agents/`.
- The Note 9 row passed on 4ea42e400, before the merge: `PHONE.md`.

## Decisions

- Maintainer: MC-16760 to MC-16766 in `Agents/mc/hybstream.md`. MC-16767 to MC-16769 are unused.
- Mechanism and tests: `PLAN.md`, with the points of `GATE1.md` built in.

## What later stages use

- `STREAMS_WITH_TOOLS` in `turnScope.ts` lists the routes that stream with tools. A pin, an own endpoint or "Simplified tool usage" keeps the reply waiting.
- Stop: abort the signal, then `cancel()` the reply's stream. `cancel()` settles once the running call has recorded its step, never waits for the tool and never rejects. The reply waits at most 1 second for it.
- `liveRunStream` on the request: each chunk extends the text before it, also across tool rounds. A server error in the stream and a refused request after a tool fail the reply and keep its text.
- `TOOL_ROUND_KEY` marks the chunks of a running tool round. The line below the reply reads it.

## Changed files

- Request: `openAI/requests.ts`, `openAI/chatStreamTransform.ts`, `request.ts`, `finishReason.ts`.
- Hybrid: `turnScope.ts`, `utilityConversation.svelte.ts`, `runActivity.ts`.
- Screens: `ReplyLine.svelte` (new), `UtilityScreen`, `QuickChatCompact`, `SideChatLayer`, `SideChatNovel`.
- Three help texts in all 8 locales, and tests.

## Not proven

- The form of a real error inside an OpenAI stream, and that OpenAI accepts `{}` where the model sent empty arguments. No request went to a real provider.

## Instructions

1. #3000 (Claude) and #3001 (other services) have a comment with what a route must provide.
2. #3005 holds the error handling of the normal chat and of scheduled replies.

## Leftovers

- #3005 only. The known limitations are in the body of PR #3017.
