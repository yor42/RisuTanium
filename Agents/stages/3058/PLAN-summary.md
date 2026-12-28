STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# L48 of #3058, plan r1: a scheduled run summarizes a chat that is too long

Base 3ca9caa49, Tier 2. Source read only; no test, build or pnpm was run.
S = `src/ts/process/utility/schedules`, U = `src/ts/process/utility`, K = `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium`.

## Summary

- On the page (desktop app; Android with the app open) a run of a too long chat makes the summary after its claim and **before** its own message is stored. So every end before the message leaves the chat as it was, or with one complete new summary.
- No new saved format. The stored member is `compaction`, in the shape a normal send stores. The only new stored value is the ledger reason `failed` / `summary`.
- A summary is made only if it frees at least 20% of the model's window. That one rule stops a summary at every run for a small window, a large summary and a large checklist.
- The Node runner stays skipped as `prompt-too-long`, with better words, until a second PR. Android in the background stays as it is, and the schedule's card says so.
- One product question (Q1): whether "Reply length" also limits the summary. The plan is built on the recommended answer; the other answer changes one line and one test.

## Requirements and scope

Ruling: MC-17085 "Summarise long chats" (product ruling). In scope: the page runner, the words for all three hosts. Out of scope: L45, L46, L49, L50, changing the checklist, a summary made by the Node runner (PR 2), any file on the brief's do-not-touch list (none is needed).

### Behavior per host

**Desktop app, and Android with the app open.** At 80% of the model's window (same estimate, same window as today; notes never count) the run is no longer skipped. It claims the slot, summarizes everything stored so far, stores the summary, then stores its message and asks for the reply. The chat shows "Scheduled reply being written" with Stop from the start of the summary. An unknown window never triggers, as today.

**Node runner.** Unchanged: skipped as `prompt-too-long` before the claim, from 80%. The words now name two remedies. Run now is offered, as today.

**Android in the background.** Nothing there can summarize, and nothing new is paid. Unchanged in detail: the prepared request is sent whole. From 80% to 100% of the window it normally works. Above the window the provider decides: most refuse it (row `failed`, reason `http 400` or similar, shown as "Last: failed" with "Scheduled run failed"), and some cut the text silently. The schedule's card says this in advance. The first run that comes due while the app is open summarizes the chat, and the next prepared request is then built from the shorter chat, because every saved change prepares it again. The preparer gets no refusal at 100%: the count is an estimate, and a refusal would stop runs that work today.

### Every end of a run (page)

"Chat" is what is stored in addition to usage. Usage of every request is added to the conversation once, as it arrives.

| End | Chat | Day's tokens | Ledger, what the person reads |
|---|---|---|---|
| Below 80% | message, reply | as today | as today |
| At 80%, a summary would free less than 20%, prompt under the window | message, reply | reply | `done` |
| The same, prompt at or over the window; or the summary request itself would not fit | nothing | nothing, no claim | `skipped` `prompt-too-long`, new words, Run now offered |
| Summary and reply succeed | summary, message, reply | both, once each | `done` |
| Summary fails (provider, empty, over the byte limit, cut off at its length) | nothing | its tokens | `failed` `summary`, new words |
| Stop, time limit, restore or chat deleted during the summary | nothing | its tokens (a restore: none, the state is sealed) | `failed` `stopped` / `timeout` / `interrupted`, as today |
| The same after the summary is stored, before the message | summary | its tokens | the same reasons |
| The summary itself reaches the day's limit | summary | its tokens, once | `failed` `cap-tokens`, existing words. The next run needs no summary |
| The summary itself reaches the chat's token cap | summary | its tokens | `skipped` `conversation-cap`, existing words |
| Prompt still at or over the window after the summary | summary | its tokens | `skipped` `prompt-too-long`; later runs skip without paying |
| Schedule paused, edited or deleted during the summary | summary | its tokens | `skipped` `paused` / `changed` |
| Saving parked, stopped, or a restore started meanwhile | summary (in memory; saved if saving recovers) | its tokens | `missed` `cannot-save` / `restore`, `skipped` `saving-stopped` |
| Reply fails after the summary | summary, message | both | as today |
| Run pauses for a file change (desktop) | summary; the message is taken out again as today | both | `failed` `paused`, as today |
| App killed | before the summary's save commits: nothing. After it: summary | what was noted before | `failed` `interrupted` at the next start |

## Approach and stages

### 1. Decide before the claim: `planRunSummary` (new file S/runSummary.ts)

```
SUMMARY_MIN_GAIN = 0.2
type RunSummaryPlan = 'send' | 'summarize' | 'too-long'
planRunSummary(copy, saved, text, window, estimate): Promise<RunSummaryPlan>
```

1. `size` = estimate of `runPromptMessages(copy, saved, text)`. `!shouldAutoCompact(size, window)` gives `send`. This is today's check.
2. `kept` = the same estimate for the chat cut after its current summary point (no turns at all without a summary). `gain = size - kept`: the turns a summary would replace.
3. `summarize` when there is a target, `gain >= 0.2 * window`, and the estimate of `assembleCompactionPrompt(...)` is not `overWindow`.
4. Otherwise `too-long` when `overWindow(size, window)`, else `send`.

Steps 2 and 3 run only at 80% and above. `staticReason` returns `{ skip: string } | { summarize: boolean }` instead of `string | null`. With `seams.nodeRunner` set it keeps today's rule (80% gives `skip: 'prompt-too-long'`) and never plans a summary.

**Why a chat is not summarized at every run:**

| Case | What stops it |
|---|---|
| Normal chat | After a summary about 20% of the window must fill with new turns first |
| Small window, large summary | The new summary counts in `kept`; the next one again needs a gain of 20% |
| Large checklist, persona or instructions | They count in `kept`. The run sends while it fits, then skips at the window without paying |
| Chat far longer than the window (model changed) | The summary request does not fit: skipped, nothing paid |
| Provider fails every day | At most one summary step per due slot (up to 3 tries, only for server errors, as a reply), counted in the day's limits, reported each time |

This replaces the sizing's rule "skip when the prompt without earlier turns is at the threshold". That rule leaves a loop: with 79% taken by fixed parts every run would pay for a new summary.

### 2. One shared request: `requestSummary` (U/utilityConversation.svelte.ts)

Cut out of `runCompaction`; also export `CompactionInput` and `carriesSummaryText`.

```
type SummaryReply = { kind: 'text', text: string, cut: boolean } | { kind: 'failed', transient: boolean } | { kind: 'aborted' }
requestSummary({ preset, mode, input, summaryBytes, signal, usageSink, request = requestWithPreset }): Promise<SummaryReply>
```

It builds exactly today's arguments (`tools: []`, no streaming, `summaryMaxTokens`, no persona). `cut` is true when the answer's `finishReason` is truncated (`isTruncatedFinishReason`) or its usage meter failed. `transient` follows the reply's rule: the request threw, or `failByServerError` without `noRetry`, `keyLimited` or `endsTurn`. A plugin's stream that breaks is not transient.

**The normal send behaves as before:** `runCompaction` keeps its signature, calls `requestSummary`, ignores `cut` and `transient`, and still uses `checkSummary` and `storeCompaction`. `storeCompaction` is not changed. Its missing comparison for the open chat loses nothing: while a send runs, `utilityRunLive` refuses every other run here and the fast-forward waits (`conversationBusyHere`).

### 3. Source and guarded store (S/runSummary.ts, both synchronous)

- `summarySourceOf(saved): SummarySource | null`. Calls `compactionTarget([...ids, ''], [...roles, 'user'], through)`: the virtual last user turn makes the last stored turn the end of the summary. Holds `through`, the previous usable `Compaction` or null, the covered `Turn`s, and their labelled texts.
- `storeRunSummary(conversationId, source, compaction): boolean`. Reads `getSavedConversation` and writes nothing, answering false, unless all hold: the chat exists and is not read-only; `readCompaction` is the very one the request read (same `through`, `createdAt`, `summary`, or none both times), so no clock decides which is newer; every covered turn is still there in the same order with the same role, content, state and error. Then `writeRecordField` for `compaction` (four members, as `persistCompaction`) and `lastPrompt: null`, then `reloadOpenConversation`, so the open view equals the store.

A false answer is no end of its own: the run goes on to step 4.6, which measures and checks the chat as it is.

### 4. Order in `runClaimed` (S/scheduledRun.ts)

Split the stretch into `recheck(item, ctx, own: boolean)` and `appendMessage(...)`. `own` is true once the run itself is live: then `utilityRunLive` (it would find this run) and `isVisible` (a started run goes on when hidden, as today) are not checked. Everything else is.

1. **Synchronous:** `recheck(own: false)`, `reloadOpenConversation`, `startUtilityRun`. Without a planned summary `appendMessage` follows in the same step, exactly as today. With one, no message is stored. `notePageRun` in both cases, so Stop shows.
2. `ctx.run`, keep-alive, `startMinutes`: once, so the summary is under the run's minutes and Stop.
3. **Synchronous:** `summarySourceOf` from the live chat. Null: go to 6. Then the request (below).
4. **Synchronous after the answer:** if the run was ended (`endReason`) return that verdict with the summary's tokens. If the text is `cut` or fails `checkSummary`: verdict `failed` `summary`. Else `storeRunSummary`. Nothing awaits between the end check and the write.
5. `note(tokens)`: the day's count. Refused `cap-tokens`: verdict `failed` `cap-tokens`, tokens 0 (already written). `cancelled` (not a restore): `stopped`; any other refusal: `interrupted`; both with the summary's tokens, since those refusals wrote nothing. Accepted: lower `ctx.tokensLeft` by the tokens when it is not null.
6. Estimate the prompt again. At or over the window: verdict `skipped` `prompt-too-long`, tokens 0.
7. **Synchronous:** `endReason`, `recheck(own: true)`, `appendMessage`. The copy of the preset for the reply is the one read here.
8. `produce`, unchanged apart from the two points below.

Every verdict of steps 3 to 7 passes through the existing `settle` and `finally`. **Never await a save commit in steps 3 to 7:** the fast-forward waits without a limit for a live run, so that would block saving.

**Request of step 3.** `seams.request` through `requestSummary`, with a signal of its own that follows `run.signal`. That signal gets `limitInterceptorsFor` when `guardsRequests(mode, null, assistantId)`, or, for an unbound Utility chat, when `looseToolsTicked()` after `await refreshLooseTools()`: what a normal send does before its summary. It is a separate signal because a scheduled reply in such an unbound chat is not limited today, and stays so. `usageSink` pushes to a local list and calls `addUsageTo` once; the tokens are `attemptTokens(list)`. A transient failure is tried again like a reply: `RETRY_DELAYS_MS`, `endReason`, `note`, at most `MAX_ATTEMPTS`.

**Attempt numbers.** One counter per run: `let noted = 1; note = async (tokens) => { result = await port.noteAttempt(ticket, noted + 1, tokens); if (result.ok) noted += 1; return result }`. The page's and Node's `RunPart.note` becomes `(_n, tokens) => note(tokens)`. So the state file and K/SchedClaims.kt both always see n = attempts + 1. `attempts` can reach 6; it has no upper bound in either reader. `ctx.attempt` and `produce`'s own loop stay 1 to 3.

`endReason(ctx, run)` is `interruptedCause` moved out of `produce`, same results.

## Expected files

| File | Change |
|---|---|
| S/runSummary.ts (new) | Section 1 and 3 |
| S/scheduledRun.ts | `staticReason`, `handleDue`, `runClaimed`, the attempt counter, `endReason`, header comment |
| U/utilityConversation.svelte.ts | `requestSummary` cut out, two exports |
| S/runCopy.ts | The new reason in `outcomeHeadlineFor` and `lastReasonText` |
| src/lib/Utility/ScheduleRunCard.svelte, src/lib/Setting/Pages/ScheduledRunLimits.svelte | One note each |
| src/lang/en.ts and the 7 locales | Texts |
| Tests, `Agents/stages/3058/*`, `Agents/mc/schedsum.md` | |

### Texts

| Key in `scheduledRuns` | English | Where |
|---|---|---|
| `outcomeFailedSummary` (new) | `Scheduled run failed: couldn't summarize the conversation` | Toast |
| `lastReasonSummary` (new) | `The conversation is too long, and it couldn't be summarized. Open it and choose "Compact now".` | Row in Settings, through `lastReasonText` |
| `lastReasonTooLong` (changed) | `The conversation is too long for the model. Open it and choose "Compact now", or use a preset whose model has a larger context window.` | Row in Settings, all hosts |
| `cardSummaryNote` (new) | `If the conversation gets too long for the model, a run summarizes it first. This is an extra request to the AI provider.` | Schedule card, desktop app and Android |
| `cardSummaryNoteAndroid` (new) | `Runs in the background can't summarize and may fail when the conversation is too long.` | Under it, Android only |
| `capReplyTokensSummary` (new, only with the recommended answer to Q1) | `The summary of a long conversation can be longer.` | Limits card, hint of "Reply length" |

`outcomeSkippedTooLong` stays. The card shows `cardSummaryNote` when `hostKind === 'desktop' || android`, never on a Node page.

Release note, proposed: "Scheduled runs now summarize a conversation that has become too long for the model, instead of skipping it. The summary is an extra request. It needs the app to be open; runs on a server still skip such a conversation."

## Invariants and compatibility

- No turn is added, removed or changed by the summary step. The only writes are `compaction`, `lastPrompt: null` and `usage`.
- The schedule's message is stored only after the summary, so the summary can never cover it. `withdrawScheduledTurn` then never meets this summary at the message's id.
- Nothing is written after a Stop except usage.
- A user during the summary: a typed send is refused as busy, "Compact now" is refused, giving the chat an assistant is refused. After Stop a new send may start at once; the stopped run then stores nothing. A change from another page or a sync waits until the run ends, then follows the existing merge, which asks when both sides changed.
- **Older versions.** 0.1.3, 0.1.4, 0.1.5 and 0.1.6 read `compaction` with the same reader, so such a chat opens as one summarized by hand. 0.1.3 has no schedules. In 0.1.4 to 0.1.6 the reason `summary` shows as "Scheduled run failed" and "Last: failed"; Run now is not offered, because it is offered only for `missed` and listed `skipped` reasons. K/SchedClaims.kt stores any reason text in `settle`. This build adds nothing to `RUN_NOW_SKIP_REASONS`.
- `.bin` and `.rtb`: no change.

## Acceptance scenarios

- A1 Long chat, app open: summary, message and reply, in that order; no old message changed.
- A2 The summary fails or is ended: the chat is as before, the person is told, nothing more is sent.
- A3 Every token is counted once, in the day and in the chat; limits, 0 included, hold.
- A4 No repeated summary without need.
- A5 A newer summary, or changed turns, are never written over; the open view equals the store.
- A6 The same plugin limits, persona and tools as the summary of a normal send.
- A7 Node and Android in the background as described; a normal send unchanged.
- A8 Words, on every host.

## Required tests

R = regression reproducer, **DESIGNED, NOT DEMONSTRATED**: must fail on base 3ca9caa49 for the reason given, with only existing exports and the runner harness. N = test of the new module or new words; it cannot run on the base (missing export), so its proof is its mutant. G = compatibility guard, may pass before and after.

Fixture for the runner tests: `scheduledRunHarness.ts` (real claim port, conversation writer and engine), chat turns written by `appendUserTurn` and `settleAssistantTurn`, a mocked window and the length estimate of `runNotes.test.ts`. New file S/tests/runSummaryRun.test.ts; pure parts in S/tests/runSummary.test.ts.

| Id | Scenario | Class | What it proves; failure on the base |
|---|---|---|---|
| T1 | A1 | R | Two requests; the first covers every stored turn and not the schedule's text; `through` is the last old turn; the second holds the summary and the message; old turns deep-equal; `done`. Base: `skipped` `prompt-too-long`, no request |
| T2 | A1 | R | While the summary is pending: turns unchanged, `pageRunIdsFor` names the schedule. Base: no request |
| T3 | A6 | R | The summary's request argument equals the one a typed send makes in the same chat: messages, length, `tools`, no persona. Base: no request |
| T4 | A2 | R | Table: refused, empty, over the byte limit, cut off (`finishReason: 'length'`), three server errors. Each: `failed` `summary`, record equal apart from `usage`, turns equal, no reply request. Base: `skipped` |
| T5 | A2 | R | A server error, then success: sleep of 20 s, one summary, `done`. Base: `skipped` |
| T6 | A2 | R | Stop, time limit, restore, deletion during the summary: no summary, no message, the reason of the table. Base: `skipped` |
| T7 | A2 | R | Stop while the day's count is being written: one complete summary, no message. Base: `skipped` |
| T8 | A3 | R | Summary 300 tokens, reply 200: day 500, chat usage 500, `attempts` 2; with one failed reply try 3 and the run still `done`. Base: day 0 |
| T9 | A3 | R | The summary reaches the day's limit: `failed` `cap-tokens`, tokens once, summary stored, no message. Base: `skipped` |
| T10 | A3 | R | All limits 0: runs to `done`. A run with tools is given the day's rest less the summary's tokens. Base: `skipped` |
| T11 | A3 | R | Q1, recommended: with "Reply length" 1000 the summary asks for 8192 and the reply for 1000. Base: no request |
| T12 | A4 | R | Next day's run after T1 sends no second summary and replies. Base: first run `skipped` |
| T13 | A4 | N | `planRunSummary` table: 79.9% and 80%; unknown window; gain 19.9% and 20%; large summary; large checklist under and over the window; summary request over the window; nothing new to cover |
| T14 | A4 | R | Still over the window after the summary: `skipped` `prompt-too-long`, summary kept, no message, tokens counted; next day no request at all. Base: no request on the first day |
| T15 | A5 | N | `storeRunSummary` refuses: another summary stored meanwhile, also one with an **older** `createdAt`; a covered turn removed or edited; the chat gone or read-only. It accepts turns added after `through` |
| T16 | A5 | R | Chat open in the engine: view and store equal after the summary; another summary written during the request stays in both. Base: no request |
| T17 | A5 | R | Schedule paused, edited, deleted during the summary: `paused` / `changed`, no message. App hidden meanwhile: goes on to `done`. Base: `skipped` `prompt-too-long` |
| T18 | A6 | R | `interceptorGuardOf` of the summary's signal: limited for Hybrid, bound, and unbound with a skill ticked; not limited for plain unbound; the reply's signal in the ticked unbound chat stays unlimited. Base: no request |
| T19 | A1 | R | `desktopPauseRig.ts`: a long chat whose run pauses: message out again, `compaction` unchanged and still usable. Base: `skipped` |
| T20 | A7 | G | Node: existing test "saved turns that are too long..." stays; add one at 85% with a large gain: skipped, no claim |
| T21 | A7 | G | Prepared Android entry: a chat over the window still gives an entry with all turns; after a stored summary the entry holds the summary |
| T22 | A7 | G | `compaction.svelte.test.ts`, `compactionGolden.test.ts`, `runNotes.test.ts` (long checklist skips) pass unchanged |
| T23 | A8 | N | `runCopy`: words for `summary` only with `failed`; `isRunNowOutcome('failed', 'summary')` is false |
| T24 | A8 | N | Card: note on desktop and Android, second line only on Android, none on Node. Limits hint. `localeParity` |

## Mutants to kill

| Mutant | Killed by |
|---|---|
| The message is stored before the summary | T2, T4 |
| The virtual last user turn is dropped (last real message left out) | T1 |
| `storeRunSummary` writes without comparing the previous summary | T15, T16 |
| It compares by `createdAt` only | T15 |
| It does not compare the covered turns | T15 |
| `endReason` not checked between the answer and the store | T6 |
| `endReason` or the recheck left out before the message | T7, T17 |
| The recheck keeps `utilityRunLive` or `isVisible` | T1; T17 |
| Summary tokens also passed to `settle` after an accepted note | T8 |
| The reply's retries count from 2 again (`stale`) | T8 |
| `cap-tokens` of the note ignored | T9 |
| `tokensLeft` not lowered | T10 |
| Gain rule removed, or `kept` taken without the current summary | T13, T12 |
| A cut-off answer accepted | T4 |
| The run goes on to the reply after a failed summary | T4 |
| Interceptor limit set on `run.signal`, or not set | T18 |
| `reloadOpenConversation` left out | T16 |

## Risks and trade-offs

Known limitations, for the PR body:

- Between 80% and 100% of the window, when a summary would free less than 20%, the run sends without one. Near 100% a provider can refuse it.
- With a window under about 40,000 tokens some providers refuse a summary request, because prompt and summary length together exceed the window. "Compact now" has the same limit.
- If the app is killed between storing the summary and the day's count, its tokens miss in the day.
- A due run on Android with the app closed can't summarize; above the window it fails or the provider cuts the text.
- Only providers that report why they stopped let the app see a cut-off summary.
- With "Google Cloud Tokenization" on, the length checks of a long chat send its text to Google to be counted, up to three times per check instead of once.
- After Stop during a request the provider may still charge for it, as for a reply.

Trade-off: a chat long skipped today gets a paid summary at its first run after the update. MC-17085 asks for it; the card and the release note say it.

**Split.** PR 1 is this plan. It mentions #3058 without closing it. **PR 2, Node** (after #2459 is merged) needs:

- a record for the summary in `server/node/scheduleOutbox.cjs`, with a new `needs` token so that older servers and pages keep it unread, sent before the reply's record;
- its import in S/scheduleIntake.ts through `storeRunSummary`, so the record must carry the previous summary's identity and the covered turns' identity;
- later runs reading a summary that still waits on the server (S/waitingReplies.ts), or each run pays again;
- waiting replies taken into the covered turns, or excluded from them;
- the summary's tokens in the record, because the server's runner does not write the chat's usage.

Gate 2 of PR 1: `opus-reviewer`, since the change writes saved chats at a new time.

## Premises

REOPENED in source: sizing facts 1 to 7 and 9 to 11; `noteAttempt` and `settle` on the state file and in Kotlin; the fast-forward's wait; the busy checks of send, "Compact now" and binding; `compaction` readers of 0.1.3 to 0.1.6 (0.1.4 at its release commit 5c72b686, because the local tag of that name is upstream's); headline fallback and Run now of 0.1.4 to 0.1.6.
INHERITED FROM SIZING: fact 8, that the server files belong to the running ticket. Not checked: how each provider behaves above its window.

Corrections to the sizing: the skip rule for prompts that a summary can't help (section 1); a failure must return its tokens to `settle` for every refused note except `cap-tokens`.

## Open items

**Q1 (product, Kind: product ruling).** Does the limit "Reply length (tokens)", 1,000 at the start, also hold the summary?

- **Recommended: no.** The summary has the length of a normal chat's summary: the preset's own, at most 8,192. It still counts in "Tokens per day", "Time per run" and the chat's cap, and the Limits card says it can be longer. Reason: a summary of a long chat often needs more than 1,000 tokens. Cut off there it is refused as incomplete, so with the starting value many runs would pay and fail.
- Other option: yes, the limit holds for both. Then `requestSummary` gets `cappedReplyTokens(summaryMaxTokens(...), caps.replyTokens)`, T11 expects 1,000, `capReplyTokensSummary` is dropped, and `lastReasonSummary` should also name the limit.

No other choice is left open by the rulings.
