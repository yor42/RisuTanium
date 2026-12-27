STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #3001 stage 3 plan: Google and Vertex stream with tools (Tier 2, plan r2)

Base 160e51bcb. Read in source; no test was run and no provider was asked. This file replaces r1 (050d97cb); a coder needs only this one. Labels: SOURCE, DOCS, REPORTS (third-party code or issues), DESIGNED (a reproducer whose pre-fix failure is not demonstrated).

## Changes

r2, for MC-16991 (`Kind: product ruling`). Everything not named here is r1, unchanged.

| What | Now | Place |
|---|---|---|
| Empty round after a tool | r1 always failed it. Now it ends normally if an earlier round of the reply had text and the finish reason is `STOP`; otherwise it fails with the reason | "Empty reply" (*When*, *After a tool*, *Hook*), S9, S10, I7 |
| Last chunk of such a reply | the same text once more, without the tool-round mark | "Text layout" |
| Tests | T30 widened, T32 one word, T34 to T37 new | Required tests |
| Mutants | M26 reason, M31 to M38 new | Mutants to kill |
| Trade-off "a model that says nothing after its last tool call now fails" | gone, replaced | Risks, Known limitations |
| Last sentence of the ruling, read literally | one open question, Q2; nothing else waits for it | Open items |

r1, for Gate 1 round 1:

| Finding (Gate 1 round 1, 3c014c9a) | Answer | Place |
|---|---|---|
| F1 empty or blocked reply ends silently | ACCEPTED, addressed: a live reply that ends without text fails and names the server's reason (after a tool: see r2) | "Empty reply" in section 2, `ending` in section 1, S8 to S10, T28 to T32, M22 to M29 |
| E1 wrong pre-fix reason of T18 | ACCEPTED: "the overtaken call is remembered" | T18 |
| E2 layout of a round with thoughts and no text | ACCEPTED: one rule with the exact strings | "Text layout", T17, M19 |
| E3 release check misses the whole path | ACCEPTED | release row 6 |
| E4 Q1 is answered (MC-16990, option A) | ACCEPTED: option B removed everywhere | section 4, T26, English copy |
| Missing test 1 (F1) | ACCEPTED | T28 to T30 |
| Missing test 2 (E2) | ACCEPTED | T17 |
| Missing test 3, optional | ACCEPTED | T33, M30 |
| Second multi-line error form | ACCEPTED as a known limitation | Known limitations |

Everything the reviewer found holding is unchanged.

## Summary
- `google.ts` gets the loop shape of the OpenAI `wrapToolStream`: `cancel()`, a failure raised only after the text was taken, round marks and a live text layout.
- The Gemini reader hands the received parts and the reason a reply ended to the loop in an object the loop owns, outside the emitted chunk. The plugin hook, the frozen-reader tests and the recorded format see no new key.
- The reader reports a server error (`data:` line or bare JSON) through `onServerError`, delivers its text and ends. The live loop fails the reply; the replay answers `failed`.
- A Hybrid or Utility reply without any text fails with `googleEmptyResponse` and the server's reason, with or without tools. If text came before a tool and Google then ends normally without another word, the reply is finished, without an alert (MC-16991). The normal chat stays as it is.
- The streamed and the whole path share two small helpers: what goes back to the model, and one answer per call.
- About 265 lines of code without tests; one PR, one commit per section 1 to 4. One open question (Q2), which blocks nothing else.

## Requirements and scope
R1 to R7 of the packet; R7 is settled by MC-16990 (answer A). In scope: Google's and Vertex's own service, streamed and whole, normal chat and Hybrid.
Out of scope: stage 4 routes, remembered calls of earlier turns, retry after an error or an empty reply in a stream, the message of a refused *first* request (it stays the raw body, as today), and a refused follow-up on the whole path (keeps the alert; MC-16762 covers streamed replies).

## Approach and stages

### 1. Reader (`geminiStreamTransform.ts`)
**Error rule (exact).** `geminiErrorMessage(payload)`; a one-element array is unwrapped first, which only matters for refused bodies. A parsed object counts as an error only if its top-level `error` is:
- a string with a non-blank character; or
- a non-array object with a non-blank string `message`; or, without one, a non-blank string `status` other than `OK`, or a numeric `code` other than 0.

The message shown is that string, else `message`, else `JSON.stringify(error)`. It counts beside `candidates` too. `null`, `''`, `{}`, `[]`, `{message:''}`, `{code:0,message:'',status:'OK'}` and an object with only other fields do not count.

**Where it is looked for.**
- In every parsed `data:` payload, also a joined pair and an unterminated tail. The payload's own parts and usage are applied first.
- In bare JSON. A line that is not a `data:` line and starts with `{` in column 0 opens a held text; later non-`data:` lines are appended with a newline. Whenever the newest line, trimmed, ends with `}`, the held text is parsed. If it parses it is checked and dropped. A `data:` line drops it.
- The unterminated tail works on a copy of the held text, as it does for the held `data:` payload, so an error without a final newline is found and a cut line changes nothing. Bare text never suppresses an emission. No size cap: the held text is at most the body, and a parse is tried only on lines ending in `}`.

**Ending.** As `endOnServerError` in `chatStreamTransform.ts`: enqueue the state, report its usage, call `onServerError`, set `halted`, `terminate()`. Without `onServerError` nothing changes. After `[DONE]` or a malformed line nothing is read, as today.

**What the loop receives.** Optional `io.received`, an object the caller creates anew for every round. It holds two things.
- *Parts.* The reader pushes the parts of each committed line by reference into one array. At each enqueue it notes the committed count and the parts of the unterminated tail. `partsOf(received)` = the first `count` parts plus the tail. They always match the last emission, which is what the loop calls `lastValue`.
- *Ending.* `ending` holds the last received value of three fields: `promptFeedback` (a non-array object, by reference), and from `candidates[0]` `finishReason` and `finishMessage` (non-empty strings, `finishReasonOf`). They are noted for every parsed `data:` payload, the tail's included, inside the existing `try` and before the parts are applied. Reading a payload twice (tail, then committed) writes the same values, so no copy or count is needed. A payload without a field leaves the earlier value: Google sends `promptFeedback` in the first event only.

Nothing is copied or serialized per chunk. `__tool_calls`, `__sign_text` and `__sign_function` stay, for the hook only.

### 2. Request (`google.ts`)
**Shared by both paths**
- `sentParts(parts, simplified)`: all parts unchanged, thoughts and empty parts included; with "Simplified tool usage" only the parts that hold a `functionCall`, unchanged, so each keeps its signature and id.
- `callAnswer(call, texts)`: one `functionResponse` with `name`, `id` only if `call.id` was received, and an object `response`:
  - one text: `{data: parsed or text}`, as today;
  - several texts: `{data: [each, parsed or text]}` in order. After-tool workspace rules add a second text, so this is occasional use;
  - none, or an unknown tool: `{data: 'No response from tool.'}` or `{data: 'Tool X not found.'}`. Today these are plain strings.
- Whole path: replace the `!p.thought` filter and the answer building. Nothing else there changes.

**Streamed loop**, after `wrapToolStream` in `openAI/requests.ts`:
- `run(controller)` is started, not returned, by `start`; `pull` wakes `fail`; `fail` waits until the queue was taken; `cancel()` sets `cancelled`, aborts the source wait, returns at once for an owned stream, else cancels the current source and returns `running`.
- `cancelled` is checked after each await: read, retire, tool call, remembered mark, follow-up, refused body. The existing `runAborted` checks stay beside it: in the normal chat the Stop can reach the signal first. A call the Stop overtook is not remembered and no later call or request starts.
- Order at the end of a round (keep it, #3005 handoff): server error; calls; retire the record; charge the round; mark; send back; run. A round without calls: empty reply (below), which either fails or sends the last chunk; hook; close.
- Calls come from the received parts, no longer from `__tool_calls`.
- First round: `pipeTo(..., { preventCancel: Boolean(owned) })`, and on an error `awaitSourceEnd` from `openAI/shared.ts` (after the pipe has ended, as the model does) before the failure is raised. Follow-ups are never owned.
- Server error: `Error(language.errors.httpError + message)`, with and without `liveRunStream`. `meta_gemini_stream` is not sent for a failed reply.
- Refused follow-up with `liveRunStream`: after the retries, fail with the message of the JSON body, else the raw body, else `HTTP <status>`. Without it: today's alert and close.
- Round cap and transport failure go through `fail` too, so queued text is no longer dropped. This also reaches the normal chat on Google.

**Empty reply (F1, MC-16991).**
- *When.* A round has ended, there is no server error and no received call, `arg.liveRunStream` is set, the Stop has not come (`!cancelled && !runAborted(arg)`), and the round's text is `''`. Then:
  - *finished* if an earlier round of this reply had text **and** Google reported a normal end: the last chunk of "Text layout", hook, close. No alert, no second request;
  - *failed* in every other case, as under "What is shown". A first round has no earlier round, so an empty one always fails.
- *Earlier text.* A flag of the loop, false at the start. When a round has calls it becomes true if `round` ("Text layout": the composed text of that round, without the prefix) is not `''`; nothing sets it back. So any earlier round counts, not only the one before. It is the same test as for the round itself: a thought counts as text, and so does white space. A remembered mark does not: it is in the prefix, never in `round`.
- *Normal end.* `received.ending.finishReason === 'STOP'` of the empty round itself, nothing else. A missing finish reason is not a normal end, so a cut answer fails. A `promptFeedback` block needs no check of its own: Google sends it only when there are no candidates (DOCS), so there is no finish reason. `MAX_TOKENS`, `SAFETY`, `MALFORMED_FUNCTION_CALL`, `FINISH_REASON_UNSPECIFIED` and any value added later are not normal ends. `received` is new for every round, so the `STOP` that came with the tool call does not count.
- *What counts as empty.* The round's text is `composeGeminiDisplay` over the extracted content of the last emission, without the prefix, compared with `''` and not trimmed. This is the rule of the whole path (`if(!result)` after `processTextResponse`): thoughts count as text, and so does white space. For a last round with text the finish reason plays no part (Q2): a reply that ended with `MALFORMED_FUNCTION_CALL` or `MAX_TOKENS` is finished, as today.
- *What is shown.* `fail` with `Error(fillLang(language.errors.googleEmptyResponse, { response }))`, where `response` is `JSON.stringify` of `promptFeedback`, `finishReason` and `finishMessage` in this order, absent ones left out. Examples: `Got empty response: {"promptFeedback":{"blockReason":"PROHIBITED_CONTENT"}}` and `Got empty response: {"finishReason":"MALFORMED_FUNCTION_CALL","finishMessage":"..."}`. A server that named nothing gives `{}`. No text key is added or changed, and `httpError` is not put in front.
- *Hook.* Failed: `meta_gemini_stream` is not sent, as for every failed reply. Finished: it is sent once, after the last chunk and before the close, with the state of the last round (`0` is `''`), as for any finished reply. The reason enters neither the chunk nor the hook argument.
- *After a tool.* Finished: `settleTurn` sets `done` and the workspace rules after a reply run, both without a change there; the text and steps are kept. The stored text ends with a blank line, as it does today for this case. Failed: as a refused follow-up (MC-16762), with the earlier text and tool steps kept, the message shown, no alert and no tool run again. Today the whole path asks up to `requestRetrys` more times, then shows the general alert, and the reply counts as finished.
- *"Simplified tool usage"* cannot reach this rule in Hybrid: with it a tool chat does not stream (`streamsWithTools`).
- *Stop.* With the signal aborted the round takes the ordinary end. A cancel while `fail` waits raises nothing. `readStream` in the conversation also ignores a failure after a Stop, so the turn is stored as stopped.
- *Normal chat, Lua, triggers, subtitle tool, scheduled runs.* They do not set `liveRunStream` and keep today's result: an empty reply that ends normally.
- *Tool-free Hybrid and Utility replies* are covered by the same rule. They end silently today when streamed, although the same reply fails with this text when streaming is off. The loop, the flag and the cause are the same; leaving them out would need an extra condition whose only effect is to keep the defect (MC-091, shared cause). This also reaches a tool-free Hybrid chat in Google's format through a pin or an own endpoint, which streams through this loop today.
- *Retry.* Not kept. `requestChatData` repeats only a result that is not a stream, and a repeat inside the loop would need the first request rebuilt there. It is a known limitation, as for every streamed reply.

**Text layout**
- Without `liveRunStream`: byte for byte as today, pinned by the existing S-T3 rows.
- With it, chunk = `prefix + composeGeminiDisplay(state, streamThoughts, '')`.
- When a round has calls, `round = composeGeminiDisplay(state, false, '')`: the text as composed, nothing added and nothing cut. `sep(x)` is `''` if `x` is empty or already ends with `\n\n`, else `\n\n` (the Claude rule). `marks` = the remembered calls so far, joined by `\n\n`.

| Chunk | Text |
|---|---|
| mark, before the first tool | `prefix + round` |
| after each remembered call | `prefix + round + sep(round) + marks` |
| new `prefix`, sent when the follow-up is open | `prefix + round + sep(round) + marks + sep(marks)` |
| last chunk of a reply that ends normally with an empty round after a tool | `prefix`, unchanged |

- Expected strings for the first round, thought `T`, one remembered call `M`. The real `encodeToolCall` ends each mark with `\n\n` itself, so `sep(marks)` then adds nothing; it only matters for a mark without one, as some test stubs return:

| Round | mark | remembered | new prefix |
|---|---|---|---|
| thought and text `A` | `<Thoughts>\n\nT\n\n</Thoughts>\n\nA` | the same `+ \n\n + M` | as remembered `+ sep(M)` |
| thought, no text | `<Thoughts>\n\nT\n\n</Thoughts>\n\n` | the same `+ M` | as remembered `+ sep(M)` |
| neither | `''` | `M` | `M + sep(M)` |

- The mark chunk equals the text on screen, so a Stop stores what was shown. `TOOL_ROUND_KEY` stays until a chunk whose round text (thoughts included) is not empty, as for Claude.
- The last chunk of the new row is the one exception: its text is that of the chunk before it, but it has no `TOOL_ROUND_KEY`; it carries `__finish_reason: 'STOP'` like the chunk before. So the line below the text goes away at that moment and not only after a slow plugin hook. (While the tool runs the line says "Using tools"; after it, "Waiting for a reply". Both are gone once the turn is settled, `replyLineOf`.) The text is not trimmed, so early speech sees no change.
- Within one round a thought still moves into its block in front of the answer, as in tool-free Google replies.

### 3. Replay (`nativeReply/streamReplay.ts`)
`replayGeminiStream` passes `onServerError`, ignores the pipe rejection that `terminate` causes (same code as the chat replay) and returns `failed`; `replayStreamRecord` passes it on. Blob and parse rule are unchanged. The replay passes no `received` and knows no empty-reply rule: only the normal chat and Android runs leave a record.

**Callers of the Gemini reader and what each does with the error**

| Caller | Result |
|---|---|
| Live loop, first round and follow-ups | fails after the text was taken |
| ... read by the normal chat (`index.svelte.ts`, `streamFailure`) | text kept, error shown |
| ... by Hybrid and Utility (`settleTurn`) | turn failed, text kept |
| ... by the page run of a schedule (`scheduledRun.ts`) | failed; tried again only without text (MC-16881) |
| ... by Lua, triggers, the subtitle tool | their existing failure paths (#3005) |
| `replayStreamRecord` from `bootstrap.ts` to `reconcile.ts` | interrupted, failed note once (MC-16880); no text: note only |
| `replayStreamRecord` from `scheduleIntake.ts` (Android run) | `failOccurrence`: failed, nothing imported (MC-16881) |

### 4. Switch it on
- `turnScope.ts`: add GoogleCloud/GoogleCloud and VertexAI/VertexAIGemini to `STREAMS_WITH_TOOLS`. Pin, endpoint and simplified checks are untouched (MC-16760).
- Three help texts, eight locales.
- Early speech (MC-16990): no code. `typedThoughts` already names both routes, so it follows once the reply streams. A reply without thoughts is read while it is written; if a thought arrives after text of the same round, reading stops with the known notice (MC-16464).

## Expected files

| File | Change | Invariant kept |
|---|---|---|
| `request/geminiStreamTransform.ts` | error, bare JSON, received parts and ending | emissions and usage unchanged for a stream without an error |
| `request/google.ts` | loop, empty reply, two helpers, whole path | normal-chat text and record order unchanged |
| `nativeReply/streamReplay.ts` | `failed` for Gemini | the record is read as the live request reads it |
| `utility/turnScope.ts` | two routes, comment | other routes keep waiting |
| `request/request.ts` | comment of `liveRunStream`: also Gemini's loop, and that a Gemini reply without any text fails | none |
| `src/lang/*.ts` (8) | three help texts | keys unchanged; non-English by the translator (MC-058) |

Not changed: `typedThoughts.ts`, `utilityConversation.svelte.ts`, `googleEmptyResponse` in any locale.

Comments that become false: "This stream has no cancel" (`google.ts`), "a Gemini replay does not look for one" (`streamReplay.ts`), the header of `requestScopeCheck.ts`.

English copy:
- `builtinToolsHelp` and `helpStreaming`: "except with OpenAI and Anthropic models used directly" becomes "except with OpenAI, Anthropic and Google models used directly". Nothing else.
- `levelStreamingHelp`: "Reading starts early with OpenAI, Anthropic and Google models used directly, when response streaming is on and the reply has no thoughts. In chats that offer tools, \"Simplified tool usage\" must be off. For Google models, \"Stream Gemini thoughts\" must also be off. Other replies are read when they finish."

## Invariants and compatibility
- I1 A round's model turn is the received parts, in order, each signature on its own part, for the last emission and nothing later.
- I2 Calls and answers are one to one and in order; an id goes out only if one came in.
- I3 `meta_gemini_stream` keeps its keys (`0`, `__sign_text`, `__sign_function`, `__last_thought`, `__thoughts`, `__tool_calls`, and `__usageMetadata`, `__modelStatus`, `__finish_reason` when sent) and still comes once, at the end of a reply that did not fail.
- I4 No tool of a round with a server error runs; a tool never runs twice.
- I5 No persisted format changes: blob kinds, parse rule and remembered calls are as before (MC-175, MC-223, MC-350 untouched).
- I6 OpenAI, Responses and Claude code is not edited; only `awaitSourceEnd` is imported.
- I7 A Hybrid or Utility reply on this loop is `done` only if its last round has text, or if that round ended with `STOP` and an earlier round had text. A reply without any text is never `done`. A Stop is never reported as an empty reply.

## Acceptance scenarios
- S1 Hybrid on Google or Vertex with tools: text appears while written, the tool line shows, the next text goes on below it.
- S2 Stop while a tool runs: text and the stopped step are stored, nothing more is sent.
- S3 Two rounds with thoughts, parallel calls and signatures: the provider gets back what it sent, streaming on and off.
- S4 The server breaks off, in the first or a later round: failed, message shown, text kept, no tool of that round.
- S5 The same after an Android restart and in a scheduled run: MC-16880, MC-16881.
- S6 Refused follow-up: Hybrid fails with the server's message, the normal chat shows its alert.
- S7 Pin, own endpoint, "Simplified tool usage": Hybrid with tools waits, as today.
- S8 The first answer is a blocked prompt or an empty candidate, `STOP` included, in Hybrid or Utility, with or without tools: failed, and the message holds the block or finish reason. In the normal chat: as today.
- S9 Text, a tool, then a normal end without another word: finished, text and step kept, no alert, no second try, no line below the text, and the workspace rules after a reply run.
- S10 The same, but no round had text, or Google blocked or broke off the last answer: failed with the reason, earlier text and step kept, no alert.

## Required tests
RR = regression reproducer, base 160e51bcb, all DESIGNED, NOT DEMONSTRATED. G = compatibility guard (passes before and after). Bodies are Gemini SSE: `candidates[0].content.{role,parts}`, `finishReason`, `usageMetadata`, `modelVersion`, blank line after each event.

| Id | Scenario, file to extend | Class | Pre-fix failure |
|---|---|---|---|
| T1 | `geminiStreamJoin.test.ts`: text, error as `data:` line, later text; LF, CRLF, CR; one read, per line, per byte. Reported once with its message, last text is the first text, usage once | RR | no report, later text is applied |
| T2 | same: bare error, one line and pretty-printed, after text and alone, with and without a final newline, cut at every byte | RR | no report |
| T3 | same: each contentless form of the rule; bare JSON that is no error; an unclosed `{` line followed by `data:` events | G | |
| T4 | same: string, message only, status only, code only, error beside `candidates` with text (text kept) | RR | no report |
| T5 | `streamTransformEquivalence` and `streamReplayJoinParity`, unchanged: emissions equal the frozen reader | G | |
| T6 | `streamTransformCost.test.ts`: with `received`, no `JSON.stringify` call while plain text parts are read | G | |
| T7 | `geminiToolLoopThoughts.svelte.test.ts`, streaming on: thought, two texts, two calls with different signatures and ids, an empty signed text, spread over events and one read cut. The follow-up's model turn equals those parts | RR | texts merged, second signature on the first call, ids and empty part gone |
| T8 | same with streaming off | RR | the thought is missing |
| T9 | same: last event without a line end holds the call; it runs once and is sent once | RR | the call goes back without its id |
| T10 | both paths: id echoed; no `id` key when none came; two texts give one answer; no text and unknown tool give an object | RR | no id; two answers; strings |
| T11 | both paths, "Simplified tool usage": call parts only, own signature and id | RR | signature and id missing |
| T12 | three requests: the last body holds both model turns and both answers in order | RR | as T7 |
| T13 | error in round 1 beside a call, with and without `liveRunStream`: text, then rejection with the message; `callTool` not called; no hook call | RR | the tool runs, or the reply ends normally |
| T14 | error in round 2, both forms: text of both rounds kept, first tool ran once | RR | ends normally |
| T15 | refused follow-up with `liveRunStream`: object, array and plain bodies; server text, text kept, no alert, `requestRetrys` + 1 tries, tool once | RR | alert, normal end |
| T16 | the same without it: alert, normal end | G | |
| T17 | `liveRunStream`, three rounds, marks on and off. The rounds include thought and text, **thought and call without text**, and call only; mark, remembered and prefix chunks equal the strings of "Text layout", with a mark that ends with a blank line (as the real one) and one that does not. Every chunk starts with the one before (compared at round borders and after thoughts end); mark from the call to the next text | RR | no mark; a remembered chunk of a later round drops a blank line |
| T18 | `requestStopAfterTool.svelte.test.ts`: remove the Google exclusion of "nobody reads any more"; the S-T1 to S-T4 rows stay | RR; G | the overtaken call is remembered: `encodeToolCall` was called once |
| T19 | cancel, in the T7 file (models: T8, T9, T25 of `openAIToolStream`): settles after the step is recorded; during first text, follow-up text and a refused body it cancels that source; an owned stream settles at once and leaves its source | RR (owned: G) | settles before the step |
| T20 | `nativeReplyProviderStreams.test.ts`: "Gemini" row in its T17 table (record closes, 2 s visible, hidden, Stop, unowned) | RR | never rejects with the server error |
| T21 | `streamReplayProviders.test.ts`: Gemini in `broken`, error only, bare form | RR | `failed` is false |
| T22 | `scheduleIntakeGate.test.ts` T19: Gemini error only, text then error, bare form | RR | half reply imported, or held |
| T23 | `turnScope.test.ts`: exactly four pairs; pin, endpoint and simplified refuse Google and Vertex | RR | two pairs |
| T24 | `hybridToolStream.svelte.test.ts`: S1, S2 and S4 with a Gemini model; its T4 host row also for Google and Vertex | RR | waits for the whole reply |
| T25 | `interceptorChannels.test.ts` or the T7 file: exact key set of `meta_gemini_stream`, with and without a tool round, one event with `finishMessage`; one call | G | |
| T26 | `utilityConversation.test.ts`: a Google reply with tools offered emits `streaming` | RR | not emitted, the reply is not streamed |
| T27 | locale parity, `ManagerVoice` and `BuiltinToolsToggle` tests | G | |
| T28 | T7 file, `liveRunStream`, first round, rejection with the exact message, no hook call, one request. Bodies: `promptFeedback` only; `promptFeedback` first, then an event with usage only; `content: {}` with `MALFORMED_FUNCTION_CALL` and `finishMessage`; `MAX_TOKENS` without parts; an empty text part with `STOP`; the last event without a line end; a body without any event (`{}`) | RR | ends normally with an empty text |
| T29 | `hybridToolStream.svelte.test.ts`, turn result for the blocked body and the empty candidate: `failed`, `error` holds the reason, stored so. (a) no tools offered; (b) tools offered, one request, sent to `streamGenerateContent` | RR | (a) `done`, empty, no error; (b) the request goes to `generateContent`, three times (`requestRetrys` 2) |
| T30 | T7 file, `liveRunStream`: text and call with `finishReason: "STOP"`, then an empty follow-up that is no normal end. Bodies: `promptFeedback` with a block reason; usage only, no finish reason; `content: {}` with `MALFORMED_FUNCTION_CALL` and `finishMessage`; `MAX_TOKENS` without parts. Text and mark of round 1 kept, rejection names only the reason of round 2 (`{}` for the second body), tool once, one follow-up, no alert, no hook call. The blocked body also with thoughts and no text in round 1 | RR | ends normally |
| T31 | Stop is not empty, T7 file: (a) signal aborted, then the body closes without text, reader not cancelled: normal end; (b) cancel while the empty failure waits for the queue: settles, no rejection. `hybridToolStream`: Stop before any text gives `stopped` without an error | G | |
| T32 | no false alarm, T7 file: with `liveRunStream` a thought only ("Stream Gemini thoughts" on and off), white space only, and text with `MALFORMED_FUNCTION_CALL` end normally. Without `liveRunStream` the T28 bodies and the T30 and T35 pairs end normally, hook sent once, no alert | G | |
| T33 | T7 file: one read commits a call and then a malformed line and a blank line, so nothing is emitted. No tool runs and no second request leaves; without `liveRunStream` a normal end, with it the empty failure | G; RR (`liveRunStream` half) | ends normally |
| T34 | normal end with earlier text, T7 file, `liveRunStream`, tool usage not remembered: `A` and a call, then `STOP` with no parts, then an event with usage only. The stream closes without a rejection; the last two chunks both hold `A` and a blank line, the first with `TOOL_ROUND_KEY`, the last without it and with the finish reason; the hook comes once, after the last chunk, with `0` empty; tool once, one follow-up, no alert | RR | the last text is `A` and four line ends, and no chunk has the mark. The normal end, the single hook and the missing alert hold on the base too (guard part) |
| T35 | the same without any text, T7 file, `liveRunStream`: only a call in round 1, then `STOP` with no parts; tool usage remembered and not remembered. Rejection `Got empty response: {"finishReason":"STOP"}`, a remembered mark stays in the text, no hook call, no alert | RR | ends normally |
| T36 | T7 file, `liveRunStream`, tool usage not remembered: (a) three rounds, text and call, call only, then `STOP` with no parts; (b) thought and call without text, then `STOP` with no parts, "Stream Gemini thoughts" on and off. Normal end, last chunk as in T34 | RR | as T34 |
| T37 | `hybridToolStream.svelte.test.ts`, Gemini model. (a) the T34 bodies: turn and stored turn `done` with `A`, no error, one step, two requests, no alert, `replyLineOf` null. (b) the T35 bodies: `failed`, the error names `STOP`, two requests, no alert | RR | (a) four requests (`requestRetrys` 2) and the alert; (b) the same, and `done` |

The rules after a reply need no new test: `conversationHooks.svelte.test.ts` S8a and S8g already pin that a `done` reply, and only that, queues them, and T37 pins `done`.

Existing tests that must change:
- `turnScope.test.ts` A-T1 (two pairs);
- `hybridSend.svelte.test.ts` "guard: a Google model does not", which becomes "streams";
- `utility/tests/requestScopeCheck.ts` `TOOL_STREAMING_MODELS`: add `gemini-2.5-flash`;
- `hybridToolStream.svelte.test.ts`: the T4 host map, `google` and `vertexRegion` in its fixture database, and a responder that answers Google's `generateContent` with one JSON object (`ok`, `json()`) and `streamGenerateContent` with SSE. The whole path uses `fetchNative` too, so without this the base would fail for a fixture reason;
- `requestStopAfterTool.svelte.test.ts`: the Google filter.

## Mutants to kill

| Mutant | Killed by |
|---|---|
| M1 merge neighbouring text parts | T7 |
| M2 all signatures on the first call | T7 |
| M3 drop thoughts, or empty parts, from the parts sent back | T7, T8 |
| M4 ignore the tail's parts, or also commit them | T9 |
| M5 parts or ending put in the emitted chunk | T5, T6, T25 |
| M6 answer without the id; a made-up id when none came | T10 |
| M7 one answer per text; string instead of object | T10 |
| M8 simplified rebuilds the call without its signature | T11 |
| M9 look for errors in `data:` lines only | T2 |
| M10 bare text parsed on its first line only; tail ignored | T2 |
| M11 any `error` key counts | T3 |
| M12 error only without `candidates` | T4 |
| M13 calls handled before the error | T13 |
| M14 error raised at once, queued text dropped | T13, T14 |
| M15 error only with `liveRunStream` | T13 |
| M16 no `preventCancel`, or no wait for the source | T20 |
| M17 replay returns `failed: false`; pipe rejection not ignored | T21, T22 |
| M18 `cancel()` returns before `running`; a `cancelled` check after the tool call missing | T18, T19 |
| M19 `sep` always `\n\n`, or always `''`; mark chunk trimmed; mark never cleared | T17 |
| M20 fail instead of alert in the normal chat, and the reverse | T15, T16 |
| M21 Vertex pair missing; endpoint check skipped | T23 |
| M22 empty check removed | T28, T29, T30, T35 |
| M23 emptiness judged on `prefix` plus the round's text | T30 |
| M24 emptiness judged on the content without thoughts, or trimmed | T32 |
| M25 `promptFeedback` or `finishMessage` not noted; a later payload clears an earlier value | T28 |
| M26 one `received` object for all rounds: the `STOP` of round 1 then counts for round 2 | T30 (no finish reason) |
| M27 empty check also without `liveRunStream` | T32 |
| M28 `runAborted` not checked in the empty check | T31 |
| M29 empty check only when tools are offered; hook sent before the check | T29; T28 |
| M30 `partsOf` ignores the count | T33 |
| M31 the normal end removed: every empty round after a tool fails (the r1 rule) | T34, T36, T37 |
| M32 earlier text not required | T35, T37; T28 (`STOP` body) |
| M33 earlier text judged on the prefix, so a remembered mark counts | T35 (remembered) |
| M34 only the round before the empty one counts | T36 (a) |
| M35 an earlier thought does not count | T36 (b) |
| M36 any finish reason is a normal end | T30 (`MALFORMED_FUNCTION_CALL`, `MAX_TOKENS`) |
| M37 a missing finish reason is a normal end | T30 (block; no finish reason) |
| M38 last chunk left out, or sent with the mark; hook not sent on this end | T34 |

## Risks and trade-offs
- **Duplicate loop shell.** About 40 lines (`fail`, `cancel`, refused body) repeat `openAI/requests.ts`. A shared shell would edit a route that R6 leaves alone; it fits stage 4, which edits that file anyway.
- **Thoughts go back.** They count as input tokens in each follow-up of the turn. Required by R2.
- **A model that says nothing after its last tool call** ends a finished reply without any notice if it had written text before (MC-16991). The user sees the earlier text only; the tool's result is in the steps.

Known limitations, one line each for the PR:
- An empty Google reply in Hybrid is no longer tried again by itself, and the blank-reply fallback model is not used, as for every streamed reply; the user sends it again. After a tool it may simply be finished (MC-16991).
- An error spread over three or more `data:` lines, or `data: {` followed by lines without the prefix, ends the reply as any such event does today, and text in the same read is lost. If that round had shown nothing, Hybrid now reports an empty reply; only if `STOP` had come before the break and an earlier round had text does it count as finished.
- An error after `[DONE]` or after a malformed line is not read.
- A bare error inside a JSON array is not recognised in a stream.
- A tool call that throws fails the reply, as today on both Google paths; the text is now kept.
- With "Stream Gemini thoughts" on, the last thought moves into its block when a tool starts.
- An abandoned plugin hook can hold `cancel()`; the reply waits at most 1 s for it.

**Shapes known only from documentation or reports**
- Error as a `data:` line after HTTP 200: REPORTS, js-genai #2087 and vercel/ai #24318. Both use stubbed bodies, so neither is a capture.
- Bare error: REPORTS. `python-genai` (548864370, `_iter_response_stream`) says "When API returns an error message, it comes line by line" and joins the lines; `js-genai` (bc1d9d03e) checks an unframed `error` object with code 400 to 599.
- `promptFeedback` "is sent only in the first stream chunk and only if no candidates were generated", `blockReasonMessage` is not sent by the Gemini API, `finishMessage` comes only with a finish reason: DOCS, the type comments of `js-genai` (`src/types.ts` at be662e312), read for r1.
- Signature on an empty text part, several signatures, ids on Gemini 3, one answer per call: DOCS, through the sizing, not reopened.
- That the services accept thoughts, unsigned empty parts and an array under `data`: not confirmed. The stream path already sends an empty text part today when a call has no text, and the app already sends an array for remembered calls.

**Untested until a release check with a real provider** (maintainer's consent and key needed)
1. Gemini API, a 3.x Flash model with thinking, streamed: two rounds, the follow-ups are accepted.
2. The same on Vertex (v1): are ids received, and accepted back?
3. Three things in one chat: two parallel calls in one round; one tool with two results; a round with thoughts and no text.
4. Gemini 2.5 Flash, rows 1 and 3.
5. "Simplified tool usage" in the normal chat, streaming on and off.
6. Response streaming off and "Simplified tool usage" off, a thinking model, two rounds, on the Gemini API and on Vertex: thoughts now go back on this path too, and it works today without them.
7. Hybrid with early speech: do thoughts come before the text in each round?

A real error in a stream and a blocked prompt are not provoked and stay untested. Device: one Note 9 row with a fake server, as in `Agents/stages/2999/PHONE.md`: foreground, hidden during a tool round, Stop, and an owned normal-chat reply that breaks off and is then recovered.

## Finding dispositions
F1, E1, E2, E3, E4: ADDRESSED, see "Changes". None rebutted, none left open.
F1's closure condition: the plan states the live result ("Empty reply"), T28 and T29 use a blocked body and an empty candidate and require a failed turn that names the reason, and T30 and T34 to T37 state the result of an empty round after a tool, now as MC-16991 rules it.

## Premises
REOPENED for r2 (source at the base): the streamed loop, `prefix` handling and hook of `google.ts`, and the retry and alert of its whole path; `composeGeminiDisplay`, `finishReasonOf`; the mark rule of the OpenAI and Claude loops; `readStream`, `settleTurn` and the after-reply condition; `replyLineOf` and `ActivityHandle.round`; `streamsWithTools`; the fixtures of the T7 and `hybridToolStream` files. `rememberToolUsage` is set by the normal chat only, so a mark in a live run is reached by tests, not by today's Hybrid. The finish reason names are those `finishReason.test.ts` and the Gemini fixtures use. That `STOP` alone is Google's normal end is general knowledge of its API, not reopened in Google's documentation.

REOPENED for r1 (source at the base):
- the whole path's empty rule and message, `processTextResponse`, the streamed loop and the hook argument in `google.ts`;
- the reader's emission, halt and tail behaviour, `composeGeminiDisplay`, `finishReasonOf`;
- the OpenAI loop with `fail`, `cancel`, `awaitSourceEnd`; the Claude layout rule (`endsWith('\n\n')`) and mark rule;
- `readStream`, `settleTurn` and the after-reply condition in `utilityConversation.svelte.ts`; this file is the only one that sets `liveRunStream`, and it passes no native-reply grant, so a live run is never owned;
- the retry condition of `requestChatData` (`da.type !== 'fail'` returns a stream at once), `runAborted`, `toolBlockGate`, `streamsWithTools`, `typedThoughts`;
- `googleEmptyResponse` in all eight locales; the fixtures of the T7, `hybridToolStream` and `requestStopAfterTool` files.

INHERITED FROM r0 and checked by the Gate 1 reviewer: the replay and its two callers, `reconcile.ts`, `scheduleIntake.ts`, `scheduledRun.ts`, the other stream consumers, the REPORTS issues; the reviewer executed the error rule, the bare JSON reading and `partsOf` in a scratch copy. `ending` was not part of that run.

INHERITED FROM SIZING: the other DOCS statements; `arg.saveSignatures` is set by no caller; Vertex documents ids for v1beta1 only.

Corrections to the sizing: three help texts name the routes, not one; "a tool with several text results" is occasional use because of after-tool workspace rules.

## Open items
**Q2 (new, error behavior; not decided here).** The last sentence of MC-16991 says that a reply Google blocks or breaks off "always counts as failed". The question it answers, and the brief of this revision, are about an *empty* answer after a tool. Read literally, the sentence also covers a reply whose last round has text and was then cut, for example half a sentence and `SAFETY`.
- **A (recommended, planned here): only when the last round has no text.** A cut reply with text stays finished, as on this route today with streaming on or off. Costs nothing; the user sees half a reply and no reason, as today.
- **B: also with text.** Text kept, failed, reason shown, rules after a reply do not run. It needs its own answer for `MAX_TOKENS`, which is an ordinary length limit. About 5 lines; the last case of T32 turns into a failure, plus one test and one mutant.

Everything else in this plan is the same under A and B. The answer is a `Kind: product ruling`.

The empty-reply rule after a tool is settled by MC-16991, early speech by MC-16990. The refused follow-up on Google follows R5, which extends MC-16762 (recorded for OpenAI).

No location survey is needed. Scratch in `plan3/`: this file, and `edit.py`, `edit2.py` and `edit3.py`, which made it from r1.
