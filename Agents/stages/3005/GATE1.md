[EDITORIAL]

# Gate 1, round 1: plan r1 of #3005

Reviewed: `Agents/stages/3005/PLAN.md` (identical to the copy in the temp folder) on ccac28944, plan and record files untracked. Read-only on the repository.

## Summary

- No SUBSTANTIVE finding. The order "ledger write, consume, acknowledge", the recovery table and the reader changes hold against the source.
- All 11 scratch reproducers fail on the base for the stated reason (re-run). With a rough prototype of the reader and replay changes, the 7 reader and replay ones pass. The 4 intake and reconcile ones were not prototyped.
- Six EDITORIAL findings: statements or test labels in the plan that are wrong or incomplete. Carry them in the implementation checklist; no new plan round is needed.
- No open Maintainer question, no new-risk hold.

## Findings

**F1. EDITORIAL, T8 is mislabelled.** It is called a guard for "queued text arrives before the failure". On the base the Responses stream never fails, so that row cannot pass there. Label it a reproducer. The cancel half is right: on the base, a cancel during call 1 of 2 still ran call 2 and sent the follow-up (tools 2, requests 2); with one call the follow-up was still sent (tools 1, requests 2).

**F2. EDITORIAL, T23 cannot be what the table says.** `scheduledRunRequest.test.ts` replaces `request/request` with a mock, so the real Responses reader is not reachable there. The fallback (a rejecting stream) already exists in that file: "a stream that breaks before any text is retried; one that breaks after text is not". S7 is proven by T1 and T5 (the stream rejects) plus that existing row. Drop T23 and cite the row, or build a small test over the real request code with one chat and one Responses case. Do not report the fallback as a reproducer.

**F3. EDITORIAL, the usage premise in section D is too broad.** "As for every failed background run" is true for runs the Android host did: `offerReports` adds no usage. It is not true for the open-app path: `usageSink` in `attemptOnce` calls `addUsageTo` for every settled attempt, failed ones included. What an Android run that broke off should do: keep the plan (add nothing). The successful import is protected against a second count by the turn id (`exists`); a failed run writes no turn, so a crash before the consume would count the same tokens again. Say this in the plan and add one PR line: the conversation's token total misses the tokens of an Android run that broke off.

**F4. EDITORIAL, "Today it says unreadable at every launch" (section C, T15) is not today's behaviour for real records.** On the base an error-only Responses or Claude record has the JSON or `Error:...` as text, so it is parked and shown in the dialog. An error-only chat record has no text and is never parked. The "unreadable" state appears only once the readers change. The planned handling (note once, `discard`) is right, and Rust does refuse `consume` on a parked record.

**F5. EDITORIAL, comments that become false outside the file list.** The header of `applyRecoveredStreamReply` in `process/index.svelte.ts` says `complete` means a whole body and that a prefix is a partial. After the change a whole body with an error is passed as `complete: false`. Add the file (comment only). `RecoveredStreamInput` in `reconcile.ts` has the same wording and is already in the list.

**F6. EDITORIAL, the known limitations are incomplete.** All are rare, lose no saved chat data and need no code. Add them to the PR body:
1. A partial record (the server kept the connection open) of a chat that is gone or in Trash is discarded with the note, while a finished one is parked (MC-3560 P3, GRILL Q1).
2. Three or more broken-off runs of one schedule between two openings of the app: the oldest unshown report is pushed out of `prior`. During the boot pass a listener may not be attached yet, and that report is then lost. MC-13934 D2 accepts best effort.
3. The host drops acknowledged rows 8 days after their outcome (`SCHED_REPORTED_KEEP_MS`); the state-file entry stays. A schedule that broke off once, succeeded later and was then paused for more than 8 days shows the older failure as its last outcome, with its date. Active schedules are not affected, because the longest repeat is weekly.

## Answers to the brief's challenges

**Usage.** See F3.

**Drain mode and the 2 s limit.** Needed for an owned Android read. Ending the pipe cancels the native request at once, the record ends `stopped`, and the done notice that MC-3557 keeps does not post. #2998 has the same reason for Claude. Cases checked:
- Server closes: the record ends as the server ends it, then the failure is raised.
- Server stays open: cancelled after 2 s, `stopped`, bytes kept. A restart then takes the partial row of section C, which gives "Reply failed" and no note when the message is settled.
- Page hidden: time does not count. The native request goes on, and the reply stays unsettled until the server closes or the page is visible.
- Probe: with an abort signal on the pipe, the text sent before the error was delivered first, then the read rejected with `AbortError`. So A4 (raise the server error instead) is required, and M10 covers it.
- The replay does not need the drain mode, see Simpler path.

**Responses loop out of `start`.** For a reply without an error I found two changes, both wanted: a cancel now stops tools, the follow-up and an unowned source, and an exception inside the loop no longer drops queued text. Chunks, prefixes, the retire step and the refused follow-up can stay as they are. `appendResponsesToolOutputs` runs all calls in one function, so it needs the cancelled state between calls; T8 must cancel during the first of two calls to prove it.

**Can a non-error now fail a normal chat?** No documented shape found. `null`, `''`, `{}`, `false`, numbers, arrays and an empty message beside `choices` are not errors in `serverErrorMessage`. The typed rule for Responses leaves `response.completed` with `error: null` and `response.incomplete` alone. An error after a usable answer fails the reply with its text kept, as MC-16752 asks.

**Ledger write and tie rule.**
- Crash steps: all four rows of the table hold against `handle`, `offerReports` and `drainStoredReports`. A `done` row without a record is acknowledged silently, and the report key includes `at`, so it is shown once per page life.
- `requestReportDrain` inside a pass only marks the intake for a rerun (`void runIntake('report')`), so there is no deadlock, and it runs only after a real write, so there is no loop. During boot the ids wait until the drain is registered.
- Schedules switch: the new function must not reuse the switch check of `recordOutcome`.
- Later run of the same schedule: the host row has the greater `slotAt` and wins.
- `at` is the same stored value in the host's outcome list and snapshot; an acknowledgement does not change it.
- The run list reads the port's snapshot (`withHostView`), so `newerEntry` is the only place to change.
- Older build: reads the entry, shows the host's `done`. No loss.

**Recovery.** `present` and `applied` both hold the record until the save commits, so nothing is consumed early. The live page deletes `interrupted` before it marks the save, so a settled failed reply is never applied again.

**Callers.** The list in section E is complete for the files that read a `streaming` result. The two subtitle loops are the only ones without a catch.

**Existing tests that change.** With the prototype, the failures caused by the change were exactly those the plan names: T23 in `openAIToolStream`, A3, A4 and T10 in `streamReplayProviders`, T22 and the Responses error row in `streamReplayParity`, and "emits useful text" in `requests.responses`.

## Non-blocking improvements (advisory)

1. Claude replay: take `failed` from the answer of `feed`, not from `reader.error()`. An `error` event without an `error` member raises with an undefined message.
2. T21: add one row with the schedules switch off. The plan states the rule, but no test or mutant covers it.
3. Say what the ledger function does when the stored entry has the same `slotAt` but another state or time: deliver best effort, as for a newer slot, and do not hold.
4. T15 and T16 have no mutant. Two cheap ones: `consume` instead of `discard`, and the old "Stopped" note for a partial with an error.

## Simpler path

- **Reader:** the drain mode can be avoided in both transforms. Keep one ending (`terminate`). The replay ignores the pipe's rejection, because a real transform error still reaches its reader. The owned first round pipes with `preventCancel: true` and then reads the rest of the body for at most 2 s, as `awaitSourceEnd` does for Claude. Probe: the text and the end arrived, the source was not cancelled, and its later end was seen. This removes one mode from two transforms and T4. Optional.
- **Intake:** without a Kotlin change, the state-file entry plus the tie rule is the smallest way to a true last-outcome line. Delivering the report directly, as for `failed` rows, would be shorter but would leave "done" on the list. A host operation that corrects the row would give one authority; not worth a native change here.

## Evidence

- Executed on a scratch copy of the worktree's `src` at ccac28944 with the shared `node_modules`, through the queue:
  - the designer's reproducers on the base: 11 failed, 1 passed (the producer check), `base-repro.log`;
  - rough prototype (`proto.py`, `proto2.py`; no 2 s wait, no loop rewrite, no recovery or intake change) over the reader, replay, request and schedule test files that use the changed code: `p1.log` 14 failed and 448 passed, `p2.log` 11 failed and 412 passed.
- Of those 25 failures, 7 are the tests named above. 13 come from files missing in the copy (`src-tauri/tests/fixtures` 3, `server/node` 10). 5 more in `streamReplayParity` come from a shared variable in my prototype, which carried the error of one test into the next ones.
- Probes: `drain.mjs`, `prevent.mjs`, `cancelprobe.test.ts` (the loop itself was unchanged).
- Read, not executed: Rust (`reply_store.rs`, `reply_notice.rs`), Kotlin (`SchedClaims.kt`), the 2 s wait on a real device. No native behaviour is proven by this review.
- Not run: the full suite and `pnpm check` (common rules), the plan's mutants (no implementation yet).
- Not checked: the services' error shapes, taken from SIZING.md.

## Artifacts

In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/streamerr/g1-scratch/`: `base-repro.log`, `p1.log`, `p2.log`, `proto.py`, `proto2.py`, `drain.mjs`, `prevent.mjs`, `cancelprobe.test.ts`. The source copy was deleted after its `node_modules` link was removed; the shared install is intact.
