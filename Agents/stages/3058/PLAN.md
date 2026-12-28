# #3058 part 1 plan: scheduled runs without maximums (L43), no MCP block on Android (L44)

Date 2026-12-28, base 20b096f39. Rulings: MC-17084 (what is built), MC-13148 (starting values stay), MC-13701 and MC-13705 (replaced in part), MC-350, core rule MC-17060.

Path keys: S = `src/ts/process/utility/schedules`, K = `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium`.

## Size tier

Tier 1: this plan, one Gate 2, one round of fixes. The user raises or turns off their own limits. The stored shape, its version, the write order and the readers of older versions stay as they are. Gate 2 goes to an `opus-reviewer`, because the diff touches the native claim checks and values that older versions read.

L49 (how late a missed run may start) is not in this PR. It needs a new stored value and new logic for choosing between several missed runs on Android (`SchedTarget.pick` takes the earliest one still in time, the page takes the latest).

## Where the limits live

`caps` in `consent/schedule-state.json` (Node: `save/__schedule-state.json`) and, on Android, a copy in `due-v1.json`. Neither is in the database, a preset, a card, a `.bin` or a `.rtb`. The only writers are `saveRunCaps` and `resetRunCaps`, called by the Limits card in Settings; the reconcile copies the saved values to Android. So there is no new database field and no rule for `settingsReport.ts`.

## Meaning of a value, the same in S/scheduleLedger.ts and K/SchedDue.kt

- Exactly 0: no limit.
- Missing or not a finite number: the starting value.
- Anything else: rounded down, at least the smallest value (100 tokens, 1 minute, 1 run, 1,000 tokens a day, 1 schedule). 0.5 is therefore never "no limit". No largest value.

The Node runner is the same page code. The server file does not look at `caps`.

## What each limit does at 0

| Limit | At 0 |
|---|---|
| Reply tokens | The preset's own length, else the app's setting (the request names no length) |
| Minutes | No timer. Stop, a restore, switching schedules off and the end of the app still end the run. On Android in the background the existing bound of 2.5 or 9 minutes always applies, because the system ends the job anyway |
| Runs and tokens a day | Never refuse. The counters go on, so a limit set later counts today's runs |
| Schedules | Creating one is never refused for the count |

Large values: a timer takes at most 2^31-1 ms (a longer one would fire at once), and the Android side cuts the minutes before it multiplies.

## Other places that limited runs

- The 10 background runs a day per chat (`CONVERSATION_RUNS_PER_DAY`) goes. `convAllowance` stays in the entry, since every native version refuses an entry without it; it is null without a daily limit.
- The size share of one entry in the 8 MiB due file was divided by the limit for schedules, so a very large limit would have refused every entry. It is now divided by the stored schedules, by 20 at least (by the limit when that is lower).
- Android answered a snapshot of more than 256 schedules with an error, which would have stopped all of them. That check goes.

## What older versions do (read from the code of each release)

- 0.1.3 (e69ebe03e) has no scheduled runs and never reads the file.
- 0.1.4 (5c72b686f), 0.1.5 (038304591) and 0.1.6 (85fd31b75), page and Android: a value above their range counts as their maximum (8,000 tokens, 15 minutes, 50 runs, 2,000,000 tokens, 50 schedules), and 0 counts as their smallest value (100 tokens, 1 minute, 1 run, 1,000 tokens, 1 schedule). They change nothing on disk until the user saves or resets the limits there. The count is checked only when a schedule is created, so existing schedules all stay and run. One exception: with more than 256 schedules their Android code answers an error and runs none of them in the background; all stay stored. After going back to such a version, a limit of 0 therefore means short replies and one run a day until the limits are set again.

## L44

`prepareDueEntry` no longer refuses with `needs-tools` because an MCP server is ticked in some workspace. A request that really carries tools is still refused (L45 is a later part).

## Texts

One line above the limits says that runs can cost money unnoticed. The minutes field says at 0 that a hung run goes on until Stop, that other runs wait and that a run more than 15 minutes late is missed; this answers the question from #3047. On Android it names the background bound.

## Tests

Shared vectors for page and Kotlin (all zeros, forms of zero, large values), save and read of 0 and large values, claims and attempts at 0, a run without a time limit that a Stop ends, entry shares with 1 and 50 stored runs, a snapshot of 1,000 items, the platform bound with 0 and huge minutes, the card's lines.
