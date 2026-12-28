[EDITORIAL]

# Gate 1, #3058 L46 (round 1)

Plan: `PLAN-repeat.md`. Source read: worktree `schedrepeat`, HEAD e2ec4ee0c, clean. S = `src/ts/process/utility/schedules`, K = the Android Kotlin folder.

## Summary

The mechanism holds. I found no path on which saved data is lost, an existing schedule changes, or an older version runs or alters a new entry. No finding is SUBSTANTIVE.

Two plan texts need correction before implementation:

- **F1:** acceptance scenario A7 is false as written, in the plan's own example. The `lateMinutesFor` change protects only the first repeated time after a move west.
- **F2:** T11 does not kill mutant M3, although the table says so. T8 does.

Neither needs a new design round. The session can check both corrections by reading the changed lines.

## Findings

### F1 EDITORIAL (false claim), known-limitation for the behavior: A7 and invariant "no run comes again late" hold for one time only

- **Claim:** "After a move west, a finished run doesn't come again late" (A7), by `slot <= lastSlot` in S/scheduleLedger.ts.
- **Cause:** the rule compares with the *newest* ledger key. The first repeated time is recorded (`missed`, or `done` when it was on time), and that lowers the newest key. `recordOutcome` and `claim` accept it, because `lookSlot` in S/scheduleClaimPort.ts compares instants only. The next repeated time then has a larger key and gets the full late start.
- **Executed** (`scratch-g1/a.mts`, the plan's prototype plus the plan's rule; every 12 hours from 08:00, done in Seoul at 08:00 and 20:00, late start 0, then New York):

| App opened, New York | Time due | Plan's rule | Today's rule |
|---|---|---|---|
| 09:00 | 08:00 | missed | runs 60 min late |
| 21:00 | 20:00, finished in Seoul | **runs 60 min late** | runs 60 min late |

  Every 4 hours from 08:00: only 08:00 is stopped. 12:00, 16:00 and 20:00 run late again.
- **Steps:** an `hours` schedule; late start raised above 15 or set to 0; a move west by about two intervals or more; the app closed at the second repeated time and opened before the following one.
- **Likelihood:** rare; all four must meet. **Loss:** some extra requests on one day. MC-13604 already gives the same runs when the app is open at that time.
- **Why not SUBSTANTIVE:** gates.md, "What may block a change", point 3: a rare case is a known limitation, a failed acceptance row included. It differs from F1 of L49: there, a one-hour move was enough and repeated every finished one-time schedule of any age. The same-key rule still covers that case.
- **Reverse side of the same line:** after a move west, an edit to an earlier time gives a time that was never dealt with a key at or below the last one. Example: a daily run done at 20:00 in Seoul, then edited to 09:00 at 07:00 in New York on the same date. If the app is closed at 09:00, that run is recorded as missed despite a long late start. Also rare, but it touches the old kinds, which the plan says do not change.
- **T10 hides it:** its runner part checks one repeated time only, so it passes while A7 is false.
- **Closes when** one of these is written into the plan:
  - (a) *Preferred, smaller:* leave S/scheduleLedger.ts as it is. Remove A7, T10 and M9. Add the known-limit line below. "Open items", "For the session", then has nothing left to confirm.
  - (b) Keep `<=`, but limit A7 and the function's comment to "the first repeated time", let T10 also show the second one, and add the known-limit line.
- **Known-limit line for the PR body:** "After a move to a zone further west, an 'every few hours' schedule with a long late start can run times of that day again, late, that already ran before the move."

### F2 EDITORIAL, fix-in-this-PR: T11 does not kill M3

- M3 leaves `distinctSlots` out of `slotsAround`. `latestSlotAt` and `dueSlot` both use `slotsAround`, so under M3 both give `T03:00` and "the first key equals `dueSlot`'s" stays true.
- **Executed** (`scratch-g1/b.mts`, New York, 14 March 2027, 07:05 UTC): with M3 both keys are `2027-03-14T03:00`, equal.
- What M3 really breaks on Android: an entry prepared before the change (06:30 UTC) lists `T02:00`, and the page then claims `T03:00`. K/SchedClaims.kt refuses that as `unarmed`. The same script shows the key missing from the earlier list.
- T8 compares `dueSlot` with `slotsWithin` and does kill M3, so the property is tested.
- **Closes when** T11 names the literal key `2027-03-14T02:00`, or prepares at 06:30 UTC and expects `dueSlot`'s key at 07:05 UTC in that list. Otherwise, take T11 out of the M3 row.

## Attacks that failed (the plan holds)

- **Clock condition.** Users are `pass` in S/scheduledRun.ts and `nextOf` in S/runCommands.ts, nothing else.
  - Old kinds, 20,000 random cases in 12 zones, base against prototype: 4,174 went from `clock-changed` to `idle`; no other result differs.
  - For a last run at or before now, `current.at > floor` is false whenever the old condition was true, so nothing becomes due that was held before.
  - Clock really set back: `last.slotAt > now` keeps the guard. The existing clock tests in scheduleDue.test.ts and scheduledRunRemediation.test.ts use a last slot later than now, or a recorded time beyond the skew, so they stay valid.
  - T4's 13:50 case is the one that kills M2. The 12:30 case alone would not, because `last.at` still catches it. Keep both.
- **Window of 1 day for `hours`, 32 for `monthly`.** 6,960 random cases in 12 zones, among them Lord Howe, Cairo, Beirut, Santiago, Chatham, St. John's, Casablanca and Troll. The latest and the next time equal those of a wide list; none wrong. A late start of 0 needs only the latest missed time, and that is always today's or yesterday's.
- **Keys within one zone.** In the hourly lists of the same run, a later instant always has a later key. The change in `lateMinutesFor` therefore does nothing without a zone move, the year change included. A move east gives later keys, so nothing changes there.
- **Android.**
  - `checkSlots` (K/SchedDue.kt) needs distinct keys and rising times and has no count limit. The deduplicated list satisfies it.
  - `claim` needs key and instant in the list, an equal arm hash and an instant above every row of the id. An entry prepared before an edit is refused by its arm hash.
  - `candidates` (K/SchedRearm.kt) takes only the latest due time, so an hourly schedule catches up once.
  - The server's 256-record limit has no counterpart in K/SchedOutbox.kt, so showing that line only on a server page is right.
- **Older versions.**
  - 0.1.6's own files read `hours` and `monthly` as `inert`, and the list stays unchanged (executed).
  - The rule file at 5c72b686f and 038304591 (v0.1.5) differs from 85fd31b75 (v0.1.6) by `runPauseOf`, its two constants and a comment. The other four files are identical.
- **0.1.6 fixture.**
  - The five files import each other and, as a type, `JsonObject` from `src/ts/storage/blockFrame`; nothing else.
  - All five constants match `git rev-parse`.
  - The hash after CRLF to LF gives the same ids (executed). The repository has `core.autocrlf` on and no `.gitattributes` rule for this folder, so that normalization is needed on Windows. CI needs no git.
  - No Windows vitest run was made.
- **Existing schedules.** Stored form, `scheduleArmHash` and the keys of the old kinds are untouched. The old kinds have one time a day on distinct dates, so `distinctSlots` drops nothing in the clock changes tested.
- **Other readers of the repeat kinds.** My own search finds the files the plan names, and no Kotlin or server code.
- **Mutant table.** Apart from M3 with T11, the named tests would catch the mutants, by reasoning. The R tests T1 to T3 fail on the base for the intended cause.

## Copy

The eleven texts follow the ui-copy rules: sentence case, straight quotes, real plurals, and outcomes instead of internals.

## Simpler path

Yes, one: option (a) of F1. The shared ledger rule was made for one time a day. A single stored key can't say which of several times were dealt with before a move. A full fix would need a stored highest key in the state file and in the Android claims, which is not worth it for this case. Leaving the file alone drops a changed contract, a test and a mutant.

Otherwise none found. One calculator file, with a finished list for Android, is already the small design.

## Maintainer questions

None. F1 needs no ruling: MC-13604 already says that a run comes again when its local time comes round.

## Non-blocking improvement (advisory)

`cardOverDayLimit` says "in Settings, under Limits". Other texts name the path, for example "Settings > Slash commands". The limits are in the "Scheduled runs" section of the page "Reminders and scheduled runs". Naming that section helps the user find them, at the cost of a slightly longer line.

## Not checked

- No vitest, type check, build, Gradle or device run (the brief forbids the first three). Every planned test is judged by reading.
- The runner side of F1 is a small simulation: prototype `dueSlot`, the plan's `lateMinutesFor` and the ledger order as read. It is not the real runner harness.
- The cost table was not measured again.
- The limit of 8 waiting questions and the claim that later times run while one waits were not traced.
- Translations don't exist yet.

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedrepeat/scratch-g1/`: `a.mts` (move west, old kinds, windows, 0.1.6 reader, blob ids), `b.mts` (M3 against T11), `dueNew.ts` (copy of the plan's prototype), `dueBase.ts`, `dueM3.ts` and `old/` (0.1.6 files, with `.ts` added to the import paths). Nothing in the repository was changed.
