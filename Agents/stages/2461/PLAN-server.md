STATUS: PLAN READY

Paths: S = src/ts/process/utility/schedules, I = src/ts/iris, C = src/ts/process/utility/conversations, N = server/node. Base 76085744c. Everything here comes from reading source. No test, build or probe was run for it; Gate 1 ran two probes on r2 (g1-r1.md). This plan replaces r2.

## Summary
- The hidden browser on the server gets the app-data tools. It posts a run's suggestion cards as a record of their own, after the reply, as the checklist does.
- A page that opens later imports the reply, stores the cards in it and applies them with the shipped `applyRunCards`. With two pages open, only the page that holds the server's "take" applies.
- The record stays on the server until every card is applied or left for good, so a closed page or a busy app continues on a later pass.
- MC-17580: an older card is skipped when a later waiting card that will really be tried sets one of the same single values.
- **"Can still be applied" does not hold as shipped:** once the newer change is made, the older card reads "changed" and offers only Discard. About 8 lines in I/irisCardLive.ts keep the promise.
- MC-17581: a history that is missing only because the page has no Web Locks no longer stops an unattended change. One helper covers all paths.
- When a page can't ask for the permission or lost the take, the run's cards stop and nothing is written about them. They are tried again (see "When the cards stop").
- S/runCardApply.ts: about 22 lines added, 2 changed. S/unattendedRun.ts: 1 code line, 2 comments. Exact lines below; lane A must be told before the coder starts.
- Size: about 730 application lines (r2: 680). Inside the sizing's 500 to 800. No split needed.

## What changed from r2
1. F1: `halt` in S/runCardApply.ts ends the cards without writing. It replaces `unsure`. New section "When the cards stop".
2. F1: take, renewal and removal use the `restoreGen` of the record itself, not the host's live listing.
3. E1: the list text and the limitations name greetings and preset prompt templates; T34.
4. E2: T1 also suggests a change to a closed character set to "Always".
5. E3: one more limitation, L2 names its case, the v0.1.6 premise is corrected.
6. Small: `before` in step h, letting go of the take when nothing was written, only a clear refusal counts as unreadable, the sentence about an open page.
7. Tests T30 to T34 are new; T1, T5, T9 and T12 have more rows.

## What changed from r1
1. Newest wins (MC-17580): new S/cardsOrder.ts, `singleParts`, the reason `overtaken`, one text.
2. The rule is "any same value", not r1's "every field". Otherwise an older card with name and description beats a newer one with only the description.
3. I/irisCardLive.ts keeps Apply on an overtaken card.
4. S/runCardApply.ts now changes (r1: no line).
5. MC-17581: a helper in I/irisApply.ts, used in I/irisOwnedApply.ts too; one warning on http pages.
6. Corrected: `importInOrder` cannot end a pass or tell why a record stays, so S/cardsIntake.ts has its own loop.
7. Corrected: `readBody` answers null for a lost connection too. The intake must tell the two apart.
8. Corrected: a retry fetches a fresh list. The page id comes from the `uuid` package, because `crypto.randomUUID` is missing over plain http.
9. Three more tests in classes R and G, four more in N, and their mutants.

## Requirements and scope
Decisions: MC-17390 to MC-17392, MC-17470 to MC-17473, MC-17580, MC-17581, MC-17060, MC-16980, MC-350.

The switch "Change characters and settings" also appears for schedules that run on the server, off by default. A run prepares its changes. The next page that opens RisuTanium imports the reply and makes them. The reply lists each change, with Undo, as on the desktop.

Every end of a run on the server:

| End of the run | Cards | Records | What the user sees |
|---|---|---|---|
| Reply stored, cards made | posted | reply, checklist if any, cards | reply, then the changes on the next visit |
| Reply stored, no cards | none | no cards record | reply only |
| Reply stored, cards refused, too large or unanswered for 30 s | lost | reply only | reply; its steps say the tools ran, no cards (known limitation) |
| Reply not stored, or a restore came first | dropped | none | as today |
| Stop, timeout, error, empty reply | dropped | none | as today |
| The run pauses to ask | none, before and after the question | none | the switch's text says so |

Every end of an import. "Stays" means the record stays on the server and is tried again.

| What the page finds | Cards in the chat | Record | What the user sees |
|---|---|---|---|
| All cards applied | applied | removed | reply lists the changes, Undo works |
| A later waiting run sets the same text or setting | that card stays, reason `overtaken` | removed | "Left for you: a later run changed this too", with Apply |
| A part was edited meanwhile, the character is private, Undo has no room, or the write failed | that card stays with its reason; the others apply | removed | "Left for you: ..." |
| Switch off, schedule edited, "Read app data" off, "Always" removed, or schedules off, since the run | they stay, reason `permission` | removed | "Left for you: the permission for this is off, or the schedule was changed"; Apply by hand works |
| App busy, or a popup text editor open | cards not yet applied stay for now | stays | changes follow once the app is free |
| Another page holds the take | untouched | stays | the other page makes them |
| Page closed, connection lost or take lost midway | saved cards keep their state, the rest pending with no new reason | stays | a later pass or the next visit finishes; no saved change is made twice |
| Reply not imported yet, chat read-only, tree not current | none stored | stays | nothing yet |
| Reply gone (chat or schedule deleted, turn deleted) | none | removed | as today (toast `replyDiscardedGone` where the intake discards) |
| Cards do not fit in the reply turn | none stored | removed | reply intact, no cards |
| Record cannot be read, or needs a newer build | none stored | stays | reply intact |
| Restored backup before the visit | none | `dropped`, removed quietly | nothing |

Out of scope: cards of runs that pause (session irispause, desktop only), an indicator for waiting changes, and applying without a visit (MC-17392).

## Approach and stages

### The record
New file S/cardsRecord.ts, pure, modelled on S/checklistRecord.ts. Header, one line, members in this order:
```
{"v":1,"kind":"cards","key":K,"restoreGen":G,"at":MS,"needs":["cards"],"bodyBytes":N,"blob":{"kind":"sched-cards","v":1,"conversationId":C,"reply":R,"schedule":ID,"armHash":H,"assistantId":A,"readsEpoch":E,"createdAt":MS}}
```
- `K = schedRecordKey(id, slot, slotAt, CARDS_ATTEMPT)`, with `CARDS_ATTEMPT = 11` in S/scheduleRecordKey.ts. 1 to 10 are used or known to older pages.
- `R` is the key of the reply's record. The reply's turn in the chat is `R/a`.
- The blob has no `id`, `slot` or `slotAt`, so an older page never takes it for a reply.
- Body: UTF-8 JSON of the `irisCards` member exactly as `irisCardsMember` makes it. Never empty. It goes in the body because a header holds only 32 KiB.

Exports: `cardsHeader(input): string`, `isCardsItem(raw): boolean`, `readCardsRecord(raw): {key, restoreGen, blob} | null`, `readCardsBody(bytes): {member: JsonObject, items: PendingIrisItem[]} | null`. `readCardsBody` decodes strict UTF-8, parses, and reads through `readIrisCardShapes`. Every item must be `pending` and known, otherwise it answers null. The member is rebuilt with `irisCardsMember`, so nothing else is carried in.

`restoreGen` comes from the record's header. The server lists a record as `deliver` only when that number equals the listing's own (`classifyRecord`), so it is the `restoreGen` of the pass's list, and a listing that starts meanwhile can't change it.

| | Server at base or 0.1.6 | New server |
|---|---|---|
| Hidden browser at base or 0.1.6 | as today | as today, no cards records |
| New hidden browser | 400 on the unknown kind; the reply is already stored | stored |
| Page at base or 0.1.6 | lists a stored record as `unreadable`, kept | keeps it as one stray record it cannot read; replies still import; a new page makes the changes later |
| New page | no take route: the record stays and nothing is applied | full behaviour |

A card with the new reason in an older build: `readShape` ignores an unknown `left`, so the card shows no reason, reads "changed" and offers Discard. The stored item is not altered by reading, and a newer build shows it in full again.

### Stage 1: server and runner
1. **N/scheduleOutbox.cjs.** Add `cards` to `KNOWN_NEEDS`. `validKind`: `cards` needs its token and `bodyBytes > 0`. Extend the kind list and the two 400 texts in `parseAppend`, and the header comment.
   Add `take({key, by, restoreGen})`, one synchronous turn, with the same guards as `consume(as: 'deliver')`:
   - An in-memory map holds key to `{by, until}`: 60 s on a monotonic clock. Nothing is written to disk.
   - Free, expired or the same `by`: set `until` again, answer `{result: 'taken'}`. Another live `by`: `{result: 'busy'}`. No record: `{result: 'absent'}`.
   - `by` must be a UUID, else 400. `consume` deletes the map entry.
   - With `free: true` the holder lets go: its entry is deleted, answer `{result: 'free'}`. From another `by` it changes nothing.
2. **N/server.cjs.** One route beside the DELETE: `POST /api/schedule/outbox/:key/take`, with `scheduleRouteLimiter`, `noStore`, `authBeforeBody(checkViewerKey)` and a small JSON body `{by, restoreGen, free?}`. The runner's key is refused, as for DELETE.
3. **S/unattendedRun.ts**: see "Exact lines for lane A".
4. **S/scheduledRun.ts, `deliverNode`:**
   - Call `ctx.loop?.cards?.()` once at the start. When there are cards, call `applyRunCards({run: schedRunId(...), replied: false})` (dynamic import). In the hidden browser this only drops the held facts.
   - Pass the member into `boundAssistantTurn`, so the text leaves room for the cards as on the desktop. The posted reply body stays text only.
   - After `postChecklist`, call new `postCards(node, item, due, ctx, key, windowEnd, member)`: same 30 s window and restore check. Its result does not change `done`. Without an assistant or a member it returns.

### Stage 2: the page
5. **S/nodeRunnerTransport.ts**: `outboxTake(key, by, restoreGen, free?)`.
6. **S/nodeIntakeHost.ts:**
   - The listing also sets cards records aside.
   - The host gets `outboxTake(key, by, restoreGen, free?)` and `outboxConsumeAt(key, restoreGen)`. Neither reads `cache`, because `listOutcomes()` empties it while a second pass lists. `outboxConsume(key)` keeps its behaviour and calls `outboxConsumeAt` with the cached number.
   - `importSetAside` splits three kinds; its summary filter must exclude cards. After the checklists it calls `startCards(items, seams)` and does not await it, so an export or the intake count never waits for changes.
   - The seams get `again: () => void`, which calls `startNodeScheduleIntake('visible')`.
7. **S/nodeOutboxDrain.ts:** a dropped cards record is consumed without a notice, as for a checklist.
8. **C/conversationStore.ts:** `storeRunCards(id, turnId, member, steps): WriteResult`, modelled on `storeRunChecklist`. It writes `irisCards`, and `steps` where given, into the assistant turn in one assignment.
   - The caller fits the turn with the cards through `fitTurnSteps` (S/schedSteps.ts), so steps give way and text and cards are never cut. If the turn is still over the limit, the caller stores nothing and removes the record.
   - Turn absent: `absent`. Turn already has `irisCards`: ok, nothing assigned. Entry or page limits: the existing reasons.
9. **C/irisCards.ts:**
   - Add `'overtaken'` at the end of `IRIS_LEFT_REASONS`.
   - `singleParts(item: Pick<IrisCardDraft, 'tool' | 'target' | 'args'>): string[] | null`: the single values a card sets, each prefixed with its owner. Built on `partsOf`:

   | Tool | Parts |
   |---|---|
   | character edit | `character:<id>:<arg>`; creator notes also carry the language |
   | persona edit | `persona:<id>:<arg>` |
   | settings edit | `settings:<key>`, and `settings:module:<id>` for each id in `enableModules` and `disableModules` |
   | module edit | `module:<id>:<arg>` (without `cha`) |
   | preset edit | `preset:<id>:<arg>` |
   | every list, script, create and delete tool | null |

10. **S/cardsOrder.ts** (new, pure): `overtakenCards(own: readonly PendingIrisItem[], later: readonly (readonly PendingIrisItem[])[]): Set<number>`. `later` holds the cards of the later records that will be tried, oldest first.
    - Walk `later` from the newest to the oldest with one set `claimed`. A card with `left: 'overtaken'`, or with a part already in `claimed`, will not be tried and claims nothing. The parts of all other cards of that record are added after the whole record was looked at, so cards of one reply do not compete.
    - Answer the `n` of every own card that already has `left: 'overtaken'` or has a part in `claimed`.
    - Why from the newest: with description, then description and name, then name, the middle card is skipped. The first must not be skipped for it, or the description would never be made.
11. **S/cardsIntake.ts** (new). `startCards(items, seams)` runs one pass at a time per page. A call during a pass replaces the list and runs once more. `by` is one `uuid` v4 per page load.
    The pass goes through the records oldest `createdAt` first, with its own loop and a set `heldChats`. A record that cannot be read, or that answers `stays`, puts its chat into `heldChats`; later records of that chat are passed over. `later` ends the pass, so a newer record never overtakes an older one.
    `bodyOf(key)` keeps each body for the pass. It answers the bytes, null (the server refused with `schedule-outbox-unreadable` or `schedule-outbox-not-found`, or the bytes don't decode) or `lost` (everything else: no connection, 429, 500). It wraps the host's `outboxRead` to see which.

`importOne` answers `gone`, `stays` or `later`. `G` is the record's `restoreGen`:

| Step | What | Awaits |
|---|---|---|
| a | App busy, sealed, restoring, cannot save, popup editor open, or the chat busy: `later` | no |
| b | `outboxTake(key, by, G)`. `busy`: `later`. `absent`: `gone`. Any other failure: `later` | yes |
| c | If the chat lacks turn `R/a`, ask `outboxRead(R, 0, 1)`; `schedule-outbox-not-found` means the reply is gone. Then `bodyOf(own)`; `lost`: `later`. Load S/runCardApply.ts and I/irisCardApply.ts; a failed load: `later` | yes |
| c2 | Only if later records are listed: `bodyOf` of each (`lost`: `later`), one `snapshotInStateFile` for all their schedules (not ok: `later`), and `readGrantsOf` once per assistant and epoch (`unreadable`: `later`) | yes |
| d | `currentTree` proof, always after b to c2, so the page sees what an earlier holder saved. Not current: `later`. Chat gone: consume. Read-only: `stays` | yes |
| e | Synchronous stretch: repeat the checks of a, and `stopped()`: `later`. Turn missing: consume if the reply is gone, else `stays`. Turn without `irisCards`: body unreadable gives `stays`, otherwise `storeRunCards` and `reload`. Turn too full: consume. Entry or page limit: `stays`. Then `skipped = overtakenCards(pending cards of the turn, tried later cards)` | **nothing awaits** |
| f | `holdRunCards(key, {conversationId, turnId: R/a, assistantId, readsEpoch, readAuth, skip: (n) => skipped.has(n), halt: {stop, stopped}})`, then `applyRunCards({run: key, replied: true})` | yes; each card's check, write and mark is the shipped synchronous save step |
| g | `stopped()`, or any card still pending with `left` `busy` or `editor`: `later` | no |
| h | Renew the take with `G`; `absent`: `gone`; any other answer than `taken`: `stays`, with no save asked for. Then `saveAndWait(deps, before, ...)` with `before = Math.max(0, deps.getMarkCount() - 1)`, read right before the call: the save request adds a mark of its own, so a commit past `before` covers every earlier write (as in S/checklistIntake.ts). Then `outboxConsumeAt(key, G)`. Save not covered or record not removed: `stays` | yes |

Letting go: when b got the take and the record ends as `later` or `stays` in c to e, the page sends `free: true` and doesn't wait for the answer. It does so only while it has written nothing for this record since it was loaded. After a write it keeps the take until the 60 s run out, so no other page starts before that write is saved.

**Which later cards count in step e.** Walk the later records oldest first with a copy of `heldChats`:

| Later record | Counts | Effect on its chat |
|---|---|---|
| Header or body this build cannot read | no | held |
| Its chat is already held | no | - |
| Chat missing or read-only on this page, or reply turn `R/a` missing | no | held |
| Schedules off, no arm for `armHash`, or an arm without `tools` or `appData` | no | - |
| Assistant no longer reads app data, or another `readsEpoch` | no | - |
| Otherwise | yes: the pending cards of its turn where the turn has cards, else of the body. A character or module card without "Always" for that assistant is left out | - |

So an older card is never skipped for a record that is unreadable, held back, or whose schedule was switched off since. All of it is one state read and reads the page needs anyway.

`readAuth` runs before each card, and once more after a card that couldn't be applied. It never rejects:
- It renews the take with `G`, proves the tree current, and reads `snapshotInStateFile([{id: schedule, armHash}])`.
- Take not renewed (any answer but `taken`), tree not current, or no clear answer: it calls `stop()` and answers null.
- A clear answer without the arm, or with schedules off: null without `stop()`. This is final, and the card gets the reason `permission`.

`stop` and `stopped` belong to one `importOne` call. `stop()` sets a flag. `stopped()` is true when the flag is set, or when 45 s of `Date.now()` have passed since the last successful take request was sent. The server's 60 s start later, so the page stops before another page can start.

#### When the cards stop
This is the one place for the rule; the rest of the plan refers to it.

| Question | Answer |
|---|---|
| When | The permission, the take or the tree gives no clear answer; the "Always" list can't be read; a card couldn't be applied and asking again gets no answer; the take ran out during a card |
| What is written | Nothing. No reason on this card or a later one, no mark, no save request. Changes made before the stop are saved as usual |
| What a page that lost the take may write | Nothing for this record: `stopped()` is asked before storing the cards (step e), before each apply, inside each card's write step, and before each reason. Step h asks for no save without the take. One rare exception is under "Known limitations" (a page that freezes) |
| How the caller learns of it | Its own `stopped()`, read in step g. `applyRunCards` keeps its signature |
| When the rest is tried again | 15 s after `later`, if the page is visible then, through `again()` with a fresh list, and again after each further `later`. Also with the usual triggers: the page becomes visible, the server has something new, the app starts. Else on the next visit from any device |
| If that never happens | The cards already saved in the reply are ordinary pending cards with Apply and Discard, and the user can apply them by hand. A card applied or discarded by hand is skipped by a later pass. If the cards were not saved in the chat yet, they wait in the record for the next visit |

Why this is once only: a card's change and its "applied" mark share one save, only one page at a time holds the take, and that page proves its tree current after getting it. A later holder therefore sees every saved mark and skips those cards.

### Stage 3: the two answers in the card code
12. **S/runCardApply.ts**: the `skip` and `halt` members, see below.
13. **I/irisCardLive.ts**, in `readIrisCard` and in `readOwnedCard`. An overtaken card is read against the text that is there now:
    ```ts
    if (fpOf(fresh.proposal) !== item.fp && item.left !== 'overtaken') {          // readOwnedCard: ownedFpOf
    ...
    if (held !== undefined && fpOf(held) === fpOf(fresh.proposal)) {              // readOwnedCard: ownedFpOf
    ```
    - The card then shows "now, and after Apply" for the current text and Apply writes exactly that. The shipped checks before the write (`prepareFieldChanges`, `fieldsStale`, `personaStale`, `settingsStale`) still compare with the text it was read against.
    - The second line is needed: without it, a card shown before the newer change was made keeps its old "before", and Apply settles it as stale.
    - For every other card the second condition is always true, so nothing changes for them.
    - One sentence in the header comment.
    - Not chosen: writing a new fingerprint when the newer change is made. It has to find the older cards in other chats, and the next edit by hand would take Apply away again.
14. **src/lib/Utility/IrisTurnCards.svelte**, `leftText`: `case 'overtaken': return language.iris.cardLeftOvertaken`.
15. **I/irisApply.ts** (MC-17581), one exported helper, used in `writeProposal`:
    ```ts
    /**
     * Whether an unattended apply may write this owner: its history survives a restart, or the page has no Web Locks (plain
     * http), where every history lasts until the page reloads. A history missing for any other reason refuses the write.
     */
    export function unattendedMayWrite(view: Pick<OwnerView, 'persisted' | 'banner'>): boolean {
        return view.persisted || view.banner === 'noLocks'
    }
    ```
    `(unattended && !service.view(owner).persisted)` becomes `(unattended && !unattendedMayWrite(service.view(owner)))`. The doc comment of `writeProposal` is adjusted.
16. **I/irisOwnedApply.ts**, `applyStudioOwned`: `(isModule && context.inOneSave !== undefined && !service.view(owner).persisted)` becomes `(isModule && context.inOneSave !== undefined && !studio.apply.unattendedMayWrite(service.view(owner)))`.

Why this condition is exact: `noLocks` is set only by `claim:unsupported` on a page that is not Tauri, and the claim answers `unsupported` only where `navigator.locks` is missing. A failed claim (`failed`), another tab (`otherTab`), and an unavailable or unreadable store keep their own reasons and are still refused.

| Path | Where it is checked |
|---|---|
| Character fields, lorebook, regex, greetings, scripts | all through `writeProposal`, step 15 |
| Module fields, module lorebook and regex | `applyStudioOwned`, step 16 |
| Settings, personas, presets, create, trash | no such check today; unchanged |

### Stage 4: switch, texts, readme
17. **src/lib/Utility/ScheduleRunCard.svelte:** show the block for `hostKind === 'node'` too, with the server texts below. New `const noWebLocks = typeof navigator === 'undefined' || !navigator.locks`, the same test as the history's own claim.
18. **N/readme.md:** name the cards in the `__schedule-outbox/` line and in the sentence about older servers. One sentence on the take.
19. **src/lang/en.ts** and the seven other languages (translator).

| Key | English | Where |
|---|---|---|
| `scheduledRuns.cardAppDataNoteServer` (new) | "Each run prepares its changes. They're made right away while RisuTanium is open, or the next time you open it. Until then, a backup or another program doesn't have them. The reply lists each change. A run can edit characters, scripts, modules, personas, presets and settings, create characters and move characters to the trash. If it moves the character you have open to the trash, that character closes. You can restore a character from the trash for 30 days." | under the switch, server only, instead of `cardAppDataNote` |
| `scheduledRuns.cardAppDataRepeatNoteServer` (new) | "If several runs change the same text or setting before you open RisuTanium, the newest change is made. In lists (lorebook, regex, scripts), a later change to the same entry can stay a suggestion in its reply. For greetings and a preset's prompt template, that goes for any later change." | the line after it, server only |
| `scheduledRuns.cardAppDataPauseNoteServer` (new) | "A run that pauses to ask you doesn't change characters or settings, before or after your answer." | server only, when a pause is in force |
| `scheduledRuns.cardAppDataHttpWarning` (new) | "This page is open over http://. You can undo the changes it makes to characters and modules only until it reloads. After that, the old text is gone." | server only, on a page without Web Locks, while the switch is on; red, below `cardAppDataWarning`; test id `schedule-run-appdata-http` |
| `iris.cardLeftOvertaken` (new) | "Left for you: a later run changed this too" | under the card, as the other reasons |
| `cardAppDataWarning`, `cardAppDataReadingOff`, other `cardLeft...` | unchanged | as today |

The server has its own pause key because irispause will change the desktop's.

**What "this page" means.** The warning describes the page it stands on. The page that makes a change decides whether its undo survives:

| Schedule saved on | Visit over | Warning seen at the switch | Undo of characters and modules |
|---|---|---|---|
| http | http | yes | until that page reloads |
| http | https or localhost | yes | kept |
| https | http | no, MC-17581 shows it on http pages only | until that page reloads; the Studio history there says "History can't be saved on this page." |
| https | https | no | kept |

## Exact lines for lane A

**S/runCardApply.ts** (owned by irispause). About 22 lines added, 2 changed.

1. In `RunCardFacts`, after `readAuth` (7 lines):
```ts
    /** Whether card `n` is left because a later run that waits sets the same value; absent when every card is tried. */
    skip?: (n: number) => boolean
    /**
     * Set by a page that applies a server run. `stop`: a permission could not be read. `stopped`: the run's cards end now and
     * nothing is written about this card or a later one. The desktop app sets neither, so there every card gets its reason.
     */
    halt?: { stop: () => void, stopped: () => boolean }
```
2. In `applyCards`, the first branch inside `try` (2 lines added, 1 changed):
```ts
            if (facts.skip?.(n) === true) {
                left = 'overtaken'
            } else if (revoked) {
```
3. In `applyCards`, between the `catch` block and `if (left !== null)` (7 lines):
```ts
        if (left === 'failed' && facts.halt !== undefined) {
            // A lost connection looks like a failed write. Asking again tells them apart, and stops the cards without an answer.
            await facts.readAuth().catch(() => null)
        }
        if (facts.halt?.stopped() === true) {
            return
        }
```
4. In `applyOne`, right after `const grants = await readGrantsOf(...)` (3 lines):
```ts
        if (grants.state !== 'ok') {
            facts.halt?.stop()
        }
```
5. In `applyOne`, right before `const result = await apply(...)` (3 lines):
```ts
            if (facts.halt?.stopped() === true) {
                return 'busy'
            }
```
6. In `check` (1 line changed): `if (appBusy()) {` becomes `if (facts.halt?.stopped() === true || appBusy()) {`.

Two sentences in the header comment: "A caller may name cards to leave for a later run (`skip`). It may also end the run's cards without a word (`halt`) when nobody could be asked." Nothing else.

- `busy` in 5 and 6 and `permission` after 4 are never written: point 3 returns before the reason is stored.
- Without `halt`, points 3 to 6 do nothing, so on the desktop a permission that can't be read still leaves `permission`, as today. T32 proves it.
- A clear "off" doesn't call `stop`, so it leaves `permission` on this card and the later ones, on the desktop and for a server run.
- `skip` comes before the permission on purpose: the reason `permission` would cost the card its Apply once the newer change is made.
- Not chosen: `readAuth` answering `'stop'`. It misses the "Always" list, a failed load or lock, and a take that runs out during a card.

**S/unattendedRun.ts** (cards part owned by irispause):
- In `buildLoop`: `const wantsAppData = auth.appData === true && !serverFolder` becomes `const wantsAppData = auth.appData === true`.
- The comment line above it, "The server runner never gets these tools, whatever its state file says.", is removed.
- The header paragraph "In the desktop app an arm with `appData` adds..." becomes: "An arm with `appData` adds the app-data reads and, for a first part, the suggestion tools, for an assistant that reads app data. In the desktop app the suggestions are stored in the reply turn (`cards`) and applied after it is saved (`runCardApply`); on the server they are posted as a record of their own after the reply, and a page applies them (`cardsIntake`)."
- `run.earlier === undefined` stays in force, so a continued run on the server makes no suggestions.

**Must tell irispause:** if a continued part may propose cards, that must depend on `!serverFolder`. On the server a paused run stays without cards, because no page would find them.

## Expected files

| File | Change | Lines, about |
|---|---|---|
| S/cardsRecord.ts, S/cardsIntake.ts, S/cardsOrder.ts | new | 100, 265, 35 |
| N/scheduleOutbox.cjs, N/server.cjs | kind, take, route | 60, 6 |
| S/scheduledRun.ts (`deliverNode`, `postCards`) | post | 40 |
| S/nodeIntakeHost.ts, S/nodeRunnerTransport.ts, S/nodeOutboxDrain.ts, S/scheduleRecordKey.ts | wiring | 54 |
| C/conversationStore.ts, C/irisCards.ts | `storeRunCards`; reason, `singleParts` | 35, 25 |
| S/runCardApply.ts, S/unattendedRun.ts | exact lines above | 25, 6 |
| I/irisCardLive.ts, I/irisApply.ts, I/irisOwnedApply.ts | steps 13, 15, 16 | 8, 10, 1 |
| ScheduleRunCard.svelte, IrisTurnCards.svelte | switch, warning, reason | 18, 1 |
| en.ts, 7 locales | 5 keys | 40 |
| N/readme.md | records | 3 |
| **Total** | | **about 730; range 650 to 800** |

On neither list of the brief: N/server.cjs, S/nodeRunnerTransport.ts, I/irisCardLive.ts, I/irisApply.ts, I/irisOwnedApply.ts, src/lib/Utility/IrisTurnCards.svelte, the seven locale files. Not touched: N/runnerWriteGuard.cjs.

Existing tests that state the old rule and change on purpose:
- src/ts/process/utility/tests/advertisedForAppData.test.ts: the pinned `wantsAppData` line and its list of files.
- S/tests/runCardApply.test.ts, "the server runner gets none of these tools and its gate refuses them", and like rows of the unattended-run tests.
- The `KNOWN_NEEDS` pin in src/ts/storage/tests/nodeOutboxToolOutcomes.test.ts.
- The export list in C's conversationStore.svelte.test.ts.
- ScheduleRunCard.svelte.test.ts, "a server page does not offer it".

## Invariants and compatibility
1. The hidden browser saves no character, setting or chat.
2. The reply is stored first. Nothing about its cards can remove or change it.
3. A change and its mark go into one save. A decided card is never applied again.
4. A page applies only while it holds the take, on a tree proven current after it got the take. A page that couldn't ask, or lost the take, writes nothing more about the record.
5. The record leaves only after a confirmed save, or when its reply or chat is proven gone.
6. A record this build cannot read is kept (MC-350).
7. Target, arguments, permission and "Always" are judged again on the page. The record grants nothing.
8. The switch is off by default. Only the user's own save sets it, and a restore clears it, through the existing arm.
9. An overtaken card is never applied without a tap, also on a later pass (`overtakenCards` keeps it skipped).
10. Only `noLocks` lifts the history rule, and only for an unattended apply. A tap behaves as before.
11. Desktop, Android and normal chats behave as before. `.bin` and `.rtb` do not change; stored cards use the shipped turn format plus one new `left` word.

## Acceptance scenarios
- **A1** A server run with the switch on proposes a change: one reply record, one cards record, nothing saved by the runner.
- **A2** The next visit imports the reply, applies the cards and removes the record.
- **A3** Two pages open: each change is made once.
- **A4** A part edited between run and visit stays a card with its reason; the others apply.
- **A5** Switch turned off, or schedule edited, between run and visit: all cards stay, Apply by hand works.
- **A6** The page closes midway: the next visit finishes only the rest.
- **A7** The app is busy at the visit: the changes follow later without a new visit.
- **A8** Cards refused, too large or unreadable: the reply is intact.
- **A9** An older page or server keeps the record and still imports replies.
- **A10** Undo on an applied card restores the old value.
- **A11** A run that pauses posts no cards, before or after the answer.
- **A12** The switch appears on the server with its texts, off by default.
- **A13** A lost connection while permission is asked does not count as "off": the cards stop, none gets a reason, and they are applied later.
- **A14** Three runs change one description before a visit: the third is made; the first two say "a later run changed this too".
- **A15** Apply on such an older card works after the newer change was made, and Undo works on it.
- **A16** The newest record can't be read, is held back, or its schedule is off: the newest card that can be tried is made.
- **A17** On a page without Web Locks, changes to characters and modules are made; a history that failed for another reason still leaves the card.
- **A18** The http warning shows on an http page only, while the switch is on.

**Check in the running app** (server and one browser, synthetic data):

| Row | Steps | Expected |
|---|---|---|
| L1 | Run with the switch on, no page open. Then open one | Nothing changed before; changes made and listed after |
| L2 | Two windows open, both already showing the reply while its cards still wait: hold the app busy in both (an open popup editor) until the reply is there, then free both | Each change once, no "both changed" question. Two windows that import the same new reply at the same moment are a known limitation, not this case |
| L3 | Run changes a description and a persona. Edit the description before the visit | Persona changed; description stays a card |
| L4 | Undo on a persona card and on a character card | Old text is back |
| L5 | Turn the switch off between run and visit | All cards left, reason "permission" |
| L6 | Reload the page while several cards apply | All made once in the end |
| L7 | Two runs change one description and one persona, then a visit. Then Apply on the first run's persona card | The second run's texts are in place. The older card shows the difference to the current text; Apply puts it in |
| L8 | L1 with the page opened over http:// from another device; then Undo in the Studio; look at the switch | Character changed, Undo works before a reload, warning shown |

## Required tests
Classes: R = regression reproducer on base 76085744c, each **DESIGNED, NOT DEMONSTRATED**. G = compatibility guard, may pass before and after. N = test of a new rule; it cannot run on the base, or proves nothing about it. No diagnostics needed.

| Id | Scenario | Class | Base and expected failure, or what it proves | Fixture |
|---|---|---|---|---|
| T1 | A1 | R | Base: the run is offered no propose tool, so the outbox holds only the reply. Expected: a second record of kind `cards` | nodeRunnerPauseRig with the real server.cjs, assistant with app data on; one persona proposal and one description proposal for a closed character (a placeholder) set to "Always", both expected in the body; a third for a closed character without "Always" is refused; the kind as a literal |
| T2 | A1 | R | Base: append of a `cards` header answers 400. Expected: 200 `stored`. Second row (N): `bodyBytes` 0 answers 400 | real scheduleOutbox.cjs, literal header |
| T3 | A12 | R | Base: `schedule-run-appdata` is not rendered for `hostKind` `node`. Expected: rendered, unchecked, with the server texts | ScheduleRunCard.svelte.test.ts |
| T4 | A1 | N | Header bytes equal a literal; every wrong member, a decided item or an unknown tool reads null; the body round-trips | builder output, `irisCardsMember` |
| T5 | A3 | N | take: taken, busy, renewed, free after 60 s, absent, dropped after a restore, freed by consume, runner key refused; `free` by the holder lets another page in at once, `free` by another `by` changes nothing | real server, moved clock |
| T6 | A2, A10 | N | Import applies a persona and a character card in one pass, record removed; Undo gives the old values | nodeChecklistIntake model with real tools and history from runCardApply.test.ts; record posted by the T1 path |
| T7 | A3 | N | A second page (`by` 2) while the first applies: applies nothing, keeps the record; after the first finishes: nothing twice | two intake seams on one real server |
| T8 | A4 | N | Edited part: `changed`, value untouched; the other card applied; record removed | as T6 |
| T9 | A5 | N | Arm without `appData`, new arm hash, schedules off: each `permission`, record removed. Fourth row: a clear "off" between card 1 and card 2: card 1 applied, card 2 `permission`, record removed | as T6, real state file |
| T10 | A6 | N | Card 1 of 2 saved, then the page is replaced: the new page applies only card 2 | as T6, a create card first, so a repeat shows as two characters |
| T11 | A7 | N | Busy, then free: `later`, a fresh list after 15 s, applied; a newer record did not overtake | fake timers |
| T12 | A13 | N | State read fails at card 2 of 3: card 1 applied, **cards 2 and 3 carry no `left`**, record stays; the next pass applies both. More rows, same expectation for the cards not applied: the "Always" list can't be read; the character's load fails and asking again fails too; the body of a later record is `lost`, or answers 500; the "Always" list of a later record can't be read. Last row: the load fails but asking again works: `failed`, record removed | transport and store hooks |
| T13 | A8 | N | Cards refused by the server: the run is still `done`, reply bytes unchanged. Turn too full: reply unchanged, record removed. Unreadable body: record stays | rig and import |
| T14 | A9 | G | A stored `cards` record is a stray for the reply intake: counted unreadable, never consumed, a reply beside it imports | intake core fed the item an older listing builds, literal header from T4 |
| T15 | A11 | G | A run that pauses and its continuation post no `cards` record | pause rig |
| T16 | A2 | N | `storeRunCards`: one assignment, fitted steps stored with the cards, existing cards untouched, read-only refused | conversationStore tests |
| T17 | A2 | N | A dropped cards record is consumed without a notice | drain test |
| T18 | desktop | G | Existing runCardApply (other than the named row), desktop unattendedRun and localeParity tests pass unchanged | existing |
| T19 | A15 | R | A stored description card with `left: 'overtaken'`, and the live description changed. Base: `readIrisCard` answers `changed` and `applyHybridCard` answers `ignored`. Expected: `live` with the current text as "before"; Apply answers `applied` and the older text is in place. Rows: character (open), persona, setting | irisCardLive.test.ts and irisCardApply.svelte.test.ts; drafts made by the real tools, stored through the store2 frames |
| T20 | A15 | N | The same card read before and after the live text changed: the second read shows the new "before", and Apply is not settled `stale` | as T19 |
| T21 | A15 | G | The same change without `left`, and with `left: 'changed'`: still `changed`, Discard only | as T19 |
| T22 | A14, A16 | N | `overtakenCards`: same value; other value; other owner; lists, scripts, create, delete never; name and description against description only; the chain of three from step 10; two cards of one reply; already overtaken; creator notes in two languages; a module switched on | pure, drafts from the real tools |
| T23 | A14 | N | Three runs, one description, in two chats: the third is made, two cards say `overtaken`, all records removed | as T6, three records |
| T24 | A16 | N | The newest record in turn: body unreadable; behind an unreadable record of its chat; its reply missing; its switch off; "Always" removed for its assistant. Each time the older card is applied | as T23 |
| T25 | A14 | N | `consume` of the older record fails, the newer one of another chat is applied, next pass: the older card is not applied over it | transport hook |
| T26 | A17 | R | Unattended apply with the claim double's `unsupported = true`. Base: `{kind: 'left', reason: 'failed'}` and the text unchanged. Expected: `applied`. Rows: description, lorebook entry, script, module field; Undo in the history gives the old text | irisUnattendedApply.svelte.test.ts and irisOwnedModule.svelte.test.ts, real history service |
| T27 | A17 | G | Claim `held` and `failed`, store unavailable: still `left` `failed`, nothing written. The two shipped "history that would not survive a restart" tests pass unchanged | as T26, `forced` |
| T28 | A18 | N | `navigator.locks` undefined: warning shown with the switch on, absent with it off. With locks: absent. Desktop without locks: absent | ScheduleRunCard.svelte.test.ts. jsdom has no `navigator.locks`, so the https rows must define it |
| T29 | A14 | N | The reason `overtaken` shows its line | one row in the `test.each` of IrisTurnCards.svelte.test.ts |
| T30 | A3, A13 | N | The take is lost after card 1 (clock past 60 s, another `by` takes it): the first page writes nothing more to that chat: same turn, same mark count, no `left`, record not removed by it. Second row: 45 s pass while card 2 loads its character: card 2 not applied, no `left` | T7 seams, moved clock |
| T31 | A2, A13 | N | A second intake pass (`report`) starts during an apply and its listing is held open: all cards are applied, none says `permission`, record removed | real server, held list answer |
| T32 | desktop, clear "off" | G | "without halt every card gets the reason it got before": permission can't be read (`snapshot` not ok, and rejecting): every card `permission`; a clear "off" between two cards: the second `permission`; damaged "Always" file: `permission`; refused save lock: `failed`. The permission is read once per card tried, never again after `failed` | runCardApply.test.ts, its shipped desktop rig; passes on the base and after |
| T33 | A3 | N | A page that has the take but no current tree lets go: a second page gets it at once and applies. A page that applied card 1 and then ends with `later` keeps it: the second page gets `busy` | T7 seams |
| T34 | A14 | N | Two runs each add a greeting: the first is made, the second stays `changed`, both records removed. Second row: the same with two different entries of one preset's prompt template | as T23, two records |

## Mutants to kill

| Mutant | Must fail |
|---|---|
| `&& !serverFolder` put back | T1 |
| `postCards` before the reply, or its failure changes `done` | T13 |
| `cards` accepted with `bodyBytes` 0 | T2, second row |
| `take` answers `taken` to another live `by` | T5, T7 |
| `take` never expires | T5 |
| Intake skips `take` | T7 |
| Tree proof done before the take | T10 variant: the first holder saves between proof and take |
| `storeRunCards` overwrites existing cards | T10, T16 |
| `consume` after `busy` or `editor` | T11 |
| A failed state read treated as "off" | T12 |
| `lost` body of a later record treated as unreadable | T12, second row |
| `readAuth` ignores the arm hash | T9 |
| Unreadable body consumed | T13 |
| `later` does not end the pass | T11 |
| `importSetAside` leaves cards in the summary list | T6 (assert the summary importer got none) |
| Continued run on the server may propose | T15 |
| `skip` ignored in `applyCards` | T23 |
| "Any same value" becomes "every value" | T22 |
| Walk from the oldest, or a skipped card still claims | T22, chain row |
| A later record counts although unreadable, held, without its reply, or without permission (one mutant each) | T24, the matching row |
| An already overtaken card is tried again | T25 |
| `item.left !== 'overtaken'` removed in either reader | T19 (character row; persona row) |
| The exemption given to every `left` reason | T21 |
| The check of the held proposal removed | T20 |
| `|| view.banner === 'noLocks'` removed | T26 |
| "Couldn't ask" writes `permission` again: the return on `stopped()` is removed | T12, T30 |
| `stop()` left out for an unreadable "Always" list | T12, that row |
| The second question after `failed` is removed | T12, row "load fails" |
| `stopped()` ignores the 45 s | T30, second row |
| The stop also without `halt`: null from `readAuth` returns before the reason | T32 |
| The second question after `failed` also without `halt` | T32 (count of reads) |
| A clear "off" calls `stop()` | T9 |
| Take, renewal or removal uses the host's live `cache` | T31 |
| No letting go, or letting go after a write | T33 |
| A 500 for a later body counts as unreadable | T12, that row |
| `unattendedMayWrite` answers true always, or for every `banner` | T27 |
| The module path keeps `persisted` | T26, module row |
| Warning shown without the check for locks, or on the desktop | T28 |

## Risks and trade-offs
**Why a take on the server.** Removing the record as the claim would lose the changes if that page closes. A mark in the chat needs a save before the change and can clash between pages. The page's own write lock does not reach another device. The take costs one route and about 40 server lines.

**Why "any same value".** The answer says the last run's text is used. A card is applied whole or not at all, so an older card that shares one value with a newer one must wait as a whole. Its other values then wait too, with Apply.

**Known limitations**
- An older card that also sets other values keeps all of them back, and Apply by hand puts its older shared value back too. The card shows both.
- If the newer card is then left for a reason that was not known before (the text was edited meanwhile), neither is made. The older card has Apply, the newer one only Discard.
- An older card whose text is already in place offers only Discard, also when it holds other values.
- An overtaken card shows the text as it was when the reply was drawn. If that text is changed elsewhere while the reply stays on screen, Apply replaces it. Undo brings it back.
- Two suggestions for the same text in one reply behave as on the desktop: the first is made.
- A run that finishes while a pass is already applying an older one is not seen by that pass. Its change to the same text stays a card.
- If an older record has to stay (its chat is read-only) and a newer one in another chat is made, the older card is later left as "changed", with Discard only.
- A move to the trash after an edit of the same character, both waiting, stays a card.
- A schedule saved over https and visited over http shows no warning beforehand; the Studio history on that page says that it can't be saved.
- Outbox full, or the cards post fails: the reply has no cards although its steps say the tools ran.
- A server restart during an apply forgets the take. Two pages could then meet the shipped "both changed" question.
- A page frozen for over 60 s in the middle of an apply can meet the same question. Answering with the other side can repeat a created character.
- If another page saves between the check and a card's write, the cards stop and are tried again later.
- Two visible pages that import the same new reply at the same moment can meet the "both changed this chat" question, as with checklists. Cards make it a little more likely, because they save the chat several times.
- If two waiting runs change the greetings of one character, or the prompt template of one preset, only the first is made. The later card reads "changed", with Discard only. Both compare the whole list.
- A page that freezes in the short stretch between the last check and the mark "no longer possible" of a card whose target is gone can still write that mark after it lost the take. Any other page would write the same mark.
- A damaged "Always" file holds the waiting changes until a restore or an import clears it. Replies still import.
- A very long reply is shortened to leave room for its cards even if the cards then can't be posted.
- A card left for good can be judged once more if the page closed before the record was removed.
- Deleting the schedule before the visit discards the reply with its changes, as today.
- Cards records count toward the outbox's 256 records and 64 MiB.
- An older cached page counts the record as one scheduled reply it cannot read.
- Another tab of the same browser holding a character's history leaves that character's card for the user.
- Undo steps for characters and modules live in the browser that made the change, as for every edit there.
- Nothing shows that changes are waiting.
- The model is told "the app applies it after this reply", which on a server means the next visit.

## Finding dispositions
- r1 Q1, several runs: ADDRESSED by MC-17580 (steps 9 to 14). The brief's points: later record unreadable, held or switched off (table under step 11); "can still be applied" (step 13); the closed set in older versions (table under "The record").
- r1 Q7, plain http: ADDRESSED by MC-17581 (steps 15 to 17).

Gate 1, round 1 (g1-r1.md):
- F1, condition 1 (stop, write nothing): ADDRESSED. `halt`, section "When the cards stop". Clear "off" and desktop unchanged (T9, T32).
- F1, condition 2 (exact lines): ADDRESSED, "Exact lines for lane A".
- F1, condition 3 (`restoreGen` of the pass's own list): ADDRESSED, steps 6, b and h.
- F1, condition 4 (tests, mutant): ADDRESSED, T12, T30, T31 and the first new mutant.
- E1, greetings and prompt templates: ADDRESSED, the text, a limitation, T34. The prompt template part was reopened in I/irisCardFacts.ts: its facts hold the whole list.
- E2, T1: ADDRESSED.
- E3: ADDRESSED, both corrections, and L2 names its case.
- Non-blocking: all five taken; the shortened reply as a limitation, the rest in the plan.
- Orchestrator's conditions for the stop: a named guard with its mutants (T32), and one place for the retry and its end ("When the cards stop").

## Premises
REOPENED (read in source at 76085744c):
- S/unattendedRun.ts, S/runCardApply.ts, S/checklistIntake.ts, S/summaryIntake.ts, S/nodeIntakeHost.ts, S/checklistRecord.ts, `deliverNode`, `postChecklist`, `readBody`, `snapshotInStateFile`, `armAuthOf`.
- I/irisCardApply.ts, I/irisCardLive.ts, I/irisCardFacts.ts, I/irisApply.ts, `applyStudioOwned`, the persona and settings proposals, C/irisCards.ts, IrisTurnCards.svelte: a card that reads `changed` has Discard and no Apply.
- `nextPhase`, `view` and `createStudioClaimLocks`: where `noLocks` comes from. The history refuses writes without a stored history only for asset rows and for `objListSet`, and nothing in I/ uses `objListSet`.
- `withCurrentTree` needs no Web Locks: it waits for the page's own write lock and reads the commit key. It does not stop another page from committing afterwards.
- S/nodeRunnerTransport's signer has a path without `crypto.subtle` (src/ts/storage/nodeKey.ts, header comment).

REOPENED for r3:
- N/scheduleOutbox.cjs: `classifyRecord`, `list`, `readBody`, `consume`; S/nodeOutboxDrain.ts; the intake triggers in S/scheduledRunBoot.ts and S/scheduleNoticeViewer.ts.
- `readGrantsOf` answers `unreadable` for a failed read, a sealed store and a damaged or newer file alike.
- `withCurrentTree` waits at most 30 s for the lock and answers "not current" for a lost connection. An unattended apply turns that into `failed`; hence the second question.
- Tag v0.1.6 is in this checkout. Its `KNOWN_NEEDS` has no `cards`, and its card reader takes a pending card with an unknown `left`.

INHERITED from g1-r1.md: the v0.1.6 page counts such a record as a stray and still imports replies. INHERITED FROM SIZING: the ownership split with irispause.

NOT PROVEN: that the app-data readers and the "Always" list load in the hidden browser. T1, with its closed character, is the proof and should be written first. That a whole visit works over plain http: L8 is the proof.

## Open items
No product question is open. For the orchestrator: tell lane A the lines above for S/runCardApply.ts (more than in r2) and S/unattendedRun.ts before the coder starts, and that five files outside the brief's lists are needed besides the locales (N/server.cjs, S/nodeRunnerTransport.ts, three files in I/), plus IrisTurnCards.svelte.
