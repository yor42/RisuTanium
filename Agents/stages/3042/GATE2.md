[APPROVE] commit 4108d451660fc1b059aa64c4fab327e9f8fc6bd9 (git diff 4796d8c35 4108d4516)

Gate 2 of #3042 (draft PR #3053), Tier 1.

## Summary

No SUBSTANTIVE or EDITORIAL finding. I tried to falsify the six questions from source and with 12 mutants and found nothing that normal or occasional use reaches. The phone check is separate and not covered here.

One note for the session, about the working tree and not the commit: `src-tauri/gen/android/app/src/main/AndroidManifest.xml` and `src-tauri/gen/android/gradlew` now show as modified (file times 11:01:39 and 11:02:07, before my first test run at 11:06, while the APK build ran). `git diff` printed only line-ending warnings. They are not part of the reviewed commit; do not stage them.

## Findings

None.

## Known limitations (one line each, not blocking)

- A cold tap on a conversation that is in the saved list but cannot be opened (a placeholder this build cannot read) claims the launch and stays on Home instead of restoring the last character (`replyConversationGone` reads the raw list). Rare, nothing is lost.
- A conversation id longer than 186 characters gets no system notification (`utility:reply:` plus the id exceeds the 200 key limit); such a reply posted while hidden plays the page chime only. Ids made by the app are short. Rare.
- A tap on a reply notice closes Settings or Studio, as a reminder conversation tap does. MC-1376 ("closes nothing") concerns chat targets; the issue asks for the reminder's conversation route. Recorded so it is not read as new.
- A page hidden for more than a minute may post late (given in the brief, being measured).

## Non-blocking improvements (advisory)

- No test pins that the watcher is Android only (mutant M10 survived). Effect if it regressed: none visible on Windows or Node, since `cancelReplyNotification` has no host there. Cost: one test.
- The help text of the Reply notifications switch says "a chat"; it now also covers Hybrid and Utility conversations. Cost: a copy change in 8 locales.

## Answers

1. **One notice, none on screen, none for failed, stopped or waiting.** `noteFinishedReply` (utilityConversation.svelte.ts) reports only `status === 'sent'`, `turn.state === 'done'`, non-blank, once per `runSend`, after `keepAlive.finish`. Scheduled runs (`scheduledRun.ts`) do not call it, so there is no double with their own notices; "run now" goes through `sendUtility` and posts once. A run that is waiting has not ended. `onReplyEnd` returns when `conversationOnScreen`. No other chime or sound exists in the Utility, SideChat or engine code besides speech playback.
   Character path: `announceReply` now calls `prepareReplyNoticeAvatar` (only starts a load) and then `announceFinishedOnAndroid`, which keeps chime, chip, notification in that order, the same chime condition and `silent = visible`; the old-host `notify` branch passes the same key, title, body and flag. Mutants M6 and M7 are caught by `replyNotice.svelte.test.ts`.
2. **The watch** (`watchShownConversation`). It cancels only the key of the engine's open conversation, only while `openConversationShowing()`. It reruns on visibility, surface and conversation-id changes; no loop (nothing it writes is read by it, apart from `engine` once, and the same module reference does not retrigger). The engine is imported only while a surface that shows the conversation is up. The root effect lives as long as the app, and the remover stops it (M8). On Windows and Node the watcher is not started (read; not test-pinned, M10). Suppression logic there is the same predicate as the base commit, moved to a new module.
   I checked one suspected trap: `fromStore` subscriptions first made inside an effect would not be tracked in synchronous Svelte, but the app and the tests run with `experimental.async`, where effects do track sources they create (`push_reaction_value`). The five "goes away" tests also pass when each is run alone, so the module-level store cache does not prop them up.
3. **The tap.** Cold: `runLaunchStretch` drops a reply target whose conversation is not saved, so the restore runs (M3). Warm: `openReplyConversation` shows the open conversation as it is (saved or not) or calls `openHomeConversation`; a deleted one returns `unavailable` in `openUtilityConversation` before any question, so the app stays. Another live run or an unsaved conversation gets the leave question; a send being prepared does nothing. Restore or import running: dropped in `resolveLaunchTarget` and again in `openReplyConversation`. Two targets: `targetOf` returns null (M5). No path in the reply branch reaches `openRemindersSettings` (M4 is caught). The reminder tap is unchanged: chat plus `conversationId` is still no target, and half a chat plus `conversationId` is still a conversation target.
4. **Kotlin.** Separate action, explicit intent to `MainActivity`, extra `conversationId`, data `risutanium-notice://conversation/<percent-encoded>`. `filterEquals` includes the action, so the PendingIntent differs from the reminder's for the same conversation. Another app can only make the exported activity open a saved conversation, with the usual leave question (no more than the reminder action already allows). The JavaScript literal escapes everything outside `[A-Za-z0-9_-]`. `conversationId` is an optional field with a default; the page never arms a native notice for a Utility reply, so `NativeReplyNoticePolicy` behaviour is unchanged (that file is not in the diff).
5. **Graph.** `utilityOnScreen.svelte.ts` statically imports what the base notice module already imported; the engine is a type import plus a dynamic import. `utilityReplyNotice.ts` is imported only by App. `launchTarget.ts` adds one name from a module it already imported. No new cycle found by reading.
6. **Tests, comments, plan.** The titles match what the assertions check, within the mocks the file header names. Comments and PLAN.md agree with the code as far as I traced them.

## Runs

- Seven changed or adjacent test files (utilityReplyNotice, launchTarget, replyNotice, replyNotice.click, replyNotice.avatarSequence, App.replyNotices, replyNotifications) through lightrun: 7 files, 196 tests passed, exit 0.
- Kotlin, `ktest.mjs ... ChatTargetTest ReplyNotificationsPolicyTest`: KTEST PASS, exit 0.
- Each "goes away" test alone with `-t`: 5 of 5 passed (1 passed, 32 skipped each).
- My first mutant batch was stopped by my background time limit after M2; M3 onward were rerun. M1 and M2 results are from the first batch.

## Mutants (load hook in a config outside the worktree; each log confirms the mutant applied)

| Id | Mutant | Result |
|---|---|---|
| M1 | reply end ignores "on screen" | killed, 6 failed |
| M2 | watcher ignores "showing" | killed, 1 failed |
| M3 | cold "conversation gone" check off | killed, 2 failed |
| M4 | reply tap uses the reminder's opener | killed, 1 failed |
| M5 | two-target answer accepted | killed, 3 failed |
| M6 | Android notice never silent | killed, 5 failed |
| M7 | no page chime when the system will not sound | killed, 2 failed |
| M8 | remover keeps the watcher | killed, 1 failed |
| M9 | conversation id read untracked | killed, 1 failed |
| M10 | watcher started on every platform | survived, 33 passed (advisory above) |
| M11 | covered chat view counts as showing | killed, 2 failed |
| M12 | notice key without its prefix | killed, 2 failed |

## Not checked

- Phone or device behaviour, late posting from a hidden page, the real notification and PendingIntent.
- `ReplyNotifier.kt` is Android code: read, not compiled or mutated by me (CI and the APK build compile it).
- `pnpm check`, full suite, build (CI).

Scratch artifacts, all under `%TEMP%\risu-b715\replyandroid\gate2`: `vitest.mut.config.mjs`, `mut.sh`, logs, `vcache-*` folders, `kt` output. I wrote nothing in the worktree.
