STATUS: PLAN READY

## Summary
- **Stage A (requests):** one round loop runs Claude's tools for streamed replies and for batches. The two differ only in how a round is sent and read. It also covers in-band errors, remembered calls and the reverse-proxy fix.
- **Stage B (consumers):** a stream that fails goes through the same `throwError` as a refused request, and an empty new reply is removed. `v2RunLLM` survives a failed stream. Hybrid waits for the stopped call to be recorded.
- Tools run outside the batch poll's catch, so a batch result can never run them twice.
- Found on the way: after a Stop, today's batch poll never ends (its `enqueue` throws, the catch polls again, for up to 24 h). The new loop ends it.
- Also found: many callers drop a batch stream unread (translator, summaries, sub-tasks). The loop therefore starts on the first read, so no tool runs for a caller that is not listening.
- **Critical contract:** the owned Android record. It gets one exception: the record of a failed reply without any text is consumed at once, not after the next commit. The empty message then goes; if the consume is refused, it stays. **Gate 2 gets `opus-reviewer`.**
- One PR. The stages do not depend on each other to build, but A must not ship without B.
- No maintainer question is left. All reproducers are DESIGNED, NOT DEMONSTRATED.

## Changes from r3 to r4
| Topic | r3 | Now |
|---|---|---|
| Empty message of an owned reply | removed whenever the record was consumed, however late | the record is consumed at once, and the message goes only on that answer (B1 point 4) |
| Consume refused | the message was removed later | the message stays, as today: a known limitation |
| Code for it | `onReplyRecordGone`, a stored callback, `release` and `alt` handling, `blankReply.ts` | all gone; one local function in `index.svelte.ts` |
| Continue, reroll or send meanwhile | the late removal could delete a Continue's target | the chat is still held by the failed send, so none can start |
| In-band error, 2 s limit | the source stayed open and unread | the source is cancelled, so the record ends (A2 point 8) |
| Notice after the limit | "no second notice" | stated exactly; r3 gave a wrong reason (MC-3557 paragraph) |
| Source of the commit-order rule | MC-3556 | the header of `characterSaved.ts` |
| Tests | | removed or replaced: C10, C16 to C19, C21; extended: T54. Mutants: M59 replaced, M55 to M58, M60 and M65 adjusted, new M66 to M71 |

## Requirements and scope
Base for every statement: 4b7868e7c. Authority: issue #2998; MC-16720, MC-16721, MC-16750 to MC-16753 (product rulings); MC-3557, MC-3560; MC-091 for S3. The commit-order rule of owned records is in the header of `characterSaved.ts`, not in an MC entry.

**Routes of the streamed loop**

| Route | Tools today | After |
|---|---|---|
| Anthropic, AnthropicLegacy, ollama-cloud in Anthropic format, reverse_proxy, custom models and pinned connections in Anthropic format, NanoGPTMessages | offered | streamed loop |
| Bedrock | never offered (it returns before `body.tools` is set; each body is signed) | no loop; only the in-band error changes |

**Where batching is used:** Claude Batching on, not ollama-cloud, not a request with mid-chat system messages, not Bedrock. It applies with Response streaming on or off, because the result is a stream either way.

| Surface with batching on | After |
|---|---|
| Normal and group chat; Hybrid (Utility screen, Quick Chat, side chat, "Run now") | tools run |
| Lua `LLM` and `axLLM`; `v2RunLLM` | tools run, as on their unbatched path |
| Translator, memory summaries, emotion, image prompts, `simpleLLM`, v1 `runLLM`, sub-tasks, the nested `runLLM` tool | unchanged: they refuse a stream result and drop it. Nothing runs for them |
| Scheduled runs | unchanged: refused at preparation |

**User workflow:** Claude writes a sentence, calls tools (an approval card may open below the text) and goes on in the same reply. A finished call shows at once. Stop ends the reply at once. A failure shows once, in the place the setting names.

**Boundaries:** no tool is removed. Unstreamed requests are unchanged except for S3. Streamed replies without tools change only when they fail.

**Out of scope:** the Hybrid streaming switch (#3000), the OpenAI and Google loops, retries of the unstreamed path, showing redacted thinking in a stream.

## Approach and stages

## Stage A: reader, loop, batching, S3

### A1. The reader (`anthropicStreamRead.ts`)
1. **Blocks.** Keep an ordered list of content blocks beside the display text. The display text stays byte-identical.
   - `content_block_start` stores the block as received, every field included. This covers `redacted_thinking` and server-tool blocks.
   - `text_delta` and `thinking_delta` append; `signature_delta` sets `signature`; `citations_delta` appends to `citations`; `input_json_delta` appends to a side buffer.
   - `content_block_stop` closes the block; `message_stop` ends the message.
   - Unknown events, blocks and deltas are ignored. A delta for an unknown index changes only the text, as today.
2. **Tool input** is parsed once, when the turn is asked for. An empty buffer means the start block's `input`. A buffer that is not a JSON object leaves `input: {}` and is reported as raw text by call id.
3. **Verdict.** One function decides from the blocks, the stop reason and "ended". Batching uses it too (all blocks closed, ended).

| Verdict | When |
|---|---|
| `none` | no `tool_use` block |
| `run` | stop reason `tool_use`; or another or no reason, not listed under `skip`, with `message_stop` seen and every `tool_use` block closed |
| `skip` | any reason `isTruncatedFinishReason` knows, `refusal`, `pause_turn`, `server_timeout`, `schema_enforcement_failed`; or a `tool_use` block left open under a reason other than `tool_use` |
| `cut` | a `tool_use` block, but neither a stop reason nor `message_stop` |

4. **Errors.** A new optional io flag, set only by the live request. With it, an `error` event that is not retried as an overload makes `feed` return `'error'`, adds nothing to the text and exposes the message as `type: message`. Without it (the replay) nothing changes. `onFailed` is called in both.
5. `reset()` also clears blocks, buffers, the end mark and the error.

### A2. The round loop (new `claudeRounds.ts`, used by `anthropic.ts`)
**One loop, two sources.** Prefix, remembered calls, gates, Stop, failure and follow-up retry are the same rules for streaming and batching. Two loops would need every rule and test twice. A source offers two operations:
- `open`: send the current body once; answer "opened" or "refused with this text, may be repeated or not".
- `read`: read the opened round, optionally report partial text, and return its text, blocks, unparseable inputs, stop reason and verdict, or a failure.

The first round is opened before the loop, so a refused first request still returns `type: 'fail'` as today.

1. **Tool answering** moves out of the unstreamed branch into one shared function: append the assistant message, gate each block, call or refuse the tool, build the `tool_result`, encode the call.
   - The unstreamed path adds the encoded calls to `arg.additionalOutput` as now. The loop never touches `additionalOutput`.
   - For the loop only: a call with unparseable input is not run; it is answered with `is_error: true` and `{"INVALID_JSON": "<raw>"}`, as the docs say.
2. **A round:** read to its end, close an open thought, emit the text, report the usage, then follow the verdict.
   - `none`, `skip`: close. The last chunk carries the finish reason.
   - `cut`: fail with `language.errors.incompleteResponse`; no tool runs.
   - `run`: `beginToolRound`, the tools, `toolBlockGate`, retire a live owned record, then `open` the follow-up.
3. **Follow-up body:** the same body object with the assistant and result messages added. `system`, `tools`, `thinking` and existing `cache_control` marks stay; none is added. `stream` stays true when streaming and absent in a batch.
4. **Text.** `prefix` grows by the round's text, then a blank line if that text is not empty and does not end with one. Every later chunk is `prefix` plus the current round's text.
5. **Remembered calls (MC-16751).** With `rememberToolUsage` on, after each tool ends: if the run was stopped, end without a mark; otherwise encode the call, add it to `prefix` and emit `prefix` at once, before the next tool or the follow-up. This chunk carries no finish reason. Refused calls are not remembered, as today.
6. **Refused follow-up (MC-16750).** Status other than 200: the same request again, 1 s apart, up to `requestRetrys` more times. Then the reply fails with the server's answer. A thrown fetch fails at once. The body is not rebuilt, so no tool runs again. The streamed follow-up uses the new literal interceptor kind `anthropic_tool`.
7. **Overload inside a stream.** Same setting and notice as today, shown after `prefix`. The refetch sends this round's body. The retry count starts again each round and is shared with point 6. A refused refetch fails at once in round 1 and follows point 6 later.
8. **Failing.** One `fail(error)`:
   - Close an open `<Thoughts>` block. The kept text is `prefix` plus the last real partial, never the overload notice or a server's body.
   - Emit it only if it differs from the last chunk sent; "no chunk yet" counts as the empty text.
     - Nothing was sent: no chunk goes out, and a Continue is not rewritten.
     - The last chunk was the overload notice: the kept text goes out, **also when it is empty**. So the notice never stays, and the consumer sees a blank text.
   - **The source after an in-band error:**
     - Owned and not retired: read it to its end, ignoring the bytes, then raise the error. A cancel at once would end the record as `stopped`, and the native done notice (MC-3557) would not post. Waiting also means the record is closed when it is consumed.
     - The wait is at most 2 s and ends at once on a Stop. **After 2 s, cancel the source, then raise the error.** The native request is stopped and its record ends as `stopped`, so no record stays open behind a reply the user can already reroll or delete.
     - A source that fails during the wait changes nothing: the original error is raised, not the source's.
     - Unowned: cancel it and raise at once.
   - Report the usage. `markFailed` is called once per failed reply.
   - The round cap fails this way with `capError()`. `endStreamForGate` is not used: it would drop queued text.
9. **Stream shape.** `highWaterMark: 0`. The first `pull()` starts the loop and waits for it. A stored failure is raised only from `pull()` and only when the queue is empty (`desiredSize === 0`).
   - Raising it right after `enqueue()` loses the text behind `usageCapture.wrapStream`.
   - Starting on the first read means an ignored stream polls nothing and runs no tool.
10. **Stop.** `cancel()` sets a flag, wakes any wait, cancels the source and returns the loop's promise, which never rejects. If the loop never started, it only cancels the source; for a batch that means the one cancel request of A3 point 6. The flag and the abort signal are checked before each tool, mark and request.
    - Contract for #2999: abort the signal, then await `reader.cancel()`. When it settles, the running call has reported its step. The tool itself is not awaited.
11. **A tool that throws** fails the reply with its text kept. A plugin reload ends the send this way.

### A3. Batching (`anthropic.ts`)
1. **Creation:** one function for every round, the only fetch site with kind `anthropic_batching`. It uses a new `custom_id` per round and logs as today. In a later round:
   - a refusal is repeated as in A2 point 6, except status 408, 504 and 524. There a batch may already exist, and a repeat could be paid twice;
   - a thrown or timed-out creation, or a 200 without an id, fails at once for the same reason. The last one keeps `claudeBatchNoResultsUrl`.
2. **Polling:** a function that only waits and returns an outcome. Today's catch-and-poll-again stays inside it and covers only the status and results requests and their parsing. It never touches the controller and never calls a tool. The time limit (24 h and 10 min) starts with each batch.
3. **Outcomes**

| Result | Round 1 | Later rounds |
|---|---|---|
| `succeeded` | text as today, usage, verdict | same |
| `errored` | fails with `type: message`, as today | fails, text kept, not repeated |
| `expired`, time limit | fails with today's text | fails, text kept |
| `canceled` after a Stop | closes, as today | closes, text kept |
| `canceled` without a Stop | closes, as today | fails with `incompleteResponse`: a tool ran and the follow-up got no answer (MC-16750) |
| status or results request refused | fails, as today | fails, text kept |

4. **Text** of a round is built as today, `{{redacted_thinking}}` included. Blocks are the message's `content` array itself, so signatures go back unchanged.
5. **Usage.** `reportMessageUsage` runs for each `succeeded` result, before its tools.
   - Today no batch reports usage, so the statistics hold an estimate. Tool-free batches now show the real tokens.
   - The ledger stores tokens, not cost. The usage screen still prices them at the normal rate, so the shown cost is higher than the batch bill, as today.
6. **Stop**

| When | What happens |
|---|---|
| A batch is pending | One cancel request is sent at once. The reader is cancelled, so polling ends and `cancel()` settles without waiting for the cancel's answer |
| A tool runs | The call is recorded as stopped, `cancel()` settles, no batch is created. No cancel request: the last batch has its outcome |
| A follow-up is being created | The creation is aborted. If it still answers with an id, that batch is cancelled and not polled |
| Nobody reads the stream, then the signal is aborted | One cancel request. No poll, no tool |
| The signal is aborted but nobody cancelled the reader | One cancel request. As today: polling goes on and a finished text is delivered. No tool, no new batch |

   - **The abort listener belongs to one batch, not to the loop.**
     - Start: when the creation returns an id, in the shared creation function. If the signal is already aborted then, the cancel goes out at once. So it also works for a stream that is dropped unread.
     - End: it is removed when the poll function returns an outcome, whatever it is. A later Stop never cancels a finished batch.
   - The cancel request goes out once per batch, from the listener or from `cancel()`. It keeps today's rule: no signal, and no interceptor kind for a suppressed run (MC-7931).
   - The source comment says a finished result is applied after a Stop. No consumer does that today: normal chat, Hybrid and `collectStreamText` all cancel the reader. Correct the comment.
   - Known limitation, as today: a round 1 batch that ends `canceled` without a Stop closes as a finished reply and leaves an empty message.

### S3. Stored tool calls through a reverse proxy (`anthropic.ts`, one line)
The flattening returns nothing for a message whose first block is not text, so a remembered call becomes `null` entries on the next send. Keep such a message as its block array. This also repairs messages that begin with an image.

## Stage B: consumers

### B1. A failed stream in the chat (`process/index.svelte.ts`)
1. A rejected read, while the unit is not stopped, is remembered instead of rethrown. The loop ends and the existing `finally` settles the text as today. Errors of scripts and display flushes keep throwing as today.
2. **The `finally` stays as it is:** `delete interrupted`, `settleOwnedStreamEnd`, flush. The record is marked and watched as today.
3. After the `finally`, keep the Stop check first. Then, for a failed stream, up to and including `throwError` without an `await`:
   - If this is not a Continue, the reply is still there and it is blank, set its `data` to `''`. This drops script decoration and an empty thought block.
   - Call `throwError(message)`.
   - If this is not a Continue and the reply's `data` is still `''`, remove it (point 4). Return false.
   - "Blank" is judged on the last chunk's text **before** `trimUntilPunctuation` and before scripts. `modelText` is already trimmed and must not be used. Blank is: nothing, whitespace, or a `<Thoughts>` block (open or closed) with only whitespace. A remembered call or any thinking text is not blank.
   - `throwError` already does the rest: it obeys the inlay setting, joins the error to the call's own last reply, adds a message of its own when that reply is gone or not the last one, notes failure and alert, and shows a reload error only once.
   - **Setting on:** the error joins the emptied reply, so it is not empty and stays. No save can run between the settle and the join, so the commit that consumes the record already holds the error. The record is not consumed early here.
   - `sendChat` now resolves to false instead of rejecting, so `sendChatMain` raises no second dialog. `composerActions.svelte.ts` needs no change.
4. **Removing the empty message** (a local function in `index.svelte.ts`). The error is already shown. The held entry of the reply's key, read after the `finally`, decides:

| Entry | What happens |
|---|---|
| Anything except `awaiting-save` and `release`: none, `inflight`, or ownership refused (desktop, Node, groups, sends with tools) | no record belongs to this reply. The message is removed at once, in the same stretch, so the first save does not hold it |
| `awaiting-save` (the normal owned case), or `release` (an overloaded first attempt whose consume was refused) | call `consumeReply(key)` now and wait for its answer. `removed` (also for a missing record): remove the message. Any other answer: leave it |

   - **The removal:** find the message again with `resolveReply()` (the chat by its ids, the reply by its id). Only if its `data` is still `''`: splice it inside `withSupaRepoint`, the operation behind a user's own delete, mark the character for saving and refresh the view.
   - **The wait** is `raceAbort` with the send's signal and at most 1 s. After a Stop or after 1 s the message stays, and a late answer removes nothing.
   - **Order for an owned reply:**
     1. The `finally` runs as today: `interrupted` is deleted, the entry becomes `awaiting-save`, the waiter starts, and a hidden page requests its save.
     2. In the same stretch: `data = ''` and `throwError`.
     3. Consume, answer, removal.
     4. `sendChat` returns false. Its own end flushes a hidden page again, which saves the removal.
     5. The next commit makes the waiter consume a second time. The native side answers `absent`, there is no entry any more, and nothing happens. After a refusal, this second consume is the retry. An entry that was already `release` has no waiter; the next reconcile retries it.

**The send still counts as running during step 3.** `sendChat` releases the chat only after its body has returned. Until then a send, a Continue or a reroll into this chat is refused, and a reconcile that wants to write into it is deferred. So no other reply can hold or continue the empty message while the removal may still run.

| What happens during the one native call | Result |
|---|---|
| The user edits the message | it has text now, so it stays |
| The user deletes the message, the chat or the character | nothing is found |
| The user opens another chat | the message is still removed from its own chat |
| The user presses Stop | the wait ends, the message stays |
| The call never answers | after 1 s the message stays and the send ends |

**How long the empty message can be seen** (owned replies, setting off; it is behind the dialog)

| Case | Until |
|---|---|
| Normal | one native call. It normally ends before the 500 ms save debounce, so the first save has no empty message |
| Page hidden | the same. The save requested in the `finally` may still hold the message, the one at the end of the send does not |
| Consume refused or unanswered | it stays, as today, and the user can delete it. One line in the PR |
| The 2 s limit ran out first | often refused, because the native side needs a moment to stop. Then as above |

**What the user sees**

| Case | Setting off | Setting on |
|---|---|---|
| New reply, no text | one dialog; empty message removed (point 4) | one message holding the error |
| Only the overload notice was shown | as "no text" | same |
| New reply with text | text stays, one dialog | error joins the text |
| Continue, no text | message unchanged, one dialog | error joins the continued message |
| Group turn | as a new reply; the walk ends, as for a refused member request | same |
| Stop before text | unchanged: the empty message stays, no error | same |
| Reply deleted while streaming | nothing else removed, one dialog | the error gets its own message |

   - **Reroll:** the old reply left the path before the request and is not put back today, also not after a refused request. With the empty message gone, the end control brings it back, as after a refused request.
   - Off screen with the setting off, the failure chip no longer appears beside the dialog, as for a refused request.

### B2. `v2RunLLM` (`process/triggers.ts`)
Catch a rejection of `collectStreamingText`. Then the existing `refreshSubject()` check runs first, so a Stop or a gone chat still ends the trigger. Otherwise set the variable to `'null'` and go on.

Other callers checked: both Lua functions already turn a rejected stream into a failure result. v1 `runLLM` and `simpleLLM` never read a stream. No other change is needed.

### B3. Hybrid Stop (`utilityConversation.svelte.ts`, `readStream`)
Batching puts a tool loop inside a stream that Hybrid reads. On Stop, `readStream` returns without waiting, so the reply can be stored before the stopped step is recorded. Keep the promise of `reader.cancel()` and await it after an abort, for at most 1 s (`raceAbort` with `timeoutMs`), so a plugin stream whose cancel never settles cannot hold the run. #2999 needs the same wait.

`failedTurn` does not change: a failed Hybrid turn keeps its text and shows the error in the turn. The inlay setting does not apply there.

## Expected files
| File | Stage | Change |
|---|---|---|
| `src/ts/process/request/anthropicStreamRead.ts` | A | A1 |
| `src/ts/process/request/claudeRounds.ts` (new) | A | loop and shared tool answering |
| `src/ts/process/request/anthropic.ts` | A | two sources, poll function, S3 |
| `src/ts/process/index.svelte.ts` | B | B1 |
| `src/ts/nativeReply/characterSaved.ts`, `src/ts/nativeReply/ownedStream.ts` | B | comments only, see below |
| `src/ts/process/triggers.ts` | B | B2 |
| `src/ts/process/utility/utilityConversation.svelte.ts` | B | B3 |

**Comments that become false:**
- The header of `characterSaved.ts` says a reply may be consumed *only* in the callback of a commit that covers it. Add the exception and its reason: a failed reply without any text is consumed at once, because there is no text for a commit to protect.
- The comment of `settleOwnedStreamEnd` says the same about its record. Point to the exception there.

`blankReply.ts` is not worth a file: the removal is a few lines and uses the reply lookup that `sendChat` already has.

Tests in `src/ts/process/request/`:
- Stage A, new: `claudeToolStream.test.ts`, `claudeBatchTools.test.ts`.
- Stage A, changed: `anthropicStream`, `bedrockStream`, `streamReplayParity`, `usageStreams`, `usageNonStream`, `nativeReplyProviderStreams`, `tests/interceptorChannels`; also `process/tests/toolLoopBound.svelte`.

Stage B tests:
- `process/tests/`: `sendChatInlineError`, `sendChatInterrupted`, `sendChatOwnedStream`, `replyMarks`, `replyNotice`.
- `process/triggerOriginWrites`, `utility/tests/utilityConversation`.

Not changed: `toolLoop.ts`, `streamReplay.ts`, `streamReplayProviders.test.ts`, `usageCapture.ts`, `latestSnapshot.ts`, `composerActions.svelte.ts`, `pageState.ts`, `reconcile.ts`, `saveOnHide.ts`, `src-tauri/**`, `src/lang/*`. The four existing source files checked use CRLF; keep each file's endings. The scan in `interceptorChannels.test.ts` accepts only literal kinds.

## Invariants and compatibility
- **I1** The assistant message of a tool turn holds every block, in order, with `thinking`, `signature` and `data` byte for byte.
- **I2** A tool runs at most once per `tool_use` block, whatever is retried or polled afterwards.
- **I3** Every `tool_use` sent back has exactly one `tool_result`, all in the next user message.
- **I4** Text and marks shown once are a prefix of every later chunk, except while the overload notice shows, which follows `prefix`.
- **I5** The display text of a stream without an error equals today's, for every way the bytes are split.
- **I6** `cancel()` settles only after the loop has ended, and never rejects.
- **I7** A replayed record gives today's text, error rows included.
- **I8** Unstreamed requests are unchanged, except S3.
- **I9** A stream nobody reads starts no poll, tool or follow-up. For a batch, an abort still sends its one cancel request.
- **I10** Only a new reply of a failed stream is ever removed; never a continued message, never after a Stop.
- **I11** One failure is shown once.
- **I12** The empty message of an owned reply is removed only after its record is gone. A reply with text, or with an error block in it, is consumed only after its commit, as today.
- **I13** A cancel request names only a batch that has no outcome yet.
- **I14** The page never raises an in-band error and leaves the owned request running.

No persisted format changes. Stored replies gain `<tool_call>` marks that unstreamed replies already store. `.bin` and `.rtb` are untouched (MC-175, MC-350).

**MC-3557** (the native done notice still posts for an in-band error)
- *The server closes within 2 s (the normal case):* it posts as today, because the source is not cancelled. The reply can be retried. Only the live place of the error changes.
- *The limit ran out:* the record ends as `stopped`, and the native side never posts a notice for that. For a failed reply the page never posts a system notification of its own either, in any case. It shows the error (dialog or error block), sets the error mark of a chat that is not on screen, and closes the keep-alive card as failed if it runs. So the failure is reported once, by the page, but a hidden page gets no done notice. Round 2 expected the page to post one; the source says no.
- *The server closes in the same moment as the cancel:* the native side may post its done notice. There can never be two, because the page posts none.
- A recovered reply has no live alert, so it keeps the error text.

**Owned Android records: the changed critical contract**

*Rule today* (header of `characterSaved.ts`): a reply's record is consumed only in the callback of a commit that covers the reply. Mark, target, flush and consume keep that order for every reply that has text or an error block.

*The one exception:* a new reply of a failed stream that is still `''` after the error was shown is consumed at once.

*Why no text is at stake:* the rule protects text that is only in memory. Here the page has read the request to its end (after the 2 s limit: up to the error event, and nothing behind it is used) and found nothing to keep.
- What a replay could still place is the error itself (`Error:Overloaded`) as a finished reply, with the card's output trigger. That is the failure this plan prevents.
- If the page's read broke while Rust still writes, the consume answers `live:` and the message stays.
- One loss is not new: if native events never reached the page, the record could hold text the page did not see. Today that record is consumed after the next commit all the same.

*Why the removal waits for the answer:* after a restart only the message tells the reconcile that a record was handled. Removing the message while the record is on disk brings the error back as a reply.

| The app dies | On disk | Next launch |
|---|---|---|
| before the consume, no commit since the reply's end | no message, or an unfinished one with `interrupted`; the record | placed once, as today |
| before the consume, after a commit (a hidden page saves at once) | the empty message, not `interrupted`; the record | `present`: nothing is written, no trigger runs |
| after the consume, before the next save | the chat as last saved, at most with an empty message or the overload notice; no record | nothing comes back, also not the error, which was shown before |
| after that save | neither | nothing |
| after a refused consume | as the first two rows | as the first two rows |

*What the held entry says:*

| Moment | Entry | A reconcile pass |
|---|---|---|
| during the call | `awaiting-save` | leaves the record alone |
| after `removed` | none | finds no record. A pass that listed it a moment earlier can no longer read it and places nothing |
| after `live:` or an I/O error | `release` | consumes it. So does the next commit's callback |
| after `unreadable:` | none | reports it once, as today |

   - One side effect exists today at the later consume too: if the listing was taken just before the call and the record failed without a single byte, the pass shows its "failed" note although the user saw the error.

*After the 2 s limit* (replies with text, and the setting on)
- The cancel reaches the native side before the user can act. When its request has stopped, it sends an event that no reader takes, and that starts a reconcile.
- The commit then consumes a closed record. If the native side was slower than the commit, the answer is `live:`, and that same event makes the reconcile consume the record. On a hidden page this happens on the return to visible, which is before the user can reroll or delete anything there.
- **What remains:** the app dies between the commit that saved a reroll or a delete and the consume right after it. This window exists today for every reply, and so does a consume that keeps failing with an I/O error. After the limit it does less harm: a `stopped` record is placed as an interrupted partial, and no output trigger runs.
- If the cancel call itself is lost, the record closes when the server does, and the same event cleans it up.

- A normal tool chat owns no record, because the grant is offered only when no tool is listed. Batching never binds one.
- **Reviewers:** Gate 2 is `opus-reviewer`. It checks by name: the exception, the failure scenario "record still on disk, message gone", and the cancel after 2 s.

**Restrictions this plan adds** (weighed against MC-8040)

| Restriction | Prevents | Affects | Less restrictive alternative |
|---|---|---|---|
| No tool on `skip` or `cut` | a half-written or withdrawn call acting on the user's files | a reply cut at the token limit; its text stays | run on any reason. Rejected: the docs say to run on `tool_use`. Unknown reasons still run |
| Unparseable input is not run | a tool running without its arguments | rare; Claude is told and can call again | none without guessing |
| No loop on Bedrock | a follow-up with a wrong signature | nobody: no tools are offered there | sign each round, together with offering tools |
| No repeat of a batch creation after 408, 504 or 524 | paying for two batches | rare; the reply fails with its text | repeat and accept a possible second charge |

## Acceptance scenarios
| # | Scenario | Source |
|---|---|---|
| S1 | One call, several calls, a call with empty arguments: run, answered, the reply goes on | issue 1 |
| S2 | Signed, empty-signed and redacted thinking go back unchanged | issue 2 |
| S3 | Text before a call stays, over several rounds | issue 3 |
| S4 | Round cap, Stop, token budget order and usage totals match the unstreamed path | issue 4 |
| S5 | A refused follow-up is repeated without the tools, then fails with the text kept | MC-16750 |
| S6 | An overload in a later round keeps the text and runs no tool again | issue 4 |
| S7 | An in-band error fails the reply, on every Claude route | issue 5 |
| S8 | Token limit, cut stream, other reasons and bad JSON follow the verdict table | issue 1, 4 |
| S9 | After Stop the stopped step is recorded before `cancel()` settles | #2999 rule |
| S10 | Recovered records read as today | MC-3557, MC-3560 |
| S11 | A finished call is in the reply after a Stop; a running one is not | MC-16751 |
| S12 | Batched tools: rounds, Stop, results, usage | MC-16753 |
| S13 | A failed stream leaves no empty message and obeys the setting | MC-16752 |
| S17 | The error of a failed reply never comes back as a reply after a restart, also not after a reroll or a delete, and no trigger runs for it. Excepted is the window named under "What remains", which exists today | the owned-record contract; Gate 1 round 1 finding 1, round 2 finding 1 |
| S14 | A card's LLM effect survives a failed stream | Orchestrator, grill 5 |
| S15 | A proxy chat with a remembered call sends no `null` | S3 fix |
| S16 | The unstreamed loop is unchanged | scope |

## Required tests
Pre-fix base for all: 4b7868e7c. **Every reproducer is DESIGNED, NOT DEMONSTRATED**; the implementer must show each pre-fix failure. "Guard" means a compatibility guard that may pass before and after.

Fixtures follow the event order of Anthropic's streaming docs: `message_start`; a text block with start, `ping`, deltas and stop; `tool_use` with `input: {}`, an empty first `partial_json`, split pieces and stop; `message_delta`; `message_stop`. Batch fixtures are JSONL lines with `custom_id` and `result`. The downloaded docs hold no batch page, so that shape comes from the existing `usageNonStream` fixture and the code. Shapes Anthropic does not send are labelled synthetic in the title. `sleep` is mocked; no provider request is made.

### Stage A, streaming (`claudeToolStream.test.ts` unless named)
| Id | Scenario | Class | Expected pre-fix failure | Fixture and assertion |
|---|---|---|---|---|
| T1 | S1 | reproducer | tool never called, 1 request | Text and one call, then `done`. One call with parsed input; second body has `[text, tool_use]` and `tool_result`, `stream: true`, same `system`, `tools`, `thinking`, cache marks; final text `Let me look.\n\ndone` |
| T2 | S1 | reproducer | tool never called | Two calls, one not offered. One user message, results in order, the second refused and not routed |
| T3 | S1 | reproducer | tool never called | Only `partial_json: ""`, and no delta at all: tool gets `{}` |
| T4 | S2 | reproducer | no second request | Summarized thinking, empty thinking with signature, `redacted_thinking` with an estimate delta, a call. Blocks deep-equal; signatures contain `+/=`; one read, and every byte its own read |
| T5 | S3 | reproducer | text ends after round 1 | Two tool rounds with marks. Exact final text; every later chunk starts with the earlier text |
| T6 | S4 | reproducer | one usage report, no tool | Two rounds; round 1 usage before `callTool`; the sum is right |
| T7 | S4 | reproducer | A2 row: 0 calls, no error | `toolLoopBound`: kind A2 in `LOOPS` and in "Stop after a failed head". 25 rounds, 26 requests, Stop between blocks |
| T8 | S5 | reproducer | tool never called | Follow-up 500 then 200, `requestRetrys: 1`: one tool call, 3 requests |
| T9 | S5 | reproducer | closes without error | Follow-up always 500: rejects with the server body, last chunk is the kept text, one tool call, `2 + requestRetrys` requests, no alert from the request code |
| T10 | S6 | reproducer | tool never called | Overload in round 2, then `done`: one tool call, same body, notice and final text start with round 1's text |
| T11 | S7 | reproducer | last chunk `aError:Bad thing` | Through `requestChatDataMain`: text and error in one read. Last chunk `a`, then a rejection naming `Bad thing` |
| T12 | S7 | reproducer | tool never called | Error in round 2; error after a complete call in round 1. Text kept, round 1 usage kept, no tool in the second case |
| T13 | S7 | reproducer | error or body is the reply text | Update four rows of `anthropicStream` (setting off, no retries, cap, failure status), O5 of `nativeReplyProviderStreams`, two rows of `usageStreams`. Each rejects; `markFailed` once. Move the error row out of the frozen-equivalence corpus |
| T14 | S7 | reproducer | text holds `Error:` | `bedrockStream`: an exception frame rejects, text `a` |
| T15 | S8 | guard | none | `max_tokens` inside the input; `refusal` with a closed call. No tool, closes, reason on the last chunk |
| T16 | S8 | reproducer | closes without error | Ends after the call without `message_delta` or `message_stop`: rejects with `incompleteResponse`, no tool |
| T17 | S8 | reproducer | tool never called | Synthetic: `end_turn` with a closed call runs; no reason but `message_stop` runs; `end_turn` with an open call does not |
| T18 | S8 | reproducer | no second request | A good call and one with cut JSON under `tool_use`: the good one runs, the other gets `is_error` and the raw text |
| T19 | S9 | reproducer | tool never starts | `toolLoopBound`, through `requestChatDataMain`: `callTool` races a never-ending promise with the real `raceAbort`, then the real `reportToolStep`. Abort, await `reader.cancel()`: the step is recorded, no further request |
| T20 | S9 | guard | none | Cancel without an abort while the source is open; the source delivers a full tool turn on cancel. Settles, no tool, no follow-up, no unhandled rejection |
| T21 | S10 | guard | none | `streamReplayProviders`: one new row, a body with thinking and a call gives text only; existing rows unedited |
| T22 | S10 | reproducer | live text holds `Error:` | `streamReplayParity`: live rejects after `abc`; the replay still gives `abcError:Bad thing` |
| T23 | S10 | reproducer | log is `fetch` only | `nativeReplyProviderStreams`: fetch(owned), consume, fetch(unowned) |
| T24 | S7 | guard | none | `bedrockStream`: a `tool_use` block makes no second request |
| T25 | S15 | reproducer | `messages` holds `null` | `reverse_proxy`, history with a mark: no `null`; call and result are block arrays; text stays a string |
| T26 | S16 | guard | none | Unstreamed `[thinking, text, tool_use]`: body and `additionalOutput` as at the base |
| T27 | new kind | reproducer | kind never seen | `interceptorChannels`: row `anthropic_tool` |
| T28 | S11 | reproducer | tool never called | Two calls, the second held. The last chunk ends with the first mark while the second runs; after abort and cancel, no request. Run again with an abort but no reader cancel: the stream closes and the last chunk still holds only the first mark |
| T29 | S11 | reproducer | tool never called | `rememberToolUsage` off: tools run, no mark in any chunk |
| T30 | S7 | reproducer | thought left open, or `Error:` inside it | An error inside a thought: last chunk ends with `</Thoughts>`, then rejects. An error before any text: rejects with no chunk |
| T31 | S9 | reproducer | loop still waiting | `sleep` never resolves during the overload wait: `cancel()` settles, no second fetch |
| T53 | S6, S13 | reproducer | the server body is the last chunk, the stream closes | Overload before any text, and the refetch is refused. Chunks are the notice, then `''`; then it rejects with the server's answer. A variant whose refetch opens and then sends an error before any text ends the same way |
| T54 | S7, S10, S17 | reproducer | text holds `Error:` | `nativeReplyProviderStreams`, owned, error event while the source stays open. (a) It ends after 1 s: no rejection before that, source not cancelled. (b) It never ends: after 2 s of fake time the source is cancelled once, then the reply rejects. (c) It fails during the wait: rejects. Every rejection names the message of the error event. Unowned: cancelled, rejects at once |

### Stage A, batching (`claudeBatchTools.test.ts` unless named)
| Id | Scenario | Class | Expected pre-fix failure | Fixture and assertion |
|---|---|---|---|---|
| T40 | S12 | reproducer | tool never called, one batch | `useStreaming: false`; signed thinking, text, one call; then `done`. Two creations with different `custom_id`, blocks deep-equal, no `stream` field, final text with the mark between |
| T41 | S12 | reproducer | tool never called | Second creation 500, then 200: one tool call, results of batch 1 fetched once. Separately, a tool that throws: rejects, results still fetched once |
| T42 | S12 | reproducer | closes after round 1 | Later creation: always 500; 504; a throw; 200 without an id. Rejects with text kept; `1 + requestRetrys` creations for 500, one for the others |
| T43 | S12 | reproducer | no second batch | Round 2 `errored`, `expired`, `canceled`: each rejects with round 1's text kept, one tool call |
| T44 | S12 | guard | none | Round 1 `errored` and `expired` reject with today's text; `canceled` closes; `max_tokens` with a call closes and runs nothing |
| T45 | S12 | reproducer | polls go on after the cancel | Abort and cancel while pending: settles, one cancel request, no further poll. The cancel's answer never arrives, and `cancel()` still settles |
| T46 | S12 | reproducer | tool never starts | Stop while a tool runs: stopped step recorded before `cancel()` settles, no second creation, no cancel request for batch 1. Separately, a Stop while batch 2 is pending: one cancel, for batch 2 only |
| T47 | S12 | reproducer | no second creation | Stop while the second creation is open and it still answers with an id: one cancel for that id, no poll |
| T48 | S12 | guard | none | Abort without a reader cancel; the batch ends with text and a call: text delivered, stream closes, no tool |
| T49 | S12 | reproducer | meter empty | `usageNonStream`: a tool-free batch reports its usage once. In `claudeBatchTools`: two rounds, round 1 reported before `callTool` |
| T50 | S12 | reproducer | no second batch | Mocked `sleep` moves a fake clock: each batch takes 13 h. No timeout; a batch over the limit rejects |
| T51 | I9 | reproducer | status is polled | A batch stream that nobody reads: after several turns of the event loop, only the creation was sent and no tool ran. Then the signal aborts: exactly one cancel request, still no status request |
| T52 | S12 | guard | none | A status request that throws once is polled again; the reply arrives |

### Stage B
| Id | Scenario | Class | Expected pre-fix failure | File, fixture and assertion |
|---|---|---|---|---|
| C1 | S13 | reproducer | rejects, empty message stays | `sendChatInterrupted`, no owned record: failure before a chunk, setting off, with an old reply detached as in a reroll. Message gone, `alt` unchanged and `endTarget` names the old reply, one alert, resolves false |
| C2 | S13 | reproducer | rejects, empty message stays | `sendChatInlineError`: setting on: exactly one new message, with the reply's id, holding only the error; no alert. Also when the only text was `<Thoughts>\n` |
| C3 | S13 | reproducer | rejects, no error block | Same file: setting on, partial text: the error joins the text |
| C4 | S13, MC-16750 | reproducer | rejects | Same file: setting off, partial text: text kept, one alert, resolves false, output trigger and voice not called. Update "is removed when reading the stream fails" |
| C5 | S13 | reproducer | rejects | Continue, no chunk: setting off, message byte-identical; setting on, error joined |
| C6 | S13 | reproducer | message stays | Whitespace, `<Thoughts>\n`, `<Thoughts>\n</Thoughts>`, and blank text that a script decorates: removed. Thinking text, or only a mark: kept. "Remove incomplete response" on and a text without punctuation: kept |
| C7 | S13 | reproducer | empty member message stays | Group, second member fails before text: first reply intact, third does not speak |
| C8 | S13 | guard | none | Stop before text: message stays, no alert |
| C9 | S13 | reproducer | rejects | Reply deleted, then the read fails: other messages intact, one alert |
| C10 | S13 | reproducer | rejects; the message never leaves | `sendChatOwnedStream`, setting off, owned stream fails without text, the consume held open, no commit landed. The dialog is up, the consume was called once, the message is still there. It answers: the message is gone, a new save mark was made, the send resolves false. Then a commit lands: a second consume answers `absent`, the chat does not change. Again with a `release` entry left by an overloaded first attempt: same order, but no waiter, so no second consume. Update the transport-failure row |
| C11 | S13 | reproducer | rejects, chip beside the dialog | `replyMarks`, `replyNotice` T19b: setting off, dialog and no chip; setting on, chip and no dialog; the mark is `error` in both |
| C12 | S13 | reproducer | rejects | A stream that fails with the reload error after it was already reported: no alert, resolves false |
| C13 | S14 | reproducer | the trigger rejects | `triggerOriginWrites`: `v2RunLLM` with streaming on and a rejecting stream: variable `'null'`, the next effect runs |
| C14 | S14 | guard | none | Same, aborted before the stream rejects: variable not written, next effect does not run |
| C15 | S9 | reproducer | stored turn lacks the step | `utilityConversation`: a stream whose `cancel()` records the stopped step after some microtasks. The stored turn holds it. A cancel that never settles ends within 1 s of fake time |
| C16 | S17 | guard | none: the base never removes the message. It must fail under M55 | As C10 with the page hidden: a commit lands while the consume is held open, and the app dies. Restart: take the chat as committed, clear `held` and the probes, list the record as `done` with status 200 and an overload body. Run the real `createReconciler` with the real `applyRecoveredStreamReply`. No message is added, the output trigger is not called |
| C17 | S17 | reproducer; its restart part cannot run on the base | the reply is still running after 2 s | Setting off with text `a`, and setting on without text. The streamed result is the real round loop over a fake owned response that sends an error event and stays open. The fake record is `live` until the response is cancelled (then `stopped`) or its server closes (then `done`). After 2 s the send ends. A commit lands. The user rerolls; in a second run the user deletes the message. A second commit saves that. The server closes (its end event asks for a reconcile only if the source was cancelled, as in the app), then the app restarts as in C16: nothing is added, no trigger runs. One variant: the native side stops only after the commit, so the first consume answers `live:`; the reconcile that its stop event requests consumes the record before the reroll |
| C18 | S13 | reproducer | rejects; the message never leaves | As C10, while the consume is held open: a send and a Continue into this chat are refused. The user edits the text: it stays. The user deletes the message, or the chat: nothing throws. A Stop: the message stays and the send ends. No answer at all: after 1 s of fake time the send ends and the message stays; then a Continue is pressed and the late answer arrives before its first chunk: the Continue's text is stored in that message |
| C19 | S13, S17 | reproducer | rejects, no error block | Owned, setting on without text, and setting off with text: no consume before a commit. The chat as that commit sees it already holds the error or the text. The restart of C16 adds nothing |
| C20 | S13 | reproducer | rejects, the message stays | A stream that sends the overload notice, then `''`, then fails: setting off, no message with the notice is left, one alert; on a Continue the old text is back |
| C21 | S13, S17 | reproducer | rejects | As C10, the consume answers `live:`, an I/O error, `unreadable:`: one dialog, the message stays, the send resolves false. The next commit consumes once more, and the message still stays |

The restart in C16, C17 and C19 is simulated: it proves the page's rules, not a real Android kill. If the mocks of `sendChatOwnedStream` do not allow the real loop, C17 may run in `nativeReplyProviderStreams` with a stand-in for the apply step that keeps its presence rule; say so in the test. The replay text may come from the real `replayStreamRecord` or, if the suite's mocks prevent it, from a stub returning `Error:Overloaded`; say which in the test.

Mocks prove nothing about a live provider or a native backend.

## Mutants to kill
| # | Break one rule | Must fail |
|---|---|---|
| M1 | drop `signature_delta` | T4 |
| M2 | drop `redacted_thinking` | T4 |
| M3 | skip a thinking block with empty text | T4 |
| M4 | skip a call with an empty input buffer | T3 |
| M5 | parse input at each delta (the first piece must not be valid JSON) | T1 |
| M6 | keep only the last `tool_use` | T2 |
| M7 | `stream: false` in the follow-up | T1 |
| M8 | omit `prefix` from later chunks | T5 |
| M9 | put marks into `additionalOutput` in the loop | T5 |
| M10 | report usage after the tools | T6, T49 |
| M11 | leave out `beginToolRound` | T7 |
| M12 | leave out the gate before each block | T7 |
| M13 | answer the calls again on a follow-up retry | T8, T41 |
| M14 | close instead of fail when the follow-up stays refused | T9 |
| M15 | clear `prefix` on an overload | T10 |
| M16 | raise the error without waiting for an empty queue | T11 |
| M17 | append `Error:` text live | T11 |
| M18 | remove the `Error:` text without the live flag | T22 |
| M19 | show the failure body as text | T13 |
| M20 | treat `max_tokens` as `run` | T15 |
| M21 | treat `cut` as `none` | T16 |
| M22 | run only on `tool_use` | T17 |
| M23 | run a call with unparseable input | T18 |
| M24 | `cancel()` returns nothing | T19, T46 |
| M25 | ignore the cancel flag before a tool or request | T20 |
| M26 | do not retire the owned record | T23 |
| M27 | let Bedrock enter the tool step | T24 |
| M28 | restore the empty return in the flattening | T25 |
| M29 | send marks only when the follow-up is accepted | T28 |
| M30 | mark a call that was stopped | T28 |
| M31 | mark without `rememberToolUsage` | T29 |
| M32 | leave the thought open on failure | T30 |
| M33 | emit an empty chunk on a failure before text | T30 |
| M34 | leave the wait uninterrupted on cancel | T31 |
| M35 | answer tools inside the poll's catch | T41 |
| M36 | repeat a creation after 504 or a throw | T42 |
| M37 | treat a later `canceled` without Stop as a normal end | T43 |
| M38 | keep polling after `cancel()` | T45 |
| M39 | await the cancel request in `cancel()` | T45 |
| M40 | do not cancel a batch created during a Stop | T47 |
| M41 | one time limit for all rounds | T50 |
| M42 | start the loop in `start()` | T51 |
| M43 | remove the message before `throwError` | C2 |
| M44 | keep the empty message | C1 |
| M45 | remove a continued message | C5 |
| M46 | judge blank by the stored text | C6 |
| M47 | count a mark or thinking text as blank | C6 |
| M48 | rethrow after `throwError` | C4 |
| M49 | call `alertError` directly instead of `throwError` | C2, C12 |
| M50 | set `'null'` before `refreshSubject()` | C14 |
| M51 | remove the catch in `v2RunLLM` | C13 |
| M52 | do not await the cancel in `readStream` | C15 |
| M53 | await it without a limit | C15 |
| M54 | remove the message after a Stop | C8 |
| M55 | remove the message without waiting for the consume's answer | C10, C16 |
| M56 | remove the message although the consume was refused | C21 |
| M57 | show the error only after the consume | C10 |
| M58 | remove without checking that the text is still `''` | C18 (edit) |
| M59 | wait for the commit instead of consuming at once | C10 |
| M60 | do not mark the chat after the removal | C10 |
| M61 | judge blank by the trimmed `modelText` | C6 |
| M62 | send no chunk when the kept text is empty, also after the notice | T53 |
| M63 | attach the batch's abort listener when the loop starts | T51 |
| M64 | keep the listener after the batch's outcome | T46 |
| M65 | cancel the owned source at once on an in-band error, or raise before it ends | T54 |
| M66 | consume a failed reply with text or an error block at once | C19 |
| M67 | wait for the consume without a limit | C18 |
| M68 | remove the message on a late answer | C18 |
| M69 | leave the source open after 2 s | T54, C17 |
| M70 | treat a `release` entry as "no record" | C10 |
| M71 | raise the source's own failure instead of the error event | T54 |

## Risks and trade-offs
- **A failed reply is louder.** Users who saw `Error:Overloaded` inside a reply now get a dialog, or an error block with the setting on.
- **`sendChat` resolves to false for a failed stream instead of rejecting.** `/multisend`, the `.po` job, autopilot and the composer already treat false as a failed send. A `.po` job then ends as after a refused request instead of rejecting.
- **A batch created by a request that a Stop cut off** can keep running, because its id never arrived. True of round 1 today.
- **Long batches:** each round can take up to 24 h with the app open. MC-16753 accepts this.
- **A Stop within milliseconds of a tool's end** can still miss the mark: the call is encoded, or the chat is busy with a script pass, when the reader is cancelled.
- **No key rotation in a follow-up:** a rate-limited follow-up fails after its retries. Also true of OpenAI and Google.
- **Unstreamed Claude can still run tools twice** when a follow-up fails, because the wrapper repeats the whole request.
- **An empty message can stay** when the consume is refused, or when the app dies between the consume and the next save. Today it always stays. Retrying the removal later is what round 2 rejected.
- **An in-band error on Android** appears when the server closes the stream, as today, or after 2 s. After 2 s the request is cancelled, so a hidden page gets no done notice for that reply.
- **A failed send without text holds its chat a little longer:** one native call, at most 1 s.
- **Cancel without an abort** while a tool runs settles only when the tool ends.
- **Android in the background:** a frozen page pauses the loop and the polling, as today.
- **No live Claude check is planned.** A real run needs the maintainer's consent; recommended once before the release, with thinking on and one tool, streamed and batched.

**One PR** stays sensible. Stage A alone would make failures loud while empty messages and stopped triggers remain. The files of the stages do not overlap, so they fit two coders one after the other, in either order, with one Gate 1 and one Gate 2.

## Finding dispositions
**Gate 1 round 2** (`g1r2/result.md`)

| Finding | Disposition |
|---|---|
| 1 error comes back after the 2 s limit | ADDRESSED: the source is cancelled when the limit runs out. A2 point 8, I14, "After the 2 s limit"; T54, C17; M69. Both wrong sentences are gone, and the remaining window is named and compared with today |
| 2 the late removal can delete a Continue's target | ADDRESSED: the removal is no longer late, and the chat stays held until it has run or given up. C18 (Continue refused; Continue after an unanswered consume); M67, M68 |
| 3 EDITORIAL, `inflight` missing in the entry table | ADDRESSED: the table now says "anything except `awaiting-save` and `release`"; M70 |
| 4 EDITORIAL, "not a Continue" missing at the removal | ADDRESSED: B1 point 3; C5, M45 |
| Simpler path | ADOPTED instead of the r3 mechanism, not beside it. Its "cheap check that no other reply holds the chat" is not a separate check: the send's own hold on the chat gives it |
| Source failing during the wait | ADDRESSED: A2 point 8; T54 (c), M71 |
| Citation of MC-3556 | ADDRESSED: corrected everywhere |
| Page posts its own notice after the limit | REBUTTED: `announceReply` posts no system notification for a failed reply, only a chip when no dialog was raised. The plan states what the user gets instead |

**Gate 1 round 1** (`g1r1/result.md`), one line each
- 1, removed reply comes back: ADDRESSED, now by the r4 rule (C16, C17).
- 2, batch abort listener: ADDRESSED, accepted in round 2 (T46, T47, T51; M40, M63, M64).
- Missing test after only the notice: ADDRESSED (T53, C20; M62).
- Gate 2 reviewer: ADDRESSED, `opus-reviewer`.
- Raw value for the blank test: ADDRESSED (C6, M61).
- Does a failure cancel the source: ADDRESSED: an unowned one at once, an owned one after 2 s (T54; M65, M69).
- Round 1 `canceled` without a Stop: ADDRESSED, known limitation, one line in the PR.
- Optional test merges: left to the implementer; the assertions stay.

## Premises
**REOPENED** (read at 4b7868e7c, or in the downloaded docs):
- `anthropic.ts` (URL, flattening, batching branch, both HTTP branches) and `anthropicStreamRead.ts`.
- `toolLoop.ts` gates; `callOnClient` and `callMCPTool` (a stopped call reports its step after the race settles); `encodeToolCall`.
- `usageCapture.ts` (pass-through with `highWaterMark: 0`, inner cancel returned), `usageMeter.ts`, `usageCost.ts` (cost is computed for display from tokens).
- `request.ts`: a request without its own tool list gets all tools, in every mode; the grant is offered only without tools.
- `index.svelte.ts`: `throwError`, the streaming branch, the outer `sendChat`, both recovered-reply functions. `composerActions.svelte.ts`: `sendChatMain`, `regenerate`. `replyMarks.ts`, the sound rule in `replyNotice.ts`.
- `ownedStream.ts`, `pageState.ts`, `characterSaved.ts`, `reconcile.ts`, and the native pump in `globalApi.svelte.ts`. Again for r3 and r4:
  - `targetStateOf` and `applyRecoveredStreamReply`: a present message without `interrupted` is only marked and held.
  - `consumeReply`: `removed` and `absent` both resolve; the reconcile consumes a `release` entry on the next pass that no longer lists the record as live.
  - `reply_store.rs` `remove` refuses a live record; `streamed_fetch.rs` writes the end before its event.
  - Cancelling the source calls `abandonNative` and drops the page's event queue. The native side then writes the `stopped` end and sends a `stopped` event, which finds no queue and asks for a reconcile. The reconcile runs only on a visible page.
  - `reply_notice.rs` posts for `done` and for a transport failure, never for `stopped`. `announceReply` posts no system notification for a failed reply.
  - `sendChat` holds the chat until its body has returned, then flushes a hidden page. `sendAdmission.ts` and `applyRecoveredStreamReply` both respect that hold. `raceAbort` never delivers a late answer unless asked.
  - `settleNativeReplyInflight` and `forgetOwnedStream` do nothing for a key without an `inflight` entry.
- `messageActions.svelte.ts` `deleteNow`, `withSupaRepoint`, `saveOnHide.ts`, and the 500 ms save debounce.
- `utilityConversation.svelte.ts`: `readStream`, `settleTurn`, `persistSettled`. `subRun.ts`, `schedulePrepare.ts`.
- `triggers.ts` and `scriptings.ts` stream callers; `pluginReload.ts`, `bodyInterceptors.ts` (a reload refuses a follow-up POST, not a status GET).
- `isLastCharPunctuation` accepts `>`, so "remove incomplete response" does not cut a trailing mark.
- Existing tests that pin a rejecting `sendChat`: only the four rows named in C4, C10 and C11 come from a failed read; the others throw elsewhere.

**INHERITED from r1:** the documentation reading for the verdict table and fixtures; the `openAI` and `google` loop comparison; the list of tests that pin error text; no shipped model selects NanoGPTMessages.

**INHERITED FROM SIZING:** probe 1 (tools run 0, requests 1); open branches edit `toolLoop.ts`. From the brief: no running ticket edits the files named there.

**EXECUTED:** `scratch/lazy.mjs` in the plan2 folder, plain Node streams shaped like the design behind a `wrapStream` copy.
- A failure right after two chunks: both chunks, then the error, also with a slow reader. A failure before text: only the error.
- An unread stream never started its loop. `cancel()` settled after the step was recorded.
- A source shaped like today's batch poll went on polling after the reader was cancelled.
- This shows stream behaviour, not the app.

**EXECUTED for r4:** `scratch/consume.mjs`, plain Node, the real `pageState.ts`, `characterSaved.ts` and `reconcile.ts` with a fake store and fake commits.
- Consumed before any commit: `removed`, no entry; the later commit gets `absent` and changes nothing.
- `live:` first: the entry is `release`, and the next commit consumes the record.
- A reconcile whose listing was taken before the consume places nothing for a `done` or `stopped` record. For a failed record without bytes it shows its note.
- Round 2's `probe.mjs` shows the replay after a reroll and a delete when the source is left open.

**INFERRED, not run:** that a consume normally ends before the 500 ms debounce, and how fast the native side stops after a cancel; that a `null` message makes a proxy refuse the request; the microtask order that lets Hybrid store a turn before the stopped step (the sizing's probe 6 supports it).

## Open items
No question for the maintainer.

**Choices made here, for Gate 1 to check** (derived from the rulings, no new MC proposed): a later `canceled` batch without a Stop fails the reply; no repeat after 408, 504 or 524; the 1 s limit in B3. Gate 1 round 1 accepted these three. Round 2 accepted the 2 s limit. New in r4: the 1 s limit on the consume in B1 point 4.

**For the Orchestrator**
- After the 2 s limit a hidden page gets no done notice, although MC-3557 says it posts for an in-band error. This needs a server that keeps the connection open after its error. I read MC-3557 as a rule against treating the error as final, not as a promise for a request the page had to end. If you read it as a promise, the only other choice is no limit: the notice then posts when the server closes, and the error is not shown until then.
- `utilityConversation.svelte.ts` was not in your overlap check. #2999 will edit the same function and can keep B3's wait as its signal. Its OpenAI loop still needs its own `cancel()`.
- #3000 then needs only the route entry.
- Suggested follow-up issues, each `Kind: scope cut` if recorded:
  1. With Claude Batching on, callers that cannot read a stream (translator, summaries, sub-tasks and others above) always fail, after the batch was sent and will be paid. True today.
  2. Unstreamed Claude repeats tools when a follow-up fails.

**Artifacts:** this file, and beside it `scratch/edit.py` , `edit2.py`, `edit3.py` (the edits from r3 to r4) and `scratch/consume.mjs`; `scratch/lazy.mjs` in the plan2 folder. Nothing was written in the repository; no vitest run was made.
