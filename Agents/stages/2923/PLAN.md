STATUS: PLAN READY

# Plan r2: #2923 HV-TTS-07, speak early while a Hybrid answer is still streaming

Base fb31282d3 (`claude/hvearly`), Tier 2. File names: **U** = `src/ts/process/utility/utilityConversation.svelte.ts`, **R** = `src/lib/Utility/readAloudState.svelte.ts`, **speech/** = `src/ts/process/utility/speech/`. "Heard" always means **playback has begun** (`begun() > 0`, section 4).

## Changes from r1 to r2

| Finding | Change |
|---|---|
| N1, F1, N4, N5 | Every ending of automatic reading now names its cause and goes through one function, `endAuto(cause)`. One rule decides drop or settle (section 3). Leaving the screen has its own cause and its own exported function |
| N2 | `final` hands the reading over before it calls `finish(text)`. A revision or throw found in there stops the reading and shows its notice at once |
| N3 | Every mutant was checked for the state in which it does harm. M21 and seven others had no test in that state; the mutant table now names it |
| N6 | The fourth assertion that pins `kept` is listed |
| Withdraw case | An item given to playback that has not begun is withdrawn too; T15, T16, M24b |
| Own change | A voice change before anything was heard now drops, also with an open session. The finished reply is then read once with the new voice |

## Summary

- The reader is not touched. When an eligible stream begins, U emits one `streaming` event with a `read()` function, and the speech side polls it on its own timer. The issue sketched a per-chunk observer "to confirm at Gate 1"; round 1 accepted the poll.
- Every run that emitted `streaming` emits exactly one terminal event, `final` or the new `ended`.
- Eligibility comes from provider, format, pin and one setting, never from the text. OpenAI, Anthropic, Google and Vertex on their own hosts are eligible; everything else is final-only.
- A reply is read automatically once. The after-reply path runs only if early speech was never heard and was not stopped.
- The player gains an open session. The fixed-list session keeps its code path and its golden table.
- No format change and no migration.

## Requirements and scope

**User workflow.** In an assistant's Voice section the user sets Read replies to "As the reply is written". In a Hybrid chat bound to that assistant, with the Hybrid screen open, an eligible streamed reply starts being read once its first sentence is complete, and goes on sentence by sentence to its end. Any other reply is read after it finishes, exactly as with "After each reply".

**Eligible** means all of these: response streaming is on, the request offers no tool (`turnScope.ts`, unchanged), the send came from the Hybrid surface in Hybrid mode with a bound assistant, the thought boundary is typed (section 2), and the text before the first thought marker holds a complete sentence. MC-16460 accepts this narrow reach.

| Requirement | Where met |
|---|---|
| R1 Early mode speaks before completion; final-only mode is silent until success | A1, A2 |
| R2 Revised unheard text is replaced alone; revised heard text stops narration and offers replay | A6, A7 |
| R3 Empty, repeated and terminal snapshots do not duplicate speech | A3, A5 |
| R4 Aborted, failed and capped turns, and turns the app aborts because it cannot save, never speak their remaining text | A8 |
| R5 Uncertain thought boundary means final-only; no tool is removed to gain streaming | A9 |
| R6 With early off, the turn path is exactly as before | A10 |
| R7 A finished reply that could not be saved is read in both modes (MC-16466) | A15 |
| R8 Leaving the screen after something was heard settles that reply; if nothing was heard, the finished reply is read once (MC-16465) | A13 |

**Not in scope:** Quick Chat and a shared speaker (#2924); expression and a first-audible signal (#2925); DeepSeek's own service (#2936, MC-16461, scope cut); streaming with tools (MC-16460, scope cut); Pause, Skip or Retry controls for automatic reading; the segmenter's `settle()` stable-time rule.

**Product restrictions**

| Restriction | Authority | Protects against | Affects | Least restrictive alternative |
|---|---|---|---|---|
| Final-only for uncertain providers | issue, MC-16460, MC-16461 | private reasoning read aloud | users of plugin, custom, OpenRouter, NanoGPT, DeepInfra and DeepSeek models | this one: they still get speech after the reply |
| A stopped or left reply is not read automatically again | MC-16463, MC-16465 | a Stop undone by the final event; the same text heard twice | a user who stopped or left and changed their mind | this one: Read aloud works under the finished reply |

MC-8040 check: neither restriction blocks an action. Both only choose when automatic speech starts.

## Approach and stages

### 1. Turn side (U)

`turn.content` already holds the cumulative text after every chunk, so a listener that can read it needs no hook in `readStream` or `settleTurn`. Both have an empty diff, so speech cannot throw into the reader or delay it. The cost is up to 250 ms per pass. Snapshots between passes are never seen, which is harmless: only a difference against the committed prefix matters.

New members of `FinalReplyEvent`, delivered through the existing `subscribeFinalReplies` and `emitSpeechEvent`:

- `{ kind: 'streaming', owner, isCurrent, read: () => string | null }`. `read` returns `turn.content`, or null once the run's signal is aborted, the turn has left the `streaming` state, or the reply is no longer current.
- `{ kind: 'ended', owner }`: the stream that was announced will get no `final`.

Changes, all outside `showRecordOf`, `reloadOpenConversation` and `conversationBusyHere` (the #2699 edits):

1. `ShownRun` gains `surface` (set in `runSend`) and `streamed: boolean`.
2. The owner and `isCurrent` construction in `deliverFinal` moves unchanged into a helper used by both events. `deliverFinal` returns whether it emitted `final`.
3. `runSendWith` gets two added statements:
   - before `requestWithPreset`: `const typed = typedNow(preset)`;
   - after it, before `await settleTurn(...)`: `announceStream(result, typed, preset, shown, run.signal)`.
   Both are synchronous and wrapped in their own try/catch over the whole body, as `deliverFinal` is, including resolving the model entry and building the owner. A throw is logged and means "not announced" (F6).
4. `announceStream` emits `streaming` only if `typed` and a second `typedNow(preset)` are both true, `result.type` is `streaming`, the surface is `hybrid`, the owner is complete and the signal is not aborted. The second check covers "Stream Gemini thoughts" being switched while the request is in flight.
5. `runSend`: an outer `try/finally` around the existing body. The inner `finally` (activity end, `keepAlive.finish`) and `deliverFinal` keep their order. The outer `finally` emits `ended` when `shown.streamed` is set and no `final` was emitted.

New leaf `src/ts/process/utility/typedThoughts.ts`. It imports only `LLMFormat` and `LLMProvider` from `model/types` and sits outside `speech/`.

### 2. Eligibility: the thought-boundary allow-list

`typedThoughts` is true only when the preset has no connection pin, the resolved model entry has no `endpoint`, and (provider, format) is one of four pairs: OpenAI with OpenAICompatible, Anthropic with Anthropic, GoogleCloud with GoogleCloud, VertexAI with VertexAIGemini. For Google and Vertex, `db.streamGeminiThoughts` must also not be true. An id nothing resolves gets provider `AsIs` from `getModelInfo`, so it is refused. A missing field means false.

Every route a Hybrid preset can use, from `UTILITY_FORMATS` plus plugin (`utilityRefusal`):

| Route | Provider / format | Source fact | Decision |
|---|---|---|---|
| Anthropic catalog and added models | Anthropic / Anthropic | `anthropicStreamRead.ts`: thoughts come from typed deltas; the opener is appended in place before the thought | early |
| same, overload retry | same | `anthropic.ts` emits "Overload detected, retrying...", then an empty text, then a new answer | early. The placeholder ends in an ellipsis, so it is never committed (checked in scratch). A different answer after heard text is a revision |
| same, batching on | same | one snapshot, then close | early in name only; in effect read at the end |
| OpenAI chat catalog and added `gpt-` models | OpenAI / OpenAICompatible | no pin and no `endpoint` means `api.openai.com`; `chatStreamTransform.ts` puts a typed reasoning field in a prepended block, never in the content | early. A late reasoning chunk is a revision at offset 0 |
| Google catalog and added models, thoughts not streamed | GoogleCloud / GoogleCloud | `geminiStreamTransform.ts`: parts are typed; `composeGeminiDisplay` prepends a closed block | early. A late thought is a revision at offset 0 |
| Vertex Gemini | VertexAI / VertexAIGemini | same reader, Google host | early |
| Google or Vertex, "Stream Gemini thoughts" on | same | `composeGeminiDisplay` shows `lastThought` as plain text with no marker. In scratch the segmenter spoke it | final-only |
| DeepSeek direct | DeepSeek / OpenAICompatible, own `endpoint` | the entries carry `deepSeekThinkingOutput`; while no separate reasoning field has arrived, the transform still looks for thoughts inside the content | final-only (MC-16461) |
| DeepInfra | DeepInfra / OpenAICompatible, own `endpoint` | `</think>` is split only once the closer arrives; before that, reasoning from a template-supplied opener is plain text. In scratch the segmenter spoke it | final-only |
| OpenRouter | AsIs | arbitrary upstream provider | final-only |
| Custom API, `xcustom:::`, any pinned preset | AsIs, or a pin | the server is unknown, whatever the format | final-only |
| Plugin model | Plugin | arbitrary text | final-only |
| Unresolved id | AsIs fallback | unknown | final-only |

The Responses API, NanoGPT, Ollama, Bedrock, Mistral, Cohere and Horde formats are refused before the send. A plugin body interceptor can change only the request body, not the host or the reader.

The segmenter remains the second layer: a snapshot speaks nothing at or after the first thought or tool marker.

### 3. Speech side

**`speech/autoRead.ts`.** Split `prepareAutoReading` into a shared step (refresh, opt-in gate, resolve voice, build adapter, `requestsOf(text)`) and its current tail. Results and their order stay as they are. Add `prepareEarlyReading(input, env)`. It returns `ready` only when the stored mode is `streaming`; every other result means "leave it to the finished reply", and the caller shows nothing.

**`speech/segmenter.ts`.** Add `rewind(end)`: the committed offset goes back to `min(end, committedEnd)`, the committed prefix is trimmed, the last snapshot becomes that prefix, and the segmenter unlocks. Existing methods are unchanged.

**`speech/playerModel.ts` and `player.ts`.** See section 4.

**New `speech/earlyRead.ts`** (exported through `voiceUiEntry.ts`, so it stays lazy). `startEarlyReader({ read, requestsOf, open })` returns `{ finish(text), stop(), heard() }`.

- One pass: read the text. Null stops the polling until the terminal event. An unchanged text does nothing. Otherwise push it to the segmenter and append each new segment's requests, remembering each segment's source end.
- The session is created by `open(firstItems)` at the first speakable segment. Until then there is no session, no audio context, no token and no bar.
- The next pass is scheduled 250 ms after a pass ends.
- Revision: call `session.withdraw()`, which removes every item that has not begun and returns how many are kept. The heard end is the source end of the last kept item. If the new text still starts with the old text up to the heard end, re-append that segment's remaining chunks, `rewind(heardEnd)` and push again. Otherwise end the polling and report `revision`.
- `finish(text)`: the same path with the final flush, then `close()`. A final text shorter than the committed offset is treated as a revision, because the segmenter alone would accept it and leave queued text that the reply no longer contains.
- A throw inside a pass ends the polling and is reported as `failure`.
- The reader never stops the session itself, and its `stop()` only ends the polling. R stops the session. Otherwise R would see an unexplained `stopped` report before it knows the reason, and the notice would be lost.

**R: every ending has a cause.** r1 failed because several page events ended automatic reading through `stopAuto()`, which does not know who called it. r2 replaces `stopAuto()` with `endAuto(cause, notice)`. No other code drops, settles or stops automatic reading.

State: `early` is the work for the announced reply (turn key, reader, live entry once a session is open), or null. `outcome` is `{ turn, notice } | null` and says "automatic reading of this reply is settled".

Who can end automatic reading, from source and from this plan:

| Caller | Cause |
|---|---|
| Bar "Stop reading" and the Stop button under a reply (`stopOwnReading`) | `stop` |
| Bar "Stop all speech" (`stopAllReading`) | the player reports `stopped` first (`outside`), then `stop`. Both decide the same |
| `UtilityScreen.svelte`, effect with the `stopOwnReading` teardown | `leave`. It now returns a new export `leaveReading`, which ends the manual reading exactly as today and calls `endAuto('leave')` |
| `UtilityScreen.svelte`, detach from `attachAutoReading` | `leave` |
| `settleStart`, only when a manual start became a reading | `replaced` |
| Voice events | `voice` |
| `cancel` event; `resetReadAloudForTests` | `cancel` |
| `ended` event | `ended`, only if its turn matches `early` or `outcome` |
| `final` with no open early session | `final` |
| Player reports `stopped` and R did not ask: `stopTTS` from the chat screens or the notification's Stop, or another player session | `outside` |
| Player reports `failed`, kind `hidden` | `hidden` |
| Player reports `failed`, any other kind, including a device voice cut off by a voice test or by lost audio focus; a throw in the reader | `failure` |
| The reader finds that heard text changed | `revision` |
| `watchReadingContext` | none. It ends manual readings only, as today. The chat cannot change its assistant or mode during a run (`isUtilityWorkspaceLocked`), and opening or clearing a chat emits `cancel` |
| Player reports `done` | none. It cannot happen before `close` |

`stopOwnReading` stays without a parameter: it is used directly as a click handler and would receive the event.

**The one rule.** With no open session every cause drops: nothing of this reply is on the bar yet, so a Stop pressed then was meant for another reading, and the finished reply is read as in after-reply mode today. With an open session:

| Causes | Decision |
|---|---|
| `stop`, `replaced`, `outside` | settle, heard or not: the user chose silence or something else (MC-16463) |
| `leave`, `hidden`, `voice`, `failure`, `revision` | settle if heard, else drop (MC-16465) |
| `ended`, `cancel` | drop, and clear `outcome` |

"Settle" writes `outcome`. "Drop" leaves the finished reply to today's after-reply path. Notice: `failure` carries its failure text (a throw: the generic one), `revision` carries `replyChanged`, all others none. A dropped reply holds no notice; its after-reply attempt shows its own.

**What `endAuto` does, in this order:** raise `autoGen`; take `early` off; write `outcome` by the rule; stop the reader; stop the live automatic session as `stopAuto()` does today. `early` goes first because stopping a session reports `stopped` synchronously, and that report must not be read as `outside`. A second cause then finds no work and changes nothing, except that `ended` and `cancel` still clear `outcome`. So the order of the two unmount teardowns does not matter: both say `leave`, and the first one decides.

**Every pair.** "Read once" means the finished reply is read from the start by today's path. After `final` the work is an ordinary automatic reading, so the last column is today's behaviour.

| Cause | Preparing | Polling, no session | Open, not heard | Open, heard | After `finish(text)` |
|---|---|---|---|---|---|
| `stop` | drop; read once | drop; read once | settle; silent | settle; silent | stops |
| `leave` | drop; read once if the screen is back | drop; the same | drop; the same | settle; silent | stops |
| `replaced` | drop; read once, replacing the manual reading as today | drop; the same | settle; silent | settle; silent | stops |
| `outside` | not possible: no session reports | not possible: no session reports | settle; silent | settle; silent | stops, status "stopped" |
| `voice` | drop on any voice edit; read once with the new setting | the same | drop if the edit concerns this voice, else nothing; read once with the new setting | settle if it concerns this voice, else nothing; silent | stops if it concerns this voice, else nothing |
| `hidden` | not possible: nothing was started | not possible: nothing was started | drop; at `final` read once if visible, else silent (MC-14436) | settle; silent, no notice (MC-16462) | stops, no notice |
| `failure` | drop (load, preparation or a result other than ready); read once | drop (throw in a pass); read once | drop; read once | settle; silent, notice held | stops, notice at once |
| `revision` | not possible: no text was read | not an ending: nothing was heard, only the text is replaced | not an ending: the queued text is replaced | settle; silent, `replyChanged` held | found inside `finish(text)`: stops, `replyChanged` at once if heard text changed; else only the unheard text is replaced |
| `ended` | drop; nothing follows | drop; nothing follows | drop; audio stops | drop; audio stops, no notice | not possible: this run already had its `final` |
| `cancel` | drop; nothing follows | drop; nothing follows | drop; audio stops | drop; audio stops | stops |
| `final` | drop; read once | drop; read once | hand over | hand over | not possible: one terminal event per run |

**`final` for reply T, in order:**
1. If `outcome` names T: take it off, show its notice if it has one, and stop there.
2. If T's early session is open: set `early` to null first (this is the hand-over), then call `finish(text)`. Everything reported from now on, also from inside that call, takes the path of an ordinary automatic reading: a revision of heard text or a throw stops the session, and its notice appears at once under the finished reply (N2). A failure after the hand-over gets no second attempt, as today.
3. Otherwise `endAuto('final')` and today's `startAuto(event)`.

Other rules:

- `streaming`: `endAuto('cancel')`, then load the speech code, call `prepareEarlyReading` and start the reader. The steps after the load and after the preparation check `autoGen`, as `startAuto` does. Once the reader runs, stopping it is what ends the work.
- Opening the session does what `startAuto` does today when a reading becomes live: it stops a manual reading, clears the old notice, installs the live entry before the session starts, shows the bar, and cleans up in the same way if the start throws.
- Notices before `final` are held because the notice row (`UtilityReadAloud`) exists only for a turn in state `done` (MC-16464).
- `leaveBarFocus`: if the reply has no Read aloud button yet, focus goes to the composer, marked with a new data attribute `data-reading-return`. Otherwise a keyboard Stop during streaming loses focus to the page.
- `onFinalReply` and the settle rule are exhaustive switches, so a new event or cause does not compile until it is decided.

**`outcome` stays bounded.** It is one value. The reply's own `final` or `ended` takes it off, and so does any `cancel`, which every accepted send emits first. If the screen is never reopened, one small object is left. It matches by conversation and turn id, and U makes a new turn id for every send, "Continue" included, so it affects no other reply.

**Two mounts.** Each unmounting screen says `leave`, which stops the page's reading as today. If something was heard, the remaining mount stays silent at `final`; if not, it reads the finished reply once.

**After-reply and manual reading are unchanged.** With no early work, `endAuto` does exactly what `stopAuto()` does today, and `leaveReading` ends a manual reading with the same call as today.

### 4. The open player session

`openSpeechSession(adapter, items, options)` returns `SpeechSession & { append(items), close(), withdraw(): number | null, begun(): number }`. `startSpeechSession` keeps its signature and returned object; both build on one internal function.

Model changes:

- An optional member `open?: true`, set only by the new entry. `initial(output, count)` for a fixed list returns an object with exactly today's members.
- `settle` reaches `done` only when `open` is unset.
- `append` raises `count`. `close` clears `open`. `withdraw` lowers `count` and `nextIndex` to the first item that has not begun, aborts a loading slot, discards a ready slot, clears a failed slot, halts an item that was given to playback but has not begun (a clip can wait up to 2 seconds for a suspended audio context), and answers the kept count.
- All three return the same model object when the session is not open, done or stopped. `withdraw` answers null unless the session is active.
- `begun` is a counter in the driver, raised where `playing` is sent. It is not in the snapshot.

**What "heard" means.** For a server voice `playing` is sent after the clip has started, so loading, decoding and waiting for the audio context are all "not heard". For a device voice it is sent just before the engine's `play()`, because the engine gives no earlier sign. A device utterance that then fails without a sound therefore counts as heard and leaves a notice; Gate 1 accepted this in round 2. A failure inside the adapter's `start()` (hidden page, no engine, missing voice) comes before `playing` and counts as not heard.

**Proof that the fixed list is unchanged.** Without `open`, the `done` condition is the same expression as today, and no existing event branch is edited. The golden table (`playerModel.table.test.ts`) and the five `player.*.test.ts` files must pass with no edit. A diff to any of them is a Gate 2 finding.

**Idle open session.** `tokenHeld` is already "audible or loading", so waiting for text holds no `tts` token. The run holds its own `utility` token meanwhile.

**Lifetime bound.** A session exists only after a first sentence, and ends by `close` plus drain, `ended`, `cancel`, detach, Stop, a voice change, the global speech stop, another session or a failure. Because `runSend` always emits a terminal event, the session cannot outlive its run by more than its queued items. There is no separate idle timeout.

### 5. Exactly-once speech

At `final` for a reply there are three possibilities: `outcome` names it (silent, held notice shown), its early session is open (the session plays the rest), or neither (today's after-reply reading, once).

**No range is spoken twice.**
(a) Inside one session each item is appended once per committed range. The committed offset only grows, except in `rewind(heardEnd)`, which follows a `withdraw` that removed every item beyond that end.
(b) `endAuto` is the only way early work ends before `final`. Its rule never drops a heard reply, except for `ended` and `cancel`, after which that reply gets no `final`. So a heard reply has an open session or an `outcome` when `final` arrives, and neither depends on the screen staying mounted.
(c) A new session stops the previous one (`activeSession`).
(d) `streaming` is emitted once per run, so a reopened screen never starts a second early reading of the same reply.

**A Stop is not undone.** `stop`, `replaced` and `outside` settle every open session, heard or not.

**Lazy load against a stream that ends first.** `final` drops the preparing work and runs today's `startAuto`; both raise `autoGen`. The late continuation sees the newer value and returns. The voice may be prepared twice; nothing is synthesized twice.

### 6. Order of events of one turn

Common start: `cancel:new-send`; request; response head; `streaming` (eligible only); first chunk.

| Case | Order after that |
|---|---|
| Done | chunks and passes; turn `done`; settled write; keep-alive finish; `final`; `finish(text)`; the rest is spoken; session `done`; bar gone |
| Done, but the write failed | the same as Done. The turn stays `done`, `final` fires and the rest is spoken, in both modes, as today (MC-16466) |
| The page stops being able to save mid-stream | an eligible run offers no tool, so nothing aborts it. It ends as the row above |
| Save stop | `stopForSave` runs only from the budget and dispatch gates around a tool call, and a call to a tool that was not offered is never dispatched, so an eligible run does not reach it. If it ever did: signal aborted; turn `failed` with the cannot-save text; write; finish; `ended`; silence |
| User Stop of the generation | signal aborted; reader cancelled; turn `stopped`; settled write; keep-alive finish; `ended`; session stopped and an item in flight aborted. All in microtasks, with no timer between |
| Stream error | read rejects; turn `failed`; write; finish; `ended`; audio stops |
| Round or error cap | with OpenAI and Google models, a call to a tool that was not offered still uses a round. At the round limit the stream errors; turn `failed` and `capped`; write; finish; `ended` |
| Throw or early return before the request resolves | no `streaming`, so no `ended`; events are exactly today's |
| Throw after `streaming` | inner `finally`; outer `finally` emits `ended`; the throw propagates as today |
| Blank or no longer current reply that is done | no `final` (today's rule); `ended` |
| New send | refused as busy while this run is live. After the run, `cancel:new-send` stops what is still playing |
| New, delete or opening another chat during the stream | `cancel:cleared` or `cancel:opened` stops audio and clears everything; `read()` answers null; `ended` when the run unwinds |
| Leave the Hybrid screen, never return | both teardowns say `leave`; audio stops; the run goes on; the terminal event has no listener; at most one `outcome` is left |
| Leave after something was heard, return before the end | `leave` settles the reply; the new mount registers again; `final` is silent; Read aloud works |
| Leave before anything was heard, also with an open session still loading its first audio, return before the end | `leave` drops the work; `final` reads the reply once from the start |
| Leave, reply ends, return | no reading, as today |
| Manual Read aloud during early speech | the manual reading starts; the reply is settled; `final` is silent |
| Manual Read aloud before early speech began | the early work is dropped; at `final` the automatic reading replaces the manual one, as today |
| Manual reading of an older reply still playing at the first early sentence | the early reading replaces it, the same rule as today's automatic start, only sooner |
| Voice or binding changed mid-reply | heard: stopped and settled. Not heard: dropped, and `final` resolves the new setting |
| Text changed after the last pass, then the stream ends | `final`; hand-over; `finish(text)` finds the change. Heard text: audio stops, `replyChanged` at once. Unheard text: only that part is replaced |
| Hidden page, device voice, during speech | ends `hidden`; settled; no notice. Nothing heard yet: dropped; `final` speaks only if the page is visible then (MC-14436) |
| Hidden page, device voice, while waiting for text | shown again before the next sentence: it is spoken. Next sentence arrives while hidden: reading stops, the reply is settled, no notice (MC-16462) |
| Hidden page, server voice | goes on (MC-14182 item 3). The browser may slow timers, so passes come less often; `final` flushes the rest |

### 7. Cost of segmenting

Measured in scratch on this PC (Node 26, synthetic English text with links and paragraphs; not a phone):

| Text | One pass | Every 20-character snapshot |
|---|---|---|
| 10,000 characters | 0.2 ms | 97 ms in total |
| 50,000 | 1.3 ms | 1.9 s in total |
| 200,000 | 5 ms | not run |

Passing on every snapshot grows with the square of the length. The fixed timer removes that: there are at most four passes a second whatever the chunk rate, and one pass is linear in the text. At 200,000 characters that is about 2% of the main thread on this PC. A phone is slower by a factor that was not measured; D1 records it. Text held behind a thought marker costs under 0.1 ms per pass. The final flush is one pass, as today.

### Stages (one PR)

- S1: player open session, segmenter `rewind`, and their tests. No caller.
- S2: `typedThoughts`, the U events, and their tests.
- S3: `prepareEarlyReading`, `earlyRead.ts`, R, T26.
- S4: the option, copy, seven locales (translator role).

## Expected files

| File | Change |
|---|---|
| `src/ts/process/utility/utilityConversation.svelte.ts` | two event kinds, `ShownRun`, owner helper, `typedNow` and `announceStream` with one call each, outer `finally` in `runSend` |
| `src/ts/process/utility/typedThoughts.ts` (new) | the allow-list |
| `speech/playerModel.ts`, `speech/player.ts` | open session |
| `speech/segmenter.ts` | `rewind` |
| `speech/autoRead.ts` | shared preparation, `prepareEarlyReading` |
| `speech/earlyRead.ts` (new), `speech/voiceUiEntry.ts` | the reader and its export |
| `speech/voiceView.ts` | `readRepliesChoice` returns `streaming`; its `kept` value goes, because every valid mode is now offered. `levelChoice` for Quick Chat is unchanged |
| `src/lib/Utility/readAloudState.svelte.ts` | `early`, `outcome`, `endAuto` in place of `stopAuto`, the settle rule, `leaveReading`, the `final` steps, focus fallback, `replyChanged` notice key |
| `src/lib/Utility/UtilityScreen.svelte` | the teardown effect returns `leaveReading` instead of `stopOwnReading`; one data attribute on the composer |
| `src/lib/Manager/ManagerAssistantVoice.svelte` | the option, `setLevel`, help text; the `kept` branch of this one select goes |
| `src/lang/en.ts` and 7 locales | 3 keys |

**New tests:** `speech/tests/earlyRead.test.ts`, `speech/tests/player.open.test.ts`, `speech/tests/playerModel.open.test.ts`, `src/ts/process/utility/tests/typedThoughts.test.ts`, `src/lib/Utility/tests/UtilityScreen.earlyRead.svelte.test.ts`, `src/lib/Utility/speechLazyGraph.test.ts`.

**Tests with additions:** `speech/segmenter.test.ts`, `speech/tests/autoRead.test.ts`, `utilityConversation.test.ts`, `readAloudState.auto.svelte.test.ts`, `speechNodeLoad.test.ts`. `src/lib/Utility/eagerGraphKit.ts` gets an optional entry parameter, default `main.ts`; its ten existing callers are unchanged.

**Existing assertions that change on purpose** (all pin `streaming` as `kept` for Read replies):
1. `src/lib/Manager/ManagerVoice.svelte.test.ts`, "a stored level the section does not offer is shown as kept and nothing is written on render". It now expects `streaming`, and still that nothing is written.
2. `speech/tests/voiceView.test.ts`, "maps each level for the Read replies select": the `streaming` line and the test title.
3. The same file, "the section view shows After reply under Read replies": the `a2` line. Its `quickChat: 'kept'` stays.
4. The same file, "shows language and rate for a device voice and hides both for a server voice, keeping what is stored": the `readReplies` value of `a2`. A search of `src` for `readReplies` and `readRepliesChoice` found no fifth place.

### English copy

| Key (`utility.voice`) | Text | Where |
|---|---|---|
| `levelStreaming` | As the reply is written | fourth Read replies option, after "After each reply" |
| `levelStreamingHelp` | Reading starts early with OpenAI, Anthropic and Google models when response streaming is on, the chat offers no tools and the reply has no thoughts. Other replies are read when they finish. | below the select, only while this option is chosen, linked with `aria-describedby` |
| `replyChanged` | Reading stopped because the reply changed. | notice row, with the existing "Try again" button, which reads the finished reply from the start |

MC-16460 asks for the help text: with default settings the option would otherwise look broken.

## Invariants and compatibility

1. `readStream`, `settleTurn`, `turnScope.ts` and every file under `process/request/` have an empty diff.
2. No listener can change a send's result, stored turn, usage, tools, memory or in-flight work. No listener is awaited, none runs per chunk, and the added statements in `runSendWith` cannot throw.
3. For an ineligible stream or a reply that did not stream, the event sequence is exactly today's.
4. Each `streaming` event is followed by exactly one of `final` and `ended`, with the same turn id.
5. `typedThoughts` never reads the reply text and answers false for anything it does not name.
6. Nothing at or after the first thought or tool marker is spoken before the final text.
7. Each source range of a reply is spoken at most once by automatic reading, also across leaving and reopening the screen.
8. A settled reply is never read automatically again, and a finished reply of which nothing was heard is read once, unless the user stopped it or started another reading. Read aloud always works.
9. No early text is spoken after a turn ends stopped, failed or capped, or after the app aborts it because it cannot save.
10. A fixed-list session behaves as before. An open session never reports `done` before `close`, and holds no token while nothing is loading or audible.
11. U loads in Node and reaches no module of `speech/`. The Hybrid screen, R included, reaches `speech/` only through type imports and the lazy load.
12. At most one automatic-reading notice per reply (MC-14181).
13. At most one `outcome` exists, and it affects only the reply it names.
14. Automatic reading ends only through `endAuto` with a named cause, and the result does not depend on the order of the screen's teardowns.

**Saved setting.** `mode` in `consent/voice-profiles.json`, format 1, device-local, in neither `.bin` nor `.rtb`. The new option writes the existing level `streaming`. Checked against the commits the release tags on `origin` point to:

| Release | Commit | What it does with a stored `streaming` |
|---|---|---|
| 0.1.3 | e69ebe03e | Has no `speech/` directory and no reference to `voice-profiles`. It neither reads nor writes the file. |
| 0.1.4 | 5c72b686f | The voice files, R and the Voice section are identical to this base. The level reads as valid; replies are read after they finish; the select shows "Another setting (kept until you change it)". Edits of other fields keep it. Choosing another level replaces it. Copying a binding sets On demand. |

So there is no version bump and no migration, and a downgrade loses nothing (MC-350). Only a hand-edited 0.1.4 file can already hold `streaming`; it starts speaking early after the upgrade, which is what the value names. Copying a binding still clamps to On demand.

**Upstream.** No change to `.bin`, presets, characters, modules or plugins (MC-175, MC-223).

**Rulings applied:** MC-14180 to 14183, MC-14431, MC-14435, MC-14436, MC-14439, MC-16460 to 16466.

## Acceptance scenarios

| Id | Scenario | Expected |
|---|---|---|
| A1 | Mode `streaming`, eligible stream held open after two complete sentences | the first sentence is spoken while the turn is still `streaming` |
| A2 | Same stream, mode `after-reply` | nothing is spoken until `done`, then every sentence once |
| A3 | A1 continues to `done` | each sentence once, in order; the bar goes away |
| A4 | The stream ends while the speech code is loading | the whole reply once |
| A5 | Repeated, empty and same-as-final snapshots | no extra item |
| A6 | Text changes after the heard sentence | the audible sentence finishes; the queued old text is not spoken; the new text is |
| A7 | Heard text changes (late thought, retried answer), seen during the stream or only when the reply finishes | audio stops; exactly one `replyChanged` notice, after `done`; Try again reads the final text |
| A8 | Stop, stream error, cap, save stop and throw during early speech | silence at once; nothing more is spoken; no notice |
| A9 | Each final-only route, and Gemini with streamed thoughts, in mode `streaming` | silent until `done`, then read once |
| A10 | Mode not `streaming` | the turn's result, stored bytes, usage and request argument are unchanged |
| A11 | Bar Stop, stop all or manual Read aloud with an open session, heard or not; or a voice change after something was heard; then `done` | the reply is not read automatically; Read aloud works |
| A11b | A voice change before anything was heard, then `done` | the reply is read once with the new voice |
| A12 | Failure or hidden page before anything was handed to playback, then `done` | one normal attempt after the reply, and at most one notice |
| A12b | A device utterance fails after it was handed to playback, without a sound | silent at `done`; the held failure notice appears |
| A13 | Leave the screen after something was heard, return before the end, then `done` | no automatic reading; Read aloud works |
| A13b | The same, but no audio had begun: the first sentence was still loading, or no sentence was complete | the reply is read once |
| A13c | New or another chat during early speech; or leaving while the speech code loads | silence; the late load starts nothing |
| A13d | Leave after something was heard, never return for that reply; later a new reply | the new reply is read normally |
| A14 | The option is chosen, saved and shown again | file holds `mode: 'streaming'`; the select shows it; help visible; Quick Chat select unchanged |
| A15 | The reply finishes but its write is refused | the rest is read, in both modes |
| A16 | Device voice: hidden and shown again while waiting for text; and a sentence arriving while hidden | the first continues; the second stops with no notice and no reading at `done` |

Device rows owed (Note 9, synthetic local server, MC-1666; not run here):
D1 device voice speaks during a streamed reply, and one pass over a 50,000-character reply is timed. D2 server voice speaks during a streamed reply. D3 hiding the app during early device speech stops it with no notice. D4 bar Stop during streaming. Each: one short reply, 5 minutes, pass or fail.

## Required tests

Class: **RR** regression reproducer, **CG** compatibility guard (may pass before and after), **DX** diagnostic. Every RR is **DESIGNED, NOT DEMONSTRATED**; the implementer records the failure on fb31282d3. Tests of behaviour that does not exist on the base are marked NEW: their evidence is the named mutants.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1 | A1 | RR | fb31282d3: no utterance while the turn is `streaming`, because speech starts only at `final` | `UtilityScreen.earlyRead`: real screen, engine, voice store and player; mocked request returns a held stream; mocked model entry has the OpenAI provider |
| T2 | A2 | CG | passes on both | as T1, mode `after-reply` |
| T3 | A3, A5 | NEW | - | as T1 with repeated and empty chunks; the utterance texts equal `segmentSpeech(final)` |
| T4 | A4 | NEW | - | byte-store gate held until after `done`; one full reading, one session |
| T5 | A14 | RR | fb31282d3: the option is absent and the select value is `kept` | `ManagerVoice.svelte.test.ts`, real voice store; plus the three `voiceView.test.ts` changes |
| T6 | A6, A7 at reader level | NEW | - | `earlyRead.test.ts`, real segmenter and player, fake adapter and timers. Cases: unheard change with one item audible and the next loading, unheard change while the first clip waits for a suspended context, heard change, change inside a sentence already split into chunks, final shorter than the committed text, a reset to empty then a new answer |
| T7 | A7 on the screen | NEW | - | snapshots composed by the real `geminiDisplayText` with a late thought. (1) a pass sees the change before the end: no notice in `readAloudUi` before `done`, one after. (2) the changed snapshot and the end of the stream arrive with no pass between: audio stops and exactly one `replyChanged` notice appears |
| T8 | A8 | NEW | - | table over stop, stream error, round cap, error cap, save stop, throw after `streaming`. Each: exactly one `ended`, no `final`, the session's `stop` called, no later `start`. The throw comes from a settled write that throws, which leaves `runSendWith` through its `finally`. The save-stop case calls the run's budget gate from the mocked request; it is a synthetic path |
| T9 | Terminal rule | NEW | - | `utilityConversation.test.ts`: the U event order for the rows of section 6, including blank and no-longer-current replies, and none for refusals and pre-request throws. "Stream Gemini thoughts" switched on-to-off and off-to-on during the request: no `streaming` either way. `read()` called in the same tick as Stop answers null. A model entry whose `endpoint` getter throws (only the new code in U reads it): the send still ends `done`, with no `streaming` |
| T10 | A10, invariants 2 and 3 | CG | passes on both for no listener and a listener that ignores the new kinds | `outcomeOf` compared across done, stopped, failed and capped streams, with an eligible and an ineligible model. Also asserts the request argument (tools, `useStreaming`) |
| T11 | Throwing and slow listener | NEW | - | T10's outcomes with a listener that throws on every kind while a second listener still gets every event, one that returns a promise that never settles, one whose `read()` calls repeat, and one that throws after `read()` |
| T12 | A9 | NEW | - | `typedThoughts.test.ts` over the real model list: the allowed set is exactly the four pairs. Plus an allowed pair with a pin and an allowed pair with an `endpoint` (both synthetic), `reverse_proxy`, `xcustom`, plugin, OpenRouter, DeepSeek, an unresolved id, a missing provider, and the Gemini setting on and off |
| T13 | A9 with real readers | CG | the readers and the segmenter's `push` exist on the base | synthetic wire bytes through the real Anthropic reader, OpenAI chat transform and Gemini transform (MC-329), each snapshot pushed to the segmenter. For allowed routes no thought sentence is ever emitted |
| T14 | Why the final-only rows exist | DX | - | the same harness for streamed Gemini thoughts and a template-supplied opener shows a thought sentence emitted. Kept in the repository as the reason for the rule |
| T15 | Open session model | NEW | - | `playerModel.open.test.ts`: explored states with append, close and withdraw. Never `done` while open; no token while idle; withdraw keeps begun items and removes one that was given to playback but has not begun; all three are no-ops on a fixed list |
| T16 | Open session driver | NEW | - | `player.open.test.ts`: idle for 10 fake minutes with no token and no `done`; append resumes; close finishes; withdraw aborts the one lookahead request; withdraw while the context is suspended: the old clip never starts when it resumes; `begun` counts |
| T17 | Fixed list unchanged | CG | passes on both | the existing golden table and `player.*` tests, unedited |
| T18 | The pair table | NEW | - | `readAloudState.auto.svelte.test.ts`: one case per possible cell of the first four columns, with the real reader, a fake session whose `begun` the test sets, and a stream that is still open. After the cause, **another complete sentence arrives and a pass runs**: no session opens and nothing is appended. Then `final` (or `ended`): the cell's result and notice. `outside` is delivered as a lone `stopped` snapshot. Device failures: one inside `start()`, one from `play()`. After `ended` a held notice never shows. `ended` for another turn changes nothing. Last column: a throw and a revision reported from inside `finish(text)` each show one notice at once |
| T19 | Segmenter `rewind` | NEW | - | `segmenter.test.ts`: rewind then push equals a fresh segmentation from that offset; unlocks after `revised` and after a revised `finish` |
| T20 | `prepareEarlyReading` | NEW | - | `autoRead.test.ts`: ready only for `streaming`; every other mode and every silent cause is not ready. The existing `prepareAutoReading` cases pass unedited (CG) |
| T21 | Pass timing | NEW | - | fake timers: 100 chunks within 250 ms cause one pass; no segmenter push for unchanged text; no pass after a null `read()` |
| T22 | Node load | CG | passes on both | `utilityConversationNodeLoad.test.ts` and `utilityConversationSpeechNodeLoad.test.ts` unedited; `speechNodeLoad.test.ts` also loads `earlyRead` |
| T23 | Focus | NEW | - | keyboard Stop in the bar while streaming leaves focus on the composer |
| T24 | Copy | CG | - | `localeParity.test.ts` with the 3 keys in all locales |
| T25 | Existing after-reply suites | CG | passes on both | `UtilityScreen.autoRead`, `readAloudState.auto` and `utilityConversation.test.ts` pass apart from additions |
| T26 | Invariant 11 for the screen and R | CG | passes on both | `speechLazyGraph.test.ts`: `eagerGraph` from `UtilityScreen.svelte` reaches R and U and no file of `speech/`. Positive control in the same test: from `voiceUiEntry.ts` it reaches `player.ts` |
| T27 | A13 and A13b on the real screen | NEW | - | `UtilityScreen.earlyRead`: mount, act, unmount, mount again before the end, `done`. (1) one sentence heard: no further automatic utterance; a Read aloud click reads the reply. (2) server voice whose first synthesis request is held, so the session is open and unheard: the reply is read exactly once. (3) no complete sentence before unmount, one arrives while the screen is closed: nothing is spoken while it is closed, and the reply is read once at the end |
| T28 | Teardown order, two mounts, stale state | NEW | - | `readAloudState.auto.svelte.test.ts`: (1) `leaveReading` then detach, and detach then `leaveReading`, each heard (silent) and unheard (read once). (2) two attaches, one leaves: the same two results. (3) heard, last detach, terminal event missed, attach, `final` of another turn with no event between: read once. (4) detach while preparing; the preparation is released while the stream is open and a complete sentence is there: no session. (5) a manual reading playing at `leaveReading` stops as today |
| T29 | A15 | RR for early mode, CG for `after-reply` | fb31282d3, mode `streaming`: nothing is spoken before `done` | `UtilityScreen.earlyRead`: the settled write is refused; the turn is `done` and every sentence is spoken once |
| T30 | A16 | NEW | - | `UtilityScreen.earlyRead` with the device voice and a fake visibility state; both cases of MC-16462 |

**Checked for T26.** I ran the kit's walk in plain Node, with the entry changed, on this worktree: from `UtilityScreen.svelte` it reaches R and U and 0 speech files. With a value import of `speech/autoRead` added in memory to R, or to U, it reaches 14. With a type-only import it reaches 0. Exit 0. No repository test was run for this plan.

## Mutants to kill

Each row names the state in which the mutant does harm. The named test must reach that state.

| Id | Change that breaks one rule | Harmful state | Must fail |
|---|---|---|---|
| M1 | `prepareEarlyReading` accepts `after-reply` | after-reply mode, eligible stream held open longer than one pass | T2, T20 |
| M2 | `typedThoughts` ignores the pin | allowed pair with a pin | T12 |
| M3 | `typedThoughts` ignores `streamGeminiThoughts` | Google entry, setting on | T12 |
| M4 | `typedThoughts` checks the format only | OpenAI format, provider AsIs, no `endpoint` | T12 |
| M5 | `typedThoughts` ignores `endpoint` | allowed pair with an `endpoint` | T12 |
| M6a | eligibility is checked only after the request | setting on at the request, off at the response | T9 |
| M6b | eligibility is checked only before the request | setting off at the request, on at the response | T9 |
| M7 | `streaming` is emitted for Quick Chat or an unbound chat | such a send with an eligible model | T9 |
| M8 | `ended` is emitted only for a stopped turn | stream error after `streaming` | T8 |
| M9 | `ended` is skipped when `runSendWith` throws | settled write throws after `streaming` | T8 |
| M10 | `ended` is emitted as well as `final` | normal end | T9 |
| M11 | `ended` is emitted for a run that announced no stream | ineligible stream | T9 |
| M12 | the new events call the listeners without the catching emitter | first listener throws, a second one is registered | T11 |
| M13 | `read()` ignores the aborted signal | same tick as Stop, before the turn settles | T9 |
| M14 | `final` always runs `startAuto` | session open and heard | T3, T18 |
| M15 | `stop` drops | open, heard and not heard, then `final` | T18 |
| M16 | `outside` drops | lone `stopped` snapshot, no `stop` after it | T18 |
| M17 | `failure` settles when nothing was heard | open, not heard, then `final` | T18 |
| M18 | `failure` drops when something was heard | open, heard, then `final` | T18 |
| M19 | a late preparation does not check `autoGen` | left while preparing, stream still open, sentence complete | T28 (4) |
| M20 | voice events ignore early work without a session | polling; the event; then a complete sentence | T18 |
| M21 | `endAuto` does not stop the reader | polling; leave; then a complete sentence | T27 (3), T18 |
| M22 | every revision ends the reading | one item heard, queued text changes | T6 |
| M23 | the heard prefix is never compared | one item heard, its own text changes | T6, T7 (1) |
| M24a | `withdraw` keeps the loading lookahead | one item audible, the next loading, its text changes | T6, T15, T16 |
| M24b | `withdraw` keeps an item given to playback that has not begun | first clip waits for a suspended context, its text changes | T6, T15, T16 |
| M25 | the rest of a partly heard sentence is not appended again | sentence split into chunks, first chunk heard, later text changes | T6 |
| M26 | a final shorter than the committed text is accepted | queued text missing from the final | T6 |
| M27 | an idle open session reaches `done` | everything spoken, stream still open | T15, T16 |
| M28 | an open session holds its token while idle | the same | T15, T16 |
| M29 | `close` does not finish an idle session | everything spoken before `final` | T3, T16 |
| M30 | a fixed list also needs `close` | any after-reply reading | T17 |
| M31 | `rewind` does not unlock | more text after an unheard revision | T19, T6 |
| M32 | the pass delay is 0 | many chunks within 250 ms | T21 |
| M33a | a held notice is shown at once | revision seen by a pass, turn still `streaming` | T7 (1) |
| M33b | `ended` shows the held notice | revision, then a stopped turn | T18 |
| M33c | the reader stops the session before it reports a revision | heard text changes during the stream | T7 (1) |
| M34 | the focus fallback is removed | keyboard Stop while `streaming` | T23 |
| M35 | `setLevel` rejects `streaming` | choosing the option | T5 |
| M36a | U imports a speech module statically | module load | T26, T22 |
| M36b | R imports a runtime value from `speech/` statically | module load | T26 |
| M37 | `leave` drops a heard reply | open, heard, return, `final` | T27 (1), T28 (1) |
| M38 | `leave` settles an unheard reply | open, not heard, return, `final` | T27 (2), T28 (1) |
| M39 | the last detach clears `outcome` | heard, left, returned, `final` | T27 (1) |
| M40 | `outcome` is matched without the turn key | terminal event missed, then another reply's `final` with no `cancel` between | T28 (3) |
| M41 | `endAuto` stops the session before it takes `early` off | `leave` with an open, unheard session | T27 (2), T28 (1) |
| M42 | the eligibility check is not caught | model entry whose `endpoint` getter throws | T9 |
| M43 | a finished reply whose write was refused gets `ended` | refused write, turn `done` | T29 |
| M44 | the screen's teardown returns `stopOwnReading` again | real unmount, session open and not heard | T27 (2) |
| M45 | `final` calls `finish(text)` before the hand-over, so its notice is only held | heard text changes with no pass before the end | T7 (2), T18 |
| M46 | `ended` ignores the turn key | `ended` of another turn while early work is open | T18 (state level; no reachable overlap in the app is known) |
| M47 | `endAuto` does not raise `autoGen` | left while preparing, stream still open | T28 (4) |
| M48 | `voice` settles when nothing was heard | open, not heard, voice changed, `final` | T18 |
| M49 | `replaced` drops an open session | open, not heard, manual reading, `final` | T18 |

The outer catch around `announceStream` has no mutant: no input is known that throws there. It is a safeguard, not a tested claim.

## Failure scenarios

| Failure | Result |
|---|---|
| Speech code fails to load | logged; the finished reply takes today's path (MC-14183) |
| Voice removed, bad key, server down before anything was heard | silent during the stream; one attempt and at most one notice after the reply |
| Server fails mid-reply | the audible sentence ends; the bar goes away; one notice when the reply finishes |
| Device engine refuses an utterance it was given | silent; one notice when the reply finishes |
| The segmenter throws | in a pass, not heard: read after the reply. In a pass, heard: stop, generic notice after the reply. Inside `finish(text)`: stop, generic notice at once |
| The provider stalls | speech catches up and waits; no token, no request; the bar stays with Stop available |
| The run never ends | the session waits as long as the run; Stop on either ends it |
| Storage is full when the reply finishes | the reply is read to its end |

## Risks and trade-offs

- **Polling.** Up to 250 ms is added to the first sentence. In exchange the generation code is not touched.
- **Fixed interval.** r0 also stretched the pause after a slow pass. That is gone. If D1 shows a pass above about 25 ms on the phone, one line brings it back.
- **An extra voice-file read.** With early off, R still loads the speech code and reads the voice file once when an eligible stream starts, as it does at the end today. The turn path does not wait for it.
- **Unrelated voice edits.** Any voice edit before the session opens sends that reply to the after-reply path.
- **Possible second attempt.** A voice that fails before being heard is tried again after the reply. That can cost one more request.
- **A sentence waits for the next word.** The last sentence before a provider pause is spoken only when more text arrives or the reply ends.
- **At most one wasted request** on Stop, leaving or a revision: the player loads one item ahead.

Known limitations for the PR body:

1. An in-band Anthropic error is appended to the text as "Error:..." and the turn ends `done`. It is read aloud, as today.
2. The bar says "Reading aloud" while speech waits for more text. The phase is not an audibility signal (#2925).
3. The reach is narrow with default settings (MC-16460); DeepSeek waits for #2936.
4. A literal closing thought tag in the prose of an allowed provider is silenced by the after-reply projection but not during a stream.
5. A device utterance that fails without a sound counts as heard.
6. The cost figures are from a PC only.

## Finding dispositions

| Finding | Answer |
|---|---|
| N1, and F1 with it | **ADDRESSED.** `leave` is its own cause for both teardowns; section 3 lists every caller. T27 (2) unmounts the real screen with an open, unheard session; M44 sends the unmount through Stop |
| N2 | **ADDRESSED.** Hand-over before `finish(text)`; T7 (2), T18, M45 |
| N3 | **ADDRESSED.** T27 (3) and T18 deliver a sentence after the reader was left. The same check changed M6, M9, M12, M13, M16, M19 and M42: a named test did not reach the harmful state, or r1 did not say that it must |
| N4 | **ADDRESSED.** Raising `autoGen` is the first step of `endAuto`; M47 |
| N5 | **ADDRESSED.** `ended` acts only on its own turn; T18, M46 |
| N6, and F4 with it | **ADDRESSED.** Fourth place listed under Expected files |
| Withdraw case | **ADDRESSED.** Section 4, T6, T15, T16, M24b |
| T9's throwing lookup | **ADDRESSED.** The throw comes from the `endpoint` getter, which U reads nowhere else |
| F2, F3, F5, F6 | closed in round 2 |

## Premises

| Premise | State |
|---|---|
| A new turn id per send, so a left-over `outcome` matches nothing else | REOPENED for r1, confirmed (`assistantMeta` in `runSendWith`; "Continue" goes through the same path) |
| Every accepted send emits `cancel:new-send` before its own events | REOPENED for r1, confirmed |
| Two teardowns end automatic reading on unmount, `stopOwnReading` first | REOPENED for r2, confirmed in `UtilityScreen.svelte`; Gate 1 ran the order. No other component of the screen has a teardown that touches a reading |
| Every caller of `stopAuto` and every way a session ends are in the cause table | REOPENED for r2: searched `src` for the exports of R, `stopTTS`, `startSpeechSession` and `startManualReading`; R, `player.ts`, `manualReader.ts` and the native adapter read |
| A chat cannot change its assistant or mode during a run | REOPENED for r2, confirmed (`setUtilityAssistant`, `setUtilityMode`) |
| A clip reports `playing` only after it started | REOPENED for r2, confirmed (`playClip`) |
| A refused settled write leaves the turn `done` | REOPENED for r1, confirmed (`persistSettled`) |
| Save gates are asked only around a tool call | REOPENED for r1, confirmed: `callMCPTool` asks both, and the OpenAI, Anthropic and Google paths hand over only a tool found in the offered list |
| `playNative` sends `playing` before `play()` | REOPENED for r1, confirmed |
| One foreground caller of `settleTurn` | REOPENED in r0, confirmed |
| Tool-free streaming rule | REOPENED in r0, confirmed. `db.useStreaming` must also be on |
| "0.1.3 reads `streaming` as valid" | REOPENED in r0, **wrong**: 0.1.3 has no voice feature. The 0.1.4 part is right |
| Provider emitters, segmenter projection, player `done` rule | REOPENED in r0, confirmed |
| `streaming` shown as `kept` | REOPENED: four test places |
| #2699 overlap | INHERITED FROM SIZING |
| OpenAI's own chat endpoint never puts reasoning into the content | INHERITED: provider behaviour, not provable from this repository. T13 proves only our reader |

Scratch only, outside the repository: `designer-scratch\` beside this file (`cost.ts` with copies of the three segmenter files; `graph.mjs` and `graph2.mjs` for T26).

## For the next tickets

- **#2924:** ownership is `early` plus one live entry in R, and `outcome` answers "has this reply been dealt with". Moving to another surface needs its own cause in `endAuto`. A shared speaker needs that same fact across surfaces. The events carry replies from the `hybrid` surface only; #2924 must widen that check in U and decide which surface answers `streaming`. Moving a chat between surfaces must hand over the reader, not start a new one, or heard text would be requested again.
- **#2925:** `running` now also covers "waiting for more text", so it is even less an audibility signal than before. `begun()` counts items handed to playback, not sound. A first-audible signal should come from the driver next to the point where `playing` is sent, plus an idle state for an open session.
- **#2936:** including DeepSeek means one more allowed pair, a rule for its `endpoint`, and its name in the help text.

## Open items

None.

## Accepted corrections after Gate 1

These statements win over the text above.

- **P1.** "Voice events" and "any voice edit" in section 3 mean every voice event **other than `status-changed`**. The preparation's own refresh can emit `status-changed`, and that must not drop early work. T18 gets a case: a `status-changed` event while preparing or polling changes nothing.
- **P2.** `final` never meets an open early session, because step 2 of the `final` rule hands it over first. The exhaustive settle switch answers "drop" for `final`.
- Note for T27 (3): the case must wait until the reader has started polling before it unmounts. Otherwise it tests the preparation instead.
- **Focus (Gate 2 round 1, F1).** The composer fallback in `leaveBarFocus` applies to keyboard focus only. A tap on Stop leaves the composer alone, because focusing it opens a phone's keyboard over the reply.
