STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #3001 stage 4 and #3072: DeepSeek, OpenRouter and Custom stream with tools (Tier 2, plan r0)

Base bfbe592d6. Read in source; no provider was asked and no repository test was run. One scratch probe ran the base stream reader (see Premises). Labels: SOURCE, DOCS (as given in the sizing), SDK (OpenRouter's own open client, `OpenRouterTeam/ai-sdk-provider` at 89cf032d1, `src/chat/index.ts`), REPORT, ASSUMPTION.

## Summary
- The stream reader hands the loop what it received (raw text, thoughts by field, `reasoning_details`, calls with their extras) in an object outside the emitted chunk. The loop sends that back instead of rebuilding it from the displayed text.
- This also fixes a base fault that the sizing missed. With DeepSeek V4 and thinking off, a round that only calls a tool emits nothing, so the reply would end silently without running the tool. Probed on the base reader.
- Calls without `index` stay separate. `__tool_calls` in the chunk stays as it is.
- The route rule goes by model id, not by provider `AsIs`. DeepSeek counts only on `api.deepseek.com`.
- Usage: the loop makes a rough count without waiting, for the token cap. The tokenizer counts every request once the reply has settled. Waiting for the tokenizer inside the loop would stall a hidden Android page.
- #3072: one shared join for both unstreamed paths and `keepRound`.
- About 230 lines of code without tests, one PR, four commits. One open question (Q1); no work waits for it.

## Requirements and scope
R1 to R9 of the brief, under MC-17150 to MC-17153, MC-16760, MC-16762, MC-16763, MC-16880 and MC-16881 (all `Kind: product ruling`).

Out of scope, unchanged:
- a reply without any text;
- the message of a refused follow-up when the reply is not streamed;
- remembered calls of earlier turns, which keep only id, name and arguments;
- scheduled runs and sub-tasks with tools, which do not stream;
- the joins of the streamed normal chat.

## Approach and stages

### Commit 1: blank lines (#3072, MC-17153)
Export the join that `keepRound` already uses (`toolLoop.ts`) as `joinParts(...parts)`: drop `''`, join the rest with `\n\n`, trim nothing. Use it in `keepRound`, `requestHTTPOpenAI` and the unstreamed path of `google.ts`:
- `result = joinParts(simplified ? '' : roundText, marks)`
- success: `joinParts(result, resRec.result)`; refused follow-up: `result`.

| Reply, not streamed | Today | New |
|---|---|---|
| two silent rounds, then `C` | `\n\n\n\n\n\n\n\nC` | `C` |
| `A`, no marks, `B`, no marks, `C` | `A\n\n\n\nB\n\n\n\nC` | `A\n\nB\n\nC` |
| `A`, mark `M`, `C` | `A\n\nM\n\nC` | the same bytes |
| `A`, then a refused follow-up | `A\n\n` | `A` |
| silent round, then a refused follow-up | `\n\n` | `''` |

Reading of MC-17153: an empty marks part between two texts is an empty part too, so row 2 changes. Two parts that both have text keep exactly `\n\n`. The Responses API already gives these results. An empty result is handled like a blank one today (`requestChatData`, scheduled runs and `noteFinishedReply` all trim).

### Commit 2: what is received and sent back (R2, R3)

**Reader (`chatStreamTransform.ts`).** New optional `io.received`, an object the caller creates for each response. The reader's state gets a `round` member that `copyState` copies one level deep (lists and entries, not strings). Before every attempt to emit, the holder is pointed at the `round` of the state that is about to be emitted, tail included. This happens before the emission can throw. Without `io.received` nothing is collected. Emissions are untouched in both cases.

`round` holds:
- `content`: the raw text of choice 0, before the `<think>` rewrite and the JSON extraction.
- `reasoning_content` and `reasoning`, each on its own, joined with the existing `appendStreamingFragment`. A member exists as soon as the server sent it as a string, also as `''`. SDK, in a comment: DeepSeek V4 wants an empty reasoning member back. `null` does not count.
- `reasoning_details`: exists as soon as an array came, also an empty one.
- `calls`.

**Joining `reasoning_details`**
- DOCS: the entry shapes, and that the sequence goes back unchanged and in order. How pieces are joined is not documented.
- SDK, adopted as the rule: `index` cannot be used, because all pieces often carry `index: 0`.
  - A `reasoning.text` piece continues the last entry if that is a `reasoning.text` without a non-empty `signature`.
  - A `reasoning.summary` piece continues the last entry if that is a summary.
  - Everything else is a new entry, unchanged: `reasoning.encrypted`, unknown types, and the first piece after a signature.
- `text` and `summary` are joined with plain `+`, not with `appendStreamingFragment`, which would drop a repeated beginning and break a signature.
- ASSUMPTION: a later non-null member that the entry lacks or holds as null (`signature`, `format`, `id`) is filled in. The SDK does this for `signature` and `format` only.

**Calls**
- With `index`: placed, named and joined as today.
- Extras: every member of a piece except `index`, `id`, `type` and `function`, and every member of `function` except `name` and `arguments`, is kept on that call. The last non-null value wins.
- Without `index` (undefined or null), the first rule that fits:
  1. The id belongs to a known call: that call.
  2. No name: the call touched last. If there is none, a new nameless call, which is not sent back, as today.
  3. The same name as the last call, whose arguments are not a whole JSON object yet, and either the piece has no id or those arguments have begun: the last call.
  4. Otherwise a new call, under the next free number.
- A call without `index` whose arguments are already a whole JSON object takes no more argument text, so a repeated piece does no harm. A call without an id goes back with `id: null`, as today.

**Loop (`wrapToolStream`)**
- `readRound` creates and returns `received`. `getTranStream`, the seam of the frozen tests, passes none.
- Calls come from `received`, no longer from `__tool_calls`, which stays in the chunk only for the frozen comparison.
- The assistant message is `role`, `content` (raw, `''` with "Simplified tool usage"), `tool_calls`, then the members that exist: `reasoning_content`, `reasoning`, `reasoning_details`. In a call, extras follow the known members, so a body without new data keeps its bytes.
- `extractThoughts`, `shouldPassReasoning` and the `replaceThoughtsBlocks` import go away. The display is unchanged.

**One rule for every streamed loop, the normal chat included.** The unstreamed path already returns the received message on every route. Changed bodies, streamed follow-ups after a tool only:

| Server | What changes in the follow-up |
|---|---|
| OpenAI's own host | nothing, byte for byte: it sends none of these members |
| Any other, thoughts in a field | thoughts move from `<Thoughts>` in `content` to the field they came in |
| Models with a thinking flag (DeepSeek, Kimi) | the same `reasoning_content`. Thoughts that came as `reasoning` go back as `reasoning`. Line breaks at the start of the answer are kept |
| Thoughts as `<think>` in the text | the raw text goes back, not the app's block |
| `reasoning_details`, call extras | now included |
| Calls without `index` | separate calls |
| DeepSeek flag, round without text | the tool runs; today the reply ends empty |
| Normal chat with a JSON extraction | the raw text goes back, not the extracted value |

### Commit 3: estimate (R5, MC-17151)
Only for an attempt with `liveRunStream`. `beginUsageCapture` then puts a `trail` on the attempt's fresh meter (optional member, so the test meters stay valid): the finished rounds `{ output, answers }`, whether a request is open (true at first), and the length of the text in front of the open request's own text.

1. `noteToolRound(arg, output)`: called when a round with calls has ended, before `beginToolRound`. `output` is the round's shown text plus the name and arguments of each call. It closes the open request. If the meter has any reported usage it does nothing. Otherwise it adds the round and calls `usageProgress(sum, true)` with a rough sum over all finished requests.
2. `noteFollowUp(arg, answers, prefixLength)`: called when the follow-up stream is open. It adds the tool answers and marks the request open.

**The rough count waits for nothing.** ASCII characters / 4, plus one per other character, over the prompt, the outputs and the answers. Reason (SOURCE, `tokenizerWorkerClient.ts`, `drive/backuplocal.ts`): the tokenizer runs in a worker, and a hidden Android page may be frozen together with its worker. A wait here would stop the tool loop until the app is opened again. It also cannot delay text or a Stop, and it calls no remote counter.

**Settling (`finishAttempt`)**, not awaited, as today:
- Any reported usage in the attempt: only that is recorded, as today. The rough sum is replaced.
- No reported usage and at least one finished round: every text is counted once with today's counters (local `tik` when `usageLocalOnly`). Input = for each request, the prompt plus all earlier outputs and answers. Output = all outputs, plus the open request's text (`lastText` after `prefixLength`). The open request counts when the reply finished or was stopped, not when it failed.
- A failed or capped reply with finished rounds is recorded with those rounds. Reported usage of a failed reply is counted already.
- No finished round: exactly today's path.
- The entry is `reported: null, estimated: {...}`, one per attempt, so the `usageTypes` rule and the request counter hold.

**Prompt size.** `UsageSinkEntry` gets an optional `firstPrompt`. `applyUsage` uses `firstPrompt ?? estimated.input` with source `estimate`; the sum of all requests would start a compaction too early. The `usageProgress` handler of the conversation sets `runReported` for both kinds, and `firstRound` only for reported ones. Otherwise an estimate would be stored as `reported`.

### Commit 4: routes, refusals, speech, help
**R1, `streamsWithTools`.** `ToolStreamRoute.model` gets `id`; new `proxyFormat`, filled by the conversation with `effectiveProxyFormat(preset.connectionPin, db)`. In this order:
1. "Simplified tool usage" on: no.
2. `reverse_proxy`: yes if `proxyFormat` is OpenAI-compatible. `xcustom:::`: yes if the entry's format is. A pin does not matter for these two.
3. Any other model with a pin: no (the entry gate refuses it anyway).
4. `openrouter` in OpenAI format: yes. DeepSeek's own service (provider DeepSeek, OpenAI format, endpoint host `api.deepseek.com`): yes.
5. Any other own endpoint: no. Then today's list.

An id nobody knows also resolves to `AsIs` in OpenAI format, so provider plus format would let it in; hence the ids. **Added models:** `resolveAdded` knows only Google, Anthropic and OpenAI. They have no endpoint and follow today's rows (an OpenAI Responses twin waits). None reaches a new route.

**R4, `reportsServerAnswers`.** New condition: `liveRunStream` and (OpenAI's own host or the request offers tools). One function serves both places:
- Refused follow-up on the three routes: after the retries the reply fails, keeps its text and shows the server's message (MC-17152).
- Refused first request with tools: the message, which is what these chats show today because they are not streamed.
- Refused first request without tools on another host: the raw body, as today.
- Normal chat: unchanged.

**R6, `typedThoughts`.** Add DeepSeek's own service, using the same helper as R1 (exported from `typedThoughts.ts`, imported by `turnScope.ts`). OpenRouter and Custom stay off. **The `<think>` safeguard exists already and needs no code.** `announceStream` gives the segmenter the whole shown text, and rule T in `segmenterProjection.ts` silences everything from the first thought mark, opening or closing. Text read before a late mark moves into the thoughts block, which is MC-16464. T19 pins this.

**R8, exact English**
- `builtinToolsHelp`: "Lets the model keep a checklist and, in conversations without a workspace, check the time, calculate, roll dice and convert units. When response streaming is on and "Simplified tool usage" is off, replies appear as they are written with OpenRouter and with OpenAI, Anthropic, Google and DeepSeek models used directly. Other replies arrive all at once. Not used with the Custom API or custom models. Turn this off if your model doesn't support tools."
- `helpStreaming`: "When response streaming is on and "Simplified tool usage" is off, replies in chats with folder access appear as they are written with OpenRouter, with OpenAI, Anthropic, Google and DeepSeek models used directly, and with OpenAI-compatible servers set up as Custom API or custom models. Other replies appear at once."
- `levelStreamingHelp`: only the list changes: "Reading starts early with OpenAI, Anthropic, Google and DeepSeek models used directly, when response streaming is on and the reply has no thoughts. ..."

**R9: no.** `fail`, `cancel` and the refused body close over the loop's own `cancelled`, `source`, `wake` and `running`, so sharing them needs a new object with its own wiring and saves little. It would also touch `endForGate` in both files, which #3065 changes.

## Expected files
- `src/ts/process/request/`: `toolLoop.ts` (join only), `google.ts` (unstreamed join only), `openAI/requests.ts`, `openAI/chatStreamTransform.ts`, `openAI/types.ts`, `request.ts` (types and comments)
- `src/ts/usage/usageCapture.ts`, `usageTypes.ts`
- `src/ts/process/utility/turnScope.ts`, `typedThoughts.ts`, `utilityConversation.svelte.ts`
- `src/lang/en.ts`, then the 7 locales by the translator
- Tests: `openAIToolStream`, `requestStopAfterTool`, `hybridToolStream`, `turnScope`, `typedThoughts`, `streamTransformEquivalence`, `usageCapture`, `usageCaptureLocalOnly`, one new reader test

Keep clear of the `gateResult(...)` and `capError()` lines (#3065). `origin/main` has moved to 762e78362 (#3069); merge before Gate 2.

## Invariants and compatibility
- I1. Emitted chunks are the same with and without `io.received`. Recorded replies, the stored blob and the frozen readers see nothing new.
- I2. A follow-up to OpenAI's own host keeps its bytes, in the normal chat and in Hybrid.
- I3. One answer per call sent back, in the same order. Servers that send `index` see the same ids, names and arguments.
- I4. No new field goes to a server that did not send it first. `include_usage` stays limited to OpenAI's host.
- I5. The tool loop never waits for a token count.
- I6. Normal chat: the same shown text, usage figures, alert and joins when streamed.
- I7. No stored format changes. An estimate only ever reaches the estimated columns.

## Acceptance scenarios
- S1. Hybrid on DeepSeek, OpenRouter, Custom, a custom model and a pinned preset: text is on screen while a tool runs, and the reply goes on below it. All other routes wait as today.
- S2. The follow-up carries thoughts, `reasoning_details` and signatures as received, each on its own message or call. No `<Thoughts>` in `content`.
- S3. DeepSeek with thinking off calls a tool without a word: the tool runs and the reply goes on.
- S4. Two calls without `index`: both run, each gets its own answer.
- S5. A refused follow-up fails the reply with its text and the server's message. Tools ran once, no alert.
- S6. Custom server without usage: the token limit asks before the tools of the round that passes it. The usage is shown as an estimate of all requests.
- S7. Early speech reads a DeepSeek reply without thoughts and stops at a thought or a `<think>` mark.
- S8. An unstreamed reply after silent tool rounds starts with its text, on OpenAI-style servers and Google.

## Required tests
RR = regression reproducer, all **DESIGNED, NOT DEMONSTRATED** unless noted. CG = compatibility guard, passes before and after. NEW = checks a rule without a base. Pre-fix base for all: bfbe592d6. RR rows of the loop go through `requestChatDataMain` with `liveRunStream`, a tool and the route's model or URL; the base streams those when called directly, so they fail on the defect and not on the route.

| Id | Sc. | Class | Test, and the expected failure on the base | Fixture |
|---|---|---|---|---|
| T1 | S1 | RR | `streamsWithTools`: all DeepSeek entries, `openrouter`, `reverse_proxy` and `xcustom` in OpenAI format, both also pinned. Base: false | real model list |
| T2 | S1 | CG | Refused: Custom in Anthropic and Google format, DeepInfra, DeepSeek with another host, NanoGPT, an unknown id, a pin on OpenRouter, every new route with "Simplified tool usage" | real model list |
| T3 | S1 | RR | Hybrid send per new route: text on screen while the tool is held, `stream: true`, the expected host. One row: global format Anthropic, pin format OpenAI. Base: no text until the end. Custom rows need a workspace, because built-in tools are not offered there (`pureToolsGate.ts`) | DOCS |
| T4 | S2 | RR | OpenRouter round: `reasoning`; `reasoning_details` with two text pieces, a signature-only piece, a new text piece, two summary pieces and two encrypted entries, all `index: 0`. The exact assistant message is expected. Base: no details, `<Thoughts>` in `content` | DOCS shapes, SDK order |
| T5 | S2 | RR | Two indexed calls, each with its own `extra_content`, and one unknown member in `function`. Base: missing | DOCS |
| T6 | S2 | RR | Rows: Custom without flags with `reasoning_content`; the same with `reasoning`; `<think>` in the text; DeepSeek V4 with `reasoning_content: ''`. Base: the block in `content`, or no member. Extra CG row: DeepSeek V4 with thoughts, same `reasoning_content` | DOCS; `''` SDK |
| T7 | S2 | CG | OpenAI's host: the follow-up body equals a literal string, live and normal chat | OpenAI shape, DOCS |
| T8 | S3 | RR | DeepSeek flag, round with only a call: the tool runs, the follow-up is sent. Base: one request, empty reply. **Reader part demonstrated:** 0 emissions, 3 without the flag | DOCS |
| T9 | S2 | CG | New rows in `streamTransformEquivalence` (details, extras, calls without `index`): emissions equal the frozen reader. New: the same with and without `received` | mixed |
| T10 | S2, S4 | NEW | Every cut of the bytes of T4 and T11, with and without a final line end, gives the same `received` | as T4, T11 |
| T11 | S4 | RR | Two whole calls without `index`, with ids: two tools, two answers. Base: one call with `{"q":1}{"q":2}`, not run. **Reader part demonstrated** | REPORT |
| T12 | S4 | RR and CG | Without `index`: two calls without ids (RR); a whole piece sent twice (RR); pieces with the same id and name (CG); later pieces without id and name (CG) | REPORT |
| T13 | S5 | RR | Another host with tools: refused follow-up fails with the message, text kept, tool once, no alert (existing T23 row changes). Base: alert and close | DOCS error body |
| T14 | S5 | RR and CG | Refused first request on another host: with tools the message (RR, base: raw body); without tools the raw body (CG; existing T22 row gets `tools: []`) | DOCS |
| T15 | S6 | RR | Custom without usage, two rounds: `usageProgress` is called with `true` before each round's first tool, and the second sum includes the second prompt. The tokenizer mock never resolves, and the tools and follow-ups still run. Base: never called | stream without `usage`, REPORT |
| T16 | S6 | RR | Settled entry for that reply: exact estimated sums, `reported` null, `firstPrompt`. Rows: finished; stopped during a tool (no open request); stopped in the last text; refused follow-up (finished rounds only). Base: first prompt and visible text, or no entry | as T15 |
| T17 | S6 | CG | Reported usage in a live reply: reported entry only and no estimate. Normal chat and a live reply without tools: today's figures. Pinned: only the local tokenizer | OpenAI shape |
| T18 | S6 | NEW | Hybrid on Custom: the cap question comes before the second round's tool runs, and declining stops the reply. The stored prompt size is the first prompt with source `estimate` | as T15 |
| T19 | S7 | RR and CG | `typedThoughts` true for DeepSeek's own service (RR), false with another endpoint or a pin, for OpenRouter and Custom (CG). Reader plus segmenter with the DeepSeek flag: `reasoning_content` and `<think>` early and late, no secret spoken, text before the mark spoken (CG) | DOCS |
| T20 | S8 | RR | `requestStopAfterTool`: the unstreamed OpenAI and Google rows without marks get the new strings; new row with two silent rounds; refused follow-up after `A` and after a silent round. Rows with marks and streamed rows keep their strings (CG). The OpenAI extraction row loses its leading blank lines | existing |

Existing tests whose expectations change on purpose: `T22`/`T23` "another host" (`openAIToolStream`), the rows of T20, the DeepSeek and "none with an own endpoint" rows of `typedThoughts.test.ts`, and the host table of `hybridToolStream` T4. CI's `localeParity` covers R8.

## Mutants to kill
| | Mutant | Must fail |
|---|---|---|
| M1 | Custom judged by the global format instead of `proxyFormat` | T3 |
| M2 | OpenRouter/Custom matched by `AsIs` and format instead of the id | T2 |
| M3 | DeepSeek accepted on any endpoint | T2, T19 |
| M4 | `content` taken from the shown text | T4, T6 |
| M5 | thoughts always returned as `reasoning_content` | T4, T6 |
| M6 | an empty member that was received is dropped | T6 |
| M7 | text pieces also join after a signature | T4 |
| M8 | encrypted entries are joined | T4 |
| M9 | extras put on the first call only | T5 |
| M10 | `received` noted after the emission instead of before | T8 |
| M11 | the tail copy shares its lists with the committed state | T10 |
| M12 | `index ?? 0` restored for calls without `index` | T11 |
| M13 | argument text still added to a whole call | T12 |
| M14 | `reportsServerAnswers` back to the host check | T13 |
| M15 | its tool condition removed | T14 |
| M16 | the loop awaits the tokenizer | T15 |
| M17 | the count is noted after the tools | T15, T18 |
| M18 | the open request is counted after a failure or during a tool | T16 |
| M19 | an estimate is also recorded when usage was reported | T17 |
| M20 | `trail` without the `liveRunStream` condition | T17 |
| M21 | `firstRound` also set by an estimate | T18 |
| M22 | DeepSeek removed from `typedThoughts` | T19 |
| M23 | the join keeps empty parts, or trims a part that has text | T20 |

## Risks and trade-offs
- **Normal chat bodies change** on servers that send thoughts, details or extras (table in commit 2). They become what the unstreamed path sends already.
- **The rough count differs from the settled one.** Both are estimates; the ledger holds only the settled one.

Known limitations, one line each for the PR:
- The estimate leaves out the tool definitions, attachments and signatures, as today.
- If a server reports usage for only some requests of a reply, only the reported part counts.
- Two calls without `index` and id to the same tool with empty arguments count as one.
- A server that sends an empty 200 answer or garbage after `[DONE]` is read as today.
- Thoughts that DeepSeek sends as unmarked text would be read aloud (accepted, MC-17150).
- Remembered calls of earlier turns carry no signature, as today.

**Release check, needs a real provider and the maintainer's consent**
1. DeepSeek V4, thinking on, two tool rounds: the follow-ups are accepted; do thoughts always come in `reasoning_content`?
2. DeepSeek V4, thinking off: a tool call without text; early speech.
3. OpenRouter with a Claude thinking model: two tool rounds, signature accepted.
4. OpenRouter with an OpenAI reasoning model and with Gemini 3: encrypted details accepted, parallel calls.
5. Google's OpenAI-style API as Custom server: two calls in one round. Is `index` missing, and is the thought signature accepted?
6. A local Custom server that reports no usage: the token limit asks during a long tool run.
7. A refused follow-up on each route (for example no credit): the message is readable.

A Note 9 run with a fake server can cover: hidden during a tool round on a Custom server without usage, Stop, and the token cap question.

## Premises
- REOPENED (source read): the route rule and its caller; model entries, unknown ids and `resolveAdded`; the reader; both tool loops; `reportsServerAnswers`; usage capture, meter, sink and `applyUsage`; the tokenizer worker and the frozen page; `announceStream` and rule T; both unstreamed joins; the existing tests named above.
- REOPENED (probe on the base reader, `C:/Users/yoonc/AppData/Local/Temp/risu-b715/hybopen/plan1/scratch/probe.mjs`): DeepSeek flag with a wordless call gives 0 emissions; two calls without `index` give one call with joined arguments; `extra_content` is lost.
- REOPENED (public source): how OpenRouter's own client joins `reasoning_details`.
- INHERITED FROM SIZING: DeepSeek's and OpenRouter's documented fields and usage reporting; `extra_content` and the missing `index` of Google's OpenAI-style API; some Custom servers report no usage.
- Correction to the sizing: "DeepSeek works once streaming is allowed" does not hold for a round without text (T8). A plain switch of the route rule would have shipped that.

## Open items
**Q1 (product; nothing waits for it).** Some older self-made or local servers refuse `stream` together with tools, or answer with plain JSON. (From memory, older llama.cpp builds did; not checked.) Hybrid replies with tools on such a Custom server work today and would then fail with the server's message.
- **A, recommended:** as planned. The reply fails with the server's message, and turning response streaming off brings back today's behavior. No extra code; the normal chat with tools has the same limit today.
- B: send the first request again without streaming when it is refused or not a stream. This sends every truly refused request twice.

No other product question is open.
