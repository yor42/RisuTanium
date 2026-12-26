STATUS: PLAN READY

# #2602, durable pause stage B3: the run goes on after the answer (plan r2)

Base: main ccac28944. Method: reading only. No test, build or server was run. `SC` = `src/ts/process/utility/schedules`. "0.1.6" = the next release, which probably ships today's main (stages B1 and B2) before this PR.

## Changed since r1

- Entries stay `v: 1`. `continuing` is only a new state. The v2 rows and mutant M15 are gone.
- The landing record keeps `blob.call` and adds an optional `blob.earlier`. The token `paused-run` stays.
- Members renamed before anything is stored: `rows`, `ran`, `byAnswer`, `path`/`to`, `firstQuestion`, `noReply`. A row has no `url` and no `kind`: a service row has `server`, a folder row has `path`.
- Every reader is tolerant about `run`. Only a write is checked strictly.
- 0.1.6 is a named reader and writer in the compatibility table.
- A Deny whose claim answer was lost is no longer repeated. A `continuing` entry met at the start of a step always lands as cut off. One rule, no exception.
- The server's listing leaves `run` out. The gate's `already` check moved behind the preview, so it reads the path, the operation and the arguments from one place.
- **Error in r1 corrected:** the format was to be read from `requestTargetIdentity`. That is wrong for a preset with its own connection. It is now read from `scheduleRunModel`, which the arm hash uses.
- An allowed change that was made always lands with a reason when no reply follows, also when `continue` got no clear answer. r1 landed today's record there, so the person saw no reason.
- New: the failure notice (MC-16916), "run again since" (MC-16917), the reason on the card (MC-16915), own words for "Always" in the scheduled window.
- Stop writes its mark only after a fresh read says the run is still going on. r1's check for another claimed slot is gone.
- 14 small stages instead of 7.

## Summary

- The recorded change keeps the loop and approver it has today. When it ran, or when the person pressed Deny, the runner starts a **second, new loop** through the ordinary `produce` code, with the tested note after the schedule's message.
- The one-use approval lives only in the first loop. The second loop's approver can store a question but never approve. That closes R2-1 case (b) and mutant M19b by construction.
- The entry gets one optional member, `pause.run` (what the run did so far), and one new state, `continuing`.
- Two new server routes: `continue` (sent before the first model request) and `again` (the second or third question, same key).
- A continuation is never started twice. If the page dies in it, the next pass lands what is known and says the run was cut off.
- Reply and steps land in one record under the same key.
- One PR, 14 commits, server first. No file of another running ticket is edited.

## Requirements and scope

In scope:

1. After an allowed change ran, the run goes on and replies (MC-14701, MC-14708).
2. After Deny in time, the run goes on without the change and replies. A change that touches the denied file is refused without a question, for a denied move both names (MC-16911 and the derived line in `Agents/mc/pauseb3.md`).
3. No answer in time ends the run, no reply (MC-16912). An approval that did not start by the deadline does not run (MC-16415).
4. At most three questions per run. Each has the full time limit and its own notification. After the third, a change that needs a yes is skipped and reported (MC-16913).
5. Once the run went on after an answer: a further new file with a name of the model's own needs a yes, also with "Always". The question lists what the run already did (MC-16910 and its derived line).
6. The run may call an outside server again. Its note names the server and warns (MC-16914). No block in code, no live check.
7. The card says why another model type gives no reply (MC-16915).
8. A run that goes on and ends without a reply shows the usual failure notice in the app. The Settings line stays (MC-16916).
9. The answer window says "This schedule has run again since." when it has (MC-16917).
10. A run that goes on can be stopped with Stop (MC-16918).
11. The continued run counts against the day tokens, the tool rounds and the per-run change limit of the first part.
12. A change that was refused, failed or was stopped after approval ends the run as today (MC-16417).
13. Three untrue strings get new words (GRILL.md). The three test gaps of `Agents/stages/2601/g2-r1.md` (improvements 2 to 4) are closed.

Out of scope: `.bin` (no change), the adapters' tool loops (MC-14701), resuming a frozen request, delegated sub-tasks that hold their own state, pausing for anything but a folder change, Tauri and Android native runs (they have no `pauses` seam).

No continuation, today's behavior kept: an entry without a usable `pause.run`; a request format outside the tested four; a server without the new capability.

## Approach

### The mechanism in one paragraph

`stepWaiting` picks an entry as today. For `once` it claims, and `runResume` makes the recorded call with today's loop. If the outcome is `ran` and the entry may go on, the page sends `continue`; only a clear yes lets it send a model request. For a Deny the claim itself moves the entry to `continuing`. Then `continueRun` calls the shared `produce` with a `RunPart`. That ends in a reply, a failure, or a further question. A reply or failure lands through `finish`. A question goes through `again`.

Why `continue` exists: without it nothing would be lost or done twice either, because a `resuming` entry of an unknown claim never runs again. It buys one thing. After a cut-off the person reads "Change made" and not "may have changed, check the file". It also gives `again` and a reply one clear state to come from. No more should be built around it.

### When a run may go on (all must hold)

- `pause.run` is there and the page can read it;
- the format of the schedule's model is on the tested list: Anthropic, GoogleCloud (Gemini), OpenAICompatible (OpenAI Chat), OpenAIResponseAPI. The format is `scheduleRunModel(db, preset).format`, which covers a preset with its own connection;
- the server reports `scheduleContinue: 1`;
- `resumeCheck` is `ok` (same schedule, arm, assistant, conversation, stamp);
- the recorded change ended `ran`, or the answer is Deny and the time limit has not passed.

After the change ran, two more checks: the conversation has room (`fullReason` is null) and the day's tokens are not used up. If one fails, the entry lands with the reason and no request is sent.

Deny with `resumeCheck` `refused`: ends as today, `denied/user`. Deny with `later`, a busy conversation or a full outbox: untouched, tried again next pass, until the deadline.

### Order of the tests in `stepWaiting`

1. **Cut off, first of all.** `resuming` with an unknown claim, as today. `continuing`, always. It must stand before the Deny test and before the expiry test. Otherwise a change that was made, answered shortly before the deadline, would be reported as "Not changed. The time limit passed first."
2. Deny: expired, not able to go on, or `refused`: lands `denied/user` as today. Else claim and go on.
3. Expired, voided, schedule changed, wait: as today.

### Stored shapes

**Entry, `pause.run`** (new, optional):

```
run: {
  asked: 1 | 2 | 3,      // number of this question
  rounds: n,             // tool rounds used so far
  covers: n,             // changes used of the per-run change limit
  rows: [
    // a file change of an earlier part, or an earlier question's change
    { tool, path, to?, outcome: 'ran' | 'denied', args?, made?: true, byAnswer?: true },
    // calls to an outside server
    { tool, server, outcome: 'called' }
  ]
}
```

- `path`, `to`: the normalized paths the gate judged, stored once. The note line, the step text and the window line are built from them when used.
- `args`: SHA-256 of the canonical arguments, on `ran` rows only.
- `made`: a new file was made. `byAnswer`: a person was asked about this one.
- `server`: the server's display name, never its URL or id.
- Nothing in `run` holds content, raw arguments, output, a token, a header, a client or a transport.
- At most 16 KiB on its own. The group limit of 28 KiB is unchanged. The request limits of create and again grow by 16 KiB.
- If `run` does not fit at the first question, the entry is stored without it and behaves as today. At a later question that change is refused and reported.

**The advisor's renames, checked.** Taken: `rows`, `ran`, `byAnswer`, `path`/`to` once, `firstQuestion`, `noReply`. Not taken: `kind: 'folder' | 'service'`. `pause.ask.kind` is stored in the same entry with other values (`mutating`, `third-party`), so one name would mean two things. The member is also not needed: `server` or `path` already says which row it is.

**Read rule.** The server checks the known members of `run` strictly on create and `again`, and rebuilds them as `readPause` does today. Every reader is tolerant. Unknown members of `run` and of a row are ignored and kept on a rewrite. A `run` that a reader cannot use counts as absent, and the entry then ends as today. It never makes the entry `unreadable`. A count above 3 is refused on write only.

**Entry, top level:** `v: 1` always. State `continuing` holds `answer` and `claim`. `firstQuestion` is the number `question` had when the current question was first asked; absent means 1. `question` still grows by one on every re-ask after a revoke.

`blob.readRule.usage`, `tools` and `external` hold the totals of all parts so far.

**Landing record:**

- `blob.call` is the call the entry ended on, as today. New optional member `noReply`.
- `blob.earlier`: optional, one or two calls asked before it, in order, each of the shape `{ name, summary, outcome, reason? }`. Built from the rows with `byAnswer`.
- `needs` also names `paused-run` when the record has `earlier`, `noReply` or a body.
- The body is the reply, or empty.
- A run with one question that never went on gives today's bytes, with no second code path.
- `noReply` (why there is no reply): `timeout`, `interrupted`, `cap-tokens`, `stopped`, `rounds`, `tool-errors`, `provider-error`, `request-failed`, `empty-reply`, `conversation-cap`, `conversation-full`, `not-delivered`. It is `produce`'s reason with spaces turned to hyphens. Any other token of the pattern reads as the generic line.
- `noReply` is copied into the saved step. So it lives in store2 and `.rtb`.
- Same key as today (attempt 6), so a repeat is always answered `exists`.
- The 4,096 bytes kept free for `call` become 8,192 when `run` is present.

### Server routes

| Route | From | To | Notes |
|---|---|---|---|
| `POST …/claim` | `answered` once | `resuming` | as today, repeat included |
| `POST …/claim` | `answered` deny, has `run`, not expired | `continuing` | new; without `run` refused as today; no repeat |
| `POST …/continue {claim}` | `resuming`, own claim | `continuing` | no expiry check, the change has run; repeat from `continuing` with the same claim answers `exists` |
| `POST …/again {claim, hours, pause}` | `continuing`, own claim | `waiting`, `question + 1`, `firstQuestion` = that number, new `expires`, no answer, no claim | refused unless `run.asked` is the stored one plus one and at most 3; repeat with an equal `pause` answers `exists` in any later state |
| `POST …/finish {claim, header, body64?}` | claim must match as today, `continuing` included | landed | a body only with `paused-run` and only from `continuing`; an empty `paused-run` record from any state; a `call` of `denied/user` still needs a stored deny; route limit = the outbox's |

All new ones are runner-only, with the lease recheck, one synchronous turn, temp, fsync, rename, directory sync, as the others. `/api/caps` gets `scheduleContinue: 1`. The listing leaves out `pause.run`, as it leaves out the arguments and the card view.

### The state table

"Unknown claim" = the page that made it is gone.

| # | On disk | Written by | What a stop right after it leaves | What the next pass does |
|---|---|---|---|---|
| 1 | `waiting`, question 1 | create, runner | the question | waits; at the deadline lands `denied/expired` |
| 2 | `answered` once | answer, viewer | the answer | checks, then claims (row 4); past the deadline `denied/expired` |
| 3 | `answered` deny | answer, viewer | the answer | may go on: claims (row 6). Else lands `denied/user` as today |
| 4 | `resuming` | claim, runner | change maybe not made, maybe made | unknown claim: lands `error/interrupted`, never runs the change again (today) |
| 5 | file changed, entry still `resuming` | folder write | change made, not recorded | as row 4: "may have changed. Check the file." |
| 6 | `continuing`, no request sent yet | `continue`, or claim of a Deny | change recorded as made (or denied) | lands `ran` or `denied/user` with `noReply: interrupted`, **also after the deadline**. No request, no change |
| 7 | `continuing`, requests or further changes under way | nothing new on disk | further changes maybe made; the Undo journal has them under the same run id | as row 6; the text says other files may have changed |
| 8 | `waiting`, question 2 or 3 | `again`, runner | a complete question with `run`, usage, steps | waits like row 1; the deadline lands all steps, the last one `denied/expired` |
| 9 | `continuing`, reply complete in memory | nothing new on disk | the reply text is lost | as row 6 (an ordinary run also loses a reply it could not deliver) |
| 10 | outbox record and entry both on disk | `finish` | landed; the entry is removed by any route (`landed`) | nothing; intake imports the record once by its ids |
| 11 | outbox record only | `finish` | landed | intake |
| 12 | conversation saved, record still in the outbox | intake, attended page | turn ids already there | import answers `exists`; the notice is offered again; the record is consumed, usage not added again |
| 13 | restore generation moved | restore | entry `dropped` | never acted on; the page shows today's notice and removes it |

Lost answers while the page lives:

- **Claim of an approval:** the same id is sent again next pass (today).
- **Claim of a Deny:** if it was stored, the next pass finds row 6 and lands. If not, the entry is still `answered` and is claimed again.
- **`continue`:** three tries. Still unclear: **no request is sent**. The page lands `ran` with `noReply: request-failed`. The server takes it from `resuming` and from `continuing`.
- **`again`:** three tries. Still unclear: see invariant 3. The next pass finds row 8 or row 6.
- **`finish`:** kept in `pendingFinishes` with its body and tried by later passes (today).

Passes are serial. So a `continuing` entry met at the start of a step is never one that still runs.

### What the person sees at every end

| End | Conversation | Settings row while open | Notice |
|---|---|---|---|
| Allowed, change made, finished | schedule message, reply, step "Change made after you allowed it." | "Allowed. …", then "Answered. The run is continuing." | none |
| Allowed, change made, then failed or hit a limit | same turn, no text, step plus one line that says why | same | failure notice |
| Allowed, change made, then stopped by the person | step plus "The run was then stopped, …" | same | none, as for every stopped run |
| Allowed, change made, page or server died in the continuation | step plus "The run was then cut off, …" | same until the next pass | failure notice |
| Allowed at question 1, change refused, failed or stopped | today's step text, no reply | today | today: none |
| Denied, then finished | reply, step "Not changed. You denied it." | "Denied. …", then "Answered. The run is continuing." | none |
| Denied, then failed | step plus the line that says why | same | failure notice |
| No answer in time, question 1 | today | today | today: none |
| No answer in time, question 2 or 3 | all steps so far, the last "Not changed. The time limit passed first." | today | failure notice |
| Third question used, another change needs a yes | reply; the skipped change in today's report toast and row | none | none |
| Schedule edited, paused, deleted, or conversation unusable while waiting | today: `refused/schedule`, no reply | today | only if the run went on before |
| Conversation got new turns while waiting | fine: the run reads the turns of now, and the pair lands at the tail (MC-14709) | | |
| Conversation busy | waits for a later pass; past the deadline "The time limit passed first." | today | |
| Entry of 0.1.6, untested format, old server | today: the change only, no reply | today | today: none |
| Restore | today's notice | | |

### The failure notice (MC-16916)

- **Rule:** a record that names `paused-run` and has no text. That is one condition. It covers a run that ended without a reply after an allowed change, and also after a Deny (the same treatment, as the brief's default says).
- **Way:** in `importOccurrence`, after the save is confirmed and before the record is consumed, the intake calls the seam `deliver` it already has. It gives `{ id, slot, slotAt, state: 'failed', reason, at }`; `at` is the record's own time. `deliver` is `showReport`, which feeds the one notice listener of `App.svelte`. No new seam, no ledger change, no server change.
- **Once:** `showReport` shows a report once per page life. After that the record is consumed, so no later page sees it.
- **Page closed when the run ends:** the record waits in the outbox. The next page that imports it shows the notice. If no listener took it, the record is held (`after-import`) and offered again, as the intake does for other reports.
- **Reason:** only `rounds`, `tool errors` (from `tool-errors`), `cap-tokens` and `stopped` are passed on. The listener has own words for the first three and stays silent for `stopped`, as today. Every other end passes no reason and reads "Scheduled run failed". `interrupted` and `not-delivered` must not be passed: the listener would look up the run's servers a second time, and "Scheduled reply wasn't delivered" would be wrong.
- The listener also offers Undo for the files a failed run changed, as for other runs. A run already listed there is not listed twice.

### "This schedule has run again since" (MC-16917)

- **Source:** the schedule ledger in the server's state document. The window reads the ledger entry of the question's schedule through `snapshotInStateFile([{ id, armHash: null }])`. That is a read only.
- **Rule:** the line shows when the entry's `slotAt` is later than the question's `blob.slotAt` and its state is `claimed`, `done` or `failed`. `skipped` and `missed` did not run.
- Read fresh for each window. A failed read shows no line and never holds the window back.
- Why not the conversation: a newer run that itself waits for an answer, or failed, leaves no turn there.

### The notes

User turn = the schedule's message, a blank line, the note. Same place as tested.

- **Done (tested text):** `[Done earlier in this same task, before it waited for approval. Do not do it again:\n- <tool> <path>: done\nContinue with what is left of the task.]`
- **Denied (tested text):** `[Earlier in this same task, a change waited for approval and was not allowed. Do not try it again:\n- <tool> <path>: not allowed\nContinue with what is left of the task.]`
- **Outside servers (new text, MC-16914):** `[Called earlier in this same task, before it waited for approval. The answers were not kept. Do not repeat a call that sent or changed something:\n- <tool> <server name>: called\nContinue with what is left of the task.]`

Different from what was tested:

1. More than one line in a block. Same form, one line per change.
2. A run with several kinds: the blocks in the order done, denied, called, one blank line between them.
3. The third block. A call that was sent and got no answer is listed too, since it may have worked.
4. A path or name is cut to one line: line breaks, control characters and `[` `]` become spaces, 120 code points. A file name can then not add a line to the note or end its block.

A move names its source only, as tested. Folder reads and pure tools are not listed. Their output is not stored, so the model may read again.

### The gate

Three small additions to the unattended seam (`UnattendedRun`), all optional, all able only to refuse or to take a cover away:

- **`already(name, binding)`**, asked in `decideToolCall` for a folder change right after its preview succeeded and before any tier, cover or question. The binding holds the operation, the normalized paths and the canonical arguments.
  - The change touches a path of a denied change (any of its paths, source or destination): refused, "was not allowed earlier in this task". No question, no exception row; the step already shows it.
  - Same tool and same argument hash as a `ran` row: refused, "was already done earlier in this task".
  - Paths are compared in NFC and without case, since the server's folder may ignore case.
  - Both use the `folderRefusal` shape: audited, not counted as an error.
- **`onDone(name, url, args, outcome)`**, awaited in `callMCPTool` beside `noteExecutionRefusal`. A folder change with outcome `ran` becomes a `ran` row, with the operation and paths that `already` saw for the same arguments object. Service calls are noted by wrapping `services.call` in `unattendedRun.ts`, where `notSent` is known.
- **The `authorityCeiling` request gains `change: { op, rels }`.** The continuation passes a ceiling that says no for MC-16910. No cover means reason `no-row`, which goes to the approver, or is skipped and reported when three questions are used.

**MC-16910 rule:** a continued run, op `create`, the new file's name is not in the message, and some row of this run (first part, approved change or this part) has `made` with a name that is not in the message.

**Name in the message:** the leaf name with its extension, NFC, case ignored, not directly inside a longer ASCII word. So `report.md을` matches, and `myreport.md` does not match `report.md`.

### Limits

- **Rounds:** the new loop starts with the `rounds` of the stored entry.
- **Change limit:** two small functions in `folderTier.ts` read and seed the cover count.
- **Day tokens:** a new function `chargeScheduleDay(ticket, tokens, last)` in `scheduleClaimPort.ts` writes only `day` (rolls the day, adds) and answers the tokens left or `cap-tokens`. It is called with 0 before the first request, then with each attempt's tokens. The run is not counted a second time. With `last` it also removes a Stop mark that names this slot. The first call must not remove one, or an early Stop would be lost. It is reached through `NodePauseSeams`, so `ScheduleClaimPort` and the native port do not change. The ledger entry stays `failed: paused`; a later slot may own it.
- **Minutes and reply length:** the resumed change and its continuation share one run slot, one hold and one minutes timer. Each time the run goes on it gets the full minutes.
- **Retries:** as today: up to three attempts, none after a tool ran.

### Stop (MC-16918)

- The runner already obeys a mark `cancels[id] = { slot, slotAt }` that names a slot it holds. The hold of a resumed run is such a ticket. So only writing the mark is new.
- `stopRun(id, waiting?: { key, slot, slotAt })`. With `waiting` it first reads that entry. If the state is not `continuing`, nothing is written and the answer is "ok". A read without a clear answer is a failure the row shows, as for a failed Stop today. Else `markScheduleStop(id, { slot, slotAt })` writes the mark without asking the ledger.
- Without `waiting` everything is as today.
- The Settings row of a question in state `continuing` shows the same Stop button. It is off after the press, until the state changes.
- `chargeScheduleDay(…, last)` removes the mark at the end, also when the run stopped to ask again. A mark left behind would stop the same run right after the next Allow.

### Refactor bound in `scheduledRun.ts`

Only `produce` and its call in `runClaimed`. `produce` takes a `RunPart`: the user text; `note(n, tokens)` in place of `port.noteAttempt`; `deliver(text, …)` in place of the direct `deliverNode` call; an `approver` factory; the loop seed (rounds, covers, ceiling, already); the usage, tools and external totals of earlier parts. An ordinary run passes the values it uses today. `runResume` gives back its outcome and keeps its run slot open when the run goes on. New `continueRun` holds the continuation's own ending. `runClaimed`'s settle, `reportWithoutReply`, `deliverNode`, the Tauri path and `handleDue` do not change.

Three traps, to be copied into the coder's brief:

1. **One context object.** The hold's abort writes a `ResumeContext` today; `produce` reads a `RunContext`. Stop, the minutes limit and a restore must reach the object `produce` reads. Use one `RunContext` for the whole step. Test: T15.
2. **Do not branch on `not-delivered`.** `produce` gives that word both for an unclear `again` and for a reply the server did not take. After `produce`, `continueRun` awaits `pauseWork`. Then it sends nothing if `ctx.cause` is `restore` or `ctx.pausePosted` is set, and it lands a failure otherwise. `pausePosted` is unset only when the server clearly refused the question. Test: T13.
3. **`pauseApprover` and `createPauseApprover` are part of the change.** They need `create` against `again`, the totals of the earlier parts and the rows. Tests: T6, T7.

`continueRun` charges the day with `last` at every end except a restore.

## Stages (one commit each)

Each stage is cut for one coder in one sitting of about 20 minutes. Line counts are inferred. A page without the capability behaves as today, so every commit is safe alone.

| # | Stage | Files | Lines app / test | Tests | Mutants |
|---|---|---|---|---|---|
| 1 | Server: `run` check, state `continuing`, claim of a Deny, `continue`, listing without `run` | `schedulePauses.cjs`, `server.cjs` | 90 / 170 | T19a, T20 (server part) | M18a |
| 2 | Server: `again`, finish with body, token, capability | `schedulePauses.cjs`, `scheduleOutbox.cjs`, `server.cjs`; the two tests that list `/api/caps` in full (`nodeGuardedRoutes.test.ts`, `nodeListPrefix.test.ts`) | 80 / 170 | T19b, T27 | M7 (server), M8, M18 |
| 3 | Gate seams: `already`, `onDone`, ceiling with `change`, cover seed | `toolLoop.ts`, `toolAuthorize.ts`, `folderTier.ts`, `mcp.ts` | 70 / 120 | T3 (gate part), T44 | M9, M10 |
| 4 | Pure rules: rows, reader of `run`, note, format list, name rule | new `runContinuation.ts`, `unattendedRun.ts` (rows, service calls) | 170 / 200 | T9, T24, T25 | M19, M22, M23 |
| 5 | Record: `earlier`, `noReply`, `paused-run`, merged totals, readers of the new state | `pausedCall.ts`, `schedTools.ts`, `schedExternal.ts` | 120 / 130 | T32 | M16 |
| 6 | Intake, steps and the failure notice | `scheduleIntake.ts`, `runCopy.ts`, `PausedCallStep.svelte`, `en.ts` | 90 / 170 | T26, T30a, T40 | M17 (import), M26, M27 |
| 7 | Transport and day charge | `nodeRunnerTransport.ts`, `nodePauses.ts`, `scheduleClaimPort.ts` | 80 / 90 | T17a | M13 (day), M28 |
| 8 | Refactor `produce` with `RunPart`. No behavior change | `scheduledRun.ts` | 90 / 0 | T34 | none |
| 9 | Go on after Allow: the first part stores `run`, `continue`, `continueRun`, reply, failures, limits | `scheduledRun.ts`, `nodeRunnerPauseRig.ts` | 170 / 260 | T1, T4 (second half), T5, T12, T16, T17, T18, T22, T23 | M1, M2, M5, M13, M14, M20 |
| 10 | Go on after Deny, cut-off landings, order in `stepWaiting` | `scheduledRun.ts` | 60 / 200 | T2, T3, T10, T11, T14, T20 (runner part) | M3, M6, M9, M29 |
| 11 | Further questions: approver with `again`, the MC-16910 ceiling, unclear and stopped `again`, the hold's stops | `scheduledRun.ts`, `pausedCall.ts` | 90 / 240 | T4 (first half), T6, T7, T8, T13, T15, T33 | M1, M4, M7, M11, M12, M17 |
| 12 | Question window, rows, notifications | `pauseAnswer.ts`, `pausedQuestions.svelte.ts`, `pauseWatch.ts`, `pauseNotify.ts`, `alert.ts`, `ToolApprovalPrompt.svelte`, `en.ts` | 120 / 200 | T28, T29, T36, T37, T41, T43 | M21, M30, M31 |
| 13 | Stop, Settings row, card | `scheduleState.ts`, `scheduleStateNode.ts`, `runCommands.ts`, `ScheduledRunsSection.svelte`, `ScheduleRunCard.svelte`, `en.ts` | 100 / 160 | T21, T30b, T31, T42 | M24, M32 |
| 14 | Seven locales (translator), boot test, downgrade run | `src/lang/*`, tests | 0 / 40 plus locales | T35, T38, T39 | M25 |

Notes:

- Stages 6 and 7 come before 9, so T1 can follow a run up to the saved conversation.
- Stage 9 is the largest in tests. If it runs long, T18, T22 and T23 move to a commit of their own.
- **Test rig.** The harness's preset is `gpt4o`, whose format is on the tested list. From stage 9 on, today's rows of `nodeRunnerResume.test.ts` would go on. So the pause rig's preset becomes one with an untested format (Mistral), and a rig option `goesOn` picks a tested one. The existing rows stay unedited and then prove "untested format: as today".

## Expected files

Server: `server/node/schedulePauses.cjs`, `scheduleOutbox.cjs`, `server.cjs`.

Gate: `src/ts/process/request/toolLoop.ts`, `src/ts/process/mcp/toolAuthorize.ts`, `mcp.ts`, `folder/folderTier.ts`.

`SC`: `unattendedRun.ts`, `scheduledRun.ts`, `pausedCall.ts`, `runContinuation.ts` (new), `schedTools.ts`, `schedExternal.ts`, `nodeRunnerTransport.ts`, `nodePauses.ts`, `scheduleClaimPort.ts`, `scheduleState.ts`, `scheduleStateNode.ts`, `runCommands.ts`, `scheduleIntake.ts`, `pauseWatch.ts`, `pausedQuestions.svelte.ts`, `pauseNotify.ts`, `pauseAnswer.ts`, `runCopy.ts`.

UI: `src/ts/alert.ts` (one view member), `src/lib/Others/ToolApprovalPrompt.svelte`, `src/lib/Utility/PausedCallStep.svelte`, `src/lib/Setting/Pages/ScheduledRunsSection.svelte`, `src/lib/Utility/ScheduleRunCard.svelte`. Strings: `src/lang/en.ts` and seven locales.

Not edited: scheduledRequestRest.ts, utilityConversation.svelte.ts, anthropic.ts, request.ts, openAI/requests.ts, pageCanNotify.ts, scheduleToolReport.ts, runServerTools.ts, runNotices.ts, scheduleRunEvents.ts, unattended.ts.

Size (inferred): 1,100 to 1,400 application lines, 1,700 to 2,200 test lines.

## English strings

Keys under `scheduledRuns`.

| Key | Text | True when |
|---|---|---|
| `cardPauseNote` (changed) | "The run stops when a file change needs your approval, up to 3 times. It continues and replies after you answer. If you don't answer in time, or an allowed change can't be made, it ends without a reply. Other steps that aren't allowed are skipped and reported." | the model's format is on the tested list |
| `cardPauseNoteNoReply` | "The run stops at the first file change that needs your approval. This model type can't continue after your answer yet, so if you allow it, only that change is made and there is no reply. Other steps that aren't allowed are skipped and reported." | any other format (MC-16915) |
| `pauseContinuing` | "Answered. The run is continuing." | state `continuing`; tested before "Denied" and "Allowed" |
| `pauseThenRounds` | "The run then stopped without a reply: it used all its tool rounds." | `noReply: rounds` |
| `pauseThenToolErrors` | "The run then stopped without a reply: its tool calls kept failing." | `tool-errors` |
| `pauseThenDayLimit` | "The run then stopped without a reply: the daily token limit was reached." | `cap-tokens` |
| `pauseThenTimeout` | "The run then stopped without a reply: it reached its time per run." | `timeout`; "Time per run" is the Settings label |
| `pauseThenStopped` | "The run was then stopped, so there is no reply." | `stopped` (Stop button or the main switch) |
| `pauseThenInterrupted` | "The run was then cut off, so there is no reply. It may have changed other files." | `interrupted` |
| `pauseThenEnded` | "The run then ended without a reply." | every other `noReply` |
| `pauseRanAgain` | "This schedule has run again since." | MC-16917 |
| `pauseAlwaysNote(limit)` | "Allowed changes run without asking, up to {limit} per run or reply. A scheduled run still asks before it changes program or script files or makes a change without an Undo copy. Once it has asked you, it also asks before it makes another new file that your message doesn't name. \"Always\" lasts until you turn it off in this assistant's settings or turn off its workspace folder." | the window of a scheduled question that offers "Always" |
| `pauseBefore(list)` | "Earlier in this run: {list}" | question with earlier rows, of any kind |
| `pauseBeforeNew(name)` | "{name} (new)" | `made` |
| `pauseBeforeChanged(name)` | "{name} (changed)" | write or edit of an existing file |
| `pauseBeforeMoved(name)` | "{name} (moved)" | move; name is `from -> to` |
| `pauseBeforeDenied(name)` | "{name} (not allowed)" | denied row |
| `pauseBeforeCalled(server, count)` | "{server} (1 call)" / "{server} ({count} calls)" | service rows, grouped by server |
| `pauseBeforeMore(count)` | "{count} more" | over 10 items |

- `toolApprovalAssistantChangesNote` stays as it is for the chat window. The scheduled window passes its own text in a new optional view member `changesNote`, and `ToolApprovalPrompt.svelte` shows that in its place. The chat text also says that instruction files "still ask". A scheduled run refuses those, so the new text leaves them out.
- Unchanged and still true: `pauseAllowed`, `pauseDenied`, `pauseStepRan`, `pauseStepDenied`, `pauseStepUnavailable` ("Run the task again": a change that could not be made still ends the run, MC-16417), `lastPaused` (MC-16916 keeps that line).

## Invariants and compatibility

1. A recorded change is dispatched at most once. A continuation starts at most once per answer.
2. No model request of a continuation is sent before `continuing` is on disk.
3. After an unclear `again`, the page sends nothing more for that entry in this pass, **unless the run was stopped**. Then it sends the finish of the stopped question. That is harmless: if the question was stored, a stopped run's question should end. If it was not stored, the server refuses with 409, and a later pass sends the finish again with the listed claim.
4. The one-use approval reaches only the recorded call, in a loop that then ends.
5. The new seams can only refuse or remove a cover. The gate in `toolAuthorize.ts` stays the only place that decides.
6. Entry and record hold no content beyond what today's entry holds (`ask.args`, `ask.view`), and no token, header, client, transport or tool output.
7. Reply and steps land in one record. Usage is added once.
8. Runs that never go on produce today's bytes in the outbox.

### Compatibility table

0.1.6 is taken as today's main. If it is tagged from another commit, T20 and T39 use that tag.

| Reader or writer | Data | Result |
|---|---|---|
| this build | entries of 0.1.6 (no `run`), all three states | as in 0.1.6: the change only, no reply |
| this build | landing records of 0.1.6 | as in 0.1.6: imported as one step, no notice |
| **0.1.6 after a downgrade** | `waiting` or `answered`, question 1, with `run` | Read as its own entry. `run` is ignored, and kept when the entry is rewritten. Allowed: the change is made once and lands without a reply |
| **0.1.6 after a downgrade** | `waiting` or `answered`, question 2 or 3 | Read as its own entry. The person can answer. Allowed: that change is made once. It lands with this question's step only, no reply. The usage and tool totals of all parts are in the entry and land. The steps of earlier questions are not shown in the conversation; those changes are in the files and in Undo under the same run id. Nothing is made twice. The window shows "Something changed since …" and no second notification |
| **0.1.6 after a downgrade** | `resuming` | as in 0.1.6: lands `error/interrupted`, never run again |
| **0.1.6 after a downgrade** | `continuing` | Unknown state, so `unreadable`: kept byte for byte, takes one of the 8 places, every route refuses to touch it. No change is made. After the update the next pass lands it as cut off |
| **0.1.6 after a downgrade** | record with `paused-run` | Unknown token, so `unreadable`: kept, counted, never imported or consumed. If its entry is still there, 0.1.6 removes the entry, because the record proves it landed. After the update it is imported once, reply and notice included |
| **0.1.6 after a downgrade** | a saved turn with several steps, text and `noReply` | Shown: every step and the text. `noReply` is kept and not shown |
| this build, after 0.1.6 rewrote an entry | question 2 answered or claimed by 0.1.6 | `run` and `firstQuestion` were kept, so the run goes on as usual |
| open tab of 0.1.6, new server | record with `paused-run` | held as `needs`, not consumed |
| open runner tab of 0.1.6, new server | `continuing` / question 2 or 3 | ignored / the change only, and its record without `paused-run` is accepted |
| new page, old server | no `scheduleContinue` | `run` is not sent, no continuation |
| 0.1.4, 0.1.5 | `onException: "pause"` | unchanged: "Skip it and report". The schedule item gets no new member. They ignore the pause folder and keep the records unread |
| `.bin`, `.rtb` | entries and records are not in them | unchanged. A turn's `steps` may hold up to 3 rows and a `noReply` member; `Step` keeps extras |

The entry format is v1 and stays readable from the first release on (MC-350). There is no migration.

## Acceptance scenarios

- A1: Allow. The file is changed once, the reply comes, both land as one turn at the tail with the step above.
- A2: Deny. No change, the reply comes. The model tries the same file again: refused, no question.
- A3: A second and a third question: each has the full time and one notification. A fourth change is skipped and reported.
- A4: Nobody answers question 1 or question 2: ends, no reply, earlier steps shown.
- A5: "Always" on, the continuation writes a second file with a name of its own: asked, and the window lists the first. A file the message names: written without a question.
- A6: The page or server stops at any row of the state table: nothing is made twice, no reply is imported twice, and the person sees one honest line.
- A7: Data of 0.1.6 behaves as in 0.1.6. After a downgrade to 0.1.6 the new data is kept and no change is lost or doubled.
- A8: The continuation fails, reaches a limit or is stopped: the step says the change was made and why there is no reply.
- A9: Untested format: the change only, and the card says why.
- A10: Day tokens, rounds and change limit go on from the first part.
- A11: Undo offers the changes of all parts of the run.
- A12: A run that ends without a reply after going on shows the failure notice once, also when no page was open at the time.
- A13: A newer run exists: the window says so, and Allow still lets the old run go on.
- A14: Stop ends a continuing run within seconds. It does not end the run's next question later.
- A15: The run used an outside server before the question: the note names it and warns, and the call is possible again.

## Required tests

Pre-fix base for every reproducer: ccac28944. All are **DESIGNED, NOT DEMONSTRATED**. Class: R = regression reproducer (the behavior the ticket asks for is missing on the base), G = compatibility guard (passes before and after), N = new unit (calls only new exports, no pre-fix claim), D = diagnostic. Rig = `nodeRunnerPauseRig.ts` (real `server.cjs`, real runner, folder behind the wire).

| Id | Scenario | Class | Expected failure on the base | Fixture | Kills |
|---|---|---|---|---|---|
| T1 | A1: allow, one write, one more model request whose last user turn is message, blank line, tested done note (exact text), one record with body and step, imported once | R | no second request, empty content | rig | M14 |
| T2 | A2: deny, one request with the tested denied note, no write, reply lands | R | no request, no reply | rig | M14 |
| T3 | A2: after a Deny the model writes, edits and moves the same file, once with other letter case: refused, no question, no exception row; another file is judged as usual. A denied move: both names | R | no request | rig | M9 |
| T4 | R2-1 (b): the continuation calls the same tool with equal arguments: refused as already done. With other arguments: becomes question 2. Neither runs on the old approval | R | no request | rig | M1, M10 |
| T5 | M19b: the recorded call never reaches the approver (file changed): refused, run ends, no request | G | passes before and after | rig | M5 |
| T6 | A3: three questions, full `expires` each time, `question`, `firstQuestion`, `run.asked`; the fourth change is skipped and reported in the reply record | R | no second question | rig | M7, M8 |
| T7 | A4: question 2 expires: `earlier` holds the first, `call` is `denied/expired`, empty body, usage of all parts | R | no second question | rig | M6, M17 |
| T8 | A5: "Always" with a self-named second file: asked. Named in the message: written. A first part under "Always" with two self-named files: no question | R (first two), G (third) | no continuation | rig | M11, M12 |
| T9 | Name rule: case, NFC, Korean particle, ASCII word edge, path in message, no extension | N | | table | |
| T10 | Rows 2, 3, 4, 6, 7, 8, 9: a new runner over the same files each time; count of writes, requests and records. **Row 6 met after the deadline, once for Allow and once for Deny:** lands `ran` or `denied/user` with `noReply: interrupted`, never `expired` | R for 6 to 9, G for 2 to 4 | the state is unknown to the base | rig, runner replaced | M3, M6, M29 |
| T11 | Rows 10 to 12: record and entry both present; intake cut after the save | G for today's form, R for the new form | record unreadable | rig | M17 |
| T12 | `continue` with three lost answers, stored and not stored: no request, the `ran` record with `noReply` lands | R | route missing, no record of this kind | rig hook | M2 |
| T13 | `again` with three lost answers. Stored: the question stays and can be answered. Not stored: the next pass lands cut off. No finish is sent in that pass. **The run was stopped meanwhile:** a finish is sent; stored ends the question, not stored is refused and lands in a later pass | R | no second question | rig hook | M4 |
| T14 | The claim answer of a Deny is lost. Stored: lands cut off, no request. Not stored: claimed again next pass, one request | R | no claim for a Deny | rig hook | M3 |
| T15 | Stop, main switch off, restore and the minutes limit, each during a request of the continuation and during `again`. One row: Stop pressed before the first request | R | no continuation | rig | M28 |
| T16 | Failures: provider error after 3 tries, rounds, tool errors, empty reply, day tokens before and during, conversation full: step `ran`, right `noReply`, no text | R | no `noReply` | rig | M5 |
| T17 | Rounds and covers go on from the stored counts; day tokens rise once by the continuation's use, runs do not (T17a: `chargeScheduleDay` alone, day change included, N) | R | no continuation | rig, state file read | M13 |
| T18 | A finish kept over passes with its body until the outbox has room; one record | R | body refused | rig | |
| T19 | Server (a: stage 1, b: stage 2): every transition of the route table and its refusals: wrong claim, wrong state, `asked` 4 or not plus one, oversize or malformed `run`, body from `resuming` or without the token, a viewer on a runner route. A stored `run` with unknown members, or one that is broken, leaves the entry `live` | R | routes missing | real `server.cjs` | M7, M18, M18a |
| T20 | **0.1.6 data, one entry file and one landing record** made by ccac28944's own producer and checked in with that commit named. The entry is answered `once` and lands through the new server, runner and intake: the record equals the checked-in one except `at`. The test sets only the entry's `epoch`, `expires` and approval values to those of its own server | G | passes before and after | two files, about 3 KB | |
| T21 | Card: the stored schedule item with "pause" has the same bytes as before | G | | item from the real store code | |
| T22 | Entry and record bytes hold no marked content outside `ask`, no token, header, server URL or tool output, with a service in the run; the listing has no `run` | R | no `run` | rig, `MARK` text | M19 |
| T23 | Fresh services: the continuation opens servers anew and asks for a token again; a pick revoked meanwhile is not offered; an equal call to the server is possible again (MC-16914) | R | no continuation | `runServicesRig` | M20 |
| T24 | Exact note texts: one done, denied, several, all kinds, the server block, move = source only, a name with line break and brackets | N | | literal strings, copied once from `p0.mjs` | M23 |
| T25 | Format list over **every** `LLMFormat` value, a proxy, a custom model, and a preset with its own Mistral connection | N | | the real enum and `scheduleRunModel` | M22 |
| T26 | Record with `paused-run`: text and up to 3 steps imported in order, usage once. Bad `earlier`, or empty text with a `call` that is `ran` and has no `noReply`: held `parse` | R | held as `needs` | record built by the real builder | M16, M17 |
| T27 | Today's rule unchanged: `paused-call` alone with text is held and refused by the server | G | | | |
| T28 | One notification per new question, also when the page never saw the first one end; none for a re-ask after a revoke; closing question 1's notice does not hide question 2 | R (first part) | remembered by key only | jsdom, as `pauseWatch.test.ts` | M21 |
| T29 | Window: earlier work listed, 10 plus "more", a list with only denied rows; `pauseAskAgain` only for a re-ask of the same question | R | shown for every `question > 1` | `pauseAnswer.test.ts` | |
| T30 | a: steps and `noReply` lines, every reason has a line. b: Settings row and Stop button for `continuing` | R | unknown state | component tests | |
| T31 | The card note follows the model's format, a preset with its own connection included | R | one text for all | component test | M32 |
| T32 | Merged `tools` and `external` totals over three parts fit the header | N | | real builders | |
| T33 | Undo lists the changes of both parts | R | no second part | rig | |
| T34 | `RunPart` refactor: all existing runner tests pass unedited | G | | existing files | |
| T35 | g2-r1 gap 2: the ticket probe of `bootNodeRunner` shows a hold | G | | `nodeRunnerBoot.test.ts` | M25 |
| T36 | g2-r1 gap 3: "Always" while the question number moved: nothing sent, window shown again | G | | `pauseAnswer.test.ts` | |
| T37 | g2-r1 gap 4: a dropped entry reads as gone | G | | `pausedCall.test.ts` | |
| T38 | localeParity | G | | | |
| T39 | **Downgrade, three files only:** ccac28944's `schedulePauses.cjs` and `scheduleOutbox.cjs`, taken from git into a temp folder. A `waiting` question 2 is answered, claimed and finished there. A `continuing` entry and a `paused-run` record have the same bytes after list, claim, finish and answer | D | | one run, result in the PR; not a repository test | |
| T40 | Notice: a `paused-run` record without text gives one "Scheduled run failed" after Allow and after Deny. None with a reply, none for `stopped`, none for a 0.1.6 record. The page closes before the consume: the next page shows it. After the consume: never again. No listener: the record stays | R | no notice | `nodeIntake.test.ts` with the real `runNotices` | M26, M27 |
| T41 | "Run again since": a later slot that is `claimed`, `done`, `failed` or `failed: paused` shows it. An equal or older slot, `skipped`, `missed`, no entry or a failed read does not | R | no such line | `pauseAnswer.test.ts`, state document of the real shape | M30 |
| T42 | Stop: the mark names the question's slot although the ledger holds no claim; a state other than `continuing` writes nothing; the end of the part removes this mark and no other slot's; Stop without a question is as today | R (first), G (last) | `not-running` | `scheduleStateNodeServer.test.ts` | M24, M28 |
| T43 | "Always" note: the scheduled window shows its own text; the chat window's text is unchanged | R (first), G (second) | the chat text | `ToolApprovalPrompt` tests | M31 |
| T44 | Gate without the new seams: every existing gate test passes unedited; a ceiling that ignores `change` behaves as today | G | | existing files | |

## Mutants to kill

| Id | Break | Must fail |
|---|---|---|
| M1 (M19b) | the continuation reuses the resume loop or its approver | T4 |
| M2 | the first request is sent before `continue` is confirmed | T12 |
| M3 | a `continuing` entry met at the start of a step is run again | T10, T14 |
| M4 | the page sends a finish after an unclear `again` of a run that was not stopped | T13 |
| M5 | the run goes on after an outcome other than `ran` | T5 |
| M6 | the run goes on after an expired Deny or an expired question | T7, T10 |
| M7 | `asked` limit 4, or not checked on the server | T6, T19 |
| M8 | `again` keeps the old `expires` | T6 |
| M9 | denied paths not checked, or only the first path of a move, or compared with case | T3 |
| M10 | `already` for equal arguments removed | T4 |
| M11 | the ceiling ignores `made` rows of the first part, or of the approved change | T8 |
| M12 | the ceiling also applied to first parts | T8 (third case) |
| M13 | rounds, covers or day tokens start at zero | T17 |
| M14 | the note put in its own turn or before the message; "done" text used for a denied change | T1, T2 |
| M16 | `paused-run` left out of `needs` | T26 |
| M17 | usage of the first part dropped or added twice | T7, T11, T26 |
| M18 | a body accepted from `resuming` or without the token | T19 |
| M18a | an entry with a broken `run` becomes `unreadable` | T19 |
| M19 | `run` stores raw arguments or the server's URL | T22 |
| M20 | services of the first part reused | T23 |
| M21 | notification remembered by key only | T28 |
| M22 | the format list lets another format through, or reads the global route for a preset with its own connection | T25 |
| M23 | line-break cleaning removed from the note | T24 |
| M24 | Stop writes its mark without the fresh read | T42 |
| M25 | pause seam built with a new ticket map at boot | T35 |
| M26 | the notice is also shown for a record with a reply, or for today's record | T40 |
| M27 | the record is consumed before the notice was offered | T40 |
| M28 | the first day charge removes a Stop mark, or the last one leaves it | T15, T42 |
| M29 | `continuing` tested after the Deny or the expiry test | T10 |
| M30 | `skipped` or an equal slot counts as a newer run | T41 |
| M31 | the scheduled window shows the chat text for "Always" | T43 |
| M32 | the card shows the "continues" text for an untested format | T31 |

M15 is gone with `v: 2`.

## Risks and trade-offs

- **The model starts again from the saved turns** (MC-14701). It has lost what it read, so it reads again. That costs tokens and is the ruled trade-off.
- **Notes with several lines, several kinds or outside calls were not tested live.** For folder changes, `already` catches exact repeats and denied paths. For outside servers only the note warns (MC-16914).
- **Longest part:** `scheduledRun.ts`. The refactor is its own commit and must pass every existing test unedited.
- **A resumed run holds back due slots of other schedules** while it runs, like any run; at most one per pass.

Known limitations (one line each in the PR body):

- A Deny pressed just before the deadline that the server's runner sees only after it ends as today: "You denied it", no reply.
- An outside server may be called again; only the note warns (MC-16914).
- A Deny whose claim got no answer although the server stored it ends as cut off, without a reply.
- An allowed change that was cut off while it was being made says "may have changed", as today, and shows no failure notice.
- A reply that is complete but not yet taken by the server is lost if the page dies; the steps still land.
- Tokens of a continuation are not counted for the day if the page dies before the count is written; the same holds for an ordinary run.
- After a cut-off, changes the continuation made itself are not listed in the step; Undo has them.
- An exact repeat of an earlier change that the task really wants twice is refused.
- The conversation's own token cap does not see the first part's tokens until the reply is imported.
- "This schedule has run again since" is missing when the newest slot was skipped or missed after a newer run.
- After a continued run replied, the Settings row still reads "Last: stopped to ask you" until the next slot (MC-16916).
- After a downgrade to 0.1.6, a run caught in the middle takes one of the 8 places until the update.
- The question window of an old open tab says "Something changed …" for question 2.
- A Stop pressed in the instant the run asks again can end that run right after the next Allow.

## Finding dispositions

| Finding | Answer |
|---|---|
| Advisor change 1 (`v: 2`) | ADDRESSED: dropped, with its rows and M15. T39 now checks three v1 files |
| Advisor change 2 (`call` / `earlier`) | ADDRESSED. The token stays |
| Advisor change 3 (names, read rule) | ADDRESSED, except `kind`, REBUTTED with source: `pausedCall.ts` `PauseAsk.kind` and `schedulePauses.cjs` `readPause` already store `kind` with other values, and the member is not needed |
| Advisor change 4 (outside-server repeat) | ADDRESSED by MC-16914: a warning in the note, no block, no live check |
| Advisor, order in `stepWaiting` | ADDRESSED: own section, T10, M29 |
| Advisor, wording of invariant 3 | ADDRESSED: invariant 3, T13 |
| Advisor, three `RunPart` traps | ADDRESSED: refactor section, T15, T13, T6 and T7 |
| Advisor, reason for `continue` | ADDRESSED: mechanism section |
| Advisor, Stop | ADDRESSED by MC-16918 |
| Grill 1, 2, 3, 4, 5, 6 | ADDRESSED: MC-16914; derived line on MC-16910; derived line on MC-16911; MC-16915; MC-16916; MC-16917 |
| Grill, three untrue strings | ADDRESSED: string table |
| Grill, Deny seen late | ADDRESSED: known limitation |

## Premises

| Premise | Status and source |
|---|---|
| Recorded call uses its own loop, ceiling false, no services, one `callTool` | REOPENED, `scheduledRun.ts` `runResume` |
| `produce` touches the ticket only through `noteAttempt` and `deliverNode`'s verdict | REOPENED, `scheduledRun.ts` `produce` |
| Order of `stepWaiting`; one claimed entry per pass; a kept finish takes the listed claim | REOPENED, `stepWaiting`, `resumeWaiting` |
| A stopped run sends a finish after an unclear create | REOPENED, `pausedCall.ts` `createPauseApprover` |
| `validEntry`: unknown state is `unreadable`, kept, counted, refused by every route; unknown members survive rewrites | REOPENED, `schedulePauses.cjs` `validEntry`, `liveEntry`, `finish`, `remove`, `stored` |
| An unknown `needs` token makes a record `unreadable`; `has` only checks that the file is there | REOPENED, `scheduleOutbox.cjs` `validNeeds`, `classifyRecord`, `has` |
| The 0.1.6 page drops `run` when it reads an entry and lands only its own call | REOPENED, `pausedCall.ts` `readStoredEntry`, `landingHeader` |
| Unreadable records reach the page as `unreadable` and are held | REOPENED, `nodeIntakeHost.ts` `itemOf`, `scheduleIntake.ts` `handle` |
| `deliver` in the intake is `showReport`; it dedupes by id, slot, instant, state and time | REOPENED, `scheduleIntake.ts`, `scheduleRunEvents.ts` |
| The notice listener stays silent for `stopped` and `paused`, looks up servers for `interrupted` and `not-delivered`, holds notices while hidden | REOPENED, `runNotices.ts` |
| The ledger entry of a schedule can be read without an arm hash and without a write | REOPENED, `scheduleClaimPort.ts` `snapshotInStateFile`, `stateFileRunViews` |
| The poll obeys any mark that names a held slot; the mark is written only for a claimed slot; settle removes only a matching mark | REOPENED, `nodeRunnerPoll.ts`, `scheduleStateNode.ts` `nodeMarkStop`, `scheduleState.ts` `removeMatchingStopMark` |
| The run's format, own connections included, comes from `scheduleRunModel`; runner and card preview both derive it | REOPENED, `scheduleRunTarget.ts`, `scheduledRun.ts` `readItem`, `runCommands.ts` `runArmHashOf` |
| Ceiling is asked last in `folderTierEligible` with the binding at hand, and again before the cover; a no leaves `no-row`; four reasons reach the approver | REOPENED, `folderTier.ts`, `toolAuthorize.ts`, `unattended.ts` |
| Operation, normalized paths and canonical arguments are known only after the preview | REOPENED, `toolAuthorize.ts`, `folderApproval.ts` |
| A scheduled run refuses instruction files instead of asking | REOPENED, `unattended.ts` `unattendedGate` |
| The window draws `notes` one by one; the "Always" note comes from `changesNote` | REOPENED, `ToolApprovalPrompt.svelte` |
| Extra step members are kept when a turn is stored | REOPENED, `conversationModel.ts` `Step`, `cutStep` |
| Harness preset is `gpt4o` | REOPENED, `scheduledRunHarness.ts` |
| Tested notes and formats | REOPENED, `p0.mjs`, `RESULTS.md` |
| Undo and audit id come from id, slot, slotAt | REOPENED, `schedTools.ts` `schedRunId`, `unattendedRun.ts` |
| Adapters await tool calls one by one | INHERITED from r1 (call sites read there, loop bodies inferred) |
| No release holds pauses yet | INHERITED from the advisor's check; 0.1.6 is expected to be the first |
| File overlap with other tickets | INHERITED FROM SIZING |

## Open items

For the Orchestrator to confirm. The plan goes ahead with the first reading of each. None blocks.

1. **Reach of the notice.** The rule "went on, and landed without a reply" also shows "Scheduled run failed" when question 2 or 3 got no answer in time. MC-16916's title covers that case. MC-16912 does not speak of a notice. If it is not wanted, the rule also asks for `noReply`, and T40 changes by one row. Proposed: derived from MC-16916, no ruling.
2. **Release order.** When 0.1.6 is tagged, compare its `schedulePauses.cjs`, `scheduleOutbox.cjs` and `pausedCall.ts` with ccac28944. If they differ, T20's two files and T39 use the tag.
3. **Translator.** The seven locales need the final English strings of stages 6, 12 and 13 before stage 14.

## Artifacts

This file only. No scratch files, no repository change.
