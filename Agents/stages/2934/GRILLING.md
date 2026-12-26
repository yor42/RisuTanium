STATUS: 5 OPEN PRODUCT QUESTIONS

# Grilling: #2985, #2934, #2667

## Summary

- Questions 1 to 3 touch normal or occasional use. Questions 4 and 5 are smaller.
- Question 3 includes a conflict with MC-13299 (the lock-screen rule for reminders).
- Snapshot: worktree `claude/notices`, source and records read only. Nothing was built or run. Toast behaviour in Windows' notification list and on the lock screen is not observed by anyone yet.
- #2667 and #2580 add no open choice: MC-14722, MC-13305, MC-16821 and MC-14725 cover them.

Source paths below are relative to `C:/Projects/RisuTanium/.claude/worktrees/notices`. "PLAN" is `Agents/stages/2934/PLAN.md`.

## Findings (open questions)

### 1. Notices still in the Windows notification list when the app ends (PLAN Q1)

1. **Situation.** The user was away or in Do Not Disturb, so a reminder or waiting notice went to the list. Then they close the window. Close-to-tray is off unless chosen (`src-tauri/src/desktop_shell.rs`, `close_action` :64 and the `ClosePref::Exit` default :236), so an ordinary close ends the app. Normal use, provided Windows lists these toasts at all (row W5, not observed).
2. **Today.** No Windows notice exists (`schedules/pageCanNotify.ts:19`, `WINDOWS_PC4_PASSED = false`; a web-view refusal per MC-13530). PLAN 2e hides every remaining toast at exit.
3. **Options.**
   - **Remove only waiting-chat notices, keep the rest (recommended).** A waiting question is gone once the app ends; reminder and report text stays readable. Cost: clicking a kept entry may do nothing; a little more native work, since the kind must be read from the notice's tag (`utility-waiting-N`).
   - Remove all (the plan). No dead entry. Cost: a reminder the user has not seen disappears, and it already reads "Notified", not "Missed".
   - Keep all (one call less). Cost: a stale "A run is waiting for you" stays.
4. **Checked.** MC-16822 (real notices; silent on lifetime), MC-13299 ("tapping leaves state unchanged"; delivered reminders removed after 30 days), MC-13305 and MC-13300 (tray and close behaviour only). None says what happens to delivered notices at exit.

### 2. A reminder is due while RisuTanium notifications are turned off in Windows

1. **Situation.** The user switched the app off in Windows notification settings, or all notifications off. At the due time nothing appears, and Settings > Reminders lists the reminder under "Notified". Occasional.
2. **Today.** Windows lists reminders only (`pageCanNotify.ts`, `LISTED_REASON_TEXT.app`). The same file states the rule "a notification the OS swallows must never read as delivered". PLAN 2b (`Nothing`) records it as notified and lists this as a known limitation; the page writes `notified` as soon as `new Notification` does not throw (`schedules/reminderTimer.ts:150`). Android records "Missed: Notifications were off".
3. **Options.**
   - **Show it like Android: missed, or the in-app toast when the window is visible (recommended).** Cost: more design. One possible mechanism (approach opinion, not verified): the host reads the Windows setting and sets the web view permission to deny while it is off. A check only at start would miss a change made while the app runs.
   - Accept "Notified" as a known limitation (the plan). Cost: the user believes they were told; the entry is removed after 30 days.
   - Ignore the Windows setting and draw the web view popup. Cost: overrides the user's own off switch; MC-16820 names Windows Settings as an off switch.
4. **Checked.** MC-16820 (Windows Settings turns notices off; silent on the record). MC-13290 (a declined or revoked permission never loses a reminder; the in-app list is the fallback) and MC-13201: the reminder is not lost either way, so they do not decide which section it reads in. MC-13299 (missed "notifications off" links to system settings; written for Android). MC-13530 is a measurement and a gate, not a ruling on this case.

### 3. How much text a Windows notice shows, including on the lock screen

1. **Situation.** A reminder's own text (up to 4000 characters) pops up on the desktop, stays in the notification list and, depending on Windows settings, shows on the lock screen or during screen sharing. Reply notices show the character name and the chat name. A blocked-tools notice names the run, but never occurs in the Windows app today. The waiting notice has fixed text only. Normal use.
2. **Today.** Windows shows nothing. Android cuts reminder text at 500 code points (`schedules/reminderNative.ts:40`). Node and macOS/Linux pages post the full text (`reminderTimer.ts:150`). Reply notice: title "{name} replied", body the chat name (`src/ts/process/replyNotice.ts:235`, `:243`, `:157`). PLAN 2b cuts the toast body at 3000 bytes and has no lock-screen handling.
3. **Options.**
   - **Show the text as planned and leave lock-screen hiding to Windows' own setting (recommended).** Cost: a user with lock-screen content on shows private reminder text there.
   - Title only ("Reminder") on Windows. Cost: the notice no longer says what is due.
   - A switch "show reminder text in notifications". Cost: a new setting, new strings in 8 locales.
4. **Checked.** MC-13299 says: body cut at 500 characters, lock screen shows "Reminder" only. It was accepted for #2192 defaults and the plan's Windows toast follows neither. If the orchestrator reads it as covering Windows, the question is closed and the plan must change. Whether Windows allows a per-toast lock-screen privacy flag is UNCERTAIN (not checked). MC-16822 is silent on content.

### 4. A click on a reminder whose conversation cannot open

1. **Situation.** The conversation was deleted, or the app asks "leave this conversation?" and the user says no, or a send is being prepared. The plan then opens Settings > Reminders over what they were doing, including right after they chose to stay. Rare to occasional.
2. **Today.** Page notices have no click handler (`reminderTimer.ts:79`, `scheduleToolReport.ts:125`). The Android tap already opens Settings > Reminders in all these cases (`src/ts/android/launchTarget.ts:135-155`).
3. **Options.**
   - **Same as Android (recommended, the plan).** Cost: Settings appears even after the user said "no".
   - Settings only when the conversation is gone; after a "no" or a busy send, just bring the window forward. Cost: Android and desktop differ.
   - Never open Settings. Cost: a click on a deleted conversation's reminder seems to do nothing.
4. **Checked.** MC-16671 (a click opens its chat; silent on failure), issue #2985 acceptance ("does not cause an error"), MC-13299 (deleted conversation keeps its reminders), MC-1374 (reply notice whose chat is gone, a different notice). The Android rule is code and plan behaviour; I found no MC entry for it.

### 5. A click on a finished-reply notice on Windows and Node pages

1. **Situation.** A user with reply notices on clicks "{name} replied". The window comes forward (on Windows, via the new native reveal) but the chat that replied does not open. Normal use for those users; on Windows it is new with this PR.
2. **Today.** `replyNotice.ts`, `postWebNotification`: `onclick` only calls `window.focus()`. An Android tap opens the chat.
3. **Options.**
   - **Not in this ticket, build later (recommended).** Cost: the reply notice behaves differently from the reminder notice beside it.
   - Build it here, using the chat-opening path of the Android tap. Cost: wider diff and more tests.
   - Never. Focus only stays.
4. **Checked.** MC-16671 and #2985 name reminder and blocked-tools notices only. MC-16822 and MC-16820 say reply notices reach Windows, nothing about the click. MC-1374 and MC-1385 cover Android taps.

## Settled by an MC entry

- No permission prompt on Windows, main window only: MC-16820.
- Waiting and reply notices start to appear on Windows: MC-16820 (named in the question).
- Turning notices off is done in Windows Settings or the reminder switch: MC-16820.
- Real toasts, web-view popup when Windows cannot show one (including a copy without a Start menu shortcut): MC-16822.
- A Node waiting notice uses only permission already given: MC-16671.
- Temporary startup entry for row P7: MC-16821. Hidden start ships only after the unattached row: MC-14722.
- Login start with close-to-tray off shows the window: MC-13305.
- Hidden/shown page event not built without a consumer: MC-14725.
- A tap or click leaves the reminder's state unchanged: MC-13299.

## Plan statements the source contradicts or does not support

- "With notices turned off in Windows, a due reminder also reads as notified" is offered as a mere limitation, but `pageCanNotify.ts` states that a swallowed notification must never read as delivered (question 2).
- PLAN 1b "This is the Android tap's behaviour, so the platforms agree": true for the click routing (`launchTarget.ts:113-155`), not for the notice itself (500-code-point cut and hidden lock-screen text on Android; question 3).
- PLAN 2f and R5 popup fallback: the plan does not say that a popup click leaves a minimized window minimized (SIZING M3a: `window.focus()` does not restore it), so the conversation opens out of sight. Affects only a copy without a shortcut or an old web view; rare.
- Q1 "After Quit a click could no longer open the conversation" is unobserved; row W5 covers only a running app.

## Left out as rare (REVIEW-RULE.md), one line each

- A click during a restore or import opens nothing (same as Android, `launchTarget.ts:113`).
- Two tabs of one server both waiting: tags restart at `utility-waiting-0` per page (`utilityWaitingNotice.ts:21`), so one notice replaces the other; the badge and pill remain.
- A click on an older toast after a page reload only brings the window forward.
- A toast Windows refuses after accepting still reads as notified.

## Open items

- Row W5 decides whether question 1 arises at all.
- Issues #2985, #2934, #2667, #2580 were read with `gh issue view --json title,state,body,comments`; all four are open and have no comments.
