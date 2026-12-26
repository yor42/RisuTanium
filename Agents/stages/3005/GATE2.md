[EDITORIAL]

# Gate 2, round 1: #3005 (PR #3033, commit 481ebd205)

## Summary

- No SUBSTANTIVE finding. I found no path in the source or in my probes where received text or a failure report is lost in ordinary use, a half reply is imported or looks finished, a record is consumed before its result is durable, or a tool runs for a failed reply.
- Two EDITORIAL findings: one false sentence in the PR body, and two comments that are no longer exact.
- Three of my six mutants survived. The code is right in all three places; only the tests do not cover them (non-blocking improvements).
- No Maintainer question, no new-risk hold. No earlier round, so no rebuttals.
- CI: the unit test shards and "Check, build and release check" were still pending when I looked.

## Findings

**F1. EDITORIAL, known-limitation class. The PR body says the opposite of the code about a deleted chat.**
- "Known limits" says: "A broken-off reply whose chat was deleted or is in the Trash is discarded with a note, while a finished one is parked."
- In the usual case, where the server closes the connection after its error, the record is `done`. `handleStream` in `nativeReply/reconcile.ts` then parks it, offers the text in the dialog and shows the note once. The rows "a chat that is gone parks it, offers the text..." and "a character in Trash parks it the same way" prove this; both passed in my run.
- Only a partial record is discarded with the note: the server kept the connection open and it was cut, or the connection broke. GATE1 F6 item 1 says it correctly.
- Suggested text: "If the server kept the connection open after its error, the reply of a deleted or trashed chat is discarded with a note. Otherwise its text is offered in the usual dialog."
- PR body only, no code change.

**F2. EDITORIAL, known-limitation class. Two comments are no longer exact.**
1. `S/scheduleState.ts`, comment on the state file: "no claim-port step creates it, because each needs the switch or an existing ledger entry". `recordHostFailureInStateFile` needs neither, so it would create the file if it were absent. That is practically unreachable, since a run needs a stored arm, and it does no harm. (Read, not executed.)
2. `wrapToolStream` and `wrapResponsesToolStream`: "An owned stream only stops emitting; its source is left to the owned read." During the wait after a server error, a cancel does end the source. My probe saw exactly one source cancel for chat and for Responses. The behaviour is right and matches the Claude model.

(`S/` is `src/ts/process/utility/schedules/`.)

## Non-blocking improvements (tests)

The code is correct in each case; a later edit could break it unnoticed.

| Surviving mutant | What would go wrong | Cost of a row |
|---|---|---|
| N3: `if(ended){ return }` removed from the flush of `responsesStreamTransform` | Usage is reported twice when the failing event is the last one and has no blank line after it (my probe: 2 instead of 1) | One small row |
| N8: `reader.cancel()` removed from the cancel of `wrapResponsesToolStream` | A cancel while an unowned stream is being read hangs, and its request goes on (my probe: "hung", 0 source cancels) | One small row |
| N6: `state.slot === host.slot` removed from the tie rule in `nativeClaimPort.ts` | Nothing realistic: `slotAt` and `at` must also match | Not worth a row |

The probes for N3 and N8 are ready to copy from `g2-scratch/probe-resp.txt`.

## What I checked

**Responses loop without an error.** Chunks, prefix, finish reason, retire before the follow-up, round charge, retries and the refused follow-up (alert, close) are as before. Wanted differences: cancel stops the second call, the follow-up and an unowned source; the round cap and an exception now wait until queued text was taken. Probes: a cancel during the follow-up settles and ends its source once; an unread failing stream can be cancelled; a follow-up that throws keeps the text and gives its own error.

**Main's `keptText` and `toolRan`.** Both act on `fail` results. A streaming result returns from `requestChatData` before the retry and fallback steps, so a stream that rejects later never sends the request again. `failedReplyStream` uses the same consumer branch and is unchanged. The Claude tool and batch tests pass on the merged code.

**`preventCancel` and the 2 s wait.** The text is delivered first, then the source is read to its end or cancelled, then the server error is raised. A stop, a consumer cancel, a transport error and the limit all end the wait, and nothing rejects from it. Unowned streams and follow-up rounds end at once. With `preventCancel`, an exception inside a transform would leave an owned source open; I found no input that does this, because the chat transform and `extractJSON` catch their own errors.

**Can a non-error fail a normal chat?** Only by `serverErrorMessage` or the three typed Responses events. `null`, empty values, `response.completed` with `error: null`, `response.incomplete` and unknown typed events do not. An error after a chat `[DONE]` is ignored.

**Consumers of the shared readers** (search over `src` and `server`):
- Survive a rejection: normal chat and Hybrid or Utility turns, summary step, Lua `LLMMain` and `axLLMMain`, trigger `v2RunLLM`, scheduled run, both subtitle loops (new catch). The usage wrapper passes the error on after the text.
- Do not ask for a stream or refuse one: emotion pick, extra prompt after a reply, translator, Hypa and Supa memory, image prompts, suggestions, `aiaccess`, image translation.

**Recovery.** `applied` and `present` hold the record until the save commits. A message the page already settled gets no second write and no note. A parked record without text is discarded because Rust refuses `consume` on it (`reply_store.rs`, read).

**Schedules.**
- Order: ledger write, consume, acknowledge. A refused write returns before any consume.
- Crash after the write: the same outcome is found in the entry or its `prior`, so nothing is written and the shown mark stays. Crash after the consume: the `done` row has no record and is acknowledged silently; the report is in the state file.
- Sealed, unreadable or damaged state: refused, file unchanged. Switch off: still written. Newer slot, or same slot with another state or time: report handed back, occurrence not held. Older claim: kept as interrupted `prior`.
- The report key includes the time, so a report handed back and also drained is shown once per page life.

**Comments and other PR claims.** The new `liveRunStream` comment matches `reportsServerAnswers` and the loop. #3001 has a comment that takes over the Gemini part. The remaining known limits match the code and GATE1 F6.

## Evidence

Snapshot: worktree at 481ebd205, clean before and after my runs. All runs went through the queue; none answered 75.

| Run | Result |
|---|---|
| 10 files of the merged area (recovery, replay, wiring, chat tools, parity, Claude tools and batch, intake, gate, subtitle), `area.log` | exit 0, 297 passed |
| `requests.responses` and `nativeReplyProviderStreams` with 6 probes added in memory, `N0P.log` | exit 0, 143 passed |
| N1: no cancelled check between two calls | killed by the "first of two calls" row |
| N2: chat pipe without `preventCancel` | killed by 4 T17 chat rows |
| N4: ledger ignores the same outcome in `prior` | killed by the "its prior" row |
| N3, N6, N8 | survived; N3 and N8 are killed by my probes (`N3P.log`, `N8P.log`) |

I read the workers' logs and mutant lists as claims. I did not rerun their base runs or their mutants.

## Not verified

- Android device, WebView, real provider. Native and Kotlin parts were read only in part or taken from Gate 1 (`at` equal in list and snapshot, the 8 days).
- `preventCancel` followed by a new reader ran only on Node streams.
- Full suite, `pnpm check` and build: left to CI.
- The services' error shapes (SIZING.md).

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/streamerr/g2-scratch/`: `mutants.mjs`, `cfg.mjs`, `run.sh`, `probe-resp.txt`, `probe-owned.txt`, `area.log`, `N*.log`, `applied-*`. No repository file was changed.

## Disposition (orchestrator, not part of the review)

- **F1:** the sentence in the PR text is corrected.
- **F2:** the comments in `scheduleState.ts`, `openAI/requests.ts` and `openAI/responses.ts` are corrected in 5afd522d2.
- **N3, N8:** one test row each in `requests.responses.test.ts`, same commit. Each row fails with its mutant and passes on the real code.
- **N6:** no row, as the review advises.
- A fresh reviewer checks these corrections; the result is in the PR text.
