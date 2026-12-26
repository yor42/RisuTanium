STATUS: PLAN READY

## Summary
- #3021: one value per attempt, `claudeBatched`, computed in `requestChatDataByFormat` from the caller's own wish before `useStreaming` is overwritten. `requestClaude` and the system-message gate both read it. A caller that says nothing goes unbatched.
- #3022, provider: the unstreamed half of `requestClaudeHTTP` becomes a loop that retries only the refused follow-up. It does not use `claudeRoundStream` (reasons in Approach).
- #3022, shared rule: `requestChatData` compares the turn's charged rounds with their value at the start of the call. If a round was charged, the attempt's answer is final: no key rotation, retry, fallback, banned-character or blank repeat. This also covers the Responses API.
- Kept text travels as an optional `keptText` on a `fail`. The main chat turns it into a failing stream and so reuses the #2998 code whole; Hybrid copies it into the turn; every other caller ignores it. The Responses API returns it too (MC-16855).
- A successful Claude chat reply without streaming keeps the text written before a tool (MC-16854). Background tasks still get only the final answer.
- No critical contract changes. No new strings.
- No open questions: the maintainer's answers are MC-16854, MC-16855 and MC-16856.
- All reproducers are DESIGNED, NOT DEMONSTRATED. Nothing was run.

## Requirements and scope
In scope: MC-16850 to MC-16855 (all `Kind: product ruling`), as worded in `Agents/mc/claudebg.md`.

Deferred by MC-16856 (`Kind: scope cut`, follow-up issue #3024): keeping the text and finished calls after a Stop with streaming off.

Out of scope and unchanged:
- `openAI/requests.ts`, `openAI/chatStreamTransform.ts` (PR #3017) and `google.ts`. Both unstreamed loops already retry only the follow-up and return a success.
- `claudeRounds.ts`: the streamed and batched loops.
- The retry of scheduled runs. Their own transient retry already stops once a tool ran (`!toolRun.executedTool()`, scheduledRun.ts:1368), so a `failByServerError` from a follow-up cannot repeat the run.
- The first request of a reply: its failures, key rotation, retries and fallback stay as they are.

## Approach and stages
One PR, four steps in this order. Each step leaves the tree green.

### 1. Batching follows the caller (#3021)
`request.ts`
- New optional field on `requestDataArgument`, next to `mainSend`: `shownReply?: boolean`. Comment: set by a caller, other than the main chat send, that shows the reply in a chat and reads a stream. Claude Batching may then send it as a batch, and an unstreamed Claude reply keeps the text written before a tool. (The first draft called it `mayBatch`; it now decides two things, so it is named after what the request is.)
- New field on `RequestDataArgumentExtended`, next to `claudeMidSystem`: `claudeBatched?: boolean`, set once per attempt.
- In `requestChatDataByFormat`, before the line that overwrites `targ.useStreaming`, read the wish: `mainSend === true || shownReply === true || useStreaming === true`. Then `targ.claudeBatched = db.claudeBatching === true && wish`.
- `requestChatData` passes a fresh spread per attempt, so a retry or fallback still sees the caller's own value.

`claudeMidSystem.ts`
- `claudeMidSystemOn(modelInfo, db, batched)` returns `!batched` where it read `!db.claudeBatching`. Drop `claudeBatching` from `MidSystemSettings`. `reformater` and `requestClaude` keep reading the resulting `arg.claudeMidSystem`, so they stay consistent.

`anthropic.ts`
- The batch test becomes `arg.claudeBatched === true && !ollamaCloudAnthropic`. The `claudeMidSystem !== true` part goes: both values now come from one computation.

`utilityConversation.svelte.ts`
- The chat turn's `requestWithPreset` call gets `shownReply: true`, placed after `usagePurpose` (PR #3017 adds a line right after `useStreaming`). The compaction summary gets nothing.

Resulting behaviour to know:
- An escaped chat reply (`arg.escape`) stays batched through `mainSend`, and the escape is still not applied to its stream, as today.
- Bedrock never batches. Its chat replies with the setting on keep the converted system text, as today.
- A background request on a flagged model now sends real mid-conversation system messages, as it does with batching off.

### 2. The unstreamed Claude loop (#3022)
`anthropic.ts`, `requestClaudeHTTP`. The streamed half is untouched. The unstreamed half becomes a loop instead of calling itself. Suggested shape: its own function, so the diff is readable.

State: `kept` (text and marks of finished rounds), `toolRan`, `retries`.

Per response:
1. Abort check, usage report and failure detection stay as they are (`!res.ok`, `data.error`, no content).
2. A failure before any tool ran is returned exactly as today, with `failByServerError` and `keyLimited`.
3. A failure after a tool ran:
   - `retries < (db.requestRetrys ?? 0)`: count, wait 1 s, check `toolBlockGate`, send the same body again. The wait ends on abort (`unlessCancelled`).
   - Otherwise return the same `fail` object plus `keptText: kept`.
4. A follow-up answered 2xx with `content: []` is a blank reply, not a failure. This is what the streamed loop does, and MC-16853 accepts a blank reply after a tool. A blank first reply still fails.
5. A tool turn: `beginToolRound`, then `kept` gains `claudeContentText(contents)` with a blank line after it when it is not empty (the same join as `claudeRoundStream`), then `answerToolTurn`. Its `remember` appends the mark to `kept` and, as now, to `arg.additionalOutput`. Set `body.stream = false`, `toolRan = true`, `retries = 0`.
6. A `cap` result after a tool ran carries `keptText` too, as the streamed loop keeps its text. An aborted result carries none.
7. The final answer, with `last` as the text of the last response (`claudeContentText` replaces the identical inline copy) and `finishReason` from the last response:

| Request | Result |
|---|---|
| chat reply (`mainSend` or `shownReply`), no JSON extraction | `kept + last` |
| any other caller, no JSON extraction | `additionalOutput + last` (marks and the final answer, as today) |
| JSON extraction applies (`arg.extractJson && db.jsonSchemaEnabled`), any caller | `additionalOutput + extractJSON(last)`, as today |

**The joining rule for `kept` (MC-16854).** For each finished tool round, in order: the round's text; a blank line (`\n\n`) if that text is not empty and does not already end with one; then each remembered mark as `encodeToolCall` returns it (it ends with a blank line itself). Nothing is inserted before `last`.
- This is the join of `claudeRoundStream`. For the same content blocks the stored text equals the last chunk of a batched reply, which builds each round's text with the same `claudeContentText`. A streamed reply has the same join; its text comes from the stream reader.
- Example: `Let me roll.`, one remembered call, `You got 6.` gives `Let me roll.\n\n<tool_call>...</tool_call>\n\nYou got 6.`. With "remember tool usage" off it gives `Let me roll.\n\nYou got 6.`.
- A blank last answer leaves `kept` alone, so the reply is not blank.
- Extraction: streamed Claude never extracts, so there is nothing to match. The user asked for the extracted value only, so the earlier text stays out, as today. A failed reply still carries `kept`.
- "Simplified tool usage" is not read, as in the streamed Claude loop.

Interceptor kind stays `anthropic_http` and `deliverWhileFrozen` stays true on every request.

**Why not `claudeRoundStream` with a draining reader.** It would change things nobody asked for:
- the text background tasks get (it keeps earlier text for every caller);
- which stop reasons run a tool (`skip`, `cut`);
- throws, which it turns into failures. A plugin reload depends on its own throw in `requestChatData`.

The loop would also need a third source, a drain and a way to hand back `failByServerError` and `keyLimited` for round 1. The retry beside it is about 12 lines with the same policy: 1 s wait, `requestRetrys` per round, count reset each round.

### 3. The shared rule
`request.ts`, `requestChatData`
- After `arg.toolLoop ??= newToolLoop(...)`, remember `rootOf(arg.toolLoop).rounds`. After each attempt, `toolRan` is "that number changed". Never compare with zero: a nested `runLLM` starts with the outer turn's rounds.
- `!toolRan` is added to three conditions: `keyLimited`, `banCharacterset`, `fallbackWhenBlankResponse`.
- `toolRan ||` is added to the condition that returns the answer (`da.type !== 'fail' || ...`). A failed reply then also names the model that produced it, which the stored text needs after a fallback.
- New optional `keptText?: string` on the `success`/`fail` member of `requestDataResponse`. Comment: the text and remembered calls of the rounds finished before the failure; a chat stores it, any other caller ignores it. A follow-up that stays refused always sets it, also when it is empty: the Responses loop reads its presence. A failure before any tool round never has it.
- With `arg.escape`, a `keptText` is escaped as a success is. Do this before the `endsTurn` return, so a cap result is covered.
- Order kept: abort, `endsTurn` and plugin-reload results still come first. After-request plugin hooks still run on a success only.

The rule itself needs no change in `responses.ts`: its loop already retries the follow-up and then returns the `fail`.

`responses.ts`, `requestHTTPResponsesAPI` (MC-16855). The function calls itself once per round, and each level retries its own follow-up. Two changes:
- **Break rule.** The retry loop also stops when the nested result is a `fail` whose `keptText !== undefined`. That failure belongs to a later round, which has already used its own retries.
  - Without this, the outer level sends the grown body again. That answer no longer knows the later round's text, so the text is lost, and the retries multiply per round.
- **Join.** A `fail` that stayed refused returns `{ ...resRec, keptText: [prefix, resRec.keptText].filter(Boolean).join('\n\n') }`. `prefix` is this round's existing text-and-marks string, so each level adds only its own part, in front, once. The `\n\n` is the join the success path uses.

With "Simplified tool usage" on, `prefix` holds only the marks, as in a success. A cap or a Stop returns no `keptText` here.

### 4. The chats keep the text
- `streamText.ts`: `failedReplyStream(text, message)`: the first pull gives one chunk `{ "0": text }`, the second pull raises `new Error(message)`. High-water mark 0. Enqueue and error must not share a pull: erroring a stream drops its queue.
- `index.svelte.ts`: right after the request, a `fail` with a non-empty `keptText` is replaced by `{ type: 'streaming', result: failedReplyStream(...), model }`. New reply, Continue, group member, reroll, inline error, blank removal, no output trigger and no voice then all come from the existing failed-stream branch. Nothing else in that file changes. A `fail` with no kept text takes today's path.
- `utilityConversation.svelte.ts`, `settleTurn`: on a `fail` with `keptText`, set `turn.content` before `failedTurn`. The error text, cap text and Continue rules are unchanged.

### Callers of #3021, final side
"Wish" is what makes a request eligible. All rows apply only with Claude Batching on.

| Caller | Wish | Side |
|---|---|---|
| `index.svelte.ts` main and group chat, any streaming setting, escaped or not | `mainSend` | batch |
| `utilityConversation` Hybrid/Utility turn, with or without tools | `shownReply` (new) | batch |
| `utilityConversation` compaction summary | none | unbatched |
| `subRun.ts` (delegate_task) | none | unbatched |
| `assistantEmotionPick.ts` | none | unbatched |
| `translator.ts` | none | unbatched |
| `supaMemory`, `hypav2`, `hypav3` | none | unbatched |
| `stableDiff.ts` image prompt | none | unbatched |
| `index.svelte.ts` igp prompt, emotion classifier | none | unbatched |
| `suggestionRequest.ts`, `aiaccess.ts` runLLM, `PlaygroundImageTrans.svelte` | none | unbatched |
| plugins v3 `runLLMModel` | none | unbatched |
| `triggers.ts` v1 runLLM/runAxLLM, Lua `simpleLLM` | none | unbatched |
| `triggers.ts` v2RunLLM, Lua `LLM`/`axLLM`, streaming asked | `useStreaming: true` | batch, as today |
| the same three, streaming not asked | none | unbatched |
| `subtitleRequest.ts` | `useStreaming: true` (its page requires a stream) | batch, as today |
| scheduled run without tools | `useStreaming: true` | as today |
| scheduled run with tools (Node) | none | unbatched. This changes (see below) |

**The scheduled row was checked again and stands.** The refusal in `schedulePrepare.ts` covers only the entries prepared for Android's native runner:
- `prepareDueEntry` has one consumer, `scheduleNativeSync.ts`, which the boot starts on the branch that sets `portKind = 'native'`.
- A run on the Node server's runner page goes `handleDue` -> `loopFor` (`unattendedLoopFor`, set in `scheduledRunBoot.ts`) -> `attemptOnce` -> `requestWithPreset`. Neither `staticReason` nor `nodePreClaimSkip` reads the batching setting, and no other file under `process/utility` does.
- So with batching on, a Claude run with tools is batched there today and becomes a normal request. A tool-free run on a page runner asks for a stream and stays batched.
- This follows from MC-16850 without extra code. No test is added: T1 covers the argument shape.

I searched `requestChatData(`, `requestChatDataMain(` and `requestWithPreset(` in non-test source. No caller is missing from the packet. `requestChatDataLazy` in triggers and Lua is in the table. `approvalJudgeRoute.ts` sends no request through these functions (comment and name search, not a full read).

### Which providers can run a tool
`beginToolRound` is called only in `anthropic.ts`/`claudeRounds.ts`, `google.ts`, `openAI/requests.ts` and `openAI/responses.ts`. Mistral, NanoGPT and Ollama Cloud reach those functions. Cohere, native Ollama, plugin models, text completion and Bedrock run none: Bedrock returns before tools are added. `requestChatData` always sets `toolLoop`, so no tool runs uncounted there.

## Expected files
Source:
- `src/ts/process/request/request.ts`
- `src/ts/process/request/anthropic.ts`
- `src/ts/process/request/claudeMidSystem.ts`
- `src/ts/process/request/streamText.ts`
- `src/ts/process/index.svelte.ts` (the request result only)
- `src/ts/process/utility/utilityConversation.svelte.ts` (two small places)
- `src/ts/process/request/openAI/responses.ts` (the follow-up loop of `requestHTTPResponsesAPI`)

New tests:
- `src/ts/process/request/claudeBatchCallers.test.ts`
- `src/ts/process/request/claudeToolUnstreamed.test.ts`
- `src/ts/process/tests/requestAfterTool.svelte.test.ts`

Extended tests: `sendChatInlineError.svelte.test.ts`, `pureToolsRun.svelte.test.ts`.

Existing tests that must change:

| Test | Change and reason |
|---|---|
| `claudeBatchTools.test.ts` helper, `usageNonStream.test.ts` batch block | They call `requestClaude` directly; the decision now arrives as `claudeBatched: true` |
| `interceptorChannels.test.ts`, rows `anthropic_batching` and `anthropic_batching_cancel` | They send `useStreaming: false` with no wish, which is now unbatched. Set `streaming: true` |
| `anthropicMidSystem.test.ts`, "batching keeps the unflagged body" | Same cause. The preview must ask as a chat does (`useStreaming: true`) |
| `anthropicMidSystem.test.ts`, "a request whose gate was on is never sent as a batch" | Still passes. Reword: the value decided for the attempt wins over the setting at send time |
| `claudeMidSystem.test.ts`, "batching turns the gate off" | New third argument |
| `toolLoopBound.svelte.test.ts`, S2-R10 | Expected to pass. The repeat is now the follow-up's own, not the wrapper's: reword the title |

**T26 in `claudeToolStream.test.ts` still stands, unchanged.** It calls `requestClaude` with neither `mainSend` nor `shownReply`, so it is a background caller and must keep getting the mark and `done` without `A`. It now guards the background half of MC-16854. The tool-round row of `usageNonStream.test.ts` stands for the same reason.

## Invariants and compatibility
- One value per attempt decides batching, the body and the system-message conversion.
- A caller that sets nothing is unbatched.
- A tool runs at most once per call the model made in one `requestChatData` call.
- A request whose attempt charged no round behaves exactly as before.
- `keptText` appears only on a `fail` and only after a tool ran.
- Each round's text and marks appear once and in order, in a success and in `keptText`.
- A background caller never receives the text of an earlier round on success.
- **Critical contracts: none changes.** No save format, commit order, dirty-tracking dependency, storage read/write, migration or security check is touched. The stored reply has the shape #2998 already stores.
- Upstream data, characters, modules and presets are unaffected (MC-175, MC-223, MC-350). Plugins calling `runLLMModel` with batching on get a text result where they got a stream.
- PR #3017 overlaps in `request.ts` (one field) and `utilityConversation.svelte.ts`; the edits are placed away from its lines. Its `liveRunStream` is on the same Hybrid request but means something else, so do not merge the two flags.

## Acceptance scenarios
Claude Batching on:
- **A1.** A background caller (no wish, or `useStreaming: false`) gets one normal request and a text answer, with Response streaming on or off.
- **A2.** The main chat with Response streaming off is still batched.
- **A3.** Hybrid with tools is still batched, each round its own batch.
- **A4.** A caller that asked for a stream is batched as today, also with Response streaming off.
- **A5.** A background request places mid-conversation system messages; a batched one does not.

Response streaming off, a tool has run:
- **B1.** A refused follow-up is sent again up to the retry count, then the chat works on. The tool ran once.
- **B2.** It stays refused: the reply fails with the server's message, the tool ran once, and there is no key rotation, whole repeat or fallback model.
- **B3.** The same as B2 for the Responses API, with the kept text (B10).
- **B4.** A reply with banned characters, or a blank one with "fallback when blank", is accepted.
- **B5.** The main chat keeps the earlier text and the remembered call. The error follows the inline setting. No output trigger, no voice. Same for Continue.
- **B6.** Hybrid keeps the earlier text in the failed turn.
- **B7.** A nested `runLLM` whose own request is refused before any tool of its own is still retried.
- **B8.** Without a tool, every retry, rotation, fallback, banned and blank rule is unchanged.
- **B9.** A finished main or Hybrid chat reply keeps the text written before each tool. A background task gets only the final answer.
- **B10.** On the Responses API a refused follow-up keeps the text and calls of every finished round, once and in order.

## Required tests
Base for every reproducer: `e83f831b7`. Every reproducer is DESIGNED, NOT DEMONSTRATED.

Class: RR = regression reproducer, CG = compatibility guard (may pass before and after).

Fixtures: Claude answers are full Messages API objects (`id`, `type`, `role`, `content`, `stop_reason`, `usage`), errors `{ type: 'error', error: { type, message } }` with their status. Batch answers reuse the shapes in `claudeBatchTools.test.ts`; Responses answers those in `toolLoopBound`. Record request bodies with `structuredClone`, because the loop reuses one body object.

| Id | Scenario | Class | What it drives and the expected failure on the base | Home |
|---|---|---|---|---|
| T1 | A1 | RR | Real `requestChatData` and `requestChatDataMain`, rows: `useStreaming: false`, absent; `db.useStreaming` true and false. Expect a `success`, one POST to `/messages`, none to `/batches`. Base: `type` is `streaming` and the POST goes to `/batches` | claudeBatchCallers |
| T2 | A2 | CG | `mainSend`, `db.useStreaming` false; again with `escape`. Expect `/batches` | claudeBatchCallers |
| T3 | A3 | CG | Real `sendUtility`, Hybrid with tools: two `/batches` creations and the final text in the turn. If the harness cannot serve batches, assert `shownReply` on the captured request and drive T1's file with that argument | pureToolsRun |
| T4 | A4 | CG | `useStreaming: true` with `db.useStreaming` false: `/batches` | claudeBatchCallers |
| T5 | A5 | RR | Flagged model, placeable system group. Background: the sent body has a `system` role message. Base: it holds `system: ...` text. Second row, CG: with `mainSend` the batch body has none | claudeBatchCallers |
| T6 | B1 | RR | `requestClaude`, `requestRetrys: 2`, tool turn, 500, 500, text. Expect success, one tool call, four requests, and requests 2 to 4 with equal bodies. Base: returns `fail` after request 2 | claudeToolUnstreamed |
| T7 | B1 | RR | Retries 1; round 2 refused once and round 3 refused once: success. Base: `fail` at the first refusal | claudeToolUnstreamed |
| T8 | B2, B5 | RR | Always refused, "remember tool usage" on, two tool rounds with text. Expect `fail` with the server's message and `keptText` equal to both texts and both marks in order. Base: no `keptText` | claudeToolUnstreamed |
| T9 | B1 | RR | Follow-up answers `content: []`: success. A first reply with `content: []` still fails (CG row). Base: the follow-up row is a `fail` | claudeToolUnstreamed |
| T10 | B1 | RR | Stop during the wait between two retries: the silent aborted result, no `keptText`, no further request. Base: no wait exists, so the result is the server's `fail` | claudeToolUnstreamed |
| T11 | B2 | RR | Real `requestChatData`, Claude, a tool turn then refusals. Rows: retries 2; a two-line key with 429; a fallback model. Expect one tool call, one key, one model, `fail` with the server's message. Base: the tool runs again in each row (the script answers a repeated first request with a tool turn) | requestAfterTool |
| T12 | B3 | RR | The rows of T11 for `gpt4o-response-api`. Base: as T11 | requestAfterTool |
| T13 | B4 | RR | Tool turn, then a reply in a banned script: accepted, one tool call. The script answers a repeat with plain text, so the base ends and shows two whole requests. Rows: Claude, OpenAI chat | requestAfterTool |
| T14 | B4 | RR | Tool turn, then a whitespace reply, "fallback when blank" on, one fallback model: accepted, the fallback is never called. Base: the fallback is called | requestAfterTool |
| T15 | B7 | CG | `toolLoop` with `rounds: 3` at the start, first answer 500, second text: success after two requests | requestAfterTool |
| T16 | B8 | CG | No tool: a 500 is retried, a 429 rotates, a banned reply repeats, a blank one falls back. Cite existing rows in `keyRotation` and `requestFallback` where they already cover one | requestAfterTool |
| T17 | B2, B5 | RR | With `escape: true` a refused follow-up's `keptText` has its braces escaped. After a fallback model ran the tool, `model` names it. Base: no such text, and the request is repeated | requestAfterTool |
| T18 | B5 | RR | `sendChat` with a `fail` carrying `keptText`. Rows: setting off (text stored, one alert, no output trigger, no voice); setting on (error joins the text, no alert); Continue (text follows the old text). Base: no reply is stored, or the Continue is unchanged | sendChatInlineError |
| T19 | B5 | CG | `sendChat` with a `fail` without `keptText`: as today. Existing rows cover it; name them in the PR | sendChatInlineError |
| T20 | B6 | RR | Real `sendUtility` with tools, batching off, text plus a call, then refusals: the turn is `failed`, its content is the text, its error the server's message. Base: content is empty | pureToolsRun |
| T21 | B9 | RR | `requestClaude`, "remember tool usage" on, two tool rounds with text, then text. Rows: `mainSend`, `shownReply`. With `<mark>` as the bare tag, expect the literal `A\n\n<mark1>\n\nB\n\n<mark2>\n\ndone`. Third row: last answer `content: []`, expect the same without `done`. Base: `<mark1>\n\n<mark2>\n\ndone`; the third row is a `fail` | claudeToolUnstreamed |
| T22 | B9 | CG | The same script with neither flag: marks and `done` only. Second row: `shownReply` with a JSON extraction: marks and the extracted value only | claudeToolUnstreamed |
| T23 | B9 | RR | Real `sendUtility`, Hybrid with tools, batching off: the finished turn holds the text before the tool and the answer. Base: only the answer | pureToolsRun |
| T24 | B10 | RR | Real `requestChatData`, `gpt4o-response-api`, retries 1, two tool rounds (texts A and B, marks on), then always refused. Expect two tool calls, exactly four requests, and `keptText` with A, mark 1, B, mark 2, each once and in order. Base: no `keptText`, more requests | requestAfterTool |
| T25 | B10 | CG | The same two rounds, each follow-up refused once and then answered: the same success text as on the base | requestAfterTool |

Also run, unchanged: `claudeToolStream`, `toolLoopBound`, `toolLoopNested`, `keyRotation`, `requestFallback`, `subRun`, `frozenReplyFlags`, `interceptorSkipFollowups`, `nativeReplyProviderStreams`, and `pnpm check`. If another existing test fails, report it before editing it.

## Mutants to kill
| Id | Mutation | Must fail |
|---|---|---|
| M1 | `claudeBatched` ignores the wish (setting only) | T1 |
| M2 | `mainSend` dropped from the wish | T2 |
| M3 | `shownReply: true` removed from the Hybrid call, or dropped from the wish | T3 |
| M4 | The wish is read after `useStreaming` is overwritten | T4 |
| M5 | `claudeMidSystemOn` gets the setting instead of the attempt's value | T5 |
| M6 | A refused follow-up returns at once | T6 |
| M7 | `retries` is not reset per round | T7 |
| M8 | `kept` omits the round's text, or omits the marks | T8 |
| M9 | An empty follow-up is a failure | T9 |
| M10 | The gate after the wait is removed | T10 |
| M11 | `!toolRan` removed from the key rotation | T11, key row |
| M12 | `toolRan` removed from the returning condition | T11 fallback row and T12 |
| M13 | `!toolRan` removed from the banned-character check | T13 |
| M14 | `!toolRan` removed from the blank check | T14 |
| M15 | `toolRan` compares with zero | T15 |
| M16 | `keptText` is not escaped | T17 |
| M17 | `index.svelte.ts` does not convert the failure | T18 |
| M18 | `failedReplyStream` enqueues and errors in one pull | T18 |
| M19 | `settleTurn` ignores `keptText` | T20 |
| M20 | A chat reply's success uses `additionalOutput` instead of `kept` | T21 |
| M21 | Every caller's success uses `kept` | T22, first row, and T26 |
| M22 | `kept` is used although an extraction applies | T22, second row |
| M23 | `responses.ts` returns the `fail` without `keptText`, or without the nested part | T24 |
| M24 | The new break condition in the `responses.ts` retry loop is removed | T24 |

## Risks and trade-offs
- **More waiting.** Hybrid, Utility and sub-tasks made one attempt at a follow-up before; they now make up to `requestRetrys` more, 1 s apart. MC-16851 asks for this.
- **Two copies of the retry policy** (streamed and unstreamed Claude). Accepted for the reasons in Approach.
- Known limitations, one line each in the PR body:
  - A limited key line is not changed in the middle of a reply. The follow-up is retried on the same key, then the reply fails, as with streaming on.
  - A round whose calls were all refused still counts as a tool round.
  - An error thrown inside a follow-up (not answered by the server) ends the send as today, without the kept text. It was never repeated.
  - Stop with Response streaming off still stores nothing, for every provider (MC-16856, scope cut, follow-up issue #3024).
  - On the Responses API a reply that ends at the tool-round limit still shows only the error. MC-16855 covers the refused follow-up.
- **Fewer repeats on the Responses API.** With several rounds, a refused late follow-up was retried again by every earlier level. It now gets its own `requestRetrys` only.

## Premises
REOPENED (read in source at the base):
- the batch test, `useStreaming` overwrite, per-attempt spread, and every repeat branch in `requestChatData`;
- the unstreamed loops of Claude, Responses, OpenAI chat and Google, and `claudeRounds.ts` whole;
- round charging, `rootOf`, `gateResult`;
- the main chat's request, failed-stream and whole-reply branches, `throwError`, `removeBlankFailedReply`, `readLatest`;
- `settleTurn`, `requestWithPreset`, `settleUsage` (a failed attempt keeps its reported usage);
- the scheduled retry guard, `executedTool`, and the path of a scheduled run (`handleDue`, `staticReason`, `nodePreClaimSkip`, `loopFor`, the consumer of `prepareDueEntry`);
- `appendResponsesToolOutputs` and `encodeToolCall`;
- the request call of every row in the caller table;
- the #3017 diff for the two shared files.

INHERITED FROM SIZING:
- the setting has a label and no help text;
- main and group chat are the only `mainSend` callers.

Not checked: whether `pureToolsRun` can serve batch URLs without harness work (T3 has a fallback); whether any test outside the listed files pins the old single follow-up attempt.

## Open items
None. Former item 1 is settled by MC-16854, former item 2 by MC-16855. Stop with streaming off is deferred by MC-16856.
