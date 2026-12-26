GRILL #2601 (durable pause B2). Base 0c8169043, method: reading only. 8 open questions, ordered by importance.

## Summary and corrections to premises
- (g) is already true in code, with a nuance: the refused web/server step is not reported when the run pauses; it travels in the stored entry and is reported when the waiting call lands (see Settled).
- A new system notification is not possible on a phone browser, or on plain http, whatever is chosen (`pageCanNotify.ts` node case: needs secure context, not mobile, permission granted).
- SC = src/ts/process/utility/schedules.

## Open questions

### 1. Should an open but hidden page keep checking, so the notification can arrive while you are elsewhere?
- A. Yes, check while hidden (about once a minute), only while a schedule uses "pause". You get the notification in another tab or app, if a signed-in page is still open.
- B. No. The notification shows when a page is visible or when you come back to it. In practice you are already looking.
- C. Not in this ticket, build later (web push #2459 covers closed pages): B2 ships B now.
- Recommend A: MC-14707 asked for a notification in addition to the in-app badge; B makes it of little use.
- Open: SC/scheduleNoticeViewer.ts header and `arm()` (never polls hidden); SC/pageCanNotify.ts; MC-14707 does not say when it must arrive; DESIGN 2323 E says "posted when the entry is written", but the runner page is hidden and posts nothing.

### 2. Should the card ask for browser notification permission when you choose "pause"?
- A. Ask on choosing "pause"; if blocked or impossible, the card says "you will only see this inside the app".
- B. Only the line on the card, no request; you turn notifications on in Settings yourself.
- C. Nothing: without permission the notification silently does not happen.
- Recommend A: otherwise a run can expire unseen. Reminders already request permission (SC/remindCommands.ts, `requestNotifications`).
- Open: ScheduleRunCard.svelte never requests permission (grep, 0 matches); MC-14707 and MC-14696 are silent.

### 3. Where do you find a waiting question?
- A. In Settings > Reminders > Scheduled runs (a waiting row with "Answer"), plus a badge leading there.
- B. A, plus a toast that stays until handled, with "Answer", on any screen.
- C. B, plus a line (not a chat turn) in the schedule's conversation.
- D. The answer dialog opens by itself on any open page.
- Recommend B: the list alone is buried, and a self-opening dialog with a final deny risks accidental answers. A tap on the notification should open the same place.
- Open: MC-14707 names "the in-app badge" but not where it sits (no scheduled-run badge found in src); DESIGN 2323 E says "on any page"; the list is only in ScheduledRunsSection.svelte. MC-14709 forbids an unanswered turn, not a marker.

### 4. If you close the dialog (Cancel, Escape, Back) without choosing, what happens?
- A. It keeps waiting; only the "Deny" button denies.
- B. It denies, like today's approval dialog; the change never runs.
- Recommend A: this dialog can be opened just to look, hours later, and a deny is final.
- Open: `alertToolApproval` in src/ts/alert.ts has `cancelAnswer: 'deny'`; DESIGN 2323 E says "Any other answer counts as deny" (a design line, no MC entry).

### 5. Should the answer dialog offer "Always for this assistant"?
- A. Yes. It turns on the assistant's file-changes switch, then approves. Later file changes by this assistant, scheduled or not, run without asking.
- B. No: only Allow once and Deny. The switch stays in the assistant's settings.
- C. Not in this ticket, build later.
- Recommend A: MC-14697 already makes "Always for this assistant" one of the two ways to grant, and it stops the same pause recurring. The button must say it covers all file changes.
- Open: DESIGN 2323 E says "A folder card gets no `always`"; handover item 4 (DESIGN 2600) and the #2601 comment specify how an "Always" answer is posted. These disagree. Only possible "Always" is `setFileChangesGrant` (nodeWorkspace.ts, SIZING fact 8).

### 6. What does the card show where "pause" cannot work?
Cases: the server is too old to hold waiting calls; "File operations" is unticked or unavailable (only file changes can pause).
- A. Always show "Pause and ask me", disabled with one line saying why.
- B. Hide it where the server cannot; show it disabled with the reason where only "File operations" is off.
- C. Always offer it; it behaves as "skip it and report" where it cannot pause.
- Recommend B: an old server is not something the card can fix; the file switch is.
- Open: ScheduleRunCard.svelte `EXCEPTIONS` and `filesHost`; nothing on the card calls `schedulePauseCapable()`. A stored `pause` item on an old server running as deny is settled (DESIGN 2600 S12); what the card says is not.

### 7. May the system notification show the schedule's name? The name is the first line of your prompt.
- A. No name: "A scheduled run is waiting for your answer."
- B. With the name, as the existing "notify" notification does.
- Recommend B: several schedules are told apart, and it is the user's own text, not model content.
- Open: `noticeName` in SC/runCopy.ts takes the prompt's first line; `reportRecord` in SC/scheduleToolReport.ts already puts it in a notification; DESIGN 2323 E bars "argument or summary text" only; MC-14707 is silent.

### 8. How do you enter the time limit?
- A. Fixed choices: 1 hour, 6 hours, 1 day (default), 3 days, 7 days.
- B. A number of hours, 1 to 168.
- C. A number plus an hours/days picker.
- Recommend A: easy on a phone, no invalid input. A stored value outside the list (hand-made) needs to stay shown and unchanged.
- Open: MC-14705 fixes range and default only; `runPauseOf` in SC/scheduleRunRule.ts accepts any integer 1 to 168.

## Already settled (not asked)
- (g) Steps that cannot pause are refused as in "deny" and reported. Only a folder write reaches the approver (`toolAuthorize.ts`, the `isPausableReason` test on the folder-write branch); `runOnExceptionOf` reads `pause` as `deny` (SC/scheduleRunRule.ts; used as `item.policy` in SC/scheduledRun.ts). The report comes when the call lands, none at pause time (DESIGN 2600 S1). MC-14242.
- The conversation line for a waiting call that was run or not run: exists and shows also when not made. MC-14822, MC-14821, MC-16414, MC-16415, #2601 comment 2. Stored step is `{name, summary, outcome, reason}` with no file content (SIZING fact 12).
- Tool steps of ordinary (not paused) scheduled runs stay out: MC-14698 scope cut, #2611 open. The new line must not be read as covering them.
- Nothing appears in the conversation as a turn while waiting: MC-14709.
- One notification per pause, none on resume or expiry: MC-14707. Phone/closed-page push: #2459.
- Folder off at approval: refused, keeps waiting (MC-16419). Cannot start: reported at once (MC-16417). Late after approval: not run (MC-16415). Schedule paused: ends (MC-16414).
- Later runs of the same schedule run and may pause, cap 8: MC-14706.

## Coverage
Items (a) to (h) of the brief: a=1, b=5, c=3, d=4, e=8, f=6, g=settled, h=7; item 2 (permission) is additional. COMPLETE for those; other candidates skipped as wording or rare. Not executed: no tests, no servers, so notification behaviour of hidden browser tabs (timer throttling) is unmeasured.
