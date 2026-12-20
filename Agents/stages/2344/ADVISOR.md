RECOMMENDATION: Keep the three-channel split, delete the hide-time staleness machinery (dirty classes, hide flush, snapshot-hook revokes, touch filters, memo, hidden gate), make the state file the arm authority on the native port, put one named staleness residual to the maintainer, and split PR-A into A1 (reads and claims: S1 + S4) and A2 (writes: S2 + S3).

# Senior-advisor report: #2344 PR-A after three Gate 1 rejects

Dispatch: [workflow-dispatch:b2b2-adv]. Trigger: three consecutive substantive `[REJECT]` rounds (g1-r1, g1-r2, g1-r3), so escalation applies.
Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\b2b2` at `bad527082`; untracked only `Agents/mc/b2b2.md` and `Agents/stages/2344/`.
Method: source reading only. Nothing was executed. Every claim is reasoning from the cited source unless marked INFERRED or UNCERTAIN.
Paths: `K/` = `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/`; `S/` = `src/ts/process/utility/schedules/`.

## Summary

- The revocation / content / port-selection split is sound and should stay. Round 3's own closure table shows it removed N1, N4, N5 and N6 as a class.
- The staleness machinery is the wrong mechanism, not just an over-sized one. It treats "null the native entry" as the safe direction. On this system it is not safe, for three source-verified reasons (see MISSED INSIGHT). Every round's new findings live in machinery whose only job is to decide when to null.
- One defect that no round found makes this worse: on the native port the page runner reads a missing native entry as "the user has not confirmed" and permanently records the due occurrence as `skipped: needs-confirmation`. Every null of a still-armed id opens that window.
- Blocking caveat: the smallest design needs one maintainer ruling (a bounded stale-content residual). It is a product trade-off and is not mine or the orchestrator's to take. A fallback is named if the maintainer refuses.
- Four other items need the maintainer: the softlock answer, the A1/A2 split (it amends MC-13700), a possible small Kotlin change in PR-B, and what happens at the flip to pre-flip arms that Android refuses.

## ROOT CAUSE

1. **The plan tries to make "hide" a synchronous consistency point, and it cannot be one.**
   - The native entry is a cache of a prepared request. Its inputs (preset, connection, key, MCP list, conversation) are wider than the arm hash, which covers item and model only (`S/runCommands.ts:166-193`).
   - Refreshing it needs an async preview per schedule. Between an edit and the finished refresh, a hide forces a choice: remove the entry (the occurrence is skipped) or leave it (the old request may fire). No page-side mechanism avoids both.
   - Revision 3 never states that choice. It picks "remove" implicitly and then adds machinery to decide which ids to remove: write-signal classes, `contentDirty`, the hide flush, `hideEpoch`, `rerunOnVisible`, touch sequences, the snapshot hook, the memo generation. N7 and N8 are both defects in that decision machinery, as were parts of N2, N4 and N5.
2. **A deny-list feeding a destructive action.** N7 is this in one line: any unclassified key becomes "null everything at hide". The reviewer's allow-list fixes the direction but keeps the destructive action and its consequences.
3. **Orchestrator defaults were treated as accepted behaviour.** Round 2 offered N2 closure option (c): the maintainer accepts a named residual. It was not asked; the designer built (a) + (b) + a flush instead. MC-13707's `unknown` default was likewise overturned by N3. A reviewer will keep finding the failure inside any behaviour that no maintainer ruling names.

## MISSED INSIGHT

1. **On the native port, a missing native entry burns the occurrence as "needs confirmation".** Not found in rounds 1 to 3.
   - The runner takes `armed` from the snapshot view: `view.arm !== null` (`S/scheduledRun.ts:685`).
   - Native gives a non-null arm only when a due entry with the same hash exists (`K/SchedClaims.kt:566-567`).
   - For a due slot with `armed === false`, `staticReason` answers `needs-confirmation` (`S/scheduledRun.ts:231-233`) and `handleDue` records it as `skipped` (`:271-275`).
   - Native `recordOutcome` needs only the switch on and no row at or above the slot. It does not need an entry (`K/SchedClaims.kt:506-542`). The row then floors the id (`K/SchedRearm.kt:42`; claim `K/SchedClaims.kt:351-356`).
   - Consequence: whenever the state file says armed but native has no matching entry, a runner pass with a due slot resolves that occurrence for good, with a wrong reason. Revision 3 creates such windows on purpose: the hide flush followed by a quick return to the app, the snapshot-hook revoke, a transient omit at boot, `invalid-entry` and `too-large` recovery, the third transient strike, and any failed content sync while the switch is on.
   - The plan's own N1 work (keep the in-grace slot) is undone by this path.
2. **A null is as racy as a replacement, and worse.**
   - The job adds the key to `examined` after any claim result (`K/SchedExecutor.kt:62-63`). Candidates skip examined keys (`K/SchedRearm.kt:44`). `examined` is cleared only in `afterClear` (`K/SchedRearm.kt:118-121`).
   - So a flush null that lands between pick and claim loses that occurrence for the process life, even after a fresh entry is re-added. That is the same window N5 named for rewrites. The plan's R2 names only the stale-fire side of the flush, not this skip side.
   - A null also puts a `delete` mark on claimed rows (`K/SchedDue.kt:198-206`, `:223-226`), so it cancels a run in flight. A replacement does neither.
3. **The page cannot rely on running after hide.** The in-repo note says WryActivity calls `WebView.onPause` (`K/BarColorGate.kt:32-33`). INFERRED: a flushed entry may therefore not be re-added until the next app open, which turns "null, then re-add" into "skip every hidden slot".
4. **Native never fires while the app is visible.** The executor defers when `visible()` is true (`K/SchedExecutor.kt:49-54`), and `visible` follows ProcessLifecycle (`K/SchedPlatform.kt:354-360`). So entries only have to be right at the hide transition and for a kill without a hide. Nothing on the page changes while hidden. The whole staleness problem is one window: an edit made less than the reconcile latency before leaving the app.
5. **Content addressing already meets N5's closure condition.** Round 2 asked for a content-token rev and a skip compare. The hidden-time gate (`hideEpoch`, T45, M-N5c, E-a) is the designer's addition beyond that condition. With a content rev, a rewrite happens only on a real change.
6. **A monotone "something was written" counter already exists.** `getSaveMarkCount()` only grows and moves on every save mark (`src/ts/globalApi.svelte.ts:1007-1010`, `:1381`). A coarse change detector needs no new signal module and no edit to `dbWriteHook.ts`, which is a dirty-tracking file.
7. **Self-validating native entries do not exist and are not worth adding.** The job claims with the picked entry's own rev and hash (`K/SchedExecutor.kt:62`), so the claim validates the entry against itself. The page-side arm-hash check works only for page claims. A page-written validity table would be the null patch under another name.

## RECOMMENDED STRATEGY

### Question 1: the smallest design that keeps (a) to (d)

**Principle.** Nulls are for revocations only: things the page has decided it will not run. Content drift is never answered with a null. Misjudging a trigger may cost CPU, never an occurrence.

**Keep (essential closures):**

| Closure | Keep because |
|---|---|
| F1, N3 probe and port selection | property (c): no double run under `unknown` |
| F2, N4(a) credential read and equality | property (a): the envelope is the key that was placed |
| F4 ack rules, F6 stamp, F7 maps | paid-reply safety; converged since round 2 |
| F5 arm copy, N1 slot window | property (b) |
| N5 content-token rev and the lastSent skip | property (b); makes a spurious trigger a no-op |
| N6 override-only revocation, native first; `prepare-threw` | property (a); revocation never waits on a preview |
| N8(a) retry and N8(b) runner start | property (d) |

**Cut from PR-A:**

| Cut | Replaced by |
|---|---|
| `scheduleInputsWriteSignal.ts`, the `dbWriteHook.ts` tap, the class table, the hook-not-live fallback (T14, T15, T51, M-N2c) | change detection on the existing save-mark counter; no classification |
| `contentDirty`, the hide flush, `hideEpoch`, `rerunOnVisible`, the hidden-time gate (T43, T45, M-N2d, M-N2e, M-N5c) | a hide-triggered reconcile when one is owed; replacements may land while hidden |
| the snapshot hook `onNativeUnarmed` (T42, M-N2b) | the arm sweep; the hook cannot tell "unarmed" from "entry owed" (round 3, N8 input B) |
| per-member touch sequence (T36, M29) | one epoch: any command bumps it; a reconcile that sees it moved at build time discards its patch and reruns |
| `onPendingKeysChanged` (T16, T44, M-N4b, M-N4c) | the preparer's own `key-pending` check; the key write moves the counter when it lands |
| the preview memo and settings-generation (T50, M46) | nothing in PR-A; a PR-B measurement decides whether a memo is needed |
| the three-strike transient revoke | a transient refusal omits the id, keeps what native has and sets the owed flag |
| `nativeMayHold` as a separate set | `lastSent` plus a boot state of "unknown", in which every known id that is not sent is nulled |

**What remains, in full:**

1. **Arm authority.** On the native port the snapshot's `arm` comes from the state file, which MC-13706 already makes authoritative. Native supplies the switch, caps and ledger view. A state-file-armed id with no native entry is "entry owed": the claim answers `unarmed`, which the runner drops without a record (`S/scheduledRun.ts:309-320`), and the slot stays due until the sync lands or grace ends and `missed` is recorded (`:276-278`). `listRuns` follows the same rule (`S/runCommands.ts:755` would otherwise list owed ids as needing confirmation).
2. **Revocation channel.** As in revision 3: override-only, native first, a failed revoke refuses the command. Its callers are commands, the arm sweep, non-transient preparer refusals and stale ids from intake. Nothing else nulls.
3. **Content reconcile.** One serialized function with one `owed` flag.
   - Order inside a run: the arm sweep and its nulls first, with no preview before them; then previews; then one content patch of entries whose token differs from `lastSent`, plus switch and caps.
   - Triggers: boot, every visible, command post-step, intake-settled, local-day rollover, a visible-only timer that sees the save-mark counter moved, and hide when `owed` is set or the counter moved.
   - Any non-Gen answer, any transient omit and any epoch discard sets `owed` and schedules the bounded backoff. Gen with nothing omitted clears it.
   - After every Gen, call `startScheduledRunsIfOn`; it is idempotent (`S/scheduledRunBoot.ts:30-51`).
   - The boot reconcile settles before the runner's first start.
4. **A typed event** when a hide happens with `owed` set, and when it later clears. This is the maintainer-visible record of the residual.

**How the properties hold:**

- (a) Revocations are exact and native first. A disarm caused by another edit (model change, conversation gone, pause) is caught by the sweep, which runs first in the hide-triggered reconcile. Content drift is bounded by the reconcile latency: see the residual below.
- (b) No staleness null exists, the arm authority fix removes the `needs-confirmation` burn, and N1, F5 and N5 stay.
- (c) Unchanged from revision 3: N3, the single native claim ledger, the idempotent import.
- (d) The owed flag, the backoff, the unconditional boot and visible triggers and the runner start after Gen.

**The residual the maintainer must rule on (product trade-off).**
"A change to a preset, connection, key or the target conversation made within the reconcile latency before leaving the app may not reach the native copy. Hidden runs then use the request as it was before that change, until the reconcile finishes: normally seconds after hide, otherwise at the next app open. Revocations are not affected." R4 is a case of this residual.
- Recommended: accept, with the typed event and a PR-B device row. The stale request is self-consistent (its own URL, headers and envelope from one prepare), it is the request that would have fired had the slot come a few seconds earlier, and the alternative trades it for skipped occurrences.
- This must be a maintainer ruling recorded as an MC entry that names the scenario, before the next Gate 1 round. An orchestrator default will not hold.

### Question 2: the reviewer's maintainer questions

1. **R4, deleted conversation or turn at hide.** Recommend: accept as part of the one residual above; do not add per-id dirty tracking.
   - Deleting the whole target conversation is an exact revocation. The plan's sweep already checks conversation-gone, and `runArmHashOf` reports it (`S/runCommands.ts:173-179`). With the sweep first in the hide-triggered reconcile, that id is nulled without waiting for previews.
   - What is left is a turn edited or deleted within the latency window. That content goes to the provider the conversation was already using.
2. **Softlock on `due-newer`, `due-mismatched`, `install-lost`, `due-unreadable`.** Recommend: revoking commands pass on these four codes, with no durable revoke-owed list.
   - In these states native cannot fire: candidates need a readable due file (`K/SchedRearm.kt:33`) and the claim refuses each code (`K/SchedClaims.kt:337-344`). The refusal protects nothing and stops the user from switching scheduled runs off.
   - `sync` refuses in all four states (`K/SchedDue.kt:174-185`), so the page cannot repair them. Three of them stay unreadable until a restore's `clear`, which empties the entries (`K/SchedDue.kt:241-264`). `install-lost` is defined at `K/SchedFiles.kt:63-70`.
   - Only `due-newer` can become readable again by itself (a newer APK). The boot reconcile then nulls every known id it does not send. The gap is an id deleted while the file was unreadable. Name that as a known limitation; it needs a downgrade and a re-upgrade.
   - A durable list would be a new persisted member for a damaged-store case, which the project rules say not to design recovery for.
   - This amends MC-13707, an orchestrator record. It is error behaviour, so the maintainer decides.

### Question 3: split PR-A

Yes, but along the brief's cut, not the plan's (S1 + S2 + S3 | S4). The plan's cut keeps all the contested machinery with the bulk. The cut by direction of data flow isolates what has converged.

- **PR-A1, "reads and claims" (S1 + S4).** Bridge wrappers, probe and `nativeSyncState`, `nativeClaimPort` with the state-file arm rule, the cancel poll, the owner, boot selection, the lifecycle hub (visible to intake, busy set, rearm on hide), the event kinds, the type changes, the stamp accessor (moved here from S2, because the intake's stamp fence needs it), intake, verdict, `importScheduledPair` and the `commitWait` move.
  - Removed from S1: the write-signal module and the `dbWriteHook.ts` tap, the pending-key listener, the snapshot hook, the hub's hidden flush.
  - Seams it exposes: a no-op registration for the native sync start, the stale ids as an intake result (A1 revokes nothing), `heldScheduledReplies()` and `intakeToTail()`.
  - Dormant twice: the probe answers `dormant`, and no code in A1 writes a due entry.
  - Its findings were closed in rounds 2 and 3 (F1(a), F4, F6, F7, N3). It needs one new test for the arm rule.
- **PR-A2, "writes" (S2 + S3).** The preparer, tripwire and slot window, the native writer chain and revocation, the content reconcile, `runCommands.ts` and `listRuns`, `hasPendingConnectionKey`, the request-rest leaf, the Kotlin vectors test, the flip-readiness guard.
  - Dormant: with the probe not open, no sync other than the probe.
- PR-B is unchanged and must not merge before A2.
- This amends MC-13700, a maintainer ruling. Ask.

### Question 4: directive for revision 4, in order

1. Do not start until the maintainer has ruled on: the residual (Question 1), the softlock (Question 2.2) and the split (Question 3). Record each as an MC entry that names its failure scenario.
2. Write two plans, each about 15 KB and by reference to revision 3 for unchanged text. A1 first; it can go to Gate 1 while A2 is drafted.
3. A1: carry S1 and S4 unchanged except the removals listed in Question 3. Add the arm rule and its test: a state-file-armed id, no native entry, a due slot, and no `recordOutcome` call; the mutant passes the native arm through.
4. A2: carry S2 unchanged except steps 5.3 (no listener) and 11 (no memo key).
5. A2: rewrite S3 to the three items under "What remains". State the single rule "only a revocation nulls" as an invariant and give it a mutant.
6. A2: state the triggers as one list with one owed flag. Give the round-3 N8 tests: the boot sync answers `timeout` once and then Gen with no other trigger, and entries, switch and runner all arrive.
7. A2: keep T27 (the preview writes nothing) as a hard guard. With the save-mark counter as the trigger, a writing preview would re-trigger the reconcile.
8. A2: replace T36 with the epoch test: a delete or switch-off during a reconcile discards that patch, and the rerun does not carry the revoked member.
9. Name the residuals in Risks with their MC ids: stale content at hide, and the pick-to-claim window for a replacement that lands while hidden.
10. Fold round 3's editorials that survive the cuts: E-c (one grace constant in a leaf; parity carried in the vectors), E-d, E-e, E-f (who wires the real preparer; the `runCommands` import cycle), E-g. E-a and E-b fall away with the gate and the dirty flag.
11. Move to PR-B's list: the preview cost measurement, the hide device row, and the decision on a native close of the pick-to-claim window.

## NEXT INVESTIGATION

1. **Does the page's sync land after hide?** Note 9, synthetic data, PR-B: edit a preset URL, leave the app at once, read the native entry after about 10 s.
   - It lands before Kotlin's ON_STOP or within seconds: the residual is narrow in practice; keep the design.
   - It often lands only at the next open: go to the fallback in item 4, or ask for a native hold in PR-B.
2. **Does the preview write to the database, and what does it read?** Trace premise P14 and run T27.
   - No write: the counter trigger is safe.
   - A write: fix the preview path or exclude it before A2 is coded; do not add an ignore list.
3. **Preview cost** for 50 schedules on a Note 9 (PR-B).
   - Acceptable at the timer's cadence: no memo.
   - Not acceptable: add a memo as an optimization that may only skip work and never decides a null.
4. **If the maintainer refuses the residual.** Fallback, not recommended first: a per-id digest of an allow-list of inputs, recorded at each accepted sync and compared at hide, guarded by a read-tracking test. A mismatch nulls that id only. It still needs the arm rule, and its null still costs that id's hidden occurrences until the re-add.
5. **The pick-to-claim window for hidden replacements.** Decide in PR-B, after item 1.
   - Accept as named, or
   - close it natively with a small executor or sync change so that a sync naming an id lets its occurrence be picked again. That is production Kotlin beyond MC-13700's PR-B list, so the maintainer decides.

## DO NOT

- **Do not null an entry because its content may be stale.** A null skips, cancels a run in flight, races the pick like a rewrite, and on the native port lets the runner record `needs-confirmation`.
- **Do not classify database writes to decide a null,** by deny-list or allow-list. A deny-list fails toward null-all (N7); either list needs a trace that no round has verified (P14).
- **Do not edit `dbWriteHook.ts` for this.** It is a dirty-tracking file, and the existing counter is enough.
- **Do not keep the snapshot hook.** Native answers `arm:null` both for "differs" and "absent" (`K/SchedClaims.kt:566-567`), so it cannot identify an unarmed id.
- **Do not pass the native arm through to the runner** on the native port.
- **Do not make native entries self-validating** or add a page-written validity table in PR-A.
- **Do not overload the busy set as a hold.** It defers for 5 minutes at a time, lives in native memory only and would be new machinery of the same kind.
- **Do not add a durable revoke-owed list.** It is a persisted member for a damaged-store case.
- **Do not send revision 4 to Gate 1 with the residual as an orchestrator default.**
- **Do not start a fourth full-plan revision of the 60 KB file.** Two short plans by reference.

## UNCERTAINTY

- **JS after hide.** INFERRED from an in-repo comment (`K/BarColorGate.kt:32-33`), not from wry's source. How long a paused WebView keeps running the page is not verified. Investigation 1 decides it.
- **ProcessLifecycle stop delay.** From library knowledge, the process ON_STOP is dispatched some hundreds of milliseconds after the activity stops, which would give a hide-time page patch a head start over Kotlin's HIDE re-arm. I did not open the resolved dependency source. Do not rely on it; the device row covers it.
- **Preview cost and preview writes.** Not measured, not traced (P14 stays UNVERIFIED).
- **Pending key writes.** I did not trace whether a pending key moves the save-mark counter before the wrap lands. If it does not, the old envelope stays until it lands; that is inside the named residual.
- **Pre-flip arms that Android refuses.** With the arm rule, a state-file-armed schedule that the preparer refuses for good (http, Bedrock, Vertex, plugin) reads as armed, never gets a native entry and records `missed` at each slot. Today these run as stage-1 page runs. Whether such a schedule is disarmed, shown as needing confirmation or left as is at the flip is a product question for the maintainer before PR-B, not before PR-A.
- **Sizes.** I did not re-estimate lines, tests or mutants after the cuts. The designer re-sizes.
- **Not re-verified by me:** the request preview lines, the vault lines, the outbox and intake lines, and `commitWait`. Rounds 1 to 3 verified them; A1 carries them unchanged.

## Evidence

Read in full: the brief, `PLAN.md` revision 3, `SIZING.md`, `Agents/mc/b2b2.md`, g1-r1.md, g1-r2.md, g1-r3.md.
Source opened directly at `bad527082`:
- `K/SchedExecutor.kt` and `K/SchedRearm.kt` (whole); `K/SchedBridge.kt` (whole); `K/SchedDue.kt:1-403`; `K/SchedClaims.kt:300-419`, `:496-595`; `K/SchedPlatform.kt:150-321` and a grep for the lifecycle observer (`:354-360`); `K/SchedFiles.kt:55-140`; `K/BarColorGate.kt:24-41`; `K/MainActivity.kt:570-599`.
- `S/scheduledRun.ts:160-339`, `:620-759`; `S/scheduledRunBoot.ts` (whole); `S/runCommands.ts:150-249` and a grep at `:755`; `src/ts/storage/staticsWriteSignal.ts` (whole); `src/ts/globalApi.svelte.ts:1002-1014`, `:1373-1396`, `:1482-1530`; `src/ts/android/schedHost.ts:133-138`.
Stale or wrong citations found: none in what I opened. Round 3's citations for `K/SchedClaims.kt:394-395`, `:567` and `K/SchedRearm.kt:40`, `:94` are accurate.
Execution: none. No tests, mutants or `pnpm check`.

## Artifacts

`C:\Users\yor42\AppData\Local\Temp\risu-b2b2\ADVISOR.md` (this file). No repository file was written and no other scratch file was created.
