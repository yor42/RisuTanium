STATUS: PLAN READY

# #2601, durable pause B2: plan and required tests (r2)

Replaces r1 after Gate 1 round 1 (`Agents/stages/2601/g1-r1.md`). Mechanism, contracts and stages are those of r1.

## Changed since r1 (finding dispositions)

| Finding | Disposition | What changed |
|---|---|---|
| F1 | ADDRESSED | New string `cardFilesLimitsPause`, shown in place of `cardFilesLimits` only while a pause can really happen ("pause in force", stage 5). Table "What the gate does with each limit", T27, T32, M35b, M35c, P18 |
| F2 | ADDRESSED | `pauseStepSchedule` names every cause; T7 row, M9b, P11 and the known limitation |
| Improvement 1 | ADOPTED | `pauseStepLate` and `pauseExpired` say "time limit", true with and without an answer |
| Improvement 2 | ADOPTED | Stage 4 says when the pause condition is read; T18, M21b |
| Improvement 3 | ADOPTED | T1 has two cases, without and with an entry file under the key; M3 dies on the second |
| Improvement 4 | ADOPTED | T12 to T17 take the stored view from the real gate; P15 |
| Improvement 5 | ADOPTED | `pauseStepUnavailable` says "The server couldn't make the change" |
| Own check of every string | - | Table "Every string against its states". It also changed: `pauseStepRan` (a move or a new file), `pauseStepFolder` (a missing folder), `cardPauseInAppOnly` (permission not decided yet), the condition of the card's pause lines, the order of the row's words, and when `gone` and `pauseSendFailed` apply |

Base: main `0c8169043`. Method: reading only; no test, server or build was run. SC = `src/ts/process/utility/schedules`.
Rulings: MC-16780 to MC-16786 (`Agents/mc/pauseb2.md`), MC-16410 to MC-16419 (`Agents/mc/pauseb1.md`), MC-14702 to MC-14709, MC-14821, MC-14822. "H1" to "H10" are the ten handover items of the issue comment, "H11" its last comment.

## Summary

1. One new module, `SC/pauseWatch.ts`, is the only reader of the waiting questions on a signed-in page. It has one timer. The Settings list, the staying notice and the system notification all read the small state it fills (`SC/pausedQuestions.svelte.ts`).
2. Answers go through one flow, `SC/pauseAnswer.ts`, which uses the existing approval window with a third way out, "Decide later". Closing never denies.
3. The story for the user: "stopped to ask you", "waiting for your answer until ...", "allowed, waiting for the server", then one line in the conversation that says what became of the change. No screen says "failed".
4. One small server fix (H8): a call cannot be stored under a key whose old record a restore dropped. The run then goes on as "skip and report".
5. The card gets the fourth choice, five time limits, the permission question, and rules that keep a stored `pause` through an edit.
6. The last stage is the switch: `pauses` in `bootNodeRunner`, plus the card's new choice.
7. One PR, five stages, about 700 to 1,000 application lines and 900 to 1,300 test lines, 32 keys (about 35 texts) in 8 languages.
8. No new Database field. No product question is open.

## Requirements and scope

| # | Requirement | Source |
|---|---|---|
| Q1 | The card offers "Pause and ask me" and, only with it, a time limit: 1 h, 6 h, 1 day, 3 days, 7 days; default 24 h | MC-14705, MC-16786, H2 |
| Q2 | Choosing it asks the browser's notification permission once; if notifications are blocked or impossible the card says questions are seen only inside the app | MC-16784 |
| Q3 | Not offered where the server cannot hold calls; shown disabled with the reason where only File operations is off; a stored `pause` or `pauseHours` survives an edit that does not touch it | session decision |
| Q4 | A waiting question is a row in Settings > Scheduled runs with Answer, and a notice with Answer that stays on any screen until answered or closed | MC-16781 |
| Q5 | One system notification per pause with the schedule's name; never the file or its content; none on resume or expiry | MC-14707, MC-16785 |
| Q6 | A hidden page checks about once a minute, only while a schedule uses pause or a question is known to wait | MC-16780 |
| Q7 | Allow once, Always for this assistant, Deny, Decide later. Only Deny denies, and a denial is final | MC-16782, MC-16783, MC-14821 |
| Q8 | "Always" turns the setting on before it answers, and answers only under the exact permissions that press produced | H4, MC-14704 |
| Q9 | An answer names the question and permissions the person was looking at; after a refusal or no response the page reads again and shows it again | H5 |
| Q10 | Allowing while the workspace is off is refused; the window says to turn it on | H7, MC-16419 |
| Q11 | Every state and every reason has true words | H3, H6, H9 |
| Q12 | The conversation shows the step of a landed paused call, also when the change was not made and when the reply has no text | MC-14822, H10, H11 |
| Q13 | A restore that drops a question says so | MC-14702, H3 |
| Q14 | A create under the key of a dropped, undrained record is refused | H8 |
| Q15 | The runner page gets `pauses`; test G1 changes with it | H1 |

Out of scope: #2602 (continuing the run), #2610 (answering from another device), #2459 (web push), #2611 (steps of ordinary scheduled replies). These are planned follow-ups, not rejections.

### The design questions, answered

- **Who owns the list?** `SC/pauseWatch.ts`. Section "Stage 4".
- **How does it read as one story?** Table "One story" below.
- **The conversation line.** Stage 2.
- **H8.** Stage 1. `postPause` needs no change: a 409 with code `schedule-pause-conflict` is neither `schedule-outbox-stale` nor `schedule-rev`, so it returns `refused` (the run goes on as deny), or `unclear` if an earlier try had no clear answer.
- **Older versions.** "Invariants and compatibility".
- **Settings report.** `utilitySchedules` is reported as a count only (`src/ts/settingsReport.ts`), so nothing changes there.

### One story

| Moment | Settings row | Notice / notification | Conversation |
|---|---|---|---|
| Run has paused | "Last: stopped to ask you 14:00" and "Waiting for your answer until ..." with Answer | notice stays; one notification | nothing (MC-14709) |
| Allowed, not run yet, or running now | "Allowed. Waiting for the server to make the change." | gone | nothing |
| Denied, not landed yet | "Denied. The change won't be made." | gone | nothing |
| Time over (also allowed in time but not started, MC-16415), not landed yet | "The time limit has passed. The change won't be made." | gone | nothing |
| Permissions changed after the approval | waiting again | notice again, no second notification | nothing |
| Landed | the row line is gone | gone | the message, then one line with the file and what happened, with Undo when a change was made |
| Restore dropped it | the row line is gone | short toast: "A question from a scheduled run was removed because a restore was started" | nothing |

`failed` with reason `paused` is the ledger's word. After this plan it is never shown: `runNotices.ts` says nothing for it and `lastLine` has its own words.

The row's words come from one function in `runCopy.ts`, `pauseStateText`, in this order: answered with deny gives "Denied"; `resuming` gives "Allowed", also past the time limit, because the change may be running; expired gives "time limit"; answered with once gives "Allowed"; else "Waiting". The toasts of the answer flow (stage 3, step 1) use the same function.

## Approach and stages

Stages run in order, one writer at a time, on one branch. Each stage writes only the files it names. Until stage 5 no production path creates a question, so stages 1 to 4 change nothing for users.

### Stage 1: server, a dropped record is not a landed one (H8). Review by opus-reviewer

Files: `server/node/scheduleOutbox.cjs`, `server/node/schedulePauses.cjs`, `SC/tests/schedulePausesServer.test.ts`.

- The outbox gains `classOf(key)`: `null` when no record exists, else the class `classifyRecord` gives it for the current state view (`deliver`, `dropped`, `unreadable`). It uses the existing `readHead`, `contextOf` and `classifyRecord`. A real read failure throws, as `has` does.
- In `create()`, after the restore-generation check, the branch that today asks `outbox.has(key)` asks for the class:
  - `deliver`: exactly as today (`releaseLanded`, then `flushRefusal` or 200 `exists`).
  - `dropped` or `unreadable`: `conflict()` (409 `schedule-pause-conflict`), before `releaseLanded`, writing and removing nothing.
  - `null`: go on as today.
- `list()`, `readOne()` and the other users of `has` stay as they are.

Why it matters: today the server answers `exists`, the run ends as "paused", and nobody is ever asked.

### Stage 2: words and the conversation line (H3, H6, H10, H11)

Files: `src/lang/en.ts`, `SC/runCopy.ts`, `SC/runNowAction.ts` (only if it narrows the entry it passes on), `SC/runNotices.ts`, `SC/nodeOutboxDrain.ts`, `SC/scheduleRecordKey.ts`, `SC/scheduledRun.ts` (one import), `src/lib/Utility/PausedCallStep.svelte` (new), `src/lib/Utility/UtilityScreen.svelte`, and their tests.

- All strings of this plan are added to `en.ts` here (section "Strings"). The translator then writes the seven other languages (MC-058). `localeParity` is red until that is done; it must be green before the PR opens.
- `lastLine` takes the optional `reason`; `failed` with `paused` gives `lastPaused(when)`.
- `runNotices.take`: an `outcome` with `failed`/`paused` shows no toast. The return goes beside the existing one for `stopped`, so the report on files changed earlier in the run still runs.
- `nodeOutboxDrain.pausePass` uses `pauseDroppedRestore`; outbox records keep `replyDroppedRestore`.
- `PAUSE_ATTEMPT` (6) moves from `scheduledRun.ts` to `scheduleRecordKey.ts` and is exported.
- `pausedStepText(outcome, reason)` in `runCopy.ts` returns one sentence:

| Stored outcome / reason | Sentence key |
|---|---|
| `ran` | `pauseStepRan` |
| `denied` / `user`, or no reason | `pauseStepDenied` |
| `denied` / `expired` | `pauseStepLate` |
| `refused` / `mismatch` | `pauseStepMismatch` (also covers "could no longer be undone") |
| `refused` / `revoked` | `pauseStepRevoked` |
| `refused` / `unavailable` | `pauseStepUnavailable` ("Run the task again", MC-16417) |
| `refused` / `schedule` | `pauseStepSchedule` (any refusal of `resumeCheck`: the schedule, its assistant, preset, model or conversation) |
| `refused` / `workspace-off`, `folder-missing` | `pauseStepFolder` (off, missing or no answer) |
| `refused` / any other reason that has a word in `toolBlockedReason` | `pauseStepBecause(word)` |
| `refused` with no or an unknown reason | `pauseStepUnavailable` |
| `stopped` | `pauseStepStopped` |
| `error` with any or no reason, and any outcome this build does not know | `pauseStepUnclear` ("Check the file") |

- `PausedCallStep.svelte` gets `conversationId`, `turnId`, `refreshKey`, like `ScheduledReplyServices.svelte`, and reads the saved turns. It shows something only when all of this holds: the turn is an assistant turn, the turn before it is a user turn with `sched {id, slot}`, and the turn id is `schedRecordKey(id, slot, <user turn>.at, PAUSE_ATTEMPT) + '/a'`. An ordinary scheduled reply uses another attempt number, so it never matches (#2611 stays open).
- For each stored step it shows the file (`summary`, or the tool name when empty) as text inside `<bdi>`, and the sentence. Not as markup.
- `UtilityScreen.svelte` renders it above `ScheduledReplyUndo`, and leaves out the empty `utility-turn-text` block for an assistant turn that is finished, has no text and is such a turn. All other turns render as before. The Undo control is untouched.

### Stage 3: the answer window (H4 to H7)

Files: `src/ts/alert.ts`, `src/lib/Others/ToolApprovalPrompt.svelte`, `src/lib/Others/AlertComp.svelte` (types only, if needed), `SC/nodeRunnerTransport.ts`, `SC/pausedCall.ts`, `SC/pauseAnswer.ts` (new), and their tests.

- `nodeRunnerTransport.pauseAnswer(key, body)`: `POST /api/schedule/pauses/:key/answer` through the same private `call`.
- `pausedCall.readQuestion(answer)`: a second reader beside `readFullPause`, which stays as it is. It returns `gone` (404, or an entry of class `dropped`), or for a live entry `{state, answer, question, expired, expires, auth: {epoch, grants}, pause}`; null for anything unclear.
- `ToolApprovalView` gains three optional members: `laterLabel` (a last button that answers `later`), `notes: string[]` (lines above the buttons, `role="note"`), `onceBlocked` (Allow once is not offered). Without them the window renders exactly as today.
- `alertPausedCall(view)` in `alert.ts` uses the same prompt type `toolApproval` with `cancelAnswer: 'later'` and returns `once`, `always` (only if offered), `deny` or `later`; anything else is `later`. This keeps the queue, the guard against a double press, Escape, Back and focus handling. `alertToolApproval` is unchanged and still denies on close.
- `pauseAnswer.answerQuestion(key)` returns when the person is done with the question:
  1. Read the entry. Not readable: toast `pauseReadFailed`, stop. Gone: toast `pauseOver`, stop. Not waiting or expired: toast with the words of that state, stop.
  2. Build the view **fresh**. From the stored `ask.view` take only what describes the change (`action`, `folder`, `instructionTarget`, `replacement`). Add `server` from `describeServer(ask.url)`, `summary` from `ask.summary`, `run` = schedule name and assistant name. Stored `offerAlways`, `offerRun`, `offerServer`, `changeLimit`, `capReached` and `autoReason` are dropped. Set `assistantFolder: true`, `runClass: 'folder-write'` (they word the button). Offer "always" only when all of this holds: the stored view has `runClass: 'folder-write'`, `auth.epoch` is not null, and `readFileChangesGrant(assistant)` answers false. The gate stores that `runClass` only for a change the setting can cover; a change without an Undo copy or of a runnable file has none, and there "always" would promise what the setting does not do. The stored member is used only to withhold the button, never to give it. When offered, `changeLimit` comes from `readFolderChangeLimit()`, so the existing sentence on what "always" covers is shown.
  3. `auth.epoch === null`: show `pauseFolderOff(assistant)` and `onceBlocked`; only Deny and Decide later remain. The person turns the folder on and opens the question again, so the change is always shown before it is allowed (H7).
  4. `question > 1`: show `pauseAskAgain`.
  5. `later`: nothing is sent.
  6. `deny`: post `{question, d: 'deny'}`. `once`: post `{question, d: 'once', auth}` with the `auth` of this same read.
  7. `always`: call `setFileChangesGrant(assistant, true)` first. Not ok: nothing is posted, back to 1 with `pauseSendFailed`. Ok: read again. Post `once` with the new `auth` only if the entry still waits, `question` is the same, `epoch` is equal, and `grants` is exactly the shown value plus 1. Otherwise back to 2 with `pauseAskAgain`.
  8. 200: done. A 409: back to 1 with `pauseAskAgain`. Any other status or no response: back to 1 with `pauseSendFailed`. An answer that did arrive is then seen as "allowed" or "denied" in step 1 and nothing is sent twice. `pauseAskAgain` and `pauseSendFailed` are lines in the window that step 1 opens again, never toasts, so they appear only when the question still waits.
- Every repeat waits for a person's press, so there is no loop. Answers go to the server, so a page whose own saving is parked can still answer.

### Stage 4: the watcher, the notice, the notification, the list (Q4, Q5, Q6)

Files: `SC/pausedQuestions.svelte.ts` (new), `SC/pauseWatch.ts` (new), `SC/pauseNotify.ts` (new), `SC/scheduledRunBoot.ts` (only `bootNodeViewer`), `src/lib/Setting/Pages/ScheduledRunsSection.svelte`, and their tests.

- **`pausedQuestions.svelte.ts`**, light like `heldRunChanges.svelte.ts` (imports the language table and the toast host only). It holds the rows `{key, id, name, state, answer, question, expired, expires}` and the one staying task toast.
  - The toast counts the questions that wait, are not expired and were not closed: title `pauseNotice(count)`, line = name of the one that ends first, button `pauseAnswer` opens that one. When it is answered the toast moves to the next one, or ends.
  - Closing the toast marks the shown questions (`key` + `question`) as closed for this page's life. The Settings list still shows them. A reload, or a question asked again, shows the notice again.
- **`pauseWatch.ts`**, imported on demand by `bootNodeViewer` when `schedulePauseCapable()` says yes, stopped through `stopNodeTriggers`. The runner page never loads it. It is the only caller of `GET /api/schedule/pauses` for display.
  - It reads at boot, when the schedule state's revision moves (`onNodeStateRevision`), when the page becomes visible, and after an answer.
  - Visible with at least one known question: every 10 s. Visible with none: no timer, because a new pause moves the revision and the 5 s notice viewer already sees that.
  - Hidden: every 60 s, only while a readable, not paused `run` item has `runPauseOf(raw) !== null` or a question is known. Otherwise no timer.
  - That condition is a function over `DBState.db` and the known rows. It is asked each time the page becomes hidden, once at start if the page starts hidden, and again after each hidden tick before the next timer is set. Its answer is never kept from page start: a pause chosen in this page life counts as soon as the page is hidden, and the timer ends once the last pause schedule and question are gone.
  - A hidden tick does one GET, fills the state and may post the notification. It starts no intake, no drain and no state read.
  - A failed read changes nothing: the known rows stay.
  - When a known question disappears while the page is visible it calls `runIntake('report')`. A landing does not move the revision, so without this the conversation line would come only at the next visit.
  - `answer(key)` loads `pauseAnswer` on demand, allows one window per question at a time, and reads again afterwards.
- **`pauseNotify.ts`**: for a question that waits and is not expired, when `canNotify()` says yes: `new Notification(pauseNotice(1), {body: name, tag: 'risu-pause-' + key})`. The name is `noticeName(blob.text)`.
  - The key is remembered in `localStorage` (last 64) only after the constructor succeeded, and checked before. That covers reloads and several tabs; the shared `tag` covers two tabs posting at the same moment. It is remembered by key alone, so a question asked again gives no second notification.
  - A constructor that throws calls the existing `markNotificationThrew()`.
  - A click focuses the window and opens the question. The notification is closed when the question no longer waits.
  - `pauseNoticesPossible()` says for the card: secure page, not a phone, permission `granted`. It does not use `canNotify()`, which is also false for passing reasons.
- **Settings list**: under each schedule, one line per question of that schedule, with the words of the "One story" table and an Answer button only while it waits. It reads the state module; it has no timer of its own for this. Opening the section asks `pauseWatch` for one read.
- `pageCanNotify.ts`, `scheduleToolReport.ts`, `scheduleRestoreClear.ts`, `FolderUndoPanel.svelte` and `toolLoop.ts` are not edited (#2192, #2951).

### Stage 5: the card and the switch (Q1, Q2, Q3, Q15)

Files: `SC/runCommands.ts`, `SC/scheduleToolHost.ts`, `src/lib/Utility/ScheduleRunCard.svelte`, `SC/scheduledRunBoot.ts` (only `bootNodeRunner`), their tests, `SC/tests/nodeRunnerBoot.test.ts`.

- `bootNodeRunner`: `pauses: () => createNodePauseSeams(tickets)` in `runnerSeams.nodeRunner`. The seam answers null on a server without the capability, and the run then behaves as deny.
- `scheduleToolHost.pauseAvailable()`: `schedulePauseCapable()`, false on any page that is not a Node page.
- `RunAuthorityInput.onException` becomes `ScheduleOnException | 'pause'` and gains optional `pauseHours: number`. `RunFields` gains the pause choice and its hours, both from `runPauseOf`. **`runOnExceptionOf` stays as it is**: it still reads `pause` as `deny`, because the runner's policy for every other step depends on it.
- What a save writes:

| Case | `onException` | `pauseHours` |
|---|---|---|
| pause was stored, hours not touched | `pause` | not touched, whatever is stored |
| pause newly chosen, or hours changed | `pause` | the shown value |
| another choice picked | that choice | deleted |
| tools turned off | deleted (as today) | deleted |
| the page sets no authority | not touched | not touched |

- The card, in order. "Available" means `pauseAvailable()` and `fileOperationsAvailable()` both say yes; a server without the workspace engine has the first but no File operations switch to turn on. "Pause in force" means: available, "May use tools" on, File operations on, and pause selected. Only then can a run pause (P17).
  - Pause available and File operations on: the choice is enabled (while "May use tools" is on, like the other choices).
  - Pause available, File operations off: the choice is shown disabled, with `cardPauseFilesOff` while "May use tools" is on. If it was selected it stays selected, and a save keeps it.
  - Pause not available: the choice is not shown, except when `pause` is stored; then it is shown selected and disabled, and a save keeps it.
  - With pause in force: `cardPauseNote`, and a `cardPauseHours` select with the five choices. A stored other valid value is one more option and stays selected. A stored invalid value shows as 1 day, which is how the runner reads it, and is not rewritten.
  - Picking pause calls `requestNotifications()` in the change handler itself, without waiting for anything first (browsers want the press), once per opened card, and only on a secure page that is not a phone. Opening a card with a stored pause asks nothing.
  - `cardPauseInAppOnly` while pause is in force and `pauseNoticesPossible()` is false. It is read when the card opens and again when the permission request has been answered; it is not shown while the browser's question is open.
  - The limits line under File operations: `cardFilesLimitsPause` with pause in force, else `cardFilesLimits` as today. The card keeps the two numbers of `fileOperationLimits()` and derives the text, so changing the choice changes the line at once without a new read. A stored pause that is not in force shows the old line, which is then true: such a run behaves as "Skip it and report".
  - Save waits for this answer as it already waits for the other host answers.

### What the gate does with each limit (F1)

From `previewWrite` (`folder/folderGate.ts`), `tierMissReason` and `isPausableReason` (`mcp/unattended.ts`) and the unattended branch of `toolAuthorize.ts`:

| Change | Reason from the gate | Without pause | With pause in force |
|---|---|---|---|
| Past the change limit of the run | `change-limit` | refused | asked about |
| Program or script file (name, execute bit or `#!`), also a move of one | `runnable-name` | refused | asked about |
| Move of a file over 5 MB (`FOLDER_UNDO_BLOB_MAX`): no Undo copy | `no-undo-copy` | refused | asked about |
| Write or edit of a file over the size limit | none: the preview answers "too large" (`error`) before the approver | not made | not made, never asked |
| Undo switched off or unusable | `no-undo-copy` | refused | asked about |
| No saved approval | `no-row` | refused | asked about |
| Delete, or an instruction file such as `AGENTS.md` | `class` | refused | refused |
| Approval log not writable | `log-unwritable` | refused | refused |

The preview's own limit for a write or edit is 1 MiB, so "files over 5 MB can't be edited" is true; that files between 1 and 5 MB fail too is as today in both modes.

### Strings (English; all under `scheduledRuns`)

| Key | Text |
|---|---|
| `cardExceptionPause` | Pause and ask me |
| `cardPauseNote` | The run stops at the first file change that needs your approval and gives no reply. If you allow it, only that change is made. Other steps that aren't allowed are skipped and reported. |
| `cardFilesLimitsPause(changes, megabytes)` | These always need your approval: any change after the first {changes} in a run, program or script files, and moves of files over {megabytes} MB. Files that large can't be edited. Files are never deleted. (With a limit of 1: "any change after the first in a run") |
| `cardPauseFilesOff` | Turn on File operations to use this. |
| `cardPauseHours` | Time to answer |
| `cardPauseHoursOption(hours)` | 1 hour / 6 hours / 1 day / 3 days / 7 days; other values in hours |
| `cardPauseInAppOnly` | Notifications are off here, so you'll see waiting questions only inside the app. |
| `pauseNotice(count)` | A scheduled run is waiting for your answer / {n} scheduled runs are waiting for your answer |
| `pauseAnswer` | Answer |
| `pauseWaitingUntil(when)` | Waiting for your answer until {when} |
| `pauseAllowed` | Allowed. Waiting for the server to make the change. |
| `pauseDenied` | Denied. The change won't be made. |
| `pauseExpired` | The time limit has passed. The change won't be made. |
| `pauseOver` | This question is no longer open. |
| `lastPaused(when)` | Last: stopped to ask you {when} |
| `pauseLater` | Decide later |
| `pauseAskAgain` | Something changed since you last saw or answered this. Check it and answer again. |
| `pauseSendFailed` | Couldn't send your answer. Try again. |
| `pauseReadFailed` | Couldn't load the question. Try again. |
| `pauseFolderOff(assistant)` | To allow this, first turn on {assistant}'s workspace in its settings. |
| `pauseDroppedRestore` | A question from a scheduled run was removed because a restore was started |
| `pauseStepRan` | Change made after you allowed it. |
| `pauseStepDenied` | Not changed. You denied it. |
| `pauseStepLate` | Not changed. The time limit passed first. |
| `pauseStepMismatch` | Not changed. The file, or the way to undo the change, is no longer as it was when you were asked. |
| `pauseStepRevoked` | Not changed. Permissions changed after you allowed it. |
| `pauseStepUnavailable` | Not changed. The server couldn't make the change. Run the task again. |
| `pauseStepSchedule` | Not changed. The schedule was paused, edited or deleted, or its assistant, preset, model or conversation changed. |
| `pauseStepFolder` | Not changed. The assistant's workspace is off or unavailable. |
| `pauseStepStopped` | Not changed. The run was stopped. |
| `pauseStepUnclear` | This change failed or was cut off, and the file may have changed. Check the file. |
| `pauseStepBecause(reason)` | Not changed: {reason}. |

32 keys; three have count or unit forms, about 35 texts. The notification uses `pauseNotice(1)` as its title. `cardFilesLimits` keeps its text.

### Every string against its states

Method: read, for each string, the condition that shows it and each reason mapped to it at `0c8169043`.

| String | States it was checked against | Result |
|---|---|---|
| `cardExceptionPause` | enabled; disabled (tools off, files off, not available) | true |
| `cardPauseNote` | pause in force; not in force (files or tools off, server without the feature) | false when not in force, so shown only in force. Refused steps (deletes, instruction files) are "skipped and reported": pause reads as `deny` |
| `cardFilesLimitsPause` | each row of the gate table; limit 1 and more; pause not in force | true in force; not shown otherwise |
| `cardFilesLimits` (existing) | deny, skip, notify; stored pause not in force | true, unchanged |
| `cardFilesNote`, `cardToolsNote`, `cardExternalWarning` (existing, on the same card) | pause in force | true: the workspace must be on, saved permissions still apply, and server calls never pause |
| `cardPauseFilesOff` | files off with tools on; tools off (the switch is disabled); no File operations on this server | shown only in the first |
| `cardPauseHours`, `cardPauseHoursOption` | five choices; stored 5 or 48; stored invalid value | true: an invalid value shows as 1 day, as the runner reads it |
| `cardPauseInAppOnly` | permission denied; dismissed or never asked; insecure page; phone; question still open | "off" is true in the first four; not shown in the last |
| `pauseNotice` | one or several questions that wait and are not expired; toast and notification | true: a run has one question at most |
| `pauseAnswer`, `pauseLater` | waiting; workspace off; asked again | true |
| `pauseWaitingUntil` | waiting; waiting again after a permission change | true |
| `pauseAllowed` | allowed, not started; running; running past the time limit | true with the order of words above |
| `pauseDenied` | denied; denied and past the time limit | true |
| `pauseExpired` | never answered; allowed in time but not started | r1 text misleading in the second; changed |
| `pauseOver` | landed; removed; dropped by a restore | true |
| `lastPaused` | question open; answered; landed | true, it says what the run did |
| `pauseAskAgain` | approval voided by a permission change; answer refused because the permissions or the question moved; "always" that no longer matches | true. Answered elsewhere: not shown, step 1 shows that state's words |
| `pauseSendFailed` | refused by a locked or failing server; no response; the "always" setting not saved | true while the question still waits, the only time it shows |
| `pauseReadFailed` | no response; an entry this build can't read | true |
| `pauseFolderOff` | `epoch` null: the server has no epoch for the assistant only while its workspace is off | true |
| `pauseDroppedRestore` | open, answered or running question of an older restore generation | true |
| `pauseStepRan` | edit; new file; move; allowed with once or always | r1 "Changed" did not fit a move; changed |
| `pauseStepDenied` | `denied` / `user` | true |
| `pauseStepLate` | never answered; allowed in time but not started | r1 text false in the second; changed |
| `pauseStepMismatch` | file changed, created or replaced since; Undo copy no longer possible | true |
| `pauseStepRevoked` | permissions changed, or the workspace turned off, after the start | true |
| `pauseStepUnavailable` | folder tool, server or saving not available; conversation busy; the file is gone or the text to replace is not in it; sent and refused without a reason; unknown reason | r1 text off where the call was sent; changed |
| `pauseStepSchedule` | each condition of `resumeCheck`: schedule deleted, paused, edited, turned on again, tools or files off; another assistant; preset deleted or unusable; model or its connection changed; conversation deleted, read-only or in a workspace | r1 text false for the last groups; changed. For a deleted schedule or conversation the intake's toast shows instead |
| `pauseStepFolder` | workspace off; folder missing or replaced | r1 "didn't answer" did not fit a missing folder; changed |
| `pauseStepStopped` | stopped by the user, by the time per run, or by scheduled runs turned off | true |
| `pauseStepUnclear` | the write failed; cut off after it was sent; claim lost; an outcome only a newer build writes | true for the first three; cautious for the last |
| `pauseStepBecause` | reachable reasons: `tools-off`, `files-off`, `class`, `log-unwritable`, `workspace-full`, `refused` | each existing word reads right after "Not changed:" |

### One PR or two?

**One.** Size (INFERRED): 700 to 1,000 application lines, 900 to 1,300 test lines, 35 texts in 8 languages. Stages 1 to 4 do nothing without stage 5, so a first PR would ship screens nobody can reach and could not be tried by hand. If the diff grows past about 2,500 lines, the clean cut is before stage 5; both parts must then be in the same release.

## Expected files

New: `SC/pauseAnswer.ts`, `SC/pauseWatch.ts`, `SC/pauseNotify.ts`, `SC/pausedQuestions.svelte.ts`, `src/lib/Utility/PausedCallStep.svelte`, and tests `SC/tests/pauseAnswer.test.ts`, `SC/tests/pauseWatch.test.ts`, `SC/tests/pausedQuestions.svelte.test.ts`, `src/lib/Others/tests/toolApprovalPausedCall.svelte.test.ts`, `src/lib/Utility/tests/PausedCallStep.svelte.test.ts`.

Changed: `server/node/scheduleOutbox.cjs`, `server/node/schedulePauses.cjs`; in SC `scheduledRunBoot.ts`, `nodeRunnerTransport.ts`, `pausedCall.ts`, `runCommands.ts`, `runCopy.ts`, `runNotices.ts`, `nodeOutboxDrain.ts`, `scheduleRecordKey.ts`, `scheduledRun.ts`, `scheduleToolHost.ts`, perhaps `runNowAction.ts`; `src/ts/alert.ts`; `ToolApprovalPrompt.svelte`, `ScheduleRunCard.svelte`, `ScheduledRunsSection.svelte`, `UtilityScreen.svelte`; `src/lang/*.ts` (8 files); existing test files named in "Required tests".

## Invariants and compatibility

- I1. A change is never allowed by anything but a press on Allow once or Always. Closing, Escape, Back, a withdrawn window and an unknown answer send nothing.
- I2. A posted `once` carries the `question` and `auth` of the read whose window the person pressed. The only exception is "always", under the four conditions of stage 3, step 7.
- I3. A stored offer never becomes a button by itself; "always" also needs the two fresh reads of stage 3, step 2.
- I4. At most one notification per question on one browser profile; never a file name, path or content in it.
- I5. A hidden page does nothing new except the 60 s read, and that only while Q6 holds.
- I6. An edit that does not touch the pause choice or its hours leaves both members byte for byte.
- I7. `runOnExceptionOf` reads `pause` as `deny`.
- I8. The approval window of a chat is unchanged, including that closing it denies.
- I9. The file name in the conversation line, the schedule name and the assistant name are text, never markup.

**The stored format becomes permanent with stage 5 (MC-350).** What becomes permanent: `onException: 'pause'` and `pauseHours` on the schedule item, the files in `save/__schedule-pauses/`, and the `paused-call` landing records. This plan adds no member to any of them.

| Version | A schedule with `pause` and `pauseHours` |
|---|---|
| 0.1.3 | Has no scheduled runs. The members are in a list it does not act on. |
| 0.1.4, 0.1.5 page, not edited | The schedule stays readable, runs as "skip it and report", and shows that choice. Both members stay stored. |
| 0.1.4, 0.1.5 page, edited there | The save writes the shown choice, so `pause` becomes `deny`. `pauseHours` stays behind without effect; when pause is chosen again here, the card writes the shown value over it. Nothing else is lost. The user must choose pause again. |
| 0.1.4, 0.1.5 server | Ignores the question files and keeps them (B1). No capability, so a current page does not offer the choice and keeps a stored one. |

Upstream `.bin`: nothing changes; schedules are fork-only data and this plan adds no field.

## Acceptance scenarios

- S1. Edit a schedule on a current server, turn on tools and File operations, pick "Pause and ask me". The browser asks for the notification permission once. "Time to answer" shows 1 day. Pick 6 hours, save, open again: pause and 6 hours are shown.
- S2. The schedule runs, and wants to change `note.txt` without a saved approval. In another tab, within about a minute, a notification says "A scheduled run is waiting for your answer" with the schedule's name. No second one comes after a reload or from a second tab. No "failed" appears.
- S3. The user closes the notice. Settings > Scheduled runs still shows "Waiting for your answer until ..." with Answer.
- S4. Answer opens the window with the file and the difference. Escape: the question still waits. Open again, Allow once: the row says "Allowed ...". Within about a minute the file is changed, and the conversation shows the message, `note.txt`, "Change made after you allowed it." and Undo.
- S5. Deny: the row says "Denied ..."; the conversation shows `note.txt` and "Not changed. You denied it."
- S6. "Always for this assistant": the assistant's file-changes setting is on, the change is made, and the next run of the schedule changes files without asking.
- S7. The assistant's workspace is off: the window says to turn it on and offers no Allow. After turning it on and opening the question again, Allow works.
- S8. Two tabs show the same question; it is denied in one and then allowed in the other: the second tab says it was denied and nothing is changed.
- S9. The time passes with no answer: the row says so, then the conversation shows "Not changed. The time limit passed first."
- S10. A restore starts while a question waits: the user is told a question was removed. If a run of the same time slot then wants to pause, it is not lost silently: the run finishes and reports the skipped step.
- S11. On a server without the feature: the choice is not offered. A schedule that has it stored is edited (only its time) and saved: `pause` and the hours are still stored.
- S12. File operations off: the choice is shown, disabled, with the reason.
- S13. Notifications blocked: the card says questions are seen only inside the app, and the notice and the list still work.
- S14. With tools and File operations on, the card says that changes past the limit, script files and moves of large files need approval while "Pause and ask me" is selected, and that they are refused with any other choice.
- S15. While a question waits, the user changes the model of the preset. The question ends; the conversation line names the model among the possible causes.

## Required tests

Class: RR = regression reproducer, all **DESIGNED, NOT DEMONSTRATED**, pre-fix base `0c8169043`. CG = compatibility guard, may pass before and after. NEW = new behaviour with no base to fail on; it counts only because the named mutant kills it. No diagnostic tests are required. SCT = `SC/tests`.

| Id | Sc. | Class | File and what it proves | Expected failure on the base | Fixture |
|---|---|---|---|---|---|
| T1 | S10 | RR | `SCT/schedulePausesServer.test.ts`: an outbox record made before a restore bump sits under the key; `create` with the new generation answers 409 `schedule-pause-conflict` and changes no byte. Two cases: (a) no entry file: none is written; (b) an entry file is also there: it and the record keep their bytes | answers 200 `exists` in both; in (b) it also removes the entry file | real `createOutboxRig`; record through the real `append`; entry through `buildPauseEntry`; (b) is what a `finish` leaves when the removal of the entry fails (`rec.fail('unlinkSync', ...)`, as in the existing P7 row), then the bump |
| T2 | - | CG | same file: with a deliverable record `create` still answers 200 `exists` and removes the entry | - | same |
| T3 | S10 | NEW | `SCT/nodeRunnerPause.test.ts`: over the real server with T1's record, the run ends `done` with the step reported, not `failed: paused` | base ends `paused` (also an RR if shown) | `nodeRunnerPauseRig` |
| T4 | S2 | RR | `SCT/runNotices.test.ts`: `failed`/`paused` shows no toast, and files changed earlier are still reported | toast "Scheduled run failed" | real event shape |
| T5 | S2 | RR | `SCT/runCopy.test.ts`: `lastLine` for `failed`/`paused` | "Last: failed ..." | ledger entry |
| T6 | S10 | RR | `SCT/nodeOutboxDrain.test.ts`: a dropped question uses its own words, a dropped reply the old ones | the question shows the reply words | listing from the real server module |
| T7 | S4, S5, S9, S15 | NEW | `SCT/runCopy.test.ts`: `pausedStepText` over every row of the stage 2 table, an unknown outcome and an unknown reason. The `refused`/`schedule` row pins the English text: it names the schedule, assistant, preset, model and conversation. The `expired` row does not speak of an answer. `pauseStateText` for deny, resuming past the limit, once past the limit, never answered | - | table |
| T8 | S4 | RR | `src/lib/Utility/tests/UtilityScreen.schedule.svelte.test.ts`: an imported landing (made by `scheduleIntake` from a `landingHeader`) shows `note.txt` and the sentence, and no empty text block | `note.txt` is nowhere on the screen | real landing header and intake |
| T9 | - | NEW | `src/lib/Utility/tests/PausedCallStep.svelte.test.ts`: an ordinary scheduled reply with a stored step, and a chat turn, show nothing; markup in a path is shown as text | - | same intake, attempt 1 |
| T10 | S4 | NEW | `src/lib/Others/tests/toolApprovalPausedCall.svelte.test.ts` with the real prompt queue: Escape, Back and "Decide later" answer `later`; Deny answers `deny` | - | view from `buildPauseEntry` |
| T11 | - | CG | same file: a chat approval still answers `deny` on Escape, and has no "Decide later" | - | - |
| T12 | S4, S5 | NEW | `SCT/pauseAnswer.test.ts`: once sends the shown `question` and `auth`; deny sends no `auth`; later sends nothing; permissions changed while the window was open: refused and shown again, not stored | - | **gate entry**: a run of the real gate (`nodeRunnerPauseRig`) stores the question; the answers come from the real `schedulePauses.cjs`. No `ask.view` is written by hand. If the rig's page store gets in the way of the real grants write, post the captured `ask` through the real `create` instead |
| T13 | S6 | NEW | same: always writes the grant before it posts and posts the new `auth`; the grant refused: nothing posted | - | gate entry for `a.txt`; the test first asserts its `runClass` is `folder-write`; real grants write |
| T14 | S6 | NEW | same: always with `grants` two higher, or another `epoch`: nothing posted, shown again with `pauseAskAgain` | - | same, a second grants write between |
| T15 | S8 | NEW | same: a 409 reads again and says how it ended; no response after the server stored it reads again, says "allowed" and posts nothing more | - | same, response dropped after the write |
| T16 | S7 | NEW | same: `epoch` null: folder words, no Allow, no always; deny still works | - | same |
| T17 | - | NEW | same: a stored view with all offers set shows none of them; always is offered for the plain change, and not when the setting is already on, nor for a runnable file or a change without an Undo copy | - | gate entries for `a.txt`, `run.sh`, and `a.txt` with the Undo index of a newer build (as in `unattendedPause.test.ts`); the "all offers" case is the first one edited like a newer writer's |
| T18 | S2 | NEW | `SCT/pauseWatch.test.ts`, hidden page: with a pause schedule one GET per 60 s and no intake, drain or state request; without one and with no question, no request. Started visible with no pause schedule, pause is then chosen through `createRun`, then the page is hidden: the timer runs. The schedule deleted while hidden: no request after the next tick | - | fake timers, listing from the real module |
| T19 | S2 | NEW | same: one notification per key over two watchers and a reload; its title and body hold neither the path nor content; `question` 2 posts none; an expired or answered question posts none | - | same, `Notification` stub |
| T20 | S2 | NEW | same: a constructor that throws does not mark the key as notified | - | same |
| T21 | S4 | NEW | same: a known question that disappears while visible asks the intake once; a failed read keeps the rows | - | same |
| T22 | S3 | NEW | `SCT/pausedQuestions.svelte.test.ts`: one toast for several questions; closing keeps the rows and does not come back on the next read; question 2 brings it back; the last answer ends it | - | rows |
| T23 | S3, S5, S9 | NEW | `src/lib/Setting/Pages/ScheduledRunsSection.svelte.test.ts`: words for each state, also `resuming` past the time limit ("Allowed"); Answer only while waiting; a question of another schedule is not shown | - | rows |
| T24 | S2 | NEW | `SCT/scheduledRunBootNode.test.ts`: the viewer starts the watcher only with the capability, and teardown stops it | - | existing rig, caps with `schedulePause` |
| T25 | S11 | RR | `SCT/runCommands.test.ts`: read the fields of an item with `pause` and `pauseHours: 5`, change the time, save: both members unchanged. Also with `pauseHours: 500` | saved as `deny` | item as the B1 rule reads it |
| T26 | S1 | NEW | same: the other rows of the "what a save writes" table | - | same |
| T27 | S1, S12, S14 | NEW | `src/lib/Utility/ScheduleRunCard.svelte.test.ts`: offered, disabled with the reason, not offered; the hours select only with pause; five choices; a stored 5 stays selected. Limits line: with pause in force it equals `cardFilesLimitsPause(20, 5)` and its text does not say "refused"; with `deny`, `skip` and `notify`, and after switching back from pause, it equals `cardFilesLimits(20, 5)`; with a stored pause on a server without the feature it is `cardFilesLimits` and `cardPauseNote` is absent; a limit of 1 reads "after the first in a run". No File operations on the server: the choice is not offered | - | existing seams plus `pauseAvailable` |
| T28 | S11 | RR | same: a stored `pause` on a page that cannot offer it is saved unchanged | sends `deny` | existing card rig |
| T29 | S1, S13 | NEW | same: picking pause asks once, also when picked twice; opening a stored pause asks nothing; the in-app line for `denied` and for an insecure page | - | permission stub |
| T30 | S2 | NEW | `SCT/nodeRunnerBoot.test.ts` (G1 changed): the boot supplies `pauses`; an entry that says pause and has a file write reaches `POST /api/schedule/pauses`; without the capability it runs as deny | base test G1 says the opposite | existing rig, `net.pauseCaps` |
| T31 | - | CG | existing `scheduleRunRule.test.ts` C1 (pause reads as deny), `scheduleModuleGraph.test.ts`, `utilityEagerGraph.test.ts`, `localeParity.test.ts`, `toolApproval*.svelte.test.ts` stay green without weakening | - | - |
| T32 | S14 | CG | `src/ts/process/mcp/tests/unattendedPause.test.ts`, two more rows that hold the card's words to the gate: a `folder_move` of a file over `FOLDER_UNDO_BLOB_MAX` reaches the approver with `no-undo-copy`; a `folder_write` over an existing file of that size never does and changes nothing | - | the file's own real-gate harness |

Hand check before merge (local Node server, invented data, fake model): S1 to S7, one time with the page in a background tab. Not covered by any test: how browsers slow down hidden tabs.

## Mutants to kill

| # | Mutant | Test that must fail |
|---|---|---|
| M1 | `create` treats `dropped` as landed again | T1, T3 |
| M2 | `create` refuses for `deliver` too | T2 |
| M3 | `create` calls `releaseLanded` before it refuses | T1 (b): the entry file is gone |
| M4 | the `paused` return in `runNotices` is removed | T4 |
| M5 | that return is placed before the report on earlier changes | T4 |
| M6 | `lastLine` ignores the reason | T5 |
| M7 | the drain uses the reply words for a question | T6 |
| M8 | `error` is worded as "Not changed" | T7 |
| M9 | an unknown outcome is worded as changed | T7 |
| M9b | `pauseStepSchedule` names the schedule only | T7 |
| M9c | `pauseStateText` asks for expiry before `resuming` | T7, T23 |
| M10 | the conversation line accepts any attempt number | T9 |
| M11 | the path is rendered as markup | T9 |
| M12 | `cancelAnswer` of the paused window is `deny` | T10 |
| M13 | the paused flow posts a deny for `later` | T12 |
| M14 | `once` is posted with an `auth` read after the press | T12 (permissions change while the window is open: 409 expected, not stored) |
| M15 | always posts before it writes the grant | T13 |
| M16 | the "exactly plus 1" check becomes "at least plus 1" | T14 |
| M17 | the epoch comparison is dropped | T14 |
| M18 | no re-read after an unclear response; the answer is simply posted again | T15 |
| M19 | `onceBlocked` ignored | T16 |
| M20 | the stored offers are spread into the view | T17 |
| M20b | "always" ignores the stored `runClass` | T17 |
| M21 | the hidden timer runs without a pause schedule | T18 |
| M21b | the pause condition is read once at start | T18 |
| M22 | a hidden tick runs the visible pass | T18 |
| M23 | the notified key is not stored | T19 |
| M24 | the notified key is stored with the question number | T19 |
| M25 | the notification body uses `ask.summary` | T19 |
| M26 | the key is stored before the constructor | T20 |
| M27 | no intake when a question disappears | T21 |
| M28 | a failed read clears the rows | T21 |
| M29 | closing the notice is forgotten at the next read | T22 |
| M30 | Answer is shown for an answered question | T23 |
| M31 | the watcher starts without the capability | T24 |
| M32 | `readRunFields` gives `deny` for a stored pause | T25, T28 |
| M33 | an untouched save writes the shown hours | T25 (`pauseHours: 500`) |
| M34 | leaving pause keeps `pauseHours` | T26 |
| M35 | File operations off drops the stored choice | T27 |
| M35b | the limits line stays `cardFilesLimits` with pause in force | T27 |
| M35c | the limits line and `cardPauseNote` follow the selected choice only, not "in force" | T27 |
| M36 | permission is asked when the card opens | T29 |
| M37 | the boot leaves out `pauses` | T30 |

## Risks and trade-offs

Risks to watch:
- `ToolApprovalPrompt` is shared with chat approvals. The new members are optional, and T11 and T31 guard the old behaviour.
- "Always" writes the grants file, which voids an earlier "Allow once" that has not run yet. The server then asks that question again (MC-14704). The user sees `pauseAskAgain` and answers once more.
- Rejected: a fourth poller in the Settings list; making the 5 s viewer run hidden (it would bring all its other work along); a dialog of its own (it would need its own queue, focus and Back rules).

Known limitations, one line each (none blocks under MC-16770 and MC-16771):
- Another browser or computer shows its own notification for the same question.
- A browser may slow down, freeze or discard a hidden tab; then the notification comes later or not at all (#2459).
- If the server's capabilities cannot be read at page start, that page does not watch until it is reloaded.
- If pause is chosen on another device while this page is already hidden, this page starts checking once it has been visible again.
- A stored pause on a page that cannot offer it is shown disabled without an explanation.
- Question files written by a newer version are kept but not listed.
- A question ends, answered or not, when the schedule is paused, edited, deleted or turned on again, or when its assistant, preset, model (or the model's connection) or conversation changes meanwhile (B1). The conversation line names these causes together, not the exact one; for a deleted schedule or conversation the existing toast shows instead.
- A change whose text is over 128 KB can't wait (B1); the run skips and reports it instead of asking.
- Files the run changed before it paused are reported with the existing "stopped after changing" notice.
- With up to eight questions on a folder that does not answer, the results can take about 8 minutes (H9); the row says "Waiting for the server" meanwhile.
- If "always" was saved but the answer did not arrive, the setting stays on and the question is shown again.
- A question asked again gives the notice but no second system notification (one per pause, MC-14707).
- Editing the schedule on a 0.1.4 or 0.1.5 page turns pause into "Skip it and report".

## Premises

READ at `0c8169043` unless noted:
- P1. `create()` answers `exists` for any record under the key, after the generation check: `server/node/schedulePauses.cjs` `create`; `has`, `readHead`, `classifyRecord`, `contextOf` in `scheduleOutbox.cjs`. REOPENED.
- P2. `postPause` maps a 4xx other than 423, `schedule-outbox-stale` and `schedule-rev` to `refused`, or `unclear` after an unclear try: `SC/pausedCall.ts`. REOPENED.
- P3. The answer route compares `question`, state, expiry and `auth`, and answers 409 `pause-state` or `pause-folder-off`: `answer` in `schedulePauses.cjs`. REOPENED.
- P4. `setFileChangesGrant` writes the grants file once per call; one write raises `auth.grants` by 1: `nodeWorkspace.ts`, `addFolderTierGrant`. REOPENED.
- P5. Only `folder-write` calls reach the approver: `toolAuthorize.ts`, the `isPausableReason` branch. REOPENED.
- P6. The stored view has no `server`, `summary` or `run`: `toolApproval.ts` `askToolApproval`, `toolAuthorize.ts`. REOPENED.
- P7. The approval prompt closes with the prompt's own `cancelAnswer`, for Escape, Back and withdrawal: `alertPrompts.ts`, `alertBack.ts`. `updateOffer` already uses `later`. REOPENED.
- P8. The 5 s viewer runs only while visible, and a revision move reaches `onNodeStateRevision`: `scheduleNoticeViewer.ts`, `nodeStateRevision.ts`. REOPENED.
- P9. An answer, claim, expiry, finish or outbox append does not move the state revision: `schedulePauses.cjs`, `scheduleOutbox.cjs`. REOPENED.
- P10. The paused run uses attempt 6 and settles `failed`/`paused`; the intake builds ids `<key>/u` and `<key>/a` with `at` = slotAt: `scheduledRun.ts`, `scheduleIntake.ts`. REOPENED.
- P11. The runner ends a question, answered or not, as `refused`/`schedule` for every refusal of `resumeCheck` in `scheduledRun.ts`: the schedule is gone, paused, edited or armed again, or lost tools or files; the conversation is gone, read-only, in a workspace, or belongs to another assistant; the preset is gone or unusable; the model's target changed (`scheduleArmHashInput` with `scheduleRunModel`); or the runner's saved data was replaced (its stamp). Checks at the claim and at the authority read give the same reason. REOPENED.
- P12. 0.1.3 (`e69ebe03e`) has no schedules folder; 0.1.4 (`5c72b686f`) and 0.1.5 (`038304591`) read any unknown `onException` as `deny`: `scheduleRunRule.ts` at those commits. REOPENED. The local tag `v0.1.4` is an old upstream tag from 2023; do not use it as the release.
- P13. `canNotify()` keeps its Node behaviour in #2192: read from the branch diff. REOPENED.
- P17. With File operations off a run never pauses: `unattendedGate` answers `files-off` before the approver, and `isPausableReason` does not hold it: `mcp/unattended.ts`. REOPENED.
- P18. The gate table of F1: `previewWrite` in `folder/folderGate.ts` (only a move or delete can be without a copy because of its size; a write or edit over 1 MiB stops as an error), `folderRunnable` and `readFolderChangeLimit` (1 to 50) in `folder/folderTier.ts`, `tierMissReason` and `isPausableReason`. REOPENED.
- P15. The first run stores `runClass: 'folder-write'` for a coverable change and none for a script file: executed by the Gate 1 reviewer over the real gate and server (`g1-r1.md`), in a workspace folder; for an assistant folder by reading the same branch of `toolAuthorize.ts`. The hand check S6 covers the assistant folder.

INFERRED:
- P14. Browsers let a 60 s timer run in a hidden tab most of the time. Not measured.
- P16. The size estimate. INHERITED FROM SIZING, and my file count agrees.

One fact differs from the sizing packet: fact 13 leaves out `workspace-off`, `folder-missing` and `mismatch` for a lost undo copy as outcomes that need their own words; the stage 2 table has them.

## Open items

- Open product questions: 0.
- Proposed decisions for the PR's MC file, if the session wants them recorded: "the notice, once closed, comes back after a reload or when the question is asked again" and "a question asked again gives no second system notification" (both Kind: product ruling, both follow from MC-16781 and MC-14707; no new choice).
- For the Orchestrator: stage 1 changes B1's stored-question contract, so its review goes to `opus-reviewer`. The answer flow of stage 3 enforces an approval; I advise the same for it.
- For the Orchestrator: #2192 may merge first. Rebase before stage 4; the plan only calls `canNotify()` and `markNotificationThrew()`.
