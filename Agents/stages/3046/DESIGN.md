STATUS: PLAN READY

## Summary
- One PR, about 1125 application lines (locales included), inside the 750 to 1130 target.
- A desktop store for `consent/tool-pauses.json` answers the same calls as the server's (`NodePauseSeams`). Asking, resuming, denying and continuing in `scheduledRun.ts` stay one implementation for both hosts.
- A paused run takes its own message back out of the conversation (MC-14709). Message and reply land together at the end, once, in the server's shape. This needs one new conversation writer, which removes one turn named by an id derived from the run.
- The question is stored first, then the message is taken back. If the app ends in between, the first pass after the next start takes it back.
- The claim is on disk before the file is touched, so a crash never repeats a change. New test T29 proves the order.
- Allow is refused while the folder the question was asked about is not among the assistant's remembered folders (MC-16419). Another folder under the same name does not count.
- Revision 3 answers Gate 1 round 1. The mechanism is the same; the changes are listed under Finding dispositions.
- Nothing was run: every reproducer is DESIGNED, NOT DEMONSTRATED. Base for all of them: d8039ef2d. No open product question.

## Requirements and scope
In scope (product rulings MC-17055, 17053, 17056, 17071, 17072, 17084, 17085, 16410 to 16419, 16780 to 16787, 16910 to 16918, 14702, 14704 to 14709, 14822, MC-350):
- A desktop schedule set to "Pause and ask me" stores the file change it may not make, ends its run, asks, and goes on after Allow or Deny.
- The server's limits and rules apply: 3 questions a run, 8 waiting calls, 1 h to 7 days, one-time use, no answer ends the run.
- Nothing of a paused run stays in the conversation as an unanswered turn (MC-14709).
- The question survives an app restart, or has expired with a line in the conversation.
- Server schedules, Android, and desktop schedules that do not pause are unchanged.

Out of scope: deletes (L50 of #3058), any new limit, an outbox on the desktop, a change to the server's format or routes.

## Approach and stages
S = `src/ts/process/utility/schedules`. One PR, in this order.

### Stage 1: the store
**`S/toolPausesFile.ts`** (small, so a restore can load it): key, decode, encode, one promise chain, restore clear.
- Format `{v:1, items:{<key>: entry}}`. An entry has the server's members except `epoch` and `restoreGen`. It has one more, `pause.folderKey` (stage 4). Unknown members are kept.
- Not UTF-8 JSON, another shape or another `v` is *unreadable*: the bytes stay and every write is refused.
- One entry that does not read is kept, never acted on, and counts toward the 8, as on the server.
- Every step reads fresh bytes and refuses while `scheduleStateSealed()`.

**`S/toolPauses.ts`**: `create`, `list`, `read`, `answer`, `claim`, `proceed`, `again`, `finish`, `remove`, with the rules, limits, status codes and bodies of `server/node/schedulePauses.cjs`. Differences:
- `restoreGen` is always 0 in answers, so `readFullPause` works unchanged.
- Sealed answers 409 `schedule-outbox-stale`, which the shared code already reads as a restore. The one exception is `finish`, which answers 423 (stage 3), because a stale answer makes the runner forget a kept landing.
- An unreadable file answers 409 `pause-unreadable` to `create`. `postPause` reads that as a clear refusal, so the run goes on as `deny` and its blocked-tools report names the refused change. It must not be a 5xx: that is retried and then ends the run "not delivered".
- Every successful write calls one in-process listener.

`isDurableKey` gets the new key. The claim must be on disk before the recorded call is sent.

### Stage 2: the seam (decision 1)
The pause functions use only `baselineStamp`, `outboxFull`, `waitingReplies` and `pauses` of `NodeRunnerSeams`; `restoreGen` is read only in `handleDue`.
- New type `PauseRunnerSeams` with those four members and an optional fifth, `takeBack`. `NodeRunnerSeams` satisfies it structurally, so the server's boot and rigs do not change. The server appends no turn and never sets `takeBack`.
- New optional `ScheduledRunSeams.pagePause: PauseRunnerSeams`. One resolver, `pagePause ?? nodeRunner`, serves `pass`, `retryFinishes` and `approver`.
- On the desktop: `outboxFull` answers false, `waitingReplies` is absent (already read as none), `baselineStamp` is `bootBaselineStamp`.
- `RunPart.deliver` becomes nullable and loses its node argument. Null is the page's own first part, which writes the conversation as today. Not null is every Node part and every continuation.
- `produce` asks `part.deliver !== null` in three places where it now asks for the node: `schedLast`, whether the request adds the schedule's text, and the delivery branch.
- The other `node === undefined` tests stay: `addUsageTo` (desktop usage is counted live, so the landing adds none) and the plugin-model rule.

Changes in `scheduledRun.ts` that the desktop needs and that do nothing on the server:
- **Folders.** `runResume`'s inner `call` closes its loop on every exit once `loopFor` has answered with one: one `try`/`finally` around all that follows, the early return for a loop without the folder tool included. The `finally` reads `executedTool` and `rows` first. `goOn`'s `finally`, `landWithout` and `produce`'s delivery branch close `ctx.loop` too. The last two do it before a landing that may retry for up to 240 s.
- `tellPage` does nothing when `ctx.pausePosted`, as `reportWithoutReply` already does. The landing reports instead.
- A desktop continuation calls `notePageRun`, so Stop in the chat reaches it.
- When a desktop continuation starts, the auto-approve choice in effect is read with `effectiveAutoApprove(<mode>:<conversation id>, assistant)`. That is what the gate's `runAutoApprove` calls: the chat's own choice, else the assistant's, else Ask. With any choice but Ask, `authorityCeiling` is not passed. Otherwise the new-file rule of MC-16910 would still ask, against MC-17071.
- `endStopped` (a run stopped while its question was being stored) ends the run and closes its loop before it lands. The desktop landing waits for a save, and no save may be awaited while a run of that conversation unwinds. An aborted run already counts as not live and `end()` may be called twice, so the server's order does not change.

`hold`/`release` of `nodePauses.ts` move into a helper that both hosts use. `goesOn` is true on the desktop.

### The user turn (decision 2, MC-14709)
**What the user sees.** The message shows while the run works, leaves when the run pauses, and comes back once, with the reply. U = the schedule's message, A = its reply.

| Case | While the question waits | Afterwards |
|---|---|---|
| Nothing came in between, reply | (nothing of the run) | `U "Tidy notes"`, `A "Done." [asked: notes.txt, made]` |
| The user wrote in between | `U2 "What's the weather?"`, `A2 "Sunny."` | `U2`, `A2`, `U "Tidy notes"`, `A "Done." [asked: ...]` |
| No reply | (nothing of the run) | `U "Tidy notes"`, `A "" [asked: notes.txt, "Not changed. The time limit passed first."]` |
| No reply, the user wrote in between | `U2`, `A2` | `U2`, `A2`, then the pair of row 3 |

**Which turn.** For an item that can pause, and only with `pagePause` set, the first part gives its message a derived id instead of a random one: new `pageMessageId(id, slot, slotAt)` = `<attempt-0 key>/u`, beside the existing `pageReplyId` (`<attempt-0 key>/a`). The entry already holds id, slot and slotAt, so it needs no new member, and the message is found again after a restart. The landed pair uses the server's ids (`<pause key>/u` and `/a`), so the two never collide.

**The new writer**, `withdrawScheduledTurn(conversationId, turnId, {id, slot})` in `conversationStore.ts`:
- It removes one turn, and only if the id matches, the role is `user`, its `sched` names this schedule and slot, and the turn right after it is not an assistant turn. Otherwise it assigns nothing and answers `absent`.
- A turn the user wrote never matches: its id is random and it has no `sched`.
- If the compaction point names the removed turn, the point moves to the turn before it, in the same assignment. With no turn before it, the compaction goes, since it covered only this message. Leaving the point would make `readCompaction` drop the summary and send the whole old history again.
- All other turns and record members stay. It asks for a save.

*Why a new one:* no existing writer removes a single turn. `continueCapped` removes the last two and appends a new one, and needs a failed capped reply. The others append, change one record field or card, or delete the whole conversation. The landing needs no new writer: it is `withdrawScheduledTurn` for a leftover, then the existing `importScheduledPair`.

**Other references to the turn's id:**
- *Branch:* Utility conversations have none.
- *`boundLater.afterTurn`:* cannot name it. A run that can pause needs a bound assistant, and a chat is bound only once, before the run.
- *Memory sources:* a missing turn already reads as "no longer a source".
- *Cards, used memory and Undo:* they hang on assistant turns.
- *Edit, delete or retry of a turn by the user:* the app has no such function today. If the turn is gone, `absent` counts as taken back.

**`takeBack(live)`**, the desktop's seam member (in `S/pauseLanding.ts`): answers false, changing nothing, while the state is sealed, a restore runs, saving is parked or stopped, or the conversation is busy. Else it calls the writer and answers true; `absent` is also true. It reloads the open conversation only when a turn was removed.

It is called in three places:
1. **At the pause.** `runClaimed`, after `ctx.pauseWork`, when the cause is `paused`, before the slot is settled. The save is requested, not waited for: the next point repairs a loss.
2. **In every pass.** `resumeWaiting`, for every live entry, right after the listing and before the switch is read. An entry whose message could not be taken back is left out of this pass, so no continuation starts while the message is still there. The end of a chat run already starts a pass.
3. **In the landing**, in the same synchronous stretch as the pair.

| How the create ended | The message |
|---|---|
| stored | taken back at once |
| refused (8 waiting, too large, unreadable file) | stays: the run goes on as `deny` and answers it, as today |
| no clear answer (`pause-unclear`) | stays, with the usual failure notice, as after any failed run. If a later pass finds the entry after all, it takes the message back and the question is shown. |
| stored, but the run was stopped meanwhile | the landing takes it back and writes the pair with "Not changed. The run was stopped." |

**Request.** The request path is the server's: the saved turns, then `text + continuationNote` as the last user turn. r1's leave-out rule and its compaction special case are dropped.

**Undo.** `ScheduledReplyUndo` on the desktop asks `pageReplyRun`, which would read a landed pair's id as a run of its own. It now tries `scheduledReplyRun` first, which finds the run from the slot. `pausedStepsOf` needs no change, because the pair carries the slot's time as on the server.

### Stage 3: the landing (decision 3)
**`S/pauseLanding.ts`** is the desktop's `finish`:
1. Sealed answers 423 before the file is read. Else, on the store's chain: entry present, claim and state match (the server's rules). An absent entry answers 200 `{absent:true}` and writes nothing. A `dropped` marker answers 409 `schedule-outbox-stale`, as on the server.
2. Off the chain: sealed, restoring, cannot save, stamp unknown or conversation busy answers 423.
3. Then, without an await:
   - a leftover message is taken back;
   - `goneOfOnPage` is asked. If the schedule or the conversation is gone, nothing more is written, `replyDiscardedGone` is shown once in this page life, and step 5 is skipped;
   - a schedule or conversation that cannot be read, or a read-only conversation, answers 423, as the server holds it;
   - else the pair is built (`runStepsOf`, `scheduledPairOf`, `fitTurnSteps`), written with `importScheduledPair`, and the open conversation is reloaded.
4. If this call changed the conversation or the pair was already there: `saveAndWait` must answer `covered`, else 503 and the entry stays. After `exists`, the mark is `count - 1`, as in the intake.
5. The notices, if they are owed. They become owed when a call writes the pair, are kept in memory by the entry's key, and are shown once, after the first covered save. So a save that was not covered does not lose them.
6. On the chain: remove the entry, answer 200. A seal met here answers 423.

So a kept landing has one answer for each case:

| While a landing is kept | `finish` | The landing |
|---|---|---|
| a restore holds the seal | 423 | stays in memory |
| the restore failed and the seal lifted | as usual | the next pass lands it, reply included |
| the restore cleared the file (entry is a `dropped` marker) | 409 `schedule-outbox-stale` | forgotten; the next start shows the notice for a question a restore dropped |

`endWaiting` ignores a refusal and the next pass decides again; a kept landing is retried by `retryFinishes`. Both exist.

| The app ends... | On disk | After the next start |
|---|---|---|
| **after the question is stored, before the message is taken back, or before that is saved** | `waiting`, message still there | the first pass takes the message back, saves, and the question still waits. If the time is over, the landing takes it back and writes the pair. One message in both cases. |
| while the question waits | `waiting`, no message | still asked, or expired and landed |
| after a create without a clear answer | entry there or not | there: message taken back, question shown. Not there: the message stays, as after any failed run. |
| **crash between the answer and the write**, before the claim is saved | `answered` | the change is made once, if still in time (MC-16415) |
| **crash between the answer and the write**, after the claim is saved, whether or not the file changed | `resuming`, claim unknown | never run again. Lands "This change failed or was cut off, and the file may have changed. Check the file." |
| after the change, while the run continues | `continuing` | lands "Change made after you allowed it. The run was then cut off, so there is no reply." |
| after the pair is in memory, before the save | `continuing` or `resuming` | the pair is gone, the entry lands as the row above |
| after the save, before the entry is removed | the same, pair saved | ids found, nothing added, no second notice, entry removed |
| between storing the question and settling the ledger | `waiting`, slot `claimed` | the slot reads interrupted, the question still waits |
| after the "deleted" notice, before the entry is removed | unchanged | the notice once more, nothing written, entry removed |

Notices, owed only for a pair written in this page life:
- a run that went on after an earlier answer and gave no reply: the usual failure notice (MC-16916). This includes a second or third question that expires. Its report carries the time of the landing, not the time of the slot's `failed: paused` outcome: `showReport` shows a report with the same slot, state and time only once.
- refused calls: `pageReport`. The servers go into it only if the landed reply does not list them itself, as `tellPage` does today.
- a first question that expires: no toast. The line in the conversation is the notice, as on the server.

### Stage 4: approval, "Always", restore, watcher
**Binding (decision 4).** From `listFolderGrants`, the assistant's `remembered` rows:
- `epoch`: null while the asked folder is not among these rows. Else a hash over id, canon, name, label and rights of every row, sorted by id.
- The named folder is the recorded call's `folder` argument, matched with the alias rule a run uses. That rule moves out of `grantRunEntries` into one small shared function, so the check and the run cannot differ.
- That row must also be the folder the question was asked about. The question stores its `folderKey`, and `epoch` is null when the row's key is another one or the entry has none. So a second folder under the same name never gets the change.
- `grants`: how many of these rows have `always.changes`.
- Left out: `state` (an unplugged drive is not a revoke; Allow is accepted and the change then lands as unavailable, MC-16417) and `auto` (it does not decide the recorded call).
- A list that fails answers 503, so the window says the question couldn't be loaded. With no entry in the file the grants are not read.

**`folderKey`** is the `rootKey` of the open folder the call acts on: a hash of the folder's address, which Undo already stores. No path is stored.
- *Where it comes from:* in the approver's `build`, `folderTargetOf(ctx.loop.state, ask.call.args)` gives the open folder and its `rootKey`. The function is handed in like `folderCoversUsed`. The gate is not touched.
- *The server:* there the target is the assistant's server folder, not a grant, so the member is never set. The shared `buildPauseEntry` is unchanged; `build` adds the optional member to its result. `readPause` on the server would drop it, and `readStoredEntry` ignores it. Only the desktop's store keeps and reads it.
- *Why not the grant's id:* the window tells the user to add the folder. A folder that was removed and added again gets a new id, so Allow would stay refused after the user did what the window says. The key is the same again.
- *Cost:* about 18 lines.

With `epoch` null the existing path does what MC-16419 asks: the window blocks Allow and says what to do, `answer` refuses with 409 `pause-folder-off`, nothing is saved and the question keeps waiting. Deny still works.

**A permission change between the answer and the change.** An approval that is stored but not yet claimed is void after any change to the assistant's remembered folders, and the question is asked again (MC-14704, the server's rule). A question that is not answered yet is not touched. After the claim the folders are opened afresh, and the gate, the folder client and the native side judge the call as in a chat.

**"Always"** is offered on the server's condition, when the asked folder is still remembered and its "always" is off. Setting it opens the assistant's folders, finds the named one, calls `setFolderGrantAlways(..., 'changes')`, and closes in `finally`. `kept: false` counts as failed. It leaves `epoch` alone and adds 1 to `grants`, so the check in `pauseAnswer.ts` holds as written. `readGrant` and `setGrant` also get the stored ask. The window passes on the stored `grantFolder`, and sets `assistantFolder` only without one, so this needs no test for the host.

**Restore (decision 5).** `disarmSchedulesForRestore` loads the file module on demand and clears after the state clear, under the same seal:
- every entry becomes `{state:'dropped', id}`: no path, no content. Dropped markers do not count toward the 8.
- no file: read only, nothing created. Unreadable or newer file: kept byte for byte, answer ok. A read or write that fails: `ok:false`, seal lifted, nothing restored.
- not on a Node page; the server drops its own.
- at the next desktop start the existing pass of `nodeOutboxDrain.ts`, given the local list and remove, shows `pauseDroppedRestore` and then removes the marker.

A kept newer file is harmless: the restore emptied the arms, and `resumeCheck` compares the arm and the stamp.

**Watcher (decision 6).** `startPauseWatch` takes a source: `list`, `onChange`, `gone`. Node passes what it uses today. The desktop reads at start, on every store write, when the page becomes visible, and on the existing 10 s and 60 s timers while a question is known. `gone` (the server's intake) is empty. A stored answer calls `startScheduledRunsIfOn()`, which triggers the running runner; during a pass that sets `again`. Expiry lands with the pass timer, at most 60 s later. The desktop boot starts the watcher after the runner, whether or not the schedule switch is on.

`stopRun(id, waiting)` reads the question through the same source. The Stop button of a continuing question also shows on the desktop.

### Stage 5: card and words (decision 7)
`pauseAvailable()` is true on the desktop, so the card offers "Pause and ask me", the times and the notes as on the server. With auto-approve on, the pause note is hidden and `cardFilesAutoApproved` stands.

`pauseNoticesPossible` and `pickedException` do not ask for `isSecureContext` on the desktop.

Every string that changes. The numbers in the examples are the parameters. Final wording follows the `ui-copy` skill; the translator writes cn, de, es, ja, ko, vi and zh-Hant.

| Key | Change |
|---|---|
| `cardPauseUnavailable` | removed |
| `cardFilesLimitsDesktopPause(changes, newFiles, megabytes)` | new: "These need your approval: changes you haven't approved in advance, any change after the first 20 in a run, program or script files, and moves of files over 5 MB. Up to 3 new files are made without asking in folders that allow it. Files over 5 MB can't be edited. Files are never deleted. Undo keeps the newest 50 changes of all folders and chats together, up to 50 MB and 30 days." |
| `pauseAlwaysNoteFolder(limit)` | new: `pauseAlwaysNote` with the last sentence `"Always" covers this folder for this assistant until you remove it, change the folder's access, or choose the folder again.` |
| `pauseFolderOffDesktop(assistant)` | new: "To allow this, first add the folder in {assistant}'s settings under Folder access, and choose "Remember on this device"." The window names the folder on its own line. |
| `pauseAllowed` | "Allowed. The change hasn't been made yet." |
| `pauseStepUnavailable` | "Not changed. The change couldn't be made. Run the task again." |
| `pauseStepFolder` | "Not changed. The folder is off or unavailable." |

The last three name the server or the workspace today. A saved step can be read on either host, so they become neutral. All other pause strings, `replyDiscardedGone` included, are used as they are.

### Decisions this plan proposes
None needs a new entry. Every product behaviour above follows a ruling named beside it or the Node server's behaviour.

## Expected files
| File | Lines |
|---|---|
| new `S/toolPausesFile.ts` | 110 |
| new `S/toolPauses.ts` | 272 |
| new `S/pauseLanding.ts` (landing and `takeBack`) | 143 |
| new `S/desktopPauses.ts` (seam, binding, "Always", watcher source) | 145 |
| `S/scheduledRun.ts` | 110 |
| `S/pausedCall.ts` (the optional member `folderKey`) | 3 |
| `src/ts/process/utility/conversations/conversationStore.ts` (the new writer) | 40 |
| `S/pauseWatch.ts`, `S/pauseAnswer.ts`, `S/pauseNotify.ts` | 70 |
| `S/scheduledRunBoot.ts`, `S/scheduleRestoreClear.ts` | 45 |
| `S/nodePauses.ts`, `S/nodeOutboxDrain.ts`, `S/scheduleIntake.ts` (exports), `S/runCommands.ts`, `S/scheduleToolHost.ts` | 45 |
| `S/schedTools.ts`, `S/scheduleToolReport.ts`, `src/ts/process/mcp/folder/folderGrants.ts` | 25 |
| `src/ts/storage/tauriDurableWrite.ts` | 2 |
| `src/lib/Utility/ScheduleRunCard.svelte`, `src/lib/Setting/Pages/ScheduledRunsSection.svelte` | 20 |
| `src/lang/en.ts` and 7 locales | 95 |

Total about 1125. No Rust and no server file changes.

## Invariants and compatibility
- I1 The recorded call is sent at most once, and only after the write of its claim has finished.
- I2 An entry is removed only after its landing is covered by a save, or its schedule or conversation is gone.
- I3 An unreadable or newer file is never written, by a run, an answer or a restore.
- I4 No folder is open while a question waits or a landing retries; every opened run is closed, a throw included.
- I5 While a question waits, the conversation holds no message of that run once a pass could write. No continuation starts before that. The message is in a continuation's request exactly once, last, and in the conversation once after the landing.
- I6 The only turn ever removed is this run's own unanswered message. No other turn is moved, rewritten or removed, a summary is not lost by it, and no saved turn gets a new member.
- I7 The file is in no `.bin` and no `.rtb`.
- I8 Without `pagePause`, `scheduledRun.ts` behaves as today, random message ids included. Android and Node never set it.
- Dirty tracking: the new writer builds a new conversation and assigns the list, like every other mutation. `continueCapped` already saves a shorter turn list.
- Older versions: 0.1.3 to 0.1.6 neither name `tool-pauses` nor list `consent/` in application code, so they ignore the file. 0.1.5 and 0.1.6 read `pause` as `deny`; 0.1.3 and 0.1.4 do not know the member. All of them see ordinary turns; a turn id is any string.

## Acceptance scenarios
- A1 A due desktop schedule meets a change without approval: question stored, its message no longer in the conversation, folders closed, ledger `failed: paused`, notice and Windows notification with the schedule's name only.
- A2 Allow once: the change is made once, the run goes on, message and reply land with the step, Undo works.
- A3 Deny: no change, the run goes on and replies.
- A4 No answer in time: nothing changes, the conversation says so, no toast. For a second or third question, also the usual failure notice.
- A5 A second and third question work; a fourth change is refused without a question.
- A6 "Always" sets the folder's own "always"; the question is answered in the same press.
- A7 The asked folder is removed: Allow is refused, nothing is saved, the question waits, also when another folder remains or has taken the same name. After the folder is added again, Allow works. A permission change between the answer and the change: the question is asked again.
- A8 The user wrote in between: their turns stay as they are, and the pair comes after them, once.
- A9 App closed at each step: the crash table.
- A10 Restore: questions gone, notice after the next start, nothing runs.
- A11 Unreadable or newer file: bytes unchanged, the run acts as `deny`, reports it and answers its message as usual.
- A12 Auto-approve in effect for the chat (its own choice, else the assistant's): nothing pauses, in a continuation too.
- A13 Stop ends a continuing run; the conversation says it was stopped.
- A14 The card offers the pause on the desktop with true words.
- A15 Server, Android and non-pausing desktop schedules are unchanged.
- A16 The schedule or the conversation was deleted while the question waited: one notice, nothing written, the question is gone.

## Required tests
All reproducers are **DESIGNED, NOT DEMONSTRATED**; base d8039ef2d. "New contract" marks a compatibility guard for code the base lacks: it cannot run there, does not count as a reproducer, and its mutant is its proof.

The desktop rig is the one of `scheduledRunDesktop.test.ts` (real runner, claim port, conversation writer, gate) with the fake native folder side of `runFolderGrants.test.ts` and an in-memory byte store. Seeded entries are written by the real `buildPauseEntry` and store, then only the state is moved on. A leftover message is written by the real first part, with the take-back held off (MC-329).

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1 | A1 | reproducer | the change is refused, a reply lands and the slot is `done`; expected `failed: paused`, `consent/tool-pauses.json` in the store, and neither a reply nor the schedule's message in the conversation | real desktop boot (`scheduledRunsAtBoot`), a remembered folder without "always", no new import |
| T2 | A14 | reproducer | "Pause and ask me" is not among the choices; with a stored pause it is disabled and `schedule-run-pause-unavailable` is shown | `ScheduleRunCard.svelte.test.ts`, desktop host |
| T3 | A10 | reproducer | after `disarmSchedulesForRestore` the bytes still hold the path and content | file bytes given literally, in the format of T5 |
| T4 | A2, Undo | reproducer | `pageReplyRun` answers a run made from the pause key, not `schedRunId(id, slot, slotAt)`, so Undo finds nothing | a pair built by the real `scheduledPairOf` under the pause key |
| T5 | store rules | guard, new contract | none | one list of operations against the local store and the real `createSchedulePauses`: same status, code and state for create, repeat, full, too large, answer, repeat, old question, moved auth, claim twice, wrong claim, expired, proceed, again up to 3, finish, remove. Also `finish` on a dropped entry (409 stale on both), and an entry with `folderKey`: the local store keeps it, the server's drops it, and the answers are the same. |
| T6 | I1 | reproducer | `isDurableKey('consent/tool-pauses.json')` is false | `tauriDurableWrite.test.ts` |
| T7 | A2, I5 | guard, new contract | none | desktop rig: one write, one landing. The fake model reports usage in the first part and in the continuation. It hides the page before it asks for the change, so no later pass can take the message back; the page is shown again for the answer. The conversation is read at the pause (no message) and after the landing (one pair at the end, slot's time). Request 2 holds the message once and last. Usage counted once; Undo finds the run. |
| T8 | A3, A4, A5 | guard, new contract | none | desktop rig: deny; a first question that expires (line, no toast, no failure notice); a second one that expires (line and one failure notice); three questions and a refused fourth. The slot's own `failed: paused` report goes through the real `showReport` first, and the failure notice must still be shown. |
| T9 | A8, I6 | guard, new contract | none | desktop rig: a chat turn in between, and a later slot of the same schedule with its own message; with and without a reply; every other turn compared byte for byte |
| T10 | I5, I6, the writer | guard, new contract | none | `withdrawScheduledTurn` alone: wrong id, wrong slot, assistant role, a turn that was answered, deleted conversation (nothing assigned); right turn last and in the middle; compaction point on it (summary kept, point one turn earlier) and on it as the first turn; a save asked for |
| T11 | **A9, crash between the answer and the write** | guard, new contract | none | entry left `answered`, then `resuming`, in the store; new module instances; writes counted: one, then zero with the "may have changed" step |
| T12 | A9, landing rows | guard, new contract | none | each state seeded; the save made not covered, then covered on the retry: the pair once, the notices once and only then; the pair already saved before the app started: nothing added, no notice, entry removed |
| T13 | I4 | guard, new contract | none | `folderGrantRunCount` is 0 while the question waits, after allow, deny, stop and a call that throws, and during a landing that is retried. Also after an allowed change whose only folder cannot be opened (drive unplugged), and whose only folder is removed while the claim is being written: in both the loop opens without the folder tool. |
| T14 | A7 | guard, new contract | none | asked folder removed, with and without another folder left: 409, entry unchanged, Deny accepted. Another folder added under the same name, once after the asked one was removed and once beside it as the newer folder: 409. The asked folder removed and added again (new id): Allow accepted. Narrowed, or chosen again with other rights, before and after the answer: asked again. Asked folder unplugged (`state` only): Allow accepted, lands as unavailable. |
| T15 | A6 | guard, new contract | none | `pauseAnswer.test.ts` with the real binding: "always" set on the named folder of two, answer accepted; `kept: false` asks again |
| T16 | A10 | guard, new contract | none | absent file not created; failed write stops the restore; markers give one notice and go; a create that meets the seal ends as a restore. A reply kept in memory because saving is parked: a pass under the seal keeps it; the restore clear fails and the seal lifts; the next pass lands the reply once. The same with a clear that succeeds: the landing is forgotten and nothing is written. |
| T17 | A11, I3 | guard, new contract | none | `v: 2`, broken JSON and one unreadable entry: bytes equal after a run, an answer and a restore; the run ends with the report, and message and reply stay in place |
| T18 | A12 | guard, new contract | none | auto-approve on at the start, and turned on before a continuation that makes a further new file. Both mixed cases in such a continuation, with the folder's "always" on so that only the new-file rule can ask: chat on Ask under an auto-approving assistant asks; chat on auto-approve under an asking assistant does not. |
| T19 | A13 | guard, new contract | none | `stopRun` with a waiting key on the desktop |
| T20 | decision 6 | guard, new contract | none | `pauseWatch.test.ts` with the desktop source: a read after a store write; an answer triggers a pass with no timer advanced |
| T21 | A15, server | compatibility guard, passes before and after | none | all existing `nodeRunner*`, `pausedCall*`, `pausedRecordContinue`, `pauseWatch`, `pauseAnswer`, `nodeOutboxDrain`, `nodeIntake*`, `importScheduledPair`, `unattendedContinue`, `schedulePausesServer` tests, not edited except for changed words |
| T22 | A15, Android and boot | compatibility guard | none | `scheduledRunBootDesktop.test.ts`: Android still gets `{}`; the desktop's key list gains `pagePause` |
| T23 | A15, desktop | compatibility guard, passes before and after | none | `scheduledRunDesktop.test.ts` unchanged; its `pause` row stays true without the seam |
| T24 | I7 | compatibility guard | none | `grantsNotExported.test.ts` with a pauses file in the store |
| T25 | module graph, locales | compatibility guard | none | `scheduleModuleGraph.test.ts`, `scheduleRestoreClearLazy.test.ts`, `localeParity` |
| T26 | **A9, crash between the question and the take-back** | guard, new contract | none | entry `waiting` and the message in the saved conversation; new module instances. First pass: message gone, question waits. Conversation busy at the first pass: nothing changes and an answered entry is not claimed; after the chat run ends, it is. The chat run ends inside a pass, while the read of the schedule state is held: that pass still does not claim, the next one does, and the continuation's request holds the message once. Time over: one pair, no second message. |
| T27 | A9, unclear and stopped create | guard, new contract | none | the write reported as failed, once with the entry stored and once without; the run stopped during the create: one pair, and the run has ended and its folders are closed before the landing waits for the save |
| T28 | A16 | guard, new contract | none | schedule deleted, and conversation deleted: one `replyDiscardedGone`, turns unchanged, entry gone. A schedule list that cannot be read: nothing written, entry kept. |
| T29 | **I1, the claim is on disk before the change** | guard, new contract | none | desktop rig, one allowed change. (1) The fake native write reads the byte store at the moment it is called: `consent/tool-pauses.json` already holds `resuming` with this run's claim. (2) The claim's store write is held: the native write count is 0 until it is let go, then 1. (3) The claim's store write is rejected: the native write count is 0 and the entry on disk is still `answered`; the next pass, with writes working, makes the change once. |

### Rows in the real Windows app
Debug build with its own profile, fake model on 127.0.0.1, made-up folders, as in `Agents/stages/2679/WINDOWS-ROWS.md`.

| Row | What is done | Expected |
|---|---|---|
| W1 | Schedule due with the window in the tray | Windows notification with the schedule's name only; a click shows the window and opens the question; the conversation does not show the schedule's message |
| W2 | Write a chat message while it waits, then allow once | file changed once; message and reply once, after the chat message; Undo restores the file |
| W3 | Don't allow | file unchanged, message and reply come |
| W4 | Quit the app while it waits, start it again, allow | the question is still there, the change is made once |
| W5 | Expiry (stored time shortened in the test profile) | nothing changed, the conversation line, no toast |
| W6 | "Always" | the assistant's folder settings show it; the next run does not ask |

## Mutants to kill
| Id | Breaks | Must fail |
|---|---|---|
| M1 | The approver ignores `pagePause` | T1 |
| M2 | The recorded call is sent without waiting for the claim's write (`underClaim` does not await it, or the store answers 200 before its write has finished) | T29 |
| M3 | A `resuming` entry with an unknown claim is claimed again | T11 |
| M4 | The entry is removed before the save is covered | T12 |
| M5 | Notices also when the pair was already there | T12 |
| M6 | The message is not taken back at the pause | T7 (hidden page) |
| M7 | (a) A pass does not take back a leftover message. (b) It goes on when it could not. | T26; for (b) the case in which the chat run ends inside the pass |
| M8 | The landing does not take back a leftover message | T27 (stopped create) |
| M9 | The landing also adds the usage | T7 (the fake model reports usage in the first part, so the entry holds some) |
| M10 | `runResume` does not close its loop when the call throws | T13 |
| M11 | The delivery branch does not close the loop before the landing | T13 |
| M12 | `epoch` leaves out the rights | T14 |
| M13 | "Always" sets the first folder instead of the named one | T15 |
| M14 | An unreadable file is replaced by an empty one on write | T17 |
| M15 | The restore clear replaces an unreadable file | T17 |
| M16 | An unreadable file answers `create` with 503 | T17 |
| M17 | The restore clear keeps the pause member in the marker | T3 |
| M18 | A failed clear answers ok | T16 |
| M19 | The key is not durable | T6 |
| M20 | An answer does not trigger a pass | T20 |
| M21 | `authorityCeiling` is passed with auto-approve on | T18 |
| M22 | `tellPage` also reports a paused part | T8 (a refused call before the question is reported twice) |
| M23 | One limit or status of the local store differs (8, 3, expiry, one-time claim) | T5 |
| M24 | `pageReplyRun` does not try the slot's run first | T4 |
| M25 | The writer removes the last user turn without comparing the id | T10, T9 |
| M26 | The writer also removes an answered message | T10 |
| M27 | The compaction point is not moved | T10 |
| M28 | The message is taken back also after a refused create | T17 |
| M29 | `epoch` is null only when no folder at all is remembered | T14 |
| M30 | A landing whose schedule is gone is written | T28 |
| M31 | A loop without the folder tool is not closed | T13 |
| M32 | `finish` answers 409 `schedule-outbox-stale` while sealed | T16 |
| M33 | The folder key is not compared | T14 |
| M34 | The owed notices are dropped when the save was not covered | T12 |
| M35 | Only the assistant's auto-approve choice is read | T18 |

## Risks and trade-offs
- **A saved turn is removed, which is new for schedules.** The writer removes only a turn whose derived id, role and schedule mark all match and that has no answer. The entry, on disk before that, holds the text for the landing. T10, T26 and M25 to M28 are the guard.
- **The store's rules exist twice**, once in the server's CommonJS and once in the page's TypeScript. The page cannot load the server's file. T5 runs both against one list, so a difference shows.
- **`produce` and `runClaimed` are shared by every schedule.** The change there is three conditions, the loop closing and the take-back; T21 and T23 are the guard.
- **The restore gains one more step that can stop it**, with the same rule as the arms, for a file few people have.

Known limitations (none of them may block, no mechanism is planned):
- If the app is closed while the continued run waits for the model, that reply is lost; the change stays and the conversation says so.
- With the schedule switch off, or with saving stopped, an answered question waits until it is on again. A message left by a crash is then also taken back only when the switch is on.
- If a schedule is deleted while its allowed change is already made and the run continues, the notice does not name the change, as on the server.
- A folder renamed while its question waits counts as not remembered under the old name. The same holds when a newer folder has taken its name. Allow is refused; Deny works.
- A conversation that is full or read-only keeps its landing waiting until it can take it. That entry counts toward the 8.
- A minimised window makes no pass until it is visible, as today. The tray is not affected.
- The card offers "Pause" also when the file is unreadable. The run's report says what was refused.
- Turning auto-approve on does not answer a question that already waits.
- A continuation reads the auto-approve choice for the new-file rule of MC-16910 once, at its start. The gate still reads it fresh for every call.
- If the app closes after an uncovered save and before the retry, a notice still owed is not shown. The line in the conversation holds the same.
- On macOS and Linux a click on the system notification may not open the question (not verified). The list and the staying notice remain.
- The limits the server's stage already recorded in #2602.

## Finding dispositions
Gate 1 round 1 (`Agents/stages/3046/g1-r1.md`). No finding is rebutted.

| Point | Disposition |
|---|---|
| F1, blocks: no test proves that the claim is on disk before the change | ADDRESSED. New row T29 with the two checks of the closure, and a retry after the rejected write. M2 names T29 and covers both ways to break the order. I1 is worded to match. |
| F2: M6 survives T7 | ADDRESSED. T7 hides the page before the pause, so only the take-back at the pause can remove the message. |
| F3: the second half of M7 survives T26 | ADDRESSED. T26 ends the chat run inside the pass, while the read of the schedule state is held. M7 is split into (a) and (b). |
| F4: a loop without the folder tool is never closed | ADDRESSED. Stage 2, Folders: closed on every exit once the loop exists. T13 has the unplugged and the removed folder; M31. |
| F5: two answers for a sealed `finish` | ADDRESSED. Sealed is 423 and the landing is kept, also when the restore fails later. A `dropped` marker is 409 stale, as on the server. Table in stage 3; T5, T16, M32. |
| F6: which auto-approve choice counts | ADDRESSED. The choice in effect, read with the function behind the gate's own. T18 has both mixed cases; A12, M35. |
| F7: the asked folder is matched by name only | ADDRESSED, closed now for about 18 lines. The entry keeps the folder's `rootKey` instead of the grant's id, because a folder that is removed and added again gets a new id and Allow would then stay refused. Stage 4; T5, T14, M33. The gate and the server are untouched. |
| F8: a notice is lost after an uncovered save | ADDRESSED. Notices owed stay in memory by the entry's key until the save is covered. T12, M34. Closing the app in between is a known limitation. |
| Improvement 1: a stopped create lands while its run unwinds | ADDRESSED. `endStopped` ends the run and closes its loop first, then lands and waits for the save. T27. |
| Improvement 2: the time of the failure notice | ADDRESSED. The landing's own time; T8 checks that the notice is really shown. |
| Improvement 3: reload only when a turn was removed | ADDRESSED. `takeBack`. |
| Improvement 4: servers reported twice | ADDRESSED. `pageReport` gets the servers only if the landed reply does not list them. |
| M9 needs usage in the first part | ADDRESSED. Said in T7 and M9. |

## Premises
| Premise | Mark |
|---|---|
| MC-14709 says that nothing of a paused run stays as an unanswered turn, "on every host" | REOPENED, `Agents/Maintainer-Context.md` |
| The desktop's first part appends the message with a random id and `sched {id, slot}`; the server's returns before the append | REOPENED, `runClaimed` |
| An aborted run no longer holds its conversation, so the take-back at the pause and the landing of a stopped create are not blocked by the run itself. A chat message can also start then, which the "busy" answer covers. | REOPENED, `utilityRuns.svelte.ts` |
| A create is `refused` only when nothing can have been stored; `unclear` leaves it open | REOPENED, `postPause`, `createPauseApprover` |
| The app has no edit, delete or retry of one Utility turn; only Continue on a capped failed reply replaces turns | REOPENED, the mutations of `conversationStore.ts` |
| `readCompaction` drops a summary whose `through` names no stored turn; a compaction can name the message only after the user wrote behind it | REOPENED, `conversationModel.ts`, `compaction.ts` |
| `pageReplyRun` takes any `<uuid>/a` after a `sched` user turn as an attempt-0 key; `scheduledReplyRun` covers attempts 1 to 8, the pause key's 6 included | REOPENED, `scheduleToolReport.ts`, `scheduleRecordKey.ts` |
| On the server a record whose schedule or conversation is gone gives one notice and is consumed, with nothing written | REOPENED, `scheduleIntake.ts`, `goneOfOnPage` |
| The intake gives a failure notice only for a run that went on and has no text | REOPENED, `importOccurrence`, `landingHeader` |
| Allow is blocked in the window and refused by the store when `epoch` is null | REOPENED, `pauseAnswer.ts`, `schedulePauses.cjs` |
| The recorded call names its folder in the `folder` argument, by the run's alias | REOPENED, `folderApproval.ts`, `grantRunEntries` |
| When the approver builds the entry, `ctx.loop.state.grants` holds the open folders with their `rootKey`; a server folder gives a target of kind `root` | REOPENED, `produce`, `buildLoop`, `folderTargetOf` |
| Choosing a folder again while it is still allowed keeps its id; removing and adding it gives a new one | REOPENED, `create` and `grant_revoke` in `grants.rs` |
| The server's `readPause` rebuilds the entry from listed members; `readStoredEntry` does the same on the page | REOPENED, `schedulePauses.cjs`, `pausedCall.ts` |
| `underClaim` awaits the claim and needs a 200 before `runResume`; a rejected claim leaves the entry `answered` and the next pass uses the same claim id | REOPENED, `scheduledRun.ts` |
| `deliverFinish` forgets a kept landing after 200 or a stale 409 and keeps it after a 423; a pass retries it before anything else | REOPENED, `scheduledRun.ts` |
| The gate's choice is `effectiveAutoApprove` of the conversation key and the assistant | REOPENED, `autoApprove.svelte.ts`, `buildLoop` |
| `showReport` keys on id, slot, slot time, state and time | REOPENED, `scheduleRunEvents.ts` |
| The pause functions use only four members of `NodeRunnerSeams`; `restoreGen` only in `handleDue` | REOPENED, `scheduledRun.ts` |
| `runResume` does not close its loop, and returns before its `finally` when the folder tool is missing; `goOn` closes only the services | REOPENED |
| A 409 other than stale or rev makes the run go on as deny; a 5xx ends it "not delivered" | REOPENED, `pausedCall.ts` |
| `bootBaselineStamp` is recorded on every host and changes only when an import, a restore or an install stamps the commit key. `currentBaselineStamp` is Node only and must not be used | carried from r1, where it was reopened |
| Setting "always" keeps the grant's id and rights and is saved for a remembered folder | carried from r1 (`grants.rs`) |
| `chargeScheduleDay` and the ledger work on the desktop; a `failed: paused` slot is not read as interrupted | carried from r1 |
| `win_notice.rs` handles the `risu-pause-` tag and brings a click back to the page. That the click opens the question from the tray is row W1 | carried from r1, reopened there in part |
| No application code in 0.1.3 to 0.1.6 lists `consent/` or names the file | carried from r1, search over the four tags |
| The page counts as visible in the Windows tray | INHERITED FROM SIZING (rows of #2679) |
| The server's rules as the sizing lists them | REOPENED in part, `schedulePauses.cjs` (answer, claim, void, dropped); the rest carried from r1 |

## Open items
None. No survey is needed. No files were created besides this report.
