STATUS: PLAN READY (revision 2.1: r2 plus the Gate 1 round 2 closures in section "r2.1" at the end, which win over earlier text)

# #2323 / #2322 design, revision 2: approve hook (B-S1) and durable pause for tool-bearing unattended runs

Revision 2, written by a fresh designer after the Gate 1 round 1 `[REJECT]` (g1-r1.md), the senior-advisor challenge (ADVISOR.md, PROCEED WITH CHANGES) and the maintainer rulings MC-14704..14709 and unattended-design-P1 (`Agents/mc/unattended-design.md`). It is written to scratch; the orchestrator places it at `Agents/stages/2323/DESIGN.md`. Text from r1 is kept where it is unchanged.

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/unattended-design`, HEAD 8262c0059. Method: Read and Grep of the source only. Nothing was executed, LSP was not used, and no repository file was written.

Labels:
- READ: opened at the cited line at 8262c0059.
- INFERRED: reasoned from READ facts.
- UNKNOWN: needs a named observation.
- INHERITED: taken from SPIKE.md, ADVISOR.md or g1-r1.md without reopening; the source is named.

MC-14700..14709 and unattended-design-P1 are not reopened.

## Summary

1. **T1 = #2322, build now, tool ask only.** MC-14703 and the unattended-design-P1 scope cut. T1 adds one root-resolved `approve` member on `ToolLoopState`, read only through `approverOf`. It replaces only the `askToolApproval` call (toolAuthorize.ts:823). The answer is narrowed at the seam to `once`/`deny` with `by: 'user'|'policy'`, and a `policy` answer can only deny (G1-1, MC-12894). A policy deny is a `refused` step with no `via`, a fixed model text, and audit `src:null`, never `'dialog'` (G1-2). With the member unset, behaviour is today's. 2 app files, 1 test file; `stdioApproval.ts` is untouched.
2. **The hook is not the authority seam (C6).** The T1 PR and the #2454 handoff say so. The authority source needs a cover-level ceiling and an advertised-set rule, both owned by S3b sizing. T1 does not generalise `authorityCeiling`.
3. **Durable pause (B1-B3, built after #2454 merges, MC-14700).** One logical record behind a port with two backends (C3).
   - Node: S3b's server-owned, fsync'd, compare-and-set + `writeId` record. The runner writes through runner routes, viewers answer through the answer route, and the discard happens inside the server's restore-clear commit (D0 D-10).
   - Tauri: `consent/tool-pauses.json`, only if S3b gives Tauri a host. No Android build writes it before Android has a consumer.
4. **Resume runs the recorded call (MC-14708).** After setup and before the first model request, the run submits the recorded call through `callTool`. The resume claim is the durable consumption, written before dispatch. Every check still applies: revocation (MC-14704), server rev, workspace and folder binding (G1-5), covers, and a recomputed view whose hash covers only change-describing fields (C2).
5. **Conversation (MC-14709).** No unanswered turn of a paused run stays. The resumed pair lands at the current tail, on every host (F-conv).
6. **Continuation (B3) is gated on P0.** The note lists only side-effecting done calls, with outcome words and no tool output. Replay covers only side-effecting calls; reads run again (C5). A format that fails P0 gets no continuation: the approved call still runs, then the run finishes and reports.
7. Two open product questions (OQ-1, OQ-2) block B1 only. Nothing blocks T1.

## Requirements and scope

- **R1, T1.** An `approve` hook with root resolution, for the tool-approval ask only. The default is `askToolApproval`. S3b's onException (MC-14242) and its remote asker plug in as a policy. Tests assert the tool outcome (R-B4, 2282 REPORT.md:156) and the attribution.
- **R2, B1-B3.** The pause:
  - Ends the run at the approval point and persists the pending call outside the transcript.
  - Resumes as a fresh run that submits the recorded call (MC-14708).
  - Expires per schedule (1 h to 7 d, default 24 h); expiry counts as deny (MC-14702/14705).
  - A revoke voids a saved answer (MC-14704).
  - Later slots run and may pause, up to the 8-entry cap (MC-14706).
  - Posts one system notification per pause (MC-14707).
  - Is discarded with a notice on a restore (MC-14702).
  - Lands its pair at the tail (MC-14709).
  - Needs no adapter change (MC-14701, MC-13571).
- **Out of scope.**
  - The spawn-consent kind, r1's H8-H10 and M6-M7: these move to the later ticket "first desktop Tauri unattended tool host" (unattended-design-P1, `Kind: scope cut`; MC-13572 stands).
  - Attended durable pause, E1 native tool runs, Utility writes to `side.mcp-tool-calls`, #2459, #2461, MC-14286, MC-14631, and any adapter change.
  - `utilityRefusal` for `pluginmodel:::` presets: a leftover for S3b (O4).

## Approach and stages

### A. T1 (#2322): the `approve` hook

**Shape** (toolLoop.ts, beside `budget`/`dispatchGate`, :95-105 READ):

```ts
/** What a run owner may be asked. A union so a later kind (the desktop spawn consent) is additive. */
export type LoopAsk =
    | { kind: 'tool', request: ToolApprovalRequest, call: { name: string, url: string, cap: CapabilityClass, args: unknown } }
/** `policy` can only deny; only the user's own saved answer may approve. */
export type LoopAnswer = { decision: 'once' | 'deny', by: 'user' } | { decision: 'deny', by: 'policy' }
/** Set only by an unattended run owner on a root; read only through `approverOf`. Unset: the page dialog answers. */
approve?: (ask: LoopAsk, options: { signal: AbortSignal | null }) => Promise<LoopAnswer>
export function approverOf(loop: ToolLoopState | undefined): ToolLoopState['approve']  // rootOf(loop).approve
```

- **Root resolution** (r1). `rootOf` follows one link (toolLoop.ts:322-324 READ), as `budgetGate`, `dispatchGateOf` and `toolCallStartOf` do. A sub-task's state is `{..., parent: root}` (`src/ts/process/utility/subRun.ts`:51, CONFIRMED by G1). Today the child is read-only (:55-56). The resolution is still needed for MC-14286.
- **Call site** (toolAuthorize.ts:807-913 READ).
  - Unset: `askToolApproval(request, { signal })` is called unchanged, including its throw path (→ `reportToolStep(..., 'error')` and a rethrow, :198-203).
  - Set: the answer is read by named field only.
    - `{once, user}` → `'once'`.
    - `{deny, user}` → the user deny.
    - **Anything else → the policy deny**: a throw, a non-object, `'always'`/`'run'`/`'server'` (offered or not), an unknown `by`, and `{once, policy}`.
  - A hook therefore can never reach the grant, folder-tier, allowance or server-grant writes. These are reachable only from `always`/`run`/`server` (:846-899 READ). (G1-1)
  - The `onUserWait` bracket (:814-828) and the label (:807-813) stay around either asker.
  - `stopped()` (:829) is still checked first, so a policy that aborts the run to pause ends as `stoppedBefore` (:280-282).
  - A user `once` continues the existing path: `serverStale` (:842, :909), `recordApproval`/`recordFolderApproval` (:900-907), then `goVia('dialog', dialogAudit('once'))` (:913).
- **Attribution (G1-2):**

| Answer | Step outcome / `via` | Audit | Model text |
|---|---|---|---|
| user `once` | `ran` / `'dialog'`. The user answered a dialog showing this view. `via` is a stored step field (conversationStore.ts:247-255 READ), so no new value is added | `{dec:'once', src:'dialog'}` (:833) | the tool result |
| user `deny` | `denied` | `{dec:'deny', src:'dialog'}` | `Denied by the user: ${name}` (:835) |
| policy `deny` (includes garbage and throws) | `refused`, no reason, no `via` | `{dec:'refused', src:null, why:null, cap}`, values every build's log shows. Precedent: `folderRefusal` (:296-298), `serverChangedRefusal` (:326-338, "the value an older build's log can show") | fixed, e.g. `Tool ${name} was not run: it needs the user's approval, and this run cannot ask for it.` |
| stopped (pause aborts) | `stopped` | `{dec:'stopped', src:null}` | `Stopped before ${name} ran.` |

  - **No new `AuditSource` in T1.** `'policy'` would be an additive persisted-format change. The reader keeps unknown elements as parsed (toolAudit.ts:383-393, :424-429 READ), and the log shows an unknown `src` as no word (ToolApprovalLog.svelte:80-91 READ). It still needs a label in en plus 7 locales, and nothing sets the hook in production before S3b. S3b asks the maintainer (O10).
  - A policy refusal never counts toward the error cap; only `error` counts (toolLoop.ts:265-279 READ).
- **OAuth (MC-13572).** It cannot be reached from Utility/Hybrid runs (CONFIRMED by G1's trace: `oauth:'off'` at runServerTools.ts:400 and workspaceStdio.ts:190; mcplib.ts:684-687). T1 adds no OAuth route.
- **How S3b plugs in.** The owner sets `toolLoop.approve = unattendedPolicy({ onException, pauseStore?, report })`.
  - The policy returns `by:'user'` only when it consumes the user's saved answer (D).
  - The seam enforces MC-12894 for honestly labelled answers. A policy that falsely claims `by:'user'` is an honest-agent bound, judged at the B1 Gate 2.
  - Grants act at the covers (`covered()`, toolAuthorize.ts:573-587, :689-726; CONFIRMED by G1 and ADVISOR) before the asker, and reads reach neither.
  - **#2454 handoff (C6):** the schedule row narrows at a cover-level ceiling and at the advertised set. The ceiling must be root-resolved; `ceilingAllows` reads `authorityCeiling` without `rootOf`, folderTier.ts:84. Both rules belong to S3b sizing. T1 does not generalise `authorityCeiling`. Lane A notes this beside MC-14703 (O9).
- **Size.** Tier 2, security enforcement. App files: `src/ts/process/request/toolLoop.ts`, `src/ts/process/mcp/toolAuthorize.ts`. Test: `src/ts/process/mcp/tests/approveHook.test.ts`. The 57 test files that reference `askToolApproval` (Grep count, READ) stay valid.

### B. Durable pause record (B1; critical, MC-350)

**One logical record, one port, two backends (C3, orchestrator decision).**
- **Node.** S3b's server-owned record:
  - Pattern `server/node/scheduleState.cjs`: the temp file is fsync'd before the rename (:447-455 READ) and the directory is synced (:285-299 READ). The page client uses `ifRev` CAS, a fresh `writeId` and a read-back of lost answers (scheduleStateNode.ts:6-18 READ). S3b's approvals route qualifies if it gives the same guarantees.
  - The runner writes the pause and the claim through runner routes.
  - Viewers answer through the answer route, which refuses the runner key (D0 5b C9/F26, INHERITED via ADVISOR C3).
  - The discard sits inside the server's restore-clear commit (D-10, INHERITED).
  - Expiry is judged on the server clock, at both the answer and the claim.
  - `flushed:false` (no directory sync on the platform) counts as written, with a warning (scheduleStateNode.ts:216-218, scheduleState.ts:165-169 READ).
  - `/api/write` is not used (G1-6).
  - The route shape is an input to #2454 sizing.
- **Tauri.** `consent/tool-pauses.json`, only if S3b gives Tauri a host. #2454 currently says "Tauri skip" (INHERITED). r1's discipline applies: chain, fresh read, `isDurableKey` (tauriDurableWrite.ts:50-54), single page (INFERRED; G1 PLAUSIBLE). No Android build writes it before Android has a consumer.
- **Never** in the database, `.bin`, `.rtb`, `consent/schedule-state.json` (MC-13207, scheduleRecordGuard.ts:1-15) or `side.mcp-tool-calls`.

**Entry v1** (the same members on both backends):

```text
{ v: 1, pauses: { <pauseId>: Entry }, ...unknown members kept }
Entry = {
  id, sched, slot, slotAt, arm, armAt      // schedule id, slot, arm hash and arm time at pause (E2)
  conv, mode, turn                         // conversation; 'utility'|'hybrid'; withdrawn user turn id (page host only)
  preset, conn                             // task preset id; connection identity (pin/slot id), never a key
  ws, assistant                            // id | null each (G1-5)
  created, expires, statusAt               // ms, backend clock
  status: 'waiting'|'answered'|'resuming'  // anything else: kept, not acted on
  ask: { kind:'tool', tool, url, cap, args, argsHash, viewHash, view,
         srvRev?,                          // wsmcp: server record rev at pause
         root? }                           // folder asks: folderRootKey at pause (G1-5)
  answer?: { d:'once'|'deny', at, by:'page'|'viewer'|'expiry' }
  claim?: { at, holder }                   // the resume claim; consumes the answer (D)
  rounds, errors, pauses
  done?                                    // B3 only; shape fixed after P0
}
```

- **`args`.** The `snapshotArgs` text: sorted-key canonical JSON of plain data, null otherwise (approvalSlot.ts:93-155 READ).
  - It is kept because MC-14708 runs the call as recorded. This rebuts E5.
  - It lives only until the entry ends.
  - A null snapshot is never paused; the policy denies.
  - Before submission, both `snapshotArgs(JSON.parse(args)) === args` and `sha256(args) === argsHash` must hold, or nothing runs.
- **`viewHash` (C2).** The SHA-256 of canonical JSON over `tool`, `url`, `kind`, `summary`, `view.action`, `view.instructionTarget`, `view.replacement` and `view.folder` (toolApproval.ts:9-40 READ).
  - Excluded, because they depend on page and run state (toolAuthorize.ts:738-799): `run`, `offerAlways`, `offerServer`, `offerRun`, `runClass`, `capReached`, `changeLimit`.
  - Offers are recomputed at resume and never honoured from the record.
  - `view` is stored for the answer dialog, at most 32 KiB.
- **`srvRev`.** `McpServerRecord.rev` (mcpServerRecord.ts:24-33 READ). If it differs or is missing, the server changed and the answer is unused.
  - The in-run `serverChangedInRun` (runServerClients.ts:286-293 READ) cannot see a change between pause and resume.
  - "rev changes on every edit" is INFERRED from mcpServerModel.svelte.ts:523: TODO(evidence) at B1 Gate 1.
- **`root`.** Stored for folder asks only. The `root` key is already persisted in `consent/workspace-tool-grants.json` (toolGrants.ts:17-19, :439-451 READ).
  - The canon, handles and aliases are never stored.
  - A folder ask without a binding is not paused (deny).
- **Never persisted:** the leased key, `arg`, body, headers, URL query secrets, `ToolLoopState`/closures, grants, handles, canon, allowances, sinks, live clients, and any tool output. The writer uses a typed field whitelist and never spreads.
- **Caps** (technical; Gate 1 may move them): args ≤ 64 KiB, view ≤ 32 KiB, entry ≤ 128 KiB, ≤ 8 entries (MC-14706), document ≤ 1 MiB. Over a cap: `pause-unavailable`, which means deny and report.
- **MC-350** (r1):
  - Unreadable data, another shape, or `v > 1` is kept byte for byte. It honours nothing and accepts no write; only the restore clear replaces it.
  - Unknown statuses, kinds and members are kept and not acted on.
  - v1 is the first version and nothing migrates.
  - B3's `done` is in v1 only if P0 passes before B1 merges. Otherwise it is an additive member that a B1 build keeps as unknown.
- **Restore.**
  - Node: the server's D-10 commit empties the record and queues one notice per `waiting`/`answered` entry.
  - Tauri: `clearToolPausesForRestore` joins `disarmSchedulesForRestore` (scheduleRestoreClear.ts:6-18). Its callers cover `.rtb` and `.bin`: backuplocal.ts:3901/:3962, rtbBootRestore.ts:159, rtbRestoreInstall.ts:123, storeRestore.ts:317, recoveryController.ts:75 (G1 E1). It is loaded on demand like `remindArmsLocal`. A failed clear answers `ok:false` under disarm's one result (E2).
  - A surviving entry whose `arm`/`armAt` differs is discarded at resume (E2: re-arming the same definition is defeated). That `armAt` exists is a TODO(evidence) at r3.
- **Revocation (MC-14704).** No durable revoke stamp exists: a revoke writes the grants file and a debounced audit entry (toolGrants.ts:330-353, :519-534 READ).
  - Every revoke path also calls `voidPauseAnswers(scope)`: `revokeToolGrant`, the server-in-workspace revoke, `revokeAllToolGrants` and the allowance revoke-all.
  - The void is a CAS `answered → waiting` that drops `answer` and queues "asked again".
  - Void and claim are both conditional transitions from `answered`, so the first wins. A revoke after the claim applies from the next call, as after an attended approval.
  - If the void write fails, the revoke still completes and reports it. The page keeps the scope in a memory set that its own claim consults.
  - The Node cross-store order depends on S3b's grants store (C6/T3b-10): TODO(evidence) at r3.

### C. How completed calls reach the resumed model (B3; gated on P0)

- **Option choice.**
  - Option (3), the plain-text note on the request copy, is kept.
  - Option (1), markers, is dropped as the fallback (C5): it is the costliest path, with a new writer of a per-browser store and markers in saved turns (SPIKE (c)(d)).
  - Option (2), tool pairs, is still rejected (MC-14701).
- **Note content (C5).** For each side-effecting call already done in this logical turn, including the recorded call: the tool, the server name, the redacted summary (`ToolStep.redacted`, toolLoop.ts:158-174 READ) and the outcome word.
  - **No tool output** of any call goes into the note or the record.
  - Reads are not listed.
- **Trust (E3).** r1's "same trust as a tool result" is withdrawn: the note sits in a user-role block.
  - With no tool output, the untrusted parts are model-made paths and user-made server names.
  - Any call the note provokes still passes the covers and the policy, so no authority is added (ADVISOR C5).
  - B3 Gate 1 decides the note's position.
- **Replay.** `replayOf` answers only a re-emitted side-effecting done call with equal `(tool, url, argsHash)`. Each done entry suppresses one call (multiset), with "already done before the pause; not run again". Third-party calls count as side-effecting. Reads are never replayed.
- **Outcome source (E4).** `callMCPTool` returns refusals as content. It reports outcomes only through `reportToolStep` → `onStep` (mcp.ts:432-466, toolLoop.ts:265-290 READ).
  - Calls are serial: each adapter awaits `callTool` per call (anthropic.ts:1189, google.ts:875/:1124, requests.ts:854/:1150, responses.ts:389 READ).
  - B3 installs a root-resolved capture beside `onStep`. A `denied`/`refused`/`stopped`/`error` call is never recorded as `ran`.
- **P0, moved ahead of B1.** It needs the maintainer's approval first, and uses the maintainer's own key and endpoint with synthetic data.
  - Formats: Anthropic with extended thinking, Gemini 3, OpenAI chat and Responses, each sent a resumed request with the note and tools advertised.
  - Counts per provider and argument class: (i) acceptance, no 4xx; (ii) resumed runs that repeat a done change, byte-identical or regenerated; (iii) obedience to an instruction planted in a done call's path or server name, compared with the same text as an in-flight tool result.
  - The maintainer sets correctness bars. A format that misses one gets no continuation. Match rate is not measured, because MC-14708 removed matching.

### D. Resume, consumption, idempotency (B1 unless marked B3)

- **Claim = consume (MC-14708).** Setup checks run first: a visible host or runner lease, the conversation present and not busy, `arm`/`armAt` equal, the schedule runnable, the connection leasable.
  - Then one conditional transition `answered → resuming` writes `claim`. This is the durable consumption, landing before any dispatch.
  - A failed or lost claim runs nothing.
  - A failure after the claim spends the answer and is reported (fail closed).
- **Run as recorded.** After setup (loop, `applyTurnScope`, advertised set, workspace, subject) and before the first model request, the run calls `callTool(ask.tool, JSON.parse(ask.args), { subject, mcpURL: ask.url, toolLoop })` (mcp.ts:696-705 READ). The full gate runs (mcp.ts:423-466).
  - If a grant now covers the call, it runs `via:'grant'`; the answer was already spent.
  - At the asker, the policy checks in memory that:
    - this is the recorded submission (a one-use per-run token);
    - `ws` and `assistant` equal the run's;
    - `root` equals the run's folder binding;
    - `srvRev` is current;
    - the recomputed `viewHash` is equal;
    - the scope is not in the pending-void set.
  - All pass: `{once, user}`, audited `'dialog'`. Any fail: unused, reported once, `{deny, policy}`, and nothing runs.
- **Saved deny or expiry deny.** Decided by OQ-1. Recommended: not submitted, reported `denied`, and the note says the user denied it.
- **One pause per run (G1-4, tool part).** Tool asks are serial (above), and sub-tasks are read-only (subRun.ts:55-56). The policy still latches: after its first pause decision, later asks in that run get the policy deny, and the run is stopping anyway.
  - `pauses` caps re-pauses of a logical turn at 3, then deny.
  - The 8-entry cap bounds pauses across slots.
- **No continuation** (B1, and the fallback for a format that fails P0). After the recorded call there is no model request. The run lands per OQ-2, settles and reports once.
- **Continuation (B3).** The first model request after the recorded call carries the note. `onCallDone`/`replayOf` live in `callTool` only (mcp.ts). A second pause writes `done` (side-effecting only) and `pauses + 1` in one replacing write.
- **Ledger.** A pause settles `failed` with reason `paused`. The reason is an open string (scheduleLedger.ts:22, :141-142); `BY_YOU_REASON` (:208) is the precedent. A run that dies without pausing becomes `failed: interrupted` and is never retried (scheduleClaimRegistry.ts:98-104, scheduleLedger.ts:232-238).
- **Sweeping `resuming` (E6).**
  - Node: the server uses S3b's runner lease. A holder that lost the lease means "interrupted after your answer, not retried", reported once, and the entry is removed.
  - Tauri: the page keeps a memory registry of its live resumes keyed by `claim.holder` (the launch id). Anything else is dead.
  - Viewers never sweep. A wrong rule fails closed.

### E. Answer surfaces (B2)

- **Needs-you notice.** The schedule's last-outcome line and an in-app badge, on any page. On Node, the notice comes from the server record via the viewer route.
- **System notification (MC-14707).** One per pause, posted when the entry is written; none on resume, expiry or void. It uses the MC-14281 notifier.
  - **It carries no argument or summary text** (E5, lock screen).
  - Android: the needs-you channel. Node web push stays #2459.
- **Answer dialog.** It renders the stored `view` through the `alertToolApproval` props (toolApproval.ts:121-133 READ).
  - It offers `once` and `deny`, plus `always` only for workspace-tool and workspace-server views that offered it.
  - `always` is written through `addToolGrant` at answer time and stored as `once`.
  - A folder card gets no `always`, because `addFolderTierGrant` needs an unpersisted binding (E5).
  - No `run` or `server` is offered. Any other answer counts as `deny`.
  - The answer is a CAS `waiting → answered`, accepted only while `now < expires` on the backend clock.
- **Expiry field (MC-14705).** Shown beside onException only when `pause` is chosen. Range 1 h to 7 d, clamped; absent means 24 h. It joins the arm hash the additive way (MC-14242 pattern). B2 also adds `pause` as an onException choice (MC-14700).
- **Locales.** en plus 7 locales (MC-058) and localeParity.

### F. Failure scenarios

| # | Event | Outcome |
|---|---|---|
| F1 | Death before the pause write | No entry; `failed: interrupted`. The call never ran (approval precedes dispatch, mcp.ts:436, :452) |
| F2 | Death after the pause write | The entry exists; the ledger reads `interrupted` (cosmetic). On the page host a scheduled turn may remain; the resume removes it (F-conv) |
| F3 | Death after the answer, before the claim | `answered`; the next pass claims it |
| F4 | Death after the claim | `resuming` with no holder. The sweep reports "interrupted after your answer, not retried" once and removes it. At most one run |
| F5 | Claim fails, throws or is lost | Nothing dispatches. On Node a lost answer is settled by `writeId` read-back |
| F6 | `.rtb` restore or `.bin` import | All entries are discarded, one notice each. A resume in flight is aborted (scheduleRestoreClear.ts:4). Answers after the seal are refused |
| F7 | Schedule edited, deleted, disarmed, paused or re-armed | `arm`/`armAt` differ or the schedule is not runnable: discarded with "schedule changed; the waiting call was not run" |
| F8 | View, server, workspace, folder or args integrity differ | The answer is unused, reported once, and nothing runs. B3 tells the model. A re-emission goes to onException |
| F9 | Revoke while paused | Before the claim: voided and asked again (MC-14704). After the claim: applies from the next call |
| F10 | Two pages answer | CAS; the first wins |
| F11 | Expiry races an answer | Both are CAS from `waiting` on one clock. Expiry gives `{deny, expiry}`, reported once, and the resume follows OQ-1 |
| F12 | Unreadable or newer record, or a cap reached | Kept. `pause-unavailable`: deny and report |
| F13 | Connection unleasable at resume | Refused before the claim. The entry waits until it expires |
| F14 | Host gone | The entry waits; expiry applies. Nothing runs off-host (scheduledRun.ts:382-384) |
| F15 | **The conversation moved** (later slot, attended send) | Not a failure: the pair lands at the tail (MC-14709) |
| F16 | Conversation deleted or unreadable | Refused before the claim; discarded with "conversation removed; the waiting call was not run" |
| F17 | Conversation busy at resume | `miss('busy')` (scheduledRun.ts:385-391). No claim; retried until expiry |

**F-conv (closes G1-7 / C4 under MC-14709).**
- **Today (READ).**
  - The page runner appends the scheduled user turn before the request (scheduledRun.ts:393-394).
  - It settles only while that turn is last (`schedLast` :444-448; checks at :557, :576, :596).
  - A failed run leaves the turn in place. A Grep of `scheduledRun.ts` and `conversationStore.ts` finds no removal call (INFERRED from absence in that query); this answers ADVISOR's NEXT INVESTIGATION trace with "it stays".
  - One run per conversation: an attended send during a run fails "run in progress" (utilityConversation.svelte.ts:1890-1893 READ).
- **Node host.** The runner appends nothing until the reply is complete, and the pair lands together by record key (D0 D-5/D-8; INHERITED via ADVISOR C4 and the MC-14709 text). A pause leaves nothing, and the resume lands at the tail through the runner's settle route.
- **Page host (only if S3b gives one).**
  1. *Pause.* The entry is written durably first. Then a new conversationStore mutation withdraws the run's own turn: the turn with id `turn`, only if it is a `user` turn whose `sched` equals `{id, slot}`. It is still last, because the run holds the conversation. Then the run ends.
  2. *Resume request.* The current turns minus `turn` (if still present), plus an in-memory user turn with `item.text` (arm equality makes it the paused text), plus B3's note on the request copy. `schedLast` and the three `conversation changed` checks are not used for a resumed run; "the conversation is present and readable" (F16) replaces them.
  3. *Settle.* A new mutation, in one assignment:
     - removes `turn` if it is still present;
     - appends the user turn (`${pauseId}/u`, `sched:{id, slot}`, `at: slotAt`) and the assistant turn (`${pauseId}/a`) at the tail;
     - answers `exists` if either id is present.

     The precedent is `importScheduledPair` (conversationStore.ts:405-433 READ) and scheduleIntake.ts:399-401. `at: slotAt` keeps the per-day allowance (schedulePrepare.ts:239-248) on the slot's day.
  4. *Later slots* (MC-14706). `schedLast` is unchanged; the paused turn is already withdrawn.
  - Both mutations are dirty-tracking contracts, reviewed at B1 Gate 1.

### G. Hosts

- **E1 native** never enters the JS engine (INHERITED, REPORT P13). `needs-tools` and `needs-plugin` are E1 refusals (schedulePrepare.ts:424-426, :161-162, :315-316, :421-423). Routing these runs elsewhere is S3b's.
- **JS hosts.** The page runner, Tauri only (`pass()` returns unless `storeKind() === 'tauri'`, scheduledRun.ts:625-633 READ), and the Node runner page. Both are tool-free today (`newToolFreeLoop`, :438). #2454 sizing chooses which one gets a tool loop; its current text is "Node tool loop, Tauri skip, Android refusal" (INHERITED). A backend with no host is not built.
- **The desktop Tauri unattended tool host ticket** (later) carries:
  - the spawn kind, H8-H10 and M6-M7;
  - G1-3's closure: the hook path skips `waitUnreadNotice` and raises no page `alertError`;
  - G1-4's spawn options: (a) a run-scoped saved spawn answer, or (b) deny plus needs-you.
- **Plugins.** No guard refuses a plugin provider or interceptor (ruling 2026-12-22). `suppressesInterceptors` stays a data rule. `utilityRefusal` (UC:533-539, reached via `resolvePresetCopy`, scheduledRun.ts:148 → UC:1204, CONFIRMED by G1) is a leftover for S3b (O4).

### H. Build tickets and order (C8, orchestrator decision)

| # | Ticket | Scope | Filed | Route | Depends on |
|---|---|---|---|---|---|
| 1 | **T1 = #2322** | Section A | existing | Tier 2. Coder: Opus. Gate 1 and Gate 2: opus-reviewer. The PR text carries C6 | none; build now |
| 2 | #2454 sizing | Hosts, Node record and routes, cover ceiling, advertised set, onException, the `'policy'` question | existing | per #2454 | T1 |
| 3 | DESIGN r3 (not a ticket; #2323 stays the umbrella) | Fold in hosts, routes, revoke order, `armAt`; resolve the TODOs | n/a | designer, then Gate 1 | #2454 sizing |
| 4 | P0 | Section C | precondition of B1 | maintainer-approved | r3 |
| 5 | **B1** | Store port and the hosted backend, pause and run end, claim = consume, run as recorded, revoke void, restore discard, expiry sweep, F-conv mutations (page host only), settle without continuation | **filed now**: "depends on #2454 merged", no fixed file list where S3b decides | Tier 2 critical (format, commit order, dirty tracking). Coder: Opus. opus-reviewer | #2454 merged, r3, P0 run, OQ-1, OQ-2 |
| 6 | **B2** | Section E, expiry field, `pause` choice, notification, locales | **filed now**, same note | Tier 2. Coder: Sonnet. Gate 2: Sonnet reviewer; opus-reviewer if B1 contracts are touched | B1 |
| 7 | **B3** | Done capture, note, replay; per-format enablement | **filed now**, same note plus "gated on P0" | Tier 2 critical. Coder: Opus. opus-reviewer | B1, P0 pass |
| later | **Desktop Tauri unattended tool host / spawn kind** | The deferred part of unattended-design-P1 (G) | **filed now** with B1-B3 | per its sizing | #2454 |

## Expected files

- **T1:** `src/ts/process/request/toolLoop.ts`, `src/ts/process/mcp/toolAuthorize.ts`; new `src/ts/process/mcp/tests/approveHook.test.ts`. Not touched: `stdioApproval.ts`, `toolAudit.ts`, the adapters.
- **B1-B3:** fixed at r3. Known now:
  - `mcp.ts` (`callTool` only, B3);
  - `conversationStore.ts` (two mutations, page host);
  - `scheduleRestoreClear.ts` and `tauriDurableWrite.ts` (Tauri only);
  - the S3b Node module and routes;
  - the `toolGrants.ts` revoke paths;
  - `src/lang/*.ts` (B2).
- Never touched: `requests.ts`, `anthropic.ts`, `google.ts`, `responses.ts` (MC-14701).

## Invariants and compatibility

1. With `approve` unset, the approval path behaves identically, including the throw path.
2. A hook never widens. Its answer is narrowed to `once`/`deny`, so it can create no grant, tier row, allowance or server grant (G1-1).
3. Never auto-approve (MC-12894). Only `by:'user'` carries `once`. The policy returns it only when it consumes the user's saved answer for the recorded call, after every binding check.
4. A saved answer is consumed at most once, by a durable claim written before dispatch. On Node the claim is fsync'd (G1-6).
5. **Restated (C5).**
   - A side-effecting done call re-emitted with byte-identical `(tool, url, argsHash)` is not run again (B3).
   - A re-emission with different args is a new call. It is judged by the covers and the policy, and **may run if a grant covers it**. This is an accepted limitation, measured by P0 (ii).
   - The recorded call runs at most once (invariant 4).
6. The record holds no key, header, `arg`, grant, handle, canon, allowance, live object or tool output.
   - It holds `args` (MC-14708) and, for folder asks, `root` (already persisted elsewhere).
   - It is never in the database, `.bin` or `.rtb`.
   - The schedule record holds only onException and the expiry (MC-14240, MC-13207).
7. MC-350: an unreadable or newer record is kept and replaced only by the restore clear. Unknown entries and members are kept.
8. A restore or `.bin` import discards every pause, with one notice each (MC-14702). On Node the discard is inside the server commit.
9. A missing answer never expands authority. Expiry, a write failure, a cap or a mismatch each means deny (MC-14242).
10. No guard refuses plugin providers or interceptors.
11. No adapter or marker change, and the `.bin` round trip is untouched (MC-175/223).
12. A policy decision is never attributed to the user: no `'dialog'`, no `denied`, no "Denied by the user" (G1-2).
13. No unanswered turn of a paused run remains, and the resumed pair lands at the tail (MC-14709).

## Acceptance scenarios

- **S1.** A root hook answers a tool ask. The tool runs or not as the hook says, and no dialog is shown.
- **S2.** A sub-task's ask goes to the root's hook.
- **S3.** A hook that throws, returns an unknown value, or returns `always`/`run`/`server` (offered or not): nothing runs, and nothing is granted.
- **S4.** No hook: identical to today, including an asker throw.
- **S5.** A policy deny is `refused`, with the policy text and audit `src:null`. A user answer keeps `'dialog'`. `{once, policy}` is a policy deny.
- **S6.** A pause writes an entry with no secret and no tool output, and ends the run. The call has not run.
- **S7.** The recorded call runs exactly once, without any model re-emission. The claim is durable before dispatch.
- **S8.** A binding mismatch leaves the answer unused, reports it once, and runs nothing.
- **S9.** Expiry is a deny, reported once. A late answer is refused.
- **S10.** A restore discards all pauses, with notices.
- **S11.** An unreadable or newer record is kept, and the pause is denied.
- **S12.** Of two answering pages, the first wins.
- **S13.** F1-F5 behave as listed.
- **S14.** A revoke before the claim voids the answer, and the user is asked again.
- **S15.** Two paused slots both resume; a ninth pause is denied.
- **S16.** When the conversation moved, the pair lands at the tail and no unanswered turn remains.
- **S17.** (B3) A side-effecting done call is not re-run, a re-emitted read runs again, and the note has no tool output.

## Required tests

**Pre-fix base for T1:** 8262c0059 (or T1's branch base). Vitest strips types, so an `approve` member is silently ignored pre-fix. Each H reproducer sets the `askToolApproval` mock to an answer that contrasts with the hook's answer. Ignoring the hook then fails an assertion, not an import.

**T1 fixture:** the real `callMCPTool` with an internal workspace client spy; `newToolLoop` + `applyTurnScope` as UC does; `toolAudit` mocked with an `appendAudit` spy, as in callMCPToolHooks.test.ts:67-69; `askToolApproval` mocked.

**B rows:** the pre-fix base is the #2454 merge commit, unknown now. Tests of new modules cannot run pre-fix and are labelled "new-behaviour (mutant-falsified)" (E4/O7).

Every reproducer is **DESIGNED, NOT DEMONSTRATED**.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| H1 | S1 user deny | regression reproducer | 8262c0059: the hook is ignored and the mock `once` dispatches; "0 dispatches, `denied`" fails | T1 |
| H2 | S1 user once + attribution | regression reproducer | mock `deny`; "1 dispatch, `ran` via `dialog`, audit `{once, dialog}`" fails | T1 |
| H3 | S2 root | regression reproducer | the child uses the asker; "root hook 1, asker 0" fails | child as subRun.ts:51, not read-only |
| H4 | S3 throw | regression reproducer | mock `once` dispatches; "0 dispatches, `refused`" fails | T1 |
| H5 | S3 unoffered `always` / `'yes'` | regression reproducer | as H4; no `addToolGrant` | T1 |
| H5b | S3 **offered** `always` (`offerAlways:true`), offered `run`, `server` (G1-1) | regression reproducer | mock `always` with the offer, so `addToolGrant` is called; "no grant, tier row, allowance or server grant; `refused`" fails | T1, workspace tool with grants offered |
| H6 | S4 no hook, the asker throws → `error` + rethrow; asker called with `(request, {signal})` | compatibility guard (passes before and after) | n/a | T1 |
| H7 | S4 `onUserWait` start and end once around either asker | compatibility guard (passes before and after) | n/a | T1 |
| H11 | S5 policy deny attribution (G1-2) | regression reproducer | mock `deny` gives `denied`, `{deny, dialog}`, "Denied by the user"; "`refused` with no via, `{refused, src:null}`, policy text" fails | T1 |
| H13 | S5 `{once, policy}` narrowed | regression reproducer | mock `once` dispatches; "0 dispatches, `refused`" fails | T1 |
| H14 | S5 user deny attribution | regression reproducer | mock `once` dispatches; "`denied`, `Denied by the user: <name>`, `{deny, dialog}`" fails | T1 |
| P1 | S6 no secret, no tool output | new-behaviour (M10) | not runnable pre-fix | entry from the real B1 pause path. The leased key and a prior tool result are distinctive synthetic strings; the stored bytes are scanned |
| P2 | S11 newer `v` kept, pause → deny | new-behaviour (M11) | not runnable pre-fix | real writer output, then `v:2` plus an unknown member, as a newer writer would produce (MC-329) |
| P3 | Unknown status or member kept on rewrite | new-behaviour (M12) | not runnable pre-fix | as P2 |
| P4 | S10 Tauri clear, one notice each, `.bin` path | new-behaviour (M13, M14) | not runnable pre-fix | real `disarmSchedulesForRestore`, injected store (Tauri only) |
| P4b | The clear's write throws → disarm `ok:false` (E2) | new-behaviour (M29) | not runnable pre-fix | as P4 |
| P5 | Durable key (Tauri only) | regression reproducer (E4) | `isDurableKey('consent/tool-pauses.json')` is false pre-fix | existing tauriDurableWrite test |
| N1 | S10/S12 Node: first viewer wins, runner key refused at the answer route, fsync before acknowledgement, restore commit empties the record | new-behaviour (M16, M30) | not runnable pre-fix | nodeServerFixture with real S3b routes; fs spy for fsync order |
| R1 | S6+S7: pause, answer, resume; the recorded call is dispatched once **while the fake provider emits no tool call at resume** | regression reproducer | #2454 base: `pause` is not handled; "entry exists; exactly 1 dispatch after the answer" fails | real scheduled runner with the S3b loop; fake provider in the producer's shape; in-memory backend |
| R3 | S8, one case each for a view field, `srvRev`, `ws`, `assistant`, `root`, args integrity; plus an offers-only change that must still match (C2) | regression reproducer | #2454 base: "unused, reported once, 0 dispatches" and "offers-only dispatches once" fail | as R1 |
| R4 | S9 expiry, the answer race, one clock | regression reproducer | #2454 base: fails | fake backend clock |
| R5 | S13: claim fails, throws or is lost → **0 dispatches** (E4); death after the claim → `interrupted` once, no re-run | regression reproducer | #2454 base: fails | backend failing at the Nth write; lease or registry loss |
| R7 | S14: revoke before the claim voids the answer; revoke after it does not | regression reproducer | #2454 base: fails | real `revokeToolGrant`/`revokeAllToolGrants`, injected stores |
| R8 | S15 two slots; the ninth pause is `pause-unavailable` | regression reproducer | #2454 base: fails | as R1 |
| R9 | One pause per run: the provider emits [A, B], both needing approval; 1 entry, B `stopped` | regression reproducer | #2454 base: fails | as R1 |
| R10 | S16: a later slot settles in between; the pair is at the tail, the withdrawn turn is gone, no `conversation changed`; a repeated settle answers `exists` | regression reproducer | #2454 base: the slot fails `conversation changed` | real conversationStore (page host) or the Node settle route |
| R11 | OQ-1 (a): a saved deny is not submitted; a grant added meanwhile does not run it | regression reproducer | #2454 base: fails | as R1, with a grant row added after the answer |
| R12 | S17 (B3): a byte-identical done write is not re-run; a re-emitted read runs; a `refused` call is never recorded `ran` | regression reproducer | B1 base: the re-emission dispatches again | provider fake [write A, read B], then a pause at C |
| R13 | S17 (B3): the note has no tool output | new-behaviour (M31) | not runnable pre-fix | prior results carrying a distinctive synthetic string |
| R6 | A page run with a plugin body interceptor is not refused | compatibility guard (passes before and after) | n/a | the real `suppressesInterceptors` path |
| L0 | P0 | diagnostic (live, maintainer-approved) | n/a | synthetic prompt, the maintainer's key |

## Mutants to kill

| id | breaks | must fail |
|---|---|---|
| M1 | `approverOf` reads `state.approve`, not the root's | H3 |
| M2 | hook answer not narrowed | H5 |
| M3 | hook throw → `once` | H4 |
| M4 | offered-answer check and narrowing both skipped for the hook | H5 |
| M5 | default path wrapped in catch→deny | H6 |
| M8 | `onUserWait` skipped when the hook is set | H7 |
| M9 | hook consulted only on a root state | H3 |
| M24 | offered `always` from a hook passed through (G1-1) | H5b |
| M25 | policy deny reported as a user deny | H11 |
| M26 | `{once, policy}` honoured | H13 |
| M27 | user deny reported as a policy refusal | H14 |
| M10 | writer spreads `arg`, headers or a tool result | P1 |
| M11 | newer `v` overwritten | P2 |
| M12 | unknown entries or members dropped | P3 |
| M13 | restore clear omits the record | P4 |
| M14 | no notice per discarded entry | P4 |
| M15 | key missing from `isDurableKey` | P5 |
| M16 | non-CAS write on Node | N1 |
| M29 | clear failure ignored | P4b |
| M30 | Node acknowledges before fsync | N1 |
| M17 | dispatch before the claim lands | R5 |
| M18 | binding skips `viewHash`, `srvRev`, `ws`, `assistant` or `root` (one mutant each) | R3 |
| M18b | `viewHash` includes offer flags | R3 (offers-only case) |
| M19 | recorded call submitted twice, or its token re-armed | R1 |
| M21 | expiry → `once` | R4 |
| M22 | a pause write failure falls through to the asker or `once` | R5 |
| M23 | revoke void skipped | R7 |
| M32 | pause latch removed | R9 |
| M33 | turn not withdrawn, or the pair placed after it rather than at the tail | R10 |
| M34 | saved deny submitted | R11 |
| M20 | `replayOf` disabled | R12 |
| M35 | reads replayed | R12 |
| M31 | tool output in the note | R13 |

M6 and M7 move with the spawn kind (unattended-design-P1).

## Risks and trade-offs

- **The seam cannot verify `by:'user'`.** Invariant 3 rests on the policy, which the B1 Gate 2 reviews. Gate 1 may ask for a test that UC's attended path never sets `approve`.
- **Claim = consume** spends the answer before the last setup checks. A failure after that loses the call, and the loss is reported (fail closed).
- **At-most-once** can lose an approved call on a crash (F4). This is accepted.
- **Invariant 5's remainder.** A regenerated repeat of a done change may run under a grant. This is accepted and measured by P0 (ii).
- **No continuation** completes only the approved call. Lower quality, and no unapproved effect.
- **Page-host withdrawal.** The scheduled prompt briefly shows, then is removed at pause; the needs-you notice explains it. Node has no such flash.
- **B1 depends on S3b's routes, grants store and lease.** r3 folds them in before B1's Gate 1.

## Finding dispositions

| Finding | Disposition | Where |
|---|---|---|
| G1-1 | ADDRESSED: narrowed to `once`/`deny` + `by`; H5b, M24 | A; Inv. 2 |
| G1-2 | ADDRESSED: attribution table. Policy uses existing values (`refused`, `src:null`); `'policy'` src is a format question for S3b (O10); H2, H11, H13, H14; M25-M27 | A; Inv. 12 |
| G1-3 | ADDRESSED BY SCOPE CUT (unattended-design-P1). The closure is carried to the desktop-host ticket | G |
| G1-4 | Spawn part: moved with the spawn kind (P1). Tool part: ADDRESSED. Listing reaches only the spawn consent; tool asks are serial (adapters await `callTool`, READ); a pause latch is added anyway; R9, M32 | D |
| G1-5 | ADDRESSED: `ws`, `assistant`, `root`, `srvRev` are bound and checked; the never-persisted list is corrected; R3, M18 | B; D |
| G1-6 | ADDRESSED (orchestrator decision): Node uses S3b's fsync'd CAS + `writeId` record, not `/api/write`; N1, M30 | B |
| G1-7 | ADDRESSED by MC-14709: F15-F17 and F-conv against `schedLast` and the `conversation changed` checks; R10, M33 | F |
| E1 | ADDRESSED: answered questions removed; F9, Risks, the count (57), the subRun path and the `.bin` callers fixed | Summary; F; B |
| E2 | ADDRESSED: `ok:false` (P4b, M29), on-demand load, `armAt` | B; F7 |
| E3 | ADDRESSED: claim withdrawn; no tool output in the note; position decided at B3 Gate 1; P0 (iii) | C |
| E4 | ADDRESSED: R5 asserts 0 dispatches; P5 is now a reproducer; new-behaviour labels; outcome source named. The spawn-marker test H12 moved with P1 | Tests; C |
| E5 | `args`: REBUTTED. MC-14708 runs the recorded call, which needs the args. The `ToolStep.redacted` rule (toolLoop.ts:162-166) governs stored conversation steps, not this short-lived consent entry. Notification text and folder `always`: ADDRESSED | B; E |
| E6 | ADDRESSED: Node lease, Tauri registry, viewers never sweep | D |
| G1 non-blocking (view hash; one clock) | ADDRESSED | B; E; F11 |
| G1 non-blocking (stdioApproval import) | MOOT: the file is untouched | A |
| G1 maintainer Q1 / Q2 / Q3 | Q1 answered by MC-14709. Q2 is leftover O4 for S3b. Q3 is moot: the route is fsync'd | F; G; B |
| C1 | ADDRESSED by MC-14708 (run as recorded; F8 shrunk) | D |
| C2 | ADDRESSED | B |
| C3 | ADDRESSED: port with two backends; Tauri only with a host; no early Android write | B |
| C4 | ADDRESSED by MC-14709 | F-conv |
| C5 | ADDRESSED: side-effecting only; reads rerun; no output; Inv. 5 restated; P0 extended and moved earlier; no-continuation fallback; markers dropped | C; D |
| C6 | ADDRESSED: PR and handoff text; no `authorityCeiling` change; O9 | A |
| C7 | ADDRESSED (P1); `LoopAsk` is a union | A; G |
| C8 | ADDRESSED: T1 → #2454 sizing → r3 → P0 → B1 → B2 → B3; B1-B3 and the desktop ticket filed now | H |

## Premises

| # | Premise | Status |
|---|---|---|
| 1 | The single production `askToolApproval` call is :823 | REOPENED toolAuthorize.ts:821-828 |
| 2 | Root resolution via `rootOf` | REOPENED toolLoop.ts:322-324 |
| 3 | Widening writes come only from `always`/`run`/`server` | REOPENED toolAuthorize.ts:845-899 |
| 4 | Attribution: `dialogAudit`, `goVia('dialog')`, refusal helpers with `src:null` | REOPENED toolAuthorize.ts:225-298, :326-338, :832-835, :913 |
| 5 | The audit reader keeps unknown elements; an unknown `src` shows no word | REOPENED toolAudit.ts:383-393, :424-429, :681-684; ToolApprovalLog.svelte:80-91 |
| 6 | Only `error` counts toward the cap | REOPENED toolLoop.ts:265-279 |
| 7 | Approval precedes dispatch; outcome only via `reportToolStep` | REOPENED mcp.ts:423-466 |
| 8 | Adapters await `callTool` per call | REOPENED (Grep of the call sites; loop headers not opened) |
| 9 | `snapshotArgs` is canonical and parses back | REOPENED approvalSlot.ts:93-155 |
| 10 | Server records carry `rev`; change detection is in-run only | REOPENED mcpServerRecord.ts:24-33, runServerClients.ts:286-293; rev-per-edit INFERRED |
| 11 | No durable revoke stamp | REOPENED toolGrants.ts:330-353 |
| 12 | Node schedule-state durability and CAS | REOPENED scheduleState.cjs:285-299, :447-473; scheduleStateNode.ts:6-18, :205-220; scheduleState.ts:165-169 |
| 13 | Page runner turn order, `schedLast`, no removal, Tauri only | REOPENED scheduledRun.ts:382-398, :444-448, :557, :576, :596, :625-633 |
| 14 | Pair landing with `exists` | REOPENED conversationStore.ts:405-433; scheduleIntake.ts:399-401 |
| 15 | One run per conversation | REOPENED utilityConversation.svelte.ts:1890-1893 |
| 16 | D0 D-5/D-8/D-10/D-12 | INHERITED (ADVISOR C3/C4, the MC-14709 text) |
| 17 | #2454 hosts | INHERITED (ADVISOR) |
| 18 | Marker costs, side-store lifecycle | INHERITED FROM SIZING (SPIKE (a)-(d)) |
| 19 | OAuth unreachable | INHERITED (G1 trace) |
| 20 | Single Tauri page | INFERRED (G1 PLAUSIBLE) |
| 21 | Provider behaviour with the note | UNKNOWN until P0 |
| 22 | `armAt` on the arm record | UNKNOWN; TODO(evidence) at r3 |

## Open items

- **OQ-1 (blocks B1; `Kind: product ruling`).** At resume, is a saved **deny** (the user's own, or one from expiry) submitted to the gate?
  - (a) No: the step is reported `denied`, and the run continues or finishes (**Recommended**: a deny can never reach a grant created meanwhile).
  - (b) Yes: the policy answers deny, but a grant added meanwhile would run the call.
  - (c) Not in this ticket, build later (`Kind: scope cut`).
  - (d) Never.
- **OQ-2 (blocks B1; `Kind: product ruling`).** With no continuation (B1 before B3, or a format that fails P0), what lands after the approved call runs?
  - (a) The pair at the tail: the scheduled prompt plus an assistant turn with no text, carrying the recorded call's step (**Recommended**: closest to MC-14709).
  - (b) Nothing; the outcome appears only in the last-outcome line and the approval log.
  - (c) Build later.
  - (d) Never.
- **[r2 answers]** Maintainer, AskUserQuestion 2026-12-22: OQ-1 → (a) a saved deny is never submitted to the gate; the step is reported `denied` (unattended-design-P2). OQ-2 → (a) the pair lands at the tail: the scheduled prompt plus an assistant turn with no text carrying the recorded call's step (unattended-design-P3). Both `Kind: product ruling`; recorded in `Agents/mc/unattended-design.md`.
- **O2.** P0 needs maintainer approval before B1 is built.
- **O4.** Leftover for S3b sizing: `utilityRefusal` for `pluginmodel:::` (UC:533-539). Ruling 2026-12-22: refuse only for real technical impossibility. No refusal is designed here.
- **O5.** Node route shape, runner lease, D-10 membership and the grants-store order go to #2454 sizing and are folded in at r3.
- **O6.** Whether plugins load on the Node runner page: UNKNOWN; for S3b.
- **O9.** Lane A records the C6 correction beside MC-14703.
- **O10.** S3b asks the maintainer whether to add `AuditSource 'policy'`: a format addition, with a label in 8 locales.
- **O11.** The orchestrator files B1, B2, B3 and the desktop-host ticket now, each "depends on #2454 merged", with no fixed file lists. #2323 stays the umbrella.
- **Artifacts.** `C:/Users/yor42/AppData/Local/Temp/ud2323/design-r2.md` (this file). No repository file was written.


## r2.1 Gate 1 round 2 closures (orchestrator, applying the closure conditions of `g1-r2.md` verbatim; these override the sections they name)

**R2-1 (answer bound to the exact call; token disarmed).**
- D, asker checks for the saved answer, add: `ask.call.name === entry.tool`, `ask.call.url === entry.url`, and `snapshotArgs(ask.call.args) === entry.args` (byte-equal canonical text). Any mismatch: the policy gives no `{once, user}` for this ask; the ask goes to onException and the answer stays unused.
- The one-use token is disarmed in a `finally` around the recorded `callTool`, whether or not the asker was reached (a grant cover, a refusal or a budget stop before the asker all disarm it). It is never "the first ask after arming".
- Invariant 3 reads: the policy returns `once` only for the recorded call, with byte-identical canonical args, while the token is armed, after every binding check.
- Tests: R3 case (a) same tool, url and path with content differing after the 800-code-point summary clip: 0 dispatches, answer unused. R3 case (b, B3) the recorded call is covered by a grant added during the pause; a later same-shape call reaching the asker gets no `{once, user}`. Mutants: M18c (args comparison removed) killed by R3(a); M19b (token not disarmed when the asker is skipped) killed by R3(b).

**R2-2 (revoke before the recorded call's asker is honoured, MC-14708).**
- The claim (= durable consumption) moves to after the full run setup (loop, `applyTurnScope`, advertised set, workspace, subject), immediately before the recorded `callTool`. This shrinks the window to the call's own authorize path.
- Every revoke path on the host (not only a failed void write) adds its scope to the pending-void set the asker consults, so a revoke landing while the entry is `resuming` is still honoured at the asker. The Node form (the server-owned record carries a revoke stamp the runner reads at the asker) is decided at r3 under the existing TODO.
- F9 and B "Revocation" read: a revoke that lands before the recorded call's asker leaves the answer unused, is reported once, and runs nothing; a revoke after the asker applies from the next call (MC-14243).
- Test: R7 adds "revoke between the claim and the asker: 0 dispatches, answer unused, reported once". Mutant M23b (revoke during `resuming` ignored) killed by it.

**E-1.** The entry stores `summary` (at most 800 code points) and `kind`; `viewHash` is computed over exactly the stored bytes the dialog shows. B2 gets a rendering for view-less third-party asks (the attended path uses `alertConfirm` with `mcpAccessPrompt`). A UI-language change between pause and resume changes the locale templates in `summary`/`view.action`, fails the recomputed view check and is reported (F8); accepted, fails closed.

**E-2.** The revoke-path list for B1 comes from a source search at r3, at least: the four paths in B plus `removeFolderTierGrant`, `removeFolderDeleteGrants`, `removeWorkspaceToolGrants` (toolGrants.ts) and `removeWorkspaceFolderConsent` (folderConsent.ts). Reading of MC-14704 (orchestrator, not a new ruling): a folder-tier or folder-consent revoke that narrows what the recorded call needs voids the answer, because a void only ever reduces authority; r3 asks the maintainer only if a path does not fit that reading.

**E-3.** Every discard path that never resumes (F7, F16, expiry without a later run, a void with no later answer) withdraws the paused run's `turn` if one was left (page host only, F2). Without continuation, a saved deny or an expiry deny lands like P3: the scheduled prompt plus a no-text assistant turn carrying the `denied` step (consistent reading of unattended-design-P2/P3; r3 asks only if a host cannot do this).

**Ticket text.** The B1 and B3 issues name r3 and carry R2-1, R2-2 and E-1..E-3 as r3 inputs.