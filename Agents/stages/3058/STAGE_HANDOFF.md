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
- **L45 (provider's own web search on Android).** Done in part 4 below.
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

- **L48** is built: the page in "Part 3" below, the server in "Part 5".
- **Changing the checklist from a schedule (MC-17411).** `unattendedGate` in `src/ts/process/mcp/unattended.ts` refuses the tool as `class`, and `checklistAllowed: false` in S/unattendedRun.ts keeps it off the list. The desktop needs a sink (`registerChecklistSink`); Node needs a way for the change to reach the saved chat. The introduction must then name the tool again.

# Part 3: a chat that is too long is summarized first (L48, page)

Date 2026-12-28. Session schedsum, branch `claude/schedsum`, PR #3118, base 3ca9caa49 with e7ae66ded merged. Plan: `PLAN-summary.md`; `CHECKLIST-summary.md` wins over it. Gate 1: `g1-summary.md`. Ruling: MC-17420 (`Agents/mc/schedsum.md`).

## Decisions in the code

- **Summary before the message.** `summarizeFirst` in S/scheduledRun.ts runs after the claim, while no message of the run is stored. The checks of the first stretch (`recheck`) are made again right before the message is stored. No step of it may wait for a save: a save can wait for a live run.
- **One request, two stores.** `requestSummary` in U/utilityConversation.svelte.ts is shared with the normal send. `storeRunSummary` in S/runSummary.ts stores only when the earlier summary and the covered turns are the ones the request read. It never decides by which summary is newer: another time, end or text than the one it read refuses the store.
- **When.** `planRunSummary`: at 80% of the window, when a summary frees at least 20% of it and its own request fits.
- **One counter.** Every count of a run's tokens goes through `note` in `runClaimed`, which numbers the ledger's attempts and lowers `ctx.tokensLeft`. Never call `port.noteAttempt` beside it.
- **Reasons.** `failed` / `summary` is new. Older versions show it as a failed run.

## For the next parts

- **L48 on the server.** Built, see "Part 5". It needed:
  - a record for the summary in `server/node/scheduleOutbox.cjs`, with a new `needs` token, so that older servers and pages keep it unread; it is sent before the record of the reply;
  - its import in S/scheduleIntake.ts through `storeRunSummary`, so it carries the identity of the earlier summary and of the covered turns;
  - runs that read a summary still waiting on the server (S/waitingReplies.ts), or every run pays again;
  - a rule for waiting replies: part of the covered turns, or left out of them;
  - the tokens of the summary in the record, because the server's runner does not write the chat's usage;
  - `staticReason`, which keeps the old skip where `nodeRunner` is set, and the card's note, which a server page does not show.
- **L46, L49, L50 and the checklist:** what parts 1 and 2 say still holds. For L49: a summary takes part of a run's minutes, so other runs wait longer behind a long chat.

## Tests

S/tests/runSummary*.test.ts. No device and no real provider was used.

## Known limits

They are in the PR body.

# Part 4: the provider's own web search in background runs (L45)

PR #3121, branch `claude/schedsearch`. Plan: `PLAN-search.md`, review: `g2-search.md`.

## Completed

- A schedule whose preset turns on the provider's own web search through Additional Parameters is prepared for the background sender. Before, it was refused as `needs-tools`.
- The refusal of any other tool names Additional Parameters as the cause (`prepareRefusedExtraTools`, 8 languages).
- A reply the provider ended before it was finished is stored as `stopped` with its text. Without text the run is a failure.

## Decisions in the code

- `carriesOtherTools` in S/schedulePrepare.ts lists the allowed search types per format. Anything not on the list is refused: tools of the app, mixed lists, `functions`, a tool choice without tools, and the provider's other tools (page fetch, code execution).
- The preset's own "Search" switch does not reach a scheduled request (`plainReply`), so only Additional Parameters turn the search on.
- The Android sender never reads a reply. It stores the bytes, and `replayScheduledBody` in S/scheduleIntake.ts reads them with the readers of an open-app run. `UNFINISHED_STOP_REASONS` there decides what counts as unfinished.
- Prepared entry and stored turn keep their shapes. Released versions already read `stopped`.

## Tests

- Made-up replies in `src-tauri/gen/android/app/src/test/resources/sched/search-replies/`, used by `SchedComposedJdkTest.kt` (stored byte for byte) and `scheduleSearchReplies.test.ts` (read correctly). They are LF through `.gitattributes`.
- Phone check on a Note 9 (Android 10, 2026-12-28): a debug build of e119997a8 with a scratch patch that sends every background request to a fake provider on the PC. App hidden, one request per run. Claude, Responses, Gemini and chat replies arrived with their exact text. A paused Claude reply was kept and shown with "(stopped)". A function tool was refused with the new sentence and no request was sent.
- Not tested: a real provider.

## Known limits

- A run with the app open (S/scheduledRun.ts) never reads a stop reason, so a paused Claude reply is stored as done there. Its text is kept.
- Sources and result lists are not shown, the same as with the app open.
- A provider's page-fetch tool would suit a news digest as well. It is not built.
- Additional Parameters and the Custom API settings are global, not part of a task preset. The refusal is a notice: the schedule is still saved, as with every other refusal.
- The Utility screen shows a Claude reply's thoughts as plain text with their `<Thoughts>` marks. This part does not change that screen.
- A run whose reply was paused still reads "Last: done" on its schedule row; the "(stopped)" mark is on the reply.

# Part 5: a run on the server summarizes a chat that is too long (L48, server)

Date 2026-12-28. Session schedsumsrv, branch `claude/schedsumsrv`, base 656f9f6cc with 616501422 merged. Plan: `PLAN-summary-server.md`; `CHECKLIST-summary-server.md` wins over it. Gate 1: `g1-summary-server.md`. Gate 2: `g2-summary-server.md`. No new ruling; MC-17460 to 17469 are unused. N = `server/node`.

## Decisions in the code

- **A record of its own.** The server's runner posts the summary as an outbox record of kind `summary` (S/summaryRecord.ts), before it counts the tokens in the day and before it asks for the reply. Its blob has no `id`, `slot` or `slotAt`, on purpose: pages of 0.1.4 to 0.1.6 would otherwise take it for a second record of the reply and remove it. Its key uses attempt 9, which no page derives.
- **Saved turns only.** A summary on the server never covers a waiting reply, a last pair that offers Continue, or a last user turn without a reply (`keepUnanswered`): the runner cannot see that a page is still answering. Both `planRunSummary` and `summarySourceOf` need that option there; the page passes neither.
- **What it read** is one SHA-256 (`basis`) over the earlier summary and every covered turn. A new member of a turn that a summary reads must go into `sourceFits` and into `basisOf`.
- **A waiting summary is an item of the waiting replies** (`WaitingReply.summary`). Every reader that builds or measures the request on the runner goes through `withWaiting` or `withSummaries`; reading the saved chat directly pays for a second summary.
- **The import** (S/summaryIntake.ts) runs after the replies and outside the intake core, which never sees these records. A record leaves only after a confirmed save, or when a proven current tree shows that it cannot fit. A record that stays holds the later ones of its chat.
- **The length on the server is judged after the list is read**, in `handleDue`, no longer in `staticReason`.

## For the next parts

- What part 3 says for L49 holds here too: a summary takes part of a run's minutes.
- Any new kind of record: pages before it must read it as a stray (see the first point), and `nodeOutboxDrain.ts` needs to know whether a dropped one is worth a notice.

## Tests

S/tests/nodeRunSummary.test.ts, nodeSummaryIntake.test.ts, summaryRecord.test.ts, waitingReplies.test.ts, nodeRunnerWaiting.test.ts and `src/ts/storage/tests/nodeOutboxSummary.test.ts`. No real browser runner and no real provider was used.

S/tests/desktopPauseWatch.test.ts boots the app for real, so each of its tests must end the runner that boot made. One left alive works on the next test's store with the real clock.

## Known limits

They are in the PR body.

# Sizing of the open rows L46 and L50, and the rest of L47 (documents only)

Read [SIZING-L46-L50.md](SIZING-L46-L50.md) first; [check-L46-L50.md](check-L46-L50.md) has the evidence per claim. Rulings: MC-17490 to MC-17494. Nothing is built.

| Order | PR | Starts when |
|---|---|---|
| 1 | L46: every few hours, monthly (done, part 7) | #3123 (L49) is merged |
| 2 | L50: delete switch, desktop and server | #2461's schedule switch is merged |
| 3 | L50: ticked programs on a server | 2 is merged |
| 4 | Checklist, desktop | 2 is merged |
| 5 | Checklist, server | 4 is merged |

## Traps for the building sessions

- **L46:** `slotsAround` looks only 8 days each way; monthly needs 32. `dueSlot` and `slotsWithin` must keep the same key when two times fall on one instant. `dueSlot` reports a clock that was set back after an ordinary edit; fix it in this PR.
- **Deletes:** a refused delete must not reach the approver of "Pause and ask me". Deny rules of a workspace don't apply to schedules, so don't promise them. The Undo numbers differ on a server.
- **Programs:** the yes stays in the programs' own list, never in the schedule's confirmation, because the hidden browser's key can write that file. A run needs its own process, or it can end a module's program. `programListed` reads the desktop's list.
- **Checklist on a server:** two runs before a visit are normal. The second starts from the first one's list, and the record names the list it started from.
- **Card texts:** keep "files" (this part) and "characters" (#2461) apart.

# Part 6: how late a missed run may start (L49)

Date 2026-12-28. Session schedlate, branch `claude/schedlate`, PR #3123. Plan: `PLAN-late.md`, review: `g2-late.md`. Rulings: MC-17480, MC-17481 (`Agents/mc/schedlate.md`).

## Completed

- `caps.lateMinutes`, a sixth limit beside the others: 15 when absent, 0 is no limit, no maximum. Only the Limits card writes it.
- Page, Node server and Android read it in the claim, in the same locked step as the ledger.
- Every text that named 15 minutes shows the set time (8 languages).

## Decisions in the code

- **One slot per schedule.** Of the slots at or before now only the latest counts. `latestSlotAt` in S/scheduleDue.ts and `candidates` in K/SchedRearm.kt choose it before any other test, so an earlier one never takes its place.
- **A slot that ran is not caught up.** After a move to a zone further west the same local time comes round again at a later instant (MC-13604). `lateMinutesFor` in S/scheduleLedger.ts keeps the 15 minutes for a slot with the key of the last recorded one.
- **Claim rows on Android.** `pruneRows` keeps the newest row of every schedule id for good. Without it a one-time run would look missed after 8 days.
- **Backstop alarm.** Every minute while a due run is at most 15 minutes late, then every 15 minutes.
- `SCHEDULE_GRACE_MS` is now only the starting value.

## For the next parts

- **L46 (monthly):** `slotsAround` looks 8 local days back. A monthly repeat needs a wider search, or a late start of more than a week does not find its missed run.
- A new repeat type needs a slot key that stays the same in another time zone, or `lateMinutesFor` does not recognize a slot that ran.

## Tests

- Shared limit vectors (`caps-vectors.json`) for page and Kotlin; `scheduledRunLate.test.ts` for the page's runs; the claim, preparer, reconcile and Kotlin claim, rearm and pruning tests.
- Phone check on a Note 9 (Android 10, 2026-12-28): a debug build of a0c2f35c8 with the later edit of S/scheduledRun.ts and a scratch patch that sends every background request to a fake provider on the PC. It is older than the merge of #3124, which changes no Android code. Late start 5, network back 9 minutes after the slot: no request, "missed". Late start 60, network back 17 minutes after the slot, app hidden: one request, one reply, "done". Late start 0 after a restart: neither ran again.
- Not tested: a real provider, a phone that changes its time zone, several missed runs of one schedule on a phone.

## Known limits

They are in the PR body.

# Part 7: a run repeats every few hours or monthly (L46)

Date 2026-12-29. S = `src/ts/process/utility/schedules`. Session schedrepeat, branch `claude/schedrepeat`, PR #3130. Plan: `PLAN-repeat.md` with `CHECKLIST-repeat.md` (wins), reviews: `g1-repeat.md`, `g2-repeat.md`. Ruling: MC-17490 (`Agents/mc/schedsize2.md`).

## Completed

- `{kind:'hours', every}` with 1, 2, 3, 4, 6, 8 or 12: from the chosen time until midnight, the same times every day.
- `{kind:'monthly', day}` with 1 to 31: on the last day of a shorter month.
- The card, the list row and 11 texts in 8 languages.
- An ordinary edit no longer shows "The clock was set back".

## Decisions in the code

- **One list of steps.** `isHourStep` and `isMonthDay` in S/scheduleDue.ts serve both readers (`repeatReadable`, `readWallTrigger`) and the commands. A step outside the list must never reach `dayHours`: 0 would loop forever.
- **One run per instant.** When clocks change, two times of a day can fall on one instant. `distinctSlots` keeps the earliest key, for `dueSlot`, `latestSlotAt` and `slotsWithin` alike, so page and Android name a run the same way.
- **Search window per kind** (`searchDays`): 1 day for hours, 32 for monthly, 8 for the rest. The Android list covers 93 days for monthly, 31 for the rest.
- **Clock set back** means that the last run lies after now, or was recorded more than 15 minutes ahead. A last run between the current rule's latest time and now is an edit.
- **No week strip** for the new kinds: seven filled days would read as once a day.
- S/scheduleLedger.ts is unchanged. `lateMinutesFor` knows only the last key, so after a move west an hourly schedule with a long late start can repeat times of that day. Gate 1 accepted this as a known limit.

## For the next parts

- A new repeat kind needs: both readers, `searchDays`, `onDate` or `dayHours`, `REPEAT_MEMBER` in S/runCommands.ts, `repeatSummary`, `daysOf` in the section, the horizon in S/schedulePrepare.ts.
- `S/tests/fixtures/reader016/` is 0.1.6's reader, byte for byte; the test checks the blob ids. Don't edit or format it. Entries of a later kind can go through the same test.

## Tests

- `scheduleDue`, `scheduleSlotsWithin`, `scheduledRunRepeat`, `olderReader016`, and new rows in the rule, commands, preparer, texts, card and section tests.
- Phone check: Note 9 (Android 10, 2026-12-29), made-up data and a fake provider, a debug build of a7cc56e53 with a scratch patch that sends every background request to the PC. App hidden: an hourly run and a monthly run on day 29 each sent one request within a minute of the set time and added one reply. The next hourly run came an hour later without the app being opened. After an edit to every 4 hours and to every day, both rows showed the next time, no clock notice, and nothing ran again. Preparing an hourly schedule costs about 60 to 180 ms there (measured as the date calls alone).
- Not tested: a real provider, a clock change or a zone move on a phone, a separate run of the server runner (it shares the page's code).

# Part 8: a schedule may delete files (L50, first part)

Date 2026-12-29. Session scheddel, branch `claude/scheddel`, PR #3132, base d5da38c6f. Design: section 2 of `SIZING-L46-L50.md`. Review: `g2-deletes.md`. Rows in the running apps: `ROWS-deletes.md`. No new ruling; MC-17540 to 17549 are unused. M = `src/ts/process/mcp`.

## Decisions in the code

- **The permission** is `deletes: true` beside `tools` and `files` in the schedule's confirmation. It is outside the hash, so a schedule saved before stays confirmed. Only the card's save writes it. `makeArm`, `armAuthOf`, `authorityAuth` and the card each drop it when File operations are off.
- **One gate.** `unattendedGate` in M/unattended.ts lets only the class `folder-delete` pass. An instruction file has the class `instruction-write` and a protected file is refused by the floor, both with the switch on.
- **Read twice per call.** `letApprovedUnattended` in M/toolAuthorize.ts writes the log entry first and then reads the confirmation again.
- **Never asked.** A delete never reaches the approver of "Pause and ask me", with the switch on or off.
- **No limit.** These deletes don't count toward the changes per run.

## For the next part (ticked programs on a server)

- The yes for a program doesn't go into the confirmation as `deletes` does: the hidden browser's key can write that file (section 4, step 3). For deletes this gives that key no right it lacks: it can delete in the folder already.
- `serverUndoLimits` in S/scheduleToolHost.ts shows how the card reads a number from `/api/caps`. The card's server and desktop texts are chosen by `hostKind`.
- In the card the switch sits between File operations and External services; a test fixes that order.
- A server check needs a paired hidden browser. After the user's page saves, that browser reloads by itself and starts due runs some seconds late.

## Known limits

They are in the PR body.

# Part 9: a schedule changes the checklist, desktop (rest of L47)

Date 2026-12-29. Session schedcheck, branch `claude/schedcheck`, PR #3133, base cfe725860. Rulings: MC-17411, MC-17494; no new one, MC-17560 to 17569 are unused. Review: `g2-checklist.md`, on 87c0831ec. After it only a comment, one test assertion and one Japanese string changed. S and M as above.

## Decisions in the code

- **The list waits in the loop.** The sink in S/unattendedRun.ts only keeps the last list. `settleAssistantTurn` stores it in one assignment with the reply.
- **Conflict.** S/scheduledRun.ts compares the stored list with the one its last request carried. A different one stays; the step reads `refused` and the report gets the reason `checklist-changed`.
- **Steps are refused until taken.** `steps()` gives a list's step as `refused` unless the caller says that the list is stored. So a paused run needs no code of its own.
- **Offer.** The tool needs a model that gets the built-in tools (`pureToolsAllowed`), the desktop's `openFolders`, a first part and a list this build can read. The snapshot's `checklist` lets it through `unattendedGate`; the server runner sets none of this.
- **No new stored form.** `checklist-changed` never reaches a stored record: an older page drops a whole report with a reason it does not know.

## For the server part

- Tier 2: the list needs a record of its own (section 5 of `SIZING-L46-L50.md`). A run starts from the newest list that waits, and the record names its start by a hash.
- `changesChecklist` in S/unattendedRun.ts is off while `serverFolder` is true. `runLoop.checklist` gives the list; `deliverNode` ignores it today.
- `deliverNode` builds its steps without `checklistTaken`, so they would read `refused`. Decide what the step says while the list still waits.
- Don't put `checklist-changed` into a record's `tools` member without a `needs` token.
- `runPromptMessages` reads the saved list. With waiting replies it needs the waiting one (`withWaiting`).

## Known limits

- A run that stops to ask drops the list it sent before, and the part that goes on is not offered the tool. The step in the landed reply says so.
- The Custom API and custom models get no built-in tools in schedules, so no checklist either.

## Checks

- Unit tests: S/tests/scheduleChecklist.test.ts, rows in M/tests/unattendedGate.test.ts and SavedToolSteps.svelte.test.ts. The review caught all 11 of its mutants.
- Desktop app, debug build with its own app id and profile, a fake model and made-up data (exe sha256 215d3dfd...56c6). The build was a scratch copy with the code of edf08f551; its one change was the OpenAI chat address, which pointed to the fake.

| Row | Result |
|---|---|
| A run changes the list | New list and reply saved, step `ran` |
| The user edits the list during the run | The user's list stays, step `refused`, the notice names the reason, the chat shows "checklist not changed" |
| Schedule without tools | Tool not offered, the text says read only, list unchanged |
| Run stops to ask, allowed once in the window | Before the answer no reply and the old list; afterwards the file changed, the old list stayed, step `refused`, tool not offered to the second part |
| App restarted | All four lists and replies still there |

The first try of the last two schedule rows was skipped by the default cap of 10 runs a day, which earlier rows had used up. They ran after the cap was raised in the test profile.

# Part 10: ticked local programs on a server (L50, second part)

Date 2026-12-29. Session schedprogsrv, branch `claude/schedprogsrv`, PR #3134, base cfe725860. Plan: `PLAN-programs-server.md`, corrected by `CHECKLIST-programs-server.md`. Reviews: `g1-programs-server.md`, `g2-programs-server.md`. Rows on a running server: `ROWS-programs-server.md`. Rulings: MC-17492, MC-17054; no new one, MC-17550 to 17559 are unused. N = `server/node`, M and S as above.

## Decisions in the code

- **The yes** is a row `run:<schedule id>` plus the program's hash in `save/__mcp-programs.json`. It must never move into the schedule's confirmation: the hidden browser's key can write that file.
- **One writer.** `setRun` in N/mcpPrograms.cjs behind the route `run-approvals`, which refuses that key. `approve` refuses `run:` owners, so there is no "Once" for a run.
- **Four open routes.** `start`, `send`, `follow` and `stop` use `checkKnownKey`. The route tells the module whether the key is the hidden browser's; the body is never asked. A program carries `forRun`, and each kind of key reaches only its own kind.
- **Order.** A save takes away first, then writes confirmation and schedule, and gives last. A delete takes away first.
- **Own process per run,** not per schedule: runs of one schedule can overlap.
- Derived from the ticket's requirements, not asked: a run at the limit of 16 ends no other program and goes on without its own; a delete stops when the server can't take the yes back.
- `/api/caps` still tells the hidden browser that there are no programs, so modules and workspaces stay closed there.

## Left of #3058

- L50 is done with this part (no switch for scripts, MC-17493).
- The checklist on a server (rest of L47), see Part 9.

## Known limits

They are in the PR body.

# Part 11: a schedule changes the checklist on a server (rest of L47)

Date 2026-12-29. Session schedchecksrv, branch `claude/schedchecksrv`, PR #3135, base 1efd663ae. Plan: `PLAN-checklist-server.md`, corrected by `CHECKLIST-checklist-server.md`, which wins. Reviews: `g1-checklist-server.md`, `g2-checklist-server.md`. Rulings: MC-17411, MC-17494; no new one, MC-17570 to 17579 are unused. The review was on e0f847578; after it only one test row was added. S as above. The checklist on a server, which Parts 9 and 10 list as open, is done with this part.

## Decisions in the code

- **Two records.** The runner posts the reply first, then a `checklist` record with key attempt 10 and `needs: checklist` (S/checklistRecord.ts). The list sits in the header; it names its reply's key and, as `basis`, a hash of the list that the run's last request carried.
- **Import order:** replies, then summaries, then lists (`importInOrder` in S/summaryIntake.ts). S/checklistIntake.ts stores a list only if the chat holds the reply and still has the basis list.
- **The step is the proof.** The reply's step reads `refused` until a page stores the list; `storeRunChecklist` changes list and step to `ran` in one assignment. A step that reads `ran` therefore also means "already stored", so a second page or a repeated import changes nothing.
- **Runs without a visit.** S/waitingReplies.ts gives a run the newest list that waits and still fits.
- **Conflict.** The chat's list stays, the step stays `refused`, and the page warns with the reason `checklist-changed` (not under "skip"). The reason is made on the page and never stands in a record.
- **Deleted schedule or chat:** the list goes with its reply. **Pause:** the list sent before the question is dropped, as on the desktop.

## For the next parts

- Every row of #3058 that this file lists is done. Check the issue before it is closed.
- A new kind of record needs its own key attempt and `needs` token, and a place in `importInOrder`.
- The checklist panel is view only (MC-12982). A conflict comes from a later reply, a restore or sync, never from a direct edit.

## Tests

S/tests/checklistRecord.test.ts, S/tests/nodeChecklistIntake.test.ts and src/ts/storage/tests/nodeOutboxChecklist.test.ts, with rows added to the runner, waiting-reply and conversation-store tests. The rows for the new behaviour fail on the base; 31 mutants were caught. The server and import code of 0.1.6 and of 865f25d6f ran against the new record: the server keeps it as unreadable, the page imports the reply and leaves the record.

## Checks in a running app

A server started from this branch on 127.0.0.1 with its own save folder, a paired hidden browser, a fake model and made-up data. Four chats started with list A.

| Row | Result |
|---|---|
| Two runs without a visit, then a page opens | The second run's request had the first run's list B. The page then had list C, both steps `ran`, nothing left in the outbox |
| The user's own message changes the list to X while a run works | List X stays, the run's step is `refused`, one warning: "the checklist changed after the run started, so the run's version wasn't saved" |
| Schedule without tools | Tool neither offered nor named, the request shows list A, the list is unchanged |
| The server restarts while list D waits, then another run and a visit | All waiting records were still there, the next run started from D, and the page had list E with both steps `ran` |

After another reload all four lists were still there. The browser answered the model requests from the fake model, and no other outside host was asked. In the second row the change came through a message to the model, because the checklist panel can't be edited (MC-12982).

## Known limits

They are in the PR body.
