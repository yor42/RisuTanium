STATUS: PLAN READY

Paths: S = `src/ts/process/utility/schedules`, U = `src/ts/process/utility/conversations`, I = `src/ts/iris`. Base 76085744c.
Evidence: source reading, plus one run of four existing test files on the unchanged base (see Premises). No new test has been run.

## Summary
- When a run pauses, its suggestion cards go into the desktop's pause entry as one new member, `cards`. Each later part starts from them, so numbering, limits and repeats cover the whole run.
- Every landing puts the cards on the landed turn. Only a landing with a reply applies them, through the shipped `holdRunCards` and `applyRunCards`.
- A later part hands its cards to the landing as an optional last argument of `finish`. Without it, the landing uses the cards in the entry.
- The stored-size limit is enforced when the model suggests something, so no card has to be dropped later. No new user text is needed.
- A part that goes on may suggest only with an explicit `!serverFolder`. A paused run on a server still suggests nothing, also after irissrv's change.
- On the screen, the line that says how the run ended moves above the cards (MC-17530).
- About 190 application lines, no format version change, no new product question.
- One caveat for part 4, not caused by this plan: see Open items 1.

## Requirements and scope
| Ruling | What this plan does |
|---|---|
| MC-17472 | Cards from before and after a question are applied when the reply lands |
| MC-17530 | A paused run that ends without a reply keeps its cards, and applies none |
| MC-17390, 17391, 17470, 17471, 17473 | Unchanged: the shipped apply runs as it is |
| MC-17392 | The server is part 4; nothing here changes a server run |

Not in scope: the server; applying cards after a restart that a closed app left behind; a run that never paused and gave no reply (as in part 2, it stores no turn).

**Files of irissrv, not edited:** `scheduleOutbox.cjs`, S/scheduleIntake.ts, S/nodeIntakeHost.ts, and `deliverNode` in S/scheduledRun.ts.

## Approach and stages

### 1. The entry member
```ts
/** The suggestions of every part so far. Only the desktop app sets it. */
type PauseCards = { readsEpoch: string, member: JsonObject }   // member: exactly what irisCardsMember returns
PauseEntry.cards?: PauseCards
```
- **S/pausedCall.ts:** the type, `PAUSE_CARDS_BYTES = 512 * 1024`, `readPauseCards(value): PauseCards | null` (a string `readsEpoch` and an object `member`), and one line in `readStoredEntry`. The member is kept as stored; `readIrisCardShapes` stays its only interpreter.
- **S/toolPauses.ts:** `tooLarge` also refuses `cards` over the limit. `list` leaves `cards` out, as it does `run`.
- **Where it is added:** in `pauseApprover.build`, after `buildPauseEntry`, beside `folderKey`. Inside `buildPauseEntry` it would use up the byte budget of `withEntrySteps` and the steps would be lost.

**Why 512 KiB fits the 1 MiB limit of an entry.** The other members take at most: args 256 KiB (128 KiB of text, at most doubled when stored as a string), view 64, group 28, run 16. That is 364 KiB, plus the short summary and the envelope.

### 2. Suggesting in every part (S/unattendedRun.ts)
- `const suggests = run.earlier === undefined || !serverFolder`. It replaces both `run.earlier === undefined` tests for suggestions: `propose` in `assembleRunScope`, and the early return in `register`. `loadAppData` gets it as an argument. It doesn't rely on `wantsAppData`.
- `ContinuedLoopRun.earlierCards?: PauseCards` seeds the sink.
- `RecordingRunLoop.pausedCards?: () => PauseCards | undefined` reads the cards without holding anything. It is set only with `!serverFolder`, and answers undefined when there are no cards.
- `cards()` keeps its signature and its effect, because irissrv calls it.
- `readsEpoch` in the answer is the one of the earlier cards if there are any, else this part's.
- **Size:** for a desktop run that has `approve` or `earlier`, the sink's `turnBytesLimit` is `Math.min(turnBudget(limit), 2 * (PAUSE_CARDS_BYTES - 4096))`. The sink takes half of it. This changes something only when the user raised the turn limit above about 1 MiB or turned it off. A suggestion over it is refused with the existing "too large to keep" text to the model.

### 3. The sink (I/irisCardSink.ts, U/irisCards.ts)
- New input `earlier?: { drafts, full }`. `held`, `heldBytes` and `full` start from it.
- **An equal draft** (same tool, target, args, `fp` and `stamp` as an *earlier part's* card) answers "stored" and adds nothing. The test comes before the limit tests. Otherwise a repeated delete would hit its limit of 1 and mark the reply `full`, which would be untrue.
- Why it matters: the `fp` of an added lorebook entry or a new character doesn't depend on the list, so two equal cards would both apply.
- Repeats inside one part behave as today.
- U/irisCards.ts: `irisCardText(draft)` (the canonical text that `irisCardBytes` already measures) and `draftsOfMember(member)`.

### 4. The note to the model (S/runContinuation.ts)
`continuationNote(rows, suggested = [])` adds one block after the others:
```
[Suggested earlier in this same task, before it waited for approval. These suggestions are kept. Do not make them again:
- iris-propose-lorebook-edit <target id> <arguments as JSON, at most 400 code points>
Continue with what is left of the task.]
```
It uses `noteText` with a length parameter, so brackets and line breaks can't end the block. The arguments are the model's own earlier words, and tell "add A" from "add B". The note is sent, never stored.

### 5. The runner (S/scheduledRun.ts, outside `deliverNode`)
- `build`: `cards = ctx.loop?.pausedCards?.() ?? further?.cards`. The fallback carries the cards through a part that had no app data.
- `Further.cards` and `continueRun` take `entry.cards`; `produce` passes `earlierCards` to `loopFor`; `userText` passes the drafts to the note.
- `continueRun.land` passes `ctx.loop?.pausedCards?.() ?? entry.cards`. This covers the reply and `landWithout`.
- `endStopped` passes `body.pause.cards`.
- `pendingFinishes` keeps the cards with the record, and `deliverFinish` hands them on only when there are any, so server calls keep their arguments.
- `endWaiting`, `runResume`'s record and `runDenied.land` need no change: the landing reads the entry.
- S/nodePauses.ts: `finish(key, claim, header, body64?, cards?)`. The server's function takes four parameters and stays assignable.

### 6. The landing (S/pauseLanding.ts, S/desktopPauses.ts)
1. `given ?? readPauseCards(check.entry.pause.cards)`.
2. Put `irisCards: cards.member` on the assistant turn that `scheduledPairOf` returned, before `fitTurnSteps`. Steps give way first, then `importScheduledPair` cuts the text. Cards are never cut.
3. When the pair was written and `text !== ''`, the existing `owed` closure of this key also starts the apply. It runs once, after the first covered save, and isn't awaited.
4. New dep `applyCards(run, facts)`. The default in desktopPauses loads S/runCardApply.ts dynamically, then calls `holdRunCards` and `applyRunCards({ run, replied: true })`.

Facts, all from the entry, so they are the same after a restart:

| Fact | Source |
|---|---|
| `conversationId`, `turnId` | the landed blob and `<key>/a` |
| `assistantId` | `pause.assistant` |
| `readsEpoch` | `cards.readsEpoch` |
| `readAuth` | `snapshotInStateFile([{ id, armHash: pause.arm.hash }])`; null when it can't be read or schedules are off |

### 7. Screen and text
- `src/lib/Utility/UtilityScreen.svelte`: move `<PausedCallStep>` to directly before `<IrisTurnCards>`. Today the cards stand above it. The side chat doesn't show that line and stays as it is.
- `src/lib/Utility/ScheduleRunCard.svelte`: remove the `cardAppDataPauseNote` line.

### Landing paths
| How it ends | Cards on the turn | Applied |
|---|---|---|
| Allowed or denied, goes on, replies | all parts | yes |
| Expired; schedule changed or switch saved off (`updatedAt`); permission revoked | from the entry | no |
| Denied and can't go on (`stepDenied`, `runDenied.land`) | from the entry | no |
| Allowed, but the change failed or the model's format can't go on (`runResume`) | from the entry | no |
| Went on, then failed, stopped, or reached a limit (`landWithout`) | all parts | no |
| Stopped while a question was being stored (`endStopped`) | all parts | no |
| Conversation or schedule gone; restore | none, as today | no |

### When the app closes
| When | Result |
|---|---|
| Between the pause and the answer | The entry has the cards. After the answer the run goes on and applies them |
| While a later part runs | Lands as "cut off" with the cards up to the last question. Later ones are lost with the reply |
| Between the landing's save and the apply, or before the entry is removed | The next pass answers `exists`, changes no card, applies nothing and removes the entry. Unapplied cards stay, as in part 2 |

### Permission turned off
| When | Result |
|---|---|
| Switch saved off while the question waits | The run ends without a reply; cards stay |
| "Read app data" turned off while it waits | The run goes on without app data. The entry's cards land, reason `permission` |
| "Read app data" turned off and on again | The epoch differs, so all cards of the run stay, reason `permission` |
| Either one off after the run went on | The next call is refused; cards stay, reason `permission` |

### Stages (one PR)
1. Entry member, reader, limit. 2. Sink and note. 3. Loop and runner. 4. Landing and apply. 5. Screen and text. 6. Records.

## Expected files
| File | Change | App lines |
|---|---|---|
| S/pausedCall.ts | type, limit, reader | 18 |
| S/toolPauses.ts | limit, listing | 5 |
| S/unattendedRun.ts | `suggests`, seed, `pausedCards`, size | 30 |
| S/scheduledRun.ts | carry the cards | 28 |
| S/nodePauses.ts | optional argument | 3 |
| S/pauseLanding.ts | cards on the turn, start the apply | 25 |
| S/desktopPauses.ts | default `applyCards` | 25 |
| S/runContinuation.ts | note block | 16 |
| S/runCardApply.ts | header comment only | 2 |
| I/irisCardSink.ts | seed, equal drafts | 22 |
| U/irisCards.ts | two helpers | 14 |
| UtilityScreen.svelte, ScheduleRunCard.svelte | move one line, remove three | 5 |
| 8 files in `src/lang` | remove `cardAppDataPauseNote` | -8 |

**Strings:** one key removed, none added. `cardsFull` stays true, because `full` is still set only when a card limit refused a suggestion. `cardAppDataNote` stays true.

**Comments that become untrue:**
- S/unattendedRun.ts: the header ("for a first part, the suggestion tools") and `loadAppData` ("it has nowhere to keep cards").
- S/runCardApply.ts: the header ("the run's page report starts them"); a landing does, too.
- S/pauseLanding.ts: the header and `owed`.
- S/toolPauses.ts: `list` ("Without the arguments, the card view and `run`").
- S/runContinuation.ts: the header ("never content, raw arguments") and `continuationNote`.
- S/nodePauses.ts: `finish`. S/scheduledRun.ts: `pendingFinishes`.
- I/irisCardSink.ts: `items` and `full` ("this run").

## Invariants and compatibility
- **No released version reads the pause file.** v0.1.4 (5c72b686f), v0.1.5 (038304591) and v0.1.6 (85fd31b75) don't contain `toolPausesFile.ts`, and no tag contains 4ff6a634c. The local tag `v0.1.4` points at another commit (d101452e9), so check against 5c72b686f. No sweep in the storage code I searched lists `consent/`, so an older version leaves the file alone.
- **The landed turn** holds the same `irisCards` member as part 2. All three releases read that key; its compatibility was settled there.
- An entry without `cards` reads and lands as today. No version number changes.
- An entry never exceeds 1 MiB because of cards, or it could never be acted on or removed.
- A card's change and its "applied" mark stay in one save; that code isn't touched.
- Card outcomes are never reset: a second landing writes no turn.
- **Undo** of a card finds it by conversation, turn id and number, so `<key>/a` works. The folder Undo finds a landed run by its slot first (`pageReplyRun`). Nothing else depends on the form of the id.
- **Reply text** is cut only as in an ordinary run: `deliver` cuts at the full budget, then the landing cuts the same text again with the cards present.

## Acceptance scenarios
- **A1** Suggest, ask, allow, suggest again, reply: all cards are on the landed turn, numbered through, and applied. The same after Deny.
- **A2** As A1 with a restart before the answer. A text edited meanwhile isn't overwritten.
- **A3** Every ending without a reply keeps the cards pending and changes nothing.
- **A4** Two and three questions: no card is lost or doubled, also when a middle part had no app data.
- **A5** Each "Permission turned off" row.
- **A6** A repeated suggestion is one card and is applied once; the model is told what it already suggested.
- **A7** Card limits count over all parts. Cards at the size limit still give an entry that can be answered and landed.
- **A8** A landing that is repeated, or cut off by closing the app, applies no card twice and resets none.
- **A9** Large cards and a long reply fit the turn; the text is as long as in an ordinary run.
- **A10** On a server, a part that goes on suggests nothing, before and after irissrv's change.
- **A11** The line on how the run ended stands above the cards.

## Required tests
R = regression reproducer, base 76085744c, all DESIGNED, NOT DEMONSTRATED. G = compatibility guard, may pass before and after.

**Fixtures:** entries come from the real runner and store (`desktopPauseRig.ts`), cards from the real tools. New file S/tests/desktopPauseCards.test.ts (PC), because it needs the module mocks of both `runCardApply.test.ts` and `desktopPauseLanding.test.ts`. The rig gets an option for `appData`, two closed characters and their "Always" grants. PC uses no new export, so nothing fails on an import.

| Id | Scenario | Class | Expected failure on the base | Where, fixture |
|---|---|---|---|---|
| T1 | A1, allow and Deny; Undo of an applied persona card | R | landed turn has no `irisCards`; texts unchanged | PC |
| T2 | A2: new runner, `resetRunCardsForTests`, one text edited | R | no cards | PC |
| T3 | A3, one row per path: expired, schedule saved, cut off, change unavailable, busy after the claim, provider fails after a second suggestion, stopped while storing | R | no cards on the landed turn | PC |
| T4 | A3: conversation deleted | G | | PC |
| T5 | A4: three questions with a card in each part; then with reading off in the middle | R | the entry has no `cards`, the turn none | PC |
| T6 | A5, rows 2 to 4, and "Always" removed for one character | R | no cards, so no reason | PC |
| T7 | A6: the same lorebook add in both parts, and the same delete at its limit of 1 | R | no entry is added; no cards | PC |
| T8 | A6: exact text of the note block; brackets and line breaks in the arguments | R | block missing | runContinuation.test.ts |
| T9 | A7: seeded sink counts cards, deletes and bytes; an equal draft adds nothing and doesn't set `full` | R | `earlier` is ignored, so the counts start at 0 | irisCardSink.test.ts |
| T10 | A7: turn limit off, cards up to the limit; the entry reads as `entry` and lands | R | no cards | PC |
| T11 | `cards` over the limit answers 413; `list` omits it; `read` returns it; the Node server drops it | R | stored with 200; `read` lacks it | toolPauses.test.ts, real builder and `irisCardsMember` |
| T12 | A8: first save not covered, then covered: applied once, and only after the covered save | R | no cards | PC |
| T13 | A8: `finishRemove` fails after an apply; and a new runner between save and apply | R | no cards | PC |
| T14 | The landing answers while the apply is still blocked | R | no apply starts | PC |
| T15 | A9: same text and cards through an ordinary and a paused run give equal text; the turn is within `turnBudget` | R | the paused turn has no cards | PC |
| T16 | A10: `unattendedLoopFor` without `openFolders`, with `earlier` and `appData`: no `iris-` tool, no `app_open_character`, no `cards`, no `pausedCards` | G | | runCardApply.test.ts |
| T17 | A desktop part that goes on is offered the suggestion tools (replaces "reads but cannot suggest") | R | no `iris-` tools | runCardApply.test.ts |
| T18 | A11: a landed turn with cards | R | the cards come first in the document | UtilityScreen.toolSteps.svelte.test.ts, `landCall` |

`localeParity.test.ts` covers the removed key. T16 doesn't assert on `app_read`, because irissrv's change offers it on a server.

## Mutants to kill
| # | Mutant | Must fail |
|---|---|---|
| M1 | `readStoredEntry` drops `cards` | T1 |
| M2 | `build` doesn't add `cards` | T2 |
| M3 | No fallback to `further.cards` in `build` | T5, reading off |
| M4 | `land` passes `entry.cards` only | T1 (later card), T3 (provider row) |
| M5 | The landing ignores the entry's cards | T3, expired |
| M6 | The apply also starts without a reply | T3 |
| M7 | The apply starts before the covered save | T12 |
| M8 | The apply also starts on `exists` | T13, new runner |
| M9 | The landing awaits the apply | T14 |
| M10 | `turnId` is `pageReplyId` | T1 |
| M11 | `readsEpoch` is taken from now | T6, off and on again |
| M12 | `readAuth` returns the authority of the pause | T6, switch off |
| M13 | No equal-draft test | T7, T9 |
| M14 | The equal-draft test comes after the limits | T9 |
| M15 | No size limit in the sink for a run that can pause | T10 |
| M16 | No `cards` test in `tooLarge` | T11 |
| M17 | `suggests` without `!serverFolder` | T16, see below |
| M18 | `PausedCallStep` stays below the cards | T18 |

**M17 needs two runs**, because on this base `wantsAppData` hides the guard:
1. Control: only irissrv's edit (remove `&& !serverFolder` from `wantsAppData`). T16 must pass.
2. The same edit plus M17. T16 must fail.

After irissrv's change is merged, M17 alone must make T16 fail. Whichever PR merges second runs it again.

## Risks and trade-offs
Known limitations, one line each in the PR body:
- A reworded repeat of an "add" is a second card and can be applied. The note makes this less likely.
- Suggestions made after the last question are lost when the app closes before the reply lands, as the reply is.
- Cards that a closed app left unapplied stay cards without a reason, as in part 2.
- Turning "Read app data" off and on during a pause also leaves the later cards of that run.
- If the user lowers the turn limit below the size of the waiting cards during a pause, the reply's text can be cut to nothing. The cards stay.
- If the disk refuses to store the question and the run then ends, its cards are lost with the question.

**Choices:** the cards go beside `finish` and not into the entry first, which saves one more write and state. One epoch per run is simpler than one per card and errs towards leaving a card.

**Merging with irissrv:** both PRs touch `unattendedRun.ts` (neighbouring lines), `ScheduleRunCard.svelte` (the pause line) and `runCardApply.test.ts`. irissrv's new held-fact member is optional, so the facts built here stay valid.

## Premises
REOPENED in source:
- Facts 1 to 14 and 16 to 17 of the packet, at the functions named there.
- **Fact 6, narrowed:** a plugin model never goes on, because `runFormatGoesOn` requires one of four formats. A saved switch never goes on either (fact 14). So the case without app data is "Read app data" turned off.
- Fact 15: `git tag --contains 4ff6a634c` prints nothing, and the three release commits lack the file.
- An add has a constant `fp` (`beforeFactsOf`); every create and delete has `LIFECYCLE_FP`.
- `HARD_UNIT_BYTES` is 4 MiB, so half a turn can be about 2 MiB when the limit is off.

INHERITED FROM SIZING or part 2: older versions keep `irisCards` on a turn; the apply itself (one save, stamp, reasons).

From the coordinator, not checked in irissrv's code: its edit of `wantsAppData` and its new held-fact member.

Command: `lightrun.mjs node node_modules/vitest/vitest.mjs run` on `runCardApply`, `desktopPause`, `desktopPauseLanding` and `toolPauses` tests, `--maxWorkers=2`, on the clean base: 4 files, 89 tests passed, exit 0.

## Open items
1. **For irissrv, not caused by this plan:** once `wantsAppData` is true on a server, a *first* part there may suggest. If that run then pauses, its suggestions are dropped, although the model was told that they are pending. This plan neither stores nor strands them: nothing is held, because `cards()` isn't called at a pause. irissrv's plan r1 lists this ending and has a text for it.
2. **For the orchestrator:** whoever merges second repeats T16 with M17, and keeps irissrv's server-only pause text when `cardAppDataPauseNote` is removed.
3. No product question is open.
