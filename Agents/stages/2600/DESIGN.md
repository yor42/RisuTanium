STATUS: PLAN READY

# #2600 (durable pause, stage B1): design revision 3.4

Written by a fresh designer. It replaces DESIGN-r3.3.md and can be read without it. It answers Gate 1 round 3 (GATE1-r3.md) in the direction of ADVISOR-g1r3.md, under MC-16416 to MC-16419. `DISPOSITIONS.md` beside this file says how each finding was answered, and where the advisor's 14 rules needed a correction. Source snapshot: worktree `pauseb1` at 4e467adfe. Method: reading, and three small experiments in `d34/`. No build and no test was run.

Labels: READ = opened at 4e467adfe. RAN = executed. INFERRED = reasoned from READ facts. SC = `src/ts/process/utility/schedules`, MCP = `src/ts/process/mcp`, TA = `MCP/toolAuthorize.ts`.

## Changed since r3.3

Everything not listed here is unchanged.

| Section | Change |
|---|---|
| Requirements, 14 | MC-16416 to MC-16419: no wait for the live check, R12, R13 |
| Prerequisite | New: what this plan needs from #2940, and what #2940 should know |
| 10 | Rewritten from the shape of an ordinary run. An approved call is tried once, the claim comes before the slot and the loop, and every exit after the claim ends the entry. Exits table, budget table |
| 5, 6, 8 | A `once` is refused while the assistant's folder is off. A stored `epoch` is never null |
| 7 | Rows for a claim whose answer was lost and for a confirmed claim; the runner remembers one of two things per entry |
| 11 | New reason `unavailable`; three rows of the outcome table |
| 13, B2 handover | The weak case of the live check; `unavailable` and `pause-folder-off` |
| Invariants | 2, 4, 14 |
| Scenarios | S6, S19 changed, S20 new |
| Tests | Changed: P6, R4, R9, R14 to R18, R20, R21. New: P14 |
| Mutants | Gone: M14, M74 to M78. Changed: M51, M52, M63, M64. New: M84 to M92 |
| Risks | The retry and "stuck approval" entries are gone; four entries are new, one of them a server fault that exists today |

Section 10 before and after: 99 to 85 lines, 11.6 to 9.9 KB, 44 to 38 rules (list in `DISPOSITIONS.md`), although 22 of the lines are the new budget. What the runner remembers per entry: claim id, dispatched or not, header and time of the last try, now claim id or header.

## Summary

1. The Node server keeps one small file per waiting call. The runner creates it and the paused run ends. A signed-in page answers it. The runner claims it durably, then runs the recorded call once through the normal `callTool` gate.
2. The only call that can wait in B1 is a folder write in the assistant's own Node folder that no saved permission covers.
3. A resumed call never uses a saved permission. It always reaches the approver, which compares the recorded arguments and the file's hash.
4. The approval is written to the approval log, and that write is awaited, before the call may go.
5. A revoke voids an approval through the server's own revision counter of the grants file, plus the folder-switch epoch. A deny is final.
6. Every end of a pause lands one outbox record, which becomes the scheduled prompt plus a no-text assistant turn. It names the file path, never the content. A restore gives one notice instead.
7. An approved call is tried once. If it cannot start, the conversation says so and why, and nothing is tried again (MC-16417).
8. `pause` cannot be read in production until B2 supplies one seam, so B1 is inert when merged and the format can still change until B2 ships.
9. Size: about 1,160 application lines in 17 files (3 new) and about 1,750 test lines (r3.3: 1,200 and 1,900). Estimates, not measured. #2940 is not in them.
10. No product question is open. The build starts after this review passes (MC-16416) and after #2940 is merged.

## Requirements and scope

| # | Requirement | Ruling |
|---|---|---|
| R1 | A scheduled run whose policy is `pause` stores the call that needs approval and ends. The call has not run. | MC-14708, #2600 |
| R2 | A signed-in page can answer once or deny. The runner key cannot answer. | #2600 |
| R3 | An approved call runs exactly as recorded, at most once, after a durable claim, with every check applied and its approval logged first. | MC-14708 |
| R4 | A revoke voids an approval that was given before it, also one that reaches the server later. The call is asked again. If the runner had already claimed the call, it ends as `refused`. | MC-14704, MC-14243 |
| R5 | No answer in time counts as deny and is reported once. Default 24 h; the schedule may set 1 h to 7 d. | MC-14702, MC-14705 |
| R6 | A change approved in time but not started by the deadline does not run. | MC-16415 |
| R7 | A saved deny is final and never submitted to the gate. Its step reads `denied`. | MC-14821 |
| R8 | A restore discards every pause, with one notice each. | MC-14702 |
| R9 | Later slots run normally and may pause. At most 8 pauses exist; one more is a deny, reported once. | MC-14706 |
| R10 | The scheduled prompt and the no-text assistant turn land together at the tail. The step holds the file path and no argument text. | MC-14709, MC-14822, stored-step contract in `conversationStore.ts` |
| R11 | Pausing a schedule ends its waiting call, which never runs, and the conversation shows that. | MC-16414 |
| R12 | An approved change that cannot start is reported right away, with the reason, and not tried again later. | MC-16417 |
| R13 | The server refuses an approval while the assistant's folder is off. Nothing is stored and the question keeps waiting. | MC-16419 |

User workflow, complete only with B2: a scheduled run stops at a file change; the user sees it, approves or denies; the change is made once or not at all; the conversation shows which.

Boundaries:
- Node runner only. Android and desktop do not run tool-marked schedules (READ, `scheduledRun.ts` static reasons).
- Out of scope: answer screen, card choice, wording, system notification (#2601, B2); continuation after the call (#2602, B3); desktop host and spawn (#2603).
- The live check is done and the maintainer decided to build (MC-16416). Its results are for #2602 (section 13).

Rejected alternatives:
- **The page runs the approved call itself.** Rejected. If the phone tab closes during the write, the outcome is uncertain. A claim held by a page needs its own liveness rule. B3 could not continue the task without a runner. MC-14708 already has the run submit the call.
- **One document for all pauses.** One bad entry would block the others.
- **Inode, time and size of the grants file** (r3). Not exact, see B-3.
- **A new `pause` value in `UnattendedPolicy`** (r3). Not needed: the gate path opens on "unattended and an approver is set". Reports, `policyAnswer`, `raiseException` and `readToolsMember` then stay unchanged.

## Prerequisite: #2940

#2940 (MC-16418) gives the runner page's folder requests a time limit. It is its own PR, merges before B1, and is not in this plan's files or size. This plan relies on exactly this:

1. On the runner page every request that `folderBackendNode.ts` sends is aborted when it passes the limit of about 30 s, so its connection is free again.
2. The limit covers the whole request, reading the answer included.
3. A read that meets it answers as a failed read does today (`io`; the switch reads as off), a write as `unknown`.

If the merged #2940 differs, section 10's budget and R16 and R20 are checked again before the coder starts.

**Can a legitimate folder operation of the runner take longer than 30 s?** Yes, in rare cases (READ `workspaceFs.cjs`; speeds RAN on one local disk, `d34/speed.mjs`). #2940 needs this answer too.

| Operation | Bound in the server | Passes 30 s when |
|---|---|---|
| `check`, `bound`, `list`, `walk`, `read-many` | `bound` reads memory; walk 5 s; read-many 16 MiB; a listing stops at its cap, but reads the directory's names first | in practice only behind another operation in the queue |
| `hash`, and the hash check inside a replace or a move | none: the whole file is read, whatever its size | the file was put there by hand and is very large: about 11 GiB at 373 MiB/s, about 350 MiB over a 100 Mbit/s mount (INFERRED) |
| The first growing write of a folder after a server start | none: every file is counted, also those added by hand; twice if the count says that the folder is full | about 80,000 to 130,000 files at 0.22 to 0.38 ms each; far fewer on a slow network share. The cap of 10,000 files binds only the app |
| Any of them | one queue per folder, no limit on waiting | an attended operation of the two kinds above runs first |

- 30 s is right, and nothing unsafe follows. A read that meets the limit ends as a failed read. A write that meets it is `unknown`, which existing code already reports as an error, and the server still finishes it; the next write is quick, because the count is kept. B1 never repeats it.
- `nodeWorkspaceAvailable` also awaits `nodeCaps()`. That request is in `nodeStorage.ts`, has no limit, and a failed first read is remembered for the page's life, so every later run has no folder tools (READ). It does not touch the folder, so a dead mount cannot hold it. #2940 may want to include it.

## Approach and stages

### 1. Where a run may pause (TA)

TA:1053 refuses an uncovered folder write of an unattended run. TA:1155 refuses anything left. Both return before the ask. All edits below apply only when `unattendedRun !== undefined`, so attended use does not change.

1. At :1053, compute the tier reason as today. If the root has an approver, the folder plan is ok, and the reason is `no-row`, `change-limit`, `no-undo-copy` or `runnable-name`, remember the reason and continue. Otherwise return as today. `log-unwritable` is never pausable.
2. At :1155, refuse as `class` only when no reason is remembered.
3. The existing request building, the arguments-unchanged check and `askApprover` follow. `LoopAsk.call` gains an optional `pre` = `binding.preHash` (the text `absent` for a new file, else the SHA-256; READ).
4. The existing `stopped()` check runs first. So an abort during the approver ends the call as `stopped`.
5. The approver refuses: answer `unattendedRefusal` with the remembered reason, so it is counted and reported as today. Not the generic `policyRefusal`.
6. The approver says `once`, in the unattended branch only, in this order:
   1. `await appendAuditAwaited({ dec: 'once', src: 'dialog', ... }, signal, { dropOnAbort: true })`. False: check `stopped()`, then answer `unattendedRefusal(..., 'log-unwritable')`.
   2. Compare the arguments with the previewed ones again.
   3. Run `gateUnattendedCall` once more, as `decideServiceCall` does (READ, TA:588-618).
   4. If step 2 or 3 refuses, or the run was stopped, `await appendAuditAwaited({ dec: 'revoked', src: 'dialog', ... })` without the signal, then refuse. This is what the same function does, so the log never shows an approval alone for a call that did not go.
   5. `recordFolderApproval`, then `goVia('dialog')` without a second log entry.

What is left when the log step fails (READ, `toolAudit.ts`):
- The write fails: nothing ran and the entry is removed.
- The run is stopped during the write: nothing ran. `dropOnAbort` takes the entry out unless its bytes were already being written; then the log shows an approval whose step says `stopped`.
- In both cases the claim is spent. The record says `refused`, or `stopped`. Attended use keeps the debounced log.

**Reader of the log (G1-6).** `auditShowsRunWrite` decides whether an imported scheduled reply says "Undo is gone" once its journal entries are evicted. It counts only `covered` and `auto-create` (READ). It must also count `once`, and a `revoked` folder-write entry must take one back, as `letThrough` in `scheduleToolReport.ts` already does for servers. It is asked only for scheduled run ids, so attended approvals do not change.

### 2. No saved permission at resume (B-1)

The resume loop, and only that loop, sets `authorityCeiling = () => false`. Checked against every reader of the ceiling (READ):

| Reader | Effect on the resume | Effect on the first run |
|---|---|---|
| `folderTierEligible` | tier is null, so the whole tier block is skipped: no row lookup, no limit, no cover, no count | none, ceiling unset |
| TA auto-create of a new file | not taken; reaches the approver | none |
| view offers (`offerAlways`, `offerRun` and related) | absent from the view | none |
| `folderDeleteSwitch.ts` | deletes are not in scope of a scheduled run | none |

Consequences:
- `tierSpent` and `auditBroken` stay false, so a pause made for `change-limit` arrives at the resume as `no-row`. Both are pausable, so it reaches the approver.
- A permission given while the call waited is not consulted. The approval is what lets the call run, and no saved allowance is counted down.
- This is why the awaited log entry of section 1 is needed: no cover writes one.

### 3. Reading the choice

- `runOnExceptionOf` stays as it is. It answers `deny` for `pause`, so the card, reports and policy keep `deny`, as 0.1.4 does.
- `scheduleRunRule.ts` gains `runPauseOf(raw)`: null, or `{ hours }` when `onException` is `pause`. `hours` comes from the additive member `pauseHours`, an integer from 1 to 168; absent or invalid means 24.
- The arm hash already covers unknown members (READ, `scheduleArmHash.ts`), so both values are part of what the user confirmed.
- **Production switch (M-10).** `NodeRunnerSeams` gains an optional member `pauses`. Without it `runPauseOf` is never asked and no resume step runs. `bootNodeRunner` does not supply it in B1. This is the pattern of the existing optional `loopFor`. Tests pass the real factory `createNodePauseSeams` to `createScheduledRunner`; there is no test-only branch.
- The factory answers null when `/api/caps` has no `schedulePause`, so an old server gives `deny`.

### 4. Pausing

`LoopRun` gains an optional `approve`, which `unattendedLoopFor` sets on the loop. The pause approver:

1. Answers "refuse" when the run already paused or is posting, when `snapshotArgs(args)` is null, or when the entry is over a cap.
2. Builds the entry once. Usage is the reported usage of earlier attempts, plus the last `usageProgress` value, plus settled sub-task usage. The request has not settled yet, so `reportedEntries` alone would miss it (READ, `usageCapture.ts`).
3. Sets `ctx.pausePosted = true`, then posts, at most 3 tries (now, 2 s, 4 s), never aborted by the run's signal. After a restore it makes no further try. 423, 5xx, a timeout and 409 `schedule-rev` are tried again, as the outbox append does.

| Result of the tries | No cause set | Stop, minutes limit or switch-off meanwhile |
|---|---|---|
| 200 (`stored` or `exists`) | Cause `paused`, abort the run | End the question as `stopped` |
| Definite refusal, and no unclear try before it (cap, too large, other 4xx) | `pausePosted = false`, answer "refuse". The run goes on under `deny` | `pausePosted = false`. Nothing was stored; the run ends as stopped and reports its earlier refused calls as today |
| 409 `schedule-outbox-stale`, or a restore | The run ends `interrupted`, as for a stale append | The same: a restore always wins |
| Anything else, or a refusal after an unclear try | Unclear. The run ends `failed: not-delivered` at once. It never continues under `deny` | End the question as `stopped` |

An unclear create ends the run because a late or half-answered request may still have stored the entry. If it did, the entry is valid and is handled like any other.

**End the question as `stopped`:** one `finish` with a null claim, outcome `stopped`. The runner puts this header in its memory first (section 10, step 1), so a failed try is repeated by later passes. While it is there, no step claims that entry, even if the user approves it. If nothing was stored, the answer is `absent`; a create that arrives even later leaves its question (see risks).

**The run end waits for the create (G1-4).** `askApprover` stops waiting at the abort (READ, `raceAbort` in TA), while the posts go on. So the approver's whole work, the `stopped` finish included, is one promise in the run context. `runClaimed` awaits it after `produce` and before it decides on the report and settles. The ticket is still held, so a page reload waits. The wait is bounded by the tries: about 65 s for four requests of at most 15 s and two pauses, longer only while the server answers "too many requests".

Run end:
- `interruptedCause` maps `paused` to the reason `paused`. No later attempt starts. The ledger settles `failed: paused`; the reason is an open string and an unknown one shows the generic failed text (READ, `runCopy.ts`). A stopped run settles with its own reason.
- A restore always wins over `paused`.
- While `pausePosted` is true the run sends **no** `exception-report`. The page holds an occurrence with both a report and a reply forever (READ, `scheduleIntake.ts`). The entry carries the run's tool rows, Undo reference, server report and usage instead.

### 5. Stored shape

`save/__schedule-pauses/<key>.json`, one file per entry, in the new module `server/node/schedulePauses.cjs`. The write order copies the outbox: temp file, fsync, lease guard, rename, directory sync. `flushed:false` (no directory sync on the platform) counts as written, with a warning. An `exists` answer to create, answer or claim syncs the directory again before its 200, because the first try may have failed exactly there. The outbox has the same gap: an append whose directory sync fails answers 500 although the record is in place (READ, `flushOutcome`). So **one function removes a landed entry**, on every route: it syncs the outbox directory, removes the entry, and syncs the pause directory. If the first sync fails, the entry stays; it is still landed and invisible.

`key = schedRecordKey(id, slot, slotAt, 6)`. Runs use attempts 1 to 3; pages know attempt keys 1 to 8 (READ), so 6 cannot collide and an unreadable record is still found. The landing record uses the same key.

```text
{ "v": 1,
  "epoch", "restoreGen", "storedAt", "expires",       // set or checked by the server
  "state": "waiting" | "answered" | "resuming",
  "question": 1,                                      // set by the server, see below
  "answer"?: { "d": "once"|"deny", "at", "auth"?: { "epoch", "grants" } },
  "claim"?:  { "id", "at" },
  "pause": {                                          // from the runner, checked member by member
    "blob",                                           // the schedBlob, with the usage of section 4
    "arm": { "hash", "at" }, "itemAt",                // itemAt = updatedAt of the schedule item
    "assistant",
    "ask": { "tool", "url", "args", "pre", "summary", "kind", "view" },
    "tools", "external"? } }
```

- `args` is the canonical text of `snapshotArgs`. It parses back to an equal value.
- `question` numbers the question the entry asks now. Every answer must name it. It starts at 1 and goes up by one when an approval was voided.
- `summary` and `kind` are for display only. `summary` is the card's text and holds part of the content, so it is never landed (section 11). `view` is for display too, except its Undo offer (`view.folder.undo`), which the resume compares.
- The class of the call is not stored. Only `folder-write` can reach the approver (READ, `unattendedGate`), and the gate classifies the call afresh at the resume.
- `tools` is always stored, also with 0 calls, so that the landing raises `ran` in one place and needs no second source for its policy. Undo does not depend on it: the page derives the run id from the turn id, and attempt key 6 is inside its range of 1 to 8 (READ, `scheduledReplyRun`).
- `answer.auth` is stored for a `once` only. `epoch` is the folder-switch epoch of the assistant, never null here, because an approval is refused while the folder is off (section 6). `grants` is the server's revision of the grants file.
- Never stored: keys, headers, connection URLs, grants, tool output, folder root names. `ask.url` is `internal:folder`.
- Create carries the restore generation the run read before its claim (`ctx.restoreGen`). The server refuses a different one with 409 `schedule-outbox-stale` (M-1).
- Caps: 8 entries that are neither `dropped` nor landed (unreadable ones count); `args` 128 KiB; `view` 64 KiB; `blob`, `tools` and `external` together 28 KiB; request 256 KiB. The runner fits the last group with the existing `fitHeader` and `fitExternalHeader`, with a 4 KiB placeholder for `call`, so the landing header always fits its 32 KiB line.
- Expiry is `storedAt` plus the hours sent, clamped to 1 h to 7 d, on the server clock only.
- Unknown members are kept on every rewrite.

Class of an entry, computed on read:

| Class | When |
|---|---|
| landed | its key is in the outbox. Every pause route treats it as absent and removes the file with the function above |
| `dropped` | the epoch or `restoreGen` differs, or the schedule file is absent |
| `unreadable` | another `v`, another `state` or a broken shape. Kept byte for byte, never acted on |
| `live` | otherwise |

If the schedule file itself is unreadable, no entry is acted on and nothing is dropped.

### 6. Routes

`/api/caps` gains `schedulePause: 1`. All routes use the schedule limiter, `noStore` and authentication before the body.

| Route | Key | Effect |
|---|---|---|
| `POST /api/schedule/pauses` | runner | Create. Same key with the same `pause` answers `exists`; a different one 409. |
| `GET /api/schedule/pauses` | runner or viewer | List. Each entry with every stored member except `ask.args` and `ask.view`, plus its key, class, `expired`, and `voided` for a `resuming` entry. An `unreadable` one gives only key and class. An `answered` entry with a voided approval reads as `waiting` (section 8). |
| `GET /api/schedule/pauses/:key` | runner or viewer | One entry in full, plus the same computed members and `auth`: the values of now, which an approval must send back. `auth.epoch` is null while the folder is off. |
| `POST .../:key/answer` `{question, d, auth?}` | **viewer only** | `waiting` to `answered`, only before `expires`, only when `question` is the current number and, for `once`, only when `auth` equals the values of now. The same number and answer again is `exists`, also once the entry is `resuming`. While the assistant's folder is off, or its switch cannot be read, a `once` gets 409 `pause-folder-off`: nothing is stored and the entry stays `waiting` (MC-16419). This is asked before `auth` is compared. Anything else 409; no entry 404. A missing `question`, or a `once` without `auth`, is 400. |
| `POST .../:key/claim` `{claim}` | **runner only** | `answered` with `once` to `resuming`, only before `expires`. The same claim id again repeats the expiry check, then answers `exists`. Any other state, a deny and a voided approval: 409 `pause-state`. |
| `POST .../:key/finish` `{claim, header}` | **runner only** | Appends the landing record, then removes the entry, in one synchronous turn. `claim` must equal the stored claim, or be null for `waiting` or `answered`. `header.key` must equal the entry's key, the kind must be `reply`, `needs` must hold `paused-call`, and the body must be empty. `call` with `denied` and `user` needs a stored `deny`. A mismatch of claim or answer is 409 `pause-state`. |
| `DELETE .../:key` | **viewer only** | Only a `dropped` entry, after its notice. |

- Runner routes check `isRunnerKey` again inside the synchronous turn, as the outbox append does (READ).
- **Class check.** Answer, claim and `finish` act on `live` entries only. An `unreadable` entry gives 409 `pause-state` on all three. A `dropped` one gives 409 `pause-state` on answer and claim, and 409 `schedule-outbox-stale` on `finish`, so the runner drops its header.
- **Answer, claim and the full read run inside `withRevisionTransaction`** (improvement 1). The server raises a revision and takes it back, after a failed log write, inside that queue (READ, `server.cjs`), so none of the three can see a number that is taken back later. Otherwise a page could be shown such a number, and a later real revoke could reach the same one. The listing stays outside: there it can only make a claimed call end as `refused`, never let one run. The module gets the queue and the counter as functions.
- **Landed rule (M-5).** If the outbox holds the key, `finish` removes the entry and answers `exists`, or 500 when the outbox directory cannot be synced. If only the removal fails, `finish` still answers 200: the entry is landed and invisible, and a later route removes it. The outbox **consume** route releases the entry too: after all its own checks have passed and when the record exists, it first removes an entry with that key (the function of section 5), then the record. If that fails it answers 500 and leaves the record. A refused consume, or one that finds no record, never touches an entry. So the record can never leave while its entry stays, and no start-up sweep or memory set is needed.
- If the entry is gone and the outbox does not hold the key, `finish` answers `absent` and appends nothing.

### 7. State table

"Durable" means written and synced before the caller gets its 200.

| From | To | Who, route | A crash at this point leaves |
|---|---|---|---|
| none | `waiting` | runner, create, before the run ends | Before: no entry, ledger `interrupted`, the call never ran. After: a valid entry; the ledger may read `interrupted` instead of `paused`. |
| `waiting` | gone, record `stopped` | runner, finish with a null claim, when the run was stopped during the create | A valid question that the user can deny. Nothing runs without an answer. |
| `waiting` | `answered` | viewer, answer; a `once` only while the folder is on | Before: still waiting. After: a later pass handles it. |
| `answered` (once) | reads as `waiting`, next question | nobody writes it: a revoke changes the authority (section 8) | Nothing to lose. |
| `answered` (once) | `resuming` | runner, claim, before `callTool` | Before: still answered. After: dead claim. |
| `resuming`, own claim whose answer was lost | the same, claimed again with the same id | runner, claim | Dead claim. |
| `resuming`, own claim whose answer was lost, and expired, voided or the schedule changed | gone, record `denied` or `refused` | runner, finish with the stored claim id | Dead claim. |
| `resuming`, own confirmed claim, its one try is over | gone, one record: the outcome of the call, or `refused` or `stopped` if it was not dispatched | runner, finish | Before: dead claim. Between append and removal: landed. |
| `resuming`, dead claim | gone, record `error` | runner, finish with the stored claim id | Still `resuming`; the next pass ends it. **Never run again.** |
| `waiting` or `answered`: denied, expired, or schedule changed | gone, record `denied` or `refused` | runner, finish with a null claim | Unchanged, decided again. |
| any | `dropped` (computed) | a restore or a replaced schedule file | Same as the restore. |
| `dropped` | gone | viewer, delete | The notice may show twice, never zero times. |

What each state does on each event. A lost response is always safe to repeat with the same bytes.

| State | Deadline | Schedule paused, edited, deleted | Revoke | Restore | Runner page reloads | Lost response |
|---|---|---|---|---|---|---|
| `waiting` | `denied`, `expired` | `refused`, `schedule` | nothing to void. An approval shown before the revoke and arriving after it: 409 | `dropped` | stays | create: `exists` |
| `answered`, once | `denied`, `expired` | `refused`, `schedule` | reads as `waiting` | `dropped` | stays | answer: `exists`; after a revoke 409, never a new approval |
| `answered`, deny | `denied`, `user` | `denied`, `user` | no effect | `dropped` | stays | answer: `exists` |
| own claim, answer lost | `denied`, `expired` | `refused`, `schedule` | `refused`, `revoked` | `dropped` | dead claim | claim: same id again |
| own confirmed claim, not dispatched | none, the try ends by itself | `refused`, `schedule` if the stretch or the gate sees it, else none | `refused`, `revoked` | `dropped` | waits for the hold | finish: retried |
| own claim, dispatched | none, the call has begun | none | none, in flight (MC-14243) | `dropped`; the call may have run | waits for the hold; after it, dead claim | finish: retried |
| dead claim | `error` | `error` | `error` | `dropped` | `error` | finish: retried |
| `dropped` | none | none | none | stays `dropped` | stays | delete: retried by the next drain |
| `unreadable` | kept on purpose, never acted on (invariant 10) | same | same | same | same | none |

With the global switch off nothing is claimed; entries stay until the switch is on again, and an expired one then ends. A second runner page sees the first page's claim as dead (next paragraph).

**Whose claim (M-4).** Between passes the runner remembers one of two things per key: the id of a claim that got no clear answer, or a landing header still to deliver. `finish` always sends the claim id the listing shows, or null when it shows none. A remembered id: claim again with the same id, or end the entry if it can no longer run. A header: only retry `finish`. An id it does not know is dead. What it knows about a key is forgotten when the header is dropped or the listing no longer has the entry. If a second runner page ends a claim that is still running, the first page's `finish` finds nothing and appends nothing; the call still ran only once.

### 8. Revocation, without page cooperation (B-3)

- `grants` = `revisions[hex('consent/workspace-tool-grants.json')] ?? 0`. `server.cjs` injects it as a function. It and the switch epoch are read in the same synchronous turn as the write or comparison. Together they are `auth`.
- A `once` is **voided** when either value differs from the one recorded with it. A deny is never voided: it is final (MC-14821), and a revoke has no reason to undo it.
- **An `answered` entry with a voided `once` reads as `waiting`, with no answer and `question` one higher.** One function in the module does this after every read, for every route. The next answer writes the new number. Nothing is written when the revoke arrives. A voided approval cannot become valid again, because the revision only rises and a switch epoch never returns.
- **An approval carries what the page was shown (G2-2).** The full read gives `auth`, and `once` must send the same values back. If a revoke came in between, they differ and the answer gets 409. So an approval given before a revoke never counts after it, whether the request was stored, lost, repeated or late. A deny carries nothing: it is safe at any time.
  - Compared with a B2 rule alone ("the page never repeats an answer by itself"): that rule leaves open a request that is delayed on its way, or sent again by the browser or a proxy, and no B1 test can hold it. Carrying the values costs about 10 lines and closes these cases on the server.
  - What it costs: any write of the grants file between showing and answering also asks the user to look again. An "Always" answer needs one more read (handover, item 4).
  - While the folder is off no approval is taken at all (section 6), since turning the folder on gives a new epoch and would void it.
  - What it leaves to B2: a page that fetches new values and sends them without showing the entry again (handover, item 5).
- `question` alone does not give this protection, because an approval that was never stored leaves the number unchanged. It names the question for B3 (section 13) and tells the page that the user is asked again.
- A `resuming` entry is never read as `waiting`: its call may already have been dispatched. A revoke after the claim ends it as `refused`, `revoked`: found in the listing when the answer to the claim was lost (section 10, step 3), and otherwise by the approver's fresh read.
- Every way to change the file raises the counter before the content changes (READ, `server.cjs`):

| Path | Result |
|---|---|
| write, checked write, upload commit | revision raised and saved first |
| remove, checked remove | raised |
| remove with `retire` | **not possible for this key**: `parseRetire` accepts only names under `store2/` |
| upload with `ifAbsent` that kept the old file | no change, so no void, correctly |
| server restart | read back from snapshot and log; the server refuses to start if they cannot be read |
| 0.1.4 server running in between | same code, so it raises the same counter (`git diff` of `server/node` is empty) |

- Every "Always" revoke that removes something, revoke-all and a workspace removal write that file (READ, `toolGrants.ts`). Turning the folder off changes the switch epoch (READ, `workspaceState.cjs`).
- An added permission voids an approval too. Telling an addition from a removal would need the file parsed. The cost is a second question. The window is the time until the claim: one runner pass, longer while the runner is away, saving is parked, the conversation is busy or the outbox is full.
- The resume approver reads the entry again after the gate checks. A revoke between claim and ask means the call does not run. A revoke after that read counts as in flight (MC-14243); a folder switched off is still refused by the server at the operation.
- Disarming or saving the schedule changes `arm`. Turning the global schedule switch off is not a revoke: the runner stops and the entry waits until it expires.

### 9. Pausing the schedule (MC-16414)

The runner sees `paused` on the item and ends the entry as `refused`. One gap needs a small change: `setSchedulePaused` leaves `updatedAt` as stored, and a pause leaves the arm untouched (READ). So "pause, then resume the schedule" between two runner passes, or while the runner is off, would leave no trace, and the old call could run.

Correction: when `setSchedulePaused` sets `paused: true` on an item whose action is `run`, it also raises `updatedAt`, with the rule `updateSchedule` already uses. The entry stores `itemAt`, and a different value ends it as `refused`. `updatedAt` is outside the arm hash, so nothing is disarmed. Reminders are excluded, because their ledger keys on `updatedAt`.

### 10. Resuming

A resume is an ordinary scheduled run whose work is one recorded call. `handleDue`, `runClaimed` and `produce` in `scheduledRun.ts` give its shape: look, claim, one synchronous stretch, work, deliver, release. It needs the `pauses` seam and a known baseline stamp. It differs only here:

| Stage | Ordinary run | Resume |
|---|---|---|
| Place in the pass | the due slots; a claimed run ends the pass | before the due slots; the pass then goes on to them |
| Read once per pass | the list, `port.snapshot` | the pause listing, `port.snapshot` for its schedules, whether the outbox is full |
| Look | a skip goes to the ledger, a wait leaves the slot due | steps 1 to 6 |
| Hold | registered when the claim is granted | taken just before the claim is sent, so no reload comes between a stored claim and its answer. Dropped when nothing was claimed, which starts no pass (READ) |
| Claim | the ledger | the claim route, one request per entry, until one is claimed. The pass claims no other |
| Stretch, no `await` | abort cause, seal, the item again, saving, restore, `startUtilityRun` | the abort cause, the check again, `startUtilityRun` |
| Work | `loopFor`, then model requests | `loopFor` without services, with `tokensLeft: null`, the approver below, the refusing ceiling (section 2) and an `onStep`. Then one `callTool(tool, JSON.parse(args), { mcpURL: 'internal:folder', toolLoop })`, and no model request |
| Deliver | `append` after `run.end()`, for 240 s or the rest of the minutes limit | the same with `finish`, at least once. The header is built once and kept in memory until it is answered |
| End | settles the ledger; ends run, timer, keep-alive | no ledger; the same, and drops the hold |

**Before the claim**, each entry takes the first step that applies, steps 2 to 6 only when its class is `live`. If the state document cannot be read, or the global switch is off, only step 1 runs.

1. A landing header is in memory: `finish` again, nothing else.
2. A claim the runner does not know: `error`, `interrupted`.
3. Denied: `denied`, `user`. Past its deadline, also when approved in time: `denied`, `expired`. An own claim whose approval is `voided`: `refused`, `revoked`.
4. The check says `refused`: `refused`, `schedule`.
5. Not approved, or the check says `later`, the conversation is busy or the outbox is full: leave it untouched.
6. Otherwise claim it. The entries come in the order of their answers.

Steps 2, 3, 4 and 6 first read the entry in full, because the record needs the path from `args`; without an answer the entry stays untouched. Steps 2 to 4 `finish` with the claim id of the listing (G1-3) and keep no header: nothing ran, so a later pass decides again.

**The check** is one synchronous function over the page's memory and the arm that this pass has read. It says `later` first: saving is parked or stopped, or a restore is in progress or sealed, so that memory may be out of date. Then `refused`: the schedule is deleted, paused or disarmed, or its arm has tools or files off; `arm.hash`, `arm.at`, `itemAt` or the assistant differs; the item's `input` is not the one the arm was read for; the conversation is gone or read-only; the preset is gone; the runner's stamp differs from the one in `blob`. Otherwise `ok`.

**After the claim, the entry ends in this try** (MC-16417). Every exit builds a header, a throw too. A later pass inherits only that header, or the id of a claim that got no clear answer.

| Exit | Slot taken | Claim made | Entry afterwards | Record | Next pass started by |
|---|---|---|---|---|---|
| E1 left untouched | no | no | as before | none | timer, at most 60 s |
| E2 ended by step 2, 3 or 4 | no | no new one | gone; as before if `finish` got no answer | see the step | timer |
| E3 claim refused (409) | no | no | as before; the next listing shows why | none | timer |
| E4 claim without a clear answer | no | not known | as before, or `resuming` with this id. The next pass claims it with the same id, or ends it by step 3 or 4 | none | timer |
| E5 stretch not passed | no | yes | gone | table below | timer |
| E6 no loop, the recorded tool not in it, or the call ended before its dispatch | yes | yes | gone | table below | the released slot, at once |
| E7 call dispatched | yes | yes | gone | table below | the released slot, at once |
| E8 `finish` of E5 to E7 not answered in its window | as there | yes | `resuming`, header in memory: step 1 of later passes | the same, later | as there |
| E9 page dies after the claim was stored | either | yes | `resuming`, a dead claim: step 2 of the new page | `error`, `interrupted` | the new page |
| E10 restore after the claim | either | yes | `dropped`; `finish` answers stale | none, a notice | as there |

After E1 to E4 the pass asks the next entry, after the others none. A slot is taken only after a confirmed claim, and no exit after that leads back to a claim. So eight entries take at most eight slots and the runner cannot spin (G2-1).

**The record** is decided by the resume owner, first row that applies. The step is not copied blindly: the gate reports a refusal as `denied`, and `dispatchOutcome` says `stopped` for an aborted signal before it reads the client's result (READ).

| Case | Record |
|---|---|
| Dispatched (`executedTool()`), step `ran`, `error` or `refused` | the same |
| Dispatched, step `stopped`, or none reported | `error`, `interrupted` |
| The run or the hold was aborted, or a readable state document says that the switch is off (G3-2) | `stopped` |
| The stretch or a readable arm shows a changed schedule, or tools or files off | `refused`, `schedule` |
| The approver refused | `refused`, `mismatch` or `revoked`; `unavailable` if it could not read the entry |
| The authority had no clear answer; `later` or no slot in the stretch; no loop or no recorded tool; a throw | `refused`, `unavailable` |
| The gate refused | `refused`, with the gate's reason, else `unavailable` |

**Repeats inside a try.** `readAuth` and the approver's read of the entry are tried three times (now, 2 s, 4 s) while they get no clear answer and the run is not aborted. `readAuth` notes which answer it got, because the gate says `tools-off` for a failed read too (READ). Folder requests are not repeated. The resume sets no time limit of its own on the loop build or the call and never leaves one behind: each folder request ends by #2940.

**The approver** answers `{once, user}` only if tool name, URL, canonical argument text and `pre` equal the recorded ones; the fresh card offers Undo if the stored one did (`view.folder.undo` is `available`; the user approved a card that promised it, G1-12); and a fresh read shows this claim, class `live` and `voided: false`. Anything else is `{deny, policy}`. Not compared (M-6, G1-10): summary, kind and the rest of the view, which follow from the arguments; the class, which has one possible value; the assistant, which the stretch has just checked.

**A header in memory** (step 1, a try, section 4) is dropped after 200 (stored, `exists` or `absent`) or 409 `schedule-outbox-stale`. Every other answer keeps it: 409 outbox full, `schedule-rev`, `pause-state`, 423, 5xx, any other status, a timeout. The hold (new `nodePauses.ts`) uses existing registry calls: `recordGrant(ticket, true, abort)`, `dropGranted`, `leaveInFlight`, plus the runner's ticket map.

**Budget:** everything that can wait, repeat or be remembered. A schedule request ends after 15 s, a folder request after 30 s (#2940).

| What | Pace | One repeat holds or writes | One entry | Eight entries | Eight, over eight assistants |
|---|---|---|---|---|---|
| Listing, state document, outbox status | once a pass | one request each | 3 a pass | 3 a pass | 3 a pass |
| Steps 1 to 4 and 6 | one step per entry and pass, until answered | at most two requests, one after the other | 30 s a pass | 240 s a pass | 240 s a pass |
| Run slot, and the pass its release starts | once per entry and page life, one per pass | slot, keep-alive, minutes timer | 1 | 8 | 8 |
| Loop build | once per try | one `readAuth`, then two folder requests | 1 | 8 | 8 |
| Folder requests | not repeated | one connection, at most 30 s | 1 open at a time | 1 open at a time | 1 open at a time |
| `readAuth` (build, gate, after the log entry) and entry read | 3 tries each | one request | 12 | 96 | 96 |
| Approval log | once per try | `once`, and `revoked` if it then did not go; or one `refused` | 2 | 16 of 1,000 | 16 |
| `finish` after a try | 2, 4, 8, then 15 s apart, in its window | one request; the ticket, not the slot | at most 240 s | one window per pass | one window per pass |
| Poll while the ticket is held | every 2 s | one request | during its try | one try per pass | one try per pass |
| Memory of the runner | until answered or gone | a claim id, or a header of at most 32 KiB | 1 | 8, at most 256 KiB | the same |
| A server file call that never returns | one per folder queue | one of the server's four worker threads | 1 | 1 | 8: see risks |

How long one pass can keep the due slots waiting:
- A folder that never answers: quick requests and one folder check, about 31 s. The due slots come before the next entry. Eight such entries take eight passes, about 4 minutes (model of these rules in the real pass loop: 8 slots, 8 records, one folder request open at most; RAN, `d34/run.ts`).
- Every answer just inside its limit: 3 x 15 s + 8 x 30 s = 285 s before the slot; the minutes limit; at most three folder requests to end after the abort (the preview of a move), 90 s; one `finish`, 15 s. Together 390 s plus the minutes limit: 11.5 minutes with the default of 5, inside the 15 minutes of grace. With the maximum of 15 it is 21.5; an ordinary run with that setting already holds the pass for more than 15. "Too many requests" answers add up to 90 s per call, as everywhere (READ, `retryOnRateLimit`).
- Store requests (approval log, Undo journal) have no limit, as in an ordinary tool run.

### 11. Landing

- The record is an ordinary `reply` with an empty body. `needs` is what `recordNeeds` gives plus the new token `paused-call`. The blob is the stored one with the runner's current `stamp`, with `external`, with `tools` (its `ran` raised by one if the call was dispatched, left out when it has nothing to say), and with `call: { name, summary, outcome, reason? }`.
- **`call.summary` is `redactedStepSummary(ask.url, ask.tool, parsed args)`, for every outcome (G1-1).** That is the file path, or empty text. It is never `ask.summary`, which is the clipped argument text (READ, `describeToolCall`) and holds the content. Tool arguments are never stored in a conversation (READ, `storedStep`), and the import does not remove them (READ, `importScheduledPair`), so the one builder of the header must not put them there. `call.name` is `clipToolName(ask.tool)`.
- **Stamp (G1-13).** The intake holds a record with another stamp forever. Every path that changes the stamp also renews the epoch (premise 17), so an entry with an old stamp is already `dropped`. If one is ever missed, the check of section 10 refuses the call, and the record still lands because it carries the current stamp.
- `call` is a **blob** member. `nodeIntakeHost.ts` forwards only `blob`, `needs` and `kind` (READ), so it needs no change. `readBlob` copies named members only, so it learns `call` (M-9).
- The outbox module and the page intake learn `paused-call`. The intake accepts an empty text only when the record names that token and has a valid `call`. It builds `{ content: '', state: 'done', steps: [step] }`. `reason` travels on the step as an extra member, so B2 can word it.
- `importScheduledPair` already takes such a turn (READ). An empty turn is never sent to a provider (READ, `promptTurnsAfter`).
- A deleted schedule or conversation uses the existing discard notice.

| Case | Outcome, `reason` | Runs? |
|---|---|---|
| Approved, all checks pass | `ran`, or `error` or `refused` if the tool answered so | once |
| Denied | `denied`, `user` | no |
| Not answered in time, or approved but not started in time | `denied`, `expired` | no |
| A recorded value or the Undo offer differs | `refused`, `mismatch` | no |
| A revoke after the claim | `refused`, `revoked` | no |
| The folder, the server or the entry gives no answer after the claim, the folder is missing, or the try cannot start for another reason (section 10) | `refused`, `unavailable` | no |
| The log cannot be written, or the gate refuses | `refused`, the gate's reason | no |
| Schedule paused, edited, disarmed or deleted; tools or files off; assistant, conversation or preset gone | `refused`, `schedule` | no |
| Revoke before the claim | none yet: asked again | no |
| Runner died, or lost its memory, after the claim | `error`, `interrupted` ("may have run" is B2's wording) | at most once |
| Stop, minutes limit or switch-off while the question was being stored | `stopped` | no |
| Minutes limit or switch-off during the resume | `stopped` if the call was not dispatched. If it was: what the tool reported, or `error`, `interrupted` when the run was cut off before it reported | at most once |
| Restore | none; a notice instead | no |

### 12. Relation to the schedule machinery

| Mechanism | Rule |
|---|---|
| Ledger | Not used by the resume: a settled slot cannot be claimed again (READ). It keeps `failed: paused`; B2 combines it with the pause list. |
| Day limits | The paused run counted as a run, with its tokens. The resume makes no model request and counts nothing. |
| Minutes limit | Applies to the resume as to a run. |
| Stop command | Needs a `claimed` ledger entry, so it cannot reach a resume. It is one call, bounded by the minutes limit and the global switch. |
| Restore during a resume | The 2 s poll aborts it. `finish` answers stale and the entry is `dropped`. |
| Restore notice | The attended page's existing drain also lists dropped pauses (only when the server has the capability), shows the existing "may not have been delivered" notice once per entry, then deletes the entry. |

### 13. What the B1 format must not block in B3 (#2602)

Constraints only, not a B3 plan.

- **A second pause** of the same occurrence rewrites the same file in place: `resuming` to `waiting`, a new `ask`, `question` one higher, a larger `done`. Never a second key. Two files could not change together, and a crash would give two prompt pairs or none.
- **An old tab cannot approve a later question.** Its answer names the old number and gets 409, also when no permission changed and `auth` is still equal. This is why `question` is in the v1 body now: no v1 data exists yet, and adding it in B3 would need a rule for answers without a number.
- **"The call ran" mark.** B3 adds a state, for example `ran`, with the outcome, written after `callTool` returns and before the first continuation request. A B1 build reads it as `unreadable`, keeps it and never acts on it.
- **Counting and stopping.** The entry holds `id`, `slot`, `slotAt`, `arm` and `restoreGen`, which is enough to name the occurrence. But token counting, Stop and the "running" display need a `claimed` ledger entry, and a settled slot cannot be claimed again. So B3 must add a ledger form for a resumed claim. That is new work in B3 and needs nothing in the B1 file.
- **One landing record at the very end**, under the same key.
- Unknown members survive every B1 rewrite, so `done` can be added without a new `v`.
- **What the live check showed** (`Agents/stages/2600/p0/RESULTS.md`, MC-16416). With a note that names the finished change, no model made it again when the task names the file. The weak case, for #2602: when the model chose the file name itself, OpenAI wrote a second file in 13 of 20 runs (gpt-6.2-sol) and 20 of 20 (gpt-6-luna), Gemini in 1, Claude in 0; the test used an odd file name. After a deny, gpt-6-luna tried again in 5 of 20. OpenAI Chat refused tools with this model's default reasoning effort; whether the app can send another value was not checked.

### 14. Stages and order of work for the coder

One PR, one commit per step. Start after Gate 1 has passed and #2940 is merged into the branch.

1. Server: `schedulePauses.cjs`, routes, capability, revision queue and counter injection, outbox token and consume rule. Tests P1 to P14, O1. P1 needs the pause path of step 4 and is written there; the other P tests may post a create that the real entry builder made, so write that builder (in `pausedCall.ts`) first.
2. Gate: pausable reasons, `call.pre`, refusal mapping, awaited `once`, `revoked`; the log reader in `toolAudit.ts`. Tests A1 to A6, T1. Show A1, A4 and T1 failing on 4e467adfe first.
3. Schedule item: `runPauseOf`, `updatedAt` on pause. Tests U1, U2, C1.
4. Pausing: `pausedCall.ts` (pause approver), run end and its wait. Tests P1, R1 (first half), R6 to R8.
5. Resuming: `nodePauses.ts`, the landing header, the check, the resume step in the order of section 10. Write the page intake of step 6 first if R1, R5 and R10 are to assert the imported turn in the same commit. Tests R1 to R5, R9 to R21.
6. Page: intake and drain. Tests I1 to I3, D1.
7. Guards G1 and R11, then all mutants. Before the PR opens, one manual pass on a local Node server with synthetic data and a scratch build that supplies the seam.

## Expected files

| File | Lines | Change |
|---|---|---|
| `server/node/schedulePauses.cjs` (new) | 345 | store, classes, transitions, the reading of a voided approval, question number, the comparison of `auth`, the refusal while the folder is off |
| `server/node/server.cjs` | 94 | seven routes, capability, revision queue and counter |
| `server/node/scheduleOutbox.cjs` | 30 | `paused-call`, "has this key", its directory sync as a function, consume releases the entry |
| `MCP/toolAuthorize.ts` | 44 | section 1 |
| `MCP/toolAudit.ts` | 8 | `auditShowsRunWrite` counts `once`, less `revoked`; its comment |
| `MCP/unattended.ts` | 8 | pausable reasons |
| `src/ts/process/request/toolLoop.ts` | 5 | `call.pre`; the comment "No run sets it yet" on `authorityCeiling` becomes false and is corrected |
| `SC/scheduleRunRule.ts` | 22 | `runPauseOf` |
| `SC/scheduleStore.ts` | 6 | `updatedAt` on a pause of a `run` item |
| `SC/pausedCall.ts` (new) | 285 | entry, both approvers, comparison, landing header, the record table |
| `SC/nodePauses.ts` (new) | 55 | factory of the `pauses` seam, `hold`, capability |
| `SC/nodeRunnerTransport.ts` | 45 | client calls |
| `SC/unattendedRun.ts` | 12 | takes an approver and a ceiling |
| `SC/scheduledRun.ts` | 130 | optional seam, cause `paused`, wait for the create, no report, the check, resume step |
| `SC/nodeOutboxDrain.ts` | 32 | notices for dropped entries |
| `SC/scheduleIntake.ts` | 35 | token, `call` reader, empty-text rule |
| `SC/schedTools.ts` | 5 | `needs` with `paused-call` |

Total about 1,160. Tests about 1,750 lines: new `schedulePausesServer.test.ts`, `pausedCall.test.ts` and `nodeRunnerPause.test.ts` in `SC/tests`, new `unattendedPause.test.ts` in `MCP/tests`, and rows in `toolAuditRunWrite`, `nodeIntake`, `nodeOutboxDrain`, `scheduleRunRule`, `scheduleStore.svelte` and `nodeRunnerBoot` tests.

Not touched: `folderBackendNode.ts` (that is #2940), `utilityRuns.svelte.ts`, `scheduledRunBoot.ts`, `nodeIntakeHost.ts`, `conversationStore.ts`, `scheduleToolReport.ts`, the Utility UI, `toolGrants.ts`, `scheduleState.cjs`, the ledger, the adapters, `src/lang`.

## Invariants and compatibility

1. A recorded call is dispatched at most once, and only after its claim is durable.
2. `{once, user}` is given only for the recorded call with equal tool, arguments and `pre`, with the Undo that was offered. A saved permission never lets a resumed call run.
3. No unattended folder write runs before its approval-log entry is durably written.
4. The runner key can never create an answer. A viewer key can never claim or finish. An answer counts only for the question it names, and an approval only while the folder is on and the permissions are still those that the page was shown. A deny is final.
5. Without an approver, unattended runs behave exactly as before. Attended use does not change.
6. A missing answer, a write failure, a cap, a mismatch or an unreadable entry never runs anything.
7. An acknowledged create, answer, claim or finish is on disk. An entry is never removed before its record is.
8. Each pause gives exactly one landing record or one restore notice. A notice may repeat after a crash. A landed record is never held because of its stamp.
9. An occurrence never has both an `exception-report` and a landing record.
10. An unreadable or newer entry is kept.
11. Until the seam is supplied, no production code path creates, resumes or lands a pause.
12. Pauses are not in the database, `.bin` or `.rtb`. The upstream exchange is unchanged (MC-175, MC-223).
13. No text of the call's arguments except the file path reaches the outbox, a conversation, `.bin` or `.rtb`.
14. The runner takes a run slot for an entry only under a claim that the same try made, at most once per entry and page life, and for at most one entry per pass. After a confirmed claim the entry ends in that try or keeps only a landing header. Every pass that takes a slot for an entry goes on to the due slots.

What older versions do. `git diff --stat 5c72b686f HEAD` (0.1.4) over `server/node`, `MCP`, `process/request`, `process/utility` and `storage/store` prints nothing. 0.1.3 has no server schedule files.

| New data | 0.1.4 server | 0.1.4 page | 0.1.3 |
|---|---|---|---|
| `__schedule-pauses/` | Never read or deleted; key routes list only hex names | Not visible | Not read |
| `onException: 'pause'` | Stored as is | Runs and shows it as deny; saving the card writes `deny`, which changes the arm hash, so a waiting call ends `refused` | Unknown member |
| `pauseHours` | Stored as is | Kept, part of the arm hash | Not read |
| Outbox record with `paused-call` | A stored one is `unreadable` and kept, and counts to the limit of 256; a new one gets 400 | Held as `needs`, never consumed | No outbox |
| `schedulePause` capability | Absent, so a new runner denies | Ignored | Absent |
| Imported no-text turn with a step | Ordinary conversation data | Reads as a turn with `steps` | Same members as attended turns (INFERRED) |
| `updatedAt` raised by a pause | Ordinary value | Ordinary value. Its own pause does not raise it (known limitation) | Same |

- Downgrade: entries stay on disk and nothing runs. After the upgrade, expired ones land as `denied`.
- Downgrade between a finish and its removal, record consumed there, then upgrade: the entry lands once more under the same key. The turn ids come from the key, so the import answers `exists`.
- Downgrade, restore, upgrade: the epoch differs, so all entries are `dropped`, with notices.
- MC-350: a stored v1 entry stays readable by later builds from B2's release on. Until then no real entry can exist, so v1 may still change.

Handover to B2 (#2601):
1. Supply `pauses` in the seams `bootNodeRunner` builds (one line), and change test G1 with it.
2. Card: offer `pause` and `pauseHours`, and stop turning `pause` into `deny` on save.
3. List and answer screen; wording for waiting, folder off, expired, "may have run", `reason` values, the ledger reason `paused`, and the restore notice; the system notification (MC-14707).
4. An "Always" answer must write the grant **before** it posts the answer, or its own write voids it. After the write the page reads the entry again. One successful write raises `grants` by exactly one (READ, `handleWrite`). If `grants` is exactly one higher than shown and `epoch` is equal, it posts with the new values; otherwise it shows the entry again. Stored offer flags must not be shown.
5. The answer carries the `question` and `auth` of the full read that the user is looking at. After a 409, or an answer without a response, the page reads the entry again and shows it. Repeating the same bytes is safe. New values are sent only after the entry was shown with them; item 4 is the one exception. `question` above 1 means the user is being asked again.
6. New `reason` values `revoked` and `unavailable`. The words for `mismatch` must also fit "this change could no longer be undone". The words for `unavailable` say that the change was not made because it could not be started, usually because the folder or the server did not answer, and that the task must run again (MC-16417). The gate's `workspace-off` and `folder-missing` can also mean that the folder did not answer.
7. 409 `pause-folder-off`: the screen tells the user to turn the folder on first (MC-16419). Turning it on gives a new `epoch`, so the page then reads the entry again and shows it before it posts.
8. B1 and B2 should reach users in the same release.

## Acceptance scenarios

- **S1.** A run with policy `pause` meets an uncovered folder write. One entry is stored, the file is unchanged, the run ends `failed: paused`, and no exception report is sent.
- **S2.** A viewer approves. The next pass writes the file once, with no model request. The approval log has the entry before the write, one record lands with the file path and none of the content, and Undo works.
- **S3.** Deny, no answer in time, or approved but not started in time: no gate call, one `denied` step without any of the content, also when a permission was added meanwhile. A deny cannot be changed, also not after the permissions changed.
- **S4.** Any recorded value differs, also when an active permission covers the file, or the card offered Undo and the write no longer can: nothing runs, one `refused` step.
- **S5.** A revoke after the approval and before the claim: asked again; a second approval runs the call once; a repeat of the first one does not count. An approval that was given before a revoke and arrives after it does not count either. A revoke between claim and ask: nothing runs, one `refused` step. A copy of the same grants file on disk voids nothing.
- **S6.** The claim fails or its answer is lost: nothing runs, the approval is not lost, and the next pass claims again. If it then can no longer run, the step says why, not "may have run". After the claim, the tools, the folder or the entry cannot be read: nothing runs, one `refused` step says that the change could not start, and it is not tried again. Something throws after the write began: one step, no second run. The runner dies after the claim: one `error`, no second run.
- **S7.** A restore, by this or an older server, drops all entries with one notice each. A run from before the restore cannot create one.
- **S8.** Two slots pause and both resume. A ninth pause is a deny and is reported.
- **S9.** Later turns were added: the pair is at the tail, once, also after a repeated import. The conversation is gone: the existing discard notice, once.
- **S10.** Each role is refused on the other role's routes.
- **S11.** A newer, unknown or broken entry is kept byte for byte and counts to the cap.
- **S12.** `deny`, `notify`, `skip` and attended approval behave as before. An old server gives deny.
- **S13.** Two different answers: the first wins. A late answer is refused.
- **S14.** The approval log cannot be written: nothing runs, one `refused` step. A call refused after its log entry has a `revoked` entry too.
- **S15.** The schedule is paused, or paused and resumed between two passes: the call never runs, one `refused` step.
- **S16.** The create has no clear answer: nothing runs, the run ends, and no exception report is sent. The run is stopped during the create: its question ends as `stopped`, or, if it was refused, the run's earlier refused calls are reported.
- **S17.** B1 in production: a hand-made `pause` record runs as `deny`.
- **S18.** The run is cut off while the write is on its way and the file changes: the step says "may have run", not "stopped".
- **S19.** Approved calls whose folder is missing or does not answer: each is tried once and ends with one `refused` step that says that it could not start. No folder request stays open, an approved call that can start does, and schedules that fall due run on time while the server itself answers (see risks).
- **S20.** Approve is pressed while the assistant's folder is off: refused, nothing is stored, the question keeps waiting. With the folder on again and the entry shown again, an approval counts.

## Required tests

Pre-fix base for all: 4e467adfe. Every reproducer is **DESIGNED, NOT DEMONSTRATED**. Tests that import a new module cannot run before the change and are "new-behaviour": they count only because a named mutant makes them fail. "Guard" = compatibility guard, passes before and after. Fixtures use the real server modules, and entries come from the real entry builder (MC-329). P2 edits such an entry the way a newer writer would. "Imported" means through the real intake into a real conversation. In R16 and R20 the folder limit is set the way the runner boot sets it after #2940.

| id | scenario | class | pre-fix failure or killing mutant | fixture |
|---|---|---|---|---|
| A1 | S1: approver set, uncovered write, one case per pausable reason | regression reproducer | The approver is never called; "called once with name, args and `pre`" fails | real `callMCPTool`, folder backend fake |
| A2 | S12: `log-unwritable`, delete and instruction writes stay refused with an approver | guard | M2 | as A1 |
| A3 | S12: without an approver `deny`, `notify`, `skip` refuse and open no dialog; attended still opens it | guard | M1 | as A1 |
| A4 | A refusing approver gives the tier reason and one exception row | regression reproducer | The approver is not called; that assertion fails | as A1 |
| A5 | S14: approver says `once`, the log write fails: 0 writes, reason `log-unwritable`, no entry. The log write is held open: 0 writes until it settles. The run is stopped while the log is still being read: a later flush does not write the entry | new-behaviour | M36, M37, M72 | as A1, `h.auditFails` |
| A6 | S14: tools switched off while the log entry is written: 0 writes, the log holds `once` then `revoked` | new-behaviour | M38, M68 | as A1 |
| T1 | S2: `auditShowsRunWrite` is true for a `once` folder write of a scheduled run, so the reply says "Undo is gone" after the journal entry is evicted. `once` followed by `revoked` is false | regression reproducer; the second half is new-behaviour | It answers false, and the reply shows nothing. Second half: M62 | `toolAuditRunWrite` rig, real log |
| U1 | S15: `setSchedulePaused(true)` on a `run` item raises `updatedAt`; the arm hash is unchanged | regression reproducer | `updatedAt` stays; that assertion fails | real store |
| U2 | Pausing any other item and resuming a run leave `updatedAt` | guard | M40 | existing store tests |
| C1 | The card reader answers `deny` for `pause`; `runPauseOf` reads hours, bounds and default | guard for the card reader, new-behaviour for the second part | M41 | `scheduleRunRule` tests |
| O1 | The outbox accepts `paused-call` and still refuses an unknown token | regression reproducer | The append answers 400 | real outbox module |
| I1 | S2, S9: the landing record becomes a pair at the tail with the step; a repeat answers `exists` | regression reproducer | Held as `needs`; "pair imported" fails | header from the real builder, fixed bytes |
| I2 | An empty text without the token, or without a valid `call`, is still held | guard | M32 | as I1 |
| I3 | S9: landing whose schedule or conversation is gone: one discard notice, record consumed | regression reproducer | Held as `needs`; no notice | as I1 |
| P1 | S1: stored bytes hold no key and no earlier tool output | new-behaviour | M30 | real pause path, marked strings |
| P2 | S11: newer `v`, unknown state, unknown members | new-behaviour | M28, M29 | edited real entry |
| P3 | S10: every route with the wrong key; runner key removed between check and write | new-behaviour | M4, M5, M6 | real routes |
| P4 | Create, answer, claim and finish sync before the 200; a first try that failed at the directory sync is synced by the repeat | new-behaviour | M7, M42 | fs spy, fault rig |
| P5 | S3, S5, S13: expiry clamp, late answer, late claim, first answer wins, repeats answer `exists` (also while `resuming`). With equal `auth`, an answer with another `question` is refused. A `once` without `auth` is 400 | new-behaviour | M20, M21, M67 | server clock seam |
| P6 | S5: row revoked; revoke-all; revoked and the same row added again; removed; server restarted; folder off and on: each reads as `waiting` with `question` 2, the claim is refused, a repeat of the first answer is refused, a new one is claimed. An approval shown before a revoke, or before the folder was turned off and on, whose only request arrives after it: refused, the entry stays `waiting` with `question` 1; shown again and answered, it is claimed. A deny shown before a grants write is accepted. File replaced on disk by a copy with the same content and a new time, and a plain restart: **not** voided. S3: a deny, then a grants write: still `deny`, and a `once` gets 409 | new-behaviour | M15, M16, M17, M43, M56, M80 | real server process and storage routes |
| P7 | The entry's removal fails after the append: the record is listed, `finish` answers `exists`, the consume first removes the entry; a consume that cannot is refused. A consume that is refused, or finds no record, leaves an entry of that key alone. The append's directory sync fails: the entry stays through a listing and a repeated `finish` while the sync keeps failing, and goes only after a sync that worked | new-behaviour | M25, M26, M69, M82 | fail the unlink; fail the outbox directory sync |
| P8 | S7: `dropped` after a restore clear, and after an epoch renewed by the unmodified state module. Answer and claim on a `dropped` or `unreadable` entry are 409 and change no byte; `finish` on a `dropped` one answers `schedule-outbox-stale` | new-behaviour | M27, M83 | real state module |
| P9 | S8: ninth create refused; unreadable entries count; dropped ones do not | new-behaviour | M28 | real entries |
| P10 | S7: create with an older restore generation is refused | new-behaviour | M44 | as P8 |
| P11 | `finish` with another key's header, a report header or a body is refused; `denied`, `user` without a stored deny is refused; the entry stays | new-behaviour | M45, M57 | real routes |
| P12 | A repeated claim with the same id after expiry is refused; after a revoke it answers `exists`, and both reads say `voided` | new-behaviour | M46, M18 | as P5 |
| P13 | While a grants write is raised and then taken back, a full read answers the old number, and an answer carrying it is stored: a later real revoke voids it | new-behaviour | M71, M81 | real module, the queue and counter passed in, the raise held open |
| P14 | S20: with the folder off, or the switch file unreadable, a `once` with the shown `auth` gets 409 `pause-folder-off`, no byte changes and the entry stays `waiting`; a deny is accepted. Folder on, read again, `once`: stored and claimed | new-behaviour | M84 | as P6 |
| R1 | S1, S2: pause, viewer answer, resume; 1 write; the provider gets no further request; `tools.ran` is 1. The header and the imported turn hold the path and **not** a marked string from the content. `scheduledReplyRun` gives the run id of the imported turn, and `scheduledReplyControl` answers `undo` | new-behaviour | M47, M55 | real runner owner, routes, authorizer, intake |
| R2 | S4: arguments that differ after the 800-character summary; `pre`; the conversation's assistant; Undo offered then and not now: 0 writes each. Different summary or other view text only, or Undo only now: runs | new-behaviour | M10, M11, M12, M13, M66 | as R1. Assistant: a new file, both assistants' folders on. Undo: the journal turned off before the resume |
| R3 | S5: revoke between claim and ask: 0 writes, `refused`, `revoked` | new-behaviour | M18 | revoke injected in the claim answer |
| R4 | S6: the claim is refused, answers 5xx or times out: 0 writes, no run slot is taken, and an entry answered later is claimed in the same pass. New runner after a claim: one `error`, 0 more writes | new-behaviour | M8, M9, M86, M92 | as R1; run starts counted with `onUtilityRunStarted` |
| R5 | S3: saved deny plus a permission added later: 0 gate calls. Approved in time, runner off past the deadline: 0 gate calls, `denied`. In both the header and the imported turn hold no marked string from the content | new-behaviour | M19, M48, M55 | as R1 |
| R6 | Two uncovered writes in one round: 1 entry, the second `stopped` | new-behaviour | M22 | as R1 |
| R7 | S1: no exception report; earlier writes, rows, server report, Undo and the provider's usage arrive with the landing record | new-behaviour | M23, M24 | as R1 with an earlier covered write |
| R8 | S16: create without a clear answer: run ends `not-delivered`, 0 writes, 0 reports. Stop during a create that is stored: entry finished `stopped`, 0 reports, and a `finish` that fails first is repeated by the next pass. Stop during a create that is refused: 1 report with the earlier refused call. In both the ticket is held and the run not settled until the create has ended. A clear refusal without a Stop: the run goes on and reports once. `schedule-rev` once, then 200: paused | new-behaviour | M23, M35, M59, M60 | as R1, the create held open; an earlier refused call in the run |
| R9 | A new permission is not consulted and not counted down | new-behaviour | M34 | as R1 |
| R10 | Schedule re-saved with the same content, disarmed, deleted, paused; the runner's stamp differs: `refused`, 0 writes, and the record is imported (or discarded when the schedule is gone) | new-behaviour | M49, M70 | real command writes; the stamp seam |
| R11 | S12: a server without the capability gives deny | new-behaviour | M50 | capability removed |
| R12 | S4: an active permission covers the file, the file changed since the pause: 0 writes, the newer content stays | new-behaviour | M34 | as R1, `change-limit` pause |
| R13 | S15: paused and resumed between two passes: 0 writes, `refused` | new-behaviour | M39 | real `setRunPaused` |
| R14 | S6: a claim whose 200 was lost: the next pass claims again with the same id and writes once | new-behaviour | M51 | as R1, fake clock |
| R15 | S6. Before the claim, tools off in the arm: `refused`, `schedule`, and no claim is posted. After it, each with 0 writes, one record, the entry gone and no second claim: the schedule is disarmed (`refused`, `schedule`); the folder check fails, the folder is missing, the loop lacks the recorded tool (`refused`, `unavailable`); the approval log cannot be written (`refused`, `log-unwritable`, not `denied`) | new-behaviour | M3, M52, M63, M85 | as R1; the change is made in the claim answer |
| R16 | S18: minutes limit while the write is held open and then lands: `error`, `interrupted`, 1 write. Restore, switch-off or minutes limit before the dispatch: `dropped` or `stopped`, 0 writes. The preview's folder read never answers: it is aborted at its limit, `refused`, 0 writes. A page reload that is asked for while the claim is on its way, or during the try, waits for the hold | new-behaviour | M53, M61, M91 | real poll; folder and claim route held open |
| R17 | S6: the claim is stored and its 200 lost; then the deadline passes, the schedule is paused, or the folder is turned off: `denied`/`expired`, `refused`/`schedule`, `refused`/`revoked`; 0 writes, one record, the entry is gone | new-behaviour | M58, M73 | as R14 |
| R18 | S15: while the claim is on its way saving parks, a restore begins, the run slot of the conversation is taken, or the model of the schedule's preset is changed (which moves `input` but not `itemAt`): no loop is built, 0 writes, one record, the entry is gone. `refused`, `unavailable` in the first three cases, `refused`, `schedule` in the last | new-behaviour | M64, M85 | as R1, the claim route held open |
| R19 | After the write, `finish` meets outbox full, 423 and 500 until 240 s have passed, then 200: one record, `ran`, 1 write | new-behaviour | M65 | as R1, fake clock |
| R20 | S19, the runner started through `start()`. (a) G2-1: seven approved entries whose folder is missing on disk, a younger eighth that can start, another schedule that falls due after 5 s: in ten minutes exactly eight run slots are taken for entries, each entry has one record, the due slot is claimed after at most one try, the eighth writes once. (b) G3-1: eight approved entries over five assistants whose folder route never answers: every folder request is aborted by its limit, never two are open at a time, exactly eight slots, one `refused`, `unavailable` each, and the due slot of another schedule runs after at most one try | new-behaviour | M85, M87, M88 | real runner owner and `utilityRuns`, fake clock, folder route scripted |
| R21 | S6: after the claim, one of these gets no answer three times: the authority read of the loop build, of the gate, or after the log entry; the approver's read of the entry. Each time 0 writes, `refused`, `unavailable`, one record, the entry gone, no later claim. The third leaves `once`, `revoked` in the log and nothing more. The same reads fail twice and then answer: 1 write. G3-2: the authority read says that the switch is off: `stopped`. The folder client throws after the dispatch: one record `error`, the entry gone, no second dispatch | new-behaviour | M79, M85, M89, M90 | as R14 |
| D1 | S7: one notice per dropped entry, then the delete; no delete if the notice did not show | new-behaviour | M31 | real drain |
| G1 | S17: the seams `bootNodeRunner` builds have no `pauses`; a `pause` item run through them is a deny with no pause request | guard | M54 | existing `nodeRunnerBoot` rig and runner rig |

## Mutants to kill

| id | breaks | test that must fail |
|---|---|---|
| M1 | the opened path ignores whether an approver is set | A3 |
| M2 | `log-unwritable` is pausable | A2 |
| M3 | a gate refusal lands with the step's `denied` | R15 |
| M4 | the answer route accepts the runner key | P3 |
| M5 | claim or finish accepts a viewer key | P3 |
| M6 | runner key not checked again in the synchronous turn | P3 |
| M7 | 200 sent before fsync | P4 |
| M8 | dispatch before the claim's 200 | R4 |
| M9 | a dead claim is run again | R4 |
| M10 | argument text not compared | R2 |
| M11 | `pre` not compared | R2 |
| M12 | the assistant is not compared | R2 |
| M13 | summary or view text compared | R2 |
| M15 | a changed grants revision does not void an approval | P6 |
| M16 | a changed switch epoch does not void an approval | P6 |
| M17 | `auth` not renewed on a second answer | P6 |
| M18 | the resume approver skips the fresh read, or the reads never say `voided` (one mutant each) | R3, P12 |
| M19 | a saved deny goes to the gate | R5 |
| M20 | an expired entry can be answered or claimed | P5 |
| M21 | a second, different answer replaces the first | P5 |
| M22 | the pause latch is removed | R6 |
| M23 | a run that posted a pause sends an exception report | R7, R8 |
| M24 | first-run rows, server report, Undo or in-flight usage not carried (one mutant each) | R7 |
| M25 | entry removed before the append | P7 |
| M26 | the consume does not release the entry | P7 |
| M27 | the epoch is not compared | P8 |
| M28 | unreadable entries not counted, or overwritten | P9, P2 |
| M29 | unknown members dropped on rewrite | P2 |
| M30 | the writer spreads unlisted members | P1 |
| M31 | delete before the notice | D1 |
| M32 | empty text accepted without a `call` | I2 |
| M34 | the resume loop sets no ceiling | R12, R9 |
| M35 | an unclear create goes on under deny | R8 |
| M36 | the `once` log entry is not awaited | A5 |
| M37 | a failed log write is ignored | A5 |
| M38 | no second gate read after the log write | A6 |
| M39 | `itemAt` not compared | R13 |
| M40 | `updatedAt` raised for every action | U2 |
| M41 | `runOnExceptionOf` returns `pause` | C1 |
| M42 | `exists` answered without a directory sync | P4 |
| M43 | file inode, time and size used instead of the revision | P6 |
| M44 | create accepts a stale generation | P10 |
| M45 | `finish` accepts another key's header | P11 |
| M46 | a repeated claim skips the expiry check | P12 |
| M47 | `tools` not stored when the run had made no call | R1 |
| M48 | an approved entry is claimed after its deadline | R5 |
| M49 | `arm.at`, `arm.hash` or `paused` not checked at resume (one mutant each) | R10 |
| M50 | the capability is not asked | R11 |
| M51 | an own claim whose answer was lost counts as dead | R14 |
| M52 | an arm with tools or files off is claimed anyway | R15 |
| M53 | the ticket is not held during a resume | R16 |
| M54 | the seam is supplied in `bootNodeRunner`, or `pause` is read without it | G1 |
| M55 | `call.summary` taken from `ask.summary` | R1, R5 |
| M56 | a deny can be voided | P6 |
| M57 | `finish` accepts `denied`, `user` without a stored deny | P11 |
| M58 | an own claim that expired or whose schedule changed is finished with a null claim, or claimed again (one mutant each) | R17 |
| M59 | the run end does not wait for the create | R8 |
| M60 | `schedule-rev` on create counts as a definite refusal | R8 |
| M61 | `stopped` is copied after a dispatch | R16 |
| M62 | a `revoked` entry does not take back a `once` | T1 |
| M63 | the loop is not asked for the recorded tool, so the gate's reason lands | R15 |
| M64 | the check is not repeated after the claim, or the repeat leaves out `input` (one mutant each) | R18 |
| M65 | the header is dropped after a `finish` answer other than 200 or stale | R19 |
| M66 | the Undo offer is not compared | R2 |
| M67 | the answer route ignores `question` | P5 |
| M68 | no `revoked` entry after a refusal that follows the `once` entry | A6 |
| M69 | the consume removes the entry before its own checks | P7 |
| M70 | the landing header keeps the stored stamp | R10 |
| M71 | the answer is taken outside the revision queue | P13 |
| M72 | the `once` entry is appended without `dropOnAbort` | A5 |
| M73 | an own claim with a voided approval is not ended from the listing | R17 |
| M79 | a throw of `callTool` leaves without a header | R21 |
| M80 | the answer route stores the values of now without comparing `auth` | P6 |
| M81 | the full read runs outside the revision queue | P13 |
| M82 | a landed entry is removed without, or in spite of a failed, sync of the outbox directory | P7 |
| M83 | answer or claim accepts a `dropped` entry | P8 |
| M84 | the answer route takes a `once` while the folder is off | P14 |
| M85 | an exit after the claim leaves the entry without a header: the stretch, a missing loop, a failed read of the resume (one mutant each) | R18, R15 and R20, R21 |
| M86 | the run slot is taken before the claim is answered | R4 |
| M87 | the pass claims the next entry after one was tried | R20 |
| M88 | the resume stops waiting for a loop build whose request is still open | R20 |
| M89 | a readable "switch off" lands as `unavailable` | R21 |
| M90 | the resume's own reads are not repeated | R21 |
| M91 | the hold is taken only after the claim is answered | R16 |
| M92 | an entry whose claim was not granted keeps the pass from claiming the next | R4 |

M14, M33 and M74 to M78 are gone with the rules they tested; the numbers are not used again. For M49, the re-save case must fail on `arm.at` alone and the pause case on `paused` alone; since `itemAt` also changes there, those two mutants run with `itemAt` made equal in the fixture.

## Risks and trade-offs

- **Cost against benefit.** About 1,160 lines, a new store and seven routes let a user approve one folder write. Until B3, a run with `pause` loses its reply and all later steps, while `deny` finishes the task without the write. The maintainer decided to build it with the numbers of the live check (MC-16416).
- **Unused code in B1.** The pause and resume code is reachable only from tests until B2. This is deliberate: a hand-made record would otherwise lose its reply.
- **At most once can lose an approved call.** If the runner dies after the claim, the call is not retried. If it dies between a stored claim and the dispatch, the record says "may have run" although it did not.
- **Any failure between the claim and the call spends the approval** (MC-16417): the folder or the server does not answer, the log cannot be written, saving parks because another device just saved, or the promised Undo copy is no longer possible. The step says so and the user must run the task again. The time is normally well under a second.
- **The reason can be broad.** `unavailable` also covers a preview that fails after the folder had answered, for example because the text to replace is no longer in the file. The gate gives no reason for that.
- **Over-voiding.** Any write of the grants file asks again, also an added permission, and also when it falls between showing the entry and answering it.
- **An approval can wait quietly before the claim.** While the runner is away, saving is parked, the conversation is busy or the outbox is full, nothing is spent and nothing is shown. It ends at its deadline (MC-16415), and its entry reads `answered` until then, so B2 can show it.
- **Known limitation, exists today: four dead folders stop the server.** A file call on a mount that does not answer holds one of the server's four worker threads, one per assistant, and #2940 cannot end it, because it aborts only the page's request. With four held, the server cannot check a signature any more, so it answers no signed-in request (READ `server.cjs` `verifyToken`; RAN `d34/pool.mjs`: with 3 threads held a signature check takes 1 ms, with 4 it waits until one is free. The held threads were modelled, no dead mount was used). Attended use or ordinary scheduled runs of four assistants reach it without B1. With B1, approved calls of four assistants on one dead mount reach it in about two minutes. The correction belongs in the server's folder engine, in a ticket of its own (Open items).
- **Known limitation: a first write into a very large folder** can pass 30 s and is then recorded as `error`, although the server completes it (Prerequisite). It is never run twice.
- **Known limitation: power loss right after a revoke.** The server's revision log is not synced to disk (READ, `appendRevisionRecords`), while the answer is. A power cut within seconds of a revoke could bring back the old revision and keep the approval. The unsynced log is existing behaviour.
- **Known limitation: the question of a stopped run can stay.** This happens when the runner page dies while it stops the run, or when a create arrives after the `stopped` finish was answered `absent`. Nothing runs unless the user approves it, and it ends at its deadline.
- **"Undo is gone" can be shown for a write that failed.** The log shows that a write was let through, not that it succeeded. This is already so for covered writes (READ, comment at `auditShowsRunWrite`).
- **Known limitation: grants file unreadable.** Revoke-all then empties page memory and writes nothing (READ, `toolGrants.ts`), so an answer given before it stands for up to one pass. No saved permission is honoured in that state either.
- **Known limitation: a schedule change on its way.** A schedule pause or edit reaches the runner page through the save and the peer-commit push. A call claimed in those seconds is in flight, as an ordinary run is after its stretch. The loop build is now inside this time: normally milliseconds, up to about a minute if the folder is slow. A pause pressed in a 0.1.4 page and undone between two passes leaves no trace.
- **Known limitation: unclear create that stored nothing.** The run's tool rows and server report are lost. This needs three failed tries in a row.
- **Undo is late.** Files the paused run changed earlier have no Undo entry in the conversation until the pause ends. A restore loses that reference.
- **Later prompts.** The landed prompt has no answer text, so later requests send it with no reply. In the live check's case for this, three of the four models did the earlier work again once in 20 runs, Gemini never.
- **Copies of content.** The entry holds the content to be written, on the user's own server, until the pause ends. The outbox and the conversation never get it.
- **An unpaired runner** leaves up to 8 inert entries until a runner is paired again.
- **Reversal.** Removing B1 later leaves only an ignored directory. Imported turns use existing members.

## Premises

The status is the one of the revision that opened the source: r3.1 for 1 to 19, r3.2 for 20 to 26, r3.3 for 27 to 31. This revision opened again 14, 21, 23, 26 to 29 and 31, and the parts of 13 and 24 that it relies on. Premises 32 to 38 are new.

| # | Premise | Status |
|---|---|---|
| 1 | Only the Node runner runs tool-marked schedules | REOPENED `scheduledRun.ts` |
| 2 | Only an uncovered folder write reaches a point where an attended run would ask | REOPENED TA:594-656, :1053, :1155 |
| 3 | No production code sets `approve` or `authorityCeiling` on a loop | REOPENED, search without tests |
| 4 | A refusing ceiling skips the whole tier block and changes nothing else at the gate | REOPENED `folderTier.ts:128-161`, TA:819-1013, `folderDeleteSwitch.ts` |
| 5 | `appendAuditAwaited` answers true only when durable, and removes the entry when the write fails. After an abort the entry stays queued unless `dropOnAbort` is set | REOPENED `toolAudit.ts:531-660` |
| 6 | Every write path of a storage key raises its revision first, and raises and takes it back inside one queue; `retire` is limited to `store2/` | REOPENED `server.cjs:145-320, 464-550, 680-708, 2296-2425, 3032-3065, 3534` |
| 7 | The grants key has 2 write sites and no removal | REOPENED `toolGrants.ts:419, 671` |
| 8 | `updatedAt` is outside the arm hash, and only reminders, the store and the envelope use it | REOPENED `scheduleArmHash.ts`, search |
| 9 | The intake host forwards only `blob`, `needs`, `kind`; `readBlob` copies named members | REOPENED `nodeIntakeHost.ts`, `scheduleIntake.ts` |
| 10 | A report plus a reply for one occurrence is held forever | REOPENED `scheduleIntake.ts` |
| 11 | The outbox can answer 500 after the rename | REOPENED `scheduleOutbox.cjs` append |
| 12 | The baseline stamp changes only by an import, restore or install, so a wait of days does not break the import | REOPENED `baselineStamp.ts` |
| 13 | The ledger cannot claim a settled slot again | REOPENED `scheduleClaimPort.ts` |
| 14 | `recordGrant` without a ledger claim is harmless to stranded-claim conversion | REOPENED `scheduleClaimRegistry.ts`, `scheduleClaimPort.ts` |
| 15 | 0.1.4 equals this snapshot in the named trees | REOPENED `git diff --stat` |
| 16 | A peer commit reaches the runner page by push, which then reloads when idle | REOPENED in part: `nodePeerFeed.ts` search, `runnerBootUi.ts`, `runnerPage.ts` (idle reloads at least 30 s apart, none while a ticket is held). Only a write of the commit key wakes the feed (`server.cjs`, `bumpStore2Feed`), and the runner key cannot write it (`runnerWriteGuard.cjs`). The push delay was not measured |
| 17 | Every path that replaces the profile renews the epoch | Checked by the Gate 1 reviewer for the call sites, not for the order inside each. If one does not, the check of section 10 still stops the call |
| 18 | How a no-text assistant turn looks on screen | UNKNOWN: check in the manual pass; a visual fault goes to B2 |
| 19 | Every provider reports usage before it runs that round's tools | INFERRED from the report calls in the adapters. If one does not, that round's tokens are missing from the conversation's count, not from the day limit |
| 20 | The gate's summary holds argument text; `redactedStepSummary` gives the path only; the import stores a step as it is given | REOPENED TA:77-86, :1078; `toolLoop.ts:356`; `conversationStore.ts:270-283, 438-461` |
| 21 | An aborted signal gives `stopped` before the client's own tag is read; the dispatch count is raised before the call is handed over | REOPENED `mcp.ts:526-541`, `callOnClient`; `unattendedRun.ts` `dispatchGate` |
| 22 | The run id of an imported turn comes from the turn id, attempts 1 to 8; `auditShowsRunWrite` counts `covered` and `auto-create` and has one caller | REOPENED `scheduleToolReport.ts:215-253`, `toolAudit.ts:692-699`, search |
| 23 | Only class `folder-write` reaches the approver on `internal:folder` | REOPENED `unattended.ts` `unattendedGate`, TA `isFolderWrite` |
| 24 | The card says whether Undo is offered, from the same state as the binding | REOPENED `folderDiff.ts:279`, `folderGate.ts:305-320`, `alert.ts:51` |
| 25 | `schedule-rev` comes from the write guard before the rename, so that try stored nothing | REOPENED `scheduleState.cjs` guard, `scheduleOutbox.cjs` append |
| 26 | A missing folder gives a loop without folder tools, not an error | REOPENED `runScope.ts`, `nodeWorkspace.ts` `resolveNodeRunFolder`, `unattendedRun.ts` |
| 27 | Ending a run starts the next pass at once; the other sources of a pass are the timer, a claimed due slot, an item changed before its claim, visibility and the start of the page | REOPENED `utilityRuns.svelte.ts`, `scheduledRun.ts` (`pass`, `scheduleTimer`, `trigger`, `start`), `scheduledRunBoot.ts` (`bootNodeRunner`), `nodeRunnerPoll.ts`; search for callers. The new rules in the real pass loop: RAN `d34/run.ts` |
| 28 | The folder requests of the page have no timeout; the schedule requests have 15 s | REOPENED `folderBackendNode.ts` `nodeWorkspaceRequest`, `nodeRunnerTransport.ts`, `scheduleStateNode.ts` |
| 29 | The gate answers `tools-off` for a failed authority read, as for tools that are off | REOPENED `unattended.ts` `gateUnattendedCall` |
| 30 | A successful write of the grants file raises its revision by exactly one; a refused one raises nothing | REOPENED `server.cjs` `handleWrite`, `toolGrants.ts` `applyDelta` |
| 31 | The arm can be read only asynchronously; an item's `input` can be compared synchronously | REOPENED `scheduleClaimPort.ts` `snapshot`, `scheduleArmHash.ts`, `runClaimed` |
| 32 | #2940 gives the runner page the three facts named under Prerequisite | NOT VERIFIED: not built yet. To check when it is merged |
| 33 | Dropping a hold starts no pass. It only lets a waiting page reload go ahead at the next poll tick | REOPENED `scheduleClaimRegistry.ts` whole, `nodeRunnerPoll.ts`, `runnerPage.ts` `runnerTicketReleased` |
| 34 | `callTool` on a loop without the recorded tool is refused (`unadvertised`, or `no-folder` without an advertised set) before the preview, the approver, the log's `once` and the dispatch. So the explicit check only chooses the reason | REOPENED `mcp.ts` `callMCPTool`, TA `decideToolCall` |
| 35 | Legitimate folder operations pass 30 s only in the cases listed under Prerequisite | REOPENED `workspaceFs.cjs`, `folderGate.ts` `previewWrite`, `folderUndo.ts` `writeHeld`. Speeds RAN on one local disk; slow mounts INFERRED |
| 36 | The server gives an epoch only for a folder that is on, and a new one at every turn-on. An unreadable switch file gives none | REOPENED `workspaceState.cjs` `bound`, `switchOn` |
| 37 | An ordinary run claims, then takes the slot in one stretch, and settles every exit after it | REOPENED `scheduledRun.ts` `handleDue`, `runClaimed`, `produce`, `deliverNode` |
| 38 | A folder write whose outcome is unknown is reported as `error`, and its Undo entry is resolved by a later page | REOPENED `folderclient.ts` `writeTool`, `folderUndo.ts` `resolveHeld` |

## Open items

No open product question. MC-16414 to MC-16417 and MC-16419 settle what the user sees. No decision with a `Kind` is proposed.

For the orchestrator:
- **#2940 first.** Give its session the table under Prerequisite and the note on `nodeCaps()`.
- **New finding, exists today: dead folders of four assistants stop the whole server** (Risks). I recommend its own follow-up issue for the server's folder engine: when a file call of the workspace root has not returned for a while, further operations are refused with `io` instead of taking another worker thread. B1 does not need it, but it is the rest of the fault that MC-16418 addresses, so the maintainer may want both in the same release.
- **Issue text.** Copy the B2 handover list (section "Invariants and compatibility") into #2601 and section 13 into #2602 when this plan is accepted.
- **B1 and B2 in one release.** Two PRs, but B2's release is the point where the format becomes permanent.
- `Agents/mc/pauseb1.md` and `Agents/stages/2600/` are still untracked. Both must be in the PR.

Artifacts: this file, `DISPOSITIONS.md`, and `d34/` beside them: `run.ts` with `build.mjs` and the generated `harness.ts` and `utilityRuns.ts` (the pass loop), `pool.mjs` (worker threads), `speed.mjs` (folder operations; its files are removed), `parts/` (the texts and the script that applied them). No repository changes.
