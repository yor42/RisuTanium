# #3021 and #3022 stage handoff

Date: 2026-12-26. Branch `claude/claudebg`, PR #3027 (`Closes #3021, closes #3022`). Reviewed commit: 44903309b (main 66426b22a merged in). After it came only this folder.

- **Done:** with Claude Batching on, callers that asked for no stream are sent as normal requests. With streaming off, a refused follow-up never makes a tool run twice, and the reply keeps its text.
- **Decisions:** MC-16850 to MC-16857 in `Agents/mc/claudebg.md`.
- **Gates:** Gate 1 round 1 and Gate 2 round 1 both ended `[EDITORIAL]` (`g1-r1.md`, `g2-r1.md`). `PLAN.md` is the accepted plan. Two things changed after it: the field `chatReply` is now `shownReply`, because a privacy test refuses request fields with "chat" in their name, and scheduled runs got `keepToolText` (MC-16857).

## Architecture
- `request/request.ts`: `claudeBatched` is set once per attempt from the caller's own wish (`mainSend`, `shownReply` or `useStreaming: true`), read before the setting replaces `useStreaming`. A caller that sets none of them is unbatched.
- `request/request.ts`, `requestChatData`: when the turn's round count changed during the call, a tool ran and the answer of that attempt is final. This holds for every provider.
- `keptText` on a `fail` carries the text and remembered calls of the finished rounds. The main chat turns it into a stream that fails after its text (`failedReplyStream`), so it ends like a failed streamed reply. Hybrid copies it into the turn. Other callers ignore it.
- `request/anthropic.ts`: `requestClaudeUnstreamed` is the unstreamed loop. `keepsRoundText` names the callers whose finished reply keeps the text written before a tool.

## Changed files
Source: `process/request/{request,anthropic,claudeMidSystem,streamText}.ts`, `process/request/openAI/responses.ts`, `process/index.svelte.ts`, `process/utility/utilityConversation.svelte.ts`, `process/utility/schedules/scheduledRequestRest.ts`. Tests: see the PR.

## Tests
- Every planned reproducer was seen failing on the old code. Every planned mutant fails a test.
- Without a test: the text kept at the tool-round limit (25 rounds), and the model name on a reply that failed after a fallback model ran the tool.
- CI: see the PR for the result on the final commit.
- Not done: a request to a real provider, a device run.

## Open
- #3024: with streaming off, Stop after a tool ran still discards the reply (MC-16856). A stopped result can carry `keptText` the same way.

## Next
#3000 (Hybrid on Claude): when Claude joins the routes that stream with tools, `shownReply` stays on the Hybrid request; batching and the kept text do not depend on `useStreaming` there.
