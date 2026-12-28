[EDITORIAL]

# Gate 2, #3058 L46, PR #3130 (round 1)

Commit read: a7cc56e53b936310e0815af0a02b10c2fd0f10ff (also the PR's head). Base: origin/main 326003117. The worktree was clean before and after. S = `src/ts/process/utility/schedules`, K = the Android Kotlin folder.

## Summary

The behavior is accepted. None of the three strict requirements is broken: older versions keep the entries and don't run them, no run starts twice or gets lost in the cases I ran, and existing schedules are unchanged.

There is one finding, a false comment. Closing it changes no behavior and needs no new gate round.

At my last look the six unit-test shards of CI were still pending. "Check, build and release check" had passed.

## Findings

### F1 EDITORIAL, fix-in-this-PR: the comment on `searchDays` is false for `hours`

- **Where:** S/scheduleDue.ts, the comment above `searchDays`: "How many local days before and after today are searched ...: more than the longest gap between two slots of the kind."
- **Why it is false:** `hours` returns 1, but its longest gap is a full day. 23:00 every 2 hours runs once a day (acceptance row A1). The sentence holds for 8 days (weekly) and 32 days (monthly).
- **Consequence:** the code is right, for a different reason: every local day has at least one time, so yesterday and tomorrow are enough. A reader who trusts the sentence would misjudge the window.
- **Steps, likelihood, loss:** none for users.
- **Closes when** the comment gives a true reason for `hours`, for example: "enough to reach the slot before and the slot after today's; an `hours` repeat has one on every day".
- **Plan-level:** no.

## Strict requirements

### 1. Older versions: holds

- The five fixture files have the same blob ids as `85fd31b75:<path>` (`git rev-parse`, all five equal).
- 0.1.4 and 0.1.5 have the same five reader files as each other. They differ from 0.1.6 only in scheduleRunRule.ts.
- **Executed:** I ran the readers of all three versions on all 7 intervals, all 31 days and one daily entry. The 38 new entries are `inert`, their trigger reads null and the list stays byte-equal. The daily entry is `readable`.
- 0.1.4's store refuses to edit or pause an inert entry and copies it through unchanged (read, not run).

### 2. No run twice, none lost: holds

- **Clock condition, executed:** 15,000 random cases with the old kinds in 14 zones, base against new. 3,538 went from `clock-changed` to `idle`. No other result differs, and none of the 3,538 had a last run after now or a recorded time beyond the skew.
- **By reading:** when the old condition held and the new one doesn't, the latest time is earlier than the last run. The floor therefore stops it, so nothing that was held back becomes due.
- **Window and keys, executed:** 672 hourly simulations around the 2027 clock changes (14 zones, a plain date in the four without one; all 7 intervals, start times 00:00, 00:30, 01:00 and 02:30). 84 monthly simulations ran over 330 days (days 1, 5, 28, 29, 30, 31).
  - Stepping through `dueSlot` gives exactly the keys and instants of `slotsWithin`, once each.
  - The next time is right at every step.
- **Monthly rule, executed:** every day from 1 to 31 in every month of 2026 to 2031 gives one run, on the chosen day or the last day of the month.
- **Page and server runner:** both use `pass` in S/scheduledRun.ts, which is unchanged. The claim refuses any time at or before the last one (`lookSlot`).
- **Android, by reading:** it takes the finished list. `candidates` in K/SchedRearm.kt takes only the latest due time and only times above the highest claimed instant. An edit changes the arm hash, so an old entry is refused.
- **Clock really set back:** T4 passes for 12:30 and 13:50. Without the `last.slotAt > now` part, the 13:50 case fails.

### 3. Existing schedules: holds

- In every tenth of the 15,000 cases, `slotsWithin` (31 days) and `latestSlotAt` were compared with the base too. No difference.
- `storedRepeat` keeps the old output, and scheduleArmHash.ts is unchanged. T14 passes with its fixed stored forms and hashes. I didn't recompute those hashes on the base.

## Also checked

- **Card, zone answer (executed with my own probes):**
  - The untouched day of the month moves with the server's zone (30 to 1), and Save stores the moved day.
  - A chosen day stays. The stored day of an edited schedule stays.
- **Card, edits:** switching an edit from hours to monthly, weekly and back keeps "every 6 hours" and saves only that.
- **Card, lines:** the limit line doesn't show when the preview is refused, when the limit is off or when the numbers are equal. The server line shows only on a server page with `hours`.
- **Wrong or foreign `every` or `day`:** both readers accept the same values. A wrong one is kept as "Made by a newer version" and never reaches the loop in `dayHours`.
- **Files that must not change:** scheduledRun.ts, unattendedRun.ts, scheduleState.ts, scheduleLedger.ts, scheduleArmHash.ts, `server` and `src-tauri` have no diff. The card's authority code has none either.
- **English strings:** they follow the copy rules. Each line shows only where it is true.
- **Translations:** all 11 keys in 7 languages, with the same parameters and the same 28/29 and 1/many branches. The settings path uses each language's own page title and "Limits" heading.
- **Other comments:** true. No history and no line numbers.
- **Commit messages:** their claims match the diff. Line endings are kept, and `git diff --check` is clean.
- **Checklist:** all five points are done as written.

## Mutants (mine, in the scratch copy)

| Mutant | Result |
|---|---|
| The base's clock rule | killed by T1, T2, T3, so these reproduce the defect |
| No `last.slotAt > now` | killed by T4 (13:50) and two older tests |
| No skew part | killed by an older clock test |
| `distinctSlots` keeps the last of equal instants | killed by T11 |
| Monthly window 30 | killed by T7 |
| Floor ignores the last run | killed, 11 tests |
| Run rule accepts any numeric `every` | killed by T5 |
| Old kind's member stays | killed by T13, 21 tests in all |
| Limit off ignored; server line everywhere | killed by T17 |
| **Window for `hours` 0 instead of 1** | **survives** |
| **Zone answer leaves the day of the month** | **survives** |
| **Limit kept after a refused preview** | **survives** |

## Non-blocking improvements (advisory)

1. **A test for the window of `hours`.** No test looks across midnight. With a window of 0, "08:00 every 4 hours" shows no next time at 21:00, and a missed 20:00 run is not caught up at 07:00. The real code does both correctly (executed). Two assertions in scheduleDue.test.ts are enough:
   - at 21:00 after the 20:00 run, the next time is 08:00 tomorrow;
   - at 07:00 with 16:00 as the last run, yesterday's 20:00 is due.
2. **A test for the zone answer and the day of the month.** The existing test "a late answer moves an untouched time and once date" can take it. The behavior is right today.

The third surviving mutant isn't worth a test: without a usable preset the card can't save anyway.

## Maintainer questions

None.

## Lines for the PR body

Known limits, all accepted before this review:

- After a move to a zone further west, an "every few hours" schedule with a long late start can run times of that day again, late, that already ran before the move.
- With a start time at minute 30, the spring clock change gives two runs half an hour apart. In autumn the repeated hour runs once, so two runs are two hours apart.
- Runs over the daily limit are each recorded as skipped.
- With "Pause and ask me", each run can add its own question; at most 8 wait at once.
- A phone that isn't opened for more than 31 days (about 3 months for monthly) has no times left in its list.
- If the clock was more than a day ahead when an hourly schedule was confirmed and is then set back, the row shows no next time until it catches up.

The PR body doesn't list these yet.

## What was run

- `git rev-parse` for the fixtures and for the reader files of the three older versions.
- Vitest through lightrun in the scratch copy of the commit:
  - 10 targeted files: 682 passed (scheduleDue, scheduleSlotsWithin, scheduledRunRepeat, schedulePrepare, runCommands, olderReader016, scheduleRunRule, runCopy, the card and the section).
  - Two probe files, 146 passed: the older readers, and the card's tests with five probes added.
  - 13 mutants, each restored afterwards.
- Simulations with node on copies of the old and new scheduleDue.ts. My first monthly simulation asked for more than the 400 days `slotsWithin` allows and reported false differences. The figures above are from the rerun with 330 days.

## What was not checked

- svelte-check, build and the full suite: CI's part.
- localeParity was not run by me; I compared the translations by reading.
- No phone or Gradle run. The Android side is judged by reading. D1 (time of the hourly list on the Note 9) is open.
- No separate run of the server runner. It shares `pass` and the calculator, which were tested on the page.
- That later runs continue while a question waits, and the limit of 8 questions: taken from the plan.

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedrepeat/scratch-g2/`:

- `calc/`: `sim.mts`, `sim2.mts`, `w.mts` and the copies of scheduleDue.ts.
- `repo/`: scratch copy of the commit with `g2old.test.ts`, `g2card.svelte.test.ts` and the readers of 0.1.4 and 0.1.5. Its node_modules junction is removed.
- `mut.mjs`, `mut.log`, `probe.log`.

Nothing in the repository was changed.

## After the review (session, 2026-12-28)

- F1: the comment gives the true reason for each kind.
- Improvements 1 and 2: both tests are added. With a window of 0 for `hours`, and with a zone answer that leaves the day of the month, they fail.
- No application code changed after a7cc56e53, only that comment.
