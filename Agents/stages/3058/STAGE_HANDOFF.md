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
- **L47** is built, see "Part 2" below. **L48** has its findings there. **L50.** Not looked at. With the minutes limit off, a local program that hangs in a call ends only by Stop or Quit, and other runs wait and are missed after 15 minutes; the Limits card says so. With L49 that text (`capMinutesOff`) must name the set time. L50 brings such programs to servers.

## Tests

Targeted page tests ran locally; the full suite, the type check and the Kotlin tests run in CI on the PR. No device check was made. Gate 2 (opus-reviewer) read cd4af3f09: accepted, two text corrections, three tests added.

## Unresolved

None in part 1. The known limitations are in the PR body.

# Part 2: notes and the checklist in scheduled replies (L47)

Date 2026-12-28. Session schedctx, branch `claude/schedctx`, base d495346ee. Plan: `PLAN-notes.md`. Rulings: MC-17410 to MC-17412 (`Agents/mc/schedctx.md`).

Path keys as above, and U = `src/ts/process/utility`.

## Decisions in the code

- **One builder.** `runPromptMessages` in S/runNotes.ts builds the messages for the page, the Node runner and the prepared Android entry. A new part of the prompt goes in there, never in one of the callers.
- **Notes are read late and checked again.** The recall runs once per part of a run, after the length check. Every try checks the items against the live data in the same step as the request.
- **The checklist is only read** (MC-17411). Its introduction in a run names no tool.
- **No new saved member.** A reply that the page stores carries `usedMemory`, as a normal reply does. Records of the Node outbox, paused calls and Android replies do not.

## Review and tests

Gate 2 (opus-reviewer) read e6885d05a and rejected it for two type errors in runNotesPrepare.test.ts; the behavior held. Fixed, with a corrected sentence about the token count and three tests for the key of the kept notes. No production code changed after the review. All six unit shards passed on e6885d05a. No device or real provider check was made.

Left as it is, in the PR body: on Android each schedule builds its own search index, and notes can push a prepared request that is nearly at the size limit over it.

## For the next parts

- **L48 (summarise a chat that is too long), Tier 2.**
  - Today `staticReason` in S/scheduledRun.ts skips such a run as `prompt-too-long` before the claim. The summary is a paid request, so it belongs after the claim, under the run's minutes, Stop and token counts. `noteAttempt` and the settle must count its tokens.
  - The step of a normal send is `runCompaction` with `storeCompaction` in U/utilityConversation.svelte.ts. It stores only the member `compaction` (`{summary, through, createdAt, modelKey}`) and never touches a turn. A failed summary there still sends the request; the ticket wants a scheduled run to say so and to leave the chat as it was.
  - `compactionTarget` covers everything before the newest user turn. On the page the schedule's message is already stored then; on Node and in a run that goes on it is not, so the caller must add it, or the last real message is left out of the summary.
  - For a conversation that is open on the page, `storeCompaction` writes without comparing with a newer stored summary. Only a conversation that is not open gets the check of `through` and `createdAt`.
  - The Node runner never writes the saved data. Without a new kind of outbox record, it could only use a summary for the one request and pay for it again at every run. The import must then check that `through` still exists and that no newer summary is stored.
  - On Android in the background nothing can summarise. The entry would have to be prepared from a chat that is summarised while the app is open. `prepareInner` has no check for `prompt-too-long` today.
  - A desktop run that pauses takes its message back out. `withdrawScheduledTurn` already moves a stored summary that ends at that message to the turn before it.
- **Changing the checklist from a schedule (MC-17411).** `unattendedGate` in `src/ts/process/mcp/unattended.ts` refuses the tool as `class`, and `checklistAllowed: false` in S/unattendedRun.ts keeps it off the list. The desktop needs a sink (`registerChecklistSink`); Node needs a way for the change to reach the saved chat. The introduction must then name the tool again.
