STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Plan: #2611 (tool steps on scheduled replies) + #2570 (the next run reads waiting replies)

Base for every "pre-fix" statement: application code of main 160e51bcb (worktree commit 131e51b38). Paths: SC = `src/ts/process/utility/schedules`, CV = `src/ts/process/utility/conversations`. READ = seen in source by me; INFERRED = concluded, not executed. No test, build or server was run for this plan.

## Summary

- Part A: the runner collects the same stored step a chat stores and puts the list in the record's blob as a new optional member `steps` (own limit 12 KiB, first thing to give way, no `needs` token). The page rebuilds each step and stores it on the imported turn.
- A new closed line "Tool steps (5)" shows stored steps under every saved reply in the Utility screen. The live list with Undo stays as it is.
- Part B: the runner key may list and read outbox records (still not remove them). Before a run starts, the runner reads the waiting replies of that conversation, proves its own copy of the save is current, and adds the missing replies to the request. It writes nothing.
- If the server gives no clear answer, the run waits for the next pass (within a minute, up to the existing 15 minutes) instead of running without the replies.
- Two product questions (request too long; token limit). The plan is complete with the recommended answers; the other answers are small changes.

## Requirements and scope

In: MC-16980, MC-16981, MC-16982 (product rulings), within MC-14630/MC-14823 (runner never writes the save), MC-14632, MC-14950, MC-15121, MC-16910 to MC-16918, MC-350.
Out: Android (the host runs there, no Node runner), the cap of 256, tool output in steps, Undo from saved steps, any change of when replies enter the chat, the side-chat panel (it shows no step list today).

## Approach and stages

### Part A: steps

**A1 Producer.** `unattendedLoopFor` (SC/unattendedRun.ts:114) builds the run's loop and sets no `onStep`; `reportToolStep` (toolLoop.ts:392) is the only caller of `onStep` and calls it once per call, after the call ended or was refused (READ). There the loop gets `onStep = step => collect(storedStep(step))`. `storedStep` (CV/conversationStore.ts:275) is what chats use: name, redacted text (the path of a file tool, empty for every other tool), outcome, `via`. So MC-16981 holds by construction. The first 100 are kept (`STEPS_MAX`), the rest counted.
- `RunLoop` (SC/scheduledRun.ts:171) gets `steps?: () => { rows: Step[], omitted: number }`, and `RunContext` keeps it beside `report`.
- Retries: one loop serves all attempts and a run that dispatched a call is not retried (READ), so steps add up like `report`.
- Sub-tasks: a sub-task has its own `onStep` (subRun.ts:53), so only the `delegate_task` step is in the list. Same as chats.
- `storedStep` comes through the existing dynamic-import block of `unattendedLoopFor`, never a static import.

**A2 Record member.** In `blob`, last member: `steps: { rows: [{ name, summary, outcome, via? }], omitted?: n }`. Absent when the run made no call, so such a record stays byte for byte as today.
- New pure file SC/schedSteps.ts, `withSteps(headerLine, steps)`: takes the header line exactly as today's code fitted it (`fitExternalHeader` / `fitHeader`), adds `steps`, and removes steps from the end (counted in `omitted`) until the member is at most 12 KiB and the line at most `HEADER_LINE_BYTES` (32 KiB). If not even one step fits, the original line is sent.
- Drop order: steps first. Exceptions, server rows, the asked calls and the reply are never cut for them.
- No `needs` token. An unknown blob member is ignored by today's server (`parseAppend`) and by every `readBlob` since 0.1.4 (READ). A token would make older pages hold the reply, which is worse than a reply without steps.
- `deliverNode` (scheduledRun.ts:1967) wraps its header line. Exception reports carry no steps (they make no turn).

**A3 Paused runs.** The entry is built inside the approve call (`build`, scheduledRun.ts:570), before the asked call is reported (toolAuthorize.ts reports after the decision, READ). So the steps taken there never contain the asked call.
- `buildPauseEntry` gets the steps and stores them as `entry.blob.steps` after `fitMembers` has decided. They are cut from the end until the member is at most 12 KiB and blob + tools + external together are at most 23 KiB. They can therefore never make a call unable to wait. The server treats `blob` as opaque and limits that group to 28 KiB (schedulePauses.cjs:45, :502, READ); 23 KiB also leaves the 8 KiB kept free for the `call` and `earlier` members inside the 32 KiB line.
- `landingHeader` (SC/pausedCall.ts:189) takes `steps` out of the blob, fits as today, then applies `withSteps`.
- A continuation has a new loop. `land()` in `continueRun` and a further question both use "steps of the entry + steps of this part". `Further` gets a `steps` field.
- If the server refuses to store the question and the run goes on, the refused call is an ordinary step of the run and is shown as one.

**A4 Reader.** `readStepsMember(value)` in SC/schedSteps.ts, in the manner of `readExternalMember`. It rebuilds each row from its four fields only: strings, control characters removed, `escapeBidiControls`, cut to `STEP_NAME_MAX` / `STEP_SUMMARY_MAX`; outcome one of ran, denied, refused, error, stopped; `via` one of the six known values (dialog, grant, run, server, auto, auto-create), else left out. A bad row is left out and counted. `omitted` must be a whole number of at least 0. More than 100 rows: the rest is counted. Anything that is no such object means "no steps". It never holds or costs the reply.

**A5 Import.** `readBlob` keeps `steps` opaque; `importOccurrence` builds the turn:
- Ordinary record: `steps` = the rebuilt rows, `stepsOmitted` when above 0.
- Paused record: asked calls first (as today), then the other steps, cut to 100 in total. When there are other steps, each asked one gets `asked: true`. With no other steps nothing is marked and the turn is byte for byte today's. `cutStep` keeps extra members (`...step`, conversationModel.ts:473, READ).
- The text wins over the steps: `boundAssistantTurn` would cut the reply text before it drops steps (READ, :541-556), and with a small turn limit (down to 16 KiB) that would lose real text. So the import first drops unmarked steps from the end until the turn fits its budget: `fitTurnSteps(turn, turnBytesLimit)` in SC/schedSteps.ts, called where `productionIntakeSeams().importPair` passes the limit (scheduleIntake.ts:997).
- The result depends only on the record and the saved limits, so two pages of this build write the same turn (MC-15121).

**A6 Paused display without a double.** `pausedStepsOf` (PausedCallStep.svelte) returns the steps marked `asked`, or all when none is marked (turns stored by today's main). The new list shows the rest: for a paused turn only unmarked steps, and nothing when none is marked.

**A7 Display.** New `src/lib/Utility/SavedToolSteps.svelte`, placed in UtilityScreen after `PausedCallStep`, under the existing condition (assistant turn, not streaming, saved, has an id), so failed and stopped replies are included.
- Closed native `<details>` with `<summary class="min-h-11 cursor-pointer content-center text-textcolor2">`, the pattern of InstructionSources.svelte. Keyboard and screen reader use come from the browser; no ARIA of its own, no live region.
- Summary text: `Tool steps (n)`, n = shown + omitted. Inside a `<ul>`: name and path in `<bdi>` as text only, the outcome word, the `via` word. An omitted count above 0 gives one more line.
- Words: `utility.steps.outcome` and `.via`. An outcome this build does not know (a stored step of any age) shows the name without a word, never a crash. Stored steps have no refusal reason, so the plain word shows.
- Live versus saved: while the live list is not empty (`getUtilitySteps().length > 0`), the line is hidden for the last turn only, because the live list shows the same steps. It appears after the next send, on New and on reopening.
- **Undo stays as it is.** The live `ToolStepList` keeps its Undo buttons, scheduled replies keep `ScheduledReplyUndo`. Saved steps hold no Undo reference and show no button.
- Empty reply text: unchanged. A paused reply without text shows its asked calls, and now also the closed line when there are other steps.

### Part B: the next run reads the waiting replies

**B1 Server.** `GET /api/schedule/outbox` and `GET /api/schedule/outbox/:key/body` change from `checkViewerKey` to `checkAuth` (server.cjs:2785, :2788), as the two `GET /api/schedule/pauses` routes already are (:2815, :2818). `DELETE` stays viewer only (:2791), so the runner can never remove a reply.
What the key could then do that it cannot do today: list and read every outbox record, also dropped ones. It wrote these records itself and already reads the whole save. No other right changes. Both routes only read.

**B2 Which records count.** New SC/waitingReplies.ts, loaded on demand. A record counts when all hold: class `deliver`; kind `reply`; every `needs` token known to this build; `readBlob` reads it; same `conversationId`; its schedule id is still a run item; its stamp equals the runner's baseline stamp; `readRule` is the node-text rule; valid UTF-8 body of the stated length.
- Exception reports never count (they never become a turn).
- Paused records follow `runStepsOf`: one the page would hold is not used. With reply text they give both turns. Without text they give the schedule's message only, since `promptTurnsAfter` drops empty turns: exactly what the next run sees after an import.
- Unknown needs, another stamp, unreadable: left out, as a page would hold or drop them. They never stop a run.
- One pair per occurrence. A run posts at most one reply record (INFERRED from `reachedDelivery` and the fixed paused key); if there were two, the first by key.
- Order: by `slotAt`, stable over key order, as the intake imports (scheduleIntake.ts, `pass`). MC-16917 needs nothing extra.
- The two turns are built by one function shared with the import (`scheduledPairOf(key, blob, text, at)`, exported from scheduleIntake.ts together with `readBlob`, `runStepsOf` and the needs check), so ids, text and order cannot drift apart.

**B3 Neither twice nor missing.** A page commits an import first and removes the record afterwards (READ, `saveAndWait` before `consumeAll`). So the runner does, in this order:
1. read the whole list (class `deliver`, pages of 64);
2. read the bodies; a 404 means "imported meanwhile" and is left out;
3. prove its tree current with `withCurrentTree` (saveLoop.ts:758): a fresh read of the commit key must name the manifest this page holds. Up to 3 tries, 2 s apart.
Anything already gone in step 1 or 2 was committed before, so it is in the tree proven in step 3. Anything still there is in the list. At every use the pairs are merged against the saved conversation of that moment and a pair is skipped when either turn id is already there. So no reply is missing and none is doubled, also when a page imports during the run.
`withCurrentTree` on a no-commit page is covered by existing tests (saveLoopRunner.test.ts, READ). It writes nothing.

**B4 Where it runs.** One read per run part, before the claim, kept in `RunContext.waiting` and reused by retries.
- Due slot: in `handleDue`, after `staticReason`, the grace check, `waitReason` and `nodePreClaimSkip`, and before `restoreGen()`. A restore after the read makes the record's generation old, and the server refuses it as today.
- Continuation: in `stepWaiting` and `stepDenied`, beside `outboxFull()`, before `underClaim`. No clear answer means "a later pass", as there today.
- `NodeRunnerSeams` gets `waitingReplies?(conversationId): Promise<WaitingReply[] | null>`; null = no clear answer; a missing member = none (Android, older test rigs). `bootNodeRunner` wires it from the transport, the stamp, `runIdsOf` and `withCurrentTree`.

**B5 The uses of `promptMessages`** (scheduledRun.ts):

| Use | Change |
|---|---|
| `staticReason` (:1356), too long with the saved turns alone | none: still skipped `prompt-too-long`, as today |
| `nodePreClaimSkip` (:1408), looks only for `${NAME}` in address, headers and key (READ, `carriesSecretReference`) | none: message text cannot change its answer |
| `attemptOnce` (:1784), the real request | `saved` becomes `withWaiting(saved, ctx.waiting)` |

`withWaiting(saved, waiting)` returns `{...saved, turns: [...saved.turns, ...missing pairs]}`; `promptMessages` itself does not change.
- New after the read: `fitWaiting` leaves out the oldest waiting replies until the request is under the same 80 % limit (`shouldAutoCompact`, same estimate; binary search over the count, so at most about 8 estimates). See question 1.
- Compaction: no change. The stored `through` names a saved turn and waiting turns come after all saved ones. The runner still never compacts.
- `schedLast` (:1677): no change; on Node it already answers true because no turn is appended.

**B6 Limits.**
- Conversation token limit: `fullReason` counts the saved usage plus `readRule.usage` of the counted records, in the check after the read, in the synchronous stretch before the run and in `blocked()` of a continuation. Skip reason `conversation-cap`, as today. See question 2. A record whose pair is already in the saved conversation is not counted again.
- Size limit of the conversation: not counted. The import checks only the hard page guard, not this limit (READ, `importScheduledPair`).
- Read limits: bodies newest first, until about 1 MiB of text (the newest is always read) or 45 s of body reading; older ones are then left out. 15 s per request as in the transport.

**B7 No clear answer: wait.** List not readable, a body read that fails other than by 404/409, or a tree not proven current: nothing is claimed, `handleDue` returns false, the slot stays due. The next pass is within a minute; after the grace of 15 minutes it reads `missed`, as for `restoreGen() === null` today.
Reason: the run needs the same server a moment later to store its reply, so running "without" gains almost nothing and gives the wrong context the ruling wants to end. Skipping would lose a run for a short outage. A 409 on one body (dropped or unreadable meanwhile) leaves out only that record.
**Older server** (403 `schedule-runner-refused` on the list): counts as "no waiting replies", without the tree proof; the run goes on as today. No caps flag. The runner page comes from the same server, so this happens only around an update.

### Coder steps, in order

| # | Step | Files | Needs |
|---|---|---|---|
| 1 | Server reads for both keys, readme sentence, route test row | server/node/server.cjs, server/node/readme.md, src/ts/storage/tests/nodeScheduleOutboxRoutes.test.ts | - |
| 2 | `withSteps`, entry cut, `readStepsMember`, `fitTurnSteps`; unit tests | SC/schedSteps.ts (new), its test | - |
| 3 | Producer, records, pause entry, continuation; rig chains `onStep` | SC/unattendedRun.ts, SC/scheduledRun.ts, SC/pausedCall.ts, SC/tests/nodeRunnerPauseRig.ts | 2 |
| 4 | Import and exports for part B (`scheduledPairOf` etc.) | SC/scheduleIntake.ts | 2 |
| 5 | Display and 2 English strings | src/lib/Utility/SavedToolSteps.svelte (new), PausedCallStep.svelte, UtilityScreen.svelte, src/lang/en.ts | - |
| 6 | Reader of waiting replies, `withWaiting`; unit tests | SC/waitingReplies.ts (new), its test | 4 |
| 7 | Wiring, waiting, trimming, token limit | SC/scheduledRun.ts, SC/scheduledRunBoot.ts, rig | 1, 3, 6 |
| 8 | 7 locales (translator), localeParity | src/lang/*.ts | 5 |
| 9 | Hand rows M1 to M4 on a real server | stage notes | all |

Steps 1, 2 and 5 are independent of each other. 3 and 7 share scheduledRun.ts: one after the other. In step 3 the rig line `rest.toolLoop.onStep = ...` (nodeRunnerPauseRig.ts:139) must call the earlier hook too, otherwise the collector is silently replaced.

## Expected files

Those of the table. New: SC/schedSteps.ts, SC/waitingReplies.ts, SavedToolSteps.svelte and their tests, one record fixture. Not touched: scheduleOutbox.cjs, schedulePauses.cjs, saveLoop.ts, conversationModel.ts, conversationStore.ts, ToolStepList.svelte.

New English strings under `utility.steps`:
- `savedHeading: (count: number) => \`Tool steps (${count})\``
- `savedMore: (count: number) => \`More steps not kept: ${count}\``

Text that becomes false: no English string found (READ, en.ts searched). server/node/readme.md: the paragraph on `__schedule-outbox/` gets one sentence: the runner's key can read these records but not remove them. Test title "T3-18. the runner key is refused on list, body and consume" changes.

## Invariants and compatibility

- I1 The runner writes nothing to the save and removes no record.
- I2 A reply is never held, cut, refused or lost because of its steps.
- I3 A stored step holds name, outcome, `via` and, for file tools, the path. No output, no other input.
- I4 A run without tool calls sends the same record bytes as today.
- I5 With no waiting reply, the request is the same as today.
- I6 After a page has imported everything, the next request is the same as the one built from the waiting records (for the same model, saved turns and time).
- I7 Every saved reply on record keeps its stored steps; showing them writes nothing.

| Data | Read by | Result |
|---|---|---|
| New record (with `steps`) | page of 0.1.4, 0.1.5, today's main | reply imported, no steps shown (unknown blob member) |
| New record | server of 0.1.4, 0.1.5, today's main | stored and listed unchanged |
| New pause entry | today's main | the asked call is answered as usual; the 23 KiB cut keeps the landing record inside the line |
| Old record (0.1.4 to today's main) | new page | as today, no steps; it also counts as a waiting reply for the runner |
| Old pause entry (today's main) | new runner | as today; only steps made after the update are listed |
| New runner, older server | - | list answers 403: runs as today, without waiting replies |
| New turn (`steps`, `asked`) | 0.1.3 to 0.1.5 | read and kept without loss; the steps are not shown (no such line there) |
| New paused turn | today's main (in no release) | all steps show with the words of an asked call; display only |
| Old turn with `steps` (0.1.3 on) | new page | shown under the closed line (MC-16982) |
| `.rtb` | - | carries the turns with their steps; waiting records stay out, as today |
| `.bin` | - | leaves Utility conversations out, as today; nothing to add to the export warning |

Changed contracts for Gate 2: the runner key's read right (security boundary) and the stored turn's steps from a record (persisted read/write). Failure scenarios to review: the runner key can remove a record; a record's steps cut or hold a reply.

## Acceptance scenarios

- S1 A scheduled run that used tools: after a page opened, the reply has the closed line with every call, in order.
- S2 A paused run that read files, asked, went on and used more tools: asked calls appear once with their own words, all others once under the closed line.
- S3 An older chat reply with stored steps shows them after reopening. A live run shows its list once.
- S4 Two runs in one conversation while no page is open: the second request holds the first schedule message and reply, before its own message.
- S5 A page imports the first reply before, during or after the second run's read: the reply is in the request exactly once.
- S6 Server without a clear answer: no claim, the slot runs in a later pass; after 15 minutes `missed`.
- S7 Very long tool lists, a small turn limit, or a bad `steps` member: the reply text arrives whole.
- S8 Restore, deleted schedule, deleted conversation, foreign conversation, unknown needs: such replies are not in the request, and the run still goes on.
- S9 Older server, older records: as in the table.

## Required tests

All reproducers are **DESIGNED, NOT DEMONSTRATED**: run them on 160e51bcb first. "Real server" = the `server.cjs` child process of nodeRunnerPauseRig.ts / nodeServerFixture. Classes: R reproducer, G compatibility guard (may pass before and after), D diagnostic.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture / file |
|---|---|---|---|---|
| T1 | S1: run makes 2 file calls and 1 refused call; append to the real server; import with the real intake; the turn's `steps` have name, path, outcome in order and nothing else | R | 160e51bcb: `turn.steps` is undefined | nodeRunnerPauseRig, `importRecords` |
| T2 | S2: read, ask, allow, read again, second question, deny, reply: asked marked once each, others once | R | 160e51bcb: only the asked steps are there | nodeRunnerPauseRig |
| T3 | The call cannot be stored / the run is stopped / a sub-task ran: no double, only `delegate_task` for the sub-task | G | - | nodeRunnerPauseRig |
| T4 | A run without tools: header line equals the line captured from today's main | G | - | captured line, existing row "exactly the pair the server test replays" |
| T5 | `withSteps`: 12 KiB and 32 KiB limits, drop from the end, count kept; `tools`, `external`, `call`, `earlier` unchanged; the longest schedule text plus full exceptions | G (new pure code) | - | headers from `replyLine` / `landingHeader`, not hand-written |
| T6 | Largest entry that can wait today still waits with 100 long steps; the real server stores it, and its landing record | G | - | `buildPauseEntry` + real server |
| T7 | `readStepsMember`: control and bidi characters, too long, unknown outcome, unknown via, extra members (`args`, `output`) dropped, not an array, 101 rows | G (new pure code) | - | edited copy of a record made by T1 |
| T8 | S7: turn limit 16 KiB and a reply that fills it, 60 steps: text identical to an import without steps, no `truncated` | G | - | nodeIntake.test.ts host |
| T9 | A record and a landing record written by today's main import exactly as before; paused turn shows its asked call in today's words | G | - | new fixture captured from 160e51bcb with the rig, plus pause016Entry/Record.json |
| T10 | S3: UtilityScreen with a reopened chat conversation holding `steps` and `stepsOmitted`: one closed `details`, right count, opens, names and paths as text | R | 160e51bcb: no step text anywhere on the screen | UtilityScreen test, jsdom |
| T11 | Live list not empty: no saved line on the last turn, but on earlier turns; after the next send it appears; Undo button of the live list still there | G | - | UtilityScreen test |
| T12 | Component: failed/stopped turn, unknown outcome, markup in a path stays text, paused turn with and without marks | G (new component) | - | SavedToolSteps + PausedCallStep tests |
| T13 | Routes: runner key gets 200 on list and body; DELETE still 403 `schedule-runner-refused` and the record stays; no key 401 | R | 160e51bcb: list answers 403 | real server, nodeScheduleOutboxRoutes.test.ts |
| T14 | S4: two slots, no import between: request 2 = saved turns, message 1, reply 1, message 2; save and turn count untouched; no DELETE sent | R | 160e51bcb with the rig's `waitingReplies` member left out: request 2 has no reply 1 | nodeRunnerPauseRig, real server |
| T15 | I6: request built from waiting records equals the request built after `importRecords`; two slots out of order; one paused record without text | G | - | nodeRunnerPauseRig |
| T16 | S5: import and removal placed (a) before the list, (b) between list and body, (c) between body and proof, (d) between proof and request, (e) between two attempts: once in every case | G (new code) | - | waitingReplies.test.ts, scripted transport and tree |
| T17 | S5 on a real server: page A imports with the real intake while the runner reads (held body request); second page C imports the same record too: one pair in the save, one in the request | G | - | nodeRunnerPauseRig `hold`, two intake hosts |
| T18 | S8: other conversation, other stamp, schedule gone, unknown need, exception report, dropped by a restore, unreadable file: none in the request, the run goes on | G | - | records made by the rig, edited in one member |
| T19 | S6: list 500 / time-out / body 500 / tree not current: no claim, no request, slot still due; next pass runs; after the grace `missed` | G | - | nodeRunnerRun.test.ts |
| T20 | S9: list 403 with the runner code: runs as today, tree proof not asked | G | - | nodeRunnerRun.test.ts |
| T21 | Question 1: saved turns fit, with 5 waiting replies too long: the oldest are left out, the newest stay, the run goes on; saved turns alone too long: skipped as today | G | - | nodeRunnerRun.test.ts |
| T22 | Question 2: saved usage under the limit, with waiting usage at it: skipped `conversation-cap`, no claim | R | 160e51bcb, same omission as T14: the run goes ahead | nodeRunnerRun.test.ts |
| T23 | Continuation: a reply that landed while the question waited is in the continuation's request; list not readable: entry not claimed, later pass goes on | R | 160e51bcb, same omission: reply missing | nodeRunnerPauseRig |
| T24 | More than 1 MiB of waiting text: newest kept, oldest left out; the newest alone over 1 MiB is used | G | - | waitingReplies.test.ts |
| T25 | `withCurrentTree` on a no-commit page over the real Node server: not current right after another page's commit, current after the fast-forward | D | - | ffLoopNode.test.ts pattern |
| T26 | localeParity; scheduleModuleGraph (no new static import into the restore step) | G | - | existing |

By hand on a real server with a production build, a fake local model and invented data (as in Agents/stages/2602/MANUAL.md):
- M1 No page open, three slots in one conversation: requests 2 and 3 hold the earlier replies; then open a page: three replies, once each, with their steps.
- M2 Two pages open plus the runner, a slot every few minutes: no "changed elsewhere" question, no double turn, no double text in a request.
- M3 Keyboard and screen reader names of the closed line (Tab, Enter, Space); phone width.
- M4 Server stopped at the slot time and started 3 minutes later: the slot then runs once.

## Mutants to kill

| Mutant | Test that must fail |
|---|---|
| The live `summary` (argument text) is stored instead of `redacted` | T1 |
| Steps are cut after exceptions or server rows | T5 |
| Steps are counted inside `fitMembers` (a call can no longer wait) | T6 |
| `landingHeader` leaves `steps` in the blob while it fits | T5 |
| The asked call is also added to the other steps | T2 |
| A continuation drops the entry's steps | T2 |
| The reader copies the row instead of rebuilding it | T7 |
| A bad `steps` member holds the record | T7 |
| `fitTurnSteps` is left out | T8 |
| `asked` is set also when there are no other steps | T9 |
| The saved line also shows on the last turn while the live list is there | T11 |
| `pausedStepsOf` returns all steps when some are marked | T12 |
| DELETE also takes `checkAuth` | T13 |
| The tree proof runs before the list | T16 (a), (b) |
| The merge does not skip ids already saved | T16 (d), (e) |
| Order by key instead of slot time | T15 |
| The stamp check, the conversation check or the needs check is left out (3 mutants) | T18 |
| A failed list counts as "none" | T19 |
| 403 counts as "no clear answer" (the run would never start) | T20 |
| The newest replies are left out first | T21 |
| Waiting usage is not added | T22 |
| `continueRun` ignores `ctx.waiting` | T23 |

## Risks and trade-offs

- Every Node run now needs a proof that its tree is current. In normal use that is one small read. If pages save without pause, a slot can start some passes later; it stays inside the 15 minutes or reads `missed`.
- Longer requests cost more tokens. This follows from MC-16980.
- A run with very many small waiting replies makes up to about 260 small reads. They share the limit of 600 per minute per address; the transport already repeats after a 429.

Known limitations (one line each):
- A page of today's main and a page of this build that import the same record at the same moment write different turns, and one of them asks which to keep.
- A turn that was imported and then deleted by hand during a run can still be in that one request.
- With more than about 1 MiB of waiting text, or a very slow server, the oldest replies are not in the request.
- With more than about 60 long file paths, or a full record, the last steps are only counted.
- Calls refused in the same round after a question are not listed.
- A stored step says "refused" without the reason, as in chats.
- The side-chat panel does not show the line; the same conversation does in the Utility screen.
- Android runs keep today's behaviour. After 256 waiting replies runs are still skipped (MC-16980).

## Premises

| Premise | Status |
|---|---|
| Runner key gets 403 on the three outbox routes; pause reads take both keys | REOPENED (server.cjs:2675, :2785-2791, :2815-2818) |
| Page commits before it removes a record | REOPENED (scheduleIntake.ts, `importOccurrence`) |
| `withCurrentTree` proves the tree against a fresh commit key and works on a no-commit page | REOPENED (saveLoop.ts:840-880; saveLoopRunner.test.ts); over a real Node server INFERRED, T25 checks it |
| The fast-forward waits as a whole for a busy conversation, so the held manifest never runs ahead of the turns | REOPENED (comment and seam in fastForward/prepare.ts), not executed |
| `onStep` is called once per call, after the decision or the result | REOPENED (toolLoop.ts:392, toolAuthorize.ts) |
| Unknown blob members are ignored by server and page since 0.1.4 | REOPENED (0.1.4 = e091226bd, 0.1.5 = 038304591; the tag `v0.1.4` is an old upstream tag) |
| Reply text is cut before steps in a full turn | REOPENED (conversationModel.ts:490-557) |
| `.bin` leaves Utility conversations out, `.rtb` carries them, records are in neither | REOPENED (backuplocal.ts:407, settingsFields.ts:229, readme.md) |
| Three `promptMessages` uses; `schedLast` true on Node | REOPENED |
| Why a runner that writes the save was rejected | INHERITED FROM SIZING |
| A production page behaves as the test rigs do | INFERRED; M1 to M4 |

## Open items

**Question 1. The waiting replies make the request too long for the model. What should the run do?**
- Recommended: leave out the oldest waiting replies until it fits, and run. The runner cannot shorten a conversation, so with "skip" the schedule would stand still until a page opens. Today such a run goes ahead.
- Other: skip the run ("prompt too long"). Then no run ever works with a gap in the middle.
- Proposed entry: Kind: product ruling. Affects step 7 and T21 only.

**Question 2. Should the tokens of waiting replies count toward the conversation's token limit (500,000 unless changed)?**
- Recommended: yes. The limit is there so that a conversation does not go on spending without you. Today the server cannot see what the waiting replies used, so runs go on past the limit while no page is open. With "yes", a schedule can stop earlier while you are away; after you open the page and raise the limit it goes on.
- Other: no. Runs go on as today; the limit takes effect only once a page has opened. The daily token limit of scheduled runs applies either way.
- Proposed entry: Kind: product ruling. Affects `fullReason` and T22 only.

Not a question, but for Gate 1 to confirm: "wait" when the server gives no clear answer (B7). It follows today's rule for `restoreGen`.

No location survey is needed. Artifacts: this file only.
