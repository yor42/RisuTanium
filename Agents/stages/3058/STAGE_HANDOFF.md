# #3058 stage handoff: part 1 (L43, L44)

Date 2026-12-28. Session schedlimits, branch `claude/schedlimits`, PR #3112, base 20b096f39. Plan with the behavior of the older versions: `PLAN.md` in this folder. The issue stays open for parts 2 and 3.

Path keys: S = `src/ts/process/utility/schedules`, K = `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium`.

## Completed

- L43: the five limits have no maximum, 0 turns one off, on the page, in the Node runner and in the Android code. The 10 background runs a day per chat are gone.
- L44: an MCP server ticked in a workspace no longer stops background schedules on Android.

## Decisions in the code

- One meaning for a stored value: `capValue` in S/scheduleLedger.ts and `SchedCapsReader` in K/SchedDue.kt. Exactly 0 is no limit; missing or not finite is the starting value; the rest is rounded down and at least the smallest value. The shared vectors `src-tauri/gen/android/app/src/test/resources/sched/caps-vectors.json` hold both sides to it.
- Never compare a count with a limit directly: use `capReached`, `capLeft`, `stricterCap`, `cappedReplyTokens`, `capMinutesMs` (page) and `SchedCapsReader.reached` (Kotlin). A plain `>=` reads 0 as "nothing left".
- The stored shape and its version did not change. The limits live in `consent/schedule-state.json` (Node: `save/__schedule-state.json`) with a copy in Android's `due-v1.json`, never in the database or a backup. Only the Limits card writes them.
- `convAllowance` stays in every prepared entry (null without a daily limit): the native code of 0.1.4 refuses an entry without it.

## For the next parts

- **A new limit or setting of this kind** needs all of: `CAP_RANGES`, `capsKey` and the snapshot on the page, `SchedCaps` and its reader in Kotlin, `capsJson` in K/SchedBridge.kt (without it the page silently uses the starting value for that limit), the shared vectors, the Limits card.
- **L49 (how late a missed run may start).** The 15 minutes are in three places: S/scheduleGrace.ts, and `SCHED_GRACE_MS` in K/SchedClaims.kt, used by the claim there and by K/SchedRearm.kt. With a longer time several missed runs of one schedule can still be in time: the page takes the latest one, `SchedTarget.pick` on Android the earliest. Both must choose the same one, or a schedule catches up on every missed run on Android and on one on the page. Also check `CLOCK_SKEW_MS`, the guard in `slotsWithin` and the 8-day search in S/scheduleDue.ts against a long time. The setting needs a stored value that 0.1.4 to 0.1.6 ignore without losing it; that part is a Tier 2 question.
- **L45 (provider's own web search on Android).** The refusal `needs-tools` now comes only from `bodyCarriesTools` in S/schedulePrepare.ts, which also refuses the provider's own search. Tools of the app must stay refused there: the background sender cannot run them. The phone check named in the issue comes first.
- **L46 (new repeat types).** Not looked at in detail. The list of schedules and reminders has a size limit of 96 KiB (`SCHEDULE_LIST_MAX_BYTES` in S/scheduleList.ts), and an entry lists its slots for 31 days, so a schedule every few hours makes entries larger. All entries share one file of 8 MiB (`entryShare` in S/schedulePrepare.ts).
- **L47, L48, L50.** Not looked at. With the minutes limit off, a local program that hangs in a call ends only by Stop or Quit, and other runs wait and are missed after 15 minutes; the Limits card says so. With L49 that text (`capMinutesOff`) must name the set time. L50 brings such programs to servers.

## Tests

Targeted page tests ran locally; the full suite, the type check and the Kotlin tests run in CI on the PR. No device check was made. Gate 2 (opus-reviewer) read cd4af3f09: accepted, two text corrections, three tests added.

## Unresolved

None in part 1. The known limitations are in the PR body.
