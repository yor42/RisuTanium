STATUS: SIZED, with 4 decision-critical gaps (section 5) and 1 port-API gap that must be settled at Gate 1

# B-1b (#2302) sizing packet: scheduled-run page runner

Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\b1b, branch claude/b1b, HEAD f323a63c5 (origin/main has since moved 2 commits, #2326 harness, test-only, no schedule files). Read-only investigation; no repository writes, no execution, no scratch other than this file. All line numbers are file:line at this HEAD. READ = opened the source; INFERRED = reasoning; UNVERIFIED = not opened or needs runtime.

## Summary

- Part B of DESIGN (B3.5/B3.6) is mostly NOT on main. On main: the claim port (B-1a), the state file/seal/clear (R-1a1), the shared list, the arm hash, `requestTargetIdentity`, `forceStreaming`, the pre-cap mechanism, `startUtilityRun`, and W-1 parking. Not on main: due calculator, runner, `reloadOpenConversation`, the UC entry busy check, a sync arm re-check input, the `sched` stamp, any port read operation, any boot caller, any notice path.
- The runner as designed needs ledger READS that scheduleClaimPort does not offer (section 2, M1). This is the largest mismatch.
- Premise REFUTED: DESIGN B3.5 step 4 "re-check item via its canonical hash input" synchronously. `scheduleArmHash` is async (SHA-256 via `sha256Hex`, scheduleArmHash.ts:22,39); no sync canonical-input builder is exported. B-1b must add one and compare strings.
- Premise REFUTED: "B-1b and its DV-1..6 rows run on a device". Per MC-13520/13522 there is no UI, no switch writer, no arm writer and no `run` creator on main (grep: no production caller of the port, registry, or `createSchedule` for `run`); the whole feature stays dormant after B-1b. DV rows need a seeding path the maintainer's device-test rule forbids (hand-editing app state). Decision needed (section 5, D1).
- Premise REFUTED: DESIGN B9 sizing "~600-800 prod". With the port read op, sync hash input, boot wiring, notices and UC extraction, estimate is ~850-1,100 prod / ~1,500-1,900 test. Still one PR is defensible; split line given in section 6.
- Name collision: remote branch origin/claude/b1b exists (old B1b #2267 work) and is an ancestor of origin/main (git merge-base --is-ancestor exit 0, 0 commits ahead), so pushing this branch is a fast-forward, not a conflict. Observation only.

## 1. What exists on main vs what B-1b adds

### Exists (READ)

| Piece | Where | State |
|---|---|---|
| Claim port: claim, noteAttempt, settle, recordOutcome, resolveAbandonedClaims, caps | src/ts/process/utility/schedules/scheduleClaimPort.ts:45-53 (interface), :148-365 (impl) | complete, dormant, no production caller |
| In-flight/granted registry, `pageScheduleOwner()`, `convertStrandedClaims`, `setStrandedClaimListener`, `abortScheduledRunsForRestore` | scheduleClaimRegistry.ts:22-162 | complete; listener never registered; owner never requested in production |
| Pure ledger rules, caps (defaults 1000/5/10/100000/20), `dayOf`, `localDayKey`, `classifyClaim` | scheduleLedger.ts | complete |
| Restore step composing the clear + abort + conversion | scheduleRestoreClear.ts:21-37 | complete; hooks call it (R-1a1) |
| State file, chain, seal, `updateScheduleState`, `scheduleStateSealed()` | scheduleState.ts:190-277 | complete |
| `run` rule (readability) | scheduleRunRule.ts:57-76 | complete |
| Arm hash (async) + `isArmed` | scheduleArmHash.ts:22-52 | complete |
| `requestTargetIdentity`, `pinnedTargetIdentity` (key-free hash model input for pinned presets) | process/request/requestTarget.ts:36; process/utility/presetConnection.ts:157 | present; composition for the hash is the runner's job |
| Tool-free request plumbing: `tools: []` is truthy so `getTools` is skipped (request.ts:299-301); `forceStreaming` (request.ts:59, :758); `blockPlugins` (request.ts:746); a pre-capped root loop returns 'cap' from `beginToolRound` (toolLoop.ts:385-388) | present | no new request-path work, as DESIGN assumed |
| `startUtilityRun`/`utilityRunLive`/`abortConversationRuns`/`abortAllUtilityRuns` | utilityRuns.svelte.ts:25,53,65,77 | present; "at most one run live" comment at :64 of the notification Stop doc is stale vs DESIGN B3.6 (two conversations allowed): `abortAllUtilityRuns` doc says "at most one run is live at a time" (utilityRuns.svelte.ts:64) |
| `appendUserTurn`, `settleAssistantTurn`, `getSavedConversation`, tombstones | conversations/conversationStore.ts:333, :356, :76 | present; `Turn` has an index signature so a `sched` extra travels (conversationModel.ts:65-77; `plainTurn` is JSON round trip, conversationStore.ts:236) |
| Page keep-alive factory `createPageRunKeepAlive` | utilityConversation.svelte.ts:1431 | present but PRIVATE |
| `saveAndWait`, `productionRunCommitDeps` | pluginImport/commitWait.ts:26,93 | present (usable for durable settle ordering, section 3 P4) |
| `restoreInProgress()` | drive/restoreInProgress.ts:71 | present |
| `utilityCannotSave()` (stopped or parked) | utilityConversation.svelte.ts:680 | present, exported; stronger than `isSavingStopped` |
| `getAppStoreKind()` | storage/store/appStore.ts:87 | present; the port already answers `unsupported` off Tauri (scheduleState.ts:202) |
| Boot precedent: detached `folderJournalAtBoot()`, `folderGrantsAtBoot()` in the writable-page branch after `saveDb()` | bootstrap.ts:567-609 | the place the boot pass fits |
| W-1 parking | utilityParkedQuestions.svelte.ts, utilityWaitingNotice.ts | present; irrelevant to a tool-free run (no question can be raised: no tools; the cap/delete-oldest questions live in `prepareSend`, which the runner bypasses) |

### Does NOT exist; B-1b must add

1. Due calculator (pure): slots by repeat kind, DST gap/overlap by instants, `clockChanged`, floor, collapse. No existing file; grep for dueSlot/clockChanged/nextSlot found nothing in src/ts/process/utility. New `schedules/scheduleDue.ts`.
2. Runner `schedules/scheduledRun.ts` with the injectable seams (B3.5), triggers (boot, visibility, <=60 s timer, end of any Utility run), preconditions, claim, synchronous stretch, request attempts, narrow retry, settle.
3. `reloadOpenConversation(id)` and the extraction of `shownStateOf(target)` from `openUtilityConversation` (the inline code at utilityConversation.svelte.ts:2373-2379, DESIGN cited :2073-2079; line numbers are stale). Not present (grep: zero matches for reloadOpenConversation).
4. UC entry busy check: `runSend` at :1463 checks `runId !== null || preparing` only; add `|| utilityRunLive(conversationId)`; the stale check at :1497-1501 and `continueUtility` (:2085) need the same. Today a send into a conversation with a live foreign run appends the user turn (:1531) and then fails at `startUtilityRun` returning null (:1629-1633), leaving a user turn plus a failed turn (existing hole the DESIGN closes).
5. Export of `createPageRunKeepAlive` (or a shared factory) and `addUsageTo`/prompt-turn selection helpers (DESIGN "helpers moved out of UC"; `addUsageTo` is a private function reading the singleton mirror at :805; the prompt turn filter is inline at :1570-1573; `assembleUtilityPrompt` is already a separate module, utilityPrompt.ts:18).
6. A preset-resolution seam: `resolvePresetCopy` (:1110) and `PresetCopy` are module-private; the runner needs a resolved copy (including `connectionPin`, `parameterOverrides`, `thinkingOverrides`) and `requestWithPreset` (:1159, the only sanctioned way a Utility request reaches `requestChatDataMain`). Export or move.
7. A sync arm re-check input in scheduleArmHash.ts (see Summary).
8. Port additions (section 2): a read operation, a way to mark a report as delivered, a "done by you" write (if Run now is in scope), `ScheduleAbortCause` widened or runner-local timeout cause.
9. `sched: {id, slot}` stamp on the user turn (additive extra; no type needed because of the index signature, but a typed reader is wise).
10. Boot wiring: `pageScheduleOwner()` -> `createStateFileClaimPort` -> `resolveAbandonedClaims()` -> `setStrandedClaimListener(notice)`, then runner start, in the writable branch of bootstrap.ts near :593-609.
11. Notices (toast text) and any locale keys; a "Scheduled reply being written" strip with Stop on the Utility screen (Svelte). See D2.

### New/changed files and estimates (prod/test lines, INFERRED)

| File | New/Changed | Prod | Test |
|---|---|---|---|
| schedules/scheduleDue.ts | new | 170-230 | 350-450 |
| schedules/scheduledRun.ts | new | 380-480 | 650-850 |
| schedules/scheduleClaimPort.ts (+ read op, report ack) | changed | 50-90 | 150-250 |
| schedules/scheduleLedger.ts, scheduleClaimRegistry.ts (abort cause, ack) | changed | 10-30 | 30-60 |
| schedules/scheduleArmHash.ts (sync canonical input) | changed | 20-35 | 40-80 |
| utilityConversation.svelte.ts (reload, shownStateOf, busy checks, exports) | changed | 70-110 | 150-250 |
| bootstrap.ts (boot pass + runner start) | changed | 12-25 | 40-80 (bootstrap.*.test mock lists exist and need the new import mocked) |
| notice module + UI strip + locales (if in scope, D2) | new/changed | 60-140 | 60-120 |
| Total | | ~770-1,140 | ~1,470-2,140 |

CRLF note: the six schedule modules and request.ts are CRLF per the B-1a plan (PLAN.md:61); preserve. UC line endings not checked here (UNVERIFIED).

## 2. State/port fit (B3.5 "state" calls vs scheduleClaimPort)

| B3.5 call | Port operation | Fit |
|---|---|---|
| step 3 claim | `claim({id, slot, slotAt, armHash, abort?})` (:46, :153-213) | Fits. Port checks switch, arm, before-arm, future, resolved, busy/foreign, late, day, caps inside one chain step; grant durable before the answer (:203-211). Runner must still do the O4 caller obligations (PLAN.md:160): re-read item, readable/run/unpaused/hash == armHash immediately before claim, slot from the calculator. |
| step 3 stale own claim -> prior | inside claim (`newEntry`, :103-124) | Fits; `reports` returned from claim must be delivered by the runner. |
| step 6 `attempts` to ledger (compare-and-set) | `noteAttempt(ticket, n, usedTokens)` (:215-241) | Fits: n must be `attempts+1` else `stale`. `cap-tokens` writes tokens but not `attempts` (:233-235); after it the runner must settle failed and carry 0 tokens (E1). A post-write `sealed` keeps the written tokens and `attempts`. |
| step 7 settle | `settle(ticket, decide)` (:243-281) | Fits with a trap: `decide` is NOT called when the answer is `sealed`-at-start, `unsupported`, `unreadable`, or `failed` before the read (updateScheduleState returns the refusal first, scheduleState.ts:198-209). In those cases the runner must itself end the run, discard the reply and `run.end()` (PLAN F3). When `decide` is called it runs inside the chain step after the read, so the sync stretch "settleAssistantTurn, reloadOpenConversation, run.end()" lives inside `decide`; its return value `{state, reason, tokens}` is written only if `!sealed && owned && non-null` (:248-257). A throw inside `decide` becomes `failed` (scheduleState.ts:215/223) AFTER the reply may already be stored: partial state, acceptable only under L-B8. |
| skip / missed outcomes | `recordOutcome({id, slot, slotAt, state:'skipped'|'missed', reason})` (:283-311) | Fits; refuses `resolved` (once per slot), `busy`, `foreign`. No day/cap/arm/grace checks (by design). Write failure/`sealed` leaves the slot due: next trigger retries; a persistently refused outcome would re-attempt every trigger (rate not bounded; INFERRED risk, low). |
| boot pass | `resolveAbandonedClaims()` (:313-356) | Fits. Converts only `abandoned`/`own-stranded` run entries; `pending-instance` and `other-host` kept; non-run entries skipped via `readRunEntry` shape check (:331-333). Safe for remind entries ONLY if a remind entry never has a finite `slotAt` plus a run-state string; R-1a (#2314) plan stores `{id, slot, rev, state, at}` (2192 PLAN.md:58): no `slotAt`, so `readRunEntry` reads it opaque (scheduleLedger.ts:134). INFERRED; the R-1a ticket must keep `slotAt` out of remind entries or the port's scan misreads them (E8 relies on `claimed` never appearing in remind entries, scheduleLedger.ts:6; that part holds regardless). |
| caps for timer/reply tokens | `caps()` (:358-363) | Fits; read before claim, separately. |

### Mismatches and missing operations

- M1 (blocking for the design as written): the runner needs to READ state it cannot get from the port. B3.4/B3.5 need per id: the stored entry's `slotAt` (to skip already-fired slots and to compute the floor), its `at` (the `ledger.at > now + 15 min` clockChanged test), whether it is `claimed`; the switch (to avoid waking); whether the file is unreadable (banner/skip). The port interface (:45-53) exposes only `caps()`. `readScheduleArms()` exists (scheduleState.ts:121) but returns arms only. Needed: a port read op returning `{switchOn, arms, ledger run-entry views (opaque entries elided), day}` through the same chain, or equivalent. This changes a B-1a-owned file and the port interface; critical-contract flag (persisted-state read path).
- M2 `ScheduleAbortCause = 'restore'` only (scheduleLedger.ts:13). The runner's own `timeout` abort is runner-local (it owns the timer and `run.signal`), so no port change is strictly required; but B3.5 step 7 maps abort cause to the ledger reason and the registry's `abort` callback is typed with the cause. Decide: widen the type for symmetry (tiny) or keep runner-local (INFERRED sufficient).
- M3 Report-once: the port returns reports (claim, recordOutcome, resolveAbandonedClaims, and the listener for the release conversion) but offers no way to mark a report delivered or clear `prior`. `prior` stays in the entry; a later claim that strands another claim "returns an earlier prior in reports and replaces it" (:113-117), so an already-notified interrupted outcome can be reported a SECOND time. PLAN R5 and O4 left "report-once marker and when `prior` clears" to B-1b. Needs a new CAS write (clear `prior` after the notice shows) or a durable marker; both change the persisted ledger-entry write path (critical). Nothing in the repo implements either.
- M4 `done (by you)` (DESIGN B3.6 last bullet, Run now): no port operation writes it (`recordOutcome` accepts only skipped/missed; `settle` requires an owned claim). If Run now is in B-1b, a new op is needed; if it is the UI follow-up's (it is attended-send UI), B-1b ships without it. See D3.
- M5 E1 token rule: confirmed present and implemented. noteAttempt(n) carries attempt n-1's tokens (:231); settle carries `verdict.tokens` (:271); the runner must therefore pass `settle` only the tokens of the attempt no noteAttempt carried: the last attempt, or 0 after a `cap-tokens` noteAttempt that already wrote attempt n-1's tokens and then refused (PLAN.md:184). Per-attempt tokens must come from the usage sink (`UsageSinkEntry` = `{modelKey, reported: TokenUsage|null, estimated: {input,output}|null}`, usageCapture.ts) via `reported ?? estimated`; sum rule input+output is UNVERIFIED (not specified in DESIGN; decide and test). A refused/sealed write drops one attempt's tokens (accepted E2).
- M6 `claimed` run-only (E8): holds. `claim` writes `claimed` only for run ids; `resolveAbandonedClaims` scans every entry for `claimed` (:329-333); remind states are notified/missed only. A remind entry that is well-formed `missed` with a `slotAt` would read as a run `missed`; nothing then converts it (only `claimed` is converted), so no corruption path, but `lookSlot` would treat it as the run entry of that id: impossible while ids are distinct per item (one id, one action).
- M7 Claim refusal -> runner outcome mapping is not defined in DESIGN for the refusals the port added: `before-arm`, `resolved`, `foreign`, `day-unreadable`, `unsupported`, `unreadable`, `failed`, `sealed`, `cap-tokens` vs `cap-runs`. Proposed (INFERRED, needs Gate 1 sign-off): switch-off/before-arm/resolved/unsupported -> silent, nothing recorded; unarmed -> `recordOutcome skipped: needs confirmation` once; cap-runs/cap-tokens -> `skipped: <cap>`; late -> `missed`; busy/foreign/sealed/future -> stay due, retry on next trigger, `missed` at grace end; day-unreadable/unreadable/failed -> no outcome (nothing can be written safely or reliably), banner is UI.

### Where the boot pass must run

- Registry owner: `pageScheduleOwner()` is page-load random (scheduleClaimRegistry.ts:146-154); every reload is a new incarnation, so prior-page-life `claimed` entries classify `abandoned` (scheduleLedger.ts:120-122) and desktop reloads strand claims by design (R1 accepted).
- Required order: (a) after the app store is injectable (`getAppStore`/kind read happens inside the chain, scheduleState.ts:201-205, so no store-load dependency of its own); (b) after any boot `.rtb`/`.bin` restore hook has run and released (the restore hooks run in `dispatchStore2Boot`, before `loadData` finishes; a landed restore reloads the page, so a seal at boot is not expected; if `sealed` the port answers `sealed` and the pass writes nothing, so it must be retried at the next trigger, not dropped); (c) before the first `claim` of this page life, because `classifyClaim` is what keeps a fresh run's own claim from being converted (own-live depends on `inFlight`, claim time registers it). Running it after a claim cannot convert that claim (in flight) but running it concurrently with a claim step is serialized by the chain, so order is safe either way; (d) after `DBState` is installed only if the listener's notice needs `language`/toast, not for correctness.
- Placement: detached `void` in the writable-page branch of bootstrap.ts after `saveDb()` (:567-609), with its own try/catch as `folderJournalAtBoot` has. The runner's first trigger is chained after it.

## 3. Load-bearing premises

| ID | Premise | Status | Evidence / consequence |
|---|---|---|---|
| P1 | A scheduled user turn is appended by `appendUserTurn(id, turn, preset)` and saves via the normal dirty path | READ | conversationStore.ts:333-353 assigns `DBState.db.utilityConversations` (a store2 partitioned root, codec/bodies.ts:15); it does NOT call `requestSaveNow` (only settle, :375, does). So the user turn is durable at the next save tick, not at append. Fine for the claim order (claim is durable first). |
| P2 | Settle ordering: reply stored, then ledger `done` | READ | DESIGN B3.5 step 7 stores the reply (`settleAssistantTurn`, which requests a save, :375) inside `decide`, then the state file write follows in the same chain step. The ledger `done` can become durable BEFORE the store2 save of the reply commits. A kill in that window (page killed after the state write, before the commit) leaves `done` with no reply and the slot never re-fires. DESIGN L-B8 only covers the opposite failure. Not addressed by DESIGN; `saveAndWait` (commitWait.ts:93) exists. Consequence: Gate 1 must either accept this as a limitation (wording: "done" can overstate) or order settle as save-commit then ledger write (costs a bounded wait inside the chain, and `restoreInProgress`/seal checks). UNCERTAIN how the maintainer weighs it. D4. |
| P3 | Busy/in-progress reply defers | READ + gap | The runner start predicate is `utilityRunLive(id) || preparing` on the open target. UC today does not check `utilityRunLive` at send entry (:1463) nor in `continueUtility` (:2085); `startUtilityRun` returning null after the user turn is already appended is the existing failure path (:1629-1633). The DESIGN's entry check is therefore REQUIRED, not optional hardening (MB47). `preparing` has awaits (cap confirm, delete-oldest, :1350,:1405) so a send can be `preparing` for a long time; the runner waits then `missed: busy` after 15 min. |
| P4 | Open mirror stays correct | READ | The mirror (`utilityConversation.turns/turnMeta`) is a copy loaded by `openUtilityConversation` (:2373-2379) and appended only by the interactive path (:1584-1587). A scheduled append changes storage only. Without `reloadOpenConversation` the screen would diverge and the next interactive send's stale check (`turns.length !== prepared.turnCountAtStart`, :1497) would refuse or worse. The reload must also clear `steps` and leave the rest of the view. |
| P5 | "Tool-free" | READ | The request carries `tools: []` (truthy, skips `getTools`, request.ts:299-301), `forceStreaming: true`, `blockPlugins: true` (:746), and a root `ToolLoopState` with `capped = true` so `beginToolRound` returns 'cap' (toolLoop.ts:385-388) on any tool response. No tool name, grant, handle or approval enters the arg. `requestWithPreset` (UC:1159) additionally injects the preset's pin and overrides; do not bypass it. Not covered: a Hybrid conversation's persona and memory injection (omitted per L-B2), the interceptor suppression (`suppressesInterceptors`, UC:1669: plugin body interceptors stay unsuppressed for a workspace-free Utility run; for Hybrid mode they are suppressed per MC-3378/7886: the runner must call `suppressInterceptorsFor(run.signal)` for Hybrid targets, else interceptors would see Hybrid prompts in a scheduled run; UNVERIFIED that DESIGN B3.5 states it). |
| P6 | MC-13207 "records never carry a grant/handle/approval" | READ (as of today) / no guard | The ledger/entry/state members written by the port are slot, slotAt, state, reason, at, owner, attempts, prior only (scheduleClaimPort.ts:196,297,260-266). `sched` stamp is `{id, slot}`. No validator rejects extras: #2324 (issue open, no branch) adds it. B-1b adds a `sched` turn extra; the #2324 guard must treat `sched` as allowed. Sequence: #2324 says "start after B-1a merges (same files)"; B-1b touches the same files again. |
| P7 | Hidden mid-run | READ + UNVERIFIED runtime | `createPageRunKeepAlive` begins an in-flight token only while visible and keeps it across hiding (runKeepAlive.ts:6-16, :48-53, :72-85); only a user wait (depth > 0) releases it. A scheduled tool-free run has no waits, so a hidden page keeps the service and the run streams on; `settled()` takes the save hold when hidden and token held (:117-121). W-1 changed only the wait/park paths (parked questions need `onUserWait`, which the runner does not set). Stage 1 never STARTS hidden: the runner checks visibility via `document.visibilityState` (same predicate as UC:1428); the due-while-hidden slot waits and runs on return within 15 minutes, else missed. UNVERIFIED on device: whether Tauri desktop reports `hidden` when minimized (WebView2/WKWebView normally do; INFERRED) and whether a streaming fetch on a frozen Android WebView continues with the foreground service (this is the existing Utility behaviour, DV-2 would confirm). |
| P8 | Visibility detection | READ | `pageHidden` = `typeof document !== 'undefined' && document.visibilityState === 'hidden'` (UC:1428); other consumers use the `visibilitychange` event. Runner triggers on that event plus the <=60 s timer. Hidden-page timers are throttled (INFERRED), so the "becoming visible" trigger is the real wake. |
| P9 | Store kind gating | READ | The port refuses `unsupported` unless `getAppStoreKind() === 'tauri'` (scheduleState.ts:202). The runner needs the same check before doing anything else (B-T24). Node page: no request, no write. |
| P10 | Dirty tracking | READ | `utilityConversations` is a partitioned store2 field written by assignment (conversationStore.ts:290); no new field, so no new dirty dependency. B-1b adds NO new persisted field except the turn extra `sched` (rides the existing page body, codec keeps extras via the index signature; B-T12). `day`/`ledger`/`prior` are in the device-local state file (not store2, not `.bin`/`.rtb`). |
| P11 | Hash/re-check | REFUTED as stated | See Summary: sync re-check needs a new canonical-input export. Consequence for MB17 (no re-check in the stretch). |
| P12 | Preset resolution for the hash | INFERRED | Hash `model` = `pinnedTargetIdentity(db, preset.model, preset)` for a pinned preset, else `requestTargetIdentity(preset.model, db)`; `requestTargetIdentity` alone misses a pinned connection's URL/format because `applyConnectionPin` overrides them (request.ts:710-728) and the unpinned branches never run. scheduleRunHash.test.ts has no pin rows (grep: no `pin`). The runner or a helper must compose both. Also "bound assistant's current preset if bound else run.presetId" (B3.3) uses `readAssistantBinding` (conversationModel.ts:113); M4 #2290 re-shapes assistants (see section 4). |
| P13 | Per-conversation cap / usage | READ | `writeRecordField` + `readUsage/readCap` exist; the "conversation cap" precondition needs `capReached(usedTokens(readUsage(record.usage)), readCap(record.cap))` from the saved record (UC:1347-1349 does it from the mirror). Runner must use the saved record, not the mirror. |
| P14 | `isSavingStopped` vs `utilityCannotSave` | READ | Use `utilityCannotSave()` (stopped OR parked, UC:680) for the precondition; DESIGN names `isSavingStopped` (globalApi.svelte.ts:958), which misses a parked page (a parked page saves nothing). |

## 4. Overlap with in-flight work (CORRECTION APPLIED: 2314/2290/2303/2324 are issues; there are no open PRs; no remote branches for them)

Evidence: `gh pr list --repo yor42/RisuTanium --state open` returned no rows; `gh issue view` shows #2314, #2290, #2324, #2303 OPEN; `git branch -r` has origin/claude/remind2192 (docs-only plan commit 00c775ebd, no file diff vs main per `git diff --name-only origin/main...`: 0 files outside docs? it printed nothing), origin/claude/mgr (docs-only plan), no branch for r1a code, M4, B-2a or the guard. So every overlap below is INFERRED from plans/issue text, not from diffs.

| Item | Expected shared files with B-1b | Risk |
|---|---|---|
| R-1a #2314 (remind entries) | scheduleActions.ts (registers `remind`), scheduleState.ts, scheduleRestoreClear.ts (`clearReminders`), scheduleLedger.ts or a new remindLedger.ts; `utilityConversation.svelte.ts` is touched by R-1b not R-1a (2192 PLAN.md:70, :44). Issue says "Serialize shared files with B-1a #2301"; B-1b makes the same ask. | Medium: both edit the schedule files; port treats remind entries as opaque (B-1a I6), but M1/M3 changes to the port/ledger helpers are in R-1a's blast radius too. Sequence R-1a first or serialize on scheduleState/Ledger/RestoreClear. |
| M4 #2290 (one assistant record) | utilityConversation.svelte.ts, hybridEntry.ts, assistantModel, `readAssistantBinding` users; "after M3". | Medium-high for preset resolution and any exported seam from UC; UC is the largest shared file; B-1b adds ~100 lines there. Rebase hazard; M4 changes where a bound conversation's preset comes from (B3.3 preset rule). |
| #2324 record-shape guard | schedule list/state/ledger validators and tests, same files as B-1a; "start after B-1a merges". | Low-medium: guard must accept the `sched` extra and the new port read/ack members; whichever lands second reconciles. |
| B-2a #2303 | scheduleRestoreClear.ts (lazy native call), hostBridge.ts, manifest, claims file; "After B-1a"; shared boot receiver with R-3. | Low for B-1b code, but B-2a's page `nativeClaimPort` replaces the state-file port on Android (PLAN 5.4 "Option S page port"), so B-1b's runner MUST depend only on the port interface (it does by design). Any port read op added by B-1b (M1) becomes part of the interface B-2a/nativeClaimPort must also implement: design the read op to be implementable natively or optional (INFERRED). |
| #2326 (merged, tests harness) | none | none |

## 5. Decision-critical behaviour still unsettled

D1 (MAINTAINER QUESTION via lane A): B-1b has no UI, no switch writer, no arm writer and no `run` creator on main (MC-13520/13521/13522; STAGE_HANDOFF "UI follow-up"). After B-1b, the runner is dormant and unreachable by a user; DV-1..6 cannot be run without hand-seeding state, which the device-test rule forbids. Options for the user-visible consequence: (a) B-1b ships dormant, with a hermetic test seam only, device rows deferred to the UI follow-up PR; (b) fold the minimal UI (switch, creation, set-time card) into B-1b (large, locales, frontend-design per MC-13521); (c) a debug-only arming path. Not decidable from authority; the UI follow-up's ticket/order is lane A's routing (MC-13521).

D2 (MAINTAINER/LANE A): which user-visible strings are in B-1b? B2.5 notices (one toast per event: skipped, missed, failed, interrupted, clockChanged), B3.6 "Scheduled reply being written" with Stop on the Utility screen, and B2.6 Settings rows. Any `en.ts` key requires all 7 locales in the same PR (AGENTS.md) and ui-copy. If the notices and the strip are in, B-1b gains Svelte and locale work; if out, the runner has no way to tell the person about a miss/failure/interrupted run (outcomes land in the ledger only, invisible until Settings UI exists). The packet recommends neither; this is a scope decision (MC-091 "new product trade-offs remain the maintainer's").

D3 (Gate 1 decides, with MAINTAINER only if scope grows): Run now / `done (by you)` (M4) belongs to the attended UI; excluded from B-1b unless D1(b).

D4 (Gate 1, opus-reviewer): settle durability order (P2): `done` ledger may precede the reply's save commit. Choose accept-and-document or `saveAndWait` first. Interacts with `restoreInProgress`/seal semantics (settle must never be blocked by `restoreInProgress`, MB35) and with keep-alive hold. Classified critical (commit order).

D5 (Gate 1): report-once mechanism (M3) and the `prior` clear op. Persisted-format-adjacent; senior-advisor challenge optional.

D6 (Gate 1): port read operation (M1): shape, and whether a B-2a native port can implement it.

D7 (INFERRED defaults, confirm at Gate 1): claim-refusal to outcome mapping (M7), including whether `unarmed` records a user-visible `skipped: needs confirmation` once per slot (DESIGN B2.5 says yes).

No authority gap found for: grace 15 min (MC-13144/13411), caps (MC-13148/MC-13524), switch location (MC-13522), weekly 0-6 (MC-13523), retry shape (MC-13148 addendum, L-B7), tool-free (MC-13207/MC-13281), page-load incarnation (D1 of B-1a).

## 6. Stage split

Recommendation: one PR (as B9 allows) if D1(a)/(D2 minimal) holds and prod stays under ~1,000 lines. If it exceeds that or Gate 1 asks for the UI strip, split by dependency, not by layer:

- B-1b-i (pure + port, no UC edit): scheduleDue.ts, sync hash input, port read op + report ack + abort cause, tests and mutants (MB2, MB16, MB43, MB52, B-T5). ~300-400 prod. Critical (port/persisted read path): opus-reviewer. Merges without any behaviour.
- B-1b-ii (runner + UC + boot): scheduledRun.ts, UC reload/busy checks/exports, bootstrap wiring, notices (if in scope), B-T6..T11, T18..T25. ~500-700 prod. Depends on i and W-1 (met).
UC edits are the highest overlap with M4: if M4 merges first, prefer ii after M4.

## 7. Blast radius and risk list (counts reproducible)

- Port callers today: `grep createStateFileClaimPort|resolveAbandonedClaims|pageScheduleOwner|setStrandedClaimListener` over src excluding tests: 9 files, all in schedules/, the restore hooks (storeRestore, rtbRestoreInstall, rtbBootRestore, backuplocal, recoveryController) via `disarmSchedulesForRestore`/`clearScheduleArmsForRestore`; none constructs the port. B-1b creates the first caller. Reconfirms dormancy.
- `utilityConversation.svelte.ts` is 2,323 lines; B-1b edits its busy path (every send/continue/compact entry) so Utility attended-send behaviour is the regression surface (existing UC tests plus B-T10/T10r/T18).
- Shared boot file: bootstrap.ts has many `bootstrap.*.test.ts` files with hand-written module mocks (e.g. bootstrap.androidBoot.test.ts:148); a new import in bootstrap breaks those mocks unless each lists it: expect a mechanical test-edit fan-out (count them with grep before sizing; not done here).
- Load-bearing accidents: (1) `tools: []` truthiness (request.ts:300) is the only thing that keeps MCP tools out; a refactor to `tools?.length` would reopen it, so B-T8 must assert no `getTools` call. (2) The shared in-flight set keyed by `[id, slot, slotAt]` JSON means two runs of one schedule slot can never both be in flight; fine. (3) `settle` leaves `inFlight` in `onEnd` even when refused (scheduleClaimPort.ts:280), so a refused settle then looks `own-stranded` to the next claim/conversion and gets `failed: interrupted`: correct, but the runner must have already ended the run.
- Stale references in the design: UC line numbers in DESIGN (:1303, :1324, :1337, :2073) are ~160-300 lines off; do not use as anchors. `utilityRuns.svelte.ts` comment at :64 still says at most one run is live.

## Artifacts

Only this file (C:\Users\yor42\AppData\Local\Temp\risu-b715\b1b\SIZING.md). No scratch copies, no repository writes, no commands that mutate anything (git/gh read-only).
