STATUS: PLAN READY

# Plan r2: #2611 (tool steps on scheduled replies) + #2570 (the next run reads waiting replies)

Base for every "pre-fix" statement: application code of main 160e51bcb (worktree commit 9b978646d). Paths: SC = `src/ts/process/utility/schedules`, CV = `src/ts/process/utility/conversations`. READ = seen in source by me (r1 or r2); INFERRED = concluded, not executed. No test, build or server was run.

## What changed against r1

| Where | Change | Why |
|---|---|---|
| B5 | The oldest waiting replies are left out until it fits. The trimming moved from before the claim to just before the request | MC-16983; r1 left the race with an import and the longer text of a continuation open |
| B6 | Waiting tokens count. Exact set and moment written down, also for replies whose text is not read or not sent | MC-16984, brief 4a and 4b |
| B8 (new) | A reason for `conversation-cap` and `prompt-too-long` in the toast **and** in the Settings row; list of all places | MC-16985 |
| A2, A5, A7 | A count without steps is stored and shown; the count itself also gives way to the text | brief 4c, GRILL |
| A7 | "Other tool steps (n)" on a reply that asked first; "Steps not kept: n" | GRILL 4, derived lines |
| I6, T15 | Hold only while every waiting reply fits | GRILL: r1 was false there |
| r1 question 1 | Its reason against "skip" was false: opening a page shortens nothing. After the import runs are skipped as too long until someone sends a message there or presses Compact now, as today. Stated under Risks | GRILL 1 |
| Scope, tests | Side chat and quick chat: never. T5, T7, T8, T12, T15, T16, T18, T21, T22 changed; T27 to T31 and M5 new; new mutants in bold | MC-16986, above |

## Summary

- Part A: the run collects the same stored step a chat stores. The record's blob gets an optional member `steps` (at most 12 KiB, first thing to give way, no `needs` token). The page rebuilds each step and stores it on the imported turn.
- A closed line "Tool steps (5)" shows stored steps under every saved reply on the main chat screen. The live list with Undo stays as it is.
- Part B: the runner key may list and read outbox records, still not remove them. Before a run the runner reads the waiting replies of that conversation, proves its copy of the save is current, and adds the missing ones to the request. It writes nothing.
- The tokens of all waiting replies count toward the conversation's token cap. If they make the request too long, the oldest are left out of that request.
- Without a clear answer from the server the run waits for the next pass, up to the existing 15 minutes.
- A run skipped for length or for the token cap says why. No open product question.

## Requirements and scope

In: MC-16980 to MC-16986 (product rulings), within MC-14630/MC-14823 (the runner never writes the save), MC-14632, MC-14950, MC-15121, MC-16910 to MC-16918, MC-350.
Out: Android's native host (no Node runner there), the cap of 256, tool output in steps, Undo from saved steps, when replies enter the chat, side chat and quick chat (MC-16986, for good), the hint about a gap (MC-16983 rejects it), reasons for the other skips in Settings.

## Approach and stages

### Part A: steps

**A1 Producer.** `unattendedLoopFor` (SC/unattendedRun.ts:114) sets no `onStep` today; `reportToolStep` (toolLoop.ts:392) is its only caller and calls it once per call, after the call ended or was refused (READ). The loop gets `onStep = step => collect(storedStep(step))`. `storedStep` (CV/conversationStore.ts:275) is what chats use: name, redacted text (the path of a file tool, else empty), outcome, `via`. So MC-16981 holds by construction. The first 100 are kept (`STEPS_MAX`), the rest counted.
- `RunLoop` (SC/scheduledRun.ts:171) gets `steps?: () => { rows: Step[], omitted: number }`; `RunContext` keeps it beside `report`. The collector knows nothing of the outbox.
- One loop serves all attempts, and a run that dispatched a call is not retried (READ), so steps add up like `report`.
- A sub-task has its own `onStep` (subRun.ts:53): only the `delegate_task` step is listed, as in chats.
- `storedStep` comes through the existing dynamic-import block, never a static import.
- **Handoff for #2603 stage A (#3045):** the collector sits in the loop, so the desktop gets it with `loopFor`; stage A only has to pass `ctx.steps()` through `fitTurnSteps` onto the assistant turn that `produce` gives to `settleAssistantTurn`.

**A2 Record member.** Last in `blob`: `steps: { rows: [{ name, summary, outcome, via? }], omitted?: n }`. Absent when the run made no call, so such a record stays byte for byte as today.
- New pure file SC/schedSteps.ts, `withSteps(headerLine, steps)`: takes the line as today's code fitted it (`fitExternalHeader` / `fitHeader`), adds `steps`, and removes steps from the end (counted in `omitted`) until the member is at most 12 KiB and the line at most `HEADER_LINE_BYTES` (32 KiB).
- **When not one step fits, the count alone is sent** (`{ rows: [], omitted: n }`, about 40 bytes). Only when even that does not fit is the original line sent; that reply then shows no line (known limitation).
- Drop order: steps first. Exceptions, server rows, asked calls and the reply are never cut for them.
- No `needs` token. An unknown blob member is ignored by the server (`parseAppend`) and by every `readBlob` since 0.1.4 (READ). A token would make older pages hold the reply.
- `deliverNode` (scheduledRun.ts:1967) wraps its header line. Exception reports carry no steps (they make no turn).

**A3 Paused runs.** The entry is built inside the approve call (`build`, scheduledRun.ts:570), before the asked call is reported (READ), so the steps taken there never contain it.
- `buildPauseEntry` stores the steps as `entry.blob.steps` after `fitMembers` has decided. They are cut from the end, down to the count alone or nothing, until the member is at most 12 KiB and blob + tools + external together at most 23 KiB. So they never make a call unable to wait: the server limits that group to 28 KiB (schedulePauses.cjs:45, :502, READ), and 23 KiB leaves the 8 KiB for `call` and `earlier` inside the 32 KiB line.
- `landingHeader` (SC/pausedCall.ts) takes `steps` out of the blob, fits as today, then applies `withSteps`.
- A continuation has a new loop. `land()` in `continueRun` and a further question both use "steps of the entry + steps of this part"; `Further` gets a `steps` field.
- If the server refuses to store the question and the run goes on, the refused call is an ordinary step.

**A4 Reader.** `readStepsMember(value)` in SC/schedSteps.ts, in the manner of `readExternalMember`. It rebuilds each row from its four fields only: strings, control characters removed, `escapeBidiControls`, cut to `STEP_NAME_MAX` / `STEP_SUMMARY_MAX`; outcome one of ran, denied, refused, error, stopped; `via` one of dialog, grant, run, server, auto, auto-create, else left out. A bad row is left out and counted. `omitted`: whole number of at least 0. Rows over 100 are counted. Anything else means "no steps". It never holds or costs the reply.

**A5 Import.** `readBlob` keeps `steps` opaque; `importOccurrence` builds the turn:
- Ordinary record: `steps` = the rows when there are any, `stepsOmitted` when above 0 (also without `steps`).
- Paused record: asked calls first (as today), then the others, at most 100 in total. When there are other steps or a count, each asked one gets `asked: true`. With neither, nothing is marked and the turn is byte for byte today's. `cutStep` keeps extra members (conversationModel.ts:473, READ).
- The text wins: `boundAssistantTurn` cuts the text before it drops steps (READ, :540-558). So `fitTurnSteps(turn, turnBytesLimit)` runs first, where `productionIntakeSeams().importPair` passes the limit: it drops unmarked steps from the end into the count, and last the count itself, until the turn fits. The runner fills a long reply up to that same limit, so the few bytes of the count matter.
- The result depends only on the record and the saved limits, so two pages of this build write the same turn (MC-15121).

**A6 Paused display.** `pausedStepsOf` (PausedCallStep.svelte) returns the steps marked `asked`, or all when none is marked (turns stored by today's main). The new line covers the rest; it shows nothing on a paused turn without marks.

**A7 Display.** New `src/lib/Utility/SavedToolSteps.svelte` in UtilityScreen after `PausedCallStep`, under the existing condition (assistant turn, not streaming, saved, has an id), so failed and stopped replies are included. It reads the stored turn like `PausedCallStep`, with `refreshKey`.
- It shows when unmarked steps + `stepsOmitted` is above 0, so also for a count without steps.
- Closed native `<details>` with `<summary class="min-h-11 cursor-pointer content-center text-textcolor2">`, the pattern of InstructionSources.svelte. No ARIA of its own, no live region.
- Summary: `Tool steps (n)`; on a turn with marked calls `Other tool steps (n)`. n = listed + not kept.
- Inside a `<ul>`: name and path in `<bdi>` as text only, the outcome word, the `via` word (`utility.steps.outcome`, `.via`). A count above 0 adds one line "Steps not kept: n". An outcome this build does not know shows the name without a word.
- While the live list is not empty (`getUtilitySteps().length > 0`), the line is hidden for the last turn only. It appears after the next send, on New and on reopening.
- Saved steps hold no Undo reference and show no button. `ToolStepList` and `ScheduledReplyUndo` stay as they are. A paused reply without text shows its asked calls and, if there is more, the closed line.

### Part B: the next run reads the waiting replies

**B1 Server.** `GET /api/schedule/outbox` and `GET /api/schedule/outbox/:key/body` change from `checkViewerKey` to `checkAuth` (server.cjs:2785, :2788), as the two `GET /api/schedule/pauses` routes already are (:2815, :2818). `DELETE` stays viewer only (:2791).
New right of the key: list and read every outbox record, also dropped ones. It wrote them itself and already reads the whole save. Both routes only read.

**B2 Which records count.** New SC/waitingReplies.ts, loaded on demand. All must hold: class `deliver`; kind `reply`; every `needs` token known; `readBlob` reads it; same `conversationId`; its schedule id is still a run item; its stamp equals the runner's baseline stamp; `readRule` is the node-text rule; for a paused record `runStepsOf` accepts it (it only asks whether there is text, which `bodyBytes` in the header says).
- Left out: exception reports (never a turn), unknown needs, another stamp, unreadable records, a body that is no valid UTF-8. A page would hold or drop them too. They never stop a run.
- A paused record with text gives both turns. Without text it gives the schedule's message only, since `promptTurnsAfter` drops empty turns: what the next run sees after an import.
- One pair per occurrence; if there were two reply records, the first by key. Order: by `slotAt`, stable over key order, as the intake imports.
- The turns are built by one function shared with the import (`scheduledPairOf(key, blob, text, at)`, exported from scheduleIntake.ts with `readBlob`, `runStepsOf` and the needs check).
- Result: `WaitingReply = { key, slotAt, usage, pair | null }`. `usage` comes from the header. `pair` is null when the text was not read because of the read limits (B6).

**B3 Neither twice nor missing.** A page commits an import first and removes the record afterwards (READ, `saveAndWait` before `consumeAll`). So the runner does, in this order:
1. read the whole list (class `deliver`, pages of 64);
2. read the bodies; a 404 means "imported meanwhile": the record leaves the set completely, usage included;
3. prove its tree current with `withCurrentTree` (saveLoop.ts:758). Up to 3 tries, 2 s apart.
Whatever is gone in step 1 or 2 was committed before, so it is in the tree proven in step 3. What is still there is in the list.

**One rule for every later use:** a waiting reply is "already saved" when either of its turn ids is in the conversation object at hand (the test `importScheduledPair` uses). Request and token count both apply it, each time, to `getSavedConversation` **read again after step 3**, never to the `item.saved` read before.

**B4 Where it runs.** One read per run part, before the claim, kept in `RunContext.waiting`, reused by retries.
- Due slot: in `handleDue`, after `staticReason`, the plugin check, the grace check, `waitReason` and `nodePreClaimSkip`, before `restoreGen()`. A restore after the read makes the generation old, and the server refuses the record as today.
- Continuation: in `stepWaiting` and `stepDenied`, beside `outboxFull()`, before `underClaim`. No clear answer means "a later pass".
- `NodeRunnerSeams` gets `waitingReplies?(conversationId): Promise<WaitingReply[] | null>`; null = no clear answer, a missing member = none. `bootNodeRunner` wires it from the transport, the stamp, `runIdsOf` and `withCurrentTree`.

**B5 The request.** Uses of `promptMessages` (scheduledRun.ts):

| Use | Change |
|---|---|
| `staticReason` (:1356): too long with the saved turns alone | none: still skipped `prompt-too-long` |
| `nodePreClaimSkip` (:1408): looks only for `${NAME}` in address, headers, key | none |
| `attemptOnce` (:1784): the real request | `saved` becomes `withWaiting(saved, sent)` |

- `withWaiting(saved, waiting)` returns `{...saved, turns: [...saved.turns, ...pairs not already saved]}`; `promptMessages` does not change.
- **Trimming (MC-16983).** `fitWaiting` runs once in `produce`, before the first attempt, with this part's own text (`part.userText`, so a continuation's note is included). It answers `sent`: the newest waiting pairs with which the request stays under the 80 % limit (`shouldAutoCompact`, same estimate and window). First all, then a binary search over how many of the oldest to leave out (at most 9 estimates). A pair goes as a whole. Retries reuse `sent`. An unknown window trims nothing; an estimate that throws counts as "fits". With no waiting pair it does nothing and awaits nothing (I5).
- At this point the run already holds the conversation, and the fast-forward waits for a busy one (READ, conversationMerge.ts `host.busy`), so no import can change the saved turns between trimming and the last attempt.
- Compaction: no change; `through` names a saved turn and waiting turns come after all of them. `schedLast`: no change, true on Node.

**B6 The token cap (MC-16984) and the sets.**

| Set | Contents | Used by |
|---|---|---|
| W | every record of B2, minus 404, 409 and invalid text | - |
| Token count | all of W not already saved, also with `pair: null`, also those trimming leaves out | `fullReason` |
| Request | W with a pair, not already saved, minus the oldest that `fitWaiting` leaves out | `attemptOnce` |

So trimming a reply never lowers the count: its tokens were spent, and the import will add them.
- `fullReason(saved, waiting)` compares `usedTokens(readUsage(saved.record.usage))` plus, for each reply not already saved in this same `saved`, `usedTokens` of its usage added by `addUsage` as the import does (null usage = 0).
- Checked (a) right after the read, before `restoreGen()`: recorded as `skipped: conversation-cap`, no claim; (b) in the synchronous stretch after the claim; (c) in `blocked()` of a continuation.
- **Never twice, never missed:** the import writes the two turns and the usage in one synchronous step (READ, `importPair` then `addUsage` in the stretch of `importOccurrence`), so one commit carries both, and the fast-forward takes the conversation whole. For any `saved` object a reply is therefore either in it with ids and usage, or in neither. The count reads ids and usage from the same object, without an await between. An import before the read, between read and claim, or during the claim only moves the reply from one side of the sum to the other. An `exists` import adds no usage, and the id test agrees with that.
- The size limit of the conversation does not count waiting replies; the import checks only the page guard, not this limit (READ).
- Read limits: bodies newest first until about 1 MiB of text (the newest is always read) or 45 s of body reading. Older ones keep `pair: null`: counted, not sent.

**B7 No clear answer: wait.** List not readable, a body read that fails other than by 404/409, or a tree not proven current: nothing is claimed, `handleDue` returns false, the slot stays due. The next pass is within a minute; after 15 minutes it reads `missed`, as for `restoreGen() === null` today. Reason: the run needs the same server a moment later to store its reply. A 409 on one body leaves out only that record.
**Older server** (403 `schedule-runner-refused` on the list): counts as "no waiting replies", without the tree proof; the run goes on as today. The runner page comes from the same server, so this happens only around an update.

**B8 Why a run was skipped (MC-16985).** Every place that shows a skipped run (searched: `outcomeHeadline*`, `lastLine`, `lastRunLine`, `onScheduleRunEvent`, `'skipped'` in SC, src/lib and the Kotlin sources):

| Place | Hosts | Today | Change |
|---|---|---|---|
| Toast, 1 or 2 outcomes (`runNotices.ts` through `outcomeHeadlineFor`) | desktop, Android, Node page; one listener in App.svelte | "Scheduled run skipped", name below | two new cases with their own headline |
| The same toast, 3 or more outcomes | same | "N scheduled runs didn't complete" | none: a count of mixed outcomes |
| Settings, line "Last: skipped ..." | same | no reason | one line below with reason and remedy |
| Kept notices of a Node server (`scheduleNotices.ts`, `scheduleNoticeViewer.ts`) | Node | store `reason`, end in the toast | none |
| Android system notification (`SchedNotifier.kt`) | Android | replies only, never a skip | none |
| Toasts of a refused preparation (`PREPARE_GROUP`); held notices (changed files, servers) | Android; all | not a skip; failed runs only | none |

- The Settings line is needed: after a few days away a daily schedule has 3 or more skips, and the toast then shows only a count. That is the normal case of MC-16984.
- Both reasons are written by the page's own runner on every host (READ: `staticReason`, `runClaimed`; no Kotlin code writes them, a phone records them at the next start), so the texts name no server and no device.
- `runCopy.ts`: two cases in `outcomeHeadlineFor`; new `lastReasonText(entry): string | null`, only for `skipped` with these two reasons. ScheduledRunsSection.svelte shows it under `scheduled-run-last`. A slot done by hand has state `done`, so it shows none.
- `RUN_NOW_SKIP_REASONS` unchanged: Run now stays for `prompt-too-long`, not for `conversation-cap`. A run that asked first and then meets the cap is no skip; its reply keeps "The run then ended without a reply."

### Coder steps, in order

| # | Step | Files | Needs |
|---|---|---|---|
| 1 | Server reads for both keys, readme sentence, route test row | server/node/server.cjs, server/node/readme.md, src/ts/storage/tests/nodeScheduleOutboxRoutes.test.ts | - |
| 2 | `withSteps`, entry cut, `readStepsMember`, `fitTurnSteps`; unit tests | SC/schedSteps.ts (new), its test | - |
| 3 | Producer, records, pause entry, continuation; rig chains `onStep` | SC/unattendedRun.ts, SC/scheduledRun.ts, SC/pausedCall.ts, SC/tests/nodeRunnerPauseRig.ts | 2 |
| 4 | Import and exports for part B | SC/scheduleIntake.ts | 2 |
| 5 | Step display; skip reasons in toast and Settings; 7 English strings | SavedToolSteps.svelte (new), PausedCallStep.svelte, UtilityScreen.svelte, SC/runCopy.ts, src/lib/Setting/Pages/ScheduledRunsSection.svelte, src/lang/en.ts | - |
| 6 | Reader of waiting replies, `withWaiting`, `waitingTokens`, `fitWaiting`; unit tests | SC/waitingReplies.ts (new), its test | 4 |
| 7 | Wiring, waiting, trimming, token cap | SC/scheduledRun.ts, SC/scheduledRunBoot.ts, rig | 1, 3, 6 |
| 8 | 7 locales (translator), localeParity | src/lang/*.ts | 5 |
| 9 | Hand rows M1 to M5 on a real server | stage notes | all |

Steps 1, 2 and 5 are independent. 3 and 7 share scheduledRun.ts: one after the other. In step 3 the rig line `rest.toolLoop.onStep = ...` (nodeRunnerPauseRig.ts) must also call the earlier hook, otherwise the collector is silently replaced.

## Expected files

Those of the table, their tests and one record fixture. Not touched: scheduleOutbox.cjs, schedulePauses.cjs, saveLoop.ts, conversationModel.ts, conversationStore.ts, ToolStepList.svelte, runNotices.ts, scheduleLedger.ts, Kotlin.

New English strings:

| Key | Text |
|---|---|
| `utility.steps.savedHeading(count)` | `Tool steps (${count})` |
| `utility.steps.savedOtherHeading(count)` | `Other tool steps (${count})` |
| `utility.steps.savedOmitted(count)` | `Steps not kept: ${count}` |
| `scheduledRuns.outcomeSkippedCap` | `Scheduled run skipped: the conversation reached its token cap` |
| `scheduledRuns.outcomeSkippedTooLong` | `Scheduled run skipped: the conversation is too long` |
| `scheduledRuns.lastReasonCap` | `The conversation reached its token cap. Raise the cap to continue.` |
| `scheduledRuns.lastReasonTooLong` | `The conversation is too long for a scheduled run. Open it and choose "Compact now".` |

"Token cap" and "Compact now" are the labels on the main chat screen (`utility.capLabel`, `utility.compactNow`); each locale uses its own label. "For a scheduled run" is exact: the limit is 80 % of the model's window, where an ordinary send compacts instead.
No existing English string becomes false (READ). server/node/readme.md, paragraph on `__schedule-outbox/`: one sentence that the runner's key can read but not remove these records. The title of test "T3-18. the runner key is refused on list, body and consume" changes.

## Invariants and compatibility

- I1 The runner writes nothing to the save and removes no record.
- I2 A reply is never held, cut, refused or lost because of its steps or their count.
- I3 A stored step holds name, outcome, `via` and, for file tools, the path. No output, no other input.
- I4 A run without tool calls sends the same record bytes as today.
- I5 With no waiting reply, the request is the same as today.
- I6 **While all waiting replies fit and were read**, the request built from the records equals the one after a page has imported them (same model, saved turns and time). When some were left out it does not hold: after the import all are saved turns, and the next run is skipped `prompt-too-long`.
- I7 Showing stored steps writes nothing. I8 For any state of the save, each waiting reply's tokens are in the sum of B6 exactly once.

| Data | Read by | Result |
|---|---|---|
| New record (with `steps`) | page and server of 0.1.4, 0.1.5, today's main | stored and listed unchanged; reply imported, no steps |
| New pause entry | today's main | the asked call is answered as usual; the 23 KiB cut keeps the landing record inside the line |
| Old record | new page | as today, no steps; it counts as a waiting reply for the runner |
| Old pause entry | new runner | as today; only steps made after the update are listed |
| New runner, older server | - | list answers 403: runs as today, without waiting replies |
| New turn (`steps`, `asked`, count without steps) | 0.1.3 to 0.1.5 | read and kept without loss, not shown |
| New paused turn | today's main (in no release) | all steps show with the words of an asked call; display only |
| Old turn with `steps` (0.1.3 on) | new page | shown under the closed line (MC-16982) |
| Ledger entry with these skip reasons, of any age | new page | reason shown; the stored values do not change, older builds show "skipped" |
| `.rtb` / `.bin` | - | `.rtb` carries the turns with steps, waiting records stay out; `.bin` leaves Utility conversations out; as today |

Changed contracts for Gate 2: the runner key's read right (security boundary) and the stored turn's steps from a record (persisted read/write). Failure scenarios: the runner key can remove a record; a record's steps cut or hold a reply.

## Acceptance scenarios

- S1 A scheduled run that used tools: after a page opened, the reply has the closed line with every call, in order.
- S2 A paused run that read files, asked, went on and used more tools: asked calls once with their own words, all others once under "Other tool steps (n)".
- S3 An older chat reply with stored steps shows them after reopening. A live run shows its list once. Side chat and quick chat show none.
- S4 Two runs in one conversation while no page is open: the second request holds the first schedule message and reply, before its own message.
- S5 A page imports the first reply before, during or after the second run's read: it is in the request exactly once and its tokens count exactly once.
- S6 Server without a clear answer: no claim, the slot runs in a later pass; after 15 minutes `missed`.
- S7 Very long tool lists, a small turn limit or a bad `steps` member: the reply text arrives whole.
- S8 Restore, deleted schedule, foreign conversation, unknown needs: such replies are not in the request, and the run still goes on.
- S9 Older server, older records: as in the table.
- S10 Waiting replies too long for the model: the run goes ahead with the newest ones; nothing is lost, all are imported later.
- S11 Token cap reached through waiting replies: no request; toast or Settings says why; after opening the page and raising the cap the next slot runs.

## Required tests

All reproducers are **DESIGNED, NOT DEMONSTRATED**: run them on 160e51bcb first. "Real server" = the `server.cjs` child process of nodeRunnerPauseRig.ts / nodeServerFixture. R reproducer, G compatibility guard (may pass before and after) or guard of new code, D diagnostic. "Omission" = 160e51bcb with the rig's `waitingReplies` member left out.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture / file |
|---|---|---|---|---|
| T1 | S1: 2 file calls and 1 refused call; real server; real intake; the turn's `steps` have name, path, outcome in order and nothing else | R | 160e51bcb: `turn.steps` is undefined | nodeRunnerPauseRig, `importRecords` |
| T2 | S2: read, ask, allow, read again, second question, deny, reply: asked marked once each, others once | R | 160e51bcb: only the asked steps are there | nodeRunnerPauseRig |
| T3 | The call cannot be stored / the run is stopped / a sub-task ran: no double, only `delegate_task` for the sub-task | G | - | nodeRunnerPauseRig |
| T4 | A run without tools: header line equals the one captured from today's main | G | - | captured line |
| T5 | `withSteps`: 12 KiB and 32 KiB limits, drop from the end, count kept, **no step fits: count alone; no room for the count: original line**; `tools`, `external`, `call`, `earlier` unchanged | G | - | headers from `replyLine` / `landingHeader`, not hand-written |
| T6 | The largest entry that can wait today still waits with 100 long steps; the real server stores it and its landing record | G | - | `buildPauseEntry` + real server |
| T7 | `readStepsMember`: control and bidi characters, too long, unknown outcome and via, extra members (`args`, `output`), not an array, 101 rows, rows empty with a count | G | - | edited copy of a record made by T1 |
| T8 | S7: turn limit 16 KiB, a reply bounded by the runner to that limit, 60 steps: text identical to the import of the same record without `steps`, same `truncated` | G | - | nodeIntake.test.ts host |
| T9 | A record and a landing record of today's main import as before; the paused turn shows its asked call in today's words and no closed line | G | - | new fixture captured from 160e51bcb with the rig, pause016Entry/Record.json |
| T10 | S3: UtilityScreen with a reopened chat holding `steps` and `stepsOmitted`: one closed `details`, right count, opens, names and paths as text | R | 160e51bcb: no step text on the screen | UtilityScreen test, jsdom |
| T11 | Live list not empty: no saved line on the last turn, but on earlier ones; after the next send it appears; Undo of the live list still there | G | - | UtilityScreen test |
| T12 | Failed/stopped turn, unknown outcome, markup in a path stays text; paused turn with marks reads "Other tool steps (n)" without the asked ones, without marks no line | G | - | SavedToolSteps + PausedCallStep tests |
| T13 | Routes: runner key gets 200 on list and body; DELETE still 403 `schedule-runner-refused` and the record stays; no key 401 | R | 160e51bcb: list answers 403 | real server, nodeScheduleOutboxRoutes.test.ts |
| T14 | S4: two slots, no import between: request 2 = saved turns, message 1, reply 1, message 2; save untouched; no DELETE sent | R | omission: request 2 has no reply 1 | nodeRunnerPauseRig, real server |
| T15 | I6, replies that all fit: request from records equals the request after `importRecords`; slots out of order; one paused record without text | G | - | nodeRunnerPauseRig |
| T16 | S5: import and removal placed (a) before the list, (b) between list and body, (c) between body and proof, (d) between proof and claim, (e) during the claim: the reply is in the request once **and its tokens are in the sum once** in every case | G | - | waitingReplies.test.ts, scripted transport and tree |
| T17 | S5 on a real server: page A imports with the real intake while the runner reads (held body request), page C too: one pair in the save, one in the request | G | - | nodeRunnerPauseRig `hold`, two intake hosts |
| T18 | S8: other conversation, other stamp, schedule gone, unknown need, exception report, dropped, unreadable, invalid UTF-8: neither in the request nor in the token count | G | - | records made by the rig, edited in one member |
| T19 | S6: list 500 / time-out / body 500 / tree not current: no claim, no request, slot still due; next pass runs; after the grace `missed` | G | - | nodeRunnerRun.test.ts |
| T20 | S9: list 403 with the runner code: runs as today, tree proof not asked | G | - | nodeRunnerRun.test.ts |
| T21 | S10: 5 waiting replies too long together: the newest stay, no hint in the request, records stay on the server; saved turns alone too long: skipped before any list read | G | - | nodeRunnerRun.test.ts |
| T22 | S11: saved usage under the cap, with waiting usage at it: skipped `conversation-cap`, no claim | R | omission: the run goes ahead | nodeRunnerRun.test.ts |
| T23 | Continuation: a reply that landed while the question waited is in its request; list not readable: entry not claimed, later pass goes on | R | omission: reply missing | nodeRunnerPauseRig |
| T24 | More than 1 MiB of waiting text: newest kept, oldest not sent; the newest alone over 1 MiB is used | G | - | waitingReplies.test.ts |
| T25 | `withCurrentTree` on a no-commit page over the real Node server: not current right after another page's commit, current after the fast-forward | D | - | ffLoopNode.test.ts pattern |
| T26 | localeParity; scheduleModuleGraph (no new static import into the restore step) | G | - | existing |
| T27 | Token count with replies that are not sent: one left out by trimming, one with unread text: both count | G | - | waitingReplies.test.ts, nodeRunnerRun.test.ts |
| T28 | A page imports the reply that reaches the cap: (a) body answers 404, `item.saved` was read before: skipped; (b) during the claim: the stretch skips, usage counted once; (c) with usage just under the cap when counted once: the run goes ahead | G | - | nodeRunnerRun.test.ts, claim hook as in scheduledRunRemediation.test.ts "usage that lands between the claim and the stretch" |
| T29 | A continuation whose own note makes the request too long: the oldest waiting reply is left out | G | - | nodeRunnerPauseRig, small window |
| T30 | Toast for `skipped` + each reason: not `outcomeSkipped`, contains "token cap" / "too long"; `missed` with the same reason keeps its headline | R | 160e51bcb: both read "Scheduled run skipped" | runCopy.test.ts, runNotices.test.ts |
| T31 | Settings row with a skipped last entry of each reason shows the reason line (English one contains `utility.compactNow` / "token cap"); other reasons, `done` by hand and `failed` show none | R | 160e51bcb: the row has only "Last: skipped ..." | ScheduledRunsSection.svelte.test.ts |

By hand on a real server with a production build, a fake local model and invented data (as in Agents/stages/2602/MANUAL.md):
- M1 No page open, three slots in one conversation: requests 2 and 3 hold the earlier replies; then open a page: three replies, once each, with their steps.
- M2 Two pages open plus the runner, a slot every few minutes: no "changed elsewhere" question, no double turn, no double text in a request.
- M3 Keyboard and screen reader names of the closed line; phone width, also of the new Settings line.
- M4 Server stopped at the slot time and started 3 minutes later: the slot then runs once.
- M5 A low token cap, three slots skipped with no page open: open the page, Settings gives the reason, raise the cap, the next slot runs.

## Mutants to kill

| Mutant | Test that must fail |
|---|---|
| The live `summary` (argument text) is stored instead of `redacted` | T1 |
| Steps are cut after exceptions or server rows; `landingHeader` leaves `steps` in the blob while it fits (2) | T5 |
| **No step fits: nothing is sent instead of the count** | T5 |
| Steps are counted inside `fitMembers` (a call can no longer wait) | T6 |
| The asked call is also added to the other steps; a continuation drops the entry's steps (2) | T2 |
| The reader copies the row instead of rebuilding it; a bad `steps` member holds the record (2) | T7 |
| `fitTurnSteps` is left out; **it keeps the count when the count does not fit** (2) | T8 |
| `asked` is set also when there is nothing else | T9 |
| The saved line also shows on the last turn while the live list is there | T11 |
| `pausedStepsOf` returns all steps when some are marked; **a paused turn with marks uses the plain heading** (2) | T12 |
| DELETE also takes `checkAuth` | T13 |
| The tree proof runs before the list | T16 (a), (b) |
| The merge does not skip ids already saved | T16 (d), (e) |
| Order by key instead of slot time | T15 |
| The stamp, conversation or needs check is left out (3) | T18 |
| A failed list counts as "none"; 403 counts as "no clear answer", so the run would never start (2) | T19; T20 |
| The newest replies are left out first | T21 |
| Waiting usage is not added | T22 |
| **Only the replies that are sent are counted** | T27 |
| **The count uses the `item.saved` read before the tree proof** | T28 (a) |
| **The stretch checks the saved usage alone** | T28 (b) |
| **Waiting usage is added without the id test** | T28 (c) |
| **Trimming uses `item.text` instead of the part's own text** | T29 |
| `continueRun` ignores `ctx.waiting` | T23 |
| **A new reason has no case in `outcomeHeadlineFor` / `lastReasonText`** (2) | T30, T31 |

## Risks and trade-offs

- Every Node run now needs a proof that its tree is current: normally one small read. If pages save without pause, a slot can start some passes later, inside the 15 minutes, or reads `missed`.
- Longer requests cost more tokens (MC-16980). Schedules can reach the token cap while nobody is there (MC-16984).
- After a page has imported many replies, the conversation can be too long and the next runs are skipped until someone sends a message there or presses Compact now (MC-16983, as today). The Settings line now says so.
- A run with very many small waiting replies makes up to about 260 small reads. They share the limit of 600 per minute per address; the transport already repeats after a 429.

Known limitations (one line each):
- A page of today's main and a page of this build that import the same record at the same moment write different turns; one of them asks which to keep.
- A reply imported and then deleted by hand while the runner reads can still be in that one request and be counted twice for that one run.
- If a page imports many replies between the length check and the claim, that one request can be too long and the run fails (such a race exists today).
- With more than about 1 MiB of waiting text, or a very slow server, the oldest replies are not in the request; their tokens still count.
- With more than about 60 long file paths, or a full record, the last steps are only counted. If neither the record nor the turn has room even for the count, that reply shows no line.
- Calls refused in the same round after a question are not listed; a stored step says "refused" without the reason, as in chats.
- A burst of 3 or more outcomes shows only a count; the reason is in Settings.
- Android runs keep today's behavior. After 256 waiting replies runs are still skipped (MC-16980).

## Premises

| Premise | Status |
|---|---|
| Runner key gets 403 on the three outbox routes; pause reads take both keys | REOPENED (server.cjs:2675, :2785-2791, :2815-2818) |
| The page commits before it removes a record; pair and usage are written in one synchronous step; `exists` adds no usage | REOPENED (scheduleIntake.ts, `importOccurrence`; conversationStore.ts, `importScheduledPair`) |
| `withCurrentTree` proves the tree against a fresh commit key, works on a no-commit page | REOPENED (saveLoop.ts:840-880); over a real Node server INFERRED, T25 checks it |
| The fast-forward waits as a whole for a busy conversation, and a running scheduled run makes it busy | REOPENED (conversationMerge.ts, fastForward/index.ts, `conversationBusyHere`), not executed |
| `onStep` is called once per call, after the decision or the result | REOPENED (toolLoop.ts:392, toolAuthorize.ts) |
| Unknown blob members are ignored by server and page since 0.1.4 | REOPENED in r1 (0.1.4 = e091226bd, 0.1.5 = 038304591) |
| Reply text is cut before steps; a turn may hold `stepsOmitted` without `steps` | REOPENED (conversationModel.ts:490-558) |
| Both skip reasons come only from the page's runner; one toast listener and one Settings row show them | REOPENED (scheduledRun.ts:1314-1360, runNotices.ts, ScheduledRunsSection.svelte:415, search over the Kotlin sources) |
| `.bin` leaves Utility conversations out, `.rtb` carries them, records are in neither | REOPENED in r1 |
| Three `promptMessages` uses; `schedLast` true on Node | REOPENED. Why a runner that writes the save was rejected: INHERITED FROM SIZING |
| A production page behaves as the test rigs do | INFERRED; M1 to M5 |

## Open items

No open product question. For Gate 1 to confirm, both derived and without a ruling of their own:
- "wait" when the server gives no clear answer (B7); it follows today's rule for `restoreGen`.
- the extra line in Settings (B8), read as part of MC-16985 because the toast alone shows a count after a few days away.

No location survey is needed. Artifacts: this file only.
