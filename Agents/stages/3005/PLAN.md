STATUS: PLAN READY

# Plan r1, #3005: a server error in a reply stream fails the reply everywhere

Base 3f5211ebe. Paths under `src/ts` unless they start with `src/` or `src-tauri/`; `S/` is `process/utility/schedules/`, `O/` is `process/request/openAI/`.

## Summary

- The chat reader already recognises a server error (#2998) but tells only Hybrid. It now tells every caller; nothing else that Hybrid's option switches on reaches the normal chat.
- The Responses reader gets the same report: the error no longer replaces the text, and a pending tool call is not run.
- A replayed record answers `failed` for chat, Responses and Claude. Chat recovery then uses the existing "broken connection" path: text, `interrupted`, one note.
- Open-app and Node schedules need no change. The Android intake writes the failure durably, then consumes the record, and never imports the half reply.
- One stage. No Kotlin, Rust, format, locale or `en.ts` change. No edit to the three files another session owns.
- 11 reproducers were run on the base in scratch; all failed for the intended reason.

## Requirements and scope

| Req | Source | Result |
|---|---|---|
| R1 | MC-16752 | Normal chat over the OpenAI chat format: an error in the first round or after a tool round fails the reply, shows the server's message and keeps the text |
| R2 | MC-16882 | The same for the Responses API: live, Hybrid, scheduled |
| R3 | MC-16880, MC-16883 | Recovery after a restart for chat, Responses and Claude records |
| R4 | MC-16881, MC-16883 | Scheduled runs: open app, Node, Android intake |
| R5 | brief | Every other caller settled; the subtitle tool shows an alert |
| R6 | brief | The owned Android record of a live reply is neither lost, duplicated nor reported twice |

Out of scope: Gemini in-band errors (own reader, not named by any of the decisions); refused follow-up requests outside Hybrid (MC-16762 leaves the normal chat unchanged); records whose half reply was already imported or saved by an older build.

**The final error rule**

- Chat format, unchanged from #2998 (`serverErrorMessage`): `error` as a non-empty string, or an object with a non-empty `message`, is an error, also beside `choices`. Another non-empty object is one only without a `choices` array. `null`, `''`, `{}`, `false`, numbers, arrays and an empty message beside `choices` are not errors.
- Responses: an event of type `error`, `response.error` or `response.failed` is always an error, whatever its fields hold. Message, first non-empty: `event.error` (string or `.message`), `event.response.error.message`, `event.message`, else the JSON of the error or event. A payload with no `type` uses `serverErrorMessage`. Any other typed event is never an error, including `response.completed` with `error: null` and `response.incomplete` (a stop reason).
- Claude: unchanged, `event: error`.

## Approach and stages

One stage, one PR. The parts share the readers and cannot ship apart: with A and B but without C and D, a recovered error would still look finished.

### A. Chat reader (`O/chatStreamTransform.ts`, `O/requests.ts`, `O/shared.ts`)

1. `readRound` always passes `onServerError`. `liveRunStream` stays off in the normal chat and keeps its other effects (round mark, kept text, refused answers).
2. The transform gets a second ending, "drain": after the error it emits the text, reports usage and the error once, then ignores all later bytes and does nothing at flush. The default stays "terminate". Drain is needed where ending the pipe does harm:
   - replay, which awaits its pipe and would see a rejection;
   - the first round of an owned stream (Android), whose record must close the way the server closes it (section F).
3. Owned first round: the source gets 2 s to end after the error, counted only while the page is visible, then it is cancelled. Stop ends the wait. This is the #2998 rule for Claude. A small helper in `O/shared.ts` provides it as an abort signal for the pipe. Follow-up rounds are not owned and terminate at once.
4. If the read rejects while a server error is known (source failure or the 2 s limit), the server error is raised, not the transport error.
5. `wrapToolStream` already checks the error before the tool calls and raises it only after the queued text was taken. No change there.

### B. Responses reader (`O/responsesStreamTransform.ts`, `O/responses.ts`)

1. The transform takes `onServerError` and the drain mode. It emits the text received (with reasoning), never the error. Usage in `response.failed` is reported when present.
2. `wrapResponsesToolStream` follows `wrapToolStream`: the loop is not awaited by `start`, `pull` wakes it, and a failure is raised only after the queue was taken. `cancel` stops further emission, tools and requests.
3. **Pending tool call:** at the end of a round the server error is checked before the calls. The call is not run, no follow-up is sent, and the owned record is not retired; it belongs to the failed reply.
4. The message is `language.errors.httpError` plus the server's message, as in chat. A refused follow-up keeps its alert and close.

### C. Recovery (`nativeReply/streamReplay.ts`, `nativeReply/reconcile.ts`, `bootstrap.ts`)

`replayStreamRecord` returns `failed`; Claude replays with `raiseErrors: true`, so no `Error:` text. `bootstrap.ts` forwards named fields only and must pass it on. In `handleStream`, a replay with `failed` is a *broken* record:

| Case | Result |
|---|---|
| Text, chat there, message absent or `interrupted` | Applied as an incomplete reply: text, `interrupted`, no triggers, voice or stop reason. "Reply failed" note once |
| Text, message there without `interrupted` | The live page settled it and showed the error: nothing written, no note, consumed after the save |
| Text, chat gone or in Trash | Parked as today, the dialog offers the text, one note. The text is not lost |
| Already parked, with text | Dialog with the received text, without JSON or `Error:`. No second usage entry |
| Already parked, error and no text | Note once and `discard` (Rust refuses `consume` on a parked record). Today it says "unreadable" at every launch |
| No text, not parked | Note once, consumed; an existing interrupted message stays. This path exists |
| Partial record (`stopped`, `failed`, `dead`) that contains an error | Handled as a partial today, but the note is "Reply failed" and none is shown when the live page already settled the message |

Usage settles as `failed`: only tokens the server reported are counted. A crash before the save commits repeats the apply and the note at the next launch, as for partials today. Records of released versions are read under the new rule; no field is added.

### D. Android scheduled intake (`S/scheduleIntake.ts`, `S/scheduleClaimPort.ts`, `S/nativeClaimPort.ts`)

The host row says `done`, and no host operation can turn it into `failed`. The page's own state file already stores unshown reports, so the correction goes there.

1. After the replay, before the "no text" check: when it answers `failed`, do not import.
2. For each `done` row write one ledger entry `{slot, slotAt, state: 'failed', reason: 'request failed', at: row.at}` in one `updateScheduleState` step, through a new function beside `resolveByYouInStateFile`, built on `newEntry` and `withLedgerEntry`. It is an intake seam, so tests can replace it.
   - Same slot, instant, state and time already in the entry or its `prior`: no write, and `reported` stays.
   - A newer slot is stored, or an unshown `prior` is pushed out: the report is delivered best effort (MC-13934).
   - Sealed, unreadable or failed: hold the occurrence, consume nothing.
   - It does not depend on the schedules switch: the run has already happened.
3. Only when something was written: `requestReportDrain([id])`. The drain shows the report and marks it.
4. Then consume all records, then acknowledge the rows. Rows that are already `failed` go through `offerReports` as today.
5. `newerEntry`: for equal `slot`, `slotAt` and `at`, a state-file `failed` wins over a host `done`. This makes the last-outcome line true. The due calculation reads the same instant either way.

| Crash | Next start |
|---|---|
| Before the ledger write | Everything repeats; nothing was reported |
| After the write, before the consume | Same entry found, no second report; consume and acknowledge |
| After the consume, before the acknowledge | The `done` row has no record and is acknowledged silently; the report is in the state file |
| After showing, before the mark | Shown once more, which MC-13930 accepts |

Token usage: not added to the conversation, as for every failed background run. The host's daily count already includes the run and stays. The checks before the replay (baseline, deleted run, missing or busy conversation, restore) are unchanged.

**Open app and Node: no change.** `attemptOnce` (`S/scheduledRun.ts`) turns a rejected stream read into `failed` with reason `request failed`, retries only when no text arrived, and drops the text. Node runs the same function and hands over a record only for a successful text, so its replay never sees an error.

### E. Other callers

| Caller | With the error |
|---|---|
| `src/lib/Playground/PlaygroundSubtitle.svelte`, both reader loops | **Changed:** `alertError` with the message, then the same exit as its other failures; no subtitles are built |
| Lua `LLMMain`, `axLLMMain` | Existing catch: `success: false` with the message |
| Trigger `v2RunLLM` | Existing catch: `null` |
| Utility conversation | Existing catch: failed turn, text kept |
| Compaction, emotion pick, translator, Hypa and Supa memory, image prompts, suggestions, `aiaccess` | Do not stream these readers |
| V3 plugin `runLLMModel` | Never asks for streaming, so unaffected |
| V3 plugin `sendChat` | Runs the normal chat: R1 applies, the return value stays |
| Plugin providers, Ooba, native Ollama, Cohere, Gemini | Own readers, unaffected |

### F. The live page and its native record (R6)

| Step | Server closes after the error | Server keeps the connection open |
|---|---|---|
| Native request | Ends normally | Cancelled 2 s later, counted while visible |
| Record | `done` | `stopped`, bytes kept |
| Android notification | As today for a stored reply (MC-3557) | None |
| Chat | Text kept, error shown | Same |
| Save and consume | Message saved, then record consumed | Same |
| Restart before the save | Applied as `interrupted`, one note | Same |
| Restart after the save, before the consume | Message present: nothing written, no note | Same |

A failed reply without text uses the existing `removeBlankFailedReply`, which consumes the record.

## Expected files

- Source: `O/chatStreamTransform.ts`, `O/requests.ts`, `O/shared.ts`, `O/responsesStreamTransform.ts`, `O/responses.ts`, `process/request/anthropicStreamRead.ts` (comment only), `nativeReply/streamReplay.ts`, `nativeReply/reconcile.ts`, `bootstrap.ts`, `S/scheduleIntake.ts`, `S/scheduleClaimPort.ts`, `S/nativeClaimPort.ts`, `src/lib/Playground/PlaygroundSubtitle.svelte`.
- Comments that become false in these files are corrected in the same change.
- Tests: the files named under Required tests.
- Not touched: `anthropic.ts`, `claudeRounds.ts`, `request/request.ts`, `S/scheduledRun.ts`, Kotlin, Rust, locales.
- Overlap: #2601 is merged in `origin/main` (ccac28944) and changes none of these files. Merge main before implementation.

## Invariants and compatibility

- I1 Text received before an error is never removed or replaced by the error.
- I2 `liveRunStream` stays off in the normal chat; its text, tools and chunks are otherwise byte-identical.
- I3 Something that is not an error by the rule above never fails a reply.
- I4 No tool runs and no request starts after a server error.
- I5 Record format, blob and state-file schema are unchanged (MC-350). The new ledger entry has the shape `recordOutcome` writes, so an older build reads it.
- I6 A scheduled record is consumed only after its failure is durable.
- I7 A finished record without an error behaves exactly as today in recovery and intake.

## Acceptance scenarios

- S1 Normal chat, text then error: text stays, the message appears per the setting, the reply is failed. Same after a tool round.
- S2 Responses, text then `response.failed`: same, with no JSON in the chat.
- S3 An error beside a pending tool call: the tool does not run.
- S4 App killed during a reply that ended with an error: after the start, the text is marked interrupted with one note. Chat, Responses and Claude.
- S5 The same with the chat deleted: the parked dialog offers the text.
- S6 Android schedule ran while the app was closed and broke off: on opening, a failed report, no half reply, last outcome "failed", still so after another restart.
- S7 Open-app schedule: error before any text is retried; after text it fails and reports.
- S8 Subtitle tool: an alert.
- S9 The live page meets an error on an owned stream, then restarts: one message, no second report.

## Required tests

"Demonstrated" means I ran the assertion on 3f5211ebe in scratch and it failed as described. All other reproducers are DESIGNED, NOT DEMONSTRATED. Bodies are built as the real producers send them: OpenRouter `error` beside a chunk with `finish_reason: "error"`, Ollama and llama.cpp `{"error":{...}}`, OpenAI `response.failed` with `response.error` and a top-level `error` event with `code` and `message`, Claude `event: error`.

| Id | Scenario and file | Class | On the base | Fixture |
|---|---|---|---|---|
| T1 | S1 first round, `process/tests/openAIToolStream.svelte.test.ts` (reverses its T23 "without the option a stream error is ignored") | reproducer, demonstrated | Stream ends without an error | OpenRouter chunk |
| T2 | S1 after a tool round, same file | reproducer, demonstrated | Same | Tool round, then error |
| T3 | Existing `liveRunStream: false` rows, same file | guard | Pass before and after | Existing |
| T4 | Drain mode: one text, one usage, one error, later bytes ignored; `O/chatStreamServerError.test.ts` | reproducer | No such mode: the pipe rejects | Error, then more chunks |
| T5 | S2 live, `O/requests.responses.test.ts` (replaces "emits useful text for streaming error events") | reproducer, demonstrated | JSON replaces the text, no error | `response.failed` |
| T6 | S3 Responses, same file | reproducer, demonstrated | Tool runs once, second request sent | Call item, then `error` |
| T7 | Error rule table for Responses, same file | reproducer for the three types, guard for `completed` with `error: null`, `incomplete` and an unknown event | Error rows give JSON as text | One row per shape |
| T8 | Queued text arrives before the failure; `cancel` starts nothing more; same file | guard (cancel: reproducer) | On the base a cancel does not stop the loop | Slow reader |
| T9 | Replay of chat, Responses and Claude answers `failed` with clean text, `nativeReply/tests/streamReplayProviders.test.ts` (changes A3, A4, T10) | reproducer, demonstrated for all three | `failed` missing; JSON or `Error:` in the text | Full bodies |
| T10 | Live and replay agree, `process/request/streamReplayParity.test.ts` (changes T22 and the Responses error row) | reproducer | `abcError:Bad thing` | Existing bodies |
| T11 | Bootstrap passes `failed` on: real replay through the wired dependency, in the test that covers this wiring, else a new one | reproducer | Field dropped | Broken chat body |
| T12 | S4 apply: `complete: false`, `how: 'failed'`, one note; `nativeReply/tests/reconcileStream.svelte.test.ts` | reproducer, demonstrated | `complete: true`, `finished` | Fake replay with `failed` |
| T13 | Message present: no note, no second write; same file | guard | Passes before and after | Same |
| T14 | S5 gone and Trash: parked, note once, usage `failed`; same file | reproducer | No note, usage `finished` | Same |
| T15 | Parked, error, no text: note once and `discard`; same file | reproducer, demonstrated | "Unreadable" note, record kept | Same |
| T16 | Partial with an error: "Reply failed" note, none when present; same file | reproducer | "Stopped" note | `stopped` listing |
| T17 | S9 owned read: server closes, server stays open for 2 s, hidden page does not count, Stop ends the wait, server error wins over the abort; `nativeReplyProviderStreams.test.ts`, chat and Responses, modelled on its T54 | reproducer | No failure is raised | Owned stream fake |
| T18 | S6: no import; ledger write, then consume, then acknowledge; `S/tests/scheduleIntake.test.ts` | reproducer, demonstrated (import) | Pair is imported | `record`, `row` |
| T19 | Error-only body settles as failed, real replay, same file | reproducer, demonstrated | Held for ever | `openai-chat-stream` rule |
| T20 | Refused ledger write holds; second pass after a write reports once; same file | reproducer | Pair is imported | Seam answers |
| T21 | Ledger function: idempotent, keeps `reported`, newer slot, displaced `prior`, sealed; `S/tests/scheduleClaimPort.test.ts` | new behaviour, no pre-fix claim | Function absent | State file from the real writer |
| T22 | S6 last outcome: tie goes to `failed` only with equal `at`; `S/tests/nativeClaimPort.test.ts` | reproducer (tie), guard (other `at`, newer host slot) | Host `done` wins | `seedState`, host row |
| T23 | S7: Responses error before and after text; `S/tests/scheduledRunRequest.test.ts` | reproducer | Run counts as done with JSON | Real request code if the harness allows, else a rejecting stream (then a guard) |
| T24 | S8, new `src/lib/Playground/PlaygroundSubtitle.streamError.svelte.test.ts`, both modes | reproducer | Unhandled rejection, no alert | Stream that errors after text |

T4, T8 and T21 touch new interfaces: a missing-export failure does not count as a reproduction. Run through the queue in small groups; CI does the full run.

## Mutants to kill

| Id | Mutant | Killed by |
|---|---|---|
| M1 | `onServerError` only with `liveRunStream` | T1 |
| M2 | Responses error checked after the tool calls | T6 |
| M3 | Error JSON emitted as text | T5 |
| M4 | `event.response.error.message` not read | T7 |
| M5 | `error: null` in a typed event counts as an error | T7 |
| M6 | Responses failure raised before the queue is taken | T8 |
| M7 | Owned source cancelled at once | T17 |
| M8 | No 2 s limit | T17 |
| M9 | Hidden time counts | T17 |
| M10 | Abort error raised instead of the server error | T17 |
| M11 | Replay does not return `failed` (one per format) | T9 |
| M12 | Bootstrap drops `failed` | T11 |
| M13 | Broken record applied as complete | T12 |
| M14 | Note shown for a present message | T13 |
| M15 | Broken record of a gone chat consumed instead of parked | T14 |
| M16 | Claude replay without `raiseErrors` | T9 |
| M17 | Intake imports the half reply | T18 |
| M18 | Consume before the ledger write | T18 |
| M19 | "No text" check before the `failed` check | T19 |
| M20 | Refused write does not hold | T20 |
| M21 | Repeated write clears `reported` | T21 |
| M22 | Tie rule removed, or `at` not compared (two mutants) | T22 |
| M23 | Subtitle catch removed (per loop) | T24 |

## Risks and trade-offs

- **Failures become visible.** Some services send an error after a usable answer; those replies now fail with the text kept. This is what MC-16752 asks for.
- **Up to 2 s delay** before the error shows on Android when the server keeps the connection open. The text is visible meanwhile.
- **Responses loop rewrite.** Moving it out of `start` is the riskiest edit. T6, T8 and the existing Responses tests cover it.
- **Duplicated wait.** `claudeRounds.ts` has a private copy of the 2 s wait. Sharing it needs a file another session owns.
- Known limitations, not built: a crash can repeat a note or a report once; an older build that reads a corrected state file still shows the host's "done" as last outcome.

## Premises

| Premise | Status |
|---|---|
| Chat error rule; `readRound` gates on `liveRunStream`; error checked before tool calls | REOPENED (`O/chatStreamTransform.ts`, `O/requests.ts:1056`) |
| Responses replaces the text with JSON and runs a pending call | REOPENED and run (T5, T6) |
| Recovery treats a broken `done` record as finished | REOPENED and run (T9, T12, T15) |
| Intake imports it, and holds an error-only body for ever | REOPENED and run (T18, T19) |
| Incomplete apply sets `interrupted` and skips triggers and voice | REOPENED (`process/index.svelte.ts:832`) |
| Rust: `consume` refuses a parked record, only `done` parks, a cancelled stream ends `stopped` without a notice | REOPENED (`src-tauri/src/reply_store.rs`, `reply_notice.rs`) |
| No host operation turns `done` into `failed`; `at` is equal in outcome list and snapshot | REOPENED (`SchedClaims.kt`) |
| `attemptOnce` handles a rejected read; Node shares it | REOPENED (`S/scheduledRun.ts:1263`) |
| Real error shapes of the services | INHERITED FROM SIZING |
| Behaviour of a real Android device | INHERITED FROM SIZING; the tests use fakes and prove nothing native |

## Open items

No open product questions.

1. For the PR body: Gemini in-band errors are not covered. If wanted, that is a new ticket.
2. For the session that owns `request/request.ts` and `claudeRounds.ts`: the comment on `liveRunStream` that lists "a server error fails the stream" as an effect of the option becomes false, and the 2 s wait could be shared.
3. After this change the reader branch in `anthropicStreamRead.ts` that writes `Error:` has no production caller. It stays, because removing it changes the reader's interface used in `anthropic.ts`.
4. Artifacts: this file, and the scratch reproducers in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/streamerr/design-scratch/repro/`. They ran in a temporary source copy that is removed.
