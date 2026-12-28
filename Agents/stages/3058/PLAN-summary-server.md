STATUS: PLAN READY

# L48 of #3058 on the Node server, plan r1

Base 656f9f6cc, branch claude/schedsumsrv, Tier 2. Source read only; no test, build or pnpm was run.
S = `src/ts/process/utility/schedules`, N = `server/node`.

## Summary

- The server's runner summarizes a too long chat like the page does. It writes nothing to the save (MC-16980): the summary goes to the server's outbox as a record of its own, before the reply is asked for. A page stores it later through `storeRunSummary`.
- A summary covers **saved turns only**, never a waiting reply. So it needs no order between records.
- The record names what it read by one SHA-256 (`basis`) over the earlier summary and every covered turn. Runner and page both check it against the chat before using it.
- To pages 0.1.4 to 0.1.6 the record is a stray: kept, never removed, never part of the reply's occurrence.
- A waiting summary is one more item in the list of waiting replies. Every place that already uses that list (request, notes, token cap, paused runs that go on) then sees it.
- About 500 application lines (limit named in the brief: 900). `S/scheduledRun.ts` grows by about 40. `N/server.cjs`, `S/runCopy.ts` and `src/lang` are not touched.
- No open product question.

## Requirements and scope

MC-17085 (the chat is summarized first), MC-17420 ("Reply length" does not limit it), MC-16980 (the runner writes no save), MC-16983 (if waiting replies make a request too long, the oldest are left out of that request), MC-16984 (waiting tokens count toward the cap), MC-350. In scope: the Node runner, the outbox record, its import, the card's note. Out of scope: Android in the background, summaries that cover waiting replies, other parts of #3058.

### Behaviour in plain words

A due run reads the chat, the waiting summary and the waiting replies. If together they reach 80% of the model's window, and a summary of the saved chat frees at least 20% of it, the run first makes that summary and puts it on the server. Then it asks for the reply with summary, waiting replies and its own message. Later runs read the summary from the server and do not pay again. The next page that opens stores it in the chat. If the chat changed in the meantime, the page drops the summary and only counts its tokens.

Between 80% and 100%, where a summary would free less than 20%, the run now sends without one, as on the page. Today the server skips it.

### Every end of a run on the server

"Day" is "Tokens per day" and the run. "Chat" is the chat's usage; until the import it counts through the waiting record.

| End | On the server | Day | Chat | What the person reads |
|---|---|---|---|---|
| Under 80%, or 80 to 100% with too little to gain | reply | reply | reply | as today, `done` |
| At or over the window and a summary can't help, or its request does not fit | nothing, no claim | nothing | nothing | `skipped` `prompt-too-long`, existing words |
| Summary and reply succeed | summary, reply | both, once | both, once | `done` |
| Summary fails: provider, empty, too large, cut off | nothing | its tokens | nothing | `failed` `summary`, existing words |
| Stop, time limit or restore during the summary request | nothing | its tokens (restore: none) | nothing | `failed` `stopped` / `timeout` / `interrupted` |
| Server refuses the record (full, 4xx) or gives no answer in time | nothing (or the summary, if only the answer was lost; later runs then use it) | its tokens | nothing (or its tokens) | `failed` `summary` |
| Restore while the record is sent (`schedule-outbox-stale`) | nothing | none | nothing | `failed` `interrupted` |
| The summary reaches the day's limit | summary | its tokens, once | its tokens | `failed` `cap-tokens` |
| The summary reaches the chat's cap | summary | its tokens | its tokens | `skipped` `conversation-cap` |
| Still at or over the window with the summary | summary | its tokens | its tokens | `skipped` `prompt-too-long`; later runs skip without paying |
| Schedule paused, edited or deleted, saving stopped, meanwhile | summary | its tokens | its tokens | `skipped` / `missed` with today's reasons |
| The reply fails after the summary, or its record is refused | summary | both | summary | as today |
| The run pauses for a file change | summary, waiting question | both | both | `failed` `paused`, as today |
| Runner or server dies | before the 200: nothing; after: summary | what was noted before | as the record | `failed` `interrupted` |

### Every end of an import

| Case | Chat | Record | Chat's usage |
|---|---|---|---|
| Chat is what the request read (turns added later do not matter) | summary stored | removed after the save is confirmed | added in the same step as the store |
| This very summary is already stored (crash before the removal, or a second page) | unchanged | removed | not added again |
| Chat has another summary, or a covered turn was changed or removed | unchanged | removed | added only by the page whose removal answers `removed` |
| Chat deleted | - | removed, no notice | - |
| Schedule deleted, chat still there | as the first three rows | | |
| Chat busy on this page, saving stopped or parked, restore running, this page's data not the newest | unchanged | stays, tried at the next pass | - |
| Chat is read-only, a placeholder, or the record can't be read here | unchanged | stays (MC-350) | - |

Nothing is shown for any of these. A chat that is full takes the summary: it adds no turn.

## Record

Key: `schedRecordKey(id, slot, slotAt, SUMMARY_ATTEMPT)` with `SUMMARY_ATTEMPT = 9`, new in `S/scheduleRecordKey.ts`. Runs use 1 to 3, waiting calls 6, and pages claim unreadable records under 1 to 8.

Header, one line, member order fixed (example values):

```
{"v":1,"kind":"summary","key":"<uuid>","restoreGen":0,"at":1797681600000,"needs":["summary"],"bodyBytes":26,"blob":{"kind":"sched-summary","v":1,"conversationId":"c1","through":"t4","basis":"<64 hex>","createdAt":1797681600000,"modelKey":"gpt4o","usage":{"input":300,"output":0,"cacheRead":0,"cacheWrite":0}}}
```

- Body: the summary as UTF-8, 1 byte to `HARD_SUMMARY_BYTES` (equals the outbox's body limit).
- `usage`: `sumReported` over every try of the summary, or null. The reply's record keeps only the reply's own usage and is byte for byte today's.
- The blob has no `id`, `slot` or `slotAt`, on purpose: a page of 0.1.4 to 0.1.6 would otherwise make an occurrence of it.
- No baseline stamp: `basis` is stricter, and after a restore the generation already drops the record.
- `basis` = `sha256Hex` of the UTF-8 of `JSON.stringify([previous === null ? null : [previous.through, previous.createdAt, previous.summary], covered.map((t) => [t.id, t.role, t.content, t.state ?? null, t.error ?? null])])`. These are exactly the members `storeRunSummary` compares.

| | New server | Server 0.1.4 to 0.1.6 (downgrade) |
|---|---|---|
| Append | stored | 400. No real mix: the server serves its runner page. If it happens: `failed` `summary` |
| Stored record | `deliver`; after a restore `dropped` | `unreadable`: kept, takes one of the 256 places, readable again after the upgrade |
| New viewer | imports it; `dropped` is removed without a notice | sees `unreadable`: kept |
| Viewer 0.1.4 to 0.1.6 (cached) | stray: `itemOf` gives no row, `readBlob` answers null (`kind` is not `sched`), key 9 belongs to no occurrence. Never read, never removed. The reply imports as today and is appended after `through`, so the summary still fits | `unreadable`: same |
| Runner 0.1.4 to 0.1.6 | does not read the outbox; skips a long chat as before | the same |

`itemOf` is identical in 5c72b686 (0.1.4), v0.1.5, v0.1.6 and the base (same hash); `readBlob`, `ATTEMPT_KEYS = 8` and the stray rule were read at all three.

## Approach and stages

### 1. Server: `N/scheduleOutbox.cjs`

- `KNOWN_NEEDS` gets `'summary'`.
- `validKind`: `summary` is valid with `needs` containing `summary` and `bodyBytes > 0`.
- `parseAppend`: accepts the third kind; every kind then passes `validKind`, else 400. Header comment and `N/readme.md` say that the folder also holds summaries.
- Class, body read, consume, restore and limits need no change. `push.recordStored` ignores a blob without `tools`.

### 2. The record: new `S/summaryRecord.ts`

```
SUMMARY_KIND = 'summary', SUMMARY_NEED = 'summary'
type SummaryBlob = { conversationId, through, basis, createdAt, modelKey, usage: TokenUsage | null }
basisOf(source: Pick<SummarySource, 'previous' | 'covered'>): Promise<string>
summaryHeader(input: { key, restoreGen, at, bodyBytes, blob: SummaryBlob }): string
isSummaryItem(raw: unknown): boolean                       // header.kind of a listed record
readSummaryItem(raw: unknown): { key, bodyBytes, blob } | null   // class deliver, needs exactly ['summary'], every member checked
resolveSource(saved: Conversation, blob: SummaryBlob): Promise<SummarySource | null>
```

`resolveSource` takes the turns from the one after the chat's current summary point to `through`, null when there are none or `through` is not there, and answers them as a `SummarySource` only if `basisOf` equals the blob's.

`S/runSummary.ts` gets, all synchronous:

```
sourceFits(saved, source): boolean          // the comparison cut out of storeRunSummary, which now calls it
sourceBetween(saved, previous, from, to): SummarySource   // shared by summarySourceOf and resolveSource
summaryStored(saved, compaction): boolean   // stored `through`, `createdAt` and text are this one's
planRunSummary(copy, saved, text, window, estimate, sent = saved)
```

`planRunSummary`: `sent` is what the request would carry with the waiting replies. The 80% test uses `sent`. Source, gain and the last test (`overWindow`, which gives `too-long`) use `saved`. With `sent === saved` it is today's function, estimate count included. `storeRunSummary` keeps its signature and guarantee.

### 3. Reading what waits: `S/waitingReplies.ts`

- `WaitingReply` gets an optional `summary: { compaction: Compaction, source: SummarySource | null }`. Such an item has `pair: null`, `slotAt: createdAt` and the record's usage.
- `WaitingSeams` gets `saved(conversationId)`; `S/scheduledRunBoot.ts` passes `getSavedConversation`.
- `createWaitingReplies`: in the same listing it takes the summaries of the conversation, whether or not the schedule still exists. Their bodies are always read, before the proof, with the existing cache and the existing `gone` and null rules. The proof's judge returns run ids and `saved` together. Then, ordered by `createdAt`: resolve against `saved`, and if it fits, treat it as the chat's summary for the next one. So a summary made on top of a waiting one also works. The result is summaries first, then replies.
- `withSummaries(saved, waiting)` (new, exported): applies, in order, each item whose `source` still fits. Memory only.
- `withWaiting` starts from `withSummaries`. `waitingTokens` counts a summary item unless `summaryStored`; one that does not fit still counts, it was paid. `fitWaiting` always keeps summary items and leaves out replies only.

### 4. Delivery: new `S/nodeDelivery.ts`

The retry loop of `deliverNode`, moved: `DELIVERY_RETRY_MS`, `deliveryEnd`, `utf8ToBase64` and

```
postRecord(seams: { append, now, sleep }, header, body64, windowEnd, restored: () => boolean): Promise<'stored' | 'stale' | 'refused' | 'unanswered'>
```

`deliverNode` maps `stored` to `done`, `stale` to `interrupted`, the rest to `not-delivered`: today's behaviour.

### 5. The run: `S/scheduledRun.ts`

1. `staticReason`: the Node branch answers `{ summarize: false }`; the length is not judged yet.
2. `handleDue`, Node block, after the existing `fullReason(saved, replies)`: `planRunSummary(copy, withSummaries(saved, replies), text, window, estimate, withWaiting(saved, replies))`. `too-long` records `skipped` `prompt-too-long`; else `summarize` is set. After this await comes the existing synchronous `fresh` check, then the claim.
3. `runClaimed`: the Node stretch is unchanged. `summarizeFirst` runs on both hosts. Differences where `nodeRunner` is set:
   - the source is `summarySourceOf(withSummaries(saved, ctx.waiting))`. The Continue rule is inside it (F1);
   - the usage sink does not call `addUsageTo`; the entries of every try are kept for the record;
   - instead of `storeRunSummary`: build the header, `postRecord` with `deliveryEnd(now, run start, minutes)`. `stored`: append the item (key, usage, compaction, source) to `ctx.waiting`. `stale`: `failed` `interrupted`. `refused` or `unanswered`: `failed` `summary`. The last three pass the tokens to `settle`;
   - the measurement after it uses `withSummaries(now, ctx.waiting)`;
   - after `recheck(true)` no message is stored: `copy` is set and the function answers null.
4. **Order:** the answer, `endReason` and the text check with no await between them; post; `note` (the day); measure; then `endReason` and `recheck` in one step; `produce`. The post comes before the day's count, so an end by a limit keeps the paid summary. A Stop during the post does not cut it short, as for a complete reply; the refused `note` or the next `endReason` then ends the run. A reply is never asked for on a summary the server did not confirm.
5. `produce`: the waiting items are fitted when `ctx.waiting` is not empty (today: only with a reply whose text was read). The notes, every attempt and the parts that go on after an answer use `withWaiting` already.
6. Header comments of this file and of the changed modules state the new rule.

### 6. Import: new `S/summaryIntake.ts`, wired in `S/nodeIntakeHost.ts`

- `fetchAll` puts raw items with `isSummaryItem` aside, so the core (`S/scheduleIntake.ts`) never sees or counts them. The host gets `takeSummaries(): unknown[]`, which hands a listing's items out once.
- `startNodeScheduleIntake`: core pass, then `importSummaries(host.takeSummaries(), seams)`, a failure logged, then the core's count. A summary never delays, blocks or changes a reply's import.
- In `S/scheduleIntake.ts` only `readBody` becomes exported. `goneOfOnPage` gives its conversation half to `conversationGoneOnPage(id)`.

`importSummaries(items, seams)`, one after the other, ordered by `createdAt`. Once a record stays, later ones of the same chat stay too, because they may build on it:

1. `readSummaryItem`, then the body, decoded with `fatal: true`. Null: stays.
2. `withCurrentTree(() => ({ saved: getSavedConversation(id), gone: conversationGoneOnPage(id) }))`. Not current: stays. Gone: remove, done. No `saved`, or read-only: stays.
3. `source = await resolveSource(saved, blob)`.
4. **One synchronous step:** sealed, restore running, `cannotSave` or `busyOn`: stays. `summaryStored(now)`: nothing to write. With a source: take the mark count, `storeRunSummary`; true: `addUsageTo` with `modelKey` and the reported usage; false: the chat changed since step 2, stays. No source: refused.
5. Stored or already stored: `saveAndWait` as in the core (`before`, or `count - 1` when nothing was written); not `covered`: stays. Then `outboxConsume`.
6. Refused: `outboxConsume` first; only the answer `removed` adds the usage. So two pages count it once.

`outboxConsume` sends the listing's `restoreGen`, so a restore in between makes the server refuse the removal.

`S/nodeOutboxDrain.ts`: a dropped `summary` is removed without a notice, like an `exception-report`.

### 7. Card and text

`ScheduleRunCard.svelte`: the note shows when `knownWindow && (hostKind !== null || android)`. No new or changed text in the app. Used as they are:

| Key | English | Where |
|---|---|---|
| `cardSummaryNote` | If the conversation gets too long for the model, a run summarizes it first. This is an extra request to the AI provider. | Schedule card, now also on a server page |
| `outcomeFailedSummary` | Scheduled run failed: couldn't summarize the conversation | Toast |
| `lastReasonSummary` | The conversation is too long, and it couldn't be summarized. Open it and choose "Compact now". | Settings row |
| `lastReasonTooLong`, `capReplyTokensSummary` | unchanged | Settings row, Limits card |

`N/readme.md`, the `__schedule-outbox/` line: "the runner's finished replies and the summaries it made of long conversations, one file per record, at most 256 records and 64 MiB. They stay out of backups. The runner's key can list and read these records but cannot remove them. A server older than this version keeps a summary it cannot read; see `unreadable` below."

## Expected files

| File | Lines, about |
|---|---|
| N/scheduleOutbox.cjs, N/readme.md | 15 |
| S/summaryRecord.ts (new) | 120 |
| S/summaryIntake.ts (new) | 125 |
| S/nodeDelivery.ts (new, mostly moved) | 65 |
| S/waitingReplies.ts | 75 |
| S/runSummary.ts | 30 |
| S/scheduledRun.ts | +40 net |
| S/nodeIntakeHost.ts, nodeOutboxDrain.ts, scheduleRecordKey.ts, scheduledRunBoot.ts, scheduleIntake.ts (one word) | 40 |
| ScheduleRunCard.svelte | 1 |

Tests that state the old rule change: in `nodeRunnerRun.test.ts` "T20 the server runner makes no summary" and "saved turns that are too long ... before any list read" (the list is now read first; still no claim); the pin of `KNOWN_NEEDS` in `nodeOutboxToolOutcomes.test.ts`; "a Node page: neither" in `scheduleRunCardSummary.svelte.test.ts`. The three places that build `WaitingSeams` get `saved`.

## Invariants and compatibility

- The runner writes nothing to the save (MC-16980).
- A summary is used or stored only while the earlier summary and every covered turn are those the request read.
- A record leaves the server only after a confirmed save, or when a proven current tree shows that it can't fit or that the chat is gone.
- The reply's record, its key and its import do not change.
- The desktop app and Android: same steps, same estimates, same order. `ctx.waiting` is empty there.
- No new saved format. The stored member is `compaction`, as every version since 0.1.3 reads it. `.bin` and `.rtb`: no change.

## Acceptance scenarios

- A1 Long chat, no page open: summary, then reply; both on the server; the save untouched.
- A2 Later runs, also a paused run that goes on, use the waiting summary and pay nothing for it.
- A3 The page stores it once; a summary that does not fit goes away without touching chat or reply.
- A4 Waiting replies and a last reply that offers Continue are never covered.
- A5 Tokens count once in day, run and chat.
- A6 A failed summary ends the run with its reason.
- A7 Pages and servers 0.1.4 to 0.1.6 lose nothing.
- A8 The page half as before; the card's note on a server page.

## Required tests

R = regression reproducer, **DESIGNED, NOT DEMONSTRATED**, on base 656f9f6cc with existing exports. N = new module or export; its proof is its mutant. G = guard, may pass before and after. D = one-off diagnostic, output in the PR.

Runner rows: new `S/tests/nodeRunSummary.test.ts` on `scheduledRunHarness.ts` with Node seams. Its `append` keeps the posted header and body, and its list and body routes serve those same bytes to the real `createWaitingReplies` (real producer, MC-329). Import rows: new `S/tests/nodeSummaryIntake.test.ts` against the real `server.cjs`, as `nodeIntake.test.ts` does, with records built by `summaryHeader`.

| Id | Scenario | Class | What it proves; failure on the base |
|---|---|---|---|
| R1 | A1 | R | Two appends, summary first: exact header line, body = summary. The reply request holds the summary and no old turn. The reply's header line is today's shape. The conversation object is unchanged. Base: `skipped` `prompt-too-long`, no request |
| R2 | A2 | R | Next day, both records waiting: no second summary; the request holds summary, waiting reply, message. Base: skipped |
| R3 | A2 | R | Run 1 ends at the day's limit, so only a summary waits, no reply. Run 2 uses it. Base: skipped |
| R4 | A4 | R | Saved 50%, waiting replies 40% of the window: `through` is the last saved turn, the summary request holds no waiting reply, the reply request holds all of them. Base: no summary, the oldest replies left out |
| R5 | A4 | R | The last pair offers Continue: `through` is the turn before it and the reply request holds the pair. Base: skipped |
| R6 | A6 | R | Table: refused, empty, cut off, three server errors; Stop, time limit, restore during the request. No append, no reply request, reason and day tokens as in the table. Base: `skipped` |
| R7 | A6 | R | Append answers: 409 full, 400, none until the window ends give `failed` `summary` and no reply request; 409 stale gives `interrupted`; 500 then 200, and `exists`, go on with the same bytes. Base: no append |
| R8 | A5 | R | Summary 300, reply 200: day 500, `attempts` 2, summary header 300, reply header 200. With a failed first try of the summary its tokens are in the header too. Base: day 0 |
| R9 | A5 | R | The summary reaches the chat's cap: `skipped` `conversation-cap`, record kept, tokens once in the day. Base: `skipped` `prompt-too-long`, no record |
| R10 | A1 | R | Still over the window: skipped, record kept; the next day no request. Paused schedule meanwhile: `paused`, record kept. Base: no request |
| R11 | A1 | R | 85% with little to gain: no summary, reply sent, `done`. Base: skipped |
| R12 | A2 | R | `nodeRunnerContinue` rig, a summary waiting: the part that goes on sends the summary, not the old turns. Base: old turns |
| G1 | A1 | G | At or over the window with nothing to gain: skipped, no claim, no request |
| W1 | A2, A5 | N | `waitingReplies.test.ts`: the summary counts while waiting, also when it does not fit, and not once stored; it applies only while it fits; `fitWaiting` drops replies and keeps it |
| W2 | A7 | N | A second summary on top of a waiting one, after an old page imported the reply between them: both apply in order |
| B1 | A3 | N | `basisOf` and `resolveSource`: a change of id, role, content, state, error or order of a covered turn, or of the earlier summary's `through`, time or text, gives null; turns added after `through` do not |
| I1 | A3, A5 | N | Import: `compaction` stored, turns equal, usage added once, record gone; the removal comes after the covered commit. A commit that does not cover: the record stays |
| I2 | A3, A5 | N | Crash between commit and removal, and two pages with the same listing: one store, one usage |
| I3 | A3, A5 | N | Newer summary on the page, or an edited covered turn: chat unchanged, record removed, usage once with two pages; the reply of the same run imports normally before or after |
| I4 | A3 | N | Tree not current, chat busy, saving stopped, restore, read-only, placeholder: record stays, nothing written. Chat deleted: removed. Schedule deleted: stored |
| I5 | A7 | N | Two summaries, the first can't be read yet: both stay; in the next pass both apply |
| I6 | A3 | N | A dropped summary is removed with no notice; a dropped reply still shows one. A waiting summary is not in the export's count |
| S1 | A7 | R | Server: a summary is stored, listed `deliver`, read, consumed, and `dropped` after a restore. Without the token or without a body: 400. An unknown token stays refused. Base: 400 |
| C1 | A7 | G | The core fed the listing item of old pages (no row, this blob, this key) beside the run's reply: reply imported, summary never consumed, count `unreadable: 1` |
| D1 | A7 | D | The released files of 5c72b686, v0.1.5 and v0.1.6, taken with `git show` into a scratch folder: `classifyRecord` gives `unreadable`; `itemOf`, `readBlob` and the pass keep the record and import the reply |
| E1 | A1 to A3 | R | `nodeRunnerWaiting.test.ts`, real server: run, second run, page import: one summary request, the chat holds summary and both replies. Base: skipped |
| U1 | A8 | R | Card on a Node page with a known window shows the note; with an unknown one none. Base: none |
| G2 | A8 | G | `runSummary*.test.ts`, `nodeRunnerRun.test.ts` (deliveries), `nodeIntake*.test.ts`, `importScheduledPair.test.ts` pass unchanged apart from the rows named above |

## Mutants to kill

| Mutant | Killed by |
|---|---|
| Waiting replies are part of the summary's source | R4 |
| The plan measures without the waiting replies | R4 |
| The source ignores a waiting summary | R2, R10 |
| The fit runs only when a reply text was read | R3 |
| `fitWaiting` drops the summary item | W1, R4 |
| The run goes on after a refused or unanswered record | R7 |
| The day is counted before the record is sent | R3 |
| Failed tries missing in the record's usage; summary usage also in the reply's record | R8 |
| The summary item is not added to `ctx.waiting` | R1, R9 |
| Blob with `id`, `slot`, `slotAt`, or an attempt from 1 to 8 | R1 (exact line), C1 |
| A member left out of `basis` | B1 |
| `basis` not checked on the page | I3 |
| Usage added when already stored; or before the removal for a refused one | I2; I3 |
| Refusal decided without a proven tree | I4 |
| Record removed before the commit covers | I1 |
| A later summary of the chat judged after an earlier one stayed | I5 |
| Placeholder treated as deleted | I4 |
| Summary items passed to the core | I6 |
| `validKind` accepts a summary without its token | S1 |

## Risks and trade-offs

**Why waiting replies are not covered.** Covering them would keep more of a chat that nobody opens for weeks. But the summary would then depend on the import of every reply it read: a discarded, held or differently bounded reply would make it unusable, and pages would need an order between records. The gap it would close is already ruled: MC-16983 leaves the oldest waiting replies out of a request, and they still enter the chat. This plan makes the case rarer, since the saved chat is summarized first.

**Why its own record.** Inside the reply's record it would be lost when the reply fails, and pages 0.1.4 to 0.1.6 would hold the reply.

Known limitations, one line each for the PR body:

- If nobody opens the app until waiting replies alone fill 80% of the window, the oldest are left out of requests, as today (MC-16983).
- A cached page of 0.1.4 to 0.1.6 counts a waiting summary as an unreadable scheduled reply in its export question, and shows its "may not have been delivered" notice once after a restore.
- After a downgrade a summary record stays on the server and takes one of 256 places until the upgrade.
- As for replies on the server: tokens of a summary that failed, and estimated tokens of a provider that reports none, count in the day but not in the chat.
- If the page closes right after it removed a summary that no longer fits, that summary's tokens can miss in the chat.
- If the runner dies between storing the summary and counting it, its tokens miss in the day.
- With 255 records waiting, the summary takes the last place and the reply is refused.
- Between 80% and 100% without enough to gain, the waiting replies are left out of the request.
- A run that is both late and too long now reads `late` instead of `prompt-too-long`.
- The page's limits of part 3 (small windows, cut-off answers, Google token counting) hold here too.

Gate 2: `opus-reviewer`; the changed contract is what may be removed from the outbox and when a saved chat's summary is written.

## Premises

REOPENED in source at the base: sizing facts 1 to 14, `storeRunSummary` and `summarySourceOf`, `importScheduledPair`, `withCurrentTree`, `saveAndWait`, `noteAttempt`, the consume route's rules, `HARD_SUMMARY_BYTES`, MC-16980 to MC-16985. At 5c72b686, v0.1.5 and v0.1.6: `itemOf`, `readBlob`, the stray rule, `KNOWN_NEEDS`, `validKind`, the dropped drain.
INHERITED: that the page half behaves as part 3's reviews say; that the server serves its own runner page after a downgrade.

Corrections to the sizing: fact 6 does not apply to 0.1.4 to 0.1.6, whose runners read no waiting records at all (`waitingReplies.ts` came after 0.1.6). Fact 10: a refused summary can be counted once without a trace in the chat, because only one page gets `removed`.

## Open items

None. The refusal of the record by the server uses the existing reason `summary` and its words; the remedy in them ("Compact now") is right for that case too.
