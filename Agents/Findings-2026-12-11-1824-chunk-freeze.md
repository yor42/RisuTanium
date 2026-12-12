# Findings 2026-12-11: #1824 the ~60 s send freeze under D-2 CHUNK and CHUNK_SIBLING, and the OK_CONTROL result

Phase 1 (sizing and attribution). Tickets: #1824 (this), related #1718 (the 5 s cap), #1802 (L-1), #1716/#1864 (idle release). Perf bars are soft (MC-7895); correctness and data-integrity bars bind. MEASURED = read from this run's raw files in `%TEMP%\risu-1824\p\` (`fz.jsonl`, `result-1824-a.md`, `result-1824-b.md`, `adb-commands.log`); INFERENCE = reasoned from source, not measured.

## Conditions

- Build: MEASURE release APK (`VITE_RISU_MEASURE=1`) of origin/main `4c12056ae68ef518d2d3ccbc22174760829c7084` (the previous batch used `09c0e6e0f`; `src/ts/process` is byte-identical between the two). Unsigned sha256 `625EA257...BDF`, re-signed with the persistent TEST key (cert `69c387cd...a29aaf`), signed sha256 `C5848CC2...DE319`. Build worktree `git diff --ignore-cr-at-eol --stat`: eol churn on `AndroidManifest.xml` and `gradlew` only.
- Phone: Note 9 phone 1 (`29f3cde9193f7ece`, SM-N960N), leases `n1824-n9` (released unused after a dispatch cap refusal) and `n1824-n9b`, own ports 6271-6273. Wi-Fi off at start and end of each run, `reverse --list` empty at both ends. Fresh install, `pm clear`, import of the 2,146 B synthetic fixture (same generator as #1718, mock URL port 6272 because phone 1's lease range excludes 6312; sha256 `3f8a3acc...3e1d`). CDP only (MC-10710), no adb input. One `device-tester` per run (A, B), registered; the runner recorded, the verdicts below are the orchestrator's.
- Driver `fz.mjs` (not committed): records every long task >= 50 ms, 200 ms heartbeat gaps > 1 s, notice-text transitions, chat text counts; raw lines are in `fz.jsonl`. Its WebAssembly-instantiation counter read 0 in 52 of 54 non-attach steps (1 in the A1 and C1 open steps), so it is not used as evidence. Phone 2's first `install -r` failed with INSTALL_FAILED_UPDATE_INCOMPATIBLE and was handled by the MC-3874 rule (one `uninstall`, then `install -r`), so phone 2's earlier app data was gone before rows C and D (synthetic data).

## Results

| Row | Observation (MEASURED) |
|---|---|
| A1 RUNAWAY_CHUNK: open chat (40 s wait, no send) | long tasks 25.4 s in one task, notice on at 39.9 s (page clock); chat text 0 -> 5 |
| A1 send "go" (80 s window) | long tasks 15.2, 5.1, 5.0, 5.0, 5.0, 5.1, 10.1, 10.0, 10.0, 10.1 s = 80.7 s, heartbeat gaps up to 20.5 s; reply arrived inside the window; chat 5 -> 7 |
| A2 RUNAWAY_CHUNK_SIBLING open / send | open 25.2 s; send 80.7 s of long tasks, same pattern; chat 5 -> 7 |
| A3 RUNAWAY_SYNC open / send | open 0.2 s; send 5.4 s (one 5.2 s task) |
| launch into a runaway chat (A2, A3, B2 attach) | a 35.3 s long task at about 2.0 s after page start, before the driver attached |
| B1a, B1b OK_CONTROL, last chat = control | no long task >= 500 ms in any step (largest step sum 336 ms); no notice; both sends reply, chat +2 each; 2 launches, 4 sends |
| B2a, B2b OK_CONTROL after launching into a runaway chat (35.3 s launch task), 20 s idle, switch to OK_CONTROL | switching costs 0.4-0.5 s of long tasks; the old notice text appears (carried over, `on` at the switch); both sends clean (0.2-0.3 s), chat +2 each |

Window note: the A1 and A2 send steps ended about 13 s after their last long task, so the 16 trips (80.7 s) are the complete count for those sends (raw: last task ends about 182.2 s page clock, step ends 195.9 s). The earlier batch measured the reply at 61 s on the same cards with a 45 s watch; this run's 80.7 s is larger and is not explained here (different build base, phone 1 against phone 2).

## Attribution

Every long task over 1 s is a multiple of about 5.04 s (5.03-5.12, 10.03-10.07, 15.2, 25.2, 35.3 s; back-to-back trips merge into one task), so the freeze is main-thread Lua spin, not a wait. MEASURED: about 5.0-5.1 s per trip; about 16 trips in the A1/A2 send window, 5 trips to open the chat, 7 trips at launch into the chat. INFERENCE from source (`scriptings.ts` `runScripted`, `resolveEngineState`, `luaTimeCap.ts` `runLuaChunk`, `scripts.ts` `runScriptPass`, `closeEngineState`): a tripped chunk returns before `ScriptingEngineState.code` is set and `closeEngineState` clears the engine, so the next call for any mode builds a fresh engine and runs the chunk to its 5 s cap again (the retry-on-every-call rule, MC-10444, covered by `scriptings.timeCap.test.ts` T-3). Every edit pass (`editRequest`, `editInput`, `editOutput`, and `editDisplay` once per rendered message) runs `runScripted` for every `triggerlua` trigger, hence 10 to 16 calls per send and 5 to 7 on opening or launching into a chat. A SYNC runaway pays one trip per send because its engine survives the trip (the chunk ran; only the handler looped) and later edit passes find no listener.

Not the cause (MEASURED/derived): a timer other than the 5 s cap (every task over 1 s is about k x 5.04 s); WebView message-ack hold after hide (the app stayed in front; ack holds do not occupy the main thread); a lock wait (waits do not show as long tasks); Rust commit wait (no Rust call is on this path). The "notice about 5 s after send" is still not resolved by a screenshot; the notice text turned `on` at page time 39.9 s in A1, about 5.5 s after the open step began, i.e. after the first trip of the open.e. after the first trips of the open.

## OK_CONTROL (clean in 1 of 3)

Explained (launch spin MEASURED, the mechanism of the first batch's reading INFERENCE): when the last-open chat is a runaway card, launch alone costs a 35 s spin (7 trips), and the app reopens that chat, so a control run started from it sees the carried-over notice; a driver that clicks before the spin ends would see the freeze (not tested here: rows B2 wait 20 s idle). With the control as the last chat, 4 of 4 sends across 2 launches were clean with no notice; after launching into a runaway chat and switching to OK_CONTROL, 4 of 4 sends were clean. The first batch's launch-1 reading (20.3 s, notice at 1 ms) was the previous runaway chat's spin, not OK_CONTROL's script.

## Correctness and data integrity

No bar is touched by the freeze. Every send in rows A, B, C and D completed (21 after-fix and baseline sends re-counted from the raw), each added exactly two chat texts (for example 5 -> 7 in A1/A2/A3, 7 -> 9 and 9 -> 11 in later steps), the reply arrived, and nothing was written by the tripped chunk (it traps before any API call). The user-visible cost is a soft perf bar: the UI does not answer for about a minute per send and about 25-35 s on opening or launching into a broken card. A 25 s task on the WebView main thread is not expected to be an ANR (INFERENCE: the native UI thread is separate; no ANR trace was collected); no kill or crash was reported in any run's result file.

## After the fix (device rows C and D, claude/1824 `3b49b05fb`)

Build: MEASURE release APK of `3b49b05fb7d0187f5a87a6425368ab0a9037a7be` (origin/main `9414cad1c` plus the fix), unsigned sha256 `050133BF...2A38`, re-signed with the same TEST key, signed sha256 `A50124A6...3F27`. Phone: Note 9 phone 2 (`2ac80128013f7ece`), lease `n1824-n9c`, ports 6311-6313; fixture with a sixth card RUNAWAY_EDITDISPLAY (a `listenEdit('editDisplay', ...)` runaway; sha256 `9464018d...15a1`; generated from the #1718 generator). Wi-Fi off and `reverse --list` empty at the ends; end helper `baseline: equal`. MEASURED (`fz.jsonl`, labels c*, d*):

| Row | Before (this ticket, base) | After |
|---|---|---|
| CHUNK: open chat | 25.4 s of long tasks | one 5.1 s task |
| CHUNK: one send (A1; the first batch's two sends each froze about 60 s) | 80.7 s of long tasks in the window | 0.35 s and 0.2 s; reply, chat +2 each |
| CHUNK_SIBLING: open / one send (A2) | 25.2 s / 80.7 s | 5.2 s / 0.26 s and 0.19 s |
| launch into the CHUNK chat (last chat) | 35.3 s task before attach | 5.2 s task; the next two sends 0.4 s and 0.16 s |
| force-stop relaunch into the chat | n/a | 5.2 s again (the record is module lifetime); next send 0.27 s |
| RUNAWAY_EDITDISPLAY (new): open / two sends | not measured on a device (Gate 1 r1's own scratch vitest diagnostic on base: 4 editDisplay calls, 4 toasts; `Agents/stages/1824/gates/gate1r1.md` F1) | 5.2 s on open; sends 0.21 s and 0.19 s; chat +2 each |
| RUNAWAY_SYNC: open / sends | 0.2 s / one send (A3): one 5.2 s task (the first batch: one per send, two sends) | 0.17 s / first send one 5.2 s task, second send 0.17 s (MC-10733) |
| OK_CONTROL as last chat | clean (rows B: 2 launches x 2 sends) | clean (rows C: 1 launch, 2 sends, no task >= 500 ms) |
| switch CHUNK -> OK_CONTROL, 2 sends | clean | clean (0.4 s on switch; sends 0.3 s, 0.13 s) |
| record across the idle release (relaunch, one trip, 330 s idle, two sends) | n/a | no task >= 500 ms after the idle; sends 0.15 s and 0.13 s; chat +2 each |

Correctness held in every row: each send replied and added two chat texts; no crash. The previous notice text stays in the page (carried over) as before. Limits: one run per row on one phone; the driver's long-task list is the only per-trip evidence (its WebAssembly counter still read 0); the idle row slept 330 s in the driver, the release itself is not observed on the device (the unit test T-B5 pins that the record survives it); the "before" column was measured on origin/main `4c12056ae` and the "after" column on `9414cad1c` plus the fix; `scriptings.ts` (+124 lines, the #1864 idle release) and `scripts.ts` (+4) differ between those two bases, so the comparison is not same-base. That the retry-on-every-call behaviour is also present on `9414cad1c` is shown by the unit reproducers (T-3, T-B1: engines 2 and 9 on that base, source of `Agents/stages/1824/gates/mutants.md` baseline and the implementer's base-red run), not by a device run.

## Decision and consequence

The maintainer ruled (2026-12-11, via lane A) to change MC-10444: after a chunk trip, back off so a send costs one trip. On the question asked in this session (MC-10731, MC-10732): skip the tripped code until its text changes or the app restarts; the notice stays one toast per back-off, no new strings. The change touches the engine lifecycle and trigger order (critical contract); it ships in this PR after the plan, two Gate 1 rounds and Gate 2 (`Agents/stages/1824/`). Gate 1 r1 widened the scope from chunk trips to every cap trip (MC-10733): an edit-listener runaway also trips once per call.
