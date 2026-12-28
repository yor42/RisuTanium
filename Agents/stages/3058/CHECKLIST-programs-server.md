# #3058 L50, second part: corrections to the plan after Gate 1

These win over [PLAN-programs-server](PLAN-programs-server.md) where they differ. Source: [g1-programs-server](g1-programs-server.md).

1. **E1, test.** P22 gets a case with a stored yes for `run:A` and a start for `run:B` (same command, arguments, environment): refused with `approval-needed`, nothing starts. Mutant M25: a `run:` start ignores the owner of the row.
2. **E2, text.** In `cardProgramsWarningServer` the sentence about rights reads: "The program has the server's rights: it can read, change and delete every file the server's account can reach, including the app's saved data and keys, and use the internet."
3. **E3, text.** `failPrograms` reads: "Couldn't update the permission for this schedule's programs, so the schedule wasn't changed. Try again." The failure table also covers a lost answer to step 2: the yes may already be gone, and the unchanged schedule then runs without its program and reports it.
4. **E4, readme.** N/readme.md is also corrected in "How long a program runs" (a run's program ends with the run; the 17th program doesn't end it; a run at the limit is refused), "Sharing" (never shared), "The question" (the tick and the save are the yes) and "Where the answers are kept" (schedules too).
5. **Known limitation, PR body.** If `/api/caps` can't be read when the card opens, a save keeps the stored picks and gives them a yes although the list wasn't shown.
6. **Changed secret (plan, "A yes when something changes" and A11).** Typing a new secret value in the app renews the server's definition (`rev`), so the tick no longer fits either: the run reports "changed since you allowed it" and the program must be ticked again. Seen on the running server. "Needs your permission again" comes after a revoke or a restore.
