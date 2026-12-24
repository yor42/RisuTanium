STATUS: PLAN READY

# Plan r3: Node always-on S3b-2 (#2609), unattended tool runs

Designer, 2026-12-23, base origin/main `8a4d4d5ee` (worktree `nodes3b2`). Revises r2 after Gate 1 r2 `[REJECT]` (`Agents/stages/2454/g1-s3b2-r2.md`, "G2"; second consecutive substantive reject). r2 revised r1 after Gate 1 r1 (`g1-s3b2-r1.md`, "G1"). Survey `SURVEY-S3b-2.md` ("SV"), parent plan `PLAN-S3b-S4a.md` r4 items 1-9 ("D1".."D9"). Paths: `Sch/` = `src/ts/process/utility/schedules/`, `M/` = `src/ts/process/mcp/`, `F/` = `M/folder/`, `S/` = `server/node/`, `U/` = `src/ts/process/utility/`. Rulings: MC-14242, 14243, 14540, 14640, 14692, 14693, 14696, 14697, 14698 (scope cut), 14823, 14824 (scope cut), 14825, 14826 (scope cut), 14827, 14828, 14829, 14955 (scope cut, deferred here), 14956, 15310, 15311, **15720 (product ruling; settles QS-8)**; MC-175/223/350; MC-14060. Unchanged r1 text is cited as "r1 §X". VERIFIED = opened at source this pass; INFERRED = reasoned, not traced or run. r3 changes are marked **[r3]**; everything else is r2 text, accepted by G2.

## Summary

- Node `tools:true` items whose arm `auth.tools` holds run a tool loop (pure, `delegate`; with `auth.files` the assistant folder's read/write tools minus `folder_delete`), replacing `failed: tools requested`.
- One unattended decision: a pure `(url, class)` gate, then `decideToolCall` where the slot and dialog sites refuse with the tier's miss reason; never asks, auto-approves or deletes.
- r2 (accepted by G2): one mapping domain for decision- and execution-time refusals; `executedTool` = dispatched; journal carrier reports every failed outcome's changes; `exception-report` best effort, outside the Kotlin-pinned verdict table; header fit rule.
- **[r3] N1:** `readBlob` keeps `tools` as an opaque boundary value; Node intake seams wire `afterImport`/`onRecordReport` to `reportRecord`, which narrows it (malformed: no toast, record consumed). **N2:** "Undo this reply" has three states per MC-15720: Undo; "no longer available" (journal entries without copies, or no entries but the approval log holds a let-through folder write of the run); hidden when neither record remains. Editorials E-a..E-i applied.
- No open product question: QS-8 is settled by MC-15720 (option a). One clarification for the session to record under MC-15720 (Open items).

## Requirements and scope

As r1 "Requirements and scope" (D1-D9, MC-14955 I-17/I-18, P1, P3-P6, MC-14696/14697, C11 row). Out of scope unchanged (#2610, #2611, #2612, #2613, #2323, MC-14693 delete/transfer/execution, #2322, MC-14956 follow-up, S4b opening per MC-14540: everything stays dark in production).
Restore-ended runs: MC-14827 (product ruling) requires that a failed or stopped run reports what it changed with Undo; a restore-ended run settles `failed: interrupted` (SV 3, G1 check 4); the journal carrier serves it like any failed run.
**[r3]** MC-15720 (product ruling) adds: the imported scheduled reply offers Undo on any page while the change log holds the run's entries, and says Undo is no longer available once they are evicted; the run report notice offers Undo in every case.

## Approach and stages (one PR, staged commits; Tier 2)

**Stage A: server.** As r1 §A, plus: `parseAppend`/`classifyRecord` accept `kind:'exception-report'` only with `needs` containing `tool-outcomes`, `bodyBytes:0`, `body64:''` (VERIFIED today's rejects: `S/scheduleOutbox.cjs:117-121`, `:411-413`, `:422-424`). Runner-key allow list `RUNNER_TOOL_KEYS` at the write and remove handler sites only (r1 §A; probe-confirmed G1 check 2, re-run G2).

**Stage B: the unattended decision (D2-D4).** New `M/unattended.ts` (no static `platform.ts` import):
- `UNATTENDED_REASONS` as r1. `unattendedGate(url, cap, snap)` as r1. A `snapshot()` that rejects or answers `ok:false` is refused `tools-off` and takes the policy (E5).
- `tierMissReason(state)` as r1.
- **Mapping domain (F1, F2).** `exceptionReasonOf(x)` answers a reason or null; null = pass-through (no `onException`, content and outcome unchanged). In the domain:
  - decision refusals (`outcome` `refused`) with reason `unadvertised`, `no-folder`→`workspace-off`, `folder-missing`, `floor`→`refused`, `deny-list`→`refused`, `hook`→`refused`, and the gate/tier codes;
  - a folder code carried on the decision or the result tag (optional `code?: FolderCode`, below): `workspace-full`→`workspace-full`; `not-consented`, `folder-unsupported`→`workspace-off`; `root-missing`, `root-revoked`, `identity-changed`→`folder-missing`; `link`, `floor`, `invalid`, `no-right`, `once-used`, `sync-folder`→`refused`.
  - Pass-through, VERIFIED as content-bearing non-authority outcomes: `stopped` (`M/toolAuthorize.ts:304-306`, budget/dispatch stops `M/mcp.ts:428-431`, `:446-449`), `error` (`:346-347`, `:688`, `M/folderclient.ts:457-459`, `:564-575`), `limit` wind-down (`:568-570`), `server-changed`, `no-server`, the reason-less changed-file refusals (`:320-322`, `:340-345`, `:605-606`, `:890-891`), the auto-create halt (`M/folderclient.ts:554-558`, tag carries no code) and every other folder code (`changed`, `claim-gone`, `overlap`, `not-saved`, `store-write-failed`, `bad-handle`, `grant-expired`, ...). **[r3] E-b:** `run-limit` is pass-through: it is the native grant stage's open-run limit (`src-tauri/src/folder_fs/grants.rs`, per G2), not the change limit (which reaches (b) as `change-limit` through `tierSpent`), and Node never answers it (`NODE_FOLDER_CODES = ['workspace-full']`, VERIFIED `F/folderWireParse.ts:60`).
- `mapDecision(decision, policy)` (decision-time): content "Not allowed in this scheduled run: <tool>" + loop outcome `denied` for `deny`/`notify`; "Skipped in this scheduled run: <tool>" + loop outcome `refused` for `skip` (D3 r4 `PLAN-S3b-S4a.md:147`); record outcome `denied`/`skipped` (D1 r4 `:145`).
- `noteExecutionRefusal(loop, name, url, args, outcome, tag)` (execution-time): only `outcome === 'refused'` with `tag.code` in the domain; keeps the backend's text and loop outcome (G1 F1 closure); record outcome by policy as above. **[r3] E-i:** its row's `cap` is re-derived with `classifyCapability(url ?? '', name, args)`, the same synchronous call the authorization made (VERIFIED `M/toolAuthorize.ts:552`, `:427`).
- Both call `unattendedOf(loop).onException({tool, cap, outcome, reason})` exactly once per call. Decision-time refusals return before dispatch (`M/mcp.ts:437-439`), so no call is mapped twice (VERIFIED).

Edits:
- `src/ts/process/request/toolLoop.ts`: root-only `unattended?: { snapshot(), policy, onException(row) }`, read via `unattendedOf` (follows `rootOf`), as r1. **[r3]** `StepTag` gains `readonly code?: FolderCode` (type-only import). The tag lives only in the `stepTags` WeakMap and `callMCPTool` passes on only `reason` and `undo` (VERIFIED `toolLoop.ts:246-263`, `M/mcp.ts:464-465`), so no step, turn or stored field changes.
- `M/toolAuthorize.ts`: (a) gate after the no-server check (`:548-550`), as r1; (b) before `consultSlot` (`:969`): an unattended loop returns `refusal(... tierMissReason(...))`; belt at the dialog site (before `:1076`): an unattended loop refuses with reason `class`, distinct from every tier miss (E4); (c) in `authorizeToolCall` after `decideToolCall` (`:223`): `mapDecision` when `exceptionReasonOf(decision) !== null`; `ToolDecision` (`:249`) gains optional `code?: FolderCode`, set only in `folderStopDecision`'s default branch (`:348-355`).
- `M/folderclient.ts` **[r3] E-a:** one local helper `codedTag(code) = { ...folderCodeTag(code), code }` used at every site that tags a folder code: `codedReply` (`:198-200`, so read-time refusals at `:290`, `:326`, `:330`, `:333`, `:383`, `:403` carry it), `writeTool` `case 'code'` (`:563`) and the grant-call checks in `callTool` (`:606`, `:609`). `folderCodeTag` itself unchanged, so its callers and tests are unchanged. Codes outside the domain (`unverifiable`, `grant-expired`, ...) still pass through.
- `M/mcp.ts` `callMCPTool`: after `stepResultTag` (`:464`), `noteExecutionRefusal(...)` when `unattendedOf(toolLoop)`; a sync call, loaded with the module (no platform import).
- `U/advertisedFor.ts` `folderDelete?: boolean`; `M/toolAudit.ts` `bindAuditRunId` — both as r1.

**Stage C: the runner run (D1, D5, D6, D8).**
- New `Sch/schedTools.ts` (pure, no platform import): `schedRunId(id, slot, slotAt)`; `clipToolName(name)` (bidi escaped via `escapeBidiControls`, C0 controls removed, at most 64 code points); `toolsMember(...)`; `fitHeader(build, tools)` (F6); **[r3]** `exceptionReportHeader(blob, key, restoreGen, at, tools)` (the `exception-report` producer, pure, so tests use the real builder).
- **Seam change (E3, VERIFIED `Sch/scheduledRun.ts:90`, `:358`, `:580`, `:586`).** `loopFor` becomes `loopFor?(run: { id, slot, slotAt, mode, conversationId, assistantId, tokensLeft, policy, signal, end(cause: 'day-tokens'): void }): Promise<RunLoop | null>`; `RunLoop` gains `tools` (the advertised list for the request) and `report(): ToolsReport` (ran, exceptions, undo). `null` = tool-free.
  - `produce` (`:580`): `item.tools && seams.loopFor` → `await loopFor(...)`; otherwise, or on `null`, the tool-free loop as today. One loop per run, reused by every attempt (`:580`, `:701`); a retry happens only when nothing was dispatched (F3).
  - **[r3] E-g:** a rejected `loopFor` is caught in `produce`, which returns `{ state: 'failed', reason: interruptedCause() ?? 'request failed', tokens: 0 }` [R3-2] before any request: settled at once (not left for the claim to turn `interrupted`), no record, no retry, no fallback to the tool-free loop (a tools item run tool-free could only end `tools requested`). `request failed` is the reason the same function already gives an exception thrown before the provider answers (`:640`), so no new reason or copy. Implementation choice inside existing behaviour, not a product choice.
  - `:586` applies the read-only tool-free scope only to the tool-free loop; `loopFor` applies the run scope itself (r1 §C scope assembly, R-2/R-4/R-5).
  - `nodePreClaimSkip` (`:358`) stops calling `loopFor` and always previews with `newToolFreeLoop` (the preview only looks for `${NAME}` secret references; tools change none).
  - `attemptOnce` passes `tools: runLoop.tools` and `useStreaming: false` to `scheduledRequestRest` when the loop is a tool loop (absent: byte-identical request, Android preview unchanged).
- New `Sch/unattendedRun.ts` (`loopFor` implementation, lazy page imports): `newToolLoop(signal)` with `conversation`, `bindAuditRunId(loop, schedRunId(...))`, `unattended` (snapshot = `port.snapshot` view of the item's arm `auth` plus `readNodeWorkspaceEpoch` via the existing per-call path), `budget` (P6), delegate sink (usage → run's reported entries, progress → budget), and:
  - **`dispatchGate` (F3, F4):** answers `'stop'` once `signal.aborted`; otherwise sets `dispatched += 1` and answers `'go'`. `executedTool = () => dispatched > 0`. Asked synchronously right before hand-off, sub-task calls included (`M/mcp.ts:446`, `toolLoop.ts:501-512`, VERIFIED); a pure sub-task call also blocks a retry (conservative).
  - collector: rows aggregated by `(tool, cap, outcome, reason)`, at most 16, `n` summed; `tool` passes `clipToolName`.
  - `undo: {ws, run}` whenever the run scope advertised a folder write tool (F4).
- `Sch/scheduleClaimPort.ts`: claim ok answer gains `tokensLeft` (memory only, I-18); `ScheduleRunView.arm` gains `auth` — as r1.
- `Sch/scheduledRunBoot.ts`: supplies `loopFor` on the runner only, as r1.
- `Sch/scheduledRun.ts` further:
  - `RunContext.cause` (`:171`) gains `'day-tokens'`; `end('day-tokens')` sets `ctx.cause ??= 'day-tokens'` and aborts the run; `interruptedCause` (`:600-608`) answers it before the generic `stopped`, and `produce` returns `failed: cap-tokens` (E8). A restore still wins (`:429`).
  - A capped tool loop ends `failed: rounds` (tool-free path keeps `tools requested`, `:649-650`, `:677-678`).
  - **[r3]** The `sched` v1 ticket blob (`:797-800`) is built by one local function used by `deliverNode` and the `exception-report` path, so both records carry the same blob shape (`readBlob` and `itemOf` accept both; `readRule` is kept and unused by the report branch).
  - **Record (D1, F6).** A run with at least one dispatched or refused call: header `needs:['tool-outcomes']`, `blob.tools = toolsMember(...)`; otherwise byte-identical to S3a-2. `fitHeader`: serialize; while the header line exceeds 32 KiB (`S/scheduleOutbox.cjs:28`, `:396-397`) or the `tools` member exceeds 4 KiB, drop the last exception row into `more` (count); if the minimal member `{ran, policy, more, undo?}` still does not fit, send the tool-free header (reply kept). Invariant: tools data never turns an acceptable reply into a 400.
  - **`exception-report` (F4 simpler path).** **[r3] E-f:** appended only when the run never reached `deliverNode` ("ends without a reply") while holding its claim, the policy is `deny` or `notify`, and the collector holds at least one row. Key: `schedRecordKey(id, slot, slotAt, n)` of the final attempt `n`, so `attemptKeys` places a copy a server lists `unreadable` (`Sch/scheduleIntake.ts:612-617`). Header from `exceptionReportHeader` via `fitHeader`, `bodyBytes:0`. Best effort: at most 3 tries (0, +2 s, +6 s from `DELIVERY_RETRY_MS`) on 423, 5xx or `schedule-rev`; none after a restore cause or 409 stale; a 409 `schedule-outbox-conflict` (a different record already under that key, VERIFIED `S/scheduleOutbox.cjs:460-475`) ends the tries and leaves that record alone. Independent of the minutes window (`:806`). INFERRED (G2: plausible): no claim lease breaks on a ≤ 8 s overrun; the coder confirms in `Sch/scheduleStateNode.ts`. Then settle `failed` as today. Its loss loses only the denial toast; changes are still reported by the carrier.
- D8 unchanged (runner skips `folderJournalAtBoot`, SV 4 N-9).

**Stage D: the page (D7).**
- `Sch/nodeIntakeHost.ts` `itemOf` (`:51-73`): copies `header.kind` onto the item (`kind`) and synthesises the same non-reportable `done` row for both kinds.
  - **[r3] N1:** `nodeIntakeSeams()` (`:195-207`) gains `afterImport` and `onRecordReport`, each `(key, blob) => import('./scheduleToolReport').then((m) => m.reportRecord(key, blob))`. Today it supplies no `afterImport` (VERIFIED: the only `afterImport` references are `Sch/scheduleIntake.ts:92`, `:519-521` and tests).
- `Sch/scheduleIntake.ts` (F5, E7):
  - **[r3] N1:** `IntakeBlob` (`:146-156`) gains `tools?: unknown`; `readBlob` (`:160-188`) copies `parsed.tools` unchanged only when `Object.hasOwn(parsed, 'tools')` (a blob without it keeps exactly today's keys, so existing `toEqual`/`toStrictEqual` assertions and Android blobs are unchanged). Opaque here: no reader in `scheduleIntake.ts` interprets it.
  - `Listing.kind: string | null` (`readListing`, `:130-143`; Android listings carry none → null → today's path).
  - `IntakeSeams.onRecordReport?(key, blob): Promise<void> | void` **[r3, named]**.
  - `handle` (`:532-561`): after the `live` check, an occurrence whose records are all `exception-report` takes the report branch: unknown `needs` token or `onRecordReport` absent → `hold('needs')`; else, for each record in key order, `await onRecordReport(key, blob)` with the `readBlob` blob (rejection → `hold('after-import')`), then `consumeAll`, then `ack`. No `attemptVerdict`, no `offerReports`; the Kotlin-pinned table (`Sch/scheduleVerdict.ts:1-5`) is unchanged. A mixed occurrence is held `unreadable` (kept, MC-350).
  - `KNOWN_NEEDS = ['tool-outcomes']` on the success path (`:549-552`). The settled path needs no page check: the server lists an unknown token `unreadable`, which `handle` holds at `:544-545` (E7).
- `Sch/nodeOutboxDrain.ts` (VERIFIED `:83-99`): a `dropped` record whose header `kind` is `exception-report` is consumed without the "reply dropped" notice. **[r3] E-e:** its changes still reach the page through the run's own `failed` outcome (whatever its reason), which carries them to the journal carrier; a later restore does not rewrite that outcome, since the ledger is kept.
- New `Sch/scheduleToolReport.ts`:
  - **[r3] N1:** `readToolsMember(value: unknown): ToolsMember | null` narrows the boundary value: an object with `policy` in `deny|notify|skip`, `exceptions` an array of `{tool: string, cap: string, outcome: string, reason: string in UNATTENDED_REASONS, n: positive integer}`, optional `more`/`ran` non-negative integers, optional `undo {ws: string, run: string}`. Anything else → null.
  - `reportRecord(key, blob)` (from `afterImport` and `onRecordReport`): `readToolsMember(blob.tools)`; null or no exceptions → nothing shown, resolves (the record is consumed); `deny`: one toast naming the run and up to three reasons; `notify`: plus one `Notification` when `pageCanNotify` allows (MC-14696); `skip`: nothing (MC-14697). Never throws for a malformed member. Show, then consume (MC-13930 order).
  - `reportRunChanges(report)` (journal carrier, F4): for every `failed` outcome, any reason including `stopped`, `timeout`, `interrupted`, `not-delivered`, `cap-tokens`, `rounds`, of an item with `tools:true` in a conversation bound to an assistant, on a Node page: `ws = assistant:<id>`, `run = schedRunId(id, slot, slotAt)`; reads the run's journal state (`replyUndoState`, below); done entries → "{name} stopped after changing {n} files" with Undo when the state is `available`, else the "no longer available" line; any pending entry → "may have changed files" wording (`M/mcp.ts:401-415`, `F/folderUndo.ts:655-711`); no entries → nothing. **[r3] E-h:** it answers a `post()` closure (or null) instead of posting.
- `Sch/runNotices.ts` `take` (`:158-171`): for an `outcome` with `state === 'failed'`, before the `stopped` early return (`:166-168`), `void import('./scheduleToolReport').then((m) => m.reportRunChanges(report)).then(hold)`; failures logged, never thrown. **[r3] E-h:** the closure joins a fourth held list `changes` (at most 8; oldest dropped beyond, its Undo stays in the assistant's panel), `isHeld` counts it, and `flush` (`:119-130`, which already returns while hidden) runs and clears it after the three buckets, so a hidden page posts nothing until visible and each notice posts at most once (VERIFIED visibility hold `:16-18`, `:119-141`, `:196-200`). **[r3] E-d:** the T11 walker follows dynamic `./` imports (`Sch/tests/scheduleModuleGraph.test.ts:137`), so `scheduleToolReport.ts` and its `./` imports join the closure: the constraint is that it reaches none of `runCommands.ts`, `scheduledRun.ts`, `scheduledRunBoot.ts` (it imports `schedTools.ts`, which imports none of them).
- **[r3] `F/folderUndo.ts` reader (N2):** `replyUndoState(ws, canon, run): Promise<'available' | 'gone' | 'none' | 'off'>` beside `replyUndoAvailable` (`:880-898`), same reads: index not `ok` or `boundTo` false → `off`; no entry with `ownsEntry`, `rootKey` and `run` matching (any state, any op but `mark`) → `none`; such entries but no step with copies (`stepHasCopies`, `:867-877`) → `gone`; else `available`. `replyUndoAvailable` unchanged (its callers unchanged).
- **[r3] `M/toolAudit.ts` reader (N2):** `auditShowsRunWrite(run): Promise<boolean>` over `listAudit()` (`:665-679`): true when an entry has `run === run`, `cap === 'folder-write'` and `dec` `covered` or `auto-create`. This is store2-free (the byte-store key `consent/tool-audit.json`, which the runner writes under `RUNNER_TOOL_KEYS`) and sound as a "let a write through" signal: a folder-tier cover and an auto-create are logged, awaited, before the call may go, and an unwritten entry ends the cover (VERIFIED `M/toolAuthorize.ts:898-904`, `:824`). It means "a write was let through", so it can also be true for a run whose writes all failed; the line it shows ("no longer available") is still true then (nothing to undo).
- New `src/lib/Utility/ScheduledReplyUndo.svelte` beside `IrisTurnCards` in `UtilityScreen.svelte`: considered only on an assistant turn whose id equals `schedRecordKey(id, slot, slotAt, n) + '/a'` for some `n` in `1..ATTEMPT_KEYS`, with the preceding user turn's `sched` and `at` supplying `id, slot, slotAt` (E9; `Sch/scheduleIntake.ts:495-496`); a regenerated reply has a random id and gets none; bound assistant, Node page. **[r3] N2, MC-15720:** one `replyUndoState` read per mount:
  - `available` → "Undo this reply" (existing key `folderUndoThisReply`), acting through `folderUndoRun` + `FolderUndoPanel`;
  - `gone` (case i) → the "no longer available" line, no button;
  - `none` → `auditShowsRunWrite(run)`; true (case ii) → the same line; false → nothing;
  - `off` → nothing (no bound folder: no Undo to offer, as r2).
  - **Implementation note (both gone):** when neither the journal nor the approval log holds the run (both evicted, or the log was cleared), no record remains that the run changed files, so the control is hidden. The session records this as a clarification under MC-15720, not a new question.

**Stage E: native PC row (C11)** as r1 §E, with the timed-out run reported by the journal carrier, plus one row where the `exception-report` append is refused (fault-injecting proxy) and the changes are still reported.

## Expected files

Prod: `S/scheduleOutbox.cjs`, `S/runnerWriteGuard.cjs`, `S/server.cjs` (two sites); `M/unattended.ts` (new), `M/toolAuthorize.ts`, `M/mcp.ts`, `M/folderclient.ts`, `M/toolAudit.ts` (`bindAuditRunId`, **[r3]** `auditShowsRunWrite`), `src/ts/process/request/toolLoop.ts`, `U/advertisedFor.ts`; `Sch/schedTools.ts` (new), `Sch/unattendedRun.ts` (new), `Sch/scheduledRun.ts`, `Sch/scheduledRequestRest.ts`, `Sch/scheduleClaimPort.ts`, `Sch/scheduledRunBoot.ts`, `Sch/nodeIntakeHost.ts`, `Sch/scheduleIntake.ts`, `Sch/nodeOutboxDrain.ts`, `Sch/scheduleToolReport.ts` (new), `Sch/runNotices.ts`, `F/folderUndo.ts` (**[r3]** `replyUndoState`); `src/lib/Utility/ScheduledReplyUndo.svelte` (new), `src/lib/Utility/UtilityScreen.svelte`; `src/lang/en.ts` + 7 locales (translator). Tests in each area's `tests/` plus `src/ts/storage/tests/`; `Sch/tests/nodeRunnerRun.test.ts` N-8 rows (`:323-345`) move to the new `loopFor` signature (same assertions). No `areaParts.ts` change. Estimate 650-900 prod / 1,100-1,400 test.
Node-run rule: `M/unattended.ts`, `Sch/schedTools.ts`, `Sch/unattendedRun.ts`, `Sch/scheduleToolReport.ts` hold no static `platform.ts` import, directly or transitively (E6).

## Invariants and compatibility

Changed critical contracts and reviewer `opus-reviewer`: as r1's table, with these failure scenarios: security (9) an unattended refusal decided at execution time escapes the policy; save-format (5) a `tools` member pushes a header past 32 KiB; persisted-read-write-gc (4) an `exception-report` read through `attemptVerdict`; durability (3) a retry after a dispatched write of unknown outcome; **[r3]** persisted-read (4) a record's `tools` member lost between the outbox and the report.

1. No unattended call asks, auto-approves or deletes (MC-12894, MC-14692, MC-14693).
2. Authority is read fresh per call; a failed read refuses (`tools-off`).
3. Every refusal in the mapping domain, decision-time or execution-time, read or write, takes the policy exactly once with a reason from the closed set; outcomes outside the domain never do; the run continues (MC-14242).
4. A run that dispatched a call is never retried.
5. A tool-free run's record is byte-identical to S3a-2's; tools data never causes a refused append; outbox `v` stays 1.
6. A record with an unknown `needs` token or kind is kept unread by server and page (MC-350); an `exception-report` is never read through the verdict table.
7. Every `failed` outcome of a tools item whose run left journal entries is reported with Undo or the "no longer available" line, whatever the record path did (MC-14827).
8. Runner-key writes only in the two P1 families (MC-14823).
9. `schedRunId` pure, identical in runner and page, never a 6-hex attended id.
10. No provider check added (MC-14640); Android and Tauri unchanged; `.bin`/`.rtb` unchanged (MC-175, MC-223); no store2 format change.
11. **[r3]** A record's `tools` member reaches `reportRecord` unchanged; a malformed one shows nothing and never holds the record.
12. **[r3]** The imported scheduled reply shows Undo while the journal holds the run with copies, "no longer available" while the journal or the approval log still records a let-through write of the run, and nothing once neither does (MC-15720).

## Acceptance scenarios

- A17 No unattended call asks or deletes; each in-domain refusal takes the policy once with its reason, at decision or execution time (reads included); out-of-domain outcomes pass through; each mutant fails in one layer.
- A18 A failed or stopped run that changed files is reported with Undo on the next page whatever ended it (timeout, Stop, restore, runner kill, lost record), held while the page is hidden; the day limit ends a run keeping its work; a run with a dispatched call is not retried; a failed tool-loop setup settles `failed: request failed` at once.
- A19 Runner key: only the two families on every write route; mixed batch refused whole.
- A21 `needs:['tool-outcomes']` imported by this build, held by an older one; an `exception-report` is shown then consumed, never held as unreadable, never reported as `network`; a dropped one shows no reply notice.
- A22 Only the imported scheduled reply offers "Undo this reply", on any page while the log holds its changes; after eviction it says Undo is no longer available while the journal or the approval log still records that the run changed files, and is hidden when neither does (invariant 12, MC-15720 clarification); a regenerated or tool-free one offers none (MC-15720).
- A23 `deny` one toast with reasons, end to end from the real record through the real intake; `notify` plus one Notification when permitted; `skip` no report; a malformed member shows nothing and the record is consumed.
- A24 Sixteen 10 KB model tool names do not cost the reply.

## Required tests

Classes: NR new rule, CG compatibility guard (passes before and after, said so), DG diagnostic. S3b-2 adds behaviour, so no RR. "Red at base" rows are DESIGNED, NOT DEMONSTRATED: run red on `8a4d4d5ee` with an assertion failure (not import or missing export), without importing new modules, or relabel. Fixtures from real producers (MC-329): headers from `deliverNode` (captured from the runner harness's `append` seam) and `exceptionReportHeader`, arms from `writeArm`, journal rows from `journaledWrite`, grants from `addFolderTierGrant`, refusals from the real `writeTool`/`codedReply`/`folderStopDecision`, audit entries from the real `appendAuditAwaited` on a loop bound with `bindAuditRunId`.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T3b-21 | `unattendedGate` table (r1) | NR | n/a | unit |
| T3b-22 | Gate-refused classes reach no preview/tier/backend/slot/ask spy (r1) | NR | red at base: `folder_delete` reaches the slot/dialog spy | `decideToolCall` seams |
| T3b-23 | Each tier miss returns its own reason, slot and dialog spies at zero; with (b) removed the belt answers `class` | NR | red at base: dialog spy called | folder plan seam |
| T3b-24 | Policy once with reason for: pre-check `no-folder`/`folder-missing`; preview-time `workspace-full`; execution-time `workspace-full` and `not-consented` from `writeTool`; **[r3] execution-time `root-missing` from a `folder_read` (`codedReply`) → `folder-missing`; `no-right` from the grant-call check**; backend text kept; **[r3] each execution-time row's `cap` is `folder-read`/`folder-write` as classified** | NR | n/a | W1 fixture, low caps, native fake answering codes |
| T3b-25 | Domain: deny/notify → loop `denied`, record `denied`; skip → loop `refused`, record `skipped`; pass-through rows: `stoppedBefore`, budget stop, dispatch stop, `error`, unknown outcome, `limit` wind-down in a sub-task, `args-changed`/`changed`/`closed`, **[r3] `run-limit` from the native fake**: no `onException`, content unchanged | NR | n/a | unit + `decideToolCall` seams + `runSubTask` |
| T3b-26 | Revocation between two calls (r1 list); snapshot rejects / `ok:false` → `tools-off` | NR | n/a | runner seams, `nodeServerFixture` |
| T3b-27 | Real `deliverNode` header: tool run carries `needs`/`tools`; tool-free equals a golden computed at base; 16 names of 10 KB → append accepted, names clipped, `more` counted; base header near the limit → tool-free header sent, reply kept | NR + CG (golden half: passes before and after) | n/a | real runner seam, real `parseAppend` |
| T3b-28 | A folder write ending `error`/unknown outcome, then a transient provider failure → no retry; a refused-only attempt then a transient failure → retried; `budget` stop at `tokensLeft` → `failed: cap-tokens`, `end:'day-tokens'`; after an abort `dispatchGate` answers `stop`; **[r3] `loopFor` rejects → ledger `failed: request failed` settled in the same run, request spy at zero, no record appended** | NR | n/a | loop seams, fake clock, `nodeRunnerRun` harness |
| T3b-29 | Runner key on all 14 routes (r1) | NR | red at base: family write 403 | `nodeServerFixture` |
| T3b-30 | C11 native PC row (Stage E) | DG | n/a | real Chromium, server, mock provider |
| T3b-31 | Node `tools:true` + `auth.tools` runs pure and delegate; without `auth` tool-free; preview request bytes unchanged for a tool item; Tauri/Android unchanged | NR + CG (preview, Tauri/Android: pass before and after) | red at base: `failed: tools requested` | `scheduledRunHarness.ts` |
| T3b-32 | Advertised set without `folder_delete` (r1) | NR + CG | red at base: `folder_delete` present | `assembleRunScope`, `buildTurnScope` |
| T3b-33 | `schedRunId` pure, 42 chars; runner's journal and audit entries carry it; page derivation equals the record's `tools.undo`; `undo` present when the only write ended unknown outcome | NR | n/a | real `journaledWrite`, real `appendAuditAwaited`, `importPair` |
| T3b-34 | Server `exception-report` rules (r1) | NR | red at base: `needs:['tool-outcomes']` append 400 | `nodeServerFixture` |
| T3b-35 | Page: token imported; other token held on success and settled paths; `exception-report` occurrence: `onRecordReport` then consume, never held `unreadable`, no `network` report, rejection holds `after-import`; older-build fixture (`KNOWN_NEEDS=[]`, no `kind`) holds both. **[r3] N1 end to end:** (a) a reply header captured from the real `deliverNode` of a `deny` run with two refusals, appended by the runner key to the real server, read by the real Node host and intake core with the production `nodeIntakeSeams` `afterImport` → the toast seam receives one toast naming both reasons, then consume; (b) the same for an `exception-report` from `exceptionReportHeader` through the report branch; (c) a blob without `tools` keeps exactly today's keys (`toStrictEqual`) | NR + CG (older-build rows and (c): pass before and after) | red at base (listing row): the `exception-report` listing is held (`needs`), consume spy at zero; (a)/(b) n/a (need new modules) | `nodeIntake.test.ts` real-server fixture (`startNodeServer`, `outboxAppend` on the runner key), headers from the producers, toast and Notification seams spied (not `reportRecord`) |
| T3b-36 | Report toasts and Notification (r1). **[r3]** `readToolsMember` table; a malformed member (non-object, `exceptions` not an array, unknown reason, negative `n`) from a producer header with only `tools` replaced → no toast, no throw, record consumed (through the real intake); `notify` with permission → one Notification, without → none | NR | n/a | toast/notification seams; malformed rows start from a real producer header (boundary guard: a real producer never writes them) |
| T3b-37 | Journal carrier: `failed` outcomes `stopped`, **`timeout`** (E-c), `interrupted`, `not-delivered`, `cap-tokens` of a tools item with done entries → Undo toast; copies removed → "no longer available" line; a pending entry → "may have changed"; tool-free item, no entries or unbound conversation → nothing; `exception-report` first append 423 then 200 (retried), all three refused (changes still reported), **[r3] key equals the final attempt's `schedRecordKey`; a 409 `schedule-outbox-conflict` ends the tries after one and leaves the stored record; hidden page → nothing posted, posted once after a visibility change, not again on a second** | NR | n/a | journal fixture from `journaledWrite`, runner seams, `installRunNotices` with fake `visible`/`onVisible`/`after` |
| T3b-38 | `ScheduledReplyUndo` (jsdom): imported turn `<recordKey>/a` with copies → Undo; a regenerated assistant turn after the same user turn → none; attended, tool-free, off Node → none. **[r3] MC-15720 states:** (i) run's entries present, copies removed → "no longer available" line, no button; (ii) run's entries evicted (index without them) and the approval log holds a `covered` `folder-write` entry of the run → the same line; (ii-neg) the log holds only a `refused` entry of the run, or a `covered` entry of another run → nothing; both gone (no entries, no audit entry) → nothing | NR | n/a | component test; turns from real `importPair`, journal from real `journaledWrite` then eviction through the real cap path or a `removeEntries` of the real index, audit entries from real `appendAuditAwaited` with `bindAuditRunId` |
| T3b-39 | Module graph: transitive value-import closure of the four new modules and `M/unattended.ts` reaches no `platform.ts`; T11 closure (dynamic `./` imports included) still excludes `runCommands.ts`, `scheduledRun.ts`, `scheduledRunBoot.ts` from `runNotices.ts` and `nodeIntakeHost.ts` | NR | n/a | `scheduleModuleGraph.test.ts` walker extended to `src/` and `../` specifiers |
| T3b-40 | Locale parity | CG (passes before and after) | n/a | `localeParity` |
| T3b-41 | Dropped drain: an `exception-report` dropped record consumed with no reply-dropped notice; a reply record still noticed | NR + CG (reply row) | red at base: notice posted for the report record | drain deps, header from the producer |

## Mutants to kill

| Mutant | Must fail |
|---|---|
| Gate judges class without url; ignores `files`; lets `folder-delete` continue | T3b-21, T3b-22 |
| (b) removed (belt answers `class`, not the miss reason); (b) and belt both removed | T3b-23 |
| Execution-time refusal not mapped; mapped twice (decision and execution) | T3b-24 |
| **[r3]** `codedReply` omits `code` (read-time refusal not mapped) | T3b-24 |
| **[r3]** Execution-time row's `cap` null or fixed to `folder-write` | T3b-24 |
| `stopped`, `error` or `limit` mapped; reason-less changed-file refusal mapped; **[r3] `run-limit` mapped** | T3b-25 |
| Snapshot read once per run; failed snapshot continues | T3b-26 |
| `needs` omitted on a tool run / added to a tool-free run; name not clipped; no fit loop | T3b-27 |
| `executedTool` from `ran` steps; day stop reads `stopped`; `dispatchGate` goes after abort | T3b-28 |
| **[r3]** `loopFor` rejection falls back to the tool-free loop; rejection escapes `produce` (no settle) | T3b-28 |
| Prefix without slash; batch judged by first key; upload/touch given `allow` | T3b-29 |
| Preview calls the tool `loopFor` | T3b-31 |
| `folderDelete:false` ignored | T3b-32 |
| Run id includes the attempt; `undo` only on a `ran` step with an undo ref | T3b-33 |
| Server accepts `exception-report` without token or with a body | T3b-34 |
| `exception-report` read through `attemptVerdict`; consumed before shown | T3b-35 |
| **[r3]** `readBlob` drops `tools` | T3b-35 (a), (b) |
| **[r3]** Node seams omit `afterImport` (or `onRecordReport`) | T3b-35 (a), (b) |
| **[r3]** `readBlob` always sets `tools` (undefined key on a tool-free blob) | T3b-35 (c) |
| Toast for `skip`; Notification without permission | T3b-36 |
| **[r3]** Malformed member throws (record held) / shown anyway | T3b-36 |
| Carrier only for `interrupted`; carrier skips `stopped`; single append try | T3b-37 |
| **[r3]** Report key from attempt 1 instead of the final attempt; 409 conflict retried | T3b-37 |
| **[r3]** Changes toast posted while the page is hidden | T3b-37 |
| Undo matched on "preceding user turn has `sched`" | T3b-38 |
| **[r3]** Control hidden when `replyUndoAvailable` is false (r2 behaviour) | T3b-38 (i), (ii) |
| **[r3]** Audit signal counts any entry of the run (a `refused` one) or ignores the run id | T3b-38 (ii-neg) |
| **[r3]** Line shown when neither journal nor log holds the run | T3b-38 (both gone) |
| Static `platform.ts` import two hops deep | T3b-39 |
| Dropped report posts the reply notice | T3b-41 |

## New `en.ts` keys

As r1 (about 18 under `scheduledRuns`); `mayHaveChanged(name)` also covers a pending entry. **[r3] N2:** one key for the control's case (i) and (ii), drafted per `docs/workflow/ui-copy.md` and the ui-copy skill (plain, names the consequence, no cause the page cannot know):
- `scheduledRuns.replyUndoGone: "Undo is no longer available for this reply." [r3 R3-1: second sentence dropped]`
If r1's list already holds a "no longer available" line for the changes toast, the coder uses one key for both. The button reuses the existing `folderUndoThisReply` ("Undo this reply"). Coder applies the ui-copy skill (the string states an unavailability, so Gate 2 copy review is Opus per ui-copy.md step 4); translator adds the 7 locales and passes `localeParity`.

## Questions for the maintainer

- **QA-5** not asked (SV 1 confirmed, G1 check 4); kept as r1 for reopening only.
- **QS-7 dropped** (E2): MC-14827 (product ruling) decides it.
- **QS-8 answered** by MC-15720 (Kind: product ruling, option a). No question remains. The both-gone case is a clarification, not a question (Open items).

## Risks and trade-offs

- **Notices for one failed run:** the ledger's failed-outcome toast, the changes toast, and (deny/notify, record delivered) the denial toast. Accepted as separate facts; merging them is a later UX change (G2 non-blocking note).
- **Best-effort denial report of a failed run:** a lost `exception-report` loses only the denial toast (MC-14242 "report once" is then not met for that run); changes are never lost.
- **Carrier needs the schedule and binding:** a deleted schedule or conversation gives no changes toast; its entries stay in the assistant's Undo panel.
- **Conservative retry:** a dispatched pure sub-task call blocks a retry.
- **Old open tab across a server upgrade:** its drain would word a dropped `exception-report` as a dropped reply (copy only; nothing lost).
- **[r3] Audit signal (N2 case ii):** the approval log is a ring (1000 entries, 90 days) the person can clear, so case (ii) can end before or after the journal's eviction; once both are gone the control hides (implementation note). "Let through" can include a write that then failed; the line shown is still true. One `listAudit()` read per mounted control in case `none` only.
- **[r3] Held changes notices:** at most 8 held while hidden; a page killed while hidden loses the toast only (as `runNotices` already accepts); Undo stays in the assistant's panel.
- Journal eviction (R-3), run id length (42 chars), one snapshot read per call: as r1.

## Rewrite alternative

Not required. G2 "Simpler path": none beyond what r2 adopted; N1 and N2 are plumbing gaps, not structural.

## Gate 1 r1 dispositions

| Finding | Disposition | Change / evidence |
|---|---|---|
| F1 | ACCEPTED | VERIFIED `M/folderclient.ts:552-563`, `F/folderApproval.ts:390-392`, `M/toolAuthorize.ts:348-355`, `toolLoop.ts:197`. `code` carried on decision and tag; execution-time seam in `callMCPTool`; domain table; T3b-24 rows; mutants. |
| F2 | ACCEPTED | VERIFIED `M/toolAuthorize.ts:304-306`, `:346-347`, `:568-570`, `:340-345`; `subRun.ts:51`. Closed domain with explicit pass-through list; T3b-25 rows; mutants. |
| F3 | ACCEPTED | VERIFIED `M/mcp.ts:446`, `toolLoop.ts:501-512`, `Sch/scheduledRun.ts:706`. `executedTool` counts `dispatchGate` go-answers; T3b-28 row; mutant. |
| F4 | ACCEPTED via G1's simpler path | VERIFIED `M/mcp.ts:401-415`, `Sch/scheduledRun.ts:806-838`. Journal carrier for every failed outcome incl. pending-entry wording; `undo` whenever folder writes were advertised; `exception-report` denial-only, best effort; T3b-37 rows. |
| F5 | ACCEPTED | VERIFIED `Sch/scheduleVerdict.ts:41-55`, `Sch/scheduleIntake.ts:544-545`, `:397-407`. Report branch in `handle` before `attemptVerdict`; Kotlin table unchanged; T3b-35 rows. Also found: dropped drain copy (T3b-41). |
| F6 | ACCEPTED | VERIFIED `S/scheduleOutbox.cjs:396-397`, `Sch/scheduledRun.ts:825-827`. `clipToolName`, 4 KiB member cap, whole-header fit with tool-free fallback; T3b-27 rows. |
| E1 | ACCEPTED | `U/subRun.ts` citations corrected (`:51`, `:56`, `:71`, `:76`, `:78-79`). |
| E2 | ACCEPTED | QS-7 dropped; MC-14827 cited. |
| E3 | ACCEPTED | `produce`, `:586`, `nodePreClaimSkip`, seam signature named; one loop per run. |
| E4 | ACCEPTED | Belt reason `class`; "both removed" mutant. |
| E5 | ACCEPTED | `tools-off`; T3b-26 row. |
| E6 | ACCEPTED | Transitive walker; `M/unattended.ts` covered. |
| E7 | ACCEPTED | Settled-path hold via server `unreadable`; T3b-35 both paths. |
| E8 | ACCEPTED | `'day-tokens'` cause; T3b-28 pin. |
| E9 | ACCEPTED | Match `<recordKey>/a`; T3b-38 regenerated row. |
| E10 | ACCEPTED | 42 characters. |

## Gate 1 r2 dispositions

| Finding | Disposition | Change / evidence |
|---|---|---|
| N1 (SUBSTANTIVE) | ADDRESSED | VERIFIED `Sch/scheduleIntake.ts:146-188` (`readBlob` rebuilds from named fields), `:519-521` (`afterImport(successKey, blob)`), `Sch/nodeIntakeHost.ts:62-67` (`tools` would sit in `header.blob`, serialized whole into the listing), `:195-207` (Node seams supply no `afterImport` today). `IntakeBlob.tools?: unknown` copied only when present; `readToolsMember` narrows in `scheduleToolReport.ts` (malformed → no toast, consumed); Node seams wire `afterImport`/`onRecordReport` lazily; T3b-35 (a)(b)(c) end to end on the real server fixture with producer headers, toast seam asserted; T3b-36 malformed rows; mutants "readBlob drops tools", "Node seams omit afterImport", "always sets tools", "malformed throws". |
| N2 (SUBSTANTIVE) | ADDRESSED (reviewer's options i and ii) | VERIFIED `F/folderUndo.ts:866-898` (`replyUndoAvailable` false for no copies and no entries alike), `F/folderUndoPlan.ts:271-282` (`replyScope`), `M/toolAudit.ts:41-64` (`AuditEntry.run`), `:665-679` (`listAudit`), `M/toolAuthorize.ts:898-904`, `:824` (cover and auto-create logged, awaited, before the call goes). `replyUndoState` four states; `auditShowsRunWrite` for case (ii); control: Undo / "no longer available" / hidden; both-gone hidden as an implementation note for the session to record under MC-15720 (no amendment: no record remains that the run changed files); T3b-38 rows (i), (ii), (ii-neg), both gone; key `scheduledRuns.replyUndoGone` drafted; three mutants. |
| E-a | ADDRESSED (one-line fix preferred by the brief) | VERIFIED `M/folderclient.ts:198-200` and its call sites `:290`, `:326`, `:330`, `:333`, `:383`, `:403`; `:606`, `:609`. `codedTag(code)` at every coded site; `StepTag.code` memory-only (`toolLoop.ts:246-263`, `M/mcp.ts:464-465`); T3b-24 read row; mutant. |
| E-b | ADDRESSED | VERIFIED `F/folderWireParse.ts:60` (`NODE_FOLDER_CODES`), `F/folderApproval.ts:384`. `run-limit` removed from the domain, listed as pass-through; T3b-25 row; mutant. Native citation `grants.rs` taken from G2 (not reopened: Rust, not on the Node path). |
| E-c | ADDRESSED | VERIFIED `Sch/scheduledRun.ts:600-603`, `:744-746`. T3b-37 reads `timeout`; `interrupted` kept as its own row. |
| E-d | ADDRESSED | Reason reworded: the walker follows dynamic `./` imports (G2 cites `scheduleModuleGraph.test.ts:137`; not reopened this pass); constraint stated; T3b-39 names `nodeIntakeHost.ts` too, since it now lazily imports `scheduleToolReport.ts`. |
| E-e | ADDRESSED | Stage D drain bullet: the run's own `failed` outcome carries the changes; the ledger is kept across a restore. |
| E-f | ADDRESSED | Key = final attempt's `schedRecordKey`; "without a reply" = never reached `deliverNode`; 409 `schedule-outbox-conflict` ends the tries (VERIFIED `S/scheduleOutbox.cjs:460-475`); T3b-37 rows; mutants. |
| E-g | ADDRESSED | Rejected `loopFor` → `failed: request failed` at once, no fallback (VERIFIED settle path `Sch/scheduledRun.ts:563-570`, existing reason `:640`); T3b-28 row; mutants. |
| E-h | ADDRESSED | Changes closure held in `runNotices` and posted by `flush`, which waits for visibility (VERIFIED `Sch/runNotices.ts:16-18`, `:119-141`, `:196-200`); T3b-37 row; mutant. |
| E-i | ADDRESSED | `cap` re-derived with `classifyCapability(url ?? '', name, args)` (VERIFIED `M/toolAuthorize.ts:552`); T3b-24 assertion; mutant. |

## Premises

- REOPENED this pass (r3): `Sch/scheduleIntake.ts:60-210`, `:460-630`; `Sch/nodeIntakeHost.ts:1-208`; `Sch/scheduledRun.ts:540-860`; `M/toolAudit.ts` (whole); `M/toolAuthorize.ts:880-930` and grep for audit and `classifyCapability` sites; `M/folderclient.ts:190-204`, `:540-620` and grep for `codedReply`/`folderCodeTag`; `F/folderApproval.ts:360-410`; `F/folderUndo.ts:860-910`; `F/folderUndoPlan.ts` grep (`:31-64`, `:271-282`); `F/folderWireParse.ts` grep (`:38`, `:54`, `:60`); `toolLoop.ts:246-263`; `M/mcp.ts:420-480`; `M/toolCapability.ts` grep (classes `folder-write`/`folder-delete`); `Sch/runNotices.ts` (whole); `Sch/nodeOutboxDrain.ts` grep; `S/scheduleOutbox.cjs:450-481`; `Sch/tests/nodeIntake.test.ts:1-40` (real-server fixture); `src/lang/en.ts:7470-7510`; `docs/workflow/ui-copy.md`; MC-15720 text.
- REOPENED in r2 (not changed by G2): as r2's list.
- INHERITED FROM r1 / SIZING (not reopened): `runnerWriteGuard.cjs` sites, `server.cjs` routes (probe-confirmed by G1, re-run by G2), `unattendedGate`/`tierMissReason` fact sources, `advertisedFor.ts`, `scheduleClaimPort.ts`, `scheduledRunBoot.ts`, `UtilityScreen.svelte`, journal caps, WS N-1..N-14; r1's `en.ts` key list.
- TAKEN FROM G2, not reopened: `grants.rs` meaning of `run-limit`; `scheduleModuleGraph.test.ts:137` dynamic-import walk.
- INFERRED: a Node runner's failed settle reaches the attended page's report drain as today's failed-outcome toast does (G2 traced `scheduledRunBoot.ts:216-221`, `scheduleNoticeViewer.ts:61-63`); no claim lease breaks on a ≤ 8 s overrun (G2: plausible, grep); the S3a-2 base header leaves room for a 4 KiB member in ordinary cases (the fit rule does not rely on it); `listAudit` on the attended Node page reads the same `consent/tool-audit.json` the runner wrote (one byte store on the Node server).
- UNVERIFIED: whether `appendAuditAwaited` on the runner key succeeds end to end after the widening (T3b-29, T3b-30; T3b-38 case ii depends on it in production, not in its fixture).

## Open items

- **Clarification for the session to record under MC-15720** (Kind: product ruling, clarification, not a new question): when neither the folder change log nor the approval log holds a scheduled run, no record remains that it changed files, so the imported reply shows no Undo control. The approval log's let-through folder writes of the run count as the record that it changed files.
- Stale line `Agents/Maintainer-Context.md:58955-58957` (pending-ID note; assigned MC-14823..14829). Owner lane A; not edited.
- Artifact: `C:\Users\yor42\AppData\Local\Temp\nodes3b2\PLAN-S3b-2.md` (this file, overwritten). No repository writes; no scratch probes run; no tests run.

## Gate 1 r3 dispositions ([EDITORIAL], `g1-s3b2-r3.md`; applied by the session)

| Finding | Disposition |
|---|---|
| R3-1 | ACCEPTED. `replyUndoGone` keeps only "Undo is no longer available for this reply." A run whose journal entries are all reversed (already undone) maps to hidden, as the attended control behaves. T3b-38 gains a row: a reply undone through `folderUndoRun`, remounted, shows no claim that changes remain; mutant: old two-sentence copy or "all reversed" mapped to `gone`. Gate 2's copy check covers the unavailability wording. |
| R3-2 | ACCEPTED. A rejected `loopFor` settles `failed` with `interruptedCause() ?? 'request failed'`; T3b-28 gains the abort/Stop/restore-during-`loopFor` row (Stop reads `stopped`, no failure notice). |
| R3-3 | ACCEPTED. Clarification recorded under MC-15720 in `Agents/mc/nodes3b2.md`. |
| R3-4 | ACCEPTED. A22 aligned with invariant 12. |
| R3-5 | ACCEPTED. Node seams: `afterImport`/`onRecordReport` load `scheduleToolReport` only when `blob.tools !== undefined`; a tool-free import is today's path byte for byte. T3b-35 asserts a tool-free import with a rejecting import seam is not held; mutant: unconditional import. |
