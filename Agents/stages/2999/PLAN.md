STATUS: PLAN READY

## Summary
- **Stage A (shared OpenAI code):** the streamed loop gets a `cancel()` that meets the #2998 contract, answers every tool call exactly once, and can fail with its text kept. The Hybrid-only rules are off unless the caller sets one new request option.
- **Stage B (Hybrid):** a route list with one entry (OpenAI's own service), the "Simplified tool usage" rule, the Stop wait, the tool line, and three help texts.
- **Tool line:** two states below the text: "Using tools" while a call runs, then "Waiting for a reply..." until the next text. Both strings exist in all 8 locales. No line while a question waits for the person.
- **Found in this revision, two defects in r1:**
  - From the second tool round on, today's loop rewrites text it has already shown. Early speech would stop there. Fixed for Hybrid only (A8).
  - Two more help texts become false: `builtinToolsHelp` and `folders.helpStreaming` (B4).
- One PR, one Gate 2, no gated stages. Changed critical contract: **none**. No maintainer question. No real provider request.
- Size: about 310 lines of code (the issue says 150) and about 900 of tests, both ESTIMATE.
- All reproducers are DESIGNED, NOT DEMONSTRATED.

## Changes from r1

| Topic | r1 | r2 |
|---|---|---|
| Tool line (MC-16763) | listed as a risk | A9, B5; S15 to S17; T34 to T43; M29 to M41 |
| Text between rounds | said to be stable; false from the second tool round on | A8; T31 is now a reproducer; M28 |
| Extra blank line (grill pointer) | - | gone in streamed Hybrid replies through A8; the normal chat is unchanged. The pointer's comparison was wrong: an unstreamed reply has the same gap |
| Empty call in a round cut at the token limit (grill 5) | not run | runs with `{}`; the table row, T13 and M16 are dropped |
| Text of a refused first request (grill 7) | every Hybrid stream | OpenAI's own host only; other services keep the raw body. T22, M27a |
| Name of the option | `failStreamOnServerError` | `liveRunStream`, because it now also covers A8 and A9 |
| Help texts | one key | three keys |
| Rulings MC-16764, 16765, 16766 | open or assumed | cited |

Test and mutant ids of r1 keep their meaning; T13 and M16 are not reused.

## Requirements and scope
Base for every statement: 4b7868e7c. Authority: issue #2999; MC-16720, MC-16760 to MC-16763, MC-16765, MC-16766 (product rulings); MC-16764 (scope cut); MC-16460, MC-16461, MC-16464; MC-058.

**Who changes**

| Surface | Change |
|---|---|
| Hybrid and Utility screens, Quick Chat, side chats, "Run now" (all go through `runSendWith`) | stream with tools on OpenAI's own service, with a tool line below the text (MC-16763) |
| The same surfaces without tools, on every OpenAI-style service (OpenAI, DeepSeek, OpenRouter, Custom) | a server error inside the stream fails the reply (MC-16761) |
| Normal chat on OpenAI-style services | only the shared repairs: calls with empty arguments run (MC-16765), one answer per call, `cancel()`, and no text lost just before a failure. Its error behavior and the text between rounds stay (MC-16761, MC-16762) |
| Sub-tasks, scheduled runs, recovered Android records | nothing |

**Out of scope:** Claude (#3000); Google, DeepSeek, OpenRouter and Custom with tools (#3001); in-stream errors in the normal chat and in scheduled replies (#3005, MC-16764); unstreamed replies, also their result after a refused follow-up; a second attempt without streaming (MC-16766).

## Approach and stages

### Stage A: `openAI/chatStreamTransform.ts`, `openAI/requests.ts`, `request.ts`, `finishReason.ts`

**A1. One explicit option.** `requestDataArgument` gets `liveRunStream?: boolean`.
- Comment: set only by a Utility or Hybrid run; never handed to a plugin.
- Meaning: the caller shows the reply while it streams and settles it itself.
- It covers the in-stream error (A2), the refused follow-up (A6), the text of a refused first request (A7), the text between rounds (A8) and the round mark (A9).
- Nothing else tells Hybrid from the normal chat. Do not derive it from `usagePurpose` or `toolLoop`.

**A2. The reader reports a server error.** `OpenAIChatStreamIo` gets an optional `onServerError(message)`. Without it, not one emission changes. The replay (`streamReplay.ts`) and the normal chat never pass it.

| Payload of a line that parses | With the callback |
|---|---|
| `error` is a non-empty string | server error, that text |
| `error` is an object with a non-empty string `message` | server error, that `message`, also when the chunk has `choices` (the shape I remember from OpenRouter, not checked) |
| `error` is any other non-empty object and there is no `choices` array | server error, the object as JSON |
| `error` is `null`, `''`, `{}`, `false`, a number or an array | not an error; read as today |

When a server error is found:
1. Apply the chunk's own `choices` and `usage` first.
2. Emit the text so far. An emission that throws is skipped, as today.
3. Report the usage now. `terminate()` runs no `flush`, so without this step it is lost.
4. Call `onServerError`, then `terminate()` the stream. Queued text is still delivered, later bytes are ignored, and the source is cancelled (Node probe 1).

- The check runs wherever a line parses: complete lines, the unfinished last line, several `data:` lines joined, and the last line at `flush`. So the result does not depend on how the bytes are split.
- After `[DONE]` nothing is read, as today.
- An open thought needs no work: the reader always emits a closed `<Thoughts>` block.
- Not covered: `event: error` whose data has no `error` field, and error lines without `data:`. They are ignored, as today.

**A3. One place builds the read of a round.** A small function returns the transform and a getter for its server error. The first request passes its stored `rule` object; follow-ups go through the same function. `getTranStream(arg)` stays, because tests import it.

**A4. The loop is a promise the stream can wait for.** Today all work runs inside `start()`, so `pull` is never called and `cancel` has nothing to wait for.
- `start()` starts the loop at once, as today, and keeps its promise. The loop does not wait for a reader.
- **`cancel()`:** set a `cancelled` flag, cancel the current source reader, wake any wait, return the loop's promise. That promise never rejects.
  - Contract with #2998: abort the signal, then await `reader.cancel()`. It settles when the running call has reported its step. The tool itself is not awaited, because `callOnClient` races it against the signal.
  - `usageCapture.wrapStream` already passes `cancel()` and its promise on.
  - **Exception, owned streams (`ownedKey` set):** set the flag only and return at once. The source is not cancelled. Their end stays with `endOwnedRead` and `settleOwnedStreamEnd`, as today. An owned stream is never offered tools.
- **The flag is checked** after every `await`: after a read, before a round, before and after each tool, before each request, and before opening the follow-up's stream. After a cancel nothing is emitted and any exception is swallowed.
- **One `fail(error)` for every failure:** wait until the queue is empty (`pull()` wakes the wait), then raise the error. A cancel ends the wait.
  - Why: an error raised right after an emission drops that emission (Node probe 3 lost the last piece).
  - It is used for the cap (`capError()`), a broken connection, a thrown request, A2 and A6. `endStreamForGate` stays for a Stop only.
  - In the normal chat the errors stay the same; only the last text before them can no longer be lost.

**A5. Tool calls: exactly one answer each.** The shared loop gets this for the normal chat too (MC-16765). An unanswered call makes the API refuse the follow-up, the whole path already runs empty calls, and a switch would only keep the defect.

| Call | Sent back | Run? | Answer |
|---|---|---|---|
| Arguments empty or only spaces | `{}` | yes, with `{}` | the tool's |
| Arguments are not valid JSON | `{}` | no | failed: not valid JSON, followed by the raw text |
| Name unknown, or no tool was offered | as received | no | `No tool found with name: ...` |
| No name | left out of the message | no | none, because nothing was sent back |
| Everything else | as received | yes | as today |

- If only calls without a name arrive, the round counts as a reply without calls and ends. No round is charged.
- Filter and correct the calls before `beginToolRound` and before the assistant message is added.
- Add the answer in one place, after the `try`. Today a failure in `encodeToolCall` adds a second answer for the same call. Now it costs only the remembered mark.
- A remembered mark stores the corrected arguments (`{}`), so later sends are valid too.
- A tool that throws is answered as failed, as today.

**A6. Refused follow-up (MC-16762).** When the option is set and the real URL is OpenAI's own host (`isOfficialOpenAIURL(replacerURL)`, already in the file):
- Read the body of each refused attempt. After the last one, `fail` with its message. No alert.
- The number of attempts, the missing pause between them and the gates stay. No tool runs again, because only the request is repeated.
- A follow-up that throws fails at once, as today.
- An in-stream error in a later round fails at once and is not repeated.
- In every other case, today's alert and `close()` stay. That includes tool-free Hybrid streams to other servers, which reach this code only if the server calls a tool nobody offered.

**A7. One text for a server's answer.** `language.errors.httpError` plus the message found by A2's rules in the JSON body; else the raw body; else `HTTP <status>`. Used by A2 and A6, and by a refused first request when the option is set **and** the real URL is OpenAI's own host (`isOfficialOpenAIURL`).
- Reason for the last use: today a wrong key in a tool chat shows OpenAI's message. The streamed path would show raw JSON instead. It is also the message MC-16766 asks for when OpenAI refuses streaming.
- Other services keep the raw body, as today, and `keyLimited` stays on every refusal.

**A8. Text between rounds, option set only.** Text already shown must stay. Today it does not.

| | after round 2 has text | after round 2 called a tool |
|---|---|---|
| Today | `A`, three empty lines, `B` | `A`, one empty line, `B`: the shown text was rewritten |
| Option set | `A`, one empty line, `B` | the same |

- Rule: `prefix` grows by the round's text and by its marks, each followed by a blank line when not empty. Every chunk is `prefix` plus the current round's text. #2998 uses the same rule for Claude (its A2 point 4).
- Why it is needed: `earlyRead.ts` compares the text exactly. After a second tool round it would report a changed reply and stop (MC-16464).
- Without the option, both of today's joins stay byte for byte. In the normal chat the rewrite is a separate defect (see Open items).
- Hybrid never passes `rememberToolUsage`, so its replies have no marks.

**A9. The round mark, option set only.** A chunk key `TOOL_ROUND_KEY` (`'__tool_round'`) beside `FINISH_REASON_KEY` in `finishReason.ts`. A chunk that carries it says: a tool round is running and its next text has not come yet.
- Sent once when `beginToolRound` answers `go`, with the text shown so far.
- Also on the chunk sent when the follow-up opens, and on each chunk of the new round while that round has no text.
- The first chunk with text of the new round has no mark.
- Why in the stream: only there is its order against the text certain. The tool hook can fire before the reader has the last piece of round 1.
- `toolLoop.ts` stays untouched. S2 to S4 send the same key.

**Order when the source ends:** cancelled, then server error, then tool calls, then `close()`. So calls collected before an error never run.

### Stage B: `turnScope.ts`, `utilityConversation.svelte.ts`, `runActivity.ts`, the four screens, `src/lang/*`

**B1. The route list** sits in `turnScope.ts`.
- A constant list of `{ provider, format }` pairs with one line: OpenAI with the OpenAI-compatible format. S2 to S4 add a line each.
- `streamsWithTools({ pin, model, simplifiedToolUse })` is true only when all of these hold:
  1. no connection pin,
  2. the model entry has no `endpoint`,
  3. "Simplified tool usage" is not on (MC-16760),
  4. provider **and** format equal one line of the list. A missing provider or format is no match.
- `runSendWith` passes `streamingPolicy: (tools) => tools.length === 0 || streamsWithTools(...)`, built from the preset copy, `getModelInfo(preset.model)` and `db.simplifiedToolUse`.
- The default `streamingPolicy` stays, so other callers of `buildTurnScope` keep it. Correct its comment.
- Keep this list apart from `typedThoughts`: they answer different questions (does the tool loop work; are thoughts marked).

**Can another service get onto the streamed path?**

| Way | Answer | Label |
|---|---|---|
| Fallback model | Hybrid calls `requestChatDataMain` directly; the fallback list and its retries live in `requestChatData` | SOURCE |
| Preset or connection edited during the run | the run uses a copy of the preset and its pin. A pinned route is refused by rule 1 | SOURCE |
| Custom endpoint or custom model | both are entries without the OpenAI provider, so rule 4 refuses them. Only these two and a pin set `customURL` | SOURCE |
| Own endpoint on a model entry | rule 2 | SOURCE |
| Model list refreshed between the check and the request | the entry can become "as is", but the URL default is still `api.openai.com` | SOURCE |
| Real URL differs from the list | test T4 builds the real request for every listed model and checks the host | test |

**"Simplified tool usage" switched on during a reply that already streams:** the loop reads it live, as today, so text before the next tool call would disappear and the changed-reply notice of MC-16464 would show. Accepted limitation: it needs a settings change in the middle of a reply.

**B2. The option.** The main request in `runSendWith` sets `liveRunStream: true`. The summary request, sub-tasks and scheduled runs (MC-16764) do not.

**B3. `readStream`** (the change #2998 also makes; whichever PR merges second keeps the first one's code and adds what is missing).
- Keep the promise of `reader.cancel()`. After an abort, await it for at most 1 s: `raceAbort(null, promise, { timeoutMs: 1000 })`. The signal must not be passed, since it has already fired.
- **New here: check the signal once before reading.** If it has already fired, the listener never runs, nothing is cancelled and the stored reply can miss a step. In that case cancel and wait the same way.
- Other orders are safe:
  - Abort while a value arrives: the listener has already stored the promise.
  - The stream has ended: the loop had ended before.
  - The read rejects after an abort: the `finally` waits.
- Left over: a call that cannot stop within 1 s (for example while a server is still connecting) is stored without its step, as today.

**B4. Help texts** (`en.ts`; the translator writes the 7 other locales, MC-058). All three state the old rule today.

| Key | New English text |
|---|---|
| `levelStreamingHelp` | Reading starts early with OpenAI, Anthropic and Google models used directly, when response streaming is on and the reply has no thoughts. In chats that offer tools, this works only with OpenAI models, and "Simplified tool usage" must be off. For Google models, "Stream Gemini thoughts" must also be off. Other replies are read when they finish. |
| `utility.builtinToolsHelp`, third sentence only | Replies arrive all at once, except with OpenAI models used directly when "Simplified tool usage" is off. |
| `folders.helpStreaming` | Replies in chats with folder access appear at once, except with OpenAI models used directly when "Simplified tool usage" is off. |

- Each setting name must equal its label in the same locale.
- `ManagerVoice.svelte.test.ts` and `BuiltinToolsToggle.svelte.test.ts` read the keys, not the wording, so they need no edit. `localeParity.test.ts` must pass.
- The issue names only the first key. The other two become false through this change, so they belong here.

**B5. The tool line (MC-16763).**

*What it shows,* for a turn in state `streaming`. The first match wins.

| Condition | Line |
|---|---|
| No text yet | "Waiting for a reply...", as today, also while a tool runs |
| A question waits for the person (approval card, token question, app-data question) | none |
| A tool call is open | "Using tools" |
| The round mark is on | "Waiting for a reply..." |
| Otherwise (text is arriving) | none |

- **Why two states:** one text for the whole round would be false for part of it, because after the tool the app waits for the model, often longer than the tool ran. The second state costs one flag and no new string.
- **Why no line during a question:** the card is on screen and says what is needed. "Waiting for approval" would be wrong for the token question.
- **Text:** `assistantStatusLabel('working')` and `language.utility.waiting`. No new key.

*Where the signal comes from:*
- Open calls and open questions are counted already: `utilityConversation.activity` (`runActivity.ts`), fed by `toolLoop.onToolCall` and the run's `wait`. The assistant's face uses the same counts.
- New: an optional `round` flag on `RunActivity`, and `round(on)` on the handle. It follows the holder and owner rules of the counts. It is optional so that the exact-value tests of `runActivity` stay unedited.
- `readStream` sets the flag from each chunk: on when the chunk has `TOOL_ROUND_KEY`, off otherwise.

*When it ends:*

| Event | What ends the line |
|---|---|
| First text of the next round | the chunk has no mark |
| Reply done, failed or capped | the turn is no longer `streaming` |
| Stop | the abort listener of `readStream` calls `activity.end()`, so the line goes at once and not after the wait of B3 |
| Another conversation or New | both already set `activity` to `null` |
| Any other end of the run | `runSend` ends the activity in its `finally`; late ends of an old run change nothing |

So it needs two things to show, a streaming turn and a live activity. Both end with the run.

*How it is drawn:* one pure function `replyLineOf(turn, activity)` in `runActivity.ts` and one small component `src/lib/Utility/ReplyLine.svelte` (a block `span` in `text-textcolor2`, `data-testid="reply-line"`, no `data-part`). A `span` because the novel view puts it inside a button.

| Surface | Today | Change |
|---|---|---|
| `UtilityScreen.svelte` (Utility, Hybrid, full Quick Chat) | waiting line if `streaming` and no text | the branch becomes the component |
| `QuickChatCompact.svelte` | same | same; the scroll effect also follows the line |
| `SideChatLayer.svelte`, list | same | same; the scroll effect also follows the line |
| `SideChatNovel.svelte` | same, only while a send runs, inside the text button | that branch stays; the component is added below the sentence in the text branch |

- These four files are the only `.svelte` files that read `utilityConversation.turns`.
- Without the scroll change the new line would sit below the visible part, because those effects follow only the text.
- **#2385** changes `SideChatNovel.svelte` too: script part and sprite. This plan adds one import and one line in the text branch, so a conflict is unlikely; whoever merges second checks the import block. `SideChatLayer.svelte` is the same in both worktrees today.

*Limits of the line:*
- Never part of `turn.content`, so never stored, copied or read aloud.
- **Screen readers:** like the waiting line, plain text with no role or live region. The Utility screen's own live region already announces each finished step and does not change.
- Nothing moves, so reduced motion needs no rule. `src/styles.css` is not edited.
- A round in which no call can run (unknown name, invalid JSON) shows only "Waiting for a reply...", which is true.
- A sub-task counts as a tool, so "Using tools" stays while it works.
- A question that does not report its wait would leave "Using tools" on screen. I found such dialogs in the MCP sign-in code and did not check whether a running call can open one. The assistant's face has the same gap today.

### Stop in each phase

| Phase | What happens |
|---|---|
| Before the first byte | no stream exists; the request ends as aborted, as today |
| Stream returned, reading not started | B3's first check cancels |
| During text | source and native request are cancelled; text kept |
| During a tool, its approval or the token question | the call reports `stopped`, `cancel()` settles, then the reply is stored with the step |
| Between tools | the next tool does not start |
| Follow-up being sent, or its refused body being read | the request is aborted; no alert, no error |
| Between retries | no further attempt |
| During the follow-up's text | as during text; earlier text is kept |

## Expected files

| File | Change |
|---|---|
| `src/ts/process/request/openAI/chatStreamTransform.ts` | A2 |
| `src/ts/process/request/openAI/requests.ts` | A3 to A9 |
| `src/ts/process/request/request.ts` | A1, type and comment only |
| `src/ts/process/request/finishReason.ts` | A9, one constant |
| `src/ts/process/utility/turnScope.ts` | B1 |
| `src/ts/process/utility/utilityConversation.svelte.ts` | B1 to B3, B5 |
| `src/ts/process/utility/runActivity.ts` | B5: flag, `round`, `replyLineOf` |
| `src/lib/Utility/ReplyLine.svelte` (new) | B5 |
| `UtilityScreen.svelte`, `QuickChatCompact.svelte`, `SideChatLayer.svelte`, `SideChatNovel.svelte` | B5 |
| `src/lang/en.ts` and 7 locales | B4, three keys |

New tests: `request/openAI/chatStreamServerError.test.ts`, `process/tests/openAIToolStream.svelte.test.ts`, `utility/tests/hybridToolStream.svelte.test.ts`, `lib/Utility/tests/ReplyLine.svelte.test.ts`.

**Changed tests** (all use the real `gpt4o` entry, which is on the list)

| Test | Change |
|---|---|
| `requestScopeCheck.ts` | expects streaming when no tool is offered, or when `staticModel` is in a literal set of OpenAI ids given in the test file. It must not call `streamsWithTools`. Eight suites use it |
| `hybridSend` | the five `useStreaming` `false` assertions on `gpt4o` become `true`; the titles that say "not streamed" change |
| `utilityWorkspaceRun` (two), `utilityRunKeepAlive` (one) | same |
| `turnScope`, `utilityConversation`, `runActivity`, `SideChatNovel`, `SideChatLayer`, `QuickChatCompact`, `UtilityScreen.live` | additions only. The mocked model entry of `utilityConversation` has no provider, so its existing "not streamed" test stays |

None of the not-allowed files is needed. The files checked use CRLF; keep each file's endings.

## Invariants and compatibility
- **I1** A tool runs at most once per received call, whatever is retried or fails later.
- **I2** Every tool call sent back has exactly one answer, and its arguments are valid JSON.
- **I3** Text shown once is a prefix of every later chunk while "Simplified tool usage" is off. Early speech relies on it. Holds with the option set (A8); false at the base after a second tool round.
- **I4** `cancel()` never rejects and settles only after the loop has ended, except for an owned stream.
- **I5** Without the option and the callback, every emission, error and alert of the reader is as at the base, and the loop's text between rounds too. No round mark is sent.
- **I6** A failed Hybrid reply keeps all text received before the failure.
- **I7** The round cap (25 or the set limit), the error cap (5) and the token question end the reply as today, with the same texts. `runSendWith` still replaces the cap's text from `toolLoop.capped`.
- **I8** Each round's usage is reported before its tools run.
- **I9** The tool line shows only for a `streaming` turn with a live activity, and never while a counted question is open.
- **I10** The round mark and the line change no stored byte.

**Changed critical contract: none.**
- No format changes. Stored turns gain no field.
- The reply is still stored once, by `persistSettled`. It now waits up to 1 s after a Stop for a step it could lose before. No order between stores changes.
- Owned Android records are untouched: their cancel path keeps today's behavior and the replay passes no callback.
- `.bin` and `.rtb` are not involved (MC-175, MC-223, MC-350). Upstream sees no difference.
- An ordinary Gate 2 reviewer fits the rule. The Stop order is the part to read most carefully.

**Usage.** A reply that fails is counted only if some usage was reported (`usageCapture`). Earlier rounds count; a first round cut off by an error no longer gets an estimate. That is the rule for every failed reply today.

## Acceptance scenarios

| # | Scenario |
|---|---|
| S1 | A Hybrid chat with tools on OpenAI shows text while it is written; a tool runs once; the reply goes on in the same text |
| S2 | Another service, a pin, an own endpoint or "Simplified tool usage": the reply waits as today |
| S3 | Stop while a tool runs: the reply is stored as stopped, with the stopped step, before the tool ends |
| S4 | Stop in the other phases of the table: text kept, no further tool or request, no alert |
| S5 | A call with empty arguments is run and answered; malformed calls never break the follow-up |
| S6 | A server error in the first or a later round: failed, text kept, message shown, collected calls not run |
| S7 | A follow-up refused after the retries: failed, text kept, server's message, no alert, tools run once. A first request that OpenAI refuses (streaming not allowed, wrong key): failed with OpenAI's message, no second attempt |
| S8 | Normal chat: an in-stream error and a refused follow-up behave as today |
| S9 | Recovered records read as today |
| S10 | Round cap, error cap and token question end a streamed reply with today's texts |
| S11 | Sub-tasks and scheduled runs send as today |
| S12 | Early speech starts during the text before a tool call and goes on after it |
| S13 | The help text is true for all routes, in 8 locales |
| S14 | Note 9: a streamed tool run finishes correctly with the app in the background |
| S15 | While a tool runs, "Using tools" stands below the text; then "Waiting for a reply..." until the next text; then nothing |
| S16 | The line is gone after Stop, failure, cap and end, and during a question |
| S17 | The line shows on all four surfaces, and is never stored, copied, read aloud or announced |

## Required tests
Base for all reproducers: 4b7868e7c. RR = regression reproducer, CG = compatibility guard (may pass before and after), NEW = checks a new function that has no base.

**Fixture rule (MC-329).** Bodies follow OpenAI's stream: a role chunk; text pieces; a tool chunk with id and name and `arguments: ''`; argument pieces; a chunk with `finish_reason`; a usage chunk with empty `choices`; `[DONE]`. Unless a row says otherwise, loop tests use the real `requestChatDataMain` and request code with a fake network, as in `toolLoopBound.svelte.test.ts`.

| Id | Scenario | Class | Expected failure on the base | Test |
|---|---|---|---|---|
| T1 | S1 | RR | the turn's text stays empty until the tool has ended | `hybridToolStream`: real send, request code and `callTool`; the tool's client is held open. Text is visible in state `streaming` before the client answers; final text holds both parts; two requests, one step |
| T2 | S2 | NEW | - | `turnScope`: `streamsWithTools` over all provider and format pairs allows exactly one; false for a pin, an `endpoint`, the setting on, a missing provider or format |
| T3 | S1, S2 | RR | `useStreaming` is `false` on the first row | `hybridSend`: `gpt4o` with tools streams. The setting on, a Claude model and a pinned preset do not (CG rows) |
| T4 | S2 | CG | - | for every entry of the real model list that the rule allows, `previewBody` gives the host `api.openai.com` |
| T5 | S3 | RR | no step in the stored turn | `hybridToolStream`, client never settles, Stop. The stored turn is `stopped`, holds the text and one `stopped` step; one request was sent |
| T6 | S3 | RR | the reply is stored without the step | `utilityConversation`: a stream whose `cancel()` reports a step a few microtasks later. (a) Stop during the read. (b) The request returns a stream after its signal has fired: `cancel()` was called |
| T7 | S3 | NEW | - | `utilityConversation`, fake timers: a `cancel()` that never settles holds the run 1 s, not longer |
| T8 | S3, S4 | RR | `cancel()` settles before the step is reported | `openAIToolStream`: abort and cancel during a tool, two calls in the round. Order is step, then cancel; the second call and the follow-up never happen. Separately, a cancel without an abort waits for the call and starts nothing more |
| T9 | S4 | RR | the source is not cancelled | abort and cancel during text: the body is cancelled, `cancel()` settles. Same during the follow-up's text and while a refused body is being read |
| T10 | S4 | CG | - | a Stop between retries, and one that makes the follow-up throw: no alert, no error for the reader |
| T11 | S5 | RR | the tool is not called and the follow-up holds no answer | empty and blank arguments: called once with `{}`; `arguments` sent back is `'{}'`; exactly one answer |
| T12 | S5 | RR | invalid JSON is sent back, or a call has no answer | one round with valid, invalid, unknown and unnamed calls. Answers match the sent ids one to one; every `arguments` parses; the unnamed call is absent. A round with only unnamed calls ends the reply with one request |
| T14 | S5 | RR | two answers for one id | `rememberToolUsage` on and `encodeToolCall` rejects: one answer |
| T15 | S6 | RR | no callback call; the text looks finished | `chatStreamServerError`: every row of A2's table; error in the same chunk as text; error as last line without a line end; error split over two `data:` lines; bytes after it ignored; source cancelled. Every way of cutting the bytes ends the same |
| T16 | S6 | RR | usage is reported only at `flush`, never at the error | same file, source held open: usage seen before the error is reported exactly once |
| T17 | S6 | RR | reply `Half`, no error (as #2992 probe 4) | `openAIToolStream`, option set: error after text and a collected call. Rejects with the message, last chunk `Half`, no tool run, one request. Also: an error before any text, and an open reasoning part kept closed |
| T18 | S6 | RR | the stream closes | option set, error in round 2: text of both rounds kept, first tool once, no third request |
| T19 | S6 | RR | state `done` | `hybridToolStream`, tool-free, on `gpt4o` and on a custom model: state `failed`, text kept, message in `error` |
| T20 | S7 | RR | alert, and the stream closes | option set, follow-up always 500 with OpenAI's error body: `1 + requestRetrys` attempts, tool once, rejects with that message, text kept, no alert. Rows: body not JSON, empty body, 200 that is not a stream |
| T21 | S7 | CG | - | refused once, then accepted: the reply goes on and the tool ran once |
| T22 | S7 | RR | raw JSON shown | option set, first request refused with 401 on OpenAI's host: the message, as the whole path shows it, and one request. CG rows: another host with the option set, and OpenAI's host without it, keep the raw body |
| T23 | S8 | CG | - | option not set: in-stream error is ignored, a refused follow-up alerts and closes. Option set on another host: still alerts |
| T24 | S9 | CG | - | unedited and green: `streamReplay*`, `streamTransformEquivalence`, `chatStream*.test.ts`, `usageStreams`. One new row in `chatStreamServerError`: without the callback an error chunk changes no emission |
| T25 | S8 | CG | - | an owned stream cancelled by its reader: the body is not cancelled and `cancel()` settles at once. Run `nativeReplyStreamGrant`, `nativeReplyProviderStreams` and `sendChatOwnedStream` unedited |
| T26 | S10 | RR | the last round's text is lost | cap reached in a round that also wrote text, read through `usageCapture.wrapStream`: the reader gets that text, then the cap error. Also 5 failed calls in a row |
| T27 | S10 | CG | - | `toolLoopBound`, all `O2` rows, unedited; `tokenCap` and `toolRounds` suites |
| T28 | S10 | RR | the reply is not streamed | `hybridToolStream`: a streamed reply ended by each cap stores `capped` and the same text as today, plus the text shown |
| T29 | S11 | CG | - | `subRun`, `scheduledRequestRest`, `schedulePrepare`, `scheduledRun*` unedited. In `hybridToolStream`: the summary request does not carry the option |
| T30 | S12 | RR | no `streaming` event | `utilityConversation` with a model entry that has the OpenAI provider and tools offered: `streaming` before the tool, `read()` grows across the follow-up, then one `final` |
| T31 | S12 | RR | the chunk after the second tool round is no longer an extension of the one before (Node probe of the join) | `openAIToolStream`, option set, three rounds with text and two tool rounds: each chunk is a prefix of every later one; last text is `A`, `B`, `C` with one empty line between them. CG row without the option: today's exact strings, with and without marks |
| T32 | S13 | CG | - | `ManagerVoice.svelte.test.ts`, `localeParity.test.ts` |
| T33 | S1 | CG | - | `interceptorChannels`, `interceptorSkipFollowups`, `toolLoopNested`, `globalApi.streamCoalesce`, `latestSnapshot`, `sendChatInterrupted`, `UtilityScreen.earlyRead`, and the eight suites that use `requestScopeCheck` |
| T34 | S15, S17 | RR | no line below the text | each of the four surfaces, mounted with a mocked streamed reply: text, then a call opened through the real `toolCallStartOf`. The line says "Using tools", stands after the text, and goes with the next text |
| T35 | S15, S16 | NEW | - | `replyLineOf`: every row of B5's first table; every other turn state gives none, also with counts and flag left on; no activity gives none |
| T36 | S15 | RR | no chunk has the key `__tool_round` | `openAIToolStream`, option set: marks as in A9, also for a round with an unknown tool only, and on the empty first chunk of the follow-up. CG rows: no key without the option, in a round refused by the cap, or in a reply without calls |
| T37 | S15 | RR | no line below the text | `hybridToolStream` with `UtilityScreen` mounted and the real loop, the tool and the follow-up each held: "Using tools", then "Waiting for a reply...", then none at the first text of round 2 |
| T38 | S16 | NEW | - | `utilityConversation`, fake timers: Stop during a call, with a `cancel()` that never settles. No line right after the Stop, while the run still waits; none after it. A late end of the call changes nothing |
| T39 | S16 | NEW | - | `hybridToolStream`: a refused follow-up, an in-stream error in round 2 and the round cap each end with no line; the next reply starts without one |
| T40 | S16 | NEW | - | `UtilityScreen`, round running: an approval through `onUserWait`, and the in-run token question, each remove the line; after the answer it is back |
| T41 | S15 | CG | - | an unstreamed reply with a tool call: the waiting line from start to end, on all four surfaces |
| T42 | S17 | CG | - | with the line on: `turn.content`, the stored turn, "Copy as Markdown" and `read()` of the speech event do not hold it; the line has no `role` and no `aria-live`; the text of `utility-live` does not change when the line does |
| T43 | S15 | RR | no scroll when a call starts | `QuickChatCompact` and `SideChatLayer` list, `scrollHeight` stubbed: the list is at its end after the line appears without new text |

**Notes**
- T17, T18, T20, T22, T31 and T36 fail on the base because the option does nothing there, not because of a missing export. T36 uses the literal key.
- T34, T37 and T43 look for the line by its text inside the turn, not by the component. The assistant image has the same words as its accessible name, so a search of the whole screen would pass on the base.
- T26 depends on microtask order. The coder must show its failure on the base. If it passes there, relabel it CG and keep mutant M8.

**Note 9 row N1 (S14).** Phone `29f3cde9193f7ece`, by lease, synthetic data only (MC-1666), Wi-Fi off.

*How the app reaches a synthetic server:* a scratch build of the reviewed commit with **one changed line in Rust** (`build_request` in `src-tauri/src/streamed_fetch.rs`). It sends requests for `https://api.openai.com/` to `http://127.0.0.1:<leased port>/` instead.
- The page, the list and the request are exactly the reviewed ones. Only the last network step differs, for streamed and whole requests alike.
- The build is never committed or published. The record names it "test transport", with the diff and the APK's SHA-256.
- Ruled out: wrapping `invoke` in the page (it can't be replaced on this phone, `nativerestore5/R3-debug-sealed-result.md`); the Custom route, a pin or an own endpoint (the rule excludes them); redirecting the name on the phone (needs root and a trusted certificate).
- Precedent: `Agents/stages/rowsweep/build-design.md` patched the same file for a local server.
- The server is a scratch copy of `Agents/Tools/device/mock-openai.mjs` with text before the tool call and about 20 s of streaming per round. The key is a throwaway string.

*Steps:*
1. Model `gpt4o`, Response streaming on, built-in tools on, the server asks for `calculate`. In the foreground first: the line shows below the text and goes with the next text. `calculate` is fast, so "Waiting for a reply..." is the state to look for.
2. Send. Wait for the first words, disconnect DevTools, press Home.
3. Stay away 60 s, return, wait for the end.
4. Force-stop and start the app; open the chat.
5. Repeat with "Simplified tool usage" on. This control is today's path in the same build.

*Pass:* exactly two requests; the second holds one answer for the call; the reply is finished with both texts and one step, also after the restart.

*Also record:* whether the second request reached the server while the app was hidden. If the streamed run waits for the return and the control does not, stop and take that to the maintainer as a question.

**Real provider request:** not needed. The normal chat already sends this kind of tool loop to OpenAI. Unproven without one: the exact shape of a real in-stream error, and that OpenAI accepts `{}` where the model sent an empty string. A single request would need the maintainer's consent.

## Mutants to kill

| Id | Break | Must fail |
|---|---|---|
| M1 | rule 1 (pin) removed | T2, T3 |
| M2 | rule 2 (`endpoint`) removed | T2 |
| M3 | the match uses the format only | T2, T3 |
| M4 | rule 3 (Simplified tool usage) removed | T2, T3 |
| M5 | `runSendWith` does not pass the rule | T1, T3 |
| M6 | `cancel()` returns nothing | T8 |
| M7 | `cancel()` does not cancel the source | T9 |
| M8 | `fail` raises at once, without waiting for the queue | T26, T18 |
| M9 | the flag is not checked before the next tool | T8 (cancel without an abort) |
| M10 | the exception for owned streams removed | T25 |
| M11 | `readStream` does not await the cancel | T5, T6a |
| M12 | no check of the signal before reading | T6b |
| M13 | the wait has no limit | T7 |
| M14 | empty arguments skipped | T11 |
| M15 | raw arguments sent back | T11, T12 |
| M17 | the answer is added inside the `try` | T14 |
| M18 | an unnamed call stays in the message | T12 |
| M19 | tool calls handled before the server error | T17 |
| M20 | `error: null` or `{}` counts as an error | T15 |
| M21 | usage not reported at the error | T16 |
| M22 | the unfinished last line is not checked | T15 |
| M23 | the callback is always wired, also without the option | T23 |
| M24 | the refused follow-up ignores the option | T23 |
| M25 | the refused follow-up ignores the host | T23 |
| M26 | the refused follow-up still alerts | T20 |
| M27 | `runSendWith` does not set the option | T19 |
| M27a | a refused first request ignores the host | T22 |
| M28 | A8's join is not used, or is used without the option | T31 (its two rows) |
| M29 | the line ignores an open question | T35, T40 |
| M30 | Stop does not end the activity: the line stays after Stop | T38 |
| M31 | the line ignores the turn's state: it stays after a failure | T35 |
| M32 | the round mark is sent without the option | T36 |
| M33 | the mark stays on chunks with text | T36, T37 |
| M34 | the mark is missing on the chunk sent when the follow-up opens, or on an empty chunk | T36 |
| M35 | "Using tools" also while waiting for the model | T35, T37 |
| M36 | `readStream` does not pass the mark on | T37 |
| M37 | `round(on)` ignores the owner | `runActivity`, new row: an old run's handle does not change a newer activity |
| M38 | the component is missing on one surface (four mutants) | T34 |
| M39 | the scroll effect does not follow the line (two mutants) | T43 |
| M40 | the line gets `role="status"` | T42 |
| M41 | the line shows "Using tools" in a reply without text | T35, T41 |

## Risks and trade-offs
- **Shared loop.** The rewrite of `start()` touches the normal chat. T23 to T25, T27 and T33 guard it. A separate Hybrid loop would double every later fix.
- **Normal chat, reply deleted while it streams with tools:** the request now ends at once. Today it goes on, and later calls of the round can still run.
- **Unparsable arguments go back as `{}`** with the raw text in the answer. Sending the raw text back would be closer to the model's output, but servers that parse it can refuse the request.
- **An empty call in a reply cut at the token limit** runs with `{}`, as on the unstreamed path (settled by the orchestrator). The model may have been about to write arguments.
- **A stream that ends early without an error** still looks finished, as today. A call in it is treated as complete.
- **OpenAI refuses streaming for some accounts or models** (from memory, not checked): a tool chat that works today then fails with OpenAI's message, and there is no second attempt (MC-16766). Turning Response streaming off restores today's behavior.
- **Known limitation, for the PR body:** an unstreamed Hybrid reply still alerts and counts as finished after a refused follow-up.
- **Streamed and unstreamed Hybrid replies differ in blank lines** between rounds (one empty line against three). Text is otherwise the same.
- **One option, five effects.** Two options would allow mixes nobody needs. If a later ticket wants the errors in the normal chat (#3005) without A8 and A9, it splits the option then.
- **Calls without an id** are sent back as received, as today. OpenAI always sends one; it belongs to #3001.
- **Two small text changes in one round** ("Using tools", then "Waiting for a reply..."). With a very fast tool the first is not seen.

## Size and split
| Part | Code lines, ESTIMATE |
|---|---|
| A1 to A7 | 180 |
| A8, A9 | 20 |
| B1 to B3 | 40 |
| B5 | 65 |
| Help texts, 8 locales | about 5 besides the strings |

**No gated stages.** Stage A alone changes the normal chat without the benefit, and the line makes sense only with streaming. Make A, B1 to B4 and B5 separate commits so that Gate 2 can read them in turn. If Gate 1 wants a smaller PR, the clean cut is before Stage B.

## Premises

| Premise | Status |
|---|---|
| Hybrid calls `requestChatDataMain` directly; fallbacks and retries are only in `requestChatData` | REOPENED |
| Only a pin, the Custom endpoint and custom models set `customURL`; entries with the OpenAI provider have no `endpoint` | REOPENED |
| A chunk with `error` and no `choices` is swallowed; `terminate()` runs no `flush`, delivers queued chunks and cancels the source | REOPENED; second part by Node probe |
| An error raised right after a chunk loses that chunk through a pull-based wrapper | REOPENED, Node probe |
| On Stop the read ends before the step is reported; awaiting `cancel()` fixes the order | REOPENED, Node probe of the pattern, not of the app |
| `callOnClient` races the call against the signal, and `callMCPTool` then reports `stopped` | REOPENED |
| `usageCapture.wrapStream` returns the inner `cancel()` promise | REOPENED |
| Tools offered means no owned record; Hybrid passes no grant | REOPENED |
| On Android, streamed and whole requests both use the native `streamed_fetch` events | REOPENED; behavior in the background is not proven, hence N1 |
| OpenAI's stream format and the need for one answer per call | INHERITED FROM SIZING and memory |
| #2998's contract and its `readStream` change | read in its plan r4; its copies of the five shared files still equal this base (byte compare) |
| `onToolCall` counts each model call and `onUserWait` each approval into `utilityConversation.activity`; it is cleared at the run's end, on New and on another conversation | REOPENED |
| Today's loop rewrites shown text after a second tool round; the unstreamed path has the same wide gap as the streamed one | REOPENED: source, and a Node probe of the two join expressions |
| Early speech compares the text exactly | REOPENED (`earlyRead.ts`) |
| Only the normal chat send passes `rememberToolUsage` | REOPENED |
| Unknown chunk keys are ignored by `readStream` and passed on by `usageCapture.wrapStream` | REOPENED |
| "Using tools" exists in all 8 locales | REOPENED |
| #2385 changes `SideChatNovel.svelte` and `en.ts`, not `SideChatLayer.svelte`, `runActivity.ts` or `utilityConversation.svelte.ts` | file compare with its worktree today; it is still being worked on |

The first nine rows and the OpenAI format row were opened or probed for r1. For r2 I opened `callOnClient`, `wrapStream`, `readStream` and `wrapToolStream` again; the other r1 rows are carried over unchecked. The last eight rows are new in r2.

Probes: r1, one inline Node script with four cases; r2, one inline script for the joins. No probe file kept. No vitest was run.

## Finding dispositions (question check of r1)

| Item | Disposition |
|---|---|
| 1 nothing shows that a tool runs | ADDRESSED: MC-16763, A9, B5 |
| 2 scheduled replies | ADDRESSED: unchanged, MC-16764, #3005 |
| 3 OpenAI refuses streaming | ADDRESSED: MC-16766, T22 |
| 4 empty arguments in the normal chat | ADDRESSED: MC-16765, A5 as in r1 |
| 5 call cut at the token limit | ADDRESSED: restriction dropped |
| 6 unstreamed refused follow-up | ADDRESSED: known limitation, one line for the PR |
| 7 text of a refused first request | ADDRESSED: OpenAI's host only, A7 |
| Pointer: extra blank line | ADDRESSED for Hybrid through A8. REBUTTED in part: the unstreamed path makes the same gap (`requestHTTPOpenAI` joins with a blank line twice) |

## Open items
**Maintainer questions:** none.

**For the orchestrator**
1. #2998 and this ticket both change `readStream`. Whichever merges second rebases; the check before reading is only in this plan.
2. Add two things to #3005 or a new issue: scheduled replies (MC-16764), and the normal chat's join between tool rounds. After a second round it removes blank lines from text already shown, and with "Remember tool usage" on it glues the next text to the mark. The unstreamed path does neither.
3. The issue names one help text; this plan changes three (B4). Dispatch the translator after the English texts are accepted. The `nodevoice` worktree also edits `en.ts` close to `levelStreamingHelp`.
4. N1 needs the `android-build` lease first, then the phone lease.
5. #2385 shares `SideChatNovel.svelte` and `en.ts` (B5). #3000 and #3001 must send `TOOL_ROUND_KEY` and use A8's join when they add a route; put that in their issues.
