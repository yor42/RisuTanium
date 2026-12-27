STATUS: DONE

## Summary
- **Open questions for the maintainer: none.** O1, O2 and O3 are all settled by existing rulings or by the Node server's behaviour.
- **O1's recommendation breaks a product ruling.** MC-14709 (not in the brief's list) says: "nothing of a paused run stays in the conversation as an unanswered turn. On resume, its prompt and reply are added together at the end of the conversation as it is then (the Node runner's shape), on every host."
- **O2's recommendation goes against the Node server**, which drops the record with a notice.
- **O3's title is misleading.** A permission change does not touch a question that is still unanswered. It only voids an approval already given and not yet claimed.
- Two other places in the plan depart from settled behaviour: an added expiry toast, and the desktop mapping of "folder is off" (MC-16419).
- Source d8039ef2d, read only. No tests run.

## Refuted premises
- "(a) Repeat the message ... the server's conversations look the same." **REFUTED.** The Node runner appends no turn (`scheduledRun.ts`, the `seams.nodeRunner !== undefined` return ahead of `appendUserTurn`). The landing adds the pair once (`scheduleIntake.ts`, `scheduledPairOf`, `importPair`). A server user sees the schedule's message once. Plan row 2 shows it twice.
- O2 (a): "a change may already have been made, and the line says so." **Only partly true.** In the usual case (delete while still unanswered) nothing was changed. The line would say "Not changed. The schedule was paused, edited or deleted...".

## The plan's O1, O2, O3

### O1: settled (MC-14709), recommendation wrong
- The design for #2323 already derived the desktop shape from it (`Agents/stages/2323/DESIGN.md`, F-conv). On pause, the run withdraws its own unanswered message, which is still last because the run holds the conversation. The landing adds message and reply together at the end.
- Option (b), reply without the message, also breaks MC-14709.
- What the user sees then: the message shows while the run works, leaves when it pauses, and returns once with the reply.
- Required plan changes: decision 2, the four-row table (rows 1 and 2 become one shape, as do 3 and 4), I6 ("no saved turn is removed" conflicts), A8, T1, T9, and the O1 row under "Decisions this plan proposes". The sizing's point 2 is affected too. Removal is a new conversation write; how to do it is the designer's job.

### O2: settled (Node behaviour), recommendation wrong: take (b)
- Server path, traced: the next pass finds the schedule gone (`scheduledRun.ts`, `resumeCheck` refuses), so `endWaiting` finishes the entry. The intake then finds the id is not a run item (`blockedBy`, reason `id`), so `discardIfDead` runs with `goneOfOnPage` = `schedule`. It toasts "A scheduled reply wasn't delivered because its schedule or conversation was deleted", consumes the record and writes nothing into the conversation.
- So it happens soon after the delete, without any answer, when the switch is on.
- Option (b) is stated truthfully.
- Required: the desktop landing checks that the schedule still exists, shows that toast and removes the entry.
- Same as the server, and worth knowing: if an allowed change had already been made, the toast does not name it. That needs a delete while a continuation is running or held, so it is rare.

### O3: not a question (server behaviour, rare, one press)
- Server, traced: `settle` in `schedulePauses.cjs` voids only an `answered` "once" entry. It is then asked again. A claimed one that is voided lands "permissions changed". The binding is the whole grants file's revision (any assistant) plus the assistant's folder switch (`server.cjs`, `grantsRevision`, `epochOf`). MC-14704 covers revokes.
- So the plan's (a) matches the server. It matters only between the window's read and the claim: usually seconds, longer while the switch is off or the conversation is busy.
- Required: keep (a), drop it from the maintainer list, and retitle it "change between your answer and the change being made".

## Other departures from settled behaviour (fix in the plan, no question)

### Expiry toast (Stage 3 "Notices", A4, T8)
- The plan adds a `pauseExpired` warning toast on expiry.
- The server shows none for a run's first question: the intake raises a notice only for a record that went on with no reply (`wentOn && modelText === ''`). `landingHeader` sets that only with earlier asked calls, a no-reply reason or a reply. Run notices also suppress the `paused` outcome. `pauseExpired` is used only as state text (`runCopy.ts`).
- The user sees the conversation line. That is the "reported once" of MC-14702.
- Required: no expiry toast. On a second or third question the usual failure notice still follows, as on the server.

### "Folder is off" on the desktop (MC-16419, Stage 4)
- The plan's `epoch` is null only when the assistant has no remembered folder at all.
- If the asked folder is removed and another remains, Allow is accepted and the change then fails "folder is off or unavailable".
- MC-16419: "Refuse the approval": nothing is saved, the question keeps waiting, the screen can say to turn the folder on.
- Required: treat the asked folder not being remembered as folder-off. An unplugged drive stays under MC-16417 (accepted, then reported).

## Settled
| Choice | Ruling |
|---|---|
| Where the message and reply land; nothing unanswered while waiting | MC-14709, MC-14822 |
| Deleted schedule | Node behaviour: notice, nothing written |
| Permission change after an answer | Node behaviour, MC-14704 |
| Schedule paused or edited: the call never runs | MC-16414, Node behaviour |
| Time limits, default, late approval, no answer | MC-14705, 16415, 16786, 16912 |
| Restore drops the questions with a notice | MC-14702 |
| 3 questions a run, 8 waiting, later runs go on; an old question can still be allowed | MC-16913, 14706, 16917 |
| Notification once per question, with the schedule's name | MC-14707, 16785 |
| List entry and staying notice; closing the window keeps waiting | MC-16781, 16782 |
| "Always" offered, and it uses the existing setting: on the desktop, the folder's own | MC-16783, 17053, 17056 (desktop folder permissions) |
| Further new file asks, with "Always" on | MC-16910 |
| Auto-approve on: nothing pauses | MC-17071, 17072 |
| Deny goes on; Stop works; failure notice after an allowed change with no reply | MC-16911, 16918, 16916 |
| Runs while in the tray | MC-17052 |

## Dropped (rare, nothing lost)
- App set to exit on close, or quit while a question waits: it expires with the line at the next start; schedules run only while the app is open or in the tray (MC-17051).
- App quit while a continuation waits for the model: the reply is lost, the change stays and the conversation says so.
- macOS or Linux: a click on the system notification may not open the question (not verified; only the Windows path was seen in `win_notice.rs`); the list and the staying notice remain.
- Window minimised: passes and expiry wait until it is visible.
- Conversation full or read-only: the landing waits and counts toward the 8.
- Unreadable or newer pauses file: the card still offers Pause; the run reports what was refused.
- Auto-approve switched on while a question already waits: it still needs an answer.
- Scheduled runs switched off: an answered question waits until it is on again, as on the server.

## Open items
- None for the maintainer. The parent should send the O1, O2, toast and folder-off points back to the designer before Gate 1.
- If anyone wants to depart from MC-14709 or from the server on a deleted schedule, that would be a new ruling. I found no reason that calls for one.
