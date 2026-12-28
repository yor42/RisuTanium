

# Plan: #3058 L46, scheduled runs that repeat every few hours or monthly
Base e2ec4ee0c, branch `claude/schedrepeat`. S = `src/ts/process/utility/schedules`, K = the Android Kotlin folder, N = `server/node`.

## Summary
- **Tier 2**: two new stored repeat kinds. Gate 2 by `opus-reviewer`; the changed contract is "which time is due, under which key".
- All time calculation stays in S/scheduleDue.ts. No Kotlin, no server code, no edit of S/scheduledRun.ts, unattendedRun.ts or scheduleState.ts.
- The false "clock was set back" is wider than the sizing says. Moving a daily run from 09:00 to 18:00 at 10:00, after that day's run, triggers it today. One condition changes.
- One file beyond the brief's list: S/scheduleLedger.ts, one condition in `lateMinutesFor`. Without it, an "every 12 hours" schedule can repeat a finished run after a flight west, when a long late start is set.
- About 230 application lines plus 11 strings in 7 other languages. No product question is open.
- A prototype of the calculator ran outside the repository. No repository test was run, so every reproducer below is DESIGNED, NOT DEMONSTRATED as a repository test.

## Requirements and scope
In scope: MC-17490 (both kinds, last day of a short month), the card, the list row, the clock notice (S3), equal keys on page and Android, editing between kinds.
Rulings kept: MC-13604 (a time counts per instant), MC-17480/17481 (late start; one catch-up with the latest missed run), MC-17060.
Not in scope: end times, minute intervals, several times a day, "last weekday", changes to limits, or to `auth` and the switches (session irisched).

## Facts checked
| Point | Finding | Where |
|---|---|---|
| Who names the repeat kinds | Only scheduleDue, scheduleRunRule, runCommands, runCopy, ScheduleRunCard and ScheduledRunsSection. No match in N, K, backup or Iris code | `git grep` for `weekly` and `weekdays` |
| Unknown kind in 0.1.6 | `inert`, trigger null, entry unchanged. The runner skips everything not `readable` | 0.1.6's own files executed on all 7 intervals and one monthly entry; `readItem` at 85fd31b75 |
| 0.1.4, 0.1.5 | Same reader; only `runPauseOf` was added later in the rule file | blob ids and diff 5c72b686f to 85fd31b75 |
| 0.1.6 on Android after a downgrade | Its first round revokes the prepared entry, because the id is seeded and has no readable arm | `seedUnknownOnce` and the sweep in 0.1.6's scheduleReconcile |
| Reconcile after every time | The entry changes after each run anyway, because the chat and the ledger change. Hourly means up to 24 re-preparations a day, only while the app is visible. Acceptable | `round`, `prepareInner`, `tick` in scheduleNativeSync |
| Android limits | `checkSlots` wants a non-empty list, distinct keys and rising times, with no count limit. File limit 8 MB; a schedule's share is 398,458 bytes with 20 stored | K/SchedDue.kt, `entryShare` |
| Android claim | Compares key and instant with the list, then the highest claimed instant of the id | `claim` in K/SchedClaims.kt |
| One run a day assumed? | No. Record keys, claims, stop marks and reports carry the key with hour and minute, plus the instant. The ledger keeps the newest entry and one `prior` | scheduleRecordKey, scheduleClaimPort, scheduleReportStore |
| Server storage | 256 records or 64 MB, then runs are skipped with `outbox-full` | `OUTBOX_LIMITS` in N/scheduleOutbox.cjs |

**Who uses `clock-changed`:** `pass` in S/scheduledRun.ts (page and server runner) will get `idle` with the next time, sets its timer to it and gives no notice. `nextOf` in S/runCommands.ts will show the next time instead of nothing. The notice viewer and the server notices only pass the event on. Kotlin has no such state.
Nobody relies on it for a last run between the current time and now: there `current.at > floor` is false, because the floor is at least `last.slotAt`. In 6,000 random cases with the old kinds and 8 zones, 75 changed from `clock-changed` to `idle` and no other result differed.

**Cost** (measured on this PC, node 26; a phone is slower by an unmeasured factor):

| | `dueSlot`, one call | Android list | Entries, bytes |
|---|---|---|---|
| daily, today | 0.14 ms | 0.26 ms | 32, 1.5 KB |
| every hour, window 1 day each way | 0.50 ms | 5.8 ms | 768, 35 KB |
| monthly, window 32 days, list 93 days | 0.03 ms | 0.06 ms | 3 or 4, 0.2 KB |

## Approach and stages
One PR, one stage. Order: calculator and rule, commands, preparer and ledger, texts, card and row, translations.

### S/scheduleDue.ts
```ts
export const HOUR_STEPS = [1, 2, 3, 4, 6, 8, 12] as const
export type HourStep = typeof HOUR_STEPS[number]
export function isHourStep(value: unknown): value is HourStep
export function isMonthDay(value: unknown): value is number      // integer 1..31
// WallRepeat gains:
    | { kind: 'hours', every: HourStep }
    | { kind: 'monthly', day: number }
/** The hours of one local day at which `repeat` runs, from `h` on. */
export function dayHours(h: number, repeat: WallRepeat): number[]
```

- `dayHours`: `[h]` for every old kind and monthly; for `hours` h, h + every and so on while below 24.
- `slotOn` becomes `slotsOn(trigger, date, zone): Slot[]`, one slot per hour of `dayHours`.
- `onDate`: `hours` is every day; `monthly` is `date.d === Math.min(repeat.day, last day of that month)`.
- `SEARCH_DAYS` becomes a value per kind: 8 for daily, weekdays and weekly (unchanged), **1** for hours, **32** for monthly. One day is enough for hours, because yesterday and tomorrow always have a time. The longest monthly gap is 31 days.
- New `distinctSlots(slots)`: sorts by instant and keeps the **first** of equal instants. `slotsAround` and `slotsWithin` both end in it. `slotsWithin` keeps the first already, so Android lists of existing schedules don't change. Example: New York, 14 March 2027, 07:00 UTC is `T02:00` everywhere.
- `readWallTrigger` accepts the new kinds only through `isHourStep` and `isMonthDay`. This matters: `every: 0` would loop forever in `dayHours`.
- `dueSlot`: the clock condition becomes `last.slotAt > now || last.at > now + CLOCK_SKEW_MS`; `afterCurrent` goes. Correct the file header, which describes the old rule, and the "about a month" comment in `slotsWithin`.

### S/scheduleRunRule.ts
`repeatReadable` gains `hours` (`isHourStep(repeat.every)`) and `monthly` (`isMonthDay(repeat.day)`), imported from scheduleDue, which has no imports of its own. Update the header.

### S/runCommands.ts
- `RunRepeatInput` gains both kinds, `every` and `day` typed `number`. `checkFields` refuses a value outside the lists with `invalid-time`; the card can't produce one.
- `storedRepeat` writes `{kind, every}` or `{kind, day}`. The old kinds keep their exact output.
- `applyRunEdit`: a table `REPEAT_MEMBER = { once: 'date', weekly: 'days', hours: 'every', monthly: 'day' }`. When the kind changes, the member of the **old** kind goes. Members this version doesn't know stay.

### S/schedulePrepare.ts
The horizon is 93 days for `monthly` and 31 for every other kind. Nothing else changes. Update the constant's comment.

### S/scheduleLedger.ts, `lateMinutesFor`
```ts
return lastSlot !== null && slot <= lastSlot ? stricterCap(lateMinutes, CAP_RANGES.lateMinutes.fallback) : lateMinutes
```

- Why: today only the same key counts as dealt with. With several times a day, an earlier one can come round again. Example: every 12 hours from 08:00, run in Seoul at 08:00 and 20:00, late start 0. In New York at 09:00 the 08:00 time is due again (executed) and would run an hour late.
- Keys are fixed-width dates and times, so text order is time order. In one zone a later instant always has a later key (209,644 pairs in 8 zones, none wrong), so nothing changes without a move west.
- MC-13604 stays: within the starting 15 minutes the run still comes. S/scheduledRun.ts already passes both keys and needs no edit.

### S/runCopy.ts
`repeatSummary` gains both kinds. New `runTimesText(hours: readonly number[], m: number): string`: `formatRunTime` per hour, joined with `Intl.ListFormat` (conjunction, as weekly does), in `cardRunsAt`.

### src/lib/Utility/ScheduleRunCard.svelte
- `REPEAT_KINDS`: once, daily, weekdays, weekly, hours, monthly.
- `hours`: a select "Interval" with the seven steps, default 4. Under it:
  1. the day's times, all of them, when the time field is filled;
  2. when `dayHours().length > caps.runsPerDay` and the limit isn't 0, `cardOverDayLimit`. `prepareRun` already returns the limits; nothing shows before they are read;
  3. on a server page (`hostKind === 'node'`), `cardServerKeeps`.
- `monthly`: a select "Day of the month" from 1 to 31, default the day of the start date. From 29 on, the line `cardMonthShort`.
- An edit starts from the stored values. `repeatInput` returns the new kinds. Selects use the style of the "Time to answer" select. Don't touch the authority code.

### src/lib/Setting/Pages/ScheduledRunsSection.svelte
`daysOf` returns null for both kinds, so the row shows the sentence instead of the week strip. A strip with seven filled days would look like "once a day". The large time stays the start time.

### Strings (src/lang/en.ts, `scheduledRuns`; the translator adds the 7 other languages)
| Key | English |
|---|---|
| `repeatHours` | `'Every few hours'` |
| `repeatMonthly` | `'Monthly'` |
| `repeatHoursOn(hours)` | 1: `'Every hour until midnight'`, else `` `Every ${hours} hours until midnight` `` |
| `repeatMonthlyOn(day)` | to 28: `` `Monthly on day ${day}` ``, from 29: `` `Monthly on day ${day}, or on the last day of a shorter month` `` |
| `cardInterval` | `'Interval'` |
| `cardIntervalOption(hours)` | `` `${hours} ${hours === 1 ? 'hour' : 'hours'}` `` |
| `cardMonthDay` | `'Day of the month'` |
| `cardMonthShort` | `'In a shorter month it runs on the last day.'` |
| `cardRunsAt(times)` | `` `Runs at ${times}` `` |
| `cardOverDayLimit(runs, limit)` | `` `This is ${runs} runs a day. The limit for all schedules together is ${limit}, so the rest are skipped. You can change it in Settings, under Limits.` `` (`runs` is always 2 or more) |
| `cardServerKeeps` | `"The server keeps a limited number of results until you open the app. When it's full, later runs are skipped."` |

The clock texts stay; they are now true whenever they show.

## Expected files
Application: the five S files above, S/scheduleLedger.ts, the two Svelte files and 8 language files.
Tests: scheduleDue, scheduleSlotsWithin, scheduleRunRule, scheduleLedger, schedulePrepare, runCommands and runCopy; the card and section tests; new S/tests/scheduledRunRepeat.test.ts and S/tests/olderReader016.test.ts with `S/tests/fixtures/reader016/`.
Two existing tests change on purpose: the card's "radio group of the four kinds", and in scheduleRunRule the "unknown repeat kind" `{kind:'monthly'}`. That one becomes `{kind:'yearly'}`, and `monthly` without `day` gets its own row. The same line in scheduleDue.test.ts stays valid.

## Invariants and compatibility
1. **Old schedules:** same times, keys, stored form and confirmation. `scheduleArmHash` isn't touched and nothing is rewritten.
2. **One key per instant** in `dueSlot`, `latestSlotAt` and `slotsWithin`.
3. **No second run:** a time is due only above `max(floorAt, last.slotAt)`. Both claims check that again.
4. **A clock really set back** still gives `clock-changed`, and nothing runs until the time catches up.
5. **Both readers agree:** `repeatReadable` and `readWallTrigger` accept the same repeats.
6. **Older versions:** 0.1.4 to 0.1.6 keep such an entry as stored, list it under "Made by a newer version" and never run it. `.bin` leaves out all schedules, as today.

**The 0.1.6 fixture.** `fixtures/reader016/` holds five files copied verbatim from 85fd31b75: scheduleRunRule, scheduleList, scheduleActions, remindRule and scheduleDue. They import only each other and one type. The test computes each file's git blob id (SHA-1 of `blob <length>\0` plus the text with LF) and compares it with these constants:

- scheduleRunRule.ts 89fb6b2b16f847f58b44d1a6b1f21c39376d34fe, scheduleList.ts cd065d8ab7f7df2da0a281ce9454b87d5e37d174
- scheduleActions.ts cb775637ec39375784efae5f52b7c72d84209c9a, remindRule.ts 94ca2c1fbc76b261d94e8bb6da2f51d5e045eae9
- scheduleDue.ts 26817e181524fec01be457c2b57682efb9be7689

No git is needed in CI, and an edit of a copy fails the test. The Gate 2 reviewer checks the constants once with `git rev-parse 85fd31b75:<path>`. The entries fed to the old reader come from the real `createRun`, not from hand-written JSON.

## Acceptance scenarios
- **A1** 08:00 every 4 hours runs at 8, 12, 16 and 20, the same every day. 23:00 every 2 hours runs once.
- **A2** Monthly on 29, 30 and 31 runs on the last day of short months, over a leap year and a year change.
- **A3** Spring: two times on one instant run once, under the same key on page and Android. Autumn: the repeated hour runs once.
- **A4** After several missed times, one catch-up with the latest; the next time runs normally.
- **A5** An ordinary edit shows the next time and no clock notice. The next run comes on time, once.
- **A6** A clock that was really set back repeats nothing.
- **A7** After a move west, a finished run doesn't come again late.
- **A8** The Android list reaches about 3 months for monthly and 31 days for the rest.
- **A9** An edit between any two kinds leaves no member of the old kind.
- **A10** 0.1.6 keeps the entries unchanged and runs none.
- **A11** Card and row show the texts above, each only under its condition.

## Required tests
R = regression reproducer (base e2ec4ee0c), G = guard that passes before and after, N = guard for new behavior. N tests fail on the base only because the kind is unknown there, so they are not reproducers.

| ID | For | Class | Test | Base failure or fixture |
|---|---|---|---|---|
| T1 | A5 | R | `dueSlot`: daily 09:00 ran, edited to 18:00 and to weekly, at 10:00: `idle` with the next time | Gives `clock-changed` (seen on a copy of the base file) |
| T2 | A5 | R | Runner: run done, item edited to a later time and confirmed: no event; at the new time exactly one request | One `clock-changed` event |
| T3 | A5 | R | `editRun` then `listRuns`: `nextAt` is the new time | `nextAt` is null |
| T4 | A6 | G and N | Existing clock tests stay as they are (G). Hourly: 14:00 ran, clock back to 12:30, and in a second case to 13:50 (inside the 15-minute skew): event, no request; at 14:00 none; at 15:00 one (N) | runner harness |
| T5 | A1, inv. 5 | N | One table of repeats through `runRule` and `readWallTrigger`: `every` 0, -1, 5, 24, 1.5, `'2'`, absent; `day` 0, 32, 1.5, absent; all valid ones | |
| T6 | A1 | N | `slotsWithin` over two days; `dayHours` for 00:00 every hour gives 24 | |
| T7 | A2 | N | Days 29, 30 and 31, December 2027 to March 2028 and February 2027. On 31 January before the time, `latestSlotAt` is 31 December; after the time, the next is in February | |
| T8 | A3 | N | New York and Berlin, spring and autumn 2027: stepping through `dueSlot` gives the same keys and instants as `slotsWithin`, and `latestSlotAt` agrees at each step | |
| T9 | A4 | N | Runner, late start 0, five hourly times missed: one request, for the latest; one more at the next hour | |
| T10 | A7 | N | `lateMinutesFor` with an earlier, equal, later and null last key. Runner: every 12 hours, Seoul to New York: late gives `missed`, within 15 minutes it runs | ledger written by the real claim |
| T11 | A3, A8 | N | Preparer, hourly in New York on 14 March 2027 at 07:05 UTC: the first key equals `dueSlot`'s; keys distinct, times rising. Monthly on the 5th at 23:30, seen from 5 October: 5 November, 5 December and 5 January | real preparer |
| T12 | A8 | G | The existing 31-day test for daily | |
| T13 | A9 | N, partly G | `editRun` from each of the 6 kinds to each other: exact `repeat`, unknown member `extra` kept, row `active`, `nextAt` set | |
| T14 | inv. 1 | G | `createRun` with the four old kinds: exact stored trigger, and a hash equal to a constant recorded on the base | constants from the base |
| T15 | A10 | N, with the old reader as fixture | Entries from `createRun` through 0.1.6's `readSchedules`: `inert`, deep-equal, trigger null; a daily one is `readable`; blob ids match | `fixtures/reader016` |
| T16 | A11 | N | `repeatSummary` for 1 and 4 hours, day 28 and 31; `runTimesText` | |
| T17 | A11 | N | Card: saves both kinds; an edit opens with the stored values; the times line follows time and interval; the limit line for 24 against 10, but not for 4 against 10, equal numbers or limit 0; the server line only on a server page with `hours`; the short-month line from 29 | |
| T18 | A11 | N | Section: both kinds show the sentence and no strip | |
| T19 | strings | G | `localeParity` | |
| D1 | cost | diagnostic | On the Note 9: time of the hourly 31-day list in one round. No pass limit; see Risks | |

## Mutants to kill
| Mutant | Killed by |
|---|---|
| M1 the clock condition compares with `current.at` again | T1, T2, T3 |
| M2 the `last.slotAt > now` part is removed | T4 |
| M3 `distinctSlots` missing in `slotsAround` only | T8, T11 |
| M4 monthly window 8 or 30 | T7 |
| M5 `Math.min(day, last day)` without the last day | T7 |
| M6 `dayHours` goes past midnight or leaves out the start | T6 |
| M7 one reader accepts `every: 5` or `day: 0` | T5 |
| M8 monthly horizon 31 | T11 |
| M9 `lateMinutesFor` with `===` | T10 |
| M10 `applyRunEdit` leaves out `every` or `day`, or deletes unknown members | T13 |
| M11 `storedRepeat` changes an old kind | T14 |
| M12 the card's limit line uses `>=`, or ignores 0 | T17 |
| M13 one letter changed in the fixture; its rule accepts `hours` | T15 |
| M14 `daysOf` returns all days for `hours` | T18 |

Run M7 with a time limit: a reader that accepts `every: 0` hangs the test.

## Risks and trade-offs
- **Phone load:** the hourly list costs about 6 ms on this PC per schedule and reconcile round. If D1 shows a visible delay with several hourly schedules, read the zone offset once per day when it doesn't change around that day. That is a change inside `slotsOn`; it isn't built now.
- **Merge:** irisched edits other parts of the card and the language files. Merge main before Gate 2.
- **Trade-off:** the times line lists up to 24 times and wraps on a phone. A shorter form would need more strings.

Known limits, one line each for the PR body:

- Clock changes: with a start time at minute 30, spring gives two runs half an hour apart. In autumn the repeated hour runs once, so two runs are two hours apart.
- Runs over the daily limit are each recorded as skipped.
- With "Pause and ask me", each run can add its own question; at most 8 wait at once.
- A phone that isn't opened for more than 31 days (about 3 months for monthly) has no times left in its list, as today.
- If the clock was more than a day ahead when an hourly schedule was confirmed and is then set back, the row shows no next time until it catches up.

## Premises
- REOPENED: only scheduleDue works out times and Kotlin gets a finished list; 0.1.6 keeps and doesn't run unknown kinds (reader executed); two spring times on one instant get different keys today; an edit gives `clock-changed`, also without a new kind (executed); 5 November 23:30 is outside the 31-day list (executed); the hash covers the whole trigger.
- INHERITED FROM SIZING: 0.1.3 keeps the field unread; at most 8 questions wait.

## Open items
- **Product questions:** none. The key order in `lateMinutesFor` applies MC-17480 and MC-13604 to several times a day; it is no new ruling.
- **For the session:** confirm that S/scheduleLedger.ts may be edited. No other session is named as its owner in the brief.
- Scratch files, outside the repository: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedrepeat/scratch` (`dueNew.ts` is the prototype; `run.mts`, `s3.mts`, `mono.mts` and `old2.mts` are the checks). The last part of `run.mts` was stopped because it was too slow; `s3.mts` and `mono.mts` cover it with shorter ranges: 441 hourly patterns around clock changes and 72 monthly patterns over two years, none wrong.
