STATUS: PLAN READY

S = `src/ts/process/utility/schedules`, M = `src/ts/process/mcp`, U = `src/ts/process/utility`. Source 130b328ca. Source reads, plus two small pipe scripts: no build and no test was run.

## Changes from r1

| From | Change |
|---|---|
| F1 ADDRESSED | `spawnStdioClient` writes at most 30 start pings and then only waits (stage 1, "Input pipe"). Exception named under Invariants, A12 and T23. New T25, T26, M18, M19, W12 |
| F1, other writes | Checked, see "Input pipe". One more case can freeze the window: a call over 4 KiB to a program that has stopped reading. **Added by the designer**: the run asks such a program with a ping first (T27, M20). See Open items |
| F2 to F5 ADDRESSED | F2: T2 puts markers into the call's arguments and the program's reply. F3: a program's listing is judged by its result (step 8), new case in T11, M21. F4: no answer to the pings is `timed-out`, a write that throws is `program-stopped`. F5: 0.1.4 is named by its commit e091226bd |
| Non-blocking point ADDRESSED | `onClose` counts only while the row still holds this start's stand-in (point 3, T9, M7) |
| Checklist | Folded in: warning text of MC-17332, heading "MCP servers" (MC-17334), no time limit for one call (MC-17333) |

## Summary

- A ticked program becomes one more row of S/runServices.ts. It gets a small object in the place of the HTTP transport (`close`, `closed`, `closedSignal`, `lastFailure`), so `ready`, `drop`, `sync`, `out`, `report` and most of `call` stay as they are.
- The run starts it with `spawnStdioClient`, never through M/workspaceStdio.ts, so nothing can ask. The arm and the record's hash are read in the last step before `Command.create`.
- Every end of a run already calls `close()` or aborts the run's signal. Both end the row's life, which kills the whole process tree (`processGroup: true`).
- Saved data: the same `auth.services` list, no new member. No Rust, no dependency, nothing in M/folderclient.ts or `src/ts/process/request/**`.
- The card gets its own switch "Local programs", with a warning and the exact command of each program.
- A program that doesn't read its input can no longer freeze the window while it starts, in a run or a chat. A run also checks before a large call.
- One sizing claim is wrong for the released desktop apps (see Data). No open product question.

## Requirements and scope

In: MC-17054, MC-14241, MC-16192, MC-17330 to MC-17334. Kept: MC-17084 (no new maximum), Node and Android unchanged, chats unchanged except for the start pings (stage 1). Out: sub-tasks, deletes, limits (#3058).

## Approach and stages

One PR, one stage. Changes per file:

1. **M/stdioSpawn.ts.**
   - `ShellModule`'s create options gain `processGroup?: boolean`.
   - `WorkspaceSpawnOptions` gains `killTree?: true` (passes `processGroup: true`; without it the options object stays `{ env }` as today) and `quiet?: true` (skips the three `console.log` lines that hold messages: received line, ping, sent data).
   - `beforeCreate` may answer `boolean | Promise<boolean>`. The spawn awaits only a promise, so chats keep their synchronous step.
   - **Start pings, for every caller:** the loop still runs `ceil(startMs / 1000)` rounds of one second and still ends early on an answer or an exit, but only the first 30 rounds write a ping (new constant `START_PINGS_MAX = 30`). Every ping id stays valid, so an answer to any of them counts.
2. **U/runServerTools.ts.** New `prepareStdioAccess({ id, hash, stopped, stale, readKey })` beside `prepareHttpAccess` (603). It reads the live record, reads the `env` slots with the same rules as `resolveWorkspaceStdio` (194-262), checks the hash again and answers `{ ok: true, spec: WorkspaceStdioSpec }` or a code of `HttpAccessCode`. `resolveWorkspaceStdio` is not touched. The slot loop is written once more on purpose, to keep the chat path unchanged.
3. **S/runServices.ts.**
   - `Row` gains `kind`; `transport` becomes `Pick<LibraryTransport, 'close' | 'closed' | 'closedSignal' | 'lastFailure'> | null`.
   - `rowsOf` takes the kind from the live record and builds the address with it.
   - `recordReason` answers `program` for a stdio record only while `startsPrograms` is false. That variable starts false and is set in `connectAll`, only when a stdio row waits, from `stdioSpawnRefusal() === null` (lazy import).
   - `connectAll` prepares stdio rows with `prepareStdioAccess` and `programListed`, and starts them beside the HTTP connections.
   - New inner `startProgram(row, spec, startMs, readAuth)`, described under "Order of checks".
4. **M/unattended.ts** `unattendedGate`: `if (server !== null)` instead of `server !== null && server.kind === 'http'`. A pick must name id and hash for either kind. A program that is not picked now reads `services-off` ("this server isn't allowed for this schedule") instead of `class`, which is the truer text after an untick.
5. **U/advertisedFor.ts** (123): the filter keeps every address `parseWorkspaceServerUrl` accepts.
6. **M/mcp.ts** `callWorkspaceServer` (731-740): the `unattended` branch moves above the `stdio` branch. An unattended call can then never reach `callWorkspaceStdio`, which can ask.
7. **S/schedExternal.ts**: two new words in `EXTERNAL_WHY`, `program-not-listed` and `program-stopped`.
8. **S/scheduleToolReport.ts** `letThrough`: `parseWorkspaceServerUrl(srv)` replaces the `wsmcp:http/` prefix test.
9. **Card and languages**: see Card.

### Input pipe

On Windows the pipe to a program holds 4,096 bytes. A write that doesn't fit blocks the main thread until the program reads or ends, and `kill`, Stop and Quit wait for the same lock (g1-r1.md, F1). No Rust is changed, so no such write may be sent. Sizes below are computed from the real messages, newline included.

| Write | Can it block? |
|---|---|
| Start pings | No. 30 x 78 = 2,340 bytes, for any `startMs` |
| Handshake and first `tools/list` | No. They follow an answered ping. Even if the program read nothing after that one, all start messages together are 2,691 bytes (200 + 55 + 96 on top). Each further page follows an answer |
| Tool call up to 4,000 bytes | No. A run's calls go one after the other: all six places in the provider loops await `callTool` in turn, and sub-tasks have no servers. So each call finds an empty pipe |
| A call after a hung call | Doesn't happen. The run waits in the hung call until its minutes or Stop end it (MC-17333), and then the program is killed. Nothing is in the way of that kill |
| Tool call over 4,000 bytes (a file's text, for example) | **Yes**, when the program answered its listing and then stopped reading. EXECUTED: 20,000 bytes to a `node` child that was busy for 4 s blocked for the remaining 3.5 s. With a hung program the freeze would last until Task Manager |

**Large calls.** The run's send wrapper (point 6) first sends `client.request('ping')` for a message over 4,000 bytes and writes the message only after the answer, which can also be an error. The program has then just read its input. If no answer comes, nothing large is written, the window stays usable, and the run ends as with any hanging call. The ping counts neither as a call nor in `bytes`, and doesn't touch `row.latest`. Chats don't get this step.

**A program that reads late still answers.** The pings stay in the pipe. EXECUTED: 30 pings, one per second, then none; a `node` child that first read at second 45 answered all 30 at once. The answer is seen within one second, because the loop goes on to the end of `startMs`. On a Node server (chats) the page keeps its long poll open while a ping is unanswered (nodePrograms.ts `schedule`), so fewer pings don't change its contact with the server.

### Points for the plan, decided

| # | Decision | Evidence |
|---|---|---|
| 1 Host | One check, `stdioSpawnRefusal()`, in `connectAll`. Off the desktop the row goes `out: program` before any secret is read. The gate needs no host check: a row that is not `open` is refused by `ready` | stdioSpawn.ts:14-19; toolAuthorize.ts `decideServiceCall`. Behind it: the native allow command refuses mobile (own_programs.rs:214), and a Node page has no Tauri shell; its own link is used only when passed as `loadShell`, which a run never does |
| 2 `transport` | The program's stand-in: `close` aborts the row's life, `lastFailure` is null | `ready`, `drop`, `call` read only these four members |
| 3 Exit during the run | `onClose` puts the row out as `program-stopped`, only while `row.transport` is still this start's stand-in. `drop` clears that member before it closes the stand-in, and `close()`, `out` and a `connectAll` that threw all go through `drop`, so a late `close` event changes nothing. Never started again: a row that is out never comes back | runServices.ts `out` |
| 4 Reasons | Two new words. Missing secret is `key-missing`, slow start or no answer to the pings `timed-out`, a write that throws `program-stopped` (not `transportReason`, which would say `unreachable`), listing error `server-error`, no tools `no-tools` | `WHY_TOKEN` accepts any short word, and the fallback text exists in 0.1.4, 0.1.5 and 0.1.6 (`git show`: schedExternal.ts, ScheduledReplyServices.svelte) |
| 5 Text of `program` | New value, true on every host: "runs as a local program, which this run couldn't start". Same key | en.ts:5301 |
| 6 `bytes` | Counted. A wrapper around the client's `customTransport.send` adds the UTF-8 length of each message plus newline and sets `row.latest` to status 200, or `threw` when the write fails. Start messages (ping, handshake) are not counted | `call` and `credentialReason` then work unchanged |
| 7 Console | `quiet` for schedules. `MCPClient` still logs the address and server info at the handshake, as for online servers | stdioSpawn.ts `console.log` |
| 8 Crash | Known limit. The job has no kill-on-close; the input pipe closes, and most programs end then. A fix needs Rust | plugin-shell 2.6.0 job_object.rs, "Closing it leaves the processes in the job running" |
| 9 Reload | A restore aborts the runs first, so the kill is sent before its reload (scheduleRestoreClear.ts:47-48). Any other reload during a run leaves the program idle until the app closes, as in chats: known limit | plugin-shell lib.rs:163-173 kills all children at `RunEvent::Exit` |

**No time limit for one call.** An online server has 120 s (`SERVICE_CALL_BUDGET_MS`). A program in a chat has none (workspaceStdio.ts, `callWorkspaceStdio`), and MC-17333 rules the same for a run: for a program the timer is not armed. The run's minutes (1 to 15 today, scheduleLedger.ts:39) and Stop end a hanging call.

## Order of checks, and what happens when

From the arm read to the start:

1. The first arm read of the run defines the rows (`sync`).
2. `open`: host; live record found once and readable; hash equals the pick.
3. Secret values read; hash checked again; program built in or on the user's list.
4. Common arm read before any connection. Unreadable: all rows `permission-unread`, nothing starts.
5. `startProgram`: new life; timer of `programStartMs(url, limits)` over start and listing together (the user's setting, at least 120 s until the first start, as in chats). The whole start runs inside `raceAbort` on the life, so a hanging step cannot hold the run.
6. `spawnStdioClient`: shell loaded; native allow for a program that is not built in (reads the list again).
7. `beforeCreate`: arm read, `sync`, then without a further await: not stopped, still ticked, row still `waiting`, `recordReason` null. Then `Command.create`.
8. After the start: if the life ended meanwhile, destroy; else an abort listener destroys the client. This listener is needed because `spawnStdioClient` drops its own at the end. Then `noteProgramStarted`, the send wrapper, `listTools`. A finished listing is judged by its result, not by `row.latest`: a program that declares no `tools` capability is never sent anything after the wrapper is in place, so `row.latest` stays null, and that is `no-tools`, not `unreachable`.
9. Second common arm read and hash check, `admitTools` in library order, row `open`.
10. Each call: gate (fresh arm), `ready` (hash), log entry `covered`, gate and `ready` again, dispatch. This is today's path.

| Event | Result |
|---|---|
| Stop, minutes over, day tokens | The run's signal aborts, `close()` ends every life, the tree is killed. A row not yet open reads `not-tried` |
| Restore | The same with cause `restore`; then the arms are emptied |
| Untick or edit of the record during the start | Caught at step 7 (nothing starts) or step 9 (killed); `turned-off` or `changed` |
| Untick or edit during a call | The call finishes; the next arm read or `ready` puts the row out and kills the program. Same rule as for online servers |
| "Scheduled runs" switched off | `sync(ARM_AUTH_OFF)` at the next arm read kills it |
| Not on the list | `program-not-listed`, no start, the run goes on |
| Secret missing or unreadable | `key-missing`, no start |
| Command not found, start error, exit by itself, a write that throws | `program-stopped`; a call under way answers with an error; no second start |
| Start too slow, or never an answer to the pings | `timed-out`, killed; the other servers still work. The timer is armed before the ping loop and is as long, so it always comes first |
| No usable tool | `no-tools`, killed at once |
| Run ends (reply, failure) | `close()` before landing, as today. The kill's own `close` event arrives later and must not change the report (see point 3) |
| Quit | The plugin kills each child with its tree at `RunEvent::Exit` |
| Crash, or an in-app update on Windows (`std::process::exit(0)`, tauri-plugin-updater updater.rs:1050) | No kill; see point 8. The next start names the calls from the log (`letThrough`) |
| Pause | The paused part ends, so the program is killed. Making the approved change starts no program (`runResume` passes no `services`). The part that goes on builds new services, so steps 1 to 9 run again |

`desktopPauseBinding` stays as it is: an approval covers one folder change, and a card save already voids it through `arm.at`.

## Data

- Saved: `auth.services: [{ id, hash }]` in `consent/schedule-state.json`, unchanged. `defHash` contains the kind, command, arguments, plain environment, secret names and `rev` (mcpServerHash.ts), so an online tick can never become a program tick. No card so far could write a program pick, so an update starts nothing by itself.
- **0.1.3** (bump commit 86416b69e): has no schedules folder and ignores the file.
- **0.1.4 (bump commit e091226bd; the local tag `v0.1.4` is upstream's of 2023), 0.1.5, 0.1.6 on the desktop:** a schedule with tools is skipped as a whole (`tools-marked`, scheduledRun.ts:372, in 0.1.6 :1342). The card has no server list there (`scheduleToolHost` is false off Node). **The sizing's "leave it out and report `program`; the card counts it as hidden and keeps it" is wrong for these.** Saving the card there writes the arm without `auth` (runCommands.ts, `authorityAuth(undefined)`), so all ticks are gone and must be set again. That is the safe direction and already true for online servers.
- **The same three on a Node server:** they do what the sizing says, but no Node card can write such a pick.
- Pause files hold only folder calls. A stored reply may hold the two new words; older versions show "could not be used".
- `.bin` and `.rtb`: the file is under `consent/`, never in the database, and nothing in the database changes. A restore empties `arms`.
- Who can set a tick: only `createRun` and `editRun`, both called only by `ScheduleRunCard.svelte`. Import, sync, a model and shared content can change a library record, but then the hash differs and the program is left out as `changed`.

## Card

- Order: File operations, External services, then **Local programs** (own block `schedule-run-programs`), only where `hostKind === 'desktop'`.
- `picks` stays one array. New module function in `ScheduleRunServices.svelte`: `isProgramPick(stored, pick)`, true when the raw library entry of that id has `kind: 'stdio'`. Start values: `external` is on when a pick is not a program, `programs` when one is.
- `ScheduleRunServices.svelte` gets `kind: 'http' | 'stdio'`. Counts and "none ticked" look only at picks of that kind on the desktop; on Node they stay as today. A deleted record's pick counts in the online list.
- A program row: name, then `programDetailLines` (command, each argument, plain environment, secret names only), wrapped and never cut. States: changed (existing text), key missing (existing text), not in Own programs (read with `programListed`). No state blocks the tick.
- Save: tools off writes nothing. Otherwise a program pick is written when `programs` is on, every other pick when `external` is on. Turning one switch off drops only its own ticks. On Node, or when the library can't be read, today's rule holds for all picks.
- File warning (MC-17331): shown on the desktop when tools and files are on and Save would write at least one pick, of either kind.

English texts (new keys; `cardProgramsWarning` is MC-17332 word for word, the others are drafts):

| Key | Text |
|---|---|
| `cardProgramsLabel` | Local programs |
| `cardProgramsNote` | Lets the run start the MCP servers you tick that run as programs on this PC. |
| `cardProgramsWarning` | A ticked program starts at each run, while nobody is present, and the run can use all its tools without asking you. Hidden instructions in a message, a web page or a program's reply can make the run misuse them. The program has all your rights on this PC: it can read, change and delete your files and use the internet. Folder access and Undo in this app don't apply to it. It gets this app's environment variables, which may hold API keys or passwords. Programs started with npx, uvx or docker may download a newer version. |
| `cardProgramsNoneTicked` | No program is ticked, so Local programs will be saved as off. |
| `cardProgramsEmpty` | The server library has no local programs. To add one, choose Manage workspaces in Utility, open a workspace, then choose Server library. |
| `cardProgramsHidden(count)` | 1 ticked program can't be shown here. It stays saved while Local programs is on. / {count} ticked programs can't be shown here. They stay saved while Local programs is on. |
| `cardProgramsNotListed` | Not in "Own programs" in Advanced Settings. Runs go on without it until you add it there. |
| `serviceWhy['program-not-listed']` | its program isn't in "Own programs" in Advanced Settings |
| `serviceWhy['program-stopped']` | its program couldn't start or stopped early |

Changed values, same keys: `cardToolsNoteDesktop` ("the servers and programs you tick below"), `cardFilesOnlineWarning` ("...to the servers and local programs you tick..."), `serviceWhy.program` (point 5), and `servicesHeading`: "MCP servers" (MC-17334; older replies show it too). The switch `cardExternalLabel` stays "External services". No other key is renamed. All 8 languages in the same PR.

## Expected files

| File | Lines |
|---|---|
| S/runServices.ts | +150, -20 |
| U/runServerTools.ts | +45 |
| M/stdioSpawn.ts | +28, -14 |
| M/unattended.ts, M/mcp.ts, U/advertisedFor.ts, S/schedExternal.ts, S/scheduleToolReport.ts, comment in S/scheduleState.ts | +25, -20 |
| ScheduleRunServices.svelte, ScheduleRunCard.svelte | +100, -30 |
| en.ts and 7 languages | +96 |
| Tests, with one changed number in `src/ts/process/tests/mcpStdioConsent.svelte.test.ts` | +700 to 850 |

About 450 lines of app code and 1,150 to 1,300 in total.

## Invariants and compatibility

- A program starts only for a tick in the arm as read in the last step before the start, with the record's current hash.
- A run never opens a dialog and never uses a workspace's program or its saved approval.
- No program of a run outlives the run's `close()` while the app lives.
- Report, log and the run's own console lines carry no argument, environment value or program output.
- No start of a program, in a run or a chat, puts more than 30 pings into its input before the first answer. A run writes more than 4,000 bytes at once only to a program that has just answered.
- Chats: same start options, same synchronous last step, same logging, same start limit. **One exception:** after 30 unanswered start pings no more are written or logged, which repairs the same freeze there.

## Acceptance scenarios

A1 a ticked program is offered, called and ended. A2 host. A3 tick and hash at the last moment. A4 never a question. A5 the tree dies on every end. A6 untick and edit. A7 reasons in the report. A8 pause and go on. A9 older arms. A10 card. A11 crash report. A12 chats unchanged, except that a start writes at most 30 pings. A13 a program that doesn't read its input never freezes the window.

## Required tests

Class R = regression reproducer on base 130b328ca, DESIGNED, NOT DEMONSTRATED. G = compatibility guard; G* = guard of a new rule that passes on the base because nothing starts there, so only its mutant proves it. Fixtures: records from the real `addServerRecord`, picks from `defHash`, a fake shell plugin over the SDK framing of `stdioFraming.ts`. New file `runServicesPrograms.svelte.test.ts` unless named.

| Id | Scenario | Class | Test, and expected failure on the base |
|---|---|---|---|
| T1 | A1 | R | Desktop, one ticked program: its tool is offered under `wsmcp:stdio/...`, a call answers, calls and bytes are counted. Base: no tool, `why: 'program'` |
| T2 | A1 | R | The secret slot's value and plain entries reach `Command.create`; the value is in no report or console line. A marker in the call's arguments and another in the program's reply reach the program and the model, but no console line. Base: no create |
| T3 | A2 | G | Node page and Android, arm with a program pick: no create, no secret read, `program` |
| T4 | A3 | G* | The arm loses the tick between the common read and the last read: no create, `turned-off`. The same with an unreadable arm: `permission-unread` |
| T5 | A3 | G* | The record is edited while the native allow is held: no create, `changed` |
| T6 | A4 | R | `unattendedServices.test.ts`: a picked program is called through `callMCPTool`; answered by the run's program, the dialog and `callWorkspaceStdio` spies unused. Base: refused as `class` |
| T7 | A5 | R | Create options hold `processGroup: true`. Base: no create |
| T8 | A5 | G* | Killed exactly once for each: `close()`, signal abort while open, abort during the start, abort while `spawn()` is pending, no tools, too slow |
| T9 | A5 | G* | The `close` event after `close()` leaves the report as it was (`not-needed`, no `program-stopped`). The same after a `connectAll` that threw with a program started: the row stays `not-tried` |
| T10 | A6 | G* | Unticked while open: the next gate read kills it and the next call is refused; the record edited: `changed` and killed |
| T11 | A7 | R | Table: not listed `program-not-listed`; secret missing `key-missing`; spawn rejects, exit during the listing, exit during a call, write that throws `program-stopped`; JSON-RPC error on the listing `server-error`; an empty list, and a program that declares no `tools` capability, `no-tools`. Each has its word and a second server still works. Base: all `program` |
| T12 | A7 | G* | Exit during the run: one create in total |
| T13 | A7 | G* | A call of more than 120 s (fake timers) still answers; an online server still ends at 120 s |
| T14 | A8 | R | On `desktopPauseRig.ts`: a run with a program and a file question pauses (killed), the approved change creates nothing, the part that goes on starts it again and re-checks the tick. Base: never started |
| T15 | A9 | G | An arm as 0.1.6 writes it (online picks) reads and works as before; an arm with both kinds is written with the same members only |
| T16 | A4 | R | `unattendedGate.test.ts`: a picked stdio address passes, another id or hash is `services-off`. Base: `class`. The old assertion there is replaced |
| T17 | A1 | R | `advertisedForUnattended.test.ts`: the program tool is offered, module and network addresses are not. Base: missing |
| T18 | A11 | R | `scheduleToolReportDesktop.test.ts`: an interrupted run whose log holds a `wsmcp:stdio` row names server and tool. Base: nothing held |
| T19 | A10 | R | Card: own switch, off by default, desktop only; exact command, arguments and environment, secret by name only; warning tied by `aria-describedby`. Base: no such block |
| T20 | A10 | R | Card save: only programs on, only online on, both on. Each writes exactly its own picks |
| T21 | A10 | R | Card states: changed, not listed, key missing. The tick stays possible |
| T22 | A10 | G* | File warning with only a program ticked; none with files off, or with the program switch off. The base already warns for a stored pick of any kind, so mutant M14 is the proof |
| T23 | A12 | G | `stdioSpawn.svelte.test.ts`: without the new options the create options are `{ env }` only, `beforeCreate` is judged with no await before create, logging unchanged up to the 30th ping. In `mcpStdioConsent.svelte.test.ts` the "failing ping" guard expects 30 pings instead of 120; its error text and "not killed" stay |
| T24 | all | G | `localeParity.test.ts`, and each `EXTERNAL_WHY` word has a text |
| T25 | A13 | R | A fake program that never answers, fake timers, `startMs` 120 s and 600 s. (a) `stdioSpawn.svelte.test.ts`, with and without `opts`: all bytes written stay under 4,096, the start fails only at the end of `startMs`, with `opts` one kill. Base: 9,360 and 46,800 bytes. (b) `runServicesPrograms`, first start and with the setting at 600: row `timed-out`, one kill, a second server still works. Base: `program` |
| T26 | A13, A12 | G | `stdioSpawn.svelte.test.ts`: a program that takes its input only at second 90 of 120 and then answers the waiting pings starts normally. Passes on the base, where a fake pipe has no end |
| T27 | A13 | G* | A call of 20,000 bytes: a ping is written first and the call only after its answer, given as a result or as an error. Without an answer the call is never written, and `close()` ends the call and kills once. A call of 1,000 bytes has no ping. The ping is in neither `calls` nor `bytes` |

**Real Windows check** (release build, a synthetic Node test server, one row each):

| Row | Expect |
|---|---|
| W1 npx program, run due in the tray | Tool used; after the reply no `cmd` or `node` child is left (process list) |
| W2 Stop during a call; W3 minutes over during the start | Tree gone within seconds |
| W4 Quit during a run | Tree gone |
| W5 A `.exe` not in Own programs, then added | Left out and reported; next run works |
| W6 Command changed after the tick | `changed`, no process |
| W7 Untick on the card during a run | Gone at the next tool call |
| W8 Restore during a run | Tree gone, schedule off, no tick left |
| W9 Pause, answer, go on | No process while waiting, a new one afterwards |
| W10 A chat's program open at the same time | Not touched by the run's end |
| W11 App killed in Task Manager during a run (diagnostic) | Note whether the program ends; the next start names its calls |
| W12 A program that never reads its input, first start (120 s), once by a run and once as a workspace's server in a chat | The window stays usable the whole time, Stop works, and the program is gone at the limit; the run's row says `timed-out` |
| W13 A program that stops reading after its listing, then a call with about 20 KB | The window stays usable; Stop ends the run and the program |

## Mutants to kill

| Id | Mutant | Test |
|---|---|---|
| M1 | `beforeCreate` skips the arm read | T4 |
| M2 | `beforeCreate` skips `recordReason` | T5 |
| M3 | `startsPrograms` always true | T3 |
| M4 | `unattended` branch below the `stdio` branch in mcp.ts | T6 |
| M5 | `processGroup` not passed | T7 |
| M6 | No abort listener after the start | T8 |
| M7 | `onClose` without the stand-in check | T9 |
| M8 | Gate compares only the id | T16 |
| M9 | `programListed` skipped | T11 |
| M10 | 120 s timer armed for programs | T13 |
| M11 | `letThrough` accepts http only | T18 |
| M12 | `processGroup` also without `killTree` | T23 |
| M13 | Save ignores the `programs` switch | T20 |
| M14 | File warning looks at online picks only | T22 |
| M15 | `quiet` not passed | T2 |
| M16 | `rowsOf` always builds `http` addresses | T1 |
| M17 | `out` does not close the stand-in | T10 |
| M18 | `START_PINGS_MAX` not applied | T25 |
| M19 | The wait ends with the last ping | T25a, T26 |
| M20 | Large call written without the ping, or without waiting for its answer | T27 |
| M21 | A program's listing judged by `row.latest` | T11 |

## Risks and trade-offs

Known limits, for the PR body:

- After a crash, an in-app update or a reload that is no restore, a program can stay until its input closes or the app quits.
- A program that starts a detached helper and then exits by itself leaves the helper: the plugin forgets the child at its exit.
- A first start may take up to 2 of the run's 5 default minutes.
- A program that never answers a call uses up the run's minutes. The run then ends without a reply.
- A program that reads and throws away its input during the first 30 s of its start gets no later ping and is `timed-out`. Before, it was pinged to the limit. Spacing out later pings would cover it; not planned, as no such program is known.
- A program that hangs right after it answered the ping of a large call can still freeze the window. The same holds for one that asks dozens of times without reading.
- Chats, as today: a program that hangs in a call, then Stop, then more or larger calls to the same program can fill its pipe. Not made worse here.
- Every ticked program starts at each run, also when the model does not need it: its tools must be listed first.

Rejected. A second object for programs: two reports, two `close` paths, two arm syncs. The shared map of workspaceStdio.ts: belongs to workspaces, has an idle life and can ask. A `kind` member in the saved pick: the hash already fixes it, and older readers would need a rule. Killing on page unload: a call sent while the page goes away is not reliable. A native kill-on-close job needs Rust. Blocking the tick for an unlisted program: a line on the card is enough. A ping before every call: small calls always fit. Starting programs only when first called: the tool names are needed before the first request.

## Premises

REOPENED by the r1 designer: runServices.ts, stdioSpawn.ts, workspaceStdio.ts, unattended.ts, advertisedFor.ts, `callWorkspaceServer`, `decideServiceCall`, `letThrough`, arm reader and writer, card, plugin-shell 2.6.0 (JavaScript and Rust; `Cargo.lock` pins 2.6.0), own_programs.rs, and the older versions with `git show`. REOPENED for r2: runServices.ts, stdioSpawn.ts, workspaceStdio.ts, the ping loop, `MCPClient.request` and `handshake`, `stdin_write`, `kill` and the exit handler of plugin-shell 2.6.0, the six `callTool` places in the provider loops, nodePrograms.ts `schedule`, the ping tests.
EXECUTED for r2 (Windows 11, node 26.13.0): `d2/late.py` (30 pings, late reader) and `d2/big.py` (large write to a busy program), in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedprog/`.
FROM THE REVIEW, not repeated: the pipe takes 52 pings; sync commands run on the main thread.
INHERITED FROM SIZING: typing a secret value moves `rev`.
INFERRED, checked by W1 to W4 and W11: real tree kill on Windows, and that programs end when their input closes; by W12 and W13: that the window stays usable.

## Open items

No product question; the grilling answers are MC-17332 to MC-17334.

For the orchestrator: the ping before a large call goes one step beyond the brief. Recommended, because a hung program could otherwise freeze the window with nobody present, and the core rule always blocks a stuck app. It costs about 8 lines, T27, M20 and W13. If you leave it out, drop those three and name the case as a known limit.
