STATUS: PLAN READY

# #3058 L50, second part: a server schedule may start ticked local programs

Dispatch: schedprogsrv-design1b. Base cfe725860. Short names: S = `src/ts/process/utility/schedules`, M = `src/ts/process/mcp`, L = `src/lib/Utility`, N = `server/node`.

## Summary

- The yes is a row `run:<schedule id>` + program hash in `save/__mcp-programs.json`. One new page-only route replaces all rows of one schedule in one write. The hidden browser's key can't call it.
- Save order: take away first, then confirmation, then schedule, then give. Delete order: take away first, then delete. No half-way state starts an unticked program.
- The hidden browser gets `start`, `send`, `follow` and `stop`. `start` needs exactly one `run:` owner and a stored yes. The other three work only for programs started for a run. A page's key can't use those programs, and the hidden browser can't use a page's.
- Every start of a run gets its own process, also for two runs of one schedule.
- `/api/caps` doesn't change. The hidden browser learns that programs are off from the answer to `start`.
- 0.1.6 compatibility is demonstrated: its own reader and writer, run on a file with the new kind, kept its own rows and the new one.
- Tier 2, `opus-reviewer` (new right for the hidden browser's key). About 545 application lines including 8 languages. No open product question.

## Requirements and scope

Requirements 1 to 7 of the brief, under MC-17492, MC-17054, MC-17085, MC-16192 and MC-17060. All of these are product rulings.

Out of scope: programs in schedules on Android; scripts (MC-17493); any cap or extra question; an Undo for what a program does.

## Approach and stages

### 1. Server: N/mcpPrograms.cjs

- `OWNER_RE` also accepts `run:`. `isOwnerList` needs no other change: a `run:` owner is valid only alone.
- New `setRun({ owner, hashes, add })`, for a `run:` owner only:
  - It keeps the owner's rows whose hash is in `hashes` (with their time) and drops the others. With `add: true` it also adds the missing ones. One file write, none if nothing changes.
  - `add: false` also works while programs are off, as `revoke` does. On an unreadable file it answers ok, because that file admits nothing. A read or write error answers `io`.
  - `add: true` answers `off` while programs are off, and sets an unreadable file aside as Remember does.
- `approve` refuses `run:` owners. So there is no "Once" or "This session" yes for a run.
- `start`, `send`, `follow` and `stop` get a second argument, `{ runner: boolean }`, set by the route and never read from the body.
  - `start`: `runner` must equal "the owner is `run:`", otherwise `bad-request`. For `run:` only `isRemembered` counts. The program gets `forRun: true`.
  - `send` and `follow`: a program whose `forRun` differs from `runner` counts as unknown (`gone`).
  - `stop`: the same case answers `gone` and ends nothing.
- `programKey` for `run:` is owner, hash and follower. The sizing said "like a workspace", but two runs of one schedule can overlap (a paused run that goes on, and the next time). With a workspace key the first to finish would end the other's program.
- Limit of 16: a run's program counts. `evictable()` skips `forRun` programs. A run's `start` at the limit ends nothing and answers `too-many`.

### 2. Server: N/server.cjs

- `mcpProgramsRoute` gets the check as a parameter. The nine other routes and the new `run-approvals` keep `checkViewerKey`, which refuses the hidden browser before the body is read.
- The four program routes use a new `checkKnownKey`: known key required; it sets `req.scheduleRunner` from `runnerBinding.isRunnerKey`; an unreadable binding answers 500 `schedule-runner-io`, as `checkViewerKey` does.
- The caps line stays. Update the comment above the block and the start-up log line.

### 3. Page: M/nodePrograms.ts and M/stdioApproval.ts

- `nodeSetRunPrograms(owner, hashes, add)`: 200 is ok. 404 is ok too (programs off, or an older server process): nothing can start there. Anything else rejects.
- `setRunPrograms(scheduleId, hashes, add): Promise<boolean>` in stdioApproval.ts:
  - No request on a page that isn't a Node page; it answers true.
  - One step on the existing `writeChain`, so a restore's clear is sent after it.
  - With the restore seal set, `add` sends nothing and answers false.

### 4. What the yes covers

One shared helper in M/stdioApprovalList.ts, `libraryProgram(id, defHash, readKey)`: `prepareStdioAccess`, then `stdioSpecHash` over command, arguments and `commandEnvOf`. This is the hash that the server computes in `programHash`. The save and the Settings list both use it. A pick whose definition changed since its tick, or whose key is missing, gives no hash and so no yes.

### 5. Commands: S/runCommands.ts

Picks come from `authorityAuth(values.authority)?.services`, so a save without tools gives an empty set.

| Step | Create | Edit | Delete |
|---|---|---|---|
| 1 | Validate, derive the hash, work out the program hashes | The same | - |
| 2 | - (new id, no rows) | `setRunPrograms(id, hashes, false)` | `setRunPrograms(id, [], false)` |
| 3 | Write the confirmation | The same | Delete the schedule |
| 4 | Write the schedule | The same | Drop the confirmation (best effort, as today) |
| 5 | `setRunPrograms(id, hashes, true)` if there are hashes | The same | - |

In Edit, step 2 comes after `revoke` and directly before the confirmation.

| Failure | State afterwards | What a run does | What the user sees |
|---|---|---|---|
| Edit or delete, step 2 | Unchanged | As before | `failPrograms` |
| Edit, step 3 | Old confirmation; yeses that the new version dropped are gone | An unticked program doesn't start: "needs your permission again" | Today's failure text |
| Edit, step 4 | New confirmation, old schedule | Nothing: "Needs confirmation", as today | Today's failure text |
| Create, step 3 or 4 | No schedule and no yes | Nothing | Today's failure text |
| Create or edit, step 5 | Schedule saved, new yes missing | Goes on without the program and reports it | `savedProgramsNotAllowed` |
| Delete, step 3 | Schedule still there, its yeses gone | Goes on without its programs and reports it | Today's failure text |
| Create: page closed before the database is saved | A yes and a confirmation for an id that no schedule has | Nothing | "Unknown schedule" in Settings, can be revoked |

A failed step 5 returns `{ ok: true, ..., programsNotAllowed: true }`. The member is absent otherwise, so existing results don't change.

### 6. The run: S/runServices.ts

- `createRunServices(signal, seams, scheduleId)`. The one caller, S/scheduledRun.ts, passes `item.id`. A continued run uses the same function, so it is covered.
- A run on a server means `isNodeProgramsPage() && isRunnerPage()`. Then `startsPrograms` is true, `programListed` is skipped (`start` checks the server's own list), and `startProgram` passes the shell of `createNodeProgramLink({ owners: ['run:' + scheduleId], endForAll: () => true })`.
- Refusals of `start`:

| Server code | Reason |
|---|---|
| `approval-needed` | new `program-save-again` |
| `not-installed` | new `program-not-installed` |
| `too-many` | new `program-limit` |
| `not-allowed` | existing `program-not-listed` |
| `off` | existing `program` |
| others | existing `program-stopped` |

- S/schedExternal.ts gets the three new reasons. An older page shows an unknown reason as "could not be used".

### 7. Card and Settings

- ScheduleRunCard.svelte: `programsHost` is true on the desktop, and on a Node page when `nodeProgramState()` answers `on`. It is asked with the other answers, before `toolHost` is set, so Save waits for it. It replaces `hostKind === 'desktop'` in the split of the switches, in `servicesInput` and in the programs block. Note and warning have a server version.
- With programs off, the card is as today: a stored program pick counts as "can't be shown here" and stays saved.
- ScheduleRunServices.svelte: new prop `split` (each list counts its own kind) apart from `desktop` (local network rules). On a server the "Not in Own programs" line reads `nodeListOwnPrograms()` once plus the built-in names.
- stdioApprovalList.ts: group kind `schedule`, only on a Node page. It is named by the first 80 characters of the schedule's message. Rows are matched against all local programs of the server library, first the ones without secrets, then the others. Order: modules, workspaces, schedules, unknown owners.
- RememberedPrograms.svelte: kind label, unknown label and id for the new group.

### Answers to the brief's questions

**A yes when something changes**

| Case | Result |
|---|---|
| Command, argument or plain environment value changed | The tick's definition hash no longer fits: reason "changed since you allowed it". The card asks for a new tick |
| Secret value changed | The tick still fits, the program hash doesn't: "needs your permission again". Saving again is enough |
| Changed back to the old value | The old yes fits again, as it does for a workspace |
| Same schedule open on two pages, saved one after the other | The last save wins for both confirmation and yes |
| Two saves at the same moment | Confirmation and yes can come from different pages. Either the program isn't started and that is reported, or a yes stays that no confirmation uses. The next save cleans it up |
| Desktop app or Android app against the same server | Not possible: each keeps its own files and has no Node store. A schedule gets there only by a backup, and a restore clears the yeses. A browser on a phone is an ordinary page |
| A tab still running 0.1.6 against the updated server | It stores no yes, so the run reports "needs your permission again" |

**Who started it, and who may use it**

- The server knows from the caller's key at `start` and stores `forRun` on the program, in memory only.
- A page's key can list and revoke the yes, and end the program through a restore. It can't start, read, feed or stop a run's program.

**Ends of a program**

| Event | Program |
|---|---|
| Run ends, fails, is stopped, or its server is unticked during the run | `stop` with `now: true` ends it and its children. `services.close()` runs before the claim is settled, so the page can't reload first |
| Hidden browser dies | No contact: ended after 2 minutes (existing sweep). The run is handled as interrupted, as today. The next run starts its own process |
| Server stops on a signal | The existing exit hook ends all programs, a run's too |
| Server killed hard | Existing known limit in the readme |
| Restore | Rows cleared and all programs ended (existing) |

**Caps.** The hidden browser still gets `mcpPrograms: 0`, and `nodeProgramState()` still answers `absent` there. Modules (M/mcp.ts), workspaces (M/workspaceStdio.ts) and `src/ts/process/utility/runServerTools.ts` all ask that function, so nothing else opens.

**Run now** sends an ordinary message with the user's own tools (S/runNowAction.ts). It neither needs nor uses a schedule's yes.

**"Pause and ask me".** When a run pauses, its program ends. The continued part starts a new process and needs the yes again. State kept in the program's memory is lost, as on the desktop. If the yes is gone by then, the run goes on without the program and reports it.

**Places that know only `ws:` and `mod:`** (searched in `src` and `server/node`, without tests; COMPLETE for the literal prefixes)

| Place | Change |
|---|---|
| N/mcpPrograms.cjs: `OWNER_RE`, `isOwnerList`, `programKey`, header comment | Yes |
| M/stdioApprovalList.ts: ranking and owner id | Yes |
| RememberedPrograms.svelte: `ownerLabel`, `ownerId`, kind label | Yes |
| M/stdioApproval.ts: `revokeOnNode` | No; it logs a non-workspace as `ws: null`, which is right |
| M/stdioApproval.ts: restore clear | No; the server drops all rows |
| M/mcp.ts, M/workspaceStdio.ts | No; each starts only its own kind |

**Places that treat programs in a schedule as desktop only**

| Place | Change |
|---|---|
| S/runServices.ts: header, `startsPrograms`, `programListed` | Yes |
| ScheduleRunCard.svelte: split, `servicesInput`, block, texts | Yes |
| ScheduleRunServices.svelte: `ownPicks`, `programListed` | Yes |
| N/server.cjs: routes, comment, log line | Yes |
| N/readme.md: "Scheduled runs and the runner's own page start no program"; the sentence on 16 programs; which owners a yes names | Yes |
| docs/wiki/Utility-Mode.md, program notes | One sentence |
| ScheduleRunCard.svelte: `filesOnline` | No; on a server that line isn't shown for online servers either |
| M/unattended.ts, S/unattendedRun.ts, M/toolAuthorize.ts | No; no desktop condition for programs found |

## Expected files

| File | Changed lines (estimate) |
|---|---|
| N/mcpPrograms.cjs | 75 |
| N/server.cjs | 40 |
| M/nodePrograms.ts | 20 |
| M/stdioApproval.ts | 25 |
| M/stdioApprovalList.ts | 75 |
| S/runServices.ts | 50 |
| S/scheduledRun.ts | 1 |
| S/schedExternal.ts | 2 |
| S/runCommands.ts | 65 |
| S/runCopy.ts | 1 |
| ScheduleRunServices.svelte | 35 |
| ScheduleRunCard.svelte | 35 |
| RememberedPrograms.svelte | 10 |
| src/lang/en.ts | 14 |
| 7 other languages | 97 |
| **Application total** | **about 545** |
| N/readme.md, docs/wiki/Utility-Mode.md | 12 |
| Tests | 600 to 750 |

Not in the brief's list of our files, and not in the list of other sessions' files either: S/scheduledRun.ts, S/schedExternal.ts, S/runCopy.ts, RememberedPrograms.svelte, the two documents.

## Invariants and compatibility

1. Only a key that is not the hidden browser's can add a `run:` row.
2. The hidden browser's key reaches a program only through a `run:` row for exactly the same schedule, command, arguments and environment.
3. The yes is never read from, or written to, the schedule's confirmation. A code comment says why: the hidden browser's key can write that file.
4. A `run:` start never joins or ends another program.
5. The file format stays `v: 1` with `{ owner, hash, at }`. Only a new prefix is added, so no migration.
6. Desktop: same start path, same `programListed` check, no request to a server.

**0.1.6, demonstrated.** I ran the module of commit 85fd31b75 (blob `22bd0530`) on a file with one `ws:`, one `mod:` and one `run:` row:

- `list` showed all three and the file was not treated as unreadable. Its own `ws:` and `mod:` yes still counted.
- After a Remember, a revoke of its own row and a restart, the file still held the `run:` row unchanged.
- It refused to use or revoke a `run:` row (400). Its restore clear removed all rows.

So a 0.1.6 server shows such a row in Settings as an unknown module that it can't revoke. That is harmless: 0.1.6 starts nothing for it. The repository capture `src/ts/storage/tests/releases/0.1.6.json.gz` holds exactly these two files (blob ids compared), so the test needs no new fixture.

## Acceptance scenarios

"Live" needs a running server with a paired hidden browser. "Route" needs a real server with a paired test key, no browser.

| # | Scenario | Where |
|---|---|---|
| A1 | Programs on: tick a program, save. The run starts it, uses a tool and replies. The program and its child are gone afterwards | Live |
| A2 | The same with a program from "Own programs" | Live |
| A3 | A run beside a module with the same command: two processes; the module's one still answers after the run | Live or Route |
| A4 | The hidden browser's key is refused on the nine other program routes and on `run-approvals`, before the body is read | Route |
| A5 | The hidden browser's key can't start for `ws:` or `mod:`, and can't send to, follow or stop a page's program | Route |
| A6 | A page's key can't start for `run:` or use a run's program | Route |
| A7 | No yes, other argument, other environment value: no start; the report says "needs your permission again" | Unit, Route |
| A8 | Untick and save, or delete the schedule: the yes is gone from the file | Unit; one Live check |
| A9 | A restore removes the yes and ends a running program | Route |
| A10 | `RISU_MCP_PROGRAMS` off: the card shows no program list, a run reports the program as not started, and edit and delete still work | Unit, Route |
| A11 | Changed secret: reported; saving again fixes it | Unit; one Live check |
| A12 | Each failure of the table in stage 5 leaves the state named there | Unit |
| A13 | Settings lists the yes under "Schedule" with the program's lines, no secret value, and revokes it | Unit; one Live look |
| A14 | The hidden browser is killed during a run: the program ends within about 2 minutes | Live |
| A15 | The server ends during a run: the program ends | Route |
| A16 | A run that pauses and goes on starts a new process and replies | Unit |
| A17 | Two overlapping runs of one schedule: two processes; the end of one leaves the other | Unit |
| A18 | 16 page programs running: the run goes on without its program, says why, and ends none of them. With a run's program among 16, a page's 17th start doesn't end it | Unit |
| A19 | 0.1.6 reads and writes a file with a `run:` row and keeps its own rows | Unit |
| A20 | Desktop: card, start, report and saved data as before | Existing tests |

## Required tests

Reproducers are DESIGNED, NOT DEMONSTRATED unless noted. Their base is cfe725860. A row is put into the file by the test, so the base fails at the behavior and not at a missing export.

| Id | Rows | Class | Expected failure on the base | File and fixture |
|---|---|---|---|---|
| T1 | A1, A7 | Reproducer | `start` with a stored `run:` yes answers 400 instead of 200. **Demonstrated** on the base module with a scratch script (400 `bad-request`) | `src/ts/storage/tests/nodeMcpPrograms.test.ts`, new P22; real module, real file |
| T2 | A3, A17 | Reproducer | As T1: no program starts beside the module's | P22 |
| T3 | A5, A6 | Guard of the new rule | None by itself | P22: runner or page, own or foreign program, for start, send, follow and stop. Includes `forRun` or `runner` in the body: ignored |
| T4 | A8, A12 | Guard of the new rule (new function) | None | P22, `setRun`: other owners stay; `at` is kept; no write without a change; a write error leaves the file; off; unreadable file; `approve` refuses `run:` for all three choices |
| T5 | A18 | Guard of the new rule | None | Extend P15 |
| T6 | A9, A14, A15 | Guard of the new rule | None | P22: sweep, `restoreClear` and `stopAll` with a run's program |
| T7 | A19 | Compatibility guard, passes before and after | None. Demonstrated with a scratch script | P22: `extractRelease('0.1.6')` and its own module, on a file written by the new `setRun` |
| T8 | A1, A4 to A6, A9, A10 | Reproducer | With a stored `run:` yes, `start` with the paired key answers 403 instead of 200 | `M/tests/nodeProgramsLive.test.ts`, new L7; real server, `loginAndPair`, `syntheticMcpServer.cjs` |
| T9 | A4 | Changed test | - | Same file, L3 "all thirteen routes": the paired key is refused before the body on the nine others and `run-approvals`; on the four program routes `ws:` and `mod:` are refused after it. The two callers without a sign-in stay refused before the body everywhere. The caps test stays unchanged |
| T10 | A1, A2, A7, A10, A18 | Reproducer | On the hidden browser's page a picked program is left out as `program` instead of offered | New `S/tests/runServicesNode.svelte.test.ts`: rig of `runServicesRig.ts`; `setNodeProgramsSourceForTests` passes requests to the real `mcpPrograms.cjs` and the synthetic program |
| T11 | A7, A18 | Guard | - | T10's file: one case per code of the reason table |
| T12 | A8, A11, A12 | Reproducer for "a save stores the yes" and "a delete takes it back"; guard for each failure | No request after a save; the row is still there after a delete | Extend `S/tests/runCommandsNode.test.ts`: real commands and real `mcpPrograms.cjs` behind the test source. One case per row of the failure table, plus the order of the requests |
| T13 | A12 | Guard | - | Extend `M/tests/stdioApprovalStore.test.ts`: with the seal set, `add` sends nothing; a restore's clear is sent after a pending step |
| T14 | A10, A20 | Reproducer (Node), compatibility guard (desktop) | A Node page with programs on shows no "Local programs" block | Extend `L/tests/scheduleRunCardPrograms.svelte.test.ts`: list, server warning, two switches, picks of a save, "Not in Own programs" from the server's list, programs off, toast after a failed last step |
| T15 | A13 | Reproducer | The row is shown as a module that isn't set up | Extend `M/tests/stdioApprovalList.svelte.test.ts` ("on a Node server page") and `RememberedPrograms.svelte.test.ts` |
| T16 | A16 | Reproducer | The continued part reports `program` | New case in `S/tests/nodeRunnerResume.test.ts`, modeled on `desktopPausePrograms.test.ts`: two different processes, one reply |
| T17 | A20 | Compatibility guard | Passes before and after | Existing `runServicesPrograms.svelte.test.ts`, `runServicesDesktop.svelte.test.ts`, `desktopPausePrograms.test.ts`, unchanged |
| T18 | Texts | Guard | - | Existing `schedExternal.test.ts` (every reason has words) and `localeParity.test.ts` |

## Mutants to kill

| # | Mutant | Test |
|---|---|---|
| M1 | `run-approvals` uses `checkKnownKey` | T9 |
| M2 | `start` doesn't compare `runner` with the owner kind | T3 |
| M3 | `send`/`follow` ignore `forRun` | T3 |
| M4 | `stop` ignores `forRun` | T3 |
| M5 | The route takes `runner` from the body | T8 (body says `runner: true`) |
| M6 | `programKey` puts `run:` in the `mod` group | T2 |
| M7 | `programKey` for `run:` without the follower | T2 (two runs) |
| M8 | `evictable` includes run programs | T5 |
| M9 | A run's start may evict | T5 |
| M10 | `approve` accepts `run:` | T4 |
| M11 | `setRun` drops rows of other owners | T4 |
| M12 | `setRun` with `add: false` also adds | T4 |
| M13 | An unreadable binding counts as a page on the four routes | T8 (binding replaced by a folder: 500) |
| M14 | Edit skips step 2 | T12 (confirmation write fails: the unticked yes must be gone) |
| M15 | Edit gives the yes before the confirmation | T12 (request order, failure of step 3) |
| M16 | Delete ignores a failed step 2 | T12 |
| M17 | A failed step 5 returns plain success | T12, T14 |
| M18 | The seal check in `setRunPrograms` is removed | T13 |
| M19 | `programListed` runs on the server path | T10 (own program) |
| M20 | `endForAll` is false | T10 (process gone after close) |
| M21 | `approval-needed` maps to `program-stopped` | T11 |
| M22 | The program hash leaves out secret values | T12, T10 (secret changed) |
| M23 | `startsPrograms` is true on every Node page | T10 (page that isn't the hidden browser's) |
| M24 | The new group shows a secret value | T15 (canary) |

## Risks and trade-offs

- **The hidden browser's key can start a ticked program at any time**, not only at the schedule's time, and use all its tools. That is what the tick allows; the key can't widen it.
- **Delete can be refused** when the server can't write its programs file. Chosen because requirement 3 wants no start after a delete. The file is in the same folder as all other saved data, so a delete would usually fail then anyway.
- **One small extra request** at each edit or delete of a schedule on a Node page. The page can't know the old yeses: the confirmation isn't a trustworthy source for them.

Known limitations, one line each in the PR:

- A run's program that isn't used for 30 minutes within one run is ended, like any other program on the server.
- With 16 page programs running, a run goes on without its programs.
- Disarming a conversation's schedules (binding it to an assistant) leaves the yes in place. The schedule can't run until it is saved again, and saving replaces the yes.
- A schedule deleted with a 0.1.6 tab or server leaves its row. After the update it shows as "Unknown schedule" and can be revoked.
- Two saves at the same moment from two pages: see the table above.

## Texts

Final English. The translator writes the seven other languages.

| Key | Text |
|---|---|
| `scheduledRuns.cardProgramsNoteServer` (new) | Lets the run start the MCP servers you tick that run as programs on the server. |
| `scheduledRuns.cardProgramsWarningServer` (new) | A ticked program starts on the server at each run, while nobody is present, and the run can use all its tools without asking you. Hidden instructions in a message, a web page or a program's reply can make the run misuse them. The program has the server's rights: it can read, change and delete the app's saved data and keys, and use the internet. Folder access and Undo in this app don't apply to it. Programs started with npx, uvx or docker may download a newer version. |
| `scheduledRuns.failPrograms` (new) | Couldn't update the permission for this schedule's programs, so nothing was changed. Try again. |
| `scheduledRuns.savedProgramsNotAllowed` (new) | Scheduled run saved, but its programs couldn't be allowed. Save it again, or runs go on without them. |
| `scheduledRuns.serviceWhy['program-save-again']` (new) | needs your permission again, so open the schedule and save it |
| `scheduledRuns.serviceWhy['program-not-installed']` (new) | its program isn't installed on the server |
| `scheduledRuns.serviceWhy['program-limit']` (new) | couldn't start because too many programs are running on the server |
| `utility.rememberedPrograms.kindSchedule` (new) | Schedule |
| `utility.rememberedPrograms.unknownSchedule` (new) | Unknown schedule |
| `utility.rememberedPrograms.helpHost` (changed) | Programs you chose to remember when a module or Utility workspace asked to start them, and programs you ticked on a schedule. Revoke one and you're asked again the next time it starts. A scheduled run goes on without it until you save the schedule again. A program that's already running keeps running. These approvals are kept on the host and apply on every device you use it from. |

- Reused unchanged: `cardProgramsLabel`, `cardProgramsEmpty`, `cardProgramsNoneTicked`, `cardProgramsHidden`, `cardProgramsNotListed`, `serviceWhy.program`, `serviceWhy['program-not-listed']`. A server page has "Own programs" in the same place.
- The desktop warning's sentence on environment variables is left out on purpose: the server passes a program only basic variables (`childEnv`).
- New failure reason in S/runCommands.ts: `programs-refused`, shown as `failPrograms`.

## Implementation order

1. N/mcpPrograms.cjs with T1 to T7. Show T1's failure on the base first.
2. N/server.cjs with T8 and T9.
3. M/nodePrograms.ts, M/stdioApproval.ts and the shared helper, with T13.
4. S/runServices.ts, S/schedExternal.ts and the line in S/scheduledRun.ts, with T10, T11 and T16.
5. S/runCommands.ts and S/runCopy.ts with T12.
6. en.ts, card and list with T14; Settings with T15. Then the translator.
7. Readme, wiki, mutants, the unchanged desktop tests, `pnpm check`.
8. Live rows A1, A2, A3, A8, A11, A13 and A14 with a synthetic program. After a save the hidden browser reloads by itself and starts due runs some seconds late.

One code writer; steps 1 and 2 can be reviewed as one part.

## Premises

REOPENED (source read at cfe725860):

| Premise | Read in |
|---|---|
| Rows, hash, sharing, limit, sweep, exit hook | N/mcpPrograms.cjs, whole file; `programHash`, `childEnv` in N/mcpProgramLaunch.cjs |
| All 13 routes refuse the hidden browser; caps answer it 0 | `mcpProgramsRoute`, `checkViewerKey`, `/api/caps` in N/server.cjs; `callerRole` in N/runnerWriteGuard.cjs |
| The hidden browser's key can write the confirmation | `PUT /api/schedule/state` (`checkAuth`) in N/server.cjs |
| Start, kill and report of a run's programs | S/runServices.ts, whole file; `spawnStdioClient`; `createNodeProgramLink` |
| `services.close()` comes before the claim is settled; a continued run builds its services the same way | `runClaimed`, `produce`, `continueRun` in S/scheduledRun.ts |
| Order of confirmation and schedule; only `deleteRun` deletes a `run` item | S/runCommands.ts; callers of `deleteSchedule` (the three others are reminders) |
| Restore clears all rows, behind a seal and a write chain | `clearWorkspaceStdioApprovalsForRestore`, `restoreClear` |
| Card, list and Settings code | The three Svelte files, M/stdioApprovalList.ts |
| 0.1.6 keeps the new kind | Executed, see above |
| Base refuses a stored `run:` yes | Executed |

INHERITED:

- 0.1.4 and 0.1.5 have no programs on a server (sizing and its check).
- The hidden browser can read a program's secret values (check of the sizing).
- After a save the hidden browser reloads and starts due runs late (stage handoff, Part 8).
- The desktop and Android apps can't open a server's data (project instructions; S/runCommands.ts `runsSupported` agrees).

Not executed: no vitest, build, server or browser was run for this plan. The line numbers in "Expected files" are estimates.

Artifacts: `scratch/drv/compat016.cjs`, `scratch/drv/base.cjs`, `scratch/v016/` (the two 0.1.6 files and a synthetic save folder), `scratch/save2/`.

## Open items

- **Product questions:** none.
- **Files of other sessions:** none is needed. PR #3133 (checklist in schedules) is open and may touch S/scheduledRun.ts, the card and the languages; I didn't read its diff. Check the overlap before step 4.
- **If the ticket records its choices** (proposed `Kind: product ruling`, both derived from the brief's requirements 3 and 4): a run never ends another program at the limit of 16; a delete stops when the yes can't be taken back.
