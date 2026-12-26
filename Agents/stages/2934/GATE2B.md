[EDITORIAL]

# Gate 2, round 2: re-check of finding F1 (PR #3037)

## Summary
- Reviewed: `git diff 3da8ef10e..HEAD`, HEAD `3f6e30e73c17dd04c8d2c080cad7abe59bc4761d`.
- **F1 is closed.** Its written closure condition is met, and the reproducer fails on the old code.
- No blocking finding. Three EDITORIAL items: two for the PR text, one test title.
- **One judgement call to read before the merge: E1.** The waiting number lives in memory only. If the app ends before its window was opened, the toast never comes. I rate that rare, so it is a known limitation, but the PR text now says something else.
- CI on this HEAD had not finished at my last look (unit shards, check/build and Android tests queued). The coder ran no type check, so `pnpm check` in CI is the only one. It must be green before the merge.
- The work tree held one untracked file, `Agents/stages/2934/STAGE_HANDOFF.md`. It appeared during my review, is not mine and is not part of the reviewed diff.

## Findings

### E1. The waiting toast is lost when the app ends before the window was opened (EDITORIAL)
- **Follow-up class:** known-limitation, one line in the PR body.
- **Steps:** "Start automatically when you sign in" on, close-to-tray on (its default is off, `parse_prefs`), a reminder falls due while the PC is off. The user signs in and never opens RisuTanium in that session, or opens it and quits before the next scan (up to 60 s). Then the PC is shut down.
- **How likely:** rare. It needs F1's own setup and event, plus a whole session without opening the app. This is my estimate, not a measurement. Sleep instead of shutdown does not trigger it, because the page life goes on.
- **What is lost:** the message only. The reminder stays under Missed in Settings > Reminders with its reason. No saved data is lost.
- **Evidence (source reading, not executed):**
  - `scanReminders` writes the ledger record in the first scan. `untoldMisses` is a module variable in `remindRuntime.ts`.
  - At the next start `matchedEntry` finds the record, so the item is not added to `closed` and the number starts at 0.
- **Why it does not block:** round 1 asked for the record in the first scan and proposed a module variable. The fix does exactly that, and "What may block a change" point 3 puts a rare case outside point 2 in the PR body.
- **The PR text is wrong for this case.** It says "Windows waits until the window is visible".
- **Smallest correction:** replace that ending with: "Windows waits until the window is visible, up to a minute after it opens; if the app ends before that, only the Missed list in Settings shows them."
- **If the session rates this as occasional instead (advisory):** a small fix without a new saved field exists. While the host answers `visible: false`, do not record the closed misses yet. The list already reads such a reminder as Missed, "The app wasn't open", without a record (`deriveRemindState` cause `not-open`, `missedReasonText`). The next start would find it again, and the counter would not be needed. It changes round 1's "recorded in the first scan", so it needs its own test and re-check.

### E2. Two more places in the PR text (EDITORIAL)
- `GATE2LINE` is still a placeholder. Fill it with both rounds: round 1 one finding, fixed; round 2 editorial only.
- "Not measured" should also name this fix: the waiting toast was tested with unit tests, not on a PC. The Windows rows ran on f680c5c84, before the fix. `STAGE_HANDOFF.md` already says so.

### E3. One existing test title is no longer literally true (EDITORIAL)
- `reminderTimer.test.ts`: "the host is asked once per scan with something due, and not at all otherwise". The host is now also asked while a missed reminder waits to be told, as the first new test shows.
- The test itself keeps its meaning: it has nothing untold.
- **Smallest correction:** "... and not at all with nothing due and nothing untold".

## Answers to the brief

**1. Closure condition of F1: met.**

| Part | Evidence |
|---|---|
| Miss recorded in the first scan | T-R1 checks the ledger before any second scan |
| No toast while the native side says not visible | T-R1, two scans. The page reads `visible` in the accumulation test and `hidden` in T-R1 |
| Exactly one toast with the full number later | T-R1 (timed scan, no manual rescan), T-R2 (2), accumulation test (3) |
| Host answers null: as before | T-R3, first scan, on a hidden page, once |

**2. Lose, repeat or miscount: sound apart from E1.**

| Case | Result (source reading unless a test is named) |
|---|---|
| Second scan during the wait | `rescanReminders` never overlaps scans. The record is matched, so it is not counted again. `transitionLedger` answers null for a second `missed` of the same version |
| New miss during the wait | Added, one toast (test) |
| Number changes while the host is asked | It is read again after the answer. Toast and clear follow with no `await` between them |
| List restore | Arms are cleared, so nothing new is counted. A number still waiting is told once if the page goes on; a reload clears it |
| Reminders switched off | Closed misses are recorded and told with the switch off, as before |
| Timer stop and start | The number stays in the module and is told by the next timer. The product starts the timer once per page |
| Error in the record write | Adds 0, no toast; the next scan tries again, as before |
| Host question fails | `readHostNotices` answers null, so the toast comes at once, as before |
| Click on a notice opens the window | Told at the next scan, at most 60 s later. The page gets no `visibilitychange` from the tray (`H1.md`), so this delay is normal |
| Ordinary start | The window was visible 28 ms after the first one (`ROWS.md`), long before the first scan. If the answer were still "not visible", the next scan tells it |
| A post throws while a number waits | The timer stops and the toast is not shown. Rare; the coder named it. The E1 line covers the result: only the Missed list shows them |

**3. Deliveries: unchanged.**
- The missed toast still comes before the deliveries. `deliver` has no change, and its `host` value is the same as before whenever something is due.
- One question per scan at most (one call site; T-R4 and mutant d).
- Android returns before any of this. On macOS, Linux and Node pages `readHostNotices` answers null, so the toast comes in the same scan as before.
- Two browser tabs: each has its own number, and only the tab whose write changed the ledger counts the miss.

**4. Tests.**
- I ran `reminderTimer.test.ts` through the given command: exit 0, 45 of 45 passed.
- Saved red log: 2 failed, 43 passed on the old code. T-R1 and the accumulation test fail on "toast not called", which is the defect. T-R2, T-R3 and T-R4 pass there too; the coder says so and calls them guards.
- Mutants: I read `mutants.py` and the five logs and did not run them again. Each mutant changes what its name says, and each has a killing test for the right reason (a 2, b 4, c 1, d 2, e 2 failures). The saved original has the same SHA-256 as both source files at HEAD, so no mutant was left behind.
- No existing test was changed. "One toast for all, and never posted" still checks the visible start and now also kills mutant b.

**5. Comments and records.**
- The comments in `reminderTimer.ts` and `remindRuntime.ts` match the code. They state what holds, with no history. Line endings are still CRLF.
- Both commit messages are true.
- Round 1 E2: `ROWS.md` W8 is correct now.
- Round 1 E1: the closing keywords are right, one per issue. The switch, the rows and MC-16828 are described correctly. #2580 is open and is kept open for #2924.
- Round 1 E3: all three limitations are in the text. The lists of `PLAN.md` and `PLAN-4B.md` are covered.
- "No new crate version enters the lock file": true; `Cargo.lock` gains only two dependency names.
- "Gate 1 (both plans): editorial findings only": matches the tokens of `GATE1.md` and `GATE1B.md`.
- `Agents/stages/2934/GATE2.md` is byte-identical to the round 1 report.

## Rebuttals from round 1
None were made.

## Maintainer questions
None.

## Non-blocking improvements
Only the option described under E1.

## Not checked
- The fix on a real PC: a hidden login start, then opening the window.
- CI results on this HEAD, and the type check.
- The green runs of the other 14 test files: read from the logs (177, 180 and 300 passed), not repeated.
- The rest of the PR diff, which round 1 reviewed.

## Artifacts
- `N/gate2b/result.md` (this file)
- `N/gate2b-run.log` (my test run)
