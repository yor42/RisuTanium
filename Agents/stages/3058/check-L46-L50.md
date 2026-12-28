[REJECT]

# Check of SIZING-L46-L50.md (round 1)

Checked 2026-12-28 on worktree schedsize2, HEAD fbb14cafb, plus the uncommitted document. PR #3123 was read at 643126fd7. Path keys are the document's: S, U, M, N, K.

## Summary

- The direction, the split into four PRs, the tiers and the order hold. No design loses saved data, and none lets an import, card, preset, plugin or model gain a right.
- Three designs would not work as written in normal use:
  1. Programs on a server: refusal points are missing, so programs the user added in Settings never start. A run can also end a program that an open page is using.
  2. Checklist on a server: a second run before the user's next visit loses its change, and the report blames the user.
  3. Repeat kinds: after an ordinary edit, the app reports "The clock was set back" and shows no next time.
- All three can be closed by correcting the text. Sizes stay in range, except that the checklist on a server needs one more file and is at the upper end.
- The rest are small corrections.

Each finding is marked **read**, **executed** or **inferred**. "Executed" means a small script outside the repository on a copy of S/scheduleDue.ts from PR #3123, with the document's rules added as a prototype. No app test was run.

## Claims

### L46

| Claim | Verdict | Read in |
|---|---|---|
| The rule is `trigger.repeat` with four kinds | CONFIRMED | `repeatReadable` in S/scheduleRunRule.ts; `readWallTrigger` in S/scheduleDue.ts |
| Only S/scheduleDue.ts works out times | CONFIRMED | A search for the kinds finds only the rule, the commands, the texts and two Svelte files. Nothing in N or K |
| Android gets `{key, at}`; Kotlin checks form and rising times | CONFIRMED | `checkSlots` in K/SchedDue.kt. It also needs a non-empty list and distinct keys; both hold for the new kinds |
| No Kotlin change | CONFIRMED | K/SchedRearm.kt, also as changed by #3123, reads only the listed times |
| The hash covers the whole trigger | CONFIRMED | `scheduleArmHashInput` in S/scheduleArmHash.ts |
| 0.1.4 to 0.1.6: an unknown kind is kept, never runs, can't be edited, can be deleted | CONFIRMED | `repeatReadable`, `readSchedule`, `listRuns` (group `newer`), `editRunInner` (`not-editable`) and `deleteRunInner` at 5c72b686f and 85fd31b75; the rule and `newer` also at 038304591 |
| 0.1.3 has no schedules | CONFIRMED | No file under S at v0.1.3. See "Not checked" below for its data |
| 8-day window too short for monthly; 32 needed | CONFIRMED | `SEARCH_DAYS`. The longest gap between two monthly times is 31 days (calculated) |
| 5 November 23:30 falls outside the 31-day list | CONFIRMED | Calculated: the list ends at 22:59:59 |
| 768 entries are 35 KB; about 398 KB per schedule | CONFIRMED | 35,329 and 398,458 bytes (calculated); `entryShare` |
| Spring: two keys on one instant; the two functions keep different ones; the claim is refused | CONFIRMED | Executed: `dueSlot` gives 03:00, `slotsWithin` keeps 02:00. `claim` in K/SchedClaims.kt compares key and instant |
| Autumn: the repeated hour runs once | CONFIRMED | Executed |
| `applyRunEdit` removes only `date` and `days` | CONFIRMED | S/runCommands.ts |
| Only the latest missed time counts | CONFIRMED | `dueSlot`; #3123 does the same on Android (`latestDue`) |
| Runs a day start at 10 for all schedules | CONFIRMED | `CAP_RANGES` in S/scheduleLedger.ts |
| The server keeps 256 finished replies, about 10 days of hourly runs | OVERSTATED | N/scheduleOutbox.cjs counts records: replies, reports and summaries (L48), and at most 64 MB. It can fill sooner |

### L50: deleting files

| Claim | Verdict | Read in |
|---|---|---|
| Two places stop deletes on desktop and server | CONFIRMED | `buildLoop` in S/unattendedRun.ts; `unattendedGate` in M/unattended.ts |
| No tools on Android | CONFIRMED | `scheduleHostKind` |
| The member is outside database, `.bin` and `.rtb`, and a restore clears it | CONFIRMED | S/scheduleState.ts; S/scheduleRestoreClear.ts |
| "Only the card's save writes it" | CONFIRMED for the app | The server does not enforce it, see E1 |
| Read fresh for every call | CONFIRMED | `gateUnattendedCall`, `readAuth` in S/scheduledRun.ts |
| `letApprovedUnattended` logs first, then checks again | CONFIRMED | M/toolAuthorize.ts |
| The workspace's deny rules and hooks stay in force | WRONG for schedules | A run has no workspace: `resolveRunScopeFolders({ workspaceId: null })`, so `hookWorkspaceIdOf` gives none and no deny rule or hook is read. The other protections do apply |
| Protected files, delete right, log and Undo stay | CONFIRMED | `folderFloorRefuses`, `folderToolRightsAllow`; instruction files change class and stay refused |
| The device-wide delete switch isn't needed | CONFIRMED | It is read only in the saved-permission path |
| Undo: 5 MB, newest 50 of all chats, 50 MB, 30 days | CONFIRMED on the desktop, WRONG on a server | On a server the limits count per assistant folder and the operator can change them: `selectWorkspaceCaps`, N/undoLimits.cjs |
| No change limit under the switch | CONFIRMED, one exception | A delete that a saved "always" covers still counts, because that path runs first |
| A refused delete must not reach the approver | CONFIRMED | `isFolderWrite` includes `folder_delete`, so the fall-through would ask |
| The server's delete route accepts the hidden browser | CONFIRMED | `workspaceFsRoute('delete')` uses `checkAuth` |
| "Files are never deleted" is in five texts | CONFIRMED | en.ts, `cardFilesLimits*` and `cardFilesAutoApproved` |
| 0.1.6 ignores the member; a save there turns it off | CONFIRMED | `armAuthOf` and `makeArm` at 85fd31b75, the same at 5c72b686f |

### L50: scripts and programs

| Claim | Verdict | Read in |
|---|---|---|
| Lua scripts only in workspaces; schedules refuse workspace chats | CONFIRMED | `staticReason`, `prepareInner`, U/workspace/scriptRecords.ts. The 10 seconds were not opened |
| Script files are refused except with Auto-approve or a pause | CONFIRMED | `folderTierEligible`, `isPausableReason` |
| Server programs: only two places stop the hidden browser | WRONG | Four more, see S1 |
| Every `/api/mcp-programs/*` route refuses the runner's key | CONFIRMED | `mcpProgramsRoute` in N/server.cjs |
| The server starts them with its own rights, only with `RISU_MCP_PROGRAMS=1` and a yes for the exact command | CONFIRMED | `start` and `programHash` in N/mcpPrograms.cjs |
| Programs with `${NAME}` server secrets stay left out (`callerRefused`) | WRONG | `callerRefused` is in `applySecretRefs`, the proxy routes. Nothing replaces such a name for a program: `childEnv` passes the text as it is |
| An unknown owner shows as a module that isn't set up | CONFIRMED | `listRememberedPrograms` |
| Older server ignores the new owner; "0.1.5 inferred" | CONFIRMED for 0.1.6, WRONG for 0.1.5 | `isStoredEntry` at 85fd31b75. 0.1.5 has no N/mcpPrograms.cjs, like 0.1.4 |
| A restore clears the yes | CONFIRMED | `nodeRestoreClear`, called by the restore through M/stdioApproval.ts; it drops all rows |
| "The report uses the existing reasons" | OVERSTATED | See M1 |

### Checklist, order, other sessions

| Claim | Verdict | Read in |
|---|---|---|
| Desktop: gate, tool, sink, introduction | CONFIRMED | `unattendedGate`, `checklistAllowed: false`, `registerChecklistSink`, `runPromptMessages` |
| Server: carried by the reply, applied by a page | Direction CONFIRMED, conflict rule doesn't work | See S2 |
| #2461 names `auth.appData` and shares the listed files | CONFIRMED | PLAN-schedule.md, section 1 |
| #3122 touches only languages and `server.cjs` | WRONG | It also changes N/push.cjs, a new N/pushReminders.cjs, the reminder files and S/scheduleRestoreClear.ts. Of the files these four PRs name, only `server.cjs` and the languages overlap |
| #3117 not looked at | Settled | Sync folder on Android. Only the languages overlap |

## Design findings

### SUBSTANTIVE

**S1. Programs on a server: more places refuse, and a program can be shared by mistake.** Defect in the design, fix in this document. Read.

- Governing text: section 4, "Today" and design steps 3 and 4.
- Not named today:
  1. `/api/caps` answers `mcpPrograms: 0` to the runner's key (N/server.cjs).
  2. `startsPrograms` in S/runServices.ts comes from `stdioSpawnRefusal`, which refuses everything but the desktop.
  3. `programListed` (M/ownPrograms.ts) reads the desktop's list file. On a server page the user's own names are in N's list, so every added program is left out as `program-not-listed`. The route `own-list` stays closed to the runner under design step 3. The card asks the same function and would show the wrong note.
  4. `isOwnerList` and `programKey` in N/mcpPrograms.cjs know only `ws:` and `mod:`. `isOwnerList` refuses `run:`.
- If only `isOwnerList` is widened, `programKey` puts `run:` in the shared `mod` group. A run then joins a module's running program with the same command, and `stop` with `now: true` ends it for the open page.
- `send`, `follow` and `stop` carry no owner, so "only with owners of the kind `run:`" can't be checked as written.
- Likelihood: number 3 for everyone who added a program; the sharing case only when a module uses the same program.
- Correction: list these places. Skip `programListed` in a run on a server, since `start` checks the list itself. Give `run:` one owner and its own process, like `ws:`. Let the server remember which programs were started for a run, and accept the runner's `send`, `follow` and `stop` only for those.
- Closed when section 4 names them and the tests include: an added program starts; a run beside a module with the same command leaves the module's program running.

**S2. Checklist on a server: the second run before a visit loses its change.** Defect in the design, fix in this document. Read.

- Governing text: section 5, "if the user changed the checklist after the run started, the user's list stays".
- Steps: the schedule runs at 8:00 and writes list B. No page is opened. At 12:00 it runs again. `runPromptMessages` reads `saved.record.checklist`, still list A, because `withWaiting` and `withSummaries` (S/waitingReplies.ts) carry no checklist. The run writes list C from A. When a page fetches both, B is applied; C then sees a list that differs from A and is dropped, and the report says that the user changed it.
- Likelihood: normal use of a server schedule, more so with L46. Loss: one or more checklist changes, plus a wrong report.
- Correction: a run also reads the newest checklist that waits on the server, as it does with summaries, and the record names the list it started from (a hash, like `basis` in S/summaryRecord.ts). C then applies on top of B, and only a real change by the user wins. Name the files: S/waitingReplies.ts, S/scheduleIntake.ts, S/runNotes.ts, N/scheduleOutbox.cjs.
- A new `needs` word keeps the **whole reply** unread on an older page. A record of its own, as L48 uses, avoids that. Say which one is meant.
- Closed when section 5 says how two runs without a visit work and has a test for it.

**S3. Repeat kinds: an ordinary edit reads as "The clock was set back".** Existing defect that L46 makes common; fix in the L46 PR. Executed.

- Governing text: section 1, "What needs care", which doesn't have it.
- `dueSlot` answers `clock-changed` when the last run is later than the latest time of the **current** rule. After an edit that is usual:

| Edit | Result |
|---|---|
| Every 2 hours to every 4, at 14:30 after the 14:00 run | `clock-changed` until 16:00 |
| Daily to monthly on the 15th, on 28 December after a run | `clock-changed` until 15 January |
| Daily to weekly, today's code | `clock-changed` until the next chosen day |

- Effect: the runner shows "The clock was set back. This run waits until the time catches up." (`clockChanged` in en.ts), and the row has no next time (`nextOf` gives null). The schedule isn't stuck: the next time runs (executed). Up to a month of wrong information.
- Correction: treat only `last.slotAt > now` (or the existing `last.at` rule) as a clock set back. A last run between the current time and now is already covered by the floor in the same function. Inferred: this doesn't weaken the guard against running twice, because `current.at > floor` still decides. The three clock-change tests in S/tests/scheduleDue.test.ts all use a last run after now, or more than the skew ahead, so by reading they still pass.
- Closed when section 1 lists it and the edit tests check the next time and no clock notice.

### Medium, correct in the text

- **M1. Reasons of a program that wasn't started.** EDITORIAL. `startProgram` turns every start failure except a timeout into `program-stopped`. A missing yes after a changed secret would therefore read "stopped", not "save the schedule again". Plan a mapping of the server's codes (`approval-needed`, `not-installed`, `not-allowed`, `too-many`), as `refusalOutcome` in M/workspaceStdio.ts does. A changed plain value already reads `changed`, because it is part of `defHash`; only a changed secret needs this.
- **M2. Undo text on a server.** EDITORIAL. The draft warning states the desktop's Undo limits. Use a separate text for a server, without numbers or with the server's own from `/api/caps`. Also say that without a readable Undo history no copy is kept (`folderJournalStatus` answers `disabled`), and that 50 MB is a limit too.
- **M3. Deny rules.** EDITORIAL. Drop "the workspace's own deny rules and hooks" from "Stays in force" and "deny rule" from the tests, or say that they don't exist for schedules. A test for them can't be written against a schedule.
- **M4. The switch without a folder that allows deletes.** EDITORIAL. On the desktop each folder has its own delete right. If none has it, the switch does nothing and the run only reports refusals. `permanentFoldersOf` in S/runFolderGrants.ts already reads those folders; one line on the card is enough.

### Small

- **E1.** EDITORIAL. `PUT /api/schedule/state` accepts the runner's key (`checkAuth`), so the server doesn't enforce "only the card writes it", and "the confirmation still exists" doesn't protect against that key. This is no new right: the runner's key can already write confirmations and call the delete route. But the yes for programs must stay in the separate list that the runner can't write, as the document has it. Say why, so that nobody merges the two later.
- **E2.** EDITORIAL. Files missing from the lists. Deletes: `src/ts/process/request/toolLoop.ts` (`UnattendedSnapshot`), S/runFolderGrants.ts if M4 is taken. Programs: S/runServices.ts needs `startsPrograms` and `programListed`, N/mcpPrograms.cjs `programKey`. Checklist: no files are listed at all.
- **E3.** EDITORIAL. Correct the `${NAME}` sentence, "0.1.5 inferred", the #3122 sentence and "256 finished replies".
- **E4.** EDITORIAL. "1 and 2 may run side by side": they share four sources and eight language files, and 2 waits for #2461 anyway. Doing them one after the other costs little.
- **E5.** One line: with a start time at minute 30, the spring change gives two runs half an hour apart. Harmless.
- **E6.** One line: runs over "Runs a day" are each recorded as skipped. The planned note on the card is enough.

## Sizes, tiers, order

| Part | Size | Tier |
|---|---|---|
| L46 | Plausible, with S3 included | 2, right |
| Deletes | Plausible | Opt-in with `opus-reviewer`, right |
| Programs on a server | Plausible; S1 puts it in the upper half | 2, right: a new right for the runner's key |
| Checklist, desktop | Plausible | Could ship alone |
| Checklist, server | 250 to 400 with S2 (estimate) | 2, right |

The order holds. #3123 first is right: it adds `latestSlotAt` and changes the list of times at the same lines.

## Simpler path

- **Checklist:** ship the desktop part alone, about 100 lines without a stored record. Build the server part later as a record of its own, the way L48 did. Nothing is lost by splitting, and the desktop doesn't wait for S2.
- **Programs:** putting the fingerprint of the command into the schedule's confirmation would save the second list, its clearing and its group in Settings. It isn't safe today, because the runner's key can write that file (E1). The document's design is the right one.
- **L46 and deletes:** none found.

## The document's "Not checked"

| Point | Answer |
|---|---|
| Clock changes not executed | Executed on a prototype; the document's description is right |
| An hourly schedule while a run waits for an answer | Settled (read). Nothing holds back the next times: `staticReason` and `handleDue` don't look at waiting calls. Each run can add a question of its own. At most 8 questions wait at once for all schedules (`PAUSE_LIMITS`; the desktop has the same refusal), then further changes are refused and the run goes on. Worth one line on the card or in the plan |
| Can the hidden browser read a program's environment keys? | Settled (read): yes. `prepareStdioAccess` and `prepareHttpAccess` get the same `readKey` in S/runServices.ts |
| 0.1.3 with a database that holds schedules | Settled (read): kept, never run. Its config unit holds every field it doesn't know (`CONFIG_PARTITIONED_FIELDS` and its comment, at v0.1.3) |

The local tag `v0.1.4` in this clone is an upstream commit from 2023. The release is 5c72b686f, as the document has it (checked against the tags on GitHub).

## Not checked

- No app test, build, server or browser was run. S1 and S2 come from reading only.
- The Rust side of a desktop delete, and whether a run's folder handle carries the delete right there.
- The 10-second limit of Lua scripts, and the wording of the drafts in the seven other languages.
- Whether existing tests expect `clock-changed` in the cases of S3.
- Line estimates were judged by comparing the files involved, not by a trial.

Scratch files, in the folder of this report: chk1.cjs, chk2.mts, chk3.mts, due.ts (a copy from #3123), due46.ts (the prototype). No repository file was changed.
