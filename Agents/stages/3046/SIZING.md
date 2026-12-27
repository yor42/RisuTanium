# #3046 sizing: a desktop schedule pauses at a file change and asks

Date 2026-12-28, source d8039ef2d. Written by the ticket session from the code named here. Tier 2 (MC-350: a new saved file). S = `src/ts/process/utility/schedules`. Line numbers of estimates are application lines without tests.

## What the ticket needs

MC-17055 (product ruling): "The run waits for your answer, with a Windows notification, and then goes on." The behaviour of the Node server applies: MC-16410 to 16419, 16780 to 16787, 16910 to 16918. MC-17084 and MC-17085: no new maximum for a run; the limits of the pause itself are the server's. Only file changes pause; deletes are L50 of #3058. MC-17071 and 17072: with auto-approve on nothing pauses.

## How it works on the server

- `pauseApprover` in S/scheduledRun.ts stores the call (`buildPauseEntry`, S/pausedCall.ts) and ends the run `failed: paused`. `resumeWaiting` runs before the due slots of every pass, takes at most one answered entry, claims it, runs the recorded call through the normal gate (`runResume`), then goes on (`continueRun`) or lands. A Deny goes on without the change (`runDenied`).
- `NodePauseSeams` (S/nodePauses.ts) is the whole contract with the store: create, list, read, claim, finish, proceed, again, chargeDay, hold, release, goesOn. Every call answers `{ status, body }`.
- `server/node/schedulePauses.cjs` (909 lines) is the store: states waiting, answered, resuming, continuing; 8 entries; 1 h to 7 days; 3 questions for one run; the size limits; one-time claim; `dropped` after a restore; an unreadable entry is kept and never acted on. An approval counts only while `grantsRevision` and `epochOf(assistant)` are those the window showed; otherwise the question is asked again with the next number.
- `finish` appends a landing record to the outbox and removes the entry in one step. A page imports the record (`importOccurrence`, S/scheduleIntake.ts) as a user turn `<key>/u` and an assistant turn `<key>/a`, with `scheduledPairOf`, `runStepsOf` and `importScheduledPair`.
- The page side is S/pauseWatch.ts (reads, notice, notification, answer), S/pauseAnswer.ts, S/pauseNotify.ts, S/pausedQuestions.svelte.ts and the notice of S/nodeOutboxDrain.ts for entries a restore dropped.

## What stands in the way on the desktop

1. **One seam means three things.** `seams.nodeRunner` is delivery to the outbox, the pause and "no turn is appended". The pause functions take a `NodeRunnerSeams` and use its `baselineStamp`, `outboxFull`, `restoreGen` and `waitingReplies`. In `produce`, `node !== undefined` chooses the delivery (`part.deliver`), where the usage is counted, `schedLast` and whether the request adds the schedule's message (`part.userText`).
2. **The user turn is already in the conversation.** A desktop run appends it at the start (`runClaimed`), the server's run does not. So a continuation must not import a second user turn, `schedLast` fails when the user has written in between, and the request must hold the schedule's message with the note of what was done exactly once.
3. **No outbox.** The landing (a reply, or a line that says what became of the change) must go straight into the conversation, be covered by a save (`saveAndWait`), and only then may the entry go. The ids `<key>/u` and `<key>/a` make a repeat harmless (`exists`).
4. **Approval binding.** On the server an approval is bound to the grants file's revision and the folder switch. On the desktop the permissions are the native folder grants (`listFolderGrants`, `FolderGrantView`) of the assistant, with durations, rights and `always`. A value must be derived from them that changes when the assistant's permission for that folder changes. "Always" in the window writes the server assistant's file-changes setting (`setFileChangesGrant`); here it must be the folder grant's own `always` (`setFolderGrantAlways` needs a handle of an open run) or not be offered.
5. **Folder handles.** `RecordingRunLoop.close` ends the native run and the count of `folderGrantRunStarted`. The first part closes on every end already. `runResume` builds its own loop and `continueRun` another: each must close what it opened, on every end, a throw included. While a question waits nothing may be open, or Undo and folder changes for that assistant are blocked.
6. **The gate.** `callTool(recorded.tool, args, { mcpURL: 'internal:folder' })` must reach the same granted folder; the arguments name it. `approve`, `authorityCeiling` and `pre` exist in the shared path; no desktop test covers them.
7. **The day and the ledger.** `chargeScheduleDay` works on the state file through the Node backend; whether the desktop's state-file port reaches the same function must be checked. The boot pass must not read a paused run as interrupted.
8. **Restore.** `disarmSchedulesForRestore` (S/scheduleRestoreClear.ts) is the one step every restore calls. The waiting calls must be discarded there with the same failure and seal rules; the person gets the notice the server gives (`pauseDroppedRestore`). There is no restore generation on the desktop.
9. **Durable writes.** `isDurableKey` (`src/ts/storage/tauriDurableWrite.ts`) lists the keys that are flushed to disk. The claim must be on disk before the recorded call is sent.
10. **Host answers.** `pauseAvailable` (S/scheduleToolHost.ts) is false on the desktop, and the card then shows `cardPauseUnavailable`. `pauseWatch` reads the server, listens to the server's revision and slows down in a hidden tab; in the Windows tray the page counts as visible.

## Smallest coherent correction

- A local store for `consent/tool-pauses.json` that answers the calls of `NodePauseSeams` and those of the page side (`list`, `read`, `answer`, `remove`), so that S/pausedCall.ts, `pauseApprover`, `runResume`, `runDenied`, `continueRun` and the window keep one implementation for both hosts. The rules of the entry are those of `schedulePauses.cjs`.
- A pause seam of its own beside `loopFor` and `pageReport`, so that `nodeRunner` keeps meaning delivery to the outbox.
- A landing for the desktop: conversation, covered save, then remove the entry.
- The page side takes its transport from the host.

A second implementation of the resume logic is not wanted: the server's three stages found most of their defects there.

## Size

| Part | Lines |
|---|---|
| Local store with its rules, restore discard and durable key | 330 to 450 |
| Seam split in S/scheduledRun.ts, landing into the conversation | 220 to 330 |
| Approval binding, "Always", folder handles | 80 to 150 |
| Page side by host (watch, answer, notify, dropped notice), boot, card, words | 120 to 200 |
| Total | 750 to 1130 |

Under 1400, so one PR.

## Regression surface

Server schedules (S/tests/nodeRunner*.test.ts, pausedCall, unattendedPause, pauseWatch, pauseAnswer), Android (never sets the seam), desktop schedules that do not pause, and tool-free schedules.

## Older versions

No released version writes or reads `consent/tool-pauses.json`. 0.1.3 to 0.1.6 ignore it (to be confirmed by the plan: nothing lists `consent/`). They run a schedule with `pause` as `deny` or skip it.
