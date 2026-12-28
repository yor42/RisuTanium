# #3058 sizing: repeat every few hours or monthly (L46); deletes, scripts and server programs in schedules (L50)

Date 2026-12-28, source main fbb14cafb. Documents only: nothing was built, run or sent. Line counts are estimates of new or changed application lines, without tests and translations. "Inferred" marks what was not read in the source.

Path keys: S = `src/ts/process/utility/schedules`, U = `src/ts/process/utility`, M = `src/ts/process/mcp`, N = `server/node`, K = `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium`.

## Short answer

- **L46** is smaller than "large". The rule is stored in one place and calculated in one file. The server has no copy of it, and Android only gets a finished list of times. One PR, no Kotlin.
- **L50, deleting files:** one more switch in the schedule's confirmation. The check that approves file changes without a question already knows deletes. One PR for desktop and server together.
- **L50, programs on a server:** the largest part, because the server refuses its hidden browser every program route today. One PR of its own.
- **L50, scripts:** the word fits two things. Running the app's own Lua scripts needs schedules in workspace chats first. Writing script files works today with Auto-approve or "Pause and ask me". Neither needs a new switch.
- **Checklist (rest of L47):** small on the desktop, medium on the server, because the hidden browser can't write chats. Two PRs.

## Rulings (2026-12-28, `Agents/mc/schedsize2.md`)

| ID | Ruling |
|---|---|
| MC-17490 | L46: both repeat types; in a short month a monthly run comes on the last day |
| MC-17491 | L50: the delete switch, files over 5 MB included |
| MC-17492 | L50: ticked local programs on a server, off by default |
| MC-17493 | L50: no extra switch for scripts |
| MC-17494 | Checklist: schedules may change it, desktop first, then server |

## 1. L46: every few hours, and monthly

### Today

| Question | Fact | Evidence |
|---|---|---|
| Where is the rule? | In the schedule, in the database: `trigger: {kind:'wall', time:{h,m}, repeat:{kind}}` with `once`, `daily`, `weekdays`, `weekly` | `repeatReadable` in S/scheduleRunRule.ts; `readWallTrigger` in S/scheduleDue.ts |
| Who works out the times? | Only S/scheduleDue.ts: `onDate`, `slotOn`, `slotsAround`, `slotsWithin`, `dueSlot`. The server's hidden browser runs the same code | same |
| Android | Gets a list of `{key, at}` made by the page. Kotlin checks only the key's form and rising times | S/schedulePrepare.ts; `checkSlots` in K/SchedDue.kt |
| Reminders | Own rule, once only; not affected | S/remindRule.ts |
| Confirmation | Its hash covers the whole trigger, so a new kind needs no hash change | S/scheduleArmHash.ts |

### Older versions

0.1.4 to 0.1.6 read an unknown repeat kind as "made by a newer version": the entry is kept as stored, never runs, can't be edited and can be deleted. This was read at 5c72b686f, 038304591 and 85fd31b75. 0.1.3 has no schedules and keeps the field unread. So no migration is needed, and an older version can't run such a schedule wrongly.

### Smallest useful version

| Part | Proposal |
|---|---|
| Every few hours | `{kind:'hours', every: 1, 2, 3, 4, 6, 8 or 12}`. Starts at the chosen time and repeats until midnight, the same times every day. 08:00 every 4 hours gives 8, 12, 16 and 20; 00:00 goes around the clock |
| Monthly | `{kind:'monthly', day: 1 to 31}` at the chosen time |
| 29th to 31st | In a shorter month it runs on the last day (MC-17490) |
| Card | Two more choices in the repeat list, one field each, and a line with the day's times. If the pattern has more runs a day than the "runs a day" limit allows, the card says so |

### What needs care

1. **Search window.** `slotsAround` looks 8 days each way. Monthly needs at least 32, or the next time and the last missed time are wrong. Part L49 (PR #3123) adds `latestSlotAt` at the same place.
2. **Android list.** It covers 31 days. A monthly time can fall just outside, for example 5 November 23:30 New York time seen from 5 October (calculated). Monthly entries should cover about 3 months. 768 hourly entries take 35 KB (calculated); each schedule may use about 398 KB when 20 are stored.
3. **Summer time.** In spring, two hourly times can fall on the same instant. `slotsWithin` keeps the first key and `dueSlot` the last, so the page and Android would name the same run differently, and the claim would be refused. Both must keep the same one. In autumn the repeated hour runs once.
4. **Editing.** `applyRunEdit` removes only `date` and `days` when the kind changes; `every` and `day` must go too.
5. **Late starts (L49).** Only the latest missed time counts, so a schedule that missed five times catches up once. No extra work.
6. **"Runs a day"** starts at 10 for all schedules together. Around the clock every hour needs 24. The limit stays the user's setting.
7. **Server without visits.** The server keeps at most 256 records (replies, reports, summaries) and 64 MB until a page fetches them. Hourly runs fill that in 10 days or less; later runs are then skipped and reported. The card's help text should say it.

8. **False "The clock was set back".** `dueSlot` answers `clock-changed` when the last run is later than the latest time of the current rule. That is normal after an edit: daily to monthly on the 15th, changed on 28 December, shows the notice and no next time until 15 January. The run itself comes on time. It happens today with daily to weekly; L46 makes it common. Fix: only a last run later than now (or the existing `last.at` rule) counts as a clock set back.
9. **Waiting questions.** With "Pause and ask me", later times still run while one waits, and each can add a question. At most 8 wait at once; after that, changes are refused and the run goes on.

### Size and tests

- Tier 2, because a new kind is stored. 300 to 450 lines.
- Files: S/scheduleDue.ts, scheduleRunRule.ts, runCommands.ts, runCopy.ts, schedulePrepare.ts, `src/lib/Utility/ScheduleRunCard.svelte`, `src/lib/Setting/Pages/ScheduledRunsSection.svelte` (week strip), `src/lang`.
- Tests: days 29, 30 and 31 over February, leap year and year change; both clock changes in two zones, with equal keys from `dueSlot` and `slotsWithin`; missed times catch up once; the Android list for a monthly time at 23:30; an edit from each kind to each other kind leaves no old member, shows the next time and no clock notice; a fixture with the new kinds stays unchanged through 0.1.6's reader.

## 2. L50: deleting files

### Today

| Host | What stops it |
|---|---|
| Desktop, server | Two places: the tool is not offered (`folderDelete: false` in `buildLoop`, S/unattendedRun.ts), and `unattendedGate` (M/unattended.ts) refuses the class `folder-delete` |
| Android | Schedules there have no tools at all (`scheduleHostKind`, S/scheduleToolHost.ts) |

Auto-approve doesn't change this: schedules never delete (MC-17071).

### Design

- One more member in the schedule's confirmation: `auth.deletes`, only with file operations on. Only the card's save writes it. It isn't part of the database, `.bin` or `.rtb`, and a restore clears it. So an import, card, preset, plugin or model can't set it.
- `unattendedGate` lets `folder-delete` pass while it is on, and the tool is offered. It is read fresh for every call, so turning it off works during a run.
- The switch is the permission. The call takes the path that Auto-approve uses for unattended changes (`letApprovedUnattended` in M/toolAuthorize.ts), which writes the log entry first and then checks again.
- **Stays in force:** protected files (keys, app data, instruction files), the folder's limits, the folder's own delete right on the desktop, the approval log, and Undo. A workspace's deny rules and hooks don't apply, because a schedule has no workspace (`workspaceId: null` in `buildLoop`); that is so for its file changes today.
- On the desktop the card says when none of the assistant's folders allows deleting; otherwise the switch would do nothing.
- `folder_delete` removes single files, never folders.
- The device-wide delete switch in Settings isn't needed as well. It only decides whether a delete may be allowed without asking in a normal chat.

### Undo

There is no trash for files. Undo keeps a copy of a deleted file up to 5 MB. On the desktop that is the newest 50 changes of all chats, 50 MB, 30 days (`consent/folder-undo/`). On a server the limits count per assistant folder, and its operator can change them (N/undoLimits.cjs). If the Undo history can't be read, no copy is kept. A larger file has no copy; the switch deletes it too, and the warning says so (MC-17491).

### Limits

Deletes under this switch don't count against the limit of 20 changes a run, as with Auto-approve (MC-17072). A delete that a saved "Always" covers is counted, because that check comes first. The card says how many changes Undo keeps. The rest of L51 (creating and changing files) stays as it is.

### "Pause and ask me"

It covers only file changes that lack a permission: creating, changing and moving, script names, large moves, and changes over the limit. Deletes are refused, never asked. With the switch on they run; asking first for each delete would need new work in S/pauseAnswer.ts, S/toolPauses.ts and N/schedulePauses.cjs and is left out. A delete that is refused must not reach the approver, because its card can't show a delete.

### Card text (draft)

- Switch: "Delete files"
- Warning, desktop: "The run can delete any file in these folders without asking you. Hidden instructions in a file, a web page or a server reply can make it do that. Undo keeps the newest 50 changes of all chats, up to 50 MB and 30 days. Files over 5 MB can't be brought back."
- Warning, server: the same without the numbers for changes and days, or with the server's own.
- "Files are never deleted" is part of five texts today. It becomes a sentence of its own, shown only while the switch is off.

### Size and tests

- Protects against outsiders, so `opus-reviewer`; one plan, one review, one round of fixes (opt-in). 200 to 350 lines, no new server route: the server's delete route already accepts the hidden browser.
- Files: M/unattended.ts, M/toolAuthorize.ts, `src/ts/process/request/toolLoop.ts` (`UnattendedSnapshot`), S/unattendedRun.ts, scheduleState.ts, scheduleArmHash.ts (`makeArm`), runCommands.ts, runCopy.ts, runFolderGrants.ts, the card, `src/lang`.
- Tests: off by default; on only with files on; protected file and missing delete right still refuse; turned off during a run; restore clears it; a stored schedule or import that carries `deletes` gives nothing; a sub-task follows the same switch; a paused run that continues; 0.1.6 ignores the member, and a save there turns it off.

## 3. L50: scripts

| Meaning | Today | Proposal |
|---|---|---|
| Run the app's Lua scripts (`internal:script`) | They exist only in workspaces, and a schedule can't use a workspace chat. They take text and return text: no files, no network, 10 seconds, each approved by the user | Nothing (MC-17493) |
| Create or change script files (.py, .ps1, .js) | Refused, except with Auto-approve on (then allowed) or "Pause and ask me" (then asked) | Nothing new; that is L51's subject |
| Run a program or shell script on the computer | Desktop: with a ticked local program that can do it (MC-17054). Server: section 4 | Covered by section 4 |

Evidence: U/workspace/scriptRecords.ts, M/scriptTool.ts; the workspace refusals in S/scheduledRun.ts and S/schedulePrepare.ts; `folderRunnable` in M/folder/folderTier.ts.

## 4. L50: local programs on a server

### Today

| Step | Fact | Evidence |
|---|---|---|
| Desktop | Works; each ticked program starts at each run | S/runServices.ts, PR #3106 |
| Card | Shows the program list only on the desktop | `ScheduleRunCard.svelte` |
| Hidden browser | Reads "no programs here" and leaves the server out as `program` | `nodeProgramState` in M/nodePrograms.ts; `recordReason` in S/runServices.ts |
| Start check | `startsPrograms` is true only on the desktop | `stdioSpawnRefusal`, S/runServices.ts |
| Server | Every `/api/mcp-programs/*` route refuses the hidden browser's key, and `/api/caps` tells it that there are no programs | `checkViewerKey` and the caps route in N/server.cjs |
| The user's own programs | `programListed` reads the desktop's list. On a server every program added by the user would be left out as "not listed", and the card would say so too | M/ownPrograms.ts |
| Owners | `isOwnerList` and `programKey` know only workspaces (`ws:`) and modules (`mod:`) | N/mcpPrograms.cjs |

Who starts them: the server process itself (N/mcpPrograms.cjs), with the server's own rights and no sandbox. A program can read and change the save folder, saved keys included. It works only when the owner set `RISU_MCP_PROGRAMS=1`, and only with a stored yes for exactly this command, arguments and environment values.

### Design

1. The card shows the program list on a server that has programs switched on, with a text for "this server" instead of "this PC".
2. When the user saves, their signed-in page stores a yes for this schedule and each ticked program (new owner kind, `run:<schedule id>`). Saving without a tick, or deleting the schedule, takes it back. A restore clears it.
3. The hidden browser may call only `start`, `send`, `follow` and `stop`. `start` takes exactly one `run:` owner. The other three carry no owner, so the server remembers which programs were started for a run and accepts the hidden browser only for those. It can never call `approve`.
   - The yes stays in the programs' own list. It must not move into the schedule's confirmation: the hidden browser's key can write that file.
   - A run gets its own process, as a workspace does. In the shared `mod` group a run would join a module's program and could end it for an open page.
4. S/runServices.ts starts the program over the server link that modules use today (`createNodeProgramLink`, M/mcp.ts). In a run on a server it skips `programListed`, because `start` checks the server's list itself. The card needs the server's list, too. The server's refusals need reasons of their own, above all "save the schedule again" for a missing yes; today every failed start except a timeout reads "stopped".
5. The list of allowed programs in Settings gets a group "Schedules". Today an unknown owner would show there as a module that isn't set up (`listRememberedPrograms`).

Consequences: a changed key or environment value means that the program isn't started, and the run reports it until the schedule is saved again. A `${NAME}` in a program's values isn't replaced by a server secret, in a schedule or elsewhere. 0.1.6 ignores the new owner kind when it reads its file; it only checks that the owner is text. 0.1.4 and 0.1.5 have no programs on a server.

### Warning (draft)

"A ticked program starts on the server at each run, while nobody is present, and the run can use all its tools without asking you. Hidden instructions in a message, a web page or a program's reply can make the run misuse them. The program has the server's rights: it can read, change and delete the app's saved data and keys."

### Size and tests

- Tier 2 with `opus-reviewer`: a new right for the hidden browser's key. 550 to 700 lines.
- Files: N/mcpPrograms.cjs, N/server.cjs, M/nodePrograms.ts, stdioApproval.ts, stdioApprovalList.ts, S/runServices.ts, runCommands.ts, the card, `ScheduleRunServices.svelte`, `src/lang`.
- Tests: a program the user added starts; a run beside a module with the same command leaves the module's program running; the runner's key is refused for every other program route, for owners `ws:` and `mod:`, and for `send`, `follow` and `stop` of a program it didn't start; no start without a yes, with a changed value, after a delete, after a restore, or with `RISU_MCP_PROGRAMS` off; the program ends with the run; limit of 16 programs; the list shows and revokes the yes.

## 5. Rest of L47: a schedule changes the checklist (MC-17411)

| Host | Work | Lines |
|---|---|---|
| Desktop | Let `internal:checklist` through the gate for schedules with tools, offer the tool, register the writer (`registerChecklistSink`, today only in `utilityConversation.svelte.ts`), and name the tool in the introduction | 60 to 120 |
| Server | The hidden browser can't write chats. The new list travels as a record of its own, as summaries do (L48), and is applied when a page fetches it | 250 to 400 |

**Several runs before a visit** are normal on a server. A run therefore starts from the newest list that waits there, not only from the saved chat. Each record names the list it started from by a hash (like `basis` in S/summaryRecord.ts). Only a change by the user then counts as a conflict: the user's list stays and the report says so. Without this, the second run would lose its change and the report would blame the user.

A record of its own also means that an older page leaves only the checklist unread, not the whole reply.

No switch of its own: the checklist belongs to the chat and is replaced as in a normal reply.

- Desktop files: M/unattended.ts, S/unattendedRun.ts, runNotes.ts, `utilityConversation.svelte.ts`. Tier 1.
- Server files: also S/waitingReplies.ts, scheduleIntake.ts, N/scheduleOutbox.cjs. Tier 2 (stored record).
- Tests: off without tools; two runs without a visit apply in order; a user's change in between wins and is named; an older page keeps the record unread.

## 6. Order

| Order | PR | Tier | Waits for |
|---|---|---|---|
| 1 | L46 repeat kinds | 2 | #3123 (L49), same lines in S/scheduleDue.ts and schedulePrepare.ts |
| 2 | L50 deletes | opt-in, `opus-reviewer` | #2461's schedule switch, same `auth` and card |
| 3 | L50 programs on a server | 2, `opus-reviewer` | the second, same card |
| 4 | Checklist, desktop | 1 | the second, same gate and loop |
| 5 | Checklist, server | 2 | the fourth |

They share S/runCommands.ts, S/runCopy.ts, the card and the languages, so one after the other is simplest. All five stay under #3058; no new issue is needed.

Shared with sessions running now: #3123 (S/scheduleDue.ts, schedulePrepare.ts, runCommands.ts, runCopy.ts, languages) and #2461 (S/scheduleState.ts, runCommands.ts, runCopy.ts, M/unattended.ts, S/unattendedRun.ts, the card; its plan names the member `auth.appData`). The texts must keep "files" and "characters" apart. #3122 (reminders by push) shares only `server.cjs` and the languages, #3117 (sync folder on Android) only the languages.

## 7. Not checked

- No app test, build, server or browser was run. The clock changes and the false clock notice were run by the reviewer on a prototype outside the repository.
- The Rust side of a delete on the desktop.
- Whether existing tests expect the clock notice after an edit.

## Independent check

[check-L46-L50](check-L46-L50.md) read the first draft: `[REJECT]` for text corrections; the split, tiers and order hold, and no path was found that loses saved data or gives an outsider a right. It found three designs that would not have worked: missing refusal points and a shared process for programs on a server, lost checklist changes with several runs before a visit, and the false clock notice. All corrections are worked in, and these three were read again in the source. The corrected text itself was not checked again.
