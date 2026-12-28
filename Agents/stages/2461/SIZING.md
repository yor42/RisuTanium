# #2461, #2458, #2715 sizing: changing characters unattended, the run ledger and the approval log, plugin models on the server

Date 2026-12-28, source main 4134d90d8. Documents only: nothing was built, run or sent. Line counts are estimates of new or changed application lines, without tests and translations. "Inferred" marks what was not read in the source.

Path keys: S = `src/ts/process/utility/schedules`, N = `server/node`, I = `src/ts/iris`, M = `src/ts/process/mcp`.

## Short answer

- **#2461** isn't built and is wanted: a switch on each schedule lets it change what suggestion cards can change. Two PRs, desktop then server. The server part makes the changes on the next visit.
- **#2458** is almost met. The run list grows only with deleted schedules, so it needs no tidying. The approval log exists; it misses a pressed "Deny" and questions that ran out of time.
- **#2715** is wanted and smaller than it sounds: the server's hidden browser already loads the plugins. Only their permissions are missing there.
- **Order:** #2715 with the #2458 fix, #2461 desktop, #2461 server. Part 1 of #3058, which they waited for, is merged.

## Rulings (2026-12-28, `Agents/mc/schedsize.md`)

| ID | Ruling |
|---|---|
| MC-17390 | #2461: changes are applied right away, also to a character that isn't open |
| MC-17391 | #2461: everything cards can change, deletes to the trash and scripts included |
| MC-17392 | #2461 on the server: applied when a page fetches the reply |
| MC-17393 | #2458: log Deny and timeouts; no pruning, no browser names |
| MC-17394 | #2715: a plugin is allowed once for the server, for all schedules there |
| MC-17395 | the order |

## 1. #2461: a schedule changes characters, lorebooks and settings

### Today

| Question | Fact | Evidence |
|---|---|---|
| Can a scheduled run read or change app data? | No. Its tool set is built with `appData: false, propose: false`, and the gate refuses every other tool class | `buildLoop` in S/unattendedRun.ts; `unattendedGate` in M/unattended.ts |
| What does a normal chat do? | The assistant proposes; each proposal is a card in the reply, and the user presses Apply | I/irisCardSink.ts, I/irisCardApply.ts |
| Is there a way without a press? | Yes, since #3060 (on main, not in 0.1.6): with "Auto-approve everything" the cards are applied when a reply to the user's own message ends | `autoApplyTurnCards`, called in `utilityConversation.svelte.ts`; MC-17073 |
| Does that count for schedules? | Only for files. A scheduled run makes no cards | MC-17071 |
| What can cards change? | Character fields, lorebook, regex, greetings, scripts, background HTML; new character; delete to the trash; personas, modules, presets, some settings | the `iris-propose-*` tools in I |
| Chats | No tool changes messages, and none is planned | MC-13891 |
| Which characters may be read without a question? | Those allowed with "Always" for this assistant, and only while the assistant's app-data switch is on | M/appdata/appDataReadGrants.ts; `readsAppDataFor` in `utilityConversation.svelte.ts` |

### Undo today

| Change | Undo |
|---|---|
| Character, module, preset | Studio History: up to 100 steps per item, 2 MiB per item and 4 MiB in all, stored in the browser or app that applied the change |
| Delete | the trash |
| New character | a notice with Undo, which moves it to the trash |
| Persona, settings | none. The value is written directly, and the decided card keeps neither the old nor the new text |

Evidence: `MAX_DONE` in `studio/history/historyModel.ts`, `CAP_BYTES` and `OWNER_CAP_BYTES` in `studioHistoryStore.ts`; `write` in I/irisOwnedApply.ts; `decidedItem` in `conversations/irisCards.ts`.

### Three obstacles

1. **Closed characters are not loaded.** Archiving is on by default, and then the start loads almost no character; the others are placeholders (`residentSetOf` in `store2/residencyPolicy.ts`). Reading works from a copy, but changes to a placeholder can't be proposed (`characterIdLookup` in M/appdata/appDataOwner.ts). Its deletion can.
2. **Apply works only on the open character.** Otherwise it answers `not-open` and the card waits (`applyHybridCard`; the "selected" test in `resolveLiveTarget`, `studio/edit/studioSetters.ts`). A module must belong to the open character. Personas, settings and presets don't need this.
3. **Delete cards don't notice later edits.** Every other card about something that exists holds a fingerprint of what it was made against. A delete card holds a constant (`LIFECYCLE_FP` in I/irisCardFacts.ts), so a late Apply would trash a character that was worked on since.

### Conflicts

| Case | What happens |
|---|---|
| The user or another device edited the same part first | The card reads "changed" and is not applied (`readIrisCard` in I/irisCardLive.ts). For deletes this is new work |
| An editor is open on the same character | Character, module and preset changes go through the same Studio History as the editor, as one more step. Personas and settings are written directly |
| Two pages, or the sync folder | An applied change is an ordinary edit of that page, so the existing rules should decide as for an edit by hand (inferred; to be traced in the plan) |
| The server's runner | It can't write app data: 403 (`refuseRunnerWrite` in N/runnerWriteGuard.cjs) |

### How it would work

1. **The switch** on the schedule's card, off by default, with one warning. The permission sits in the schedule's confirmation (`auth` in the arm), which only the user's save writes. No card, import or model can set it, and a restore clears it. `auth` is stored only while the schedule's tools are on, so the switch needs them.
2. **Reading and proposing.** The run gets the app-data tools for the characters this assistant may always read. A question nobody can answer is refused and reported. Proposals for a placeholder are made from a copy.
3. **Applying (desktop).** After the reply is stored, its cards are applied one after another. A closed character is loaded quietly first (`restoreColdCharacter`), without opening it. The "selected" test gets one named exception for this path, so that Undo in Studio History keeps working.
4. **What can't be applied** stays a card: a changed part, a character that is gone or private, a full history. Such cards count toward the limit of undecided cards (3 by default), so a daily schedule can stop proposing until they are decided. The reply must say so.
5. **The report.** The reply lists every change and every card left over (MC-15073).
6. **Undo for personas and settings.** The old value is kept and can be put back. The plan decides where: kept in the card it becomes part of the conversation, its backups and its size limit; a file on the device avoids that.
7. **Deletes** get a stamp of the character's content, and a changed character is not trashed.

A stopped or failed run applies nothing. Switching off or deleting the schedule stops what isn't applied yet; cards already in a reply stay for the user.

### The two PRs

| | Desktop | Server |
|---|---|---|
| Content | points 1 to 7 | cards travel in the reply's record; the page applies them as it fetches the reply, at once when a page is open, otherwise on the next visit |
| Tier | 2: writes saved characters without a press, a new target rule in Studio History, a stored old value | 2: record format |
| Size | 1,200 to 1,700 lines | 500 to 800 lines |
| Main files | S/unattendedRun.ts, S/scheduledRun.ts, S/scheduleState.ts, S/runCommands.ts, S/runCopy.ts, M/unattended.ts, M/irisclient.ts, M/appdata/ (`appDataOwner.ts`, `appDataRun.ts`, `appDataClient.ts`), I/irisCardSink.ts, I/irisCardApply.ts, I/irisCardLive.ts, I/irisApply.ts, I/irisOwnedApply.ts, `studio/edit/studioSetters.ts`, `conversations/irisCards.ts`, `ScheduleRunCard.svelte`, the card screens, `en.ts` and 7 languages | N/scheduleOutbox.cjs, N/schedulePauses.cjs, S/schedTools.ts, S/scheduleIntake.ts, S/scheduledRun.ts, `ScheduleRunCard.svelte`, `en.ts` and 7 languages |

The desktop PR is the largest here. If its plan grows beyond this, split it at the Undo for personas and settings: that part also helps normal chats and can go first.

**The record on the server.** Its header may have 32 KiB, and cards can be larger, so they go into the body, with their length in the header. They share the body's limit of just under 4 MiB with the reply. A record that finishes a paused run takes the same way. A new `needs` word marks these records.

**Android:** no tools in schedules (`scheduleHostKind` in S/scheduleToolHost.ts), so no switch.

### Older versions

| Data | 0.1.4 to 0.1.6 | 0.1.3 |
|---|---|---|
| Cards in a reply | the same member as today; a press applies them | no cards; whether it keeps them on saving is to be checked in the plan |
| Old value on a decided card, if kept there | ignored | the same check |
| Further member in `auth` | ignored; saving the schedule there drops it, so the switch is off again | has no scheduled runs |
| Server record with cards | kept unread until the update | has no such records |

### Tests

- switch off: no tool and no card; an import, a card or a model can't switch it on; a restore clears it;
- a changed part, also in a placeholder, is not overwritten; a changed character is not trashed;
- a closed character is changed without being opened; the open character and the open editor stay as they were; Undo works afterwards;
- restart between reply and Apply: every change is made once or stays a card;
- stopped, failed and paused runs; the limit of undecided cards;
- persona and setting put back;
- server: two pages fetch the same reply and one applies; cards larger than a header; a record read by 0.1.6's server code stays on disk.

## 2. #2458: run ledger and approval log

### The ledger doesn't grow with runs

It holds one entry per schedule: each run overwrites the entry of its schedule (`withLedgerEntry` in S/scheduleClaimPort.ts). What stays behind is the entry of a **deleted** schedule, on purpose (`deleteRun` in S/runCommands.ts). Reminders remove theirs (`pruneLedgerPatch`).

| | |
|---|---|
| Size of one entry | about 350 bytes (a built example with long ids: 342) |
| Limit of the server's file | 4 MiB. A larger write is refused with 413, and schedules would stop |
| Entries until then | about 12,000 deleted schedules: more than 3 years at 10 a day, more than 200 at one a week |

Nothing beside it grows with the number of runs either. Replies waiting to be fetched (256, 64 MiB), waiting questions (8), notices (200) and the approval log (1,000 entries, 90 days) have limits; confirmations and stop marks are one per schedule. Nobody would notice pruning, so it is not built (MC-17393).

### The approval log exists

The runner writes to the same log as the pages (`RUNNER_TOOL_KEYS` in N/runnerWriteGuard.cjs). For a scheduled run it holds each file change that was allowed and by what permission, "Allow once" from the answer window, and the tool calls that the rules refused. A missing folder is only in the reply's report.

**What is missing:** a pressed "Deny" and a question that ran out of time. The log shows only that the call was refused when the run began to wait. The reply shows both.

**The fix:** when a run goes on or ends after an answer, S/scheduledRun.ts writes one entry for a Deny or a timeout, on the server and on the desktop, with the run's id. 40 to 80 lines, Tier 1, in the same PR as #2715. A timeout needs a new value in the entry. The log screens of 0.1.3 to 0.1.6 show an unknown value as an empty text (`decisionText` in `ToolApprovalLog.svelte`; read, not run).

**Not built:** which browser answered. The server knows browsers only by their key.

**To know:** chats and schedules share the 1,000 entries. A schedule with 20 file changes every hour, which #3058 part 3 makes possible, fills them in about two days. The replies keep their own reports.

## 3. #2715: a plugin model in a schedule on the server

### Today

| Host | A schedule whose model comes from a plugin |
|---|---|
| Desktop | runs, without tools |
| Android | runs only while the app is open |
| Node server | skipped, with "Run now" offered (`runner-plugin-model` in S/scheduledRun.ts) |

**Where it would run:** in the runner, a hidden browser with the whole app in it. It already loads the user's plugins at its start (`loadPlugins()` in `bootstrap.ts` has no exception for it). Nothing moves into the server process.

**What stops it:** plugin permissions are saved in the browser where the user pressed Allow, and most end after 3 days unless the plugin is set to keep them (`requestPluginPermission` in `plugins/apiV3/v3.svelte.ts`). The runner has its own browser profile, and it answers every such question with "no" (`headlessAnswerFor` in `alertPrompts.ts`).

**A second effect of the same cause:** plugins that edit requests ask for permission while they load. In the runner their edits are missing from scheduled replies with ordinary models, too, without a notice.

### How it would work

1. When a schedule on the server uses a plugin model, its card shows the plugin with "Allow on the server" and one warning: the plugin runs there without anyone watching, with the permissions it has in this browser, for all schedules.
2. The press stores the plugin's script hash and those permissions in a small file on the server under `consent/`, like the auto-approve choice. It is in no backup, and a restore empties it.
3. The runner reads the file before it loads plugins and answers from it. After a change it reloads itself between runs. Any other page asks as today.
4. An updated plugin has another hash: its runs are skipped, and the notice asks to allow it again. The app also asks again after an update.
5. Settings lists the allowed plugins, each with Remove. A plugin that only edits requests is allowed there, because no schedule card names it.
6. Replies have no tools (MC-14641).

Why not per schedule: permissions are asked when a plugin loads, before any schedule is due, and hold for the whole page.

**What won't work, to be said beside the switch or in the guide:**

- Plugins that keep their key in the browser's own storage. Keys in the plugin's settings work; those are in the database.
- Renewed logins: the runner can't save, but tells the plugin that it did. The new token is gone at the next reload. Where a service accepts each token only once, the login on the user's own pages may end, too (inferred).
- Keys written as `${NAME}` server secrets: the server refuses them to the runner (`callerRefused` in N/server.cjs).

| | |
|---|---|
| Tier | 1 as an opt-in. Gate 2 by `opus-reviewer`, because it changes the code that decides plugin permissions |
| Size | 350 to 600 lines, with the #2458 fix 400 to 700 |
| Files | `plugins/apiV3/v3.svelte.ts`, a new module for the file, S/scheduledRun.ts, S/scheduledRunBoot.ts, S/runCommands.ts, S/runCopy.ts, S/runnerPage.ts, `ScheduleRunCard.svelte`, `ScheduledRunsSection.svelte`, the restore's clearing step, `en.ts` and 7 languages |
| Saved data | one new file outside the database. 0.1.4 to 0.1.6 don't read it and skip the run as today; 0.1.3 has no scheduled runs |
| Tests | an allowed plugin answers; another hash, a removed or missing permission skips; a permission it doesn't have in the browser stays refused; an import or a plugin can't allow itself; a restore empties the file; an unreadable file allows nothing and is kept; other pages ask as today; Deny and timeout entries in the log |

The build starts with a try: a made-up plugin and a fake provider in the real runner. That plugins answer there was read, not seen.

## 4. What #3058 may change

Part 1 (PR #3112) was merged on 2026-12-28 (d495346ee). Its changes in the shared schedule files and its handoff were read; they change none of the designs above.

| Part of #3058 | Effect here |
|---|---|
| Part 1, no maximums | #2715 changes the same files, so it starts from a main that has part 1. A limit of 0 now means "off": new code compares with `capReached` and `cappedReplyTokens` in S/scheduleLedger.ts, never with a plain `>=`. More runs mean more log entries and more waiting cards |
| L47, memory and checklist | Changes the same place where a run's tools are put together. #2461 should build on it if it lands first |
| L48, summarising long chats | Summaries with a plugin model would run through the plugin, too. No conflict found |
| L50, deletes, scripts and programs | Those are files; #2461's trash is separate. The switches stand side by side on the card, so the texts must keep "files" and "characters" apart |

## 5. Order

| Order | Issue | PR | Waits for |
|---|---|---|---|
| 1 | #2715, #2458 | plugin models on the server, Deny and timeouts in the log | nothing; #3058 part 1 is merged |
| 2 | #2461 | desktop | the first |
| 3 | #2461 | server | the second |

Lane A places these among #2459 and parts 2 and 3 of #3058. No new issue is needed.

## 6. Not checked

- Nothing was run. Plugins in the runner and Apply on a closed character were read in the source only.
- The rules for two pages and for the sync folder were not traced.
- Whether 0.1.3 keeps a reply's cards when it saves.

## Independent check

[check1](check1.md) read the draft: `[REJECT]`, 34 of 45 claims confirmed. The points that changed the design: delete cards without a fingerprint, plugin permissions that hold for the whole page, and undecided cards that pile up. The corrections are worked in, and the first two were read again in the source. The design of applying to closed characters, the `consent/` file and the new sizes came after the check and were not checked again.
