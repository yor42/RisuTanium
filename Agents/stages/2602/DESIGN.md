STATUS: PLAN READY

# #2602, durable pause stage B3: the run goes on after the answer

Base: main ccac28944. Method: reading only. No test, build or server was run. `SC` = `src/ts/process/utility/schedules`.

## Summary

- The recorded change keeps the loop and approver it has today. When it ran, or when the person pressed Deny, the runner starts a **second, new loop** through the ordinary `produce` code, with the tested note after the schedule's message.
- The one-use approval lives only in the first loop. The second loop's approver can store a question but can never approve. That closes R2-1 case (b) and mutant M19b by construction.
- The stored entry gets one new member, `pause.run` (what the run did so far), and one new state, `continuing`. An entry that went on is written as `v: 2`, so today's main keeps it untouched and never acts on it.
- Two new server routes: `continue` (sent before the first model request) and `again` (the second or third question, same key).
- A continuation is never started twice. If the page dies in it, the next pass lands what is known and says the run was cut off.
- Reply and steps land in one record under the same key, with a new `needs` token.
- One PR, seven stages, server first. No file of another running ticket is edited.

## Requirements and scope

In scope:

1. After an allowed change ran, the run goes on and replies (MC-14701, MC-14708).
2. After Deny in time, the run goes on without the change and replies. The same file change tried again is refused without a question (MC-16911).
3. No answer in time ends the run as today, no reply (MC-16912). An approval that did not start by the deadline does not run (MC-16415). A Deny that the runner sees only after the deadline ends as today, without a continuation (derived from both).
4. At most three questions per run. Each has the full time limit and its own notification. After the third, a change that needs a yes is skipped and reported in the reply (MC-16913).
5. A further new file with a name of the model's own needs a yes, also with "Always". The question lists what the run already did (MC-16910).
6. The continued run counts against the day tokens, the tool rounds and the per-run change limit of the first part.
7. A change that was refused, failed or was stopped after approval ends the run as today (MC-16417).
8. A person can stop a run that is going on.
9. The three test gaps of `Agents/stages/2601/g2-r1.md` (improvements 2 to 4).

Out of scope: `.bin` (no change), the adapters' tool loops (MC-14701), resuming a frozen request, delegated sub-tasks that hold their own state, pausing for anything but a folder change, Tauri and Android native runs (they have no `pauses` seam).

No continuation, today's behaviour kept: an entry without `pause.run`; a request format outside the tested four; a server without the new capability.

## Approach and stages

### The mechanism in one paragraph

`stepWaiting` picks an entry as today. For `once` it claims, and `runResume` makes the recorded call with today's loop. If the outcome is `ran` and the entry may go on, the page sends `continue`; only a clear yes lets it send a model request. For a Deny it claims, which moves the entry straight to `continuing`. Then `continueRun` calls the shared `produce` with a `RunPart`. That ends in a reply, a failure, or a further question. A reply or failure lands through `finish`. A question goes through `again`.

### When a run may go on (all must hold)

- `pause.run` is present and valid;
- the format of the schedule's model is on the tested list;
- the server reports `scheduleContinue: 1`;
- `resumeCheck` is `ok` (same schedule, arm, assistant, conversation, stamp);
- the recorded change ended `ran`, or the answer is Deny and the time limit has not passed;
- the conversation has room (`fullReason` is null) and the day's tokens are not used up. If one of these two fails after the change ran, the entry lands with the reason and no request is sent.

Deny with `resumeCheck` `refused`: ends as today, `denied/user`. Deny with `later`, a busy conversation or a full outbox: untouched, tried again next pass, until the deadline.

### Stored shapes

**Entry, `pause.run`** (new, optional, checked member by member by the server, at most 16 KiB on its own; the group limit of 28 KiB is unchanged; the route limits of create and again grow by the same 16 KiB):

```
run: {
  asked: 1 | 2 | 3,          // number of this question
  rounds: n,                 // tool rounds used so far
  covers: n,                 // changes used of the per-run change limit
  done: [ {
    tool, url,               // 'internal:folder' or the fixed word 'service'
    target,                  // text for the note: path; a move = source only; a service = server name
    summary,                 // redactedStepSummary, for the steps and the question window
    args?,                   // SHA-256 of the canonical arguments, folder changes only
    outcome: 'done' | 'denied' | 'called',
    asked?: true,            // a person was asked about this one
    made?: true              // a new file was made
  } ]
}
```

A service row never holds the server's real URL or id. Nothing in `run` holds content, raw arguments, output, a token, a header, a client or a transport.

If `run` does not fit at the first question, the entry is stored without it and behaves as today. If it does not fit at a later question, that change is refused and reported.

`blob.readRule.usage`, `tools` and `external` hold the totals of all parts so far.

**Entry, top level**

- `v: 1` while the run is on its first question. States as today. `run` is an additive member.
- `v: 2` from the moment the run went on: state `continuing`, and every later `waiting`, `answered`, `resuming`.
- State `continuing` holds `answer` and `claim`.
- `first`: the number `question` had when the current question was first asked. Absent means 1. `question` still grows by one on every re-ask after a revoke.

**Landing record**

- A run that never went on: today's record, byte for byte.
- A run that went on, or has more than one question: `needs` holds `paused-call` **and** the new `paused-run`. `blob.calls` replaces `blob.call`: `[{ name, summary, outcome, reason?, then? }]`, one to three, in the order asked. The body is the reply, or empty. An empty body needs `then` on the last call, or a last call that is not `ran` and not `denied/user`.
- `then` (why there is no reply): `timeout`, `interrupted`, `cap-tokens`, `stopped`, `rounds`, `tool-errors`, `provider-error`, `request-failed`, `empty-reply`, `conversation-cap`, `not-delivered`; any other token of the pattern reads as the generic line.
- Same key as today (attempt 6), so a repeat is always answered `exists`.
- The 4,096 bytes kept free for `call` become 8,192 when `run` is present.

### Server routes

| Route | From | To | Notes |
|---|---|---|---|
| `POST …/claim` | `answered` once | `resuming` | as today |
| `POST …/claim` | `answered` deny, has `run`, not expired | `continuing`, `v: 2` | new; without `run` refused as today |
| `POST …/claim` repeat, same id | `resuming` (not expired), `continuing` | same | `exists` |
| `POST …/continue {claim}` | `resuming`, own claim | `continuing`, `v: 2` | no expiry check: the change has run |
| `POST …/again {claim, hours, pause}` | `continuing`, own claim | `waiting`, `question + 1`, `first = question`, new `expires`, no answer, no claim | refused unless `run.asked` is the stored one plus one and at most 3; repeat with equal `pause` answers `exists` in any later state |
| `POST …/finish {claim, header, body64?}` | any, claim must match as today | landed | a body only with `paused-run` and only from `continuing`; a last call `denied/user` still needs a stored deny; from `continuing` today's record without `paused-run` is taken too; route limit = the outbox's |

All runner-only, with the lease recheck, one synchronous turn, temp, fsync, rename, directory sync, as the others. `/api/caps` gets `scheduleContinue: 1` beside `schedulePause: 1`.

### The state table

"Unknown claim" = the page that made it is gone.

| # | On disk | Written by | What a stop right after it leaves | What the next pass does |
|---|---|---|---|---|
| 1 | v1 `waiting` | create, runner | the question | waits; at the deadline lands `denied/expired` |
| 2 | v1 or v2 `answered` once | answer, viewer | the answer | checks, then claims (row 4); past the deadline `denied/expired` |
| 3 | `answered` deny | answer, viewer | the answer | may go on: claims (row 6). Else lands `denied/user` as today |
| 4 | `resuming` | claim, runner | change maybe not made, maybe made | unknown claim: lands `error/interrupted`, never runs the change again (today) |
| 5 | file changed, entry still `resuming` | folder write | change made, not recorded | same as row 4: "may have changed. Check the file." |
| 6 | `continuing`, no request sent yet | `continue`, or claim of a Deny | change recorded as made (or denied) | unknown claim: lands the steps with `then: interrupted`. No request, no change |
| 7 | `continuing`, requests or further changes under way | nothing new on disk | further changes maybe made; Undo journal has them under the same run id | same as row 6; text says other files may have changed |
| 8 | v2 `waiting`, question 2 or 3 | `again`, runner | a complete question with `run`, usage, steps | waits like row 1; deadline lands all steps, last one `denied/expired`, no reply |
| 9 | `continuing`, reply complete in memory | nothing new on disk | reply text is lost | same as row 6 (an ordinary run also loses a reply it could not deliver) |
| 10 | outbox record and entry both on disk | `finish` | landed; entry is removed by any route (`landed`) | nothing; intake imports the record once by its ids |
| 11 | outbox record only | `finish` | landed | intake |
| 12 | conversation saved, record still in outbox | intake, attended page | turn ids already there | `importScheduledPair` answers `exists`; record consumed, usage not added again |
| 13 | restore generation moved | restore | entry `dropped` | never acted on; page shows today's notice and removes it |

Lost answers (page alive):

- Claim: the same id is sent again next pass (`openClaims`, today). For a Deny it then goes on.
- `continue`: three tries. Still unclear: **no request is sent**; the page lands today's `ran` record. The server takes it from `resuming` or `continuing`.
- `again`: three tries. Still unclear: the page does **nothing more**, sends no finish. The next pass finds row 8 (valid question) or row 6 with a claim that is no longer running.
- `finish`: kept in `pendingFinishes` with its body and tried by later passes (today).

A claim is "running" only inside the one `stepWaiting` that made it. Passes are serial, so a `continuing` entry met at the start of a step is never one that still runs. Its claim id is used only for the Deny repeat in `openClaims`.

### What the person sees at every end

| End | Conversation | Settings row while open |
|---|---|---|
| Allowed, change made, finished | schedule message, reply, step "Change made after you allowed it." | "Allowed. …", then "Answered. The run is continuing." |
| Allowed, change made, then failed, limit or stopped | same turn, no text, step plus one line that says why | same |
| Allowed, change made, page or server died in the continuation | step plus "The run was then cut off …" | same until the next pass |
| Allowed, change refused, failed or stopped | today's step text, no reply | today |
| Denied | reply, step "Not changed. You denied it." | "Denied. …", then "Answered. The run is continuing." |
| Denied, then failed | step plus the line that says why | same |
| No answer in time (any question) | all steps so far, last "Not changed. The time limit passed first.", no reply | today |
| Third question used, another change needs a yes | reply; the skipped change in today's report toast and row | none |
| Schedule edited, paused, deleted, or conversation unusable while waiting | today: `refused/schedule`, no reply | today |
| Conversation got new turns while waiting | fine: the run reads the turns of now, and the pair lands at the tail (MC-14709) | |
| Conversation busy | waits for a later pass; past the deadline "The time limit passed first." | today |
| Conversation full or at its token cap after the change | step plus the generic line (at import, a full conversation holds the record, as today) | |
| Entry of today's main, untested format, old server | today: the change only, no reply | today |
| Restore | today's notice | |

### The notes

User turn = schedule's message, blank line, note. Same place as tested.

- **Done (tested text):** `[Done earlier in this same task, before it waited for approval. Do not do it again:\n- <tool> <path>: done\nContinue with what is left of the task.]`
- **Denied (tested text):** `[Earlier in this same task, a change waited for approval and was not allowed. Do not try it again:\n- <tool> <path>: not allowed\nContinue with what is left of the task.]`

Different from what was tested, said plainly:

1. More than one line in a block. Same form, one line per change.
2. A run with done and denied changes: the two tested blocks, done first, one blank line between them.
3. Calls to an outside server get their own third block: `[Called earlier in this same task, before it waited for approval. The answers were not kept. Do not repeat a call that sent or changed something:\n- <tool> <server name>: called\nContinue with what is left of the task.]` The app cannot tell a reading call from a sending one (tool hints are dropped on listing). With the tested "Do not do it again", a task that reads mail and then writes a file could not read again after the question. A call that was sent and got no answer is listed too, since it may have worked.
4. A path or name is cut to one line: line breaks, control characters and `[` `]` become spaces, 120 code points (the limit of the step summary), so a file name cannot add a line to the note or end its block.

Folder reads and pure tools are not listed. Their output is not stored, so the model may read again.

### The gate

Three small additions to the unattended seam (`UnattendedRun`), all optional, all able only to refuse or to take a cover away:

- **`already(name, url, rels, args)`**, asked in `decideToolCall` for a folder change after the unattended gate, the floor and the deny rules, before the preview and any cover.
  - The change touches a path of a denied change (any of its paths, source or destination): refused, text "was not allowed earlier in this task". No question, no exception row (the step already shows it).
  - Same tool and same argument hash as a change made before the question: refused, text "was already done earlier in this task".
  - Both use the `folderRefusal` shape: audited, not counted as an error.
- **`onDone(name, url, args, result, outcome)`**, awaited in `callMCPTool` beside `noteExecutionRefusal`. A folder change with outcome `ran` becomes a `done` row. Service calls are noted by wrapping `services.call` in `unattendedRun.ts`, where `notSent` is known.
- **`authorityCeiling` request gains `change: { op, rels }`.** The continuation passes a ceiling that answers no for MC-16910. No cover means reason `no-row`, which goes to the approver, or is skipped and reported when three questions are used.

MC-16910 rule: a continued run, op `create`, the new file's name is not in the message, and some row of this run (first part, approved change or this part) has `made` with a name that is not in the message.
Name in the message: the leaf name with its extension, NFC, case ignored, not directly inside a longer ASCII word (so `report.md을` matches and `myreport.md` does not match `report.md`).

### Limits

- **Rounds:** the new loop starts with `rounds` of the stored entry.
- **Change limit:** two small functions in `folderTier.ts` read and seed the cover count.
- **Day tokens:** a new function `chargeScheduleDay(tokens)` in `scheduleClaimPort.ts` writes only `day` (rolls the day, adds) and answers the tokens left or `cap-tokens`. Called with 0 before the first request, then with each part's or attempt's tokens. A run is not counted a second time. It is reached through `NodePauseSeams`, so `ScheduleClaimPort` and the native port do not change. The ledger entry stays `failed: paused`; a later slot may own it.
- **Minutes and reply length:** the resumed change and its continuation share one run slot, one hold and one minutes timer. Each time the run goes on it gets the full minutes.
- **Retries:** as today: up to three attempts, none after a tool ran.

### Stop

Today Stop works only while the ledger holds the slot as `claimed`, so it cannot reach a continuation. The runner's hold already obeys a mark with the same id, slot and instant. Add an optional slot to `nodeMarkStop` / `markScheduleStop`: it writes the mark for that slot unless the ledger holds another slot of the schedule as `claimed`. `chargeScheduleDay` removes a matching mark at the end. The Settings row shows the existing Stop button while its state is `continuing`.

### Refactor bound in `scheduledRun.ts`

Only `produce` and its call in `runClaimed`. `produce` takes a `RunPart`: the user text; `note(n, tokens)` in place of `port.noteAttempt`; `deliver(text, …)` in place of the direct `deliverNode` call; `approver` factory; loop seed (rounds, covers, ceiling, already); prior usage, tools and external totals. An ordinary run passes the values it uses today. `runResume` gives back its outcome and keeps its run slot open when the run goes on. New `continueRun` holds the continuation's own ending: wait for `pauseWork`, restore wins, close services, build the landing, charge the day. `runClaimed`'s settle, `reportWithoutReply`, `deliverNode`, the Tauri path and `handleDue` do not change.

### Stages (one commit each)

| Stage | Content | Files |
|---|---|---|
| 1 Server | states, `v: 2`, `run` check, routes, finish body, token, capability | `schedulePauses.cjs`, `scheduleOutbox.cjs`, `server.cjs` |
| 2 Gate and loop | `already`, `onDone`, ceiling with the change, seeds, `done` collector | `toolLoop.ts`, `unattended.ts`, `toolAuthorize.ts`, `folderTier.ts`, `mcp.ts`, `unattendedRun.ts` |
| 3 Shapes | `run` build and read, landing with `calls`, note, format list, name rule, merging of `tools` and `external`, transport, `chargeScheduleDay` | `pausedCall.ts`, new `runContinuation.ts`, `schedTools.ts`, `schedExternal.ts`, `nodeRunnerTransport.ts`, `nodePauses.ts`, `scheduleClaimPort.ts` |
| 4 Refactor | `produce` with `RunPart`; no behaviour change, no test edited | `scheduledRun.ts` |
| 5 Continuation | `stepWaiting`, `runResume`, `continueRun`, `again`, crash landings | `scheduledRun.ts`, `scheduledRunBoot` wiring if needed |
| 6 Page | intake, rows, notification, question window, steps, Stop, schedule card, English strings | see Expected files |
| 7 Locales and gaps | seven locales (translator), the three g2-r1 tests | `src/lang/*`, tests |

A page without the capability behaves as today, so every commit is safe alone. The page starts to write `run` only in stage 5; intake and display (stage 6) are in the same PR and the same release.

## Expected files

Server: `server/node/schedulePauses.cjs`, `server/node/scheduleOutbox.cjs`, `server/node/server.cjs`.

Gate: `src/ts/process/request/toolLoop.ts`, `src/ts/process/mcp/unattended.ts`, `src/ts/process/mcp/toolAuthorize.ts`, `src/ts/process/mcp/mcp.ts`, `src/ts/process/mcp/folder/folderTier.ts`.

`SC`: `unattendedRun.ts`, `scheduledRun.ts`, `pausedCall.ts`, `runContinuation.ts` (new: note, format list, name rule), `schedTools.ts`, `schedExternal.ts`, `nodeRunnerTransport.ts`, `nodePauses.ts`, `scheduleClaimPort.ts`, `scheduleState.ts` and `scheduleStateNode.ts` (Stop mark), `runCommands.ts`, `scheduleIntake.ts`, `pauseWatch.ts`, `pausedQuestions.svelte.ts`, `pauseNotify.ts`, `pauseAnswer.ts`, `runCopy.ts`.

UI: `src/lib/Utility/PausedCallStep.svelte`, `src/lib/Setting/Pages/ScheduledRunsSection.svelte`, `src/lib/Utility/ScheduleRunCard.svelte` (shows `cardPauseNote`). Strings: `src/lang/en.ts` and seven locales.

Not edited: scheduledRequestRest.ts, utilityConversation.svelte.ts, anthropic.ts, request.ts, openAI/requests.ts, pageCanNotify.ts, scheduleToolReport.ts, runServerTools.ts. The format is read from `requestTargetIdentity` (`requestTarget.ts`), unchanged.

Size (inferred): 750 to 1,100 application lines, 1,300 to 1,900 test lines.

## English strings

New keys under `scheduledRuns` unless noted.

| Key | Text | True when |
|---|---|---|
| `cardPauseNote` (changed) | "The run stops when a file change needs your approval, up to 3 times. After you answer, it continues and replies. Other steps that aren't allowed are skipped and reported." | the chosen model's format is on the tested list |
| `cardPauseNoteNoReply` | today's text: "The run stops at the first file change that needs your approval and gives no reply. If you allow it, only that change is made. Other steps that aren't allowed are skipped and reported." | any other format |
| `pauseContinuing` | "Answered. The run is continuing." | state `continuing` |
| `pauseThenRounds` | "The run then stopped without a reply: it used all its tool rounds." | `then: rounds` |
| `pauseThenToolErrors` | "The run then stopped without a reply: its tool calls kept failing." | `then: tool-errors` |
| `pauseThenDayLimit` | "The run then stopped without a reply: the daily token limit was reached." | `then: cap-tokens` |
| `pauseThenTimeout` | "The run then stopped without a reply: it reached its time per run." | `then: timeout`; "Time per run" is the Settings label |
| `pauseThenStopped` | "The run was then stopped, so there is no reply." | `then: stopped` (Stop button or the main switch) |
| `pauseThenInterrupted` | "The run was then cut off, so there is no reply. It may have changed other files." | `then: interrupted` |
| `pauseThenEnded` | "The run then ended without a reply." | every other `then` |
| `pauseBefore(list)` | "Already done in this run: {list}" | question with earlier rows |
| `pauseBeforeNew(name)` | "{name} (new)" | `made` |
| `pauseBeforeChanged(name)` | "{name} (changed)" | write or edit of an existing file |
| `pauseBeforeMoved(name)` | "{name} (moved)" | move; name is `from -> to` |
| `pauseBeforeDenied(name)` | "{name} (not allowed)" | denied row |
| `pauseBeforeCalled(server, count)` | "{server} (1 call)" / "{server} ({count} calls)" | service rows, grouped by server |
| `pauseBeforeMore(count)` | "{count} more" | over 10 items |

Unchanged and still true: `pauseAllowed` (before the change is made), `pauseDenied` (the change is not made), `pauseStepRan`, `pauseStepDenied`, `pauseStepUnavailable`, `lastPaused`. The sizing packet's fact 12 lists `pauseStepUnavailable` as becoming false. It does not: a change that could not be made still ends the run (MC-16417), so "Run the task again" stays right.

## Invariants and compatibility

1. A recorded change is dispatched at most once. A continuation starts at most once per answer.
2. No model request of a continuation is sent before `continuing` is on disk.
3. After an unclear `again`, the page sends nothing for that entry in this pass.
4. The one-use approval reaches only the recorded call, in a loop that then ends.
5. The new seams can only refuse or remove a cover. The gate in `toolAuthorize.ts` stays the only place that decides.
6. Entry and record hold no content beyond what today's entry holds (`ask.args`, `ask.view`), and no token, header, client, transport or tool output.
7. Reply and steps land in one record; usage is added once.
8. Runs that never go on produce today's bytes.

| Reader | Data | Result |
|---|---|---|
| this build | today's entries (v1, no `run`), today's landing records | as today |
| today's main server | v1 with `run` | question works; change made or denied, lands without reply. `run` is kept on rewrites |
| today's main server | v2 entry | `unreadable`: kept byte for byte, takes one of the 8 places, never acted on. Works again after the update |
| today's main server | record with `paused-run` | `unreadable`: kept, counted. The slot's record is there after the update |
| old open tab, new server | record with `paused-run` | held as `needs`, not consumed |
| old runner tab, new server | v1 entries / `continuing` / v2 `waiting` | as today / ignored (unknown state) / can be answered; an allowed one makes the change, and its landing without `paused-run` is accepted with the last call only |
| new page, old server | no `scheduleContinue` | `run` is not sent, no continuation |
| 0.1.4, 0.1.5 | `onException: "pause"` | unchanged: "Skip it and report". The schedule item gets no new member |
| `.bin`, `.rtb` | nothing new; entries and records are not in them | unchanged. The turn's `steps` may hold up to 3 rows and a `then` member; `Step` keeps extras |

The entry format is v1 and stays readable from the first release on (MC-350). v2 is a superset, not a migration.

## Acceptance scenarios

- A1: Allow. The file is changed once, the reply comes, both land as one turn at the tail with the step above.
- A2: Deny. No change, the reply comes. The model tries the same file again: refused, no question.
- A3: A second and a third question: each has the full time and one notification. A fourth change is skipped and reported in the reply.
- A4: Nobody answers question 1 or question 2: ends, no reply, earlier steps shown.
- A5: "Always" on, the continuation writes a second file with a name of its own: asked, and the window lists the first. A file the message names: written without a question.
- A6: The page or server stops at any row of the state table: nothing is made twice, no reply is imported twice, and the person sees one honest line.
- A7: Entries and records of today's main behave as today, before and after the update and after a downgrade.
- A8: Continuation fails, reaches a limit or is stopped: the step says the change was made and why there is no reply.
- A9: Untested format: the change only, and the schedule card says so.
- A10: Day tokens, rounds and change limit go on from the first part.
- A11: Undo offers the changes of all parts of the run.

## Required tests

Pre-fix base for every reproducer: ccac28944. All are **DESIGNED, NOT DEMONSTRATED**. Class: R = regression reproducer (here: the behaviour the ticket asks for is missing on the base), G = compatibility guard (passes before and after), D = diagnostic. Rig = `nodeRunnerPauseRig.ts` (real `server.cjs`, real runner, folder behind the wire). A row that only calls new exports cannot count as a reproducer; it is marked N (new unit, no pre-fix claim).

| Id | Scenario | Class | Expected failure on the base | Fixture |
|---|---|---|---|---|
| T1 | A1: approve, one write, one more model request whose last user turn is message, blank line, tested done note (exact text), one record with body and step, imported once | R | no second request, empty content | rig |
| T2 | A2: deny, one request with the tested denied note, no write, reply lands | R | no request, no reply | rig |
| T3 | A2: after a deny the model writes, edits and moves the same file: refused, no question, no exception row; another file is judged as usual | R | no request | rig |
| T4 | R2-1 (b): the continuation calls the same tool with other arguments, and with equal arguments: neither runs on the old approval; the first becomes question 2, the second is refused as already done | R | no request | rig |
| T5 | M19b: the recorded call never reaches the approver (file changed): refused, run ends, no request, no later approval | G | passes before and after | rig |
| T6 | A3: three questions, `expires` full each time, `question`/`first`, `run.asked`; the fourth change skipped, reported in the reply record | R | no second question | rig |
| T7 | A4: question 2 expires: two steps, last `denied/expired`, empty body, usage of all parts | R | no second question | rig |
| T8 | A5: "Always" with a self-named second file: asked. Named in the message: written. First parts under "Always": two self-named files, no question | R (first two), G (third) | no continuation | rig |
| T9 | Name rule: case, NFC, Korean particle, ASCII word edge, path in message, no extension | N | | table |
| T10 | Crash rows 2, 3, 4, 6, 7, 8, 9: new runner over the same files each time; count of writes, requests and records | R for 6 to 9, G for 2 to 4 | state unknown to the base | rig, runner replaced |
| T11 | Crash rows 10 to 12: record and entry both present; intake cut after the save | G for today's form, R for the new form | record unreadable | rig |
| T12 | `continue` with three lost answers, stored and not stored: no request, `ran` record lands | R | route missing gives 404, no land of this kind | rig hook |
| T13 | `again` with three lost answers, stored: question stays and can be answered; not stored: next pass lands cut off; no finish sent in that pass | R | no second question | rig hook |
| T14 | Claim answer lost for a Deny: same id again, one request | R | no claim for a deny | rig hook |
| T15 | Restore, main switch off, Stop, minutes limit during the continuation and during `again` | R | no continuation | rig |
| T16 | Failures: provider error after 3 tries, rounds, tool errors, empty reply, day tokens before and during, conversation cap: step `ran`, right `then`, no text | R | no `then` | rig |
| T17 | Limits: rounds and covers go on from the stored counts; day tokens rise once by the continuation's use, runs do not | R | no continuation | rig, state file read |
| T18 | Finish kept over passes with its body until the outbox has room; one record | R | body refused | rig |
| T19 | Server: every transition of the route table and its refusals (wrong claim, wrong state, `asked` 4, oversize `run`, unknown member in `run`, body from `resuming`, viewer calls a runner route) | R | routes missing | real `server.cjs` |
| T20 | Entry files and landing records written by ccac28944, in all three states, once and deny: same results and same record bytes as the base | G | | files made by running the base's own producer once, checked in with that commit named |
| T21 | A 0.1.5-style schedule item and the card: "pause" item bytes unchanged | G | | item from the real store code |
| T22 | Entry and record bytes hold no marked content outside `ask`, no token, header or tool output, with a service in the run | R | no `run` | rig, `MARK` text |
| T23 | Fresh services: the continuation opens servers anew and asks for a token again; a pick revoked meanwhile is not offered | R | no continuation | `runServicesRig` |
| T24 | Exact note texts: one done, denied, several, both, service block, move = source only, a name with line break and brackets | N | | text compare with the strings in `p0.mjs` |
| T25 | Format list over **every** `LLMFormat` value and `reverse_proxy`/custom models | N | | the real enum |
| T26 | Record with `paused-run`: text and up to 3 steps imported, usage once; bad `calls`, or empty text without a reason, held `parse` | R | held as `needs` | record built by the real builder |
| T27 | Today's record rules unchanged: `paused-call` with text is still held | G | | |
| T28 | One notification per new question, none for a re-ask after a revoke; closing question 1's window does not hide question 2 | R (first part) | remembered by key only | jsdom, as `pauseWatch.test.ts` |
| T29 | Window: earlier work listed, 10 plus "more"; `pauseAskAgain` only for a re-ask of the same question | R | shown for every `question > 1` | `pauseAnswer.test.ts` |
| T30 | Steps and `then` lines; every reason has a line; Settings row for `continuing`; Stop writes the mark for that slot and not over another claimed slot | R | | component tests |
| T31 | Card note follows the model's format | R | one text for all | component test |
| T32 | Merged `tools` and `external` totals over three parts fit the header | N | | real builders |
| T33 | Undo lists the changes of both parts | R | no second part | rig |
| T34 | `RunPart` refactor: all existing runner tests pass unedited | G | | existing files |
| T35 | g2-r1 gap 2: the ticket probe of `bootNodeRunner` shows a hold | G | | `nodeRunnerBoot.test.ts` |
| T36 | g2-r1 gap 3: "Always" while the question number moved: nothing sent, window shown again | G | | `pauseAnswer.test.ts` |
| T37 | g2-r1 gap 4: a dropped entry reads as gone | G | | `pausedCall.test.ts` |
| T38 | localeParity | G | | |
| T39 | Downgrade: the base's `schedulePauses.cjs` and `scheduleOutbox.cjs`, taken from git into a temp folder, over v2 entries and new records: files unchanged after list, claim, finish, answer | D | | one run, result in the PR |

## Mutants to kill

| Id | Break | Must fail |
|---|---|---|
| M1 (M19b) | the continuation reuses the resume loop or its approver | T4 |
| M2 | first request sent before `continue` is confirmed | T12 |
| M3 | `continuing` with an unknown claim is run again | T10 |
| M4 | page sends finish after an unclear `again` | T13 |
| M5 | goes on after an outcome other than `ran` | T5 |
| M6 | goes on after an expired Deny or an expired question | T7, T10 |
| M7 | `asked` limit 4, or not checked on the server | T6, T19 |
| M8 | `again` keeps the old `expires` | T6 |
| M9 | denied paths not checked, or only the first path of a move | T3 |
| M10 | `already` for equal arguments removed | T4 |
| M11 | ceiling ignores `made` rows of the first part, or of the approved change | T8 |
| M12 | ceiling also applied to first parts | T8 (third case) |
| M13 | rounds, covers or day tokens start at zero | T17 |
| M14 | note put in its own turn or before the message; "done" text used for a denied change | T1, T2 |
| M15 | an entry that went on written as `v: 1` | T19 |
| M16 | `paused-run` left out of `needs` | T26 |
| M17 | usage of the first part dropped or added twice | T7, T26 |
| M18 | body accepted from `resuming` or without the token | T19 |
| M19 | `run` stores raw arguments or the server's URL | T22 |
| M20 | services of the first part reused | T23 |
| M21 | notification remembered by key only | T28 |
| M22 | format list lets another format through | T25 |
| M23 | line-break cleaning removed from the note | T24 |
| M24 | Stop mark written over another claimed slot | T30 |
| M25 | pause seam built with a new ticket map at boot | T35 |

## Risks and trade-offs

- **The model starts again from the saved turns** (MC-14701). It has lost what it read, so it reads again. That costs tokens and is the ruled trade-off.
- **Notes with several lines, both kinds, or outside calls were not tested live.** For folder changes, `already` catches exact repeats and denied paths. For outside servers only the note does: a sending call could be repeated. Blocking equal calls in code would also block reading calls the run needs.
- **Longest part:** `scheduledRun.ts`. The refactor is its own commit and must pass every existing test unedited.
- **A resumed run blocks due slots of other schedules** while it runs, like any run; at most one per pass.

Known limitations (one line each in the PR body):

- A reply that is complete but not yet taken by the server is lost if the page dies; the steps still land.
- Tokens of a continuation are not counted for the day if the page dies before the count is written; the same holds for an ordinary run.
- In a crash landing, changes the continuation made itself are not listed in the step; Undo has them.
- A change in flight while another call asks is not listed as done. The adapters run calls one after another, so this is not reached today.
- An exact repeat of an earlier change that the task really wants twice is refused.
- The conversation's own token cap does not see the first part's tokens until the reply is imported.
- After a downgrade, a v2 entry takes one of the 8 places until the update.
- The question window of an old open tab says "Something changed …" for question 2.

## Premises

| Premise | Status and source |
|---|---|
| Recorded call uses its own loop, ceiling false, no services, one `callTool` | REOPENED, `scheduledRun.ts` `runResume` |
| `produce` is tied to the ticket only by `noteAttempt` and by `deliverNode`'s verdict | REOPENED, `scheduledRun.ts` 1154–1450 |
| Order of `stepWaiting`; one claimed entry per pass; passes serial | REOPENED, `stepWaiting`, `resumeWaiting` |
| `validEntry` needs `v` 1 and a known state; else kept, counted, not acted on; rewrites spread the entry | REOPENED, `schedulePauses.cjs` |
| `finish` takes only an empty body and appends `body64: ''`; claim must match | REOPENED, same file |
| A kept finish is resent with the claim the listing shows, so a finish after a stored `again` would end the new question | REOPENED, `resumeWaiting` |
| Unknown `needs`: server unreadable and kept, page holds | REOPENED, `scheduleOutbox.cjs`, `scheduleIntake.ts` |
| `paused-call` with text is held `parse`; pair import is idempotent by turn ids; usage only when written | REOPENED, `scheduleIntake.ts`, `conversationStore.ts` |
| Extra step members such as `then` are kept when a turn is stored | REOPENED, `conversationModel.ts` `Step` and `cutStep` (spreads the step) |
| Ceiling is asked last in `folderTierEligible`; a no leaves `no-row`; only 4 reasons reach the approver | REOPENED, `folderTier.ts`, `toolAuthorize.ts`, `unattended.ts` |
| Cover count and rounds live on the loop state | REOPENED, `folderTier.ts` `covers`, `toolLoop.ts` |
| Audit and Undo id come from id, slot, slotAt | REOPENED, `unattendedRun.ts`, `schedTools.ts`. Sizing fact 14 holds |
| Tool hints of outside servers are dropped on listing | REOPENED, `serverToolText.ts` 70, `runServices.ts` |
| Adapters await tool calls one by one | REOPENED for the call sites (no `Promise.all` in the adapter files); loop bodies INFERRED |
| The hold obeys a Stop mark of its slot; the mark is written only for a claimed slot | REOPENED, `nodeRunnerPoll.ts`, `scheduleStateNode.ts` |
| Tested notes and formats | REOPENED, `p0.mjs`, `RESULTS.md` |
| Notification remembered by key | REOPENED, `pauseNotify.ts` |
| File overlap with other tickets | INHERITED FROM SIZING |
| The alert draws each member of `notes` on its own | REOPENED, `ToolApprovalPrompt.svelte` 152 |

Where SIZING.md is wrong or incomplete: fact 12 on `pauseStepUnavailable` (above); fact 6 is right about the ceiling's request, but the path is at hand in the caller's `binding`, so widening the request is enough; the "unknown member" of fact 2 is dropped only on create, so the capability must be checked before `run` is sent.

## Open items

For the Orchestrator to confirm; the plan goes ahead with the first reading of each.

1. **Reach of MC-16910.** Planned: only after the run went on past a question. The question put to the maintainer began "after you allow a file change, the scheduled run will go on", and MC-16913 says a task with many changes can choose "Always". Read literally, the ruling's text would also ask in a first part under "Always". If that is meant, only the ceiling's "continued run" condition goes, and M12 and T8's third case change.
2. **Vertex Gemini, Bedrock Claude, Mistral and NanoGPT** share code with a tested format but are other `LLMFormat` values. Planned: no continuation, by the brief's rule. Widening the list later is one line. Proposed `Kind: scope cut` if recorded.
3. **Outside-server block** in the note (difference 3 above) is new wording. Proposed as derived from MC-14708, no ruling.
4. **Stop for a continuing run** is included, because the plan must cover "was stopped" and a person can stop every other run.

Coordination: the translator needs the final English strings of stage 6 before stage 7.

## Maintainer questions

None that block. Item 1 can be asked as one question if the Orchestrator does not share the reading: "With 'Always' on and no question yet, should a run be asked before it makes a second file whose name your message does not hold?" Options: "No, only after a question (Recommended)" / "Yes, always".

## Artifacts

This file only. No scratch files, no repository change.
