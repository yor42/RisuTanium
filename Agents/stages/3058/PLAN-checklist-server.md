STATUS: PLAN READY

# A server run changes the checklist (#3058, rest of L47), plan r1

Base 865f25d6f, branch claude/schedchecksrv, Tier 2. Source read only; no test or build was run.
S = `src/ts/process/utility/schedules`, N = `server/node`, C = `src/ts/process/utility/conversations`.

## Summary

- The runner posts the reply as today, then the list as a second outbox record of kind `checklist`. The list sits in the header; there is no body.
- The list goes with its reply. A page stores it only into a chat that holds that reply, and marks the reply's step in the same assignment. That step is also the proof that the list was already stored.
- The record names the list it started from by a SHA-256 over the items. Runner and page compare it at once, without an `await`, with the repository's own `Sha256`.
- The next run reads the waiting lists through `withWaiting`, so request, notes and length check all see them.
- A conflict shows in two places that exist today: the step "checklist not changed", and the blocked-tools warning. One reason text is reworded so that it is true on both hosts.
- About 330 application lines, within the 250 to 400 of the brief. No file on the "not allowed" list is needed. Three files on neither list are touched, 3 lines in all (see Expected files).
- No open product question.

## Requirements and scope

MC-17494 (server part; the chat's list wins and the report says so), MC-16980 (the runner writes no save), MC-16983 (oldest waiting replies may be left out of a request), MC-12982 (the panel is view only), MC-12985 (which stored lists can be read), MC-350, MC-17060. MC-17411 is a scope cut; this builds the part it deferred.

In scope: the Node runner, the record, its import, the next run's request. Out of scope: Android in the background, a list for a run that stopped to ask, any switch or Undo.

**Where a conflict comes from.** Nobody can edit the list by hand. It changes when a later reply in the chat calls `update_checklist`, or when another page's or device's copy of the chat arrives. A restore on the server drops waiting replies and lists together, so it gives no conflict.

### Behaviour in plain words

A schedule with tools may replace the checklist of its chat, also on a server. The reply waits on the server, and the new list waits beside it. A run before the next visit starts from the newest waiting list. When a page opens, replies come in first, then the lists in order. If the chat's list was changed meanwhile, the chat's list stays, and so do the lists of later runs that were built on the refused one: they are refused too.

### Every end of a run

"Step" is the `update_checklist` row in the reply's record.

| End | On the server | Step in the record |
|---|---|---|
| `done`, the run sent a list | reply, then list | `refused` ("checklist not changed") until a page stores the list |
| `done`, no list sent | reply | none |
| Reply stored; the list is refused (outbox full, 4xx) or gets no answer in 30 s | reply; run stays `done` | `refused`, which is true for good |
| Reply stored; Stop during the list's post | reply, list | as the first row |
| Reply stored; the runner or server dies before the list | reply | `refused`, true |
| Reply stored; a restore meanwhile | both dropped | - |
| Fails, is stopped, times out, day limit, reply not delivered | no list | no reply |
| Stops to ask ("Pause and ask me") | question only; the list is dropped | `refused` in the landed reply, as on the desktop |
| The part that goes on after an answer | its landing record; the tool is not offered | as above |
| Tools off, Custom API or custom model, stored list not readable here | reply; the tool is not offered and not named | none |

### Every end of an import

Checked in this order. "Stays" means: nothing written, tried at the next pass, and later lists of the same chat wait too.

| Case | Chat's list | Step | Record |
|---|---|---|---|
| Record not readable here | unchanged | unchanged | stays |
| This page's data not proven the newest | unchanged | unchanged | stays |
| Chat deleted | - | - | removed, no notice |
| Chat is a placeholder or read-only | unchanged | unchanged | stays |
| Chat busy, saving stopped, restore running | unchanged | unchanged | stays |
| Chat's list not readable here | unchanged | unchanged | stays |
| Reply not in the chat, its record still on the server (held) | unchanged | - | stays |
| Reply not in the chat, its record gone (schedule deleted, reply discarded) | unchanged | - | removed, no second notice |
| Step already reads `ran` (crash before the removal, second page), also with a later list on top | unchanged | unchanged | removed |
| Chat's list is the one the run started from, or already equals the run's | the run's | `ran` | removed after the save is confirmed |
| Chat's list is another one | unchanged | stays `refused` | removed, then one warning |
| Store refuses the chat (entry or page limit) | unchanged | unchanged | stays |

Every removal waits for a confirmed save, also when nothing was written, so a list the chat got a moment ago is on disk before the run's list goes.

## The record

Key: `schedRecordKey(id, slot, slotAt, CHECKLIST_ATTEMPT)`, `CHECKLIST_ATTEMPT = 10` (pages derive 1 to 8, the summary uses 9).

Header, one line, member order fixed; `body64` is `''`:

```
{"v":1,"kind":"checklist","key":"<uuid>","restoreGen":0,"at":1797681600000,"needs":["checklist"],"bodyBytes":0,"blob":{"kind":"sched-checklist","v":1,"conversationId":"c1","reply":"<key of the reply's record>","basis":"<64 hex>","createdAt":1797681600000,"policy":"deny","checklist":{"v":1,"items":[{"text":"water the plants","status":"done"}]}}}
```

- `reply`: the reply's turn in the chat is `<reply>/a` (`scheduledPairOf`).
- `basis`: SHA-256 of the UTF-8 of `JSON.stringify(items.map((i) => [i.text, i.status]))` of the list the **last request** carried. No list, null and an empty list are all `[]`: `4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945`. `[["water the plants","todo"]]`: `f1078c865cd79c65f7100e4d692b1398b407b7f45d640a5ba2989026ddf41b47`.
- Only text and status count, so member order and unknown top-level members never make a conflict. Those members stay in the chat, as with every replace today.
- `policy`: the schedule's `deny`, `notify` or `skip`; only the warning needs it.
- `checklist`: the stored shape, read through `readChecklist`. Unreadable, or with an unknown top-level member: the record is not readable here.
- No `id`, `slot` or `slotAt`, on purpose, as in the summary. No `tools` member: the server would push on it, and `checklist-changed` must not travel in one.
- Size: 20 items of 200 four-byte characters give a line of 17,133 bytes (computed); the limit is 32 KiB.

| | New server | Server 865f25d6f, 0.1.6 or older |
|---|---|---|
| Append | stored by temp file and rename, whole or not at all | 400: no list, the reply is safe, the step is true |
| Stored record | `deliver`; `dropped` after a restore | `unreadable`: kept, readable again after the update |
| New page | imports it; a dropped one is removed without a notice | sees `unreadable`, keeps it |
| Page of 865f25d6f or 0.1.6 (cached) | `itemOf` finds no occurrence, `readBlob` answers null: a stray, kept, counted as unreadable. The reply imports as today | the same |
| New runner | reads it | not listed as `deliver`: starts from the saved list |
| Runner of 865f25d6f | passes it over, offers no tool | the same |

The stored chat gets no new form: `checklist` keeps `v: 1`, and `ran` is an existing step outcome.

## Approach and stages

### 1. Server, `N/scheduleOutbox.cjs`

`KNOWN_NEEDS` gets `'checklist'`. `validKind`: `checklist` needs that token and `bodyBytes === 0`. `parseAppend`: the kind is allowed; both 400 texts and the header comment name it. `N/readme.md`: the outbox line says "finished replies, the summaries it made of long conversations and the checklists it changed". Nothing else on the server changes; `recordStored` ignores a blob without `tools`.

### 2. The record, new `S/checklistRecord.ts` (pure, all synchronous)

```
CHECKLIST_KIND = 'checklist'; CHECKLIST_NEED = 'checklist'
type ChecklistBlob = { conversationId, reply, basis, createdAt, policy: ScheduleOnException, items: ChecklistItem[] }
listBasis(items: readonly ChecklistItem[]): string            // Sha256 from src/ts/sha256Core
checklistHeader(input: { key, restoreGen, at, blob }): string  // bytes as above
isChecklistItem(raw: unknown): boolean                         // header.kind
readChecklistRecord(raw: unknown): { key, blob } | null        // class deliver, needs exactly ['checklist'], every member checked
replyTurnOf(saved, blob): Turn | undefined                     // id `${blob.reply}/a`
tookSteps(turn): Step[] | undefined                            // each `update_checklist` / `refused` becomes `ran`
listState(saved, blob): 'no-reply' | 'unreadable' | 'taken' | 'fits' | 'changed'
```

`listState`, in this order: no reply turn: `no-reply`. Stored list unreadable: `unreadable`. An `update_checklist` step that reads `ran`: `taken`. Items equal the run's, or their basis is the record's: `fits`. Else `changed`.

### 3. The run

- `S/unattendedRun.ts`: `changesChecklist` loses `!serverFolder`; `run.earlier === undefined` and the readable stored list stay. The header comment says how the list travels on a server. The snapshot, the sink, `steps()` and the prompt then work as on the desktop.
- `S/scheduledRun.ts`, about 25 lines:
  - `RunContext` gets the optional `checklistBasis?: string`.
  - In `attemptOnce`: `const carried = withWaiting(saved, sent)`, used for `runPromptMessages`; where `node` is set and `toolRun.checklist` exists, `ctx.checklistBasis = listBasis(readChecklist(carried.record.checklist).items)`. No `await` between this and the request.
  - In `deliverNode`, on `stored`: `await postChecklist(node, item, due, ctx, key, windowEnd)`, then `done` whatever it did.
  - `postChecklist`, beside `postSummary`: returns at once unless `ctx.loop?.checklist?.items()` is a list and `checklistBasis` is set. It builds the header once and calls `postRecord` with `''`, the window `Math.min(windowEnd, seams.now() + 30_000)` and the same restore test as the reply. The 30 s leave the settle its own tries inside the window.
- **Order:** reply stored, list posted, `done` written. An open page's import starts on that `done`, so it normally finds both.

### 4. The next run, `S/waitingReplies.ts`

- `WaitingReply` gets `checklist?: ChecklistBlob`; such an item has `pair: null`, `usage: null`, `slotAt: createdAt`.
- `createWaitingReplies`: takes the lists of the conversation from the same listing; no body is read. After the proof it keeps those whose reply is among the kept `replies` or whose turn is in `saved`, and that are not `taken`, ordered by `createdAt`. They come after the summaries and before the replies.
- `withWaiting` only (not `withSummaries`): after the summaries, each list in order, if the stored list is readable and its basis equals the item's, replaces `record.checklist` in the copy by `checklistJson(items, extra)`. The same object is returned when nothing changes.
- `fitWaiting` always keeps list items, as it keeps summaries: a reply left out for length still counts for the list. `waitingTokens` needs no change (usage null adds nothing).

`S/runNotes.ts` needs no change: it reads the list from the conversation it is given.

### 5. The store, `C/conversationStore.ts`

`storeRunChecklist(id: string, items: readonly ChecklistItem[], turnId: string, steps: Step[] | undefined): WriteResult`

One assignment: `checklistJson(items, stored.extra)` and, where `steps` is given, the turn's `steps`. Refused with nothing assigned: chat or turn absent, stored list unreadable, entry or page limit. `updatedAt` is not touched, so two pages that store the same list write equal records.

### 6. The import

- `S/summaryIntake.ts`: the loop of `importSummaries` becomes the exported `importInOrder(items, read, importOne, what)`; `consume` and `blocked` become exported. Summaries behave as before.
- New `S/checklistIntake.ts`: `importChecklists(items, seams)`. Seams: those of the summaries with `reload` added and `addUsage` left out. For one record:
  1. If the page's chat lacks the reply: `host.outboxRead(reply, 0, 1)`. Only `refused` with `schedule-outbox-not-found` counts as gone; any other answer: stays. This comes **before** step 2, because a page commits a reply before it removes the record.
  2. `currentTree` gives the saved chat and whether it is gone. Not current: stays. Gone: remove. No chat or read-only: stays.
  3. **One synchronous step:** `blocked`, `busyOn`, no chat or read-only: stays. Then `listState`: `unreadable` stays; `no-reply` stays unless step 1 said gone; `fits` takes the mark count, calls `storeRunChecklist` with `tookSteps`, and `reload`s; `taken`, `changed` and a gone reply write nothing.
  4. `saveAndWait` with that count, or `count - 1` when nothing was written. Not `covered`, or `cannotSave`: stays.
  5. `consume`. For `changed`, only the page that got `removed` shows the warning, so two pages show one.
- The warning: `reportRecord(key, { tools, text, conversationId })` of `S/scheduleToolReport.ts`, with `tools = { ran: 0, policy, exceptions: [{ tool: 'update_checklist', cap: 'free', outcome: 'denied', reason: 'checklist-changed', n: 1 }] }` built on the page and `text` from the user turn before the reply. `skip` shows none, as today. A failure is only logged.
- `S/nodeIntakeHost.ts`: `isChecklistItem` records are set aside like summaries, so the core neither sees nor counts them. New exported `importSetAside(items, seams)`: summaries, then lists, each in its own `try`. `startNodeScheduleIntake` and `nodeRunnerPauseRig.ts` call it.
- `S/nodeOutboxDrain.ts`: a dropped list is removed without a notice; its reply shows one.

Order of one listing: replies, summaries, lists. Changing `steps` does not affect a summary: neither `sourceFits` nor `basisOf` reads them.

## Texts

No new key. One reworded, in `en.ts` and by the translator in the 7 other languages:

| Key | Now | New | Where |
|---|---|---|---|
| `scheduledRuns.toolBlockedReason['checklist-changed']` | the checklist changed during the run, so the run's version wasn't saved | the checklist changed after the run started, so the run's version wasn't saved | second line of the warning "A scheduled run was blocked from using some tools", desktop and server |

Used unchanged: `utility.steps.checklistNotChanged` ("checklist not changed"), under the reply in "Tool steps".

**Why the warning and not the step alone:** MC-17494 says that the report says so. The step sits under a closed line, and the person may not know that a message of theirs changed the list. The old text would be false on a server, where the change can come hours after the run.

## Expected files

| File | Lines, about |
|---|---|
| S/checklistRecord.ts (new) | 100 |
| S/checklistIntake.ts (new) | 95 |
| S/waitingReplies.ts | 30 |
| S/scheduledRun.ts | 25 |
| C/conversationStore.ts | 25 |
| S/summaryIntake.ts, S/nodeIntakeHost.ts, S/nodeOutboxDrain.ts, S/scheduleRecordKey.ts, S/unattendedRun.ts | 35 |
| N/scheduleOutbox.cjs, N/readme.md | 12 |
| src/lang, 8 files | 8 |

Named on neither list of the brief: `S/scheduleToolReport.ts` (one line: `reportRecord` takes `Pick<IntakeBlob, 'tools' \| 'text' \| 'conversationId'>`), `C/conversationModel.ts` (the comment that names the writers of `checklist`) and `S/tests/nodeRunnerPauseRig.ts`.

Tests that state the old rule: "(G) the server runner does not, and its gate refuses the call" in `scheduleChecklist.test.ts` (replaced by R1), the `KNOWN_NEEDS` pin in `nodeOutboxToolOutcomes.test.ts`, and any exact list of tools offered by `unattendedLoopFor` without `openFolders` in S/tests or `mcp/tests`: `update_checklist` is added there.

## Invariants and compatibility

- The runner writes nothing to the save.
- The reply's record keeps its key, header shape and import. The list is posted only after the server kept the reply.
- A list is stored only with its reply in the chat, over the list its run started from, and together with the step.
- A record leaves only after a confirmed save on a tree proven current.
- A list this build cannot read is never replaced, in the chat or on the server.
- Desktop, Android and typed chats: same steps and order. Only the one text changes.
- `.bin` and `.rtb`: no change; the outbox is in no backup.

## Acceptance scenarios

- A1 One run, then a page: list and reply in the chat, step `ran`.
- A2 Two runs without a visit apply in order; the second request shows the first one's list.
- A3 A later reply in the chat changed the list: it stays, the steps say so, one warning per refused run.
- A4 A crash, a second page or a failed removal stores a list once and loses none.
- A5 A run that fails, is stopped, stops to ask or has no tools changes nothing.
- A6 The list goes with its reply: held together, dropped together.
- A7 Older pages and servers keep the record and get the reply.
- A8 Desktop, Android and summaries as before.

## Required tests

R = regression reproducer, **DESIGNED, NOT DEMONSTRATED**, base 865f25d6f, existing exports. N = new module or export, proven by its mutants. G = guard, may pass before and after. D = one-off diagnostic, output in the PR.

Runner rows go in `nodeRunnerWaiting.test.ts` (real server, real `unattendedLoopFor`, real reader; the loop calls the real tool). Import rows go in a new `nodeChecklistIntake.test.ts`, set up as `nodeSummaryIntake.test.ts` with the real `server.cjs` and records built by `checklistHeader` (MC-329).

| Id | Scenario | Class | What it proves; failure on the base |
|---|---|---|---|
| R1 | A1 | R | A tools run sends NEW over OLD: two records, reply first, the exact header line, the chat object unchanged; the prompt holds `CHECKLIST_PREFIX`. After the import: NEW, step `ran`, outbox empty. Base: the call is refused, one record |
| R2 | A2 | R | Run 1 sends B, run 2 sends C, no page between: request 2 shows B, record 2's basis is B's. After the import: C, both steps `ran`. Base: the list stays A |
| R3 | A2 | R | Run 2 has no tools: its request shows B with the read-only introduction. Base: shows A |
| R4 | A2 | R | The oldest reply is left out for length; the request still shows the newest list. Base: shows A |
| R5 | A5 | R | Append answers for the list: 409 full, 400, 500 for 30 s, no answer. Run `done`, step `refused`, next run starts from A; after 30 s the settle still runs. A 500 then 200 posts the same bytes. Base: one append only |
| R6 | A5 | G | Fails, is stopped, reply not delivered, tools off, stored `v: 2`: no `checklist` record; with tools off or `v: 2` the prompt does not name the tool |
| R7 | A5 | R | Sends a list, then stops to ask, for `once` and `deny`: no list record, the landed step is `refused`, the second part has no tool. Base: the first step is `denied` |
| B1 | A1 | N | `checklistRecord.test.ts`: both digests above; absent, null, empty equal; `extra` and member order do not matter; text, status, order and count do. The reader refuses each wrong member, another `v`, a second need and an unknown member of the list. Every `listState` answer. The largest list stays under 32 KiB |
| W1 | A2, A6 | N | `waitingReplies.test.ts`: chain A to B to C; the page imported only B; the chat changed to X (request shows X); reply discarded or held: list not used; `taken`: not used; unreadable stored list untouched; tokens unchanged |
| I1 | A1, A4 | N | Store: list, `extra` kept, step `ran`, `updatedAt` and other turns equal, one assignment, view reloaded; removal after the covered save. Save not covered: the record stays, the next pass removes it without a second store |
| I2 | A4 | N | Stored, removal failed, then the chat's list goes back to A: the next pass keeps A and shows no warning |
| I3 | A4 | N | Two pages with one listing: one list, no warning. In a conflict: one warning |
| I4 | A3 | N | Chat changed to X, two waiting lists: X stays, steps `refused`, both removed, one warning each with the text above; `skip`: none |
| I5 | A4 | N | Stays, nothing written: tree not current, busy, saving stopped, restore, read-only, placeholder, stored `v: 2`, record `v: 2`. A later list of that chat waits; one of another chat is stored |
| I6 | A6 | N | Reply held (chat full): the list stays, and both arrive later. Schedule deleted: the reply's notice only, list removed. Chat deleted: removed. The read of the reply fails: stays |
| I7 | A7 | N | Dropped after a restore: removed, no notice for it. Not in the export's count. An error in a summary does not stop a list, nor the reverse |
| S1 | A7 | R | New `nodeOutboxChecklist.test.ts`: stored, listed `deliver`, consumed, `dropped` after a restore; without the need or with a body 400. Base: 400 |
| C1 | A7 | G | The core fed the listing item that old pages make: reply imported, record never consumed |
| D1 | A7 | D | `server/node` and the S files of v0.1.6 and 865f25d6f, taken with `git show` into scratch: record `unreadable` and kept by the server, stray in the page, reply imported |
| G1 | A8 | G | `scheduleChecklist`, `desktopPauseLanding`, `nodeSummaryIntake`, `nodeRunSummary`, `waitingReplies`, `unattendedGate` pass, apart from the rows named above; `localeParity` |

## Mutants to kill

| Mutant | Killed by |
|---|---|
| List posted before the reply, or although the reply was not stored | R1, R6 |
| A failed list post makes the run `failed` | R5 |
| The list's window is the whole delivery window | R5 |
| Basis taken from the saved chat, not from what the request carried | R2 |
| `withWaiting` ignores lists; `fitWaiting` drops them | R2, R3; R4 |
| Reader uses a list whose reply is not kept | W1 |
| Import skips the basis | I4 |
| Step not changed, or changed in a second assignment | I1 |
| `taken` not tested before the basis | I2 |
| `extra` dropped | I1 |
| Removed before the save covers, or without a proven tree | I1, I5 |
| `no-reply` always removed; or stored without the reply | I6 |
| An unreadable stored list replaced | I5 |
| A list that stays does not hold the later one | I5 |
| Warning shown by both pages, or for `taken` | I3, I2 |
| Lists passed to the core; dropped list shows a notice | I7 |
| Blob with `id`, `slot`, `slotAt`, or a key attempt from 1 to 8 | R1 (exact line), C1 |
| Offered to a part that goes on | R7 |
| `validKind` accepts it without the need | S1 |

## Rows for the running app

Server build, own data folder, fake model, made-up data. The panel is view only, so each change to the list comes from a reply.

| Row | Steps | Expect |
|---|---|---|
| 1 Two runs, no visit | List A in the chat; close every page; run 1 sends B, run 2 sends C; open the page | Request 2 shows B. The chat shows C and both replies, with "update_checklist ran" in both step lists; outbox empty |
| 2 The chat's list changes between | Page open: send a message whose reply takes long and sends X. While it runs, a scheduled run of the same chat sends B. When both are done, hide and show the page | X stays, step "checklist not changed", one warning with the new text |
| 3 Tools off | Same schedule without tools | The request shows the list with the read-only text; list unchanged |
| 4 Server restarts | Run 1 done, no page; restart the server; run 2; open the page | As row 1 |

## Risks and trade-offs

- **Reply first.** Until a page stores the list, the step says "checklist not changed", which is true at that time. The other order could change a list without a reply that explains it.
- **The list in the header, not in a body.** It fits, saves a request per record, and lets the page compare and store in one step.
- **The list goes with its reply**, unlike a summary, which is stored even without its schedule. A list from a discarded reply would be a change nobody can trace.
- Gate 2: `opus-reviewer`; the changed contract is what may leave the outbox and when a run's list replaces the chat's.

Known limitations, one line each:

- A run that stops to ask drops the list it sent before, as on the desktop.
- A list the server did not take is lost; the step says so and the next run starts from the earlier list.
- With lists, 256 waiting records are reached after about half as many runs as before.
- If a schedule is deleted, lists of other schedules built on its waiting list are refused, with the same warning.
- If the server's clock is set back between two runs, the later list can be refused.
- Several refused runs show one warning each, as for blocked tools today.
- If the step was cut from a very full reply, a list whose removal failed can be judged again: at worst it is stored again or the warning is wrong.
- A list held only because the chat was busy waits for the next time the page is shown or a run ends.
- After a downgrade, a run starts from the saved list; the list that waited may then be refused after the update.
- A cached older page counts a waiting list as one unreadable scheduled reply, and after a restore shows its "not delivered" notice for it.

## Premises

REOPENED at the base: sizing facts 1 to 9; `settleAssistantTurn`, `writeChecklist`, `readChecklist`, `checklistJson`; `deliverNode`, `postSummary`, `postRecord`, the settle's use of `windowEnd`; `importSummaries`, the intake core, `itemOf`, `readBlob`, the drain; `parseAppend`, `classifyRecord`, append and consume; `recordStored`; `saveAndWait`, `withCurrentTree`; the page's triggers on a Node server; MC-12982, MC-12985, MC-16980, MC-17494. At v0.1.6: `itemOf`, `readBlob`, `ATTEMPT_KEYS`, `KNOWN_NEEDS`, the drain.
INHERITED: the server serves its own runner page after a downgrade; two pages that write equal records do not conflict (both from the summary part's reviews).

The three inputs from the question list were checked and hold:
1. View only (MC-12982; `ChecklistPanel.svelte` has no controls). The scenarios and app rows are worded for it. A restore is no source of a conflict on a server, since it drops the waiting lists too.
2. A deleted schedule or chat: the list goes with its reply, no second notice.
3. The reason text: reworded, true on both hosts.

Corrections to the sizing: fact 10 needs a reload, because the open view keeps a copy of the list. The list needs no body. Stored value or items: items only.

## Open items

None.
