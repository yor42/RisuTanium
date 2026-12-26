STATUS: PLAN READY

## Summary
- **#3000 (stage A):** one more row in the route list, plus rules in `claudeRounds.ts` for Hybrid: mark tool rounds, and retry an overload without the notice. Three help texts change.
- **#3024, streaming off (stage B):** each provider's whole-reply loop notes its text and finished calls in a small object of the request. A Stop turns that note into `keptText`. No provider return path changes.
- **#3024, streaming on (stage B, new, MC-16920):** OpenAI chat, Google and Responses send the text plus the calls remembered so far right after each finished call. Finished replies stay byte for byte as today.
- MC-16920, MC-16921 and MC-16922 are settled behaviour. No product question is open.
- **Changed from the draft:** the overload text leaves the screen at once and the waiting line shows; with "Simplified tool usage" on, the text of the round being stopped stays too; the streamed loops are new.
- Stage A touches no #3005 file and stands alone. `google.ts` goes in B1. `openAI/requests.ts`, `openAI/responses.ts` and `process/index.svelte.ts` wait for #3005 (B2).
- No critical contract, stored format or request body changes. Every reproducer is DESIGNED, NOT DEMONSTRATED. No test was run.

## Requirements and scope
**#3000**
- Hybrid replies on Claude's own service (provider Anthropic, format Anthropic) stream when tools are offered and Response streaming is on (MC-16720).
- A pin, an own endpoint or "Simplified tool usage" keeps the reply waiting (MC-16760).
- "Using tools" shows below the text (MC-16763). No tool is removed.
- An overload is retried without the notice in every Hybrid reply on Claude, also without tools. The unfinished part disappears, only the waiting line shows, and reading aloud stops if the new text differs (MC-16922). The normal chat keeps its notice.

**#3024**
- Streaming off: a Stop keeps the text written so far and the finished calls. This also holds while the first tool is still running or its approval card is open (MC-16921). It builds the part that MC-16856 (scope cut) deferred.
- Streaming on: OpenAI chat, Google and Responses keep each finished call after a Stop (MC-16920). Streamed Claude already does (MC-16751).
- Calls are remembered only with "Remember tool usage" on. A call still running at Stop is never remembered.
- A Stop before the model has asked for a tool is unchanged.

**Not in scope**
- Google, Vertex, DeepSeek, OpenRouter and Custom streaming in Hybrid (#3001).
- The Responses API in Hybrid: `UTILITY_FORMATS` does not admit it.
- Text kept at the tool-round limit for unstreamed OpenAI, Google and Responses.
- Server errors in the streamed normal chat (#3005).

## Approach and stages

| Stage | Content | Waits for #3005 |
|---|---|---|
| A | #3000 | no |
| B1 | shared part, unstreamed Claude, all of Google (both modes), Hybrid's stopped turn | no |
| B2 | OpenAI chat and Responses (both modes), the chat's reply branch | yes |

Order: A, B1, merge main with #3005, B2, in one PR.

### Stage A: #3000

**`utility/turnScope.ts`**
- Add `{ provider: LLMProvider.Anthropic, format: LLMFormat.Anthropic }` to `STREAMS_WITH_TOOLS`. `streamsWithTools` stays as it is.
- Invariant: Bedrock, the legacy format, a pin and an own endpoint stay out.

**`request/claudeRounds.ts`, only when `arg.liveRunStream`**
1. A local `marked` flag. While it is set, `emit` adds `[TOOL_ROUND_KEY]: '1'` to the chunk.
2. After `beginToolRound` says `go`, and before the blank line joins the prefix: set `marked`, then emit the text already shown (`prefix + read.text`). A chunk then leaves before the first tool starts, and a Stop leaves `A`, not `A` plus a blank line.
3. `report` clears `marked` only when the round's text is not empty. Reads without text (`message_start`, `ping`) keep the line.
4. On an overload: set `marked` and emit `prefix` at once, instead of the notice. The retry, its count and the wait stay.
   - The unfinished part leaves the screen before the wait, not after it.
   - The mark is needed from round 2 on: below text, `replyLineOf` shows the waiting line only for a marked chunk. Without text it always waits.
   - `partial` keeps its value until the retry opens, so a refused retry still fails with the text that was shown, as today.

Without `liveRunStream` every chunk stays as today, notice included. Update the first invariant in the comment of `claudeRoundStream` and the comment on `liveRunStream` in `request.ts`.

**Why this covers chats without tools:** the Hybrid send always sets `liveRunStream`, and all streamed Claude replies run through this loop.

**Early speech:** no edit. The segmenter ignores a snapshot that only gets shorter. `earlyRead` ends the reading when text already heard differs.

**Batching:** batched Claude uses the same loop, so its "Using tools" line comes with items 1 to 3.

**Thinking:** no change. Early speech stops at the first thought (MC-16460).

**`src/lang/*`.** Three texts name OpenAI as the only service. English:
- `levelStreamingHelp`: "this works only with OpenAI models" becomes "this works only with OpenAI and Anthropic models".
- `builtinToolsHelp`, `helpStreaming`: "except with OpenAI models used directly" becomes "except with OpenAI and Anthropic models used directly".

The translator writes the 7 others in the same PR.

**Own Note 9 row for Claude? No** (reasoned, not measured). Both routes use the same `fetchNative` and the page-side delivery that `Agents/stages/2999/PHONE.md` proved while hidden. Claude waits 1 s before it repeats a refused request and reads a refused body with `Response.text()`; in a frozen page both may wait. The normal chat has had this since #2998. Known limitation. Stage B changes no transport and needs no row.

**Does A stand alone? Yes, checked again.**
- Its files (`turnScope.ts`, `claudeRounds.ts`, a comment in `request.ts`, `src/lang`) are not on #3005's list. `claudeRounds.ts` imports only types from `anthropicStreamRead.ts`.
- It uses nothing from B. A stopped streamed Hybrid reply already keeps its text in `readStream`.
- MC-16920 and MC-16921 do not touch it: Hybrid sends no `rememberToolUsage`.
- Its tests share no file with B's new test file.

### Stage B, streaming off

**Mechanism.** `keptRounds: { text: string, closed: string }` travels on the request argument by reference.
- `text` is what a Stop keeps now.
- `closed` is what the next round is joined to.

| Alternative | Why not |
|---|---|
| Return `keptText` through every gate and recursion level | About ten return points. An aborted `fetchNative` throws through all of Google's levels |
| Store it on `toolLoop` | A nested model call shares the outer turn's loop and would write into the outer reply |

**"Simplified tool usage" and MC-16921.** The ruling keeps "the text written so far", "as with streaming on". The success of OpenAI, Google and Responses leaves a round's text out with this setting, so reusing the success form would still drop the reply during the first tool. Rule: `text` always has the current round's text; `closed` leaves it out. A round's text therefore goes away once a later round begins, as on screen today. Claude does not read the setting.

**B1**

`request/toolLoop.ts`
- `keepRound(arg, roundText, leavesOut)`: called once, after the round is charged and before its first tool. It writes the note and returns a function that takes the round's joined marks and writes it again. Parts are joined with one blank line; empty parts are skipped. No-op without a note.
- `stoppedResult(kept)`: `{ type: 'fail', result: 'Aborted', endsTurn: true, keptText }`, or null when the text is blank after `trim()`.

`request/request.ts`
- New optional field `keptRounds`. Comment: set only by the request code, one per call, never handed to a plugin.
- `requestChatDataMain` creates the note, or empties the one it was given.
  - After `settleUsage`: on an aborted signal with a non-stream result and a non-blank note, return `stoppedResult`. The usage ledger has then seen the original result.
  - In the catch: the same, after `settleUsageFailure`. A blank note rethrows as today.
- `requestChatData` creates one note per call and passes it in the spread. The three Stop exits after the attempt began (the catch, the check after the await, the after-request plugin hook) return the kept text, escaped with `arg.escape`, and the model that ran. A blank note gives today's bare result. Earlier Stop exits stay: no tool can have run there.
- Extend the `keptText` comment: a stopped reply may carry it too.

`request/anthropic.ts`, `requestClaudeUnstreamed`
- Write the note wherever `kept` changes. Claude's own join stays.
- Pass `stopped: () => runAborted(arg)` to `answerToolTurn`, as the streamed loop does. A stopped call is then not remembered.
- Correct the comment "a Stop keeps none".

`request/google.ts`, unstreamed `requestGoogle`
- Call `keepRound` when the round starts; write after each remembered call.
- Remember a call only if `!runAborted(arg)` once `callTool` has returned.
- Compute the round's text once, before the tools, and reuse it for the success. `processTextResponse` changes its input when a JSON extraction applies, so a second call would extract twice.

`utility/utilityConversation.svelte.ts`, `settleTurn`
- Copy `keptText` into the turn before the aborted check. The state stays `stopped`.

**B2**
- `openAI/requests.ts`, `requestHTTPOpenAI`: `keepRound` at the start, a write after each remembered call, `!runAborted(arg)` on the remember condition. About 5 lines.
- `openAI/responses.ts`, `appendResponsesToolOutputs`: `!runAborted(arg)` on the remember condition, and an optional callback that gets the joined marks after each remembered call. It is called after the call's output is pushed, outside the `try`, so a throw in it is not taken for a failed tool. `requestHTTPResponsesAPI` passes the writer of `keepRound`. The return value is unchanged. About 8 lines.
- `process/index.svelte.ts`, reply part: take one constant before the `keptText` conversion, true when the signal is aborted and the result is a `fail` with `keptText`. It skips the early `return false`, and it lets `streamAborted` start false. About 3 lines.

`failedReplyStream` then works unchanged. The branch reads its one chunk and writes it. The next read fails while the signal is aborted, so the existing catch treats it as a Stop. `interrupted` is cleared, and `return false` comes before the error, the output trigger, the voice and the alert. Continue uses the same branch.

### Stage B, streaming on (MC-16920)

**What each streamed loop loses today** (normal chat, "Remember tool usage" on, text `A`, calls 1 and 2)

| Stop | On screen now | OpenAI chat `wrapToolStream` | Google `wrapToolStream` | Responses `wrapResponsesToolStream` | Claude |
|---|---|---|---|---|---|
| Call 1 running | `A` | nothing lost | nothing lost | nothing lost | nothing lost |
| Call 1 done, call 2 running | `A` | loses m1 | loses m1 | loses m1 | keeps m1 |
| All calls done, waiting for the follow-up | `A`; Responses `A`, m1, m2 | loses m1, m2 | loses m1, m2 | keeps both | keeps both |

OpenAI and Google join the marks to their prefix only after the follow-up is accepted. Responses does it after the last call.

**When the chunk must leave.** Before the Stop. On abort, `abortReader` in the chat calls `snapshots.cancel()`: it drops the pending snapshot and cancels the reader, so a chunk sent later reaches nobody. A mark must therefore leave as soon as its call has ended and been encoded, before the next tool starts. It then reaches the chat in microtasks, ahead of the next tap.

**The chunk.** The text the round will end with, holding the marks so far: earlier prefix, this round's text, a blank line, the marks. It uses each loop's own join, so in a round with one call it is the prefix chunk of today, sent earlier. One difference: it keeps the round's text with "Simplified tool usage" on. That text is on screen at that moment, and a Stop keeps it today.

| Loop | Smallest edit |
|---|---|
| OpenAI chat | After the mark is pushed, and unless `cancelled`: enqueue `prefix + (content ? content + '\n\n' : '') + marks`, with `TOOL_ROUND_KEY` when `marked`. The existing `cancelled` return after `callTool` keeps a stopped call out. About 4 lines |
| Google | After the mark is pushed: enqueue `prefix`, the thoughts block, the content and the marks, joined as the existing prefix join does. Add `!runAborted(arg)` to the remember condition: this stream has no `cancel()`, so the loop does not notice its reader is gone. About 6 lines |
| Responses | Pass the new callback to `appendResponsesToolOutputs`: enqueue the prefix, `lastValue["0"]` and the marks, joined with blank lines. About 4 lines |

The final prefix and its chunk stay in place and unchanged, so finished replies do not change, with "Simplified tool usage" on or off.

**Hybrid on OpenAI (`liveRunStream`).** Hybrid sends no `rememberToolUsage`, so no new chunk leaves. The edit still holds the contract if both are set, as existing test T31 does: the chunk extends the text before it, is a prefix of the next one and carries the mark.

**The chat needs no edit for this.** Its loop already stores the newest snapshot it took. Streamed Claude has used this path since #2998.

**Two consequences to name in the PR body**
- A refused follow-up in the streamed normal chat on OpenAI and Google still shows its alert, but the reply now keeps the finished calls. Streaming off already does this.
- If the reply is deleted while Google or Responses runs its tools, the loop ends at the next remembered call instead of running the rest.

### What a Stop stores
`m1` is a remembered call. Without "Remember tool usage" the marks are absent.

| Moment of the Stop | Streaming off, all four | Streaming on, all four |
|---|---|---|
| Before the model asked for a tool | nothing, as today | the text so far, as today |
| First call running, or its approval card open | `A` | `A`, as today |
| Call 1 done, call 2 running | `A`, m1 | `A`, m1 |
| Waiting for a follow-up or a retry | every finished round | every finished round |
| "Simplified tool usage" on (not Claude) | earlier rounds: marks only; current round: text and marks | the same; Responses drops the current text while it waits, as today |
| No text, marks off | nothing, no empty message | as today |

| Place, streaming off | How it ends |
|---|---|
| Normal chat, new reply | reply stored; no `interrupted`, alert, output trigger or voice |
| Normal chat, Continue | the text follows the old text |
| Hybrid and Utility | turn `stopped` with the text; steps stored as today; no marks |
| Translation, summaries, triggers, sub-tasks, scheduled runs | unchanged: they ignore `keptText` |

**Joins, streaming off.** Claude puts nothing between a round and the next text; the others put one blank line. This equals their success text when a round has text and marks. A success without marks, or without text, has extra blank lines there; the kept text does not copy them. Claude with a JSON extraction keeps the text a refused follow-up keeps today.

Services that use the same loops (Mistral, NanoGPT, DeepSeek, OpenRouter, Ollama Cloud, Custom) get the rules without extra code.

## Expected files
- **A:** `utility/turnScope.ts`, `request/claudeRounds.ts`, `request/request.ts` (comment), `src/lang/` (8 files).
- **B1:** `request/toolLoop.ts`, `request/request.ts`, `request/anthropic.ts`, `request/google.ts`, `utility/utilityConversation.svelte.ts`.
- **B2:** `request/openAI/requests.ts`, `request/openAI/responses.ts`, `process/index.svelte.ts`.
- **New test:** `src/ts/process/tests/requestStopAfterTool.svelte.test.ts` (both modes). B1 adds the Claude and Google rows, B2 the OpenAI and Responses rows.
- **Extended tests:** `turnScope`, `hybridToolStream`, `pureToolsRun` (`utility/tests`); `claudeToolStream`, `claudeBatchTools` (`request`); `openAIToolStream`, `sendChatInlineError` (`process/tests`).

Existing tests that must change (all in stage A):

| Test | Change |
|---|---|
| `turnScope.test.ts`, "exactly one provider and format pair" | two pairs |
| `hybridSend.svelte.test.ts`, "guard: a Claude model does not" | now true; keep a guard with a Google model |
| `requestScopeCheck.ts`, `OPENAI_MODELS` | add the Claude model those suites use; rename the set and its comment |
| `hybridToolStream`, T4 host guard | allowed host per provider: `api.openai.com` or `api.anthropic.com` |

Expected to stay green unedited:
- `toolLoopBound`: its Stop rows use `toMatchObject`, and it sets no `rememberToolUsage`;
- T10 of `claudeToolUnstreamed`;
- T31 of `openAIToolStream`, with and without the option: the new chunk equals the next prefix chunk, and the test skips repeats;
- T10, T31 and T53 of `claudeToolStream`, which run without `liveRunStream`;
- `geminiToolLoopThoughts`, which reads the last chunk.

Report any other failure before editing it.

## Invariants and compatibility
- A tool runs at most once per call the model made. Nothing here sends a request or starts a tool.
- With `liveRunStream`, each chunk extends the text before it. The one exception is an overload after text was shown (MC-16922).
- A mark is sent only after its call has ended, and before the next call starts.
- A call that had not returned at Stop is never remembered, in all loops.
- A finished reply, streamed or not, has the same text as before. Request bodies, retries, key rotation and fallbacks are unchanged.
- `keptText` on a Stop is never blank and exists only after a charged round.
- The note belongs to one `requestChatData` or `requestChatDataMain` call. Nested calls have their own.
- The stored reply has the shape a stopped streamed reply already has. No format, commit-order, dirty-tracking or migration change (MC-175, MC-223, MC-350).
- No restriction is proposed, so MC-12904 has nothing to state. MC-16760's conditions apply to one more route.

## Acceptance scenarios
- **A1.** Hybrid, Claude, tools offered, streaming on: text shows while the tool runs, and the finished reply holds the text before and after it.
- **A2.** Stop while a tool runs: the reply is stored as stopped with its text and the stopped step.
- **A3.** "Using tools", then "Waiting for a reply", then no line at the next text. Also with batching.
- **A4.** An overload in Hybrid shows no notice, with or without tools: the unfinished part goes at once, only the waiting line shows, and the reply is written again. The normal chat still shows the notice.
- **A5.** A pin, an own endpoint or "Simplified tool usage" keeps the reply waiting. All allowed models call the provider's own host.
- **B1.** Streaming off, per provider: a Stop during the second call keeps the text and the first call only.
- **B2.** Streaming off, per provider: a Stop during a later follow-up keeps all finished rounds, once and in order.
- **B3.** A Stop before a tool round, or with nothing written, stores nothing new.
- **B4.** The normal chat ends as a streamed Stop does, also for Continue.
- **B5.** Hybrid keeps the text in the stopped turn.
- **B6.** Success texts and background callers are unchanged.
- **B7.** Streaming off, per provider: a Stop while the first tool runs or its card is open keeps the text without a mark, also with "Simplified tool usage" on.
- **B8.** Streaming on, per provider: a Stop during the second call, or while waiting for the follow-up, keeps the text and every finished call.
- **B9.** Streaming on: finished replies are unchanged, "Simplified tool usage" included, and Hybrid's chunks on OpenAI keep their contract.

## Required tests
Pre-fix base for every reproducer: `bb13deed0`, or main after #3005 for OpenAI, Responses and `index.svelte.ts` rows. RR = regression reproducer (DESIGNED, NOT DEMONSTRATED). CG = compatibility guard (may pass before and after).

Fixtures:
- Claude streams follow the event order in `claudeToolStream.test.ts`. Whole replies use the full objects in `requestAfterTool.svelte.test.ts`; add a Google answer with `candidates`, `content.parts` and `usageMetadata`.
- OpenAI streams use the chunk builders of `openAIToolStream` (id and name first, arguments in pieces, finish reason, usage, `[DONE]`). Google streams use the shape in `geminiToolLoopThoughts`. Responses streams send `response.output_text.delta` events, then `response.completed`.
- A stopped tool answers as the app does: `[]` (`callOnClient` after a Stop) in one row, `Stopped before lookup ran.` (the approval gate) in another.
- A stopped transport answers as the app's does: `globalFetch` gives `ok: false`, `fetchNative` throws.
- `encodeToolCall` is mocked with the real mark: `<tool_call>`, id, U+F100, name, `</tool_call>` and two line breaks, and a different id per call.
- The streamed rows read as the chat does: every chunk is taken as it comes, and the reader is cancelled in the signal's abort listener. "Last text" is the last chunk taken before the cancel.

**Stage A**

| Id | Scenario | Class | What it drives; expected failure on the base | Home |
|---|---|---|---|---|
| A-T1 | A5 | RR | The allowed pairs are OpenAI and Anthropic; the refusal rows (pin, endpoint, simplified) run for Claude too. Base: only OpenAI is listed | turnScope |
| A-T2 | A1 | RR | Real `sendUtility`, Claude: content is `A` while the tool is held, then `A\n\nB`; two requests with `stream: true`; one tool call. Base: content is empty while the tool runs | hybridToolStream |
| A-T3 | A2 | RR | Stop during the tool: stored `stopped`, `A`, one `stopped` step, one request. Base: content is empty | hybridToolStream |
| A-T4 | A3 | RR | The T37 rig with Claude; round 2 first sends `message_start` and `ping`, and the line must stay. Base: no text and no line below it | hybridToolStream |
| A-T5 | A3 | RR | `requestClaude` with `liveRunStream`: a marked chunk leaves before the held tool ends; textless reads stay marked; the first text does not. Base: no chunk carries the key | claudeToolStream |
| A-T6 | A3 | CG | The same script without `liveRunStream`: exact chunk list, no key | claudeToolStream |
| A-T7 | A4 | RR | `liveRunStream`, round 2 overloads before any text, then answers: each chunk extends the one before, no notice, tool once. Base: the notice chunk | claudeToolStream |
| A-T8 | A4 | RR | Round 2 overloads after text `lost`, with the 1 s wait held by the file's sleep gate: during the wait the last chunk is `A\n\n`, marked, and only one follow-up was sent. Then it ends `A\n\ndone`, tool once. Base: the notice chunk | claudeToolStream |
| A-T9 | A4 | RR | The same without tools, in round 1: `lost`, then an empty text during the wait, then `done`. A refused retry fails with `lost` as the last text. Base: the notice chunk | claudeToolStream |
| A-T10 | A3 | RR | Batched, `liveRunStream`: a marked chunk leaves while the tool is held. Base: none | claudeBatchTools |
| A-T11 | A5 | CG | Host guard for every allowed model | hybridToolStream |
| A-T12 | A1 | CG | Refused follow-up in Hybrid on Claude: `failed`, text kept, server message, tool once | hybridToolStream |

**Stage B, streaming off** (home `requestStopAfterTool` unless named)

| Id | Scenario | Class | What it drives; expected failure on the base | Home |
|---|---|---|---|---|
| B-T1 | B1 | RR | Real `requestChatData`; rows Claude, OpenAI, Google, Responses, each with both stopped-tool answers. One round, two calls, Stop during call 2. Expect `fail`, `Aborted`, `keptText` with `A` and m1 only, two tool calls, one request. Base: no `keptText` | |
| B-T2 | B2 | RR | Same rows: two rounds, Stop during the third request. Expect the exact joined literal per provider, two tool calls. Base: no `keptText` | |
| B-T3 | B2 | RR | `requestChatDataMain` directly, Google and OpenAI: the same result, also when the transport throws. Base: Google rejects, OpenAI has no `keptText` | |
| B-T4 | B3 | CG | Stop during the first request: exactly `{ type: 'fail', result: 'Aborted' }`, all providers | |
| B-T5 | B3 | CG | Tool round without text, marks off, Stop: exactly the bare result, all providers | |
| B-T6 | B7 | RR | Stop during the first call, all providers, "Simplified tool usage" off and on: `keptText` is `A`, no mark. Base: no `keptText` | |
| B-T7 | B2 | RR | "Simplified tool usage" on, two rounds, Stop during the third request: OpenAI, Google and Responses keep m1, then `B`, m2; Claude keeps both texts. Base: no `keptText` | |
| B-T8 | B2 | RR | `escape: true`: the kept text is escaped; after a fallback model ran the tool, `model` names it. Base: neither | |
| B-T9 | B2 | RR | Stop while an after-request plugin hook runs on the last answer: the finished rounds, not that answer. Base: bare result | |
| B-T10 | B6 | CG | Google with a JSON extraction whose result is itself a JSON object with the same key: extracted once in the success text | |
| B-T11 | B6 | CG | A tool that sends its own `requestChatData` on the shared loop, with its own tool round; then Stop: none of the inner text is in the outer `keptText`. Before the fix it passes trivially | |
| B-T12 | B4 | RR | Real `sendChat`, `fail` with `keptText`, signal aborted by the mock. Rows: display mode `off`, `balanced`, `strong`; Continue. Expect the text stored, no `interrupted`, no alert, output trigger or voice, result false. Base: nothing stored | sendChatInlineError |
| B-T13 | B3 | CG | The same without `keptText`: no message is added; a continued reply is unchanged | sendChatInlineError |
| B-T14 | B5 | RR | Real `sendUtility`, Claude, streaming off, Stop during the follow-up: `stopped`, the text, one `ran` step. Base: content is empty | pureToolsRun |

**Stage B, streaming on** (home `requestStopAfterTool` unless named)

| Id | Scenario | Class | What it drives; expected failure on the base | Home |
|---|---|---|---|---|
| S-T1 | B8 | RR | Real `requestChatData`, "Remember tool usage" on; rows OpenAI, Google, Responses, each with both stopped-tool answers. One round, two calls, call 2 held. While it is held, the last text is `A`, blank line, m1. Then Stop, and call 2 answers: last text unchanged, `encodeToolCall` ran once, two tool calls, one request, no alert. Base: the last text is `A` | |
| S-T2 | B8 | RR for OpenAI and Google, CG for Responses | One call, follow-up held: the last text already has m1. One row ends with a Stop. Another ends with a refused follow-up: the alert shows, the text and m1 stay. Base: the last text is `A` | |
| S-T3 | B9 | CG | Finished replies, two rounds, per provider: the exact last text for marks on and off, "Simplified tool usage" on and off, Google also with a thought. Record the literals on the base first | |
| S-T4 | B8 | RR | "Simplified tool usage" on, Stop during call 2, three rows: `A` and m1. Base: `A` without m1 | |
| S-T5 | B9 | CG | `liveRunStream` with "Remember tool usage", one round of two calls: each chunk extends the one before, and every chunk from the call to the next text is marked | openAIToolStream |
| S-T6 | B8 | CG | Real `sendChat`, a stream that gives `A`, then `A` with m1, then stays open; Stop. Rows `off`, `balanced`, `strong`: stored with m1, no `interrupted` | sendChatInlineError |

S-T1 joins with S-T6 to cover the whole way: the request sends the text before the Stop, and the chat stores what it got before the Stop.

Also run unchanged: `toolLoopBound`, `toolLoopNested`, `toolDispatchRefusal`, `requestAfterTool`, `openAIToolStream`, `requests.responses`, `geminiToolLoopThoughts`, `google.signature`, `google.frozenReply`, `streamReplayParity`, `claudeToolUnstreamed`, `subRun`, `usageCapture`, `providerAbortSignal`, `request.abort`, `sendChatInterrupted`, `sendChatStreamLatest`, `localeParity`, `ManagerVoice`, and `pnpm check`.

## Mutants to kill
| Id | Mutation | Must fail |
|---|---|---|
| M1 | Anthropic removed from the list | A-T1, A-T2 |
| M2 | The list matches on provider only | A-T1 |
| M3 | No marked chunk before the tools | A-T5, A-T10 |
| M4 | A read without text clears the mark | A-T4, A-T5 |
| M5 | The first text does not clear the mark | A-T5 |
| M6 | The mark is sent without `liveRunStream` | A-T6 |
| M7 | The overload notice is sent with `liveRunStream` | A-T7, A-T9 |
| M8 | The notice is never sent | existing T10, `claudeToolStream` |
| M9 | The unfinished part leaves only after the wait | A-T8 |
| M10 | The chunk of an overload is not marked | A-T8 |
| M11 | Unstreamed, one per loop: the stop check before remembering is removed | B-T1, that provider's row |
| M12 | Unstreamed, one per loop: the note is not written after a call | B-T1, that provider's row |
| M13 | Unstreamed, one per loop: the note is written only after a call has finished | B-T6, that provider's row |
| M14 | `keepRound` drops the earlier rounds, or the blank line | B-T2 |
| M15 | `requestChatDataMain` does not convert a thrown abort | B-T3, Google |
| M16 | `requestChatDataMain` does not convert a returned one | B-T3, OpenAI |
| M17 | The blank check is removed | B-T5 |
| M18 | The current round's text is left out with "Simplified tool usage" | B-T6 |
| M19 | A closed round keeps its text with "Simplified tool usage" | B-T7 |
| M20 | The kept text is not escaped, or `model` is left out | B-T8 |
| M21 | The plugin-hook exit returns the bare result | B-T9 |
| M22 | Google computes the round text twice | B-T10 |
| M23 | The note is stored on `toolLoop` | B-T11 |
| M24 | `index.svelte.ts` keeps the early return, or `streamAborted` starts true | B-T12 |
| M25 | A stopped kept reply is treated as a failure (alert) | B-T12 |
| M26 | `settleTurn` checks the signal first | B-T14 |
| M27 | Streamed, one per loop: the chunk after a call is removed, or sent only after the last call | S-T1, that provider's row |
| M28 | Streamed Google and Responses: the stop check before remembering is removed | S-T1 (`encodeToolCall` count) |
| M29 | Streamed, one per loop: the new chunk leaves out the round's text with "Simplified tool usage" | S-T4 |
| M30 | Streamed OpenAI and Google: the finished prefix keeps the round's text with "Simplified tool usage" | S-T3 |
| M31 | OpenAI: the new chunk is not marked in a live run | S-T5 |

M11 and M28 are the same line for Responses; run it once against both tests.

## Risks and trade-offs
- **More text on screen.** A stopped reply that vanished before now stays. This is what #3024 asks for.
- **Tool calls show earlier** in streamed replies on OpenAI, Google and Responses: after each call, as on Claude, not after the round.
- **Merge with #3005.** B2 now has edits in two streamed loops as well. They are small, but #3005 changes the same functions. Read both loops and the reply branch of `index.svelte.ts` again after the merge, before writing B2.
- **If #3005 is late:** A can ship alone. A with B1 is also consistent: Google then keeps finished calls with streaming on, Hybrid is complete for Claude and Google, and the unstreamed normal chat still discards a stopped reply as today. #3024 stays open until B2.

Known limitations, one line each in the PR body:
- Hidden Android page: a refused or overloaded Claude follow-up may wait until the app is shown again.
- With Claude Batching on, a Hybrid reply still appears round by round.
- A Stop during the wait of an overload retry in Hybrid keeps the finished rounds, not the unfinished part that was taken away.
- A Stop within the moment a tool finishes, or while the chat still runs its output scripts on earlier text, can leave out that call's mark.
- Responses with "Simplified tool usage" on, streaming on: the round's text leaves the screen while the follow-up is awaited, as today.
- A Stop during a plugin's after-request hook keeps the finished rounds but not the final answer.
- A tool-round limit on unstreamed OpenAI, Google and Responses still shows only the error.

Not tested: a real provider, a native backend, a device.

## Premises
REOPENED for this revision (read in source at `bb13deed0`):
- `claudeRounds.ts`, `turnScope.ts`, `runActivity.ts` (`replyLineOf`), `finishReason.ts`, `latestSnapshot.ts`, `streamText.ts`;
- both loops of OpenAI chat, Google and Responses, `composeGeminiDisplay`, `requestClaudeUnstreamed`, `answerToolTurn`;
- `requestChatData`, `requestChatDataMain`, `requestWithPreset`, `wrapStream` and `settleUsage`, the gates of `toolLoop.ts`;
- `encodeToolCall` (its mark ends with a blank line), `trimUntilPunctuation` (it does not cut a mark);
- the chat's stream branch from the request to the return after a Stop; it is the only sender of `rememberToolUsage`;
- `readStream`, `settleTurn` and the arguments of the Hybrid send;
- the speech segmenter and `earlyRead`; the three help texts;
- the tests named as staying green or changing: the relevant parts of `openAIToolStream`, `toolLoopBound`, `claudeToolStream`, `geminiToolLoopThoughts`, `turnScope`, `hybridSend`, `requestScopeCheck`, `hybridToolStream`;
- issues #3000, #3024, #3005 with comments. No open PR is for #3005.

INHERITED FROM THE DRAFT (read there, not again): the scheduled and sub-task callers check the signal before they read the result; the 10 s stop deadline of the chat's output pass; `callOnClient` returns `[]` on a Stop; T10 of `claudeToolUnstreamed` calls `requestClaude` without a note; the batch source has no route change.

INHERITED FROM SIZING: the list of files #3005 will change; #2999's phone result.

Sizing facts corrected: item 8 (three texts, not one); item 9c (Hybrid does not go through `requestChatData`); "Responses API in Hybrid" (not reachable); item 11 for "Simplified tool usage" (MC-16921 keeps the current round's text).

## Open items
- No open product question. The rulings used are MC-16920, MC-16921 and MC-16922, all `Kind: product ruling`. No new record is proposed.
- For the Orchestrator: MC-16920 says "in the #3024 PR". Shipping A or A with B1 before #3005 merges splits the batch into two PRs, so ask the maintainer first.
