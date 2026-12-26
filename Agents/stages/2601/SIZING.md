# #2601 (durable pause, stage B2): sizing packet

Base: main 0c8169043 (B1, #2600, merged). Method: reading. READ = opened at this commit; INFERRED = reasoned.
SC = `src/ts/process/utility/schedules`. Tier 2: it switches on a stored format (MC-350) and adds the only screen that answers an approval.

## What must exist after this stage

Items 1 to 10 of the issue's handover comment, MC-14702, MC-14704 to MC-14708, MC-14822, MC-16414 to MC-16419. "Not in B2": continuation (#2602), answering from another device (#2610), web push (#2459).

## Load-bearing facts

1. Switch (READ): `bootNodeRunner` in `SC/scheduledRunBoot.ts` builds `runnerSeams.nodeRunner` without `pauses`; `createNodePauseSeams(tickets)` exists in `SC/nodePauses.ts`. `tickets` is in scope there.
2. Card (READ): `src/lib/Utility/ScheduleRunCard.svelte` offers `deny`, `skip`, `notify` (`ScheduleOnException`); `runOnExceptionOf` reads `pause` as `deny`, so an edit of a `pause` item saves `deny`. `RunAuthorityInput`, `buildRunItem` and the edit path in `SC/runCommands.ts` write `onException`. `runPauseOf` reads `pauseHours`, integer 1 to 168, default 24. The arm hash covers unknown members.
3. The card also shows its tool controls only where `scheduleToolHost()` says yes. An old server has no `schedulePause` capability; `schedulePauseCapable()` answers that.
4. List (READ): `src/lib/Setting/Pages/ScheduledRunsSection.svelte` in Settings; it refreshes on `onNodeStateRevision` and every 30 s. The paused run settles `failed`, reason `paused`; `outcomeHeadlineFor` in `runCopy.ts` has no words for it, so a toast says "Scheduled run failed".
5. Poll (READ): `scheduleNoticeViewer.ts` polls the state doc every 5 s only while the page is visible, never hidden. A new pause moves the doc revision when the run settles; an answer, a claim or an expiry does not (INFERRED from the routes).
6. **System notification (MC-14707):** the runner is a hidden server page and posts nothing. Only an attended Node page can post `new Notification`, through `canNotify()` (`pageCanNotify.ts`): secure context, not mobile, permission granted. With fact 5 a page would post it only while visible, when the user is already looking. A notification that is of use needs a poll while hidden. Several open pages each see the pause ("one per pause").
   The existing `notify` outcome has the same limit (`notifyOnce` in `scheduleToolReport.ts`). `utilityWaitingNotice.ts` is the pattern for a click that opens the app; its texts are `utility.waitingNoticeTitle/Body`.
   #2192 (branch claude/remindalarm, PR #2975) changes `pageCanNotify.ts` and `scheduleToolReport.ts`. #2667/#2580/#2934/#2985 plan more on hidden pages.
7. Dialog (READ): `alertToolApproval(view)` in `src/ts/alert.ts` renders `ToolApprovalPrompt.svelte` with the diff, Undo promise and offers. The stored `ask.view` is that view without `server` and `run` lines. The stored offers must not be shown (handover 4). Cancel, Escape and Back answer `deny` there, and a stored deny is final.
8. Always: `setFileChangesGrant(id, true)` in `nodeWorkspace.ts` is the assistant's saved file-changes approval, already offered in the assistant manager. It writes the grants file, which raises `auth.grants` by one. Only `folder-write` calls can pause (READ, B1), so this is the only "Always" that can exist here.
9. Answer route: `POST /api/schedule/pauses/:key/answer {question, d, auth?}`, viewer key only. Refusals: 409 `pause-state`, 409 `pause-folder-off`, 404, 400. `nodeRunnerTransport.ts` has no `pauseAnswer` yet.
10. Page storage can be read-only or parked; the answer goes to the server, not the page's database.
11. Create (READ, `server/node/schedulePauses.cjs`, `create`): `outbox.has(key)` answers 200 `exists`, also for a dropped undrained record; handover 8 wants a refusal. This is B1's stored-pause contract: opus-reviewer.
12. Conversation (READ): the imported turn has `steps: [{name, summary, outcome, reason}]` and empty content. `ToolStepList` shows only the live run's steps (`getUtilitySteps()`); no stored step is shown anywhere. `UtilityScreen.svelte` renders `ScheduledReplyServices` and `ScheduledReplyUndo` under a turn. `turnMeta` is what it reads by index.
13. Landing reasons: `user`, `expired`, `mismatch`, `revoked`, `unavailable`, `schedule`, `interrupted`, plus gate reasons (`toolBlockedReason` in en.ts has words for most of these), and `stopped` and `error` without a reason.
14. Restore notice: `nodeOutboxDrain.ts` shows `replyDroppedRestore` for a dropped pause too ("A scheduled reply may not have been delivered because a restore was started"). Handover 3 asks for fitting words.
15. Waiting entries exist on the server only, in at most 8 files. `GET /api/schedule/pauses` lists them without args and view.

## Size estimate (INFERRED)

About 700 to 1,000 application lines (new: list/answer module, answer screen, step line, notification) and 900 to 1,300 test lines, about 35 new strings in 8 locale files. One PR looks feasible. A safe split if needed: PR 1 everything without supplying `pauses` or offering `pause`; PR 2 the switch.

## Contracts touched

- Stored pause records: `create` in `schedulePauses.cjs` (fact 11) and the schedule item's `pauseHours`/`pause` (first writer).
- Approval gate: the page's answer (question, auth, grants + 1 rule).
