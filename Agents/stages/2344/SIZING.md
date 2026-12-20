STATUS: SIZED, 6 maintainer questions open (none blocks starting S1)

# #2344 B-2b2 sizing (page half of Android scheduled runs)

Scope: read-only, worktree `b2b2` at origin/main bad527082. Method: source reads and greps (no execution, no tests run). Line estimates are my judgement, not measured. Citations are file:line in that worktree; `K/` = `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/`, `S/` = `src/ts/process/utility/schedules/`.

## Summary

- Total about 2,400-3,000 prod lines and 3,200-3,800 test lines (B-2b1 was sized 3,200-3,900 / 3,200). The preparer and the intake chain are about 60% of it.
- Kotlin work beyond the flip: one recommended small change (F3 backstop, about 15-40 lines); F1 is fixable page-only; convAllowance needs Kotlin only if the maintainer picks a native counter.
- The largest unknown is the preparer's request capture: nothing today builds the final provider request without sending it (see Premises).

## REFUTED PREMISES / corrections to the brief's assumptions

1. `schedHost.ts` has no claim-op wrappers. It exports only clear, incarnation, sync, rearm, busy and registerPage (`src/ts/android/schedHost.ts:80,97,107,136,141,146`). claim/noteAttempt/claimState/settle/recordOutcome/snapshot/listOutcomes/ack/resolveAbandoned and the three outbox ops exist only on the Kotlin side (`K/SchedBridge.kt:50-75`). The TS client is new work (about 130 lines).
2. No production caller exists for `syncScheduledRuns`, `setBusyConversations`, `registerPageInstance`, `rearmNow` or `schedIncarnation` (grep over non-test `src`: only their definitions; only `clearScheduledRunsNative` is called). So registering the page instance, the busy set and rearm-on-hide (2194 PLAN 5.3) are also unwired. Add a lifecycle-wiring item (about 120 prod).
3. `convAllowance` has no native owner: Kotlin only requires the member to exist (`K/SchedDue.kt:346`); `SchedClaims.claim` never reads it (claim checks at `K/SchedClaims.kt:327-377`, day only). 2194 PLAN 5.8 (:423) says "decremented natively" but defines no semantics anywhere (3 hits in 2194 PLAN, none define it). The page runner has no per-conversation allowance either. OI-B is therefore a product definition, not just an owner choice (Q1).
4. The page port contract has no cancel path. `ScheduleClaimPort` has no `claimState`, and `ScheduleAbortCause` is only `'restore'` (`S/scheduleLedger.ts:13`; registry abort `S/scheduleClaimRegistry.ts:55-63`). Native cancel marks (switch-off, Stop, delete, restore) reach a page-owned run only if `nativeClaimPort` polls `claimState` (`K/SchedBridge.kt:167-175`) or reads the `cause` on a `noteAttempt` refusal (:161-164), and maps them onto abort. That is a port-contract extension (`NoteAttemptResult` gains a cancelled reason, the abort cause type widens, runner reads it). Not in the brief's list.
5. `claimState` cannot serve intake for job claims: it shows state only to the matching owner (`K/SchedClaims.kt:485-498`), and the job's owner is not the page's. Settled-ness of a job occurrence must come from `listOutcomes` rows (`K/SchedBridge.kt:244`), which disappear after `ack`.
6. `.bin` leave-out: the due copy and outbox are device-local and never enter `.bin` or `.rtb` (2194 PLAN 5.1, :197), so the leave-out is about held/deferred/unreadable scheduled replies (2194 PLAN 5.6 "Export", :409). I did not verify whether schedule items/arms (`utilitySchedules`) already have a fork-only warning; TODO(evidence) at `src/ts/drive/backuplocal.ts:124,158` (`omittedChatData`, `confirmedForkOnly` pattern).
7. The runner is tool-free by construction (`S/scheduledRun.ts:427-429,492,520`: a tool request ends the reply `failed: tools requested`). "Tool-bearing presets refused" (2194 PLAN:116) therefore needs a definition of "tool-bearing" (Q5); I found no existing predicate (grep `tool` in preset copy modules: 0 hits in the globbed files, which may not be the right files: TODO(evidence)).

## Per-item findings

Legend: EXISTS / MISSING / FILES / ESTIMATE (prod + test lines).

### 1. nativeClaimPort
- EXISTS: the port interface (`S/scheduleClaimPort.ts:50-63`), the state-file implementation as the behavioural reference (:158-400), and the Kotlin ops with reply shapes (`K/SchedBridge.kt:153-250`; plan R7 at `Agents/stages/2304/PLAN.md:410-428`).
- MISSING:
  - TS wrappers for all ops (item 1 above).
  - The adapter: `claim` returns `{claimKey, recordKey}` only, so `reports: []` and the ticket is built from the page's owner. A null `armHash` maps to `unarmed` without a bridge call (the Kotlin `claim` takes a non-null hash, `K/SchedBridge.kt:155`).
  - Refusal code mapping onto `ClaimRefusal` (`S/scheduleClaimPort.ts:30-31`); `settle` evaluates `decide({sealed, owned: true})` and maps `not-owned` to `unowned` (plan R7, :427); `snapshot` JSON (`K/SchedBridge.kt:202-234`) back to `ScheduleSnapshotRead` (`views` Map, `entry` shape).
  - `caps()`, `recordOutcome`, `resolveAbandonedClaims` (sweep then rows to `ScheduleOutcomeReport[]`), and L2's ack.
  - Registry upkeep: keep `recordGrant`/`dropGranted`/in-flight/abort (`S/scheduleClaimRegistry.ts:31-49`) so restore abort still works.
  - The cancel path (premise 4).
- FILES: `src/ts/android/schedHost.ts` (+130), new `S/nativeClaimPort.ts` (+280), `S/scheduleLedger.ts` (abort cause), `S/scheduleClaimPort.ts` (cancel result), `S/scheduledRun.ts` (read cause; about +40).
- ESTIMATE: about 470 prod, 600-700 test (contract tests run the same suite over both ports; `scheduleClaimPort.test.ts` is the model).

### 2. pageScheduleOwner on Android (OI-3a)
- EXISTS: random incarnation and instance per page life (`S/scheduleClaimRegistry.ts:146-153`; host `'page'` for android).
- MISSING: on Android the incarnation comes from `schedIncarnation()` (`schedHost.ts:97`) and the instance is registered with `registerPageInstance` (:146) before any claim; the native side builds the owner and refuses an unregistered instance as `not-owned` (`K/SchedBridge.kt:154`). Carried defect: a rejected promise is cached for the page life (`:147` `owner ??=`; B-1a g2-r1 in 2302 handoff).
- ESTIMATE: about 40 prod, 80 test. Files: `S/scheduleClaimRegistry.ts`.

### 3. Boot selection
- EXISTS: `scheduledRunsAtBoot` is Tauri-store-only and always builds the state-file port (`S/scheduledRunBoot.ts:53-67`).
- MISSING: if `transportKind() === 'android'` and `schedIncarnation()` answers, register the instance, then use `nativeClaimPort`; otherwise (legacy WebView, no channel; MC-13602) fall back to the state file. Also wire busy set, `rearmNow` on hide, and a sync trigger (premise 2).
- ESTIMATE: about 160 prod (incl. lifecycle wiring), 200 test. Files: `scheduledRunBoot.ts`, new `S/scheduleHostSync.ts` or similar. `bootstrap.ts` static graph must stay unchanged (2302 handoff).

### 4. Preparer (+ OI-4 too-large mapping, F3, http refusal, tool refusal, convAllowance value)
- EXISTS: `scheduleArmHashInput` and arm hash (`S/scheduleArmHash.ts`), preset/model resolution (`S/scheduleRunTarget.ts`), pure due calculator for slots (`S/scheduleDue.ts`), `wrappedOf(conn)` for the Keystore-wrapped key (`src/ts/connections/keyVaultStore.svelte.ts:98`), `requestTargetIdentity` (`src/ts/process/request/requestTarget.ts:36`). Native already validates the entry shape (`K/SchedDue.kt:314-350`) and answers `too-large` for the whole file (`K/SchedDue.kt:221`, constant :29).
- MISSING (all of it): request capture, tripwire (2194 PLAN 5.2, :214-225), placeholder substitution, refusals (Bedrock, Vertex, `${NAME}`, multi-line key), envelope into `credential`, `slots` for 31 days, `maxTokens`/`promptTokensEstimate`, `stamp` (`replacedStamp`), `notice` titles in the app language, `convAllowance`.
- Request capture risk (UNCERTAIN): plan says build "exactly as `streamed_fetch` would receive it" (`src/ts/globalApi.svelte.ts:3273-3291`; `invoke('streamed_fetch'` at :3278). I found no dry-run or capture seam (grep `dryRun|captureRequest` in `globalApi.svelte.ts`: 0). Cheapest honest route is a transport-injection seam at the `fetchNative`/streamed path (`globalApi.svelte.ts:3100`) so the real request builders run and a capture transport records `{url, headers, body}`. That touches the shared `globalApi.svelte.ts` (about 1,500+ lines of unrelated risk); a designer should choose the seam. Observation needed: read `request.ts` around :773 and :3100-3290 to see whether a hook can sit above `globalApi`.
- Too-large mapping (OI-4): native answers one code for the whole file and, for `too-large`, no entry id (`K/SchedBridge.kt:110`: `SchedResult.Error(result.code, result.id)`; `id` is only set by entry refusals). So the preparer must pre-bound entry size itself (a safe per-entry cap well under `SCHED_MAX_DUE_BYTES`) or sync entries one by one to attribute. Recommend the pre-bound plus the mapping as backstop.
- F3 header control characters: Kotlin does not check them (`K/SchedSender.kt:87-91` only blocks reserved names; `K/SchedDue.kt:341-343` checks presence). Page refusal (CR, LF, NUL, other C0, DEL; names also token-valid) in the preparer is the required part; see section 5 for the Kotlin backstop.
- http:// refusal at confirm (MC-13655): about 15 lines in the Android arm path (`https` only; native check is `K/SchedSender.kt:105` `isHttps`, `failed("prepare (scheme)")` at :110).
- ESTIMATE: about 800 prod, 900 test (tripwire tests per provider row, B2-T2).

### 5. Intake chain + importScheduledPair + settle-gated consume (F1)
- EXISTS: nothing for intake (`importScheduledPair`: 0 non-test hits). Parts: `reloadOpenConversation` exported (2302 handoff), `utilityRunLive`, `restoreInProgress`, `scheduleStateSealed`, `saveAndWait` (`src/ts/pluginImport/commitWait.ts:26-38,93-118` per plan; must move to a neutral module, plan :390), `appendUserTurn`/`settleAssistantTurn` as the mutation model (`conversationStore.ts:333-377` per plan, not reopened by me).
- MISSING: TS client for `outboxList/Read/Consume`; `SchedVerdict`-equivalent TS verdict over listings (plan B2-T18 asks for one shared vector file; the Kotlin vectors exist, TS copy does not); the serialized chain (plan steps 1-8, :352-396); `importScheduledPair`; ledger mirror write once; held-record data for the later history UI (typed events only, MC-13590).
- F1 (consume racing classify after close): the sender closes the record then classifies it (`K/SchedSender.kt:186-198`); if the page lists the closed, non-live record and consumes it first, classify reads Absent and the claim settles `record (io)` (Gate 2 F2/F1). Page-only fix is sufficient: consume a record only when its occurrence's claim is settled, proven by a `listOutcomes` terminal row; do `ack` after consume, and never ack a row whose records are held or deferred, because after ack the page can no longer prove settled-ness (premise 5). A Kotlin hardening (refuse consume while the claim is `claimed`) is possible but the claim row stores only the current attempt's key (`recordKey`), so older attempts' records cannot be mapped to a row without parsing blobs. Not recommended.
- ESTIMATE: about 650 prod (chain 350, store mutation 90, outbox client 100, saveAndWait move 30, parse 80), 1,000 test (B2-T4 has 27 rows).

### 6. Switch / caps / cancel writers
- EXISTS: `SchedSyncPatch {switch, caps, entries, cancel}` and `syncScheduledRuns` (`schedHost.ts:18-23,107`); native sets cancel marks on switch-off and delete (`K/SchedDue.kt:223-231`; `K/SchedClaims` marks). State-file writers `runCommands.ts` (770 lines; arm/pause/create commands), which are the state-file path only.
- MISSING: engine functions that apply a change to both stores in the plan's order (native durable before reporting done, 2194 PLAN 5.8/5.10, :421-424, :460): `setSwitch`, `setCaps`, `cancelRuns(ids)`, arm/disarm/delete as entry sync (arm writes the entry last, 2194 PLAN 5.1 :210). Caps are validated against `CAP_RANGES` (`S/scheduleLedger.ts:37-43`; Kotlin side must agree: `maxSchedules` crosses the bridge, `K/SchedBridge.kt:207`).
- Boundary risk: 2302 leftovers L4 (arm writer) and L5 (switch writer) are assigned to the UI follow-up; MC-13650 says "no screens", not "no writers". Recommend B-2b2 delivers the typed engine writers and the UI only calls them (Q4).
- ESTIMATE: about 250 prod, 350 test. Files: new `S/scheduleSync.ts`; `runCommands.ts` route for Android.

### 7. `.bin` export leave-out + en.ts + 7 locales
- EXISTS: omission/warning machinery in `backuplocal.ts` (`omittedChatData`, `confirmedForkOnly`, `keys.late()` at :124,158,170,476; `language.backupBranchesLeftOutLine` at :1026); intake-to-tail before export is specified (plan :409).
- MISSING: run the intake chain to its tail before export; count held/deferred/unreadable replies; warning key(s), e.g. "N scheduled replies on this device are not in this backup", for `.bin` (and `.rtb` per plan B2-T12); also reasons copy for refusals if screens-free engine returns typed reasons (see Q6). MC-058: translator writes the 7 non-English locales; localeParity must pass; ko edits are the maintainer's.
- ESTIMATE: about 120 prod TS (plus about 4 keys x 8 files), 150 test. Files: `backuplocal.ts`, `rtbExport*.ts` (confirm which), `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts`.

### 8. SCHED_SYNC_OPEN flip
- `K/SchedBridge.kt:33` `const val SCHED_SYNC_OPEN = false`; consumed at :46 and :108 (sync only; the claim ops are not gated). Tests that assert the closed state must change with it: `SchedBridgeTest.kt:111` and `SchedClaimsBridgeOpsTest.kt:498` (`assertFalse(SCHED_SYNC_OPEN)`), and `SchedBridgeTest.kt:362-363` (construction guard; probably still valid). Comment block in `K/SchedBridge.kt:11-13` and `K/SchedState.kt:18` to update.
- ESTIMATE: 1 prod line plus comments, about 40 test lines. Must be last, in the same PR as items 4-7 (handoff, `STAGE_HANDOFF.md:74`).

## Dependency order and proposed stages

Dependencies: 2 -> 1 -> 3; 1 -> 5 (outcomes, ack); 4 needs the capture seam decision first (designer); 6 needs 4 (entry shape) and 1 (cancel); 7 needs 5 (chain tail); 8 needs all.

| Stage | Contents | Owned files (disjoint) | Prod / test |
|---|---|---|---|
| S1 | TS bridge wrappers, nativeClaimPort, owner (OI-3a), cancel-path port extension, boot selection, lifecycle wiring | `schedHost.ts`, `S/nativeClaimPort.ts`, `S/scheduleClaimRegistry.ts`, `S/scheduledRunBoot.ts`, `S/scheduleLedger.ts`, `S/scheduleClaimPort.ts`, `S/scheduledRun.ts` | 670 / 880 |
| S2 | Preparer + tripwire + refusals (http, tool-bearing, header chars, too-large) + capture seam | new `S/schedulePrepare*.ts`; seam file chosen by designer (`globalApi.svelte.ts` or `request.ts`; NOT shared with S1) | 800 / 900 |
| S3 | Writers (switch, caps, cancel, arm sync) | new `S/scheduleSync.ts`, `runCommands.ts` | 250 / 350 |
| S4 | Intake chain, `importScheduledPair`, outbox client, settle-gated consume, `saveAndWait` move | `conversationStore.ts`, new `S/scheduleIntake*.ts`, `commitWait.ts` move, `schedHost.ts` (shared with S1: serialize, S1 first) | 650 / 1,000 |
| S5 | Export leave-out + keys (translator for 7 locales) | `backuplocal.ts`, `rtbExport*.ts`, `src/lang/*.ts` | 120 / 150 |
| S6 | Kotlin: F3 backstop, flip, test updates, (convAllowance native counter only if Q1 chooses it) | `K/SchedBridge.kt`, `K/SchedSender.kt` or `K/SchedDue.kt`, their tests | 40 / 160 |

Totals: about 2,530 prod, 3,440 test (range 2,400-3,000 / 3,200-3,800 with the preparer's seam and convAllowance uncertainty). S1 and S2 can run in parallel only if S2's seam does not touch S1's files (true as listed); S4 waits for S1 on `schedHost.ts`. Order of coding: S1, then S2 and S3 in parallel (disjoint), S4, S5, S6 last.

PR shape (recommend one decision, see Q6): one PR with internal stages follows MC-13600/13651 precedent but would be about 6,000 lines. Alternative two PRs: PR-A = S1-S4 (dormant: `sync` still answers `dormant`, so nothing runs), PR-B = S5 + S6 (warning plus flip). That keeps the irreversible step small and reviewable; the flip PR must not merge without the warning keys in the same PR.

## Maintainer rulings needed (precise questions, recommended answers)

Q1. What does `convAllowance` limit, and who counts it? Options: (a) soft cap, the page recomputes the remaining runs for the conversation and re-syncs the entry after each settled intake; native only checks presence (no Kotlin or claims-format change); hidden runs can overshoot between syncs, bounded by `runsPerDay`; (b) hard cap, native counts runs per conversation in `claims-v1.json` (Kotlin change, new persisted member, critical). Recommended: (a), with the value defined as "scheduled runs per conversation per day" = `min(runsPerDay, 10)` hmm TODO: the number is a product choice; ask the number too.
Q2. A scheduled run on a conversation the user hides then opens mid-run, and a held reply (read-only conversation, full conversation): is "held and listed" (plan :389) final with no "merge anyway" in this ticket? Recommended: yes (plan :407).
Q3. Which preset counts as "tool-bearing" (refused at confirm)? Recommended: a preset whose resolved copy enables any tool or MCP route, with the refusal reason "needs tools" (MC-13541: park-and-notify is a later build).
Q4. Do the typed engine writers for arm, switch and caps (2302 L4/L5) belong to B-2b2 with the UI only calling them? Recommended: yes; otherwise nothing can create a due entry and the flip has no producer.
Q5. Refusal copy: the engine refuses at confirm with typed reasons (http, Bedrock, Vertex, `${NAME}`, multi-key, tool-bearing, too large). Do these reason strings ship now (8 locale keys each, `runCopy.ts` style) or with the UI ticket? Recommended: with the UI ticket (MC-13590 typed events only), and only the export warning keys now (MC-13650).
Q6. One PR with internal stages, or two (dormant TS first, then warning + flip)? Recommended: two PRs.

## Persisted-format, durability and security contracts touched (with failure scenarios)

1. `due-v1.json` entry (page becomes the first producer; `K/SchedDue.kt:314-350` is the reader contract). Failure: a field the preparer omits or mistypes makes the entry silently inert (`checkEntry` returns null) or, worse, fires with a wrong URL. Guard: a TS test over the same shared vectors as Kotlin.
2. Credential envelope in the due copy and the tripwire. Failure: plaintext key in URL/header/body because the placeholder step misses a derived token or a second key line; leaks into `noBackupFilesDir` and, if the manifest backup exclusion fails, into a device backup (DV-11). The entry carries only the wrapped envelope (MC-13542); key swap must rewrite the entry first.
3. Outbox consume (reply_store v1 records; delete is irreversible). Failure A (F1): consumed before the claim settles, so the sender's classify sees Absent and the run is recorded `failed: record (io)` although the provider billed it. Failure B: consumed before the imported pair is durable (commit not `covered`), a crash loses a paid reply. Rule: consume only after (settled claim) AND (`saveAndWait` covered AND conversation savable).
4. `importScheduledPair` (conversation store mutation; dirty tracking). Failure: the turn pair assigned in two steps or without the same `DBState.db.utilityConversations` assignment leaves a half pair or an unsaved block; idempotency relies on turn ids `<recordKey>/u` and `/a` (`PLAN.md` 2194 :347), so a changed id scheme duplicates replies after a crash between commit and consume.
5. `claims-v1.json` via the bridge. Failure: page-side mapping of `not-owned` as success would let a stale page instance settle a claim; the Kotlin side is authoritative (owner built natively, `K/SchedBridge.kt:154`). Day counter authority is native on Android (2194 PLAN 5.8); the page `day` member stays unused but kept (MC-350).
6. Restore/seal interplay (`scheduleStateSealed`, `restoreInProgress`, `DBState.db` identity): an intake pass that lands a pair during a restore writes into the replaced profile.
7. `.bin`/`.rtb` export warning (MC-223/774): export that omits held replies without the named warning breaks the compatibility rule.
8. Cleartext http refusal (MC-13655) and header control characters (F3): header injection or send failure over-charged as a retry.
9. localeParity: a missing key in any of the 7 locales fails the test and the PR.

## Kotlin changes beyond flipping SCHED_SYNC_OPEN

- F1 settle-gated consume: none required (page-side, section 5). Optional hardening not recommended (cannot map older attempts to a claim row).
- F3 header control characters: not enforced anywhere in Kotlin today. Recommended backstop: in `K/SchedSender.kt:87-91` (`prepare`) return null on a header name or value containing a control character or non-token name; that routes to `failed("prepare (request)")` at :109 (final, no retry, no send) instead of a thrown exception becoming V4 and retried (Gate 2 F3/F4). About 15 lines plus tests. Alternative (stricter): reject in `K/SchedDue.checkEntry` (:341-344) so the entry is inert. Both are small; the page refusal alone leaves a stored hand-edited or older entry able to trigger the retry.
- convAllowance decrement: none under Q1(a); `K/SchedClaims.claim` (:330-380) plus a claims-row member under Q1(b).
- Tests only: `SchedBridgeTest.kt:111`, `SchedClaimsBridgeOpsTest.kt:498`.

## Load-bearing risks and UNCERTAIN

- UNCERTAIN: where the request capture seam goes (observation: read `src/ts/process/request/request.ts` near :773 and `globalApi.svelte.ts:3100-3290`). It may force a change to the shared request path and its own critical-contract review.
- UNCERTAIN: provider stream parser entry for a stored raw body (plan said "B-2b confirms the parser entry", 2194 PLAN :301); not located.
- UNCERTAIN: whether `utilitySchedules` already trigger a fork-only warning in `.bin` export.
- UNCERTAIN: `src/ts/pluginImport/commitWait.ts` line numbers and `conversationStore.ts:333-377` are from the plan; I did not reopen them.
- The page runner and the native job both exist while the app is visible: the B-2a visible check and the single locked claim resolve it; the page's `snapshot` no longer sees the page's own state-file arms on Android, so the arm writer (S3) must write native entries only, or the runner never finds a due slot (`S/scheduledRun.ts:654-663` reads `view.arm` from the snapshot).
- `scheduledRun.ts` is the 793-line runner shared with desktop; S1's cancel-path edit must keep the state-file port tests (`scheduledRun*.test.ts`) green: run the contract suite over both ports.

## Artifacts

Only this file, written outside the repository. No repository file was written; no commands beyond Read/Grep/Glob and one `wc -l`/`ls`.
