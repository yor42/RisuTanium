STATUS: PLAN READY

Paths: S = src/ts/process/utility/schedules, N = server/node, ST = S/tests. Base ad76e2ef8. Everything here comes from reading source; no test, build or probe was run.

## Summary
- The server's waiting call stores `cards`, the desktop's member with the desktop's limit (512 KiB).
- The server's `finish` posts the cards record itself, in the same synchronous turn as the landing record and after it. It takes the cards the runner hands over, else those of the entry, as the desktop landing does. So the endings that never start the loop need no runner change.
- A run without a reply gets the same kind of record with blob `v: 2`. A page stores its cards in the chat and applies none. A page of today's main can't read `v: 2`, keeps it and applies nothing.
- A server that refuses a waiting call with its cards (400 or 413) is asked again without them, so the question is never lost because of cards.
- Order: a paused run counts as of its first question. That is one open product question (see Open items); the other answer changes one value.
- S/unattendedRun.ts gets simpler: `suggests` and `serverFolder` leave `loadAppData`.
- About 150 application lines, 8 locale files included. No split needed.

## Requirements and scope
| Ruling | What this plan does |
|---|---|
| MC-17472 | Cards of every part are made when the paused run's reply is imported |
| MC-17530 | Without a reply they are stored in the chat and none is made |
| MC-17580 | The last run's value is made. Which run is last is settled for paused runs below |
| MC-17392 | A page makes the changes. N/runnerWriteGuard.cjs is untouched |
| MC-17390, 17391, 17470, 17471, 17473, 17581 | Unchanged: the shipped take, intake and apply |
| MC-350 | Entries and records of older versions read as today |

Not in scope: applying without a visit; any change to the desktop app, Android or normal chats.

### Every end of a paused run
"Entry" means the cards up to the last stored question. "All" also has those of the part that ran after it.

| End | Cards | Records | What the user sees |
|---|---|---|---|
| Allowed or denied, then a reply | all | reply, cards v1 | reply; the changes are made and listed |
| No answer in time | entry | landing, cards v2 | note how it ended, cards with Apply and Discard |
| Schedule edited, paused, or its switch saved off while it waits | entry | landing, cards v2 | same |
| Permission for the folder revoked after the claim | entry | landing, cards v2 | same |
| Denied, but the run can't go on | entry | landing, cards v2 | same |
| Allowed, but the change failed or the model can't go on | entry | landing, cards v2 | same |
| Went on, then failed, was stopped or reached a limit | all | landing, cards v2 | same |
| Reply refused by the server (400, 413) | all | landing without a reply, cards v2 | same |
| Runner replaced while a part ran | entry | landing (`interrupted`), cards v2 | same; suggestions after the last question are lost with the reply |
| Stopped while a question was being stored | all | landing, cards v2; none of both if the question was never stored | same; or as an ordinary stop |
| Question refused by the server | all | the run goes on as if denied; the row of its end applies | as that row |
| "Read app data" turned off while it waits, then a reply | entry | reply, cards v1 | cards stay, reason `permission` |
| Chat or schedule deleted | none kept | both records are removed at the visit | as today |
| Restore while it waits | gone with the entry | none | as today |

### Every point where something can stop
| Where | Result |
|---|---|
| Server restarts between question and answer | The entry with its cards is on disk; nothing is lost |
| Runner page replaced between question and answer | Same; the new one reads the entry in full |
| Runner page replaced during a later part | Row "Runner replaced" above |
| Answer of a create or an again lost | The repeat sends the same entry and gets `exists` |
| Answer of a finish lost | The repeat gets `exists`, or `absent` if a page already took the reply. Neither writes a cards record |
| Server killed, or its disk fails, between the two records of a finish | Reply kept, cards lost (known limitation) |
| Page closed during the import | The record stays; the next visit goes on, as in part 4 |

## The stored member and the record

### Waiting call (`save/__schedule-pauses/<key>.json`)
`pause.cards?: { readsEpoch: string, member: object }`, the last member of `pause`. `member` is what `irisCardsMember` returns; the server never looks inside. No version number changes.

**Limits, in stored bytes.** `cardsBytes` is 512 KiB of `JSON.stringify(cards)`. `REQUEST_LIMIT` of create and again becomes (256 + 16 + 512) KiB = 784 KiB.

**Why a file never passes 1 MiB (`fileBytes`).** The request contains the whole `pause`, and the server stores the listed members of it re-encoded by the same `JSON.stringify`, so `pause` takes at most 784 KiB. The rest of the entry (epoch, dates, answer, claim of at most 64 characters) takes under 1 KiB, also after answer, claim and continue. This covers every member, also `ask.summary`, which has no limit of its own.

| Member | Limit | Stored at most |
|---|---|---|
| `ask.args` | 128 KiB of text | 256 KiB (it is a JSON text; quotes and backslashes double) |
| `ask.view` | 64 KiB | 64 KiB |
| `blob` + `tools` + `external` | 28 KiB | 28 KiB |
| `run` | 16 KiB | 16 KiB |
| `cards` | 512 KiB | 512 KiB |
| Sum of all at once | | 876 KiB; the request limit stops it at 784 KiB |

A call that fits today's 272 KiB still fits with 512 KiB of cards. Only a larger one is asked again without its cards.

**The runner keeps the cards small enough.** The sink limit of the desktop, `Math.min(turnBudget(userLimit), 2 * (PAUSE_CARDS_BYTES - 4096))`, now also holds on the server for a run with `approve` or `earlier`. A reply has at most 10 cards, so 4 KiB is enough for the member's frame.

**Finish request.** `{claim, header, body64?, cards?}` with `cards` as plain JSON. It fits the 6 MiB limit: 5,505,024 bytes of base64 for the largest body, 65,536 for the escaped header line and 524,288 for the cards make 6,094,848 of 6,291,456. So the reply can't be refused because of cards.

### The cards record of a landing
Kind `cards`, `needs: ["cards"]` and the body are as in part 4. The server builds the header with the members in the order of `cardsHeader`:

| Member | Value |
|---|---|
| `key` | `schedRecordKey(blob.id, blob.slot, blob.slotAt, 11)`, as for an ordinary run |
| `restoreGen`, `at` | the entry's; the landing header's |
| `blob.conversationId`, `blob.schedule` | `pause.blob.conversationId`, `pause.blob.id` |
| `blob.reply` | the entry's key |
| `blob.armHash`, `blob.assistantId` | `pause.arm.hash`, `pause.assistant` |
| `blob.readsEpoch` | `cards.readsEpoch` |
| `blob.createdAt` | `entry.storedAt`, the time of the first question; `again` keeps it |
| `blob.v` | 1 with a reply (byte for byte the shape of part 4) |

**Nothing is to be applied:** `blob` has `v: 2` and one more last member, `replied: false`. The version is needed, because today's page ignores a member it doesn't know and would make the changes. Not chosen: a new `needs` token (more places, same effect), or judging by the empty reply text on the page (today's page doesn't).

### Which run is newer
A paused run counts as of its first question. An ordinary run's `createdAt` is the end of its only part, so this is the matching moment.

- **When it matters:** only while two records wait at once. Otherwise the shipped check decides: a text changed since the suggestion is never overwritten.
- **Example a user would notice:** Monday's run suggests description A and asks. Tuesday's run suggests B and asks. On Wednesday you answer Tuesday's question first, then Monday's, and close the page. Thursday's visit finds both. By first question, B is made and Monday's card says "a later run changed this too", with Apply. By end, A is made.
- **Fit with a pass:** records are walked oldest first. A paused run's record is walked before those of runs that started after its question, although it arrived later. If it has to stay, it holds back only newer records of its chat, and it never waits for them, so nothing can block in a circle. If a newer run's change was already made, its card is decided and claims nothing; the older card then reads "changed" and stays.
- A v2 record is never tried, so it never makes an older card stay.

## Approach and stages

### 1. Server (N/schedulePauses.cjs)
1. `PAUSE_LIMITS.cardsBytes = 512 * 1024`; `REQUEST_LIMIT = (256 + 16 + 512) * 1024`.
2. `readCards(value)`: `{readsEpoch, member}` with exactly these two members, or null.
3. `readPause`: `cards` absent stays absent; present but not readable answers null (400, as `run`). It is the last member of the result, so the comparison in `create` and `again` covers it.
4. `tooLarge`: also `pause.cards !== undefined && jsonBytes(pause.cards) > limits.cardsBytes`.
5. `list`: `const { run, cards, ...pause } = read.entry.pause`. `readOne` keeps them.
6. `cardsKeyOf(blob)`: UUIDv5 as `schedRecordKey` with attempt 11, over `crypto.createHash('sha1')`.
7. `cardsRequest(key, entry, cards, replied, at)`: `{header, body64}` as in the table above; the body is `JSON.stringify(cards.member)`.
8. `finish`, after the reply's append. Nothing awaits between the first append and the release:
   ```js
   if (appended.status === 200) {
       appendCards(key, entry, readCards(request.cards) ?? readCards(entry.pause.cards), hasBody, landing.header.at);
       releaseLanded(key);
   }
   return appended;
   ```
   `appendCards` does nothing for null, calls `outbox.append`, logs an answer other than 200, and catches and logs everything thrown. The answer of `finish` is always the reply's.
9. The branches `exists`, `absent`, stale and refused stay as they are and write no cards record. A repeat therefore can't bring back a record a page already removed.

N/scheduleOutbox.cjs and N/server.cjs don't change: the kind is known, and the routes read `REQUEST_LIMIT`.

### 2. Runner
1. **S/nodeRunnerTransport.ts:** `pauseFinish(key, claim, header, body64?, cards?: PauseCards)` adds `cards` to the body only when given.
2. **S/nodePauses.ts:** one helper around create and again:
   ```ts
   /** Stores a call. One the server refuses with its cards is asked again without them: the question matters more. */
   async function orWithoutCards(pause: PauseEntry, send: (pause: PauseEntry) => Promise<RunnerAnswer>): Promise<RunnerAnswer>
   ```
   It sends once. On 400 or 413 with `pause.cards` present it sends the entry without `cards` and answers that. `create: (body) => orWithoutCards(body.pause, (pause) => pauseCreate({ ...body, pause }))`; `again` alike. A server of today's main or 0.1.6 answers 413 above 272 KiB, so this also protects the question there.
3. **S/unattendedRun.ts:**
   - `const suggests` and its comment go. `loadAppData(run)` loses its two other parameters, and its early return for `!suggests` goes. `propose: appData !== null`.
   - `turnBytesLimit` loses `!serverFolder &&`.
   - `register` always answers `{ cards, pausedCards }`.
   - `buildLoop` keeps `serverFolder` for the folders.
4. **S/scheduledRun.ts, `continueRun`, `deliver`:** the server posts the text as it is cut here, so on the Node runner it is cut with the cards on the turn, as `deliverNode` does.
   - `const cards = seams.nodeRunner === undefined ? undefined : ctx.loop?.pausedCards?.() ?? entry.cards`, put on the turn as `[IRIS_CARDS_KEY]: cards.member`.
   - If that leaves an empty text (the user lowered the turn limit meanwhile), the text is cut again without the cards. The reply is then kept and the page finds no room for the cards.
   - On the desktop the call stays as it is.

`pauseApprover.build`, `Further.cards`, `earlierCards`, the note to the model, `land`, `endStopped`, `pendingFinishes` and `deliverFinish` already carry the cards on both hosts. `endWaiting`, `runResume` and `runDenied` need nothing: the server reads the entry.

### 3. Page
1. **S/cardsRecord.ts:** `readCardsRecord` answers `{ key, restoreGen, replied, blob }`. `v === 1` gives `replied: true`. `v === 2` with `replied === false` gives `replied: false`. Anything else is null. `cardsHeader` stays: the runner posts only runs with a reply.
2. **S/cardsIntake.ts, `importOne`:** `holdRunCards` and `applyRunCards` run only when `record.replied`. The take, tree proof, `storeCards`, renewed take, covered save and removal are the same for both.
3. **S/cardsIntake.ts, `triedCards`:** a record with `replied === false` is passed over in the same test as a schedule that is no longer armed. It doesn't hold its chat.

The switch, "Read app data" and "Always allow" are read before each change by the shipped `readAuth` and `applyOne`, with the arm hash and epoch of the record.

### 4. Texts and comments
**Removed:** `scheduledRuns.cardAppDataPauseNoteServer` in all 8 languages and its block (`{#if hostKind === 'node' && pauseInForce}`) in src/lib/Utility/ScheduleRunCard.svelte.

**Changed:** `scheduledRuns.cardAppDataNoteServer`. "They're made right away while RisuTanium is open" isn't true for a run that waits for an answer. Proposed first sentences, the rest unchanged; the translator does the seven others:
> "Each run prepares its changes. Once its reply is finished, they're made right away if RisuTanium is open, or the next time you open it. Until then, a backup or another program doesn't have them. ..."

**Still true:** `cardAppDataRepeatNoteServer`, `cardAppDataHttpWarning`, `cardAppDataWarning`, `cardAppDataReadingOff`, `cardPauseNote`, `cardPauseNoteNoReply`, `iris.cardLeftOvertaken`. The last two sentences of the repeat note hold for the recommended order; with the other order "newest change" would also still read right.

**Comments that become untrue:**

| File | Place |
|---|---|
| N/schedulePauses.cjs | header (the member `cards`, the second record of a finish), `list`, `finish` ("Appends the landing record and then removes the entry") |
| S/pausedCall.ts | `PauseCards` and `PauseEntry.cards` ("Only the desktop app sets it") |
| S/toolPauses.ts | `cardsBytes` ("the server has no such member") |
| S/nodePauses.ts | `finish` ("only the desktop app's landing takes them") |
| S/nodeRunnerTransport.ts | `pauseFinish` |
| S/scheduledRun.ts | header paragraph on suggestion cards; `pendingFinishes` ("of a run of the desktop app") |
| S/unattendedRun.ts | header ("On the server only a first part has them ... loses them"), `pausedCards`, `loadAppData` |
| S/cardsRecord.ts | header and `readCardsRecord` (two versions) |
| S/cardsIntake.ts | header (stored, and applied only after a reply) |
| N/readme.md | the `__schedule-outbox/` item: one sentence, "The suggestions of a run that asked and then gave no reply are only stored in the chat; a page older than this version keeps such a record unread." |

## Expected files
| File | App lines, about |
|---|---|
| N/schedulePauses.cjs | 65 |
| S/nodePauses.ts, S/nodeRunnerTransport.ts | 18, 4 |
| S/scheduledRun.ts | 10 |
| S/unattendedRun.ts | 15 changed, fewer in total |
| S/cardsRecord.ts, S/cardsIntake.ts | 8, 10 |
| S/pausedCall.ts, S/toolPauses.ts (comments) | 3 |
| ScheduleRunCard.svelte, 8 files in src/lang | 3 removed, 16 |
| N/readme.md | 1 |

**Existing tests that change on purpose:**
- ST/runCardApply.test.ts, "a part that goes on with a server folder is offered none".
- ST/nodeRunnerCards.test.ts, T15.
- src/ts/process/utility/tests/advertisedForAppData.test.ts: the pins of `suggests` and of the `loadAppData` call. New pins: the exact call `loadAppData(run)` and `propose: appData !== null`.
- ST/toolPauses.test.ts, "cards are limited here, left out of the listing, read back whole and dropped by the server".
- ST/schedulePausesServer.test.ts, "the create and again routes take 16 KiB more than before": the 280 KiB rows must move above 784 KiB.
- ST/cardsRecord.test.ts, "reads back": the answer has `replied`. Its row with only `v: 2` still reads null.

## Invariants and compatibility
1. The hidden browser writes no character, setting or chat.
2. The landing record is stored first. Nothing about cards changes its bytes or the answer of `finish`.
3. One cards record per run. A repeated finish never makes another.
4. A change and its mark go into one save, under the server's take.
5. A record without a reply is never applied, by no build.
6. A file of a waiting call stays under 1 MiB.
7. A run that never pauses, the desktop app, Android and normal chats behave as before. One exception is under Known limitations (schedules set to ask, turn limit above 1 MiB).

| | Server 0.1.6 | Server main | New server |
|---|---|---|---|
| **Runner 0.1.6 or main** | as today | as today | as today: it sends no `cards`, so no record |
| **New runner** | The question waits, if needed without its cards. The unknown members `cards` are dropped. Reply intact, cards lost | same | full |

| Viewer page | v1 record of a paused run | v2 record |
|---|---|---|
| 0.1.6 | one stray record it can't read, kept; replies import | same |
| main | applied, as for an ordinary run | kept unread, nothing applied. Later cards of that chat wait until a new page opens |
| New | applied | stored in the chat, none applied |

An older server that meets an entry with `cards` (after a downgrade) reads it, because the 1 MiB limit is the same. It sends the cards in its listing, drops them at the next question and ignores them at the finish. Call and reply survive. Server 0.1.6 lists a cards record as `unreadable` and keeps it.

## Acceptance scenarios
- **A1** Suggest, ask, allow or deny, suggest again, reply: one cards record with all cards, numbered through; the visit makes them.
- **A2** As A1 with a server restart and a new runner before the answer, and with three questions.
- **A3** Every end without a reply: cards in the chat, nothing changed.
- **A4** Question and reply survive refused, oversized or unstorable cards.
- **A5** A repeated finish makes no second record.
- **A6** Newest wins between two paused runs, and between a paused and a later run.
- **A7** The listing holds no cards.
- **A8** Switch, reading or "Always" turned off: cards stay.
- **A9** Restore: no cards record.
- **A10** Old and new builds behave as in the tables.

### Rows for the running app
Server, one browser, a paired hidden browser, fake model, made-up data.

| Row | Steps | Expected |
|---|---|---|
| L1 | Suggest a persona text, ask, allow, end, visit | Nothing changed before the reply; then changed, listed, Undo works |
| L2 | The same with Deny | Same |
| L3 | As L1 with a second suggestion after the answer | Both made, numbered 1 and 2 |
| L4 | Restart the server while the question waits, then allow | As L1 |
| L5 | Turn the schedule's switch off while it waits | Run ends without a reply; cards in the chat; Apply by hand works |
| L6 | Let the question expire | Note how it ended, cards below it, nothing changed; Discard works |
| L7 | Two windows open during L1 | Made once |
| L8 | The example of "Which run is newer" | As the chosen order says |

## Required tests
R = regression reproducer on ad76e2ef8, each **DESIGNED, NOT DEMONSTRATED**. G = compatibility guard, may pass before and after. N = test of a new rule. D = diagnostic.
Entries come from the real `buildPauseEntry`, members from `irisCardsMember` over drafts of the real tools, keys from `schedRecordKey`.

| Id | Scenario | Class | Base and expected failure, or what it proves | Where, fixture |
|---|---|---|---|---|
| P1 | A7: create with cards; entry file and full read have them, `list` hasn't; an equal repeat gives `exists`, other cards conflict; `again` replaces them. Malformed cards: 400 | R | the file has no `cards` | schedulePausesServer.test.ts, module rig |
| P2 | Sum: 128 KiB of quotes as args plus cards just under 512 KiB through the real route. Then answer, claim, continue, again and finish each answer 200, and the file stays under 1 MiB after each. Cards one byte over the limit: 413 | R | create answers 413 | same, server rig |
| P3 | A4: create and again answered 413, and 400, with cards: one more request without them, its answer counts. Without cards: one request. `finish` posts `cards`, and no such member without them | N | | nodePausesContinue.test.ts |
| P4 | A1: finish with a body: two records. The cards header equals `cardsHeader` for the same input, the key equals attempt 11, `createdAt` equals `storedAt` also after an `again`, the body equals the member | R | only the reply record | schedulePausesServer.test.ts, `continued` |
| P5 | Handed-over cards win over the entry's; malformed ones fall back to the entry's | N | | same |
| P6 | A3: finish without a body, from waiting (expired) and from continuing: `v: 2`, `replied: false`; `readCardsRecord` answers `replied: false`; an entry without cards gives no record | N | | same |
| P7 | A4: the outbox has one free place; and the rename of the cards record fails: `finish` answers the reply's 200, the reply is listed, the entry is gone | N | | same, `outboxCount`, `rec.fail` |
| P8 | A5: finish repeated after the cards record was consumed while the reply still waits: `exists`, no new cards record. Finish refused by a full outbox, by a wrong claim, and after a restore: no cards record | N | | same |
| P9 | A1: replaces T15, allow and Deny; the later part suggests; the note names the earlier cards; one v1 record with cards 1 to n; persona and characters unchanged on the runner | R | the later part is refused "Not allowed in this scheduled run" and there is no cards record | nodeRunnerCards.test.ts, pause rig with real server.cjs |
| P10 | A2: server restart plus `newRunner` before the answer; three questions with a card each; a middle part with reading off | R | no cards record | same |
| P11 | A3, one row each: expired, schedule saved off, model that can't go on, provider fails after a second suggestion, runner replaced while `continuing` | R | no cards record beside the landing | same |
| P12 | Turn limit off: cards up to the limit, one more refused with the size text; the stored entry has all of them, sent in one create request | N | | same, request log |
| P13 | A long reply with cards: text and cards fit one turn, checked with `turnBytes` and the shipped reserve. Second row: turn limit lowered below the cards during the pause: the reply isn't empty | N | | same |
| P14 | A3: a v2 record: cards stored pending without a reason, no value changed, record removed; Apply by hand then works | N | | nodeCardsIntake.test.ts. The record comes from the real server: create, then finish without a claim |
| P15 | A6: an older card with a newer v2 record on the same value: the older one is made. Two v1 records of paused runs, finished in the reverse order of their questions: the one asked later is made, the other says `overtaken` | N | | same; entries through create, Deny, claim, finish |
| P16 | A8: the switch off, another epoch, "Always" removed, each on a v1 record of a paused run: reason `permission`, record removed | G | the apply path is shipped | same |
| P17 | A server part that goes on is offered the suggestion tools, with `cards` and `pausedCards` (replaces "is offered none") | R | no `iris-` tools | runCardApply.test.ts |
| P18 | Reader: `v: 2` with `replied: false` reads; `v: 2` without it, `v: 1` stays `replied: true`, `v: 3` null | N | | cardsRecord.test.ts |
| P19 | toolPauses row: the server now stores the cards and answers 413 over the limit, as the desktop | R | the entry file has no `cards` | toolPauses.test.ts |
| P20 | Desktop: desktopPauseCards, desktopPauseLanding and the other T-rows of nodeRunnerCards and nodeCardsIntake pass unchanged; localeParity covers the removed key | G | | existing. Two pages and a lost take stay covered by T7 and T30 of nodeCardsIntake |
| P21 | A10: from `git show` of 85fd31b75 and ad76e2ef8 in scratch: old server modules take new requests and read a new entry file; old page code meets a v1 and a v2 record | D | the two tables; the result goes into the PR text | scratch outside the repository |

## Mutants to kill
| # | Mutant | Must fail |
|---|---|---|
| M1 | `readPause` drops `cards` | P1 |
| M2 | `list` sends `cards` | P1 |
| M3 | `REQUEST_LIMIT` stays 272 KiB | P2 |
| M4 | No `cards` test in `tooLarge` | P2, P19 |
| M5 | No second request without cards | P3 |
| M6 | `pauseFinish` drops `cards` | P3, P9 |
| M7 | `finish` ignores the entry's cards | P6, P11 (expired) |
| M8 | `finish` ignores the cards handed over | P5, P9 |
| M9 | `v` is always 1 | P6, P11 |
| M10 | The answer of the cards append becomes the answer of `finish`, or its throw escapes | P7 |
| M11 | Cards are appended before the reply, or in the `exists` branch | P8 |
| M12 | `createdAt` is the time of the finish | P4, P15 |
| M13 | The page applies a v2 record | P14 |
| M14 | `triedCards` counts a v2 record | P15, first row |
| M15 | `readCardsRecord` takes `v: 2` without `replied: false` | P18 |
| M16 | `propose` only for a first part | P9, P17 |
| M17 | The sink's limit for a waiting run is left out on the server | P12 |
| M18 | `deliver` cuts the text without the cards | P13, first row |
| M19 | The second cut for an empty text is removed | P13, second row |

## Risks and trade-offs
**Why the server builds the record.** The other way, a record built by the runner, needs changes at five endings, loses the cards when the runner closes after `finish`, and has to learn the time of the first question. The price is a twin of the key derivation and of the header order on the server; P4 pins both to the page's code.

**Known limitations** (one line each in the PR body)
- If the server is killed or its disk fails between the two records of a landing, the reply is kept and the cards are lost.
- If the outbox has no room for the cards record, the cards are lost, as in part 4.
- Suggestions made after the last question are lost when the runner is replaced before the reply, as the reply is.
- A new runner page on an older server: suggestions of a paused run are lost, although the model was told that they are kept.
- A question over 272 KiB together with very large cards can be stored without them. Endings that never start the loop then have none.
- For schedules set to pause and ask, one reply's suggestions take at most about 508 KiB, as on the desktop. This matters only with a turn limit above about 1 MiB.
- A question over 272 KiB that was refused before can now wait, if its parts keep their own limits.
- If another run's change was made while the question waited, the card reads "changed" and offers only Discard, as on the desktop.
- If the turn limit is lowered during a pause, the reply can be cut shorter or the cards may find no room.
- A reply cut at the turn limit can lose its lines about the asked calls when its cards are stored.
- Until a new page opens, a page of today's main holds back later cards of a chat with a v2 record.
- The limitations of part 4 (busy pages, lists, two pages at one moment) hold for paused runs, too.

## Premises
REOPENED in source: all sizing facts 1 to 11 at the functions named there; `buildPauseEntry` callers and `postPause`; `finish`, `releaseLanded`, `create`, `again` in N/schedulePauses.cjs; `parseAppend`, `appendOnce`, `consume` in N/scheduleOutbox.cjs; the routes and the 413 answers in N/server.cjs; `push.recordStored` (ignores a cards header); `boundAssistantTurn`, `fitTurnSteps`, `storeRunCards`; the card limit (at most 10).

Two corrections to the sizing:
- Fact 2: `endWaiting`, `runResume` and `runDenied` rely on a landing that reads the entry. With this plan the server's landing does, so they stay as they are.
- Direction D2: the server takes the cards from the request or the entry; the runner posts nothing after `finish`.

Read with `git show`: N/schedulePauses.cjs at 85fd31b75 differs from the base only by the push hook. Its outbox doesn't know `cards`, and its page has no code for them.

INHERITED from part 4: a 0.1.6 page counts a cards record as a stray and still imports replies; two pages and the take. P21 runs the first again.

NOT PROVEN: that the hidden browser gets a clean 413 answer from an older server for a body above its limit (the route's own handler answers it; the connection itself wasn't tried). P21 covers it.

## Open items
**Open product question (blocks nothing; built as recommended).** Two runs that both stopped to ask suggest different texts for the same thing, you answer both and don't open the app until they have finished. Whose text is used? MC-17580 says "the last run's", but was asked about runs that don't pause.
- **The run that asked later (recommended).** In the example Tuesday's text, whatever order you answered in. The other stays a card marked "a later run changed this too", with Apply. A suggestion Monday's run makes after your answer also counts as Monday's.
- **The run that finished later.** In the example Monday's text, because you answered it last. In code: `createdAt` becomes the time of the finish, and P4, P15 and M12 turn around.

Proposed Kind for the answer: product ruling. No other question is open.

**For the orchestrator:** the translator is needed for one removed and one changed key. The stage handoff's part 4 text about part 5, and CHECKLIST-server.md item 7 ("A continued part on a server makes no suggestions"), are replaced by this part; say so in its checklist.
