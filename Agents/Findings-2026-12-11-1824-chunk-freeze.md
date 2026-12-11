# Findings 2026-12-11: #1824 the ~60 s send freeze under D-2 CHUNK and CHUNK_SIBLING, and the OK_CONTROL result

Phase 1 (sizing and attribution). Tickets: #1824 (this), related #1718 (the 5 s cap), #1802 (L-1), #1716/#1864 (idle release). Perf bars are soft (MC-7895); correctness and data-integrity bars bind. MEASURED = read from this run's raw files in `%TEMP%\risu-1824\p\` (`fz.jsonl`, `result-1824-a.md`, `result-1824-b.md`, `adb-commands.log`); INFERENCE = reasoned from source, not measured.

## Conditions

- Build: MEASURE release APK (`VITE_RISU_MEASURE=1`) of origin/main `4c12056ae68ef518d2d3ccbc22174760829c7084` (the previous batch used `09c0e6e0f`; `src/ts/process` is byte-identical between the two). Unsigned sha256 `625EA257...BDF`, re-signed with the persistent TEST key (cert `69c387cd...a29aaf`), signed sha256 `C5848CC2...DE319`. Build worktree `git diff --ignore-cr-at-eol --stat`: eol churn on `AndroidManifest.xml` and `gradlew` only.
- Phone: Note 9 phone 1 (`29f3cde9193f7ece`, SM-N960N), leases `n1824-n9` (released unused after a dispatch cap refusal) and `n1824-n9b`, own ports 6271-6273. Wi-Fi off at start and end of each run, `reverse --list` empty at both ends. Fresh install, `pm clear`, import of the 2,146 B synthetic fixture (same generator as #1718, mock URL port 6272 because phone 1's lease range excludes 6312; sha256 `3f8a3acc...3e1d`). CDP only (MC-10710), no adb input. One `device-tester` per run (A, B), registered; the runner recorded, the verdicts below are the orchestrator's.
- Driver `fz.mjs` (not committed): records every long task >= 50 ms, 200 ms heartbeat gaps > 1 s, notice-text transitions, chat text counts; raw lines are in `fz.jsonl`. Its WebAssembly-instantiation counter read 0 in 8 of 9 steps, so it is not used as evidence.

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

Window caveat: A1 and A2 sends saturate the 80 s window (sum 80.7 s), so their trip counts are lower bounds. The earlier batch measured the reply at 61 s on the same cards; this run's 80 s is not explained beyond that (a shorter window would have cut it).

## Attribution

Each long task is a multiple of the 5 s cap (5, 10, 15, 25, 35 s: back-to-back trips merge into one task), so the freeze is main-thread Lua spin, not a wait. MEASURED: 5.0 s per trip; about 16 trips in the A1/A2 send window, 5 trips to open the chat, 7 trips at launch into the chat. INFERENCE from source (`scriptings.ts` `runScripted`, `resolveEngineState`, `luaTimeCap.ts` `runLuaChunk`, `scripts.ts` `runScriptPass`, `closeEngineState`): a tripped chunk returns before `ScriptingEngineState.code` is set and `closeEngineState` clears the engine, so the next call for any mode builds a fresh engine and runs the chunk to its 5 s cap again (the retry-on-every-call rule, MC-10444, covered by `scriptings.timeCap.test.ts` T-3). Every edit pass (`editRequest`, `editInput`, `editOutput`, and `editDisplay` once per rendered message) runs `runScripted` for every `triggerlua` trigger, hence 10 to 16 calls per send and 5 to 7 on opening or launching into a chat. A SYNC runaway pays one trip per send because its engine survives the trip (the chunk ran; only the handler looped) and later edit passes find no listener.

Not the cause (MEASURED/derived): a timer other than the 5 s cap (no task is not a multiple of 5.0 s); WebView message-ack hold after hide (the app stayed in front; ack holds do not occupy the main thread); a lock wait (waits do not show as long tasks); Rust commit wait (no Rust call is on this path). The "notice about 5 s after send" is still not resolved by a screenshot; the notice text turned `on` at 39.9 s after open in A1, i.e. after the first trips of the open.

## OK_CONTROL (clean in 1 of 3)

Explained, MEASURED: when the last-open chat is a runaway card, launch alone costs a 35 s spin (7 trips), and the app reopens that chat, so a control run started from it sees the carried-over notice and, if the driver clicks before the spin ends, a freeze. With the control as the last chat, 4 of 4 sends across 2 launches were clean with no notice; after launching into a runaway chat and switching to OK_CONTROL, 4 of 4 sends were clean. The first batch's launch-1 reading (20.3 s, notice at 1 ms) was the previous runaway chat's spin, not OK_CONTROL's script.

## Correctness and data integrity

No bar is touched by the freeze. Every send completed, each added exactly two chat texts (5 -> 7, 7 -> 9 in A1/A2/A3 and B), the reply arrived, and nothing was written by the tripped chunk (it traps before any API call). The user-visible cost is a soft perf bar: the UI does not answer for about a minute per send and about 25-35 s on opening or launching into a broken card. A 25 s task on the WebView main thread is not an ANR (the native UI thread is separate); no kill or crash was observed in any run.

## Decision and consequence

The maintainer ruled (2026-12-11, via lane A) to change MC-10444: after a chunk trip, back off so a send costs one trip. On the question asked in this session (MC-10731, MC-10732): skip the tripped code until its text changes or the app restarts; the notice stays one toast per back-off, no new strings. The change touches the engine lifecycle and trigger order (critical contract); it ships in this PR after the plan and independent review.
