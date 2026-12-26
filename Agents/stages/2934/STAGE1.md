STATUS: COMPLETE (stage 1; type check not run, see "Not done")

# notices-code1: stage 1 page code (#2985, #2934)

Branch claude/notices, base ccac28944. No git writes. Amendment requests: none.

## Changed files (all CRLF, confirmed by a byte count)

Source
- src/ts/process/utility/utilityWaitingNotice.ts: secure Node page posts when permission is granted; only the desktop app ever asks; comments (tag prefix read by native code).
- src/ts/process/utility/schedules/conversationOpen.ts (new): openConversationTarget (moved, also takes null), noticeOpenBlocked, openNoticeConversation (never rejects).
- src/ts/process/utility/schedules/conversationNotice.ts (new): postConversationNotice; no static import.
- src/ts/android/launchTarget.ts: uses the moved opener and check; three imports that became unused removed. Launch order, answer check, warning text and chat branch untouched.
- schedules/reminderTimer.ts: post takes the conversation ID and defaults to postConversationNotice; new dep hostNotices (default reads the OS itself, calls win_notice_state on Windows only, validates the answer, null on anything odd); asked once per scan with something due; off and native visibility rules; text cut before the due time.
- schedules/scheduleToolReport.ts: passes blob.conversationId through notifyOnce.
- schedules/remindDue.ts and reminderNative.ts: cutText and the 500 limit moved to remindDue.ts.
- server/node/readme.md: new section "Notifications" before "Schedule runner pairing", including the paused scheduled run (schedules/pauseNotify.ts) and that its click opens the question.

Tests
- tests/utilityWaitingNotice.test.ts (T-P1, T-P2, T-P3)
- schedules/tests/reminderTimer.test.ts (T-P4, T-P8, T-P9, T-P10)
- schedules/tests/scheduleToolReport.test.ts (T-P5)
- schedules/tests/conversationOpen.test.ts (new, T-P6)

Pre-existing edits (Agents/mc/notices.md, Agents/stages/2934/) untouched.

## Red run (unchanged source): red.log

9 failed, 74 passed, over the three edited test files.
- T-P1: "expected [] to have a length of 2 but got +0"
- T-P4: focus "to be called 1 times, but got 0 times"
- T-P5: same, focus not called
- T-P8 (hidden, visible, page-visible-only): posts "to have a length of +0 but got 1"
- T-P8 extras (not off without permission; asked once per scan): fail as expected
- T-P9: body deep-equal mismatch (uncut text)

## Green runs (green-*.log, green1.log, green1b.log, green-waiting.log)

- Edited and new files: pass (utilityWaitingNotice 13; reminderTimer, scheduleToolReport, conversationOpen, reminderTimerNode pass).
- Batch a (launchTarget x3, reminderNative, remindDue): 183 passed, 2 failed, both T3.11b in launchTarget.resume.test.ts (one 20 s test timeout in the first heavy case, then the next case saw no apply call). Re-run of that file alone: 14 of 14 passed (green-resume-alone.log). Read as load-related; not re-run on the base. All launchTarget tests and reminderNative.test.ts are unedited (T-P11).
- Batch b (remindCopy, scheduleModuleGraph, UtilityWaiting, RemindersSettings, nodeIntake): 172 passed.
- Batch c (scheduleRunChanges, schedRunUndoDerive, nodeRunnerResume, heldRunsNotice, bootstrap.androidBoot): 117 passed.
- Batch d (runnerBootSkips, restoreMarkerBoot, ReminderCard, conversationPipeline, App.runNotices): 103 passed.
- Batch e (bootstrap builtinIris, folderGrants, nativeReattachOrder, restoreMarkerChain, promptHost): 47 passed.
- Batch f (ShellHeader.waiting, UtilityScreen, reminderTimerNode): 35 passed.
- Not run: other importers of the parked-questions module (DefaultChatScreen.classicPolish, ShellSidebar.clearPending, Sidebar.homeLanding, SideChatLayer, SideChatNovel). Left to PR CI.

## Mutants (mutants.log, mutants2.log, mutant-MP*.log; each file restored from a saved copy, hash equal)

| Mutant | Killed by |
|---|---|
| MP1 Node branch removed | T-P1 "a secure Node page with permission posts..." |
| MP2 Node page asks when undecided | T-P2 "undecided permission posts and requests nothing". First run SURVIVED (the once-per-session flag was already set by an earlier test); the test now loads a fresh module, then killed |
| MP3 secure check removed | T-P2 "an insecure page" |
| MP4 no onclick | T-P4 and T-P5 |
| MP5 reminder ID instead of conversation | T-P4 |
| MP6 no Settings fallback | T-P6 (5 rows) and 4 launchTarget tests |
| MP7 restore check removed | T-P6 "while a restore runs" and 2 launchTarget tests |
| MP8 off ignored | T-P8 (3 tests) |
| MP9 only page visibility | T-P8 page-visible-only and the not-off-without-permission test |
| MP10 in-app case records missed | T-P8 visible window |
| MP11 no cut | T-P9 |

## Deviations from the plan

1. T-P1 parks two questions, so the pre-fix message reads length 2 expected, not 1 (needed to show one notice per question and that closing one leaves the other).
2. Added one T-P8 case not listed: notifications not off, no permission, native window hidden gives missed (1d "visible also needs the native answer").
3. postConversationNotice catches a failed load of conversationOpen and logs it, so a click cannot leave an unhandled rejection.
4. openNoticeConversation logs a warning when a restore or import blocks it.
5. The T-P3 check of the literal in win_notice.rs is left to stage 2 (brief point 4).
6. No new app string.

## Not done and assumptions

- pnpm check / type check not run (brief: not on this PC). PR CI must cover it.
- Not in this stage: Rust, win_notice_state itself, WINDOWS_PC4_PASSED, T-P7, HIDDEN_START_ENABLED, reply notice.
- Until stage 2 adds the command, a Windows build's call fails and reads as null, so delivery is unchanged.
- The server guide names the reply setting "Notification" (en.ts key `notification`).
