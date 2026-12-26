# #2602 (durable pause, stage B3): sizing packet

Base: main ccac28944 (B2, #2601, merged). Method: reading. READ = opened at this commit; INFERRED = reasoned.
SC = `src/ts/process/utility/schedules`. Tier 2, critical: stored pause records, commit order, approval gate.

## What must exist after this stage

After an allowed change is made, the scheduled run goes on and replies. The model gets the note the live check tested. Nothing is lost or done twice, wherever the server or the page stops.

Settled: MC-14701, 14702, 14704 to 14709, 14821, 16414 to 16417, 16419, 16780 to 16787, and the new MC-16910 to MC-16913 (`Agents/mc/pauseb3.md`):
- 16910: if the run already made a new file whose name the schedule's message does not hold, a further new file that the message does not name needs a yes, also with "Always". The question lists what the run already did.
- 16911: after Deny the run goes on without the change and replies; the same file change tried again is refused without a question.
- 16912: no answer in time ends the run as today, no reply.
- 16913: at most three questions for one run, each with the full time limit and its own notification; then "skip and report".

## Load-bearing facts

1. Today (READ, `scheduledRun.ts`): `resumeWaiting` runs before the due slots, `stepWaiting` picks one step per entry, `runResume` claims, calls `callTool` once with a loop that has `authorityCeiling: () => false`, no services and `tokensLeft: null`, then delivers `landingHeader` through `finish`. No model request. `produce` holds the request, retries, usage and delivery of an ordinary run, tied to a ledger ticket (`noteAttempt`, `settle`).
2. Server (READ, `schedulePauses.cjs`): states `waiting`, `answered`, `resuming`. `readPause` rebuilds listed members only, so an unknown member of a create (for example `done`) is dropped by today's server. Rewrites keep unknown members. `validEntry` makes an unknown state `unreadable`: kept, counted in the cap of 8, never acted on. `finish` takes only an empty body (`bodyBytes` 0, `body64: ''`) with `needs` holding `paused-call`.
3. Intake (READ, `scheduleIntake.ts`): a record with `paused-call` must have empty text and a readable `call`, else it is held as `parse` (kept, never consumed). A reply with text and a step is therefore a new record form. Older page and older server: say what each does with it.
4. Ledger (READ): the paused run settled `failed: paused`. A settled slot cannot be claimed again (`lookSlot`: `slotAt <= entry.slotAt` is `resolved`), and a later slot of the same schedule may already own the single ledger entry of that schedule (MC-14706). Day runs and tokens are counted only by `claim`, `noteAttempt` and `settle`. DESIGN 2600 section 13 asks for a ledger form for a resumed claim.
5. Limits: `maxRounds` is unset, so 25 rounds; `caps.minutes`, `caps.replyTokens`, day tokens via `tokensLeft`; the change limit is counted per loop state (`covers` WeakMap in `folderTier.ts`), so a new loop starts at zero. The staging brief wants the continued run to count against the same day and round limits as the first part; the entry stores none of the used amounts today except usage inside `blob.readRule.usage`.
6. Gate (READ, `unattended.ts`): only the reasons `no-row`, `change-limit`, `no-undo-copy`, `runnable-name` can be put to the approver. A change covered by the saved setting never reaches the approver; `authorityCeiling` can take a cover away per call but sees only `{cap, url, ws}`, not the path. MC-16910 needs the path and whether the file is new (`call.pre === 'absent'`).
7. What a run did (READ): `ToolsReport.ran` counts every dispatched call, reads included. Nothing records which changes were made. `onStep` gives name, redacted path and outcome; `redacted` is empty for third-party tools.
8. Request (READ): on Node `promptMessages(copy, saved, item.text)` puts the schedule's message last, as a user turn. The note of the live check stood in that same user turn after a blank line.
9. The tested note, exactly (`p0/p0.mjs`): `[Done earlier in this same task, before it waited for approval. Do not do it again:\n- <tool> <path>: done\nContinue with what is left of the task.]`; for a move the path was the source only. After a deny: `[Earlier in this same task, a change waited for approval and was not allowed. Do not try it again:\n- <tool> <path>: not allowed\nContinue with what is left of the task.]`. A run with both kinds was not tested.
10. Formats the check covered (one model each): Anthropic, Gemini, OpenAI Chat, OpenAI Responses. Tool rounds exist only in `anthropic.ts`, `claudeRounds.ts`, `google.ts`, `openAI/requests.ts`, `openAI/responses.ts`. A request format outside the four gets no continuation. The mapping from the app's formats and flags to these four needs an explicit list and a test.
11. Notification (READ, `pauseNotify.ts`): remembered by key alone, so a second question of one run would post nothing. MC-16913 wants one for each. B2's "asked again after a revoke" posts none and stays so.
12. Copy that becomes false: `cardPauseNote`, `pauseStepUnavailable` ("Run the task again") and perhaps `pauseAllowed`, `pauseDenied` in `src/lang/en.ts`. All 8 languages in this PR.
13. An entry written by today's main has no list of done changes. INFERRED simplest rule: such an entry behaves exactly as today (the change is made, no continuation), which is also what its card said.
14. Undo and `schedRunId` are derived from id, slot and slotAt, so changes of the continuation share the run id of the first part (INFERRED; check the change limit and Undo against it).
15. Shared files: #3021+#3022 change `scheduledRequestRest.ts`, `utilityConversation.svelte.ts`, `anthropic.ts`, `request.ts`; #3005 `openAI/requests.ts`; #2623 `server/node` stdio and `runServerTools.ts`; the notices batch `pageCanNotify.ts`, `scheduleToolReport.ts`. Prefer a plan that edits none of them.

## Open for the designer

- The stored forms and one table of every step's on-disk state: answered, claimed, call made and recorded, continuation begun, second question, landing. For each: what a stop there leaves and what the next pass does. A continuation that may have changed something is never started twice.
- `replayOf` in `callTool` (MC-14701, DESIGN 2323 section C): one refusal per done side-effecting call with equal tool, server and arguments. How it combines with MC-16910 and with "refused without asking" of MC-16911.
- What the person sees when the change was made but the continuation fails, hits a limit, is stopped, or meets a changed or busy conversation.
- Stop, "running" display and day counting of a continuation.
- How R2-1 case (b) and mutant M19b (the one-use approval must not serve a later call of the same run) are tested.
- The three small test gaps of `Agents/stages/2601/g2-r1.md`, improvements 2 to 4.

## Size estimate (INFERRED)

700 to 1,100 application lines, 1,200 to 1,800 test lines, 5 to 10 strings in 8 locale files. One PR; commits per stage, server first.

## Contracts touched

Stored pause records and landing records (format, commit order), the approval gate (cover removal, one-use approval), the schedule ledger's day counting.
