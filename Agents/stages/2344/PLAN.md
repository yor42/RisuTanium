STATUS: PLAN READY

# #2344 plan, revision 5: PR-A1 (reads and claims) and PR-A2 (writes)

## Revision 5 changes
Targeted revision answering Gate 1 round 4 (`g1-r4.md`). Everything else is revision 4 unchanged.
- **S1(a) switch on starts the runner in every probe state:** A2 runCommands table, "switch on" row; A2 acceptance A2-j; A2-T38; mutant M-SWON.
- **S1(b) `abortScheduledRuns(cause, ids?)`:** owner A1-S1 (`S/scheduleClaimRegistry.ts`), in A1's frozen surface; A1-S1 registry bullet; A1-T33; mutants M-ABORT-IDS, M-ABORT-CAUSE. A2's switch-off and Stop rows call it (A2-k, A2-T39, mutant M-LOCALABORT).
- **S1(c) state-file-port rows with a fake `unavailable` probe:** A2-T38 and A2-T39.
- **E1 intake wiring seam:** `registerIntake(start)` in the hub (A1-S1). The dynamic-import line in `scheduledRunBoot.ts` is owned by A1-S4b (A1 ownership table). Production-boot row A1-T34; mutant M-INTAKE-WIRE.
- **E2 runner start:** A2 step 6 calls `void startRunner()` after the reconcile releases its serialization. The boot defers the runner start to A1's own call after the intake, through a boot gate in `startScheduledRunsIfOn` (A1-S1 `scheduledRunBoot.ts` bullet, A1 invariant 8, A1-T34, mutants M-BOOTORDER and M-BOOTGATE). M-START is killed by A2-T28's non-boot (backoff) Gen; M-STARTWAIT is added.
- **E3 dormancy reasoning:** "What A1 ships dormant", last bullet.
- **E4 PR-B leftover 1 widened** to post-flip armed schedules that become non-transiently refused: Open items.
- **E5 A2 pre-change base** = main after A1 merges: A2 required tests (classes) and A2-T25.
- **E6 call shape** `updateScheduleState(decide, stateRefusals(...))`, with `stateRefusals` exported: A1-S1 "Arm authority" point 2.
- **Reference correction:** `Agents/stages/2344/PLAN.md` now holds revision 4 (hash checked). **R3:n** therefore points at `%TEMP%\risu-b2b2\PLAN3.md` only (header below).
- **Dispositions:** Gate 1 round 4 block added; premise 17 added.

Worktree read: `C:\Projects\RisuAI\.claude\worktrees\b2b2` at `bad527082` (untracked only `Agents/mc/b2b2.md`, `Agents/stages/2344/`). `K/` = `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/`; `S/` = `src/ts/process/utility/schedules/`. **R3:n** = line n of revision 3, `%TEMP%\risu-b2b2\PLAN3.md` (SHA-256 DB8D71D8…, checked). `Agents/stages/2344/PLAN.md` now holds revision 4 (SHA-256 1F0284DF…, identical to `PLAN4.keep.md`). "Carried" means the R3 text applies unchanged; only what differs is written here. Binding inputs: ADVISOR.md (the direction), MC-13700..13709 (MC-13709 amends 13700 and 13707). Everything the advisor cut is gone and is not carried by reference: the write-signal module and `dbWriteHook.ts` tap, dirty classes, `contentDirty`, the hide flush, `hideEpoch`, `rerunOnVisible`, the hidden-time gate, the snapshot hook, touch sequences, `onPendingKeysChanged`, the preview memo, the three-strike revoke and `nativeMayHold`. R3 rows that describe them (R3:99, :126-145, :207, :215-232, :244-251, :262-272, :409, :411, T14-T16, T36, T41-T45, T50, T51, their mutants) are void.

## Summary
- Three PRs (MC-13709 3): **A1** = claim port, probe, arm authority, cancel, owner, boot, lifecycle hub, intake, import, stamp accessor. **A2** = preparer, revocation channel, content reconcile, commands, listing. **PR-B** (unchanged) = export warning, F3 backstop, flip. A1 and A2 carry `Refs #2344` and ship dormant.
- New in A1, the **arm authority**: on the native port the snapshot's `arm` comes from the state file, so a state-file-armed id with no native entry is "entry owed" (claim `unarmed`, dropped unrecorded), never `skipped: needs-confirmation`. The same adapter also takes the run's `last` as the newer of the native row and the state-file ledger entry, which closes a spurious `missed` record at the flip that no round named (see A1 "Arm authority", point 3).
- A2 keeps the three channels. **Only a revocation nulls** a native entry (MC-13709 1). Content drift is answered by one serialized reconcile with one `owed` flag, a content-token `rev` and one command epoch.
- Revoking commands pass on `due-newer`, `due-mismatched`, `install-lost`, `due-unreadable` (MC-13709 2). Switch on starts the runner in every probe state; switch off and Stop abort locally through A1's `abortScheduledRuns` (revision 5).
- Size (judgement): A1 ≈ 1,430 prod / 2,050 test; A2 ≈ 1,260 prod / 2,150 test.
- No open product question. Two decisions are leftovers for PR-B (armed schedules Android refuses for good; the pick-to-claim window for hidden replacements).

## Requirements and scope
In scope: MC-13700..13709, MC-13541, MC-13542, MC-13590, MC-13602, MC-13650, MC-13652, MC-13655..13657; G1 F1-F7, G2 N1/N3-N6 (N2 is answered by MC-13709 1, see dispositions), G3 N8 and the surviving editorials E-c..E-g; G4 S1 and E1-E6; the advisor directive (ADVISOR.md:46-139).
Out of scope for both: the export warning and its 8-locale keys, the Kotlin F3 backstop, the flip, screens and copy, device rows, tool park-and-notify (MC-13541). No `.bin`, `.rtb`, locale or production Kotlin change in A1 or A2.
Merge order: A1, then A2, then PR-B. PR-B must not merge before A2: without A2 no producer writes a due entry.

---

# PR-A1: reads and claims

## A1 approach and stages

### A1-S1: bridge, probe, port, arm authority, owner, boot, hub (Sonnet coder 1)
- **schedHost.ts wrappers and probe:** carried R3:63-77 (wrappers, reply mapping, `probeSchedSync`, `nativeSyncState()` with the 2 s/8 s/30 s/2 min/10 min visible-only backoff, typed `probe-unknown`/`probe-gave-up`, subscribers). Add `onNativeSyncState(listener)` as the subscriber export.
- **S/nativeClaimPort.ts (new):** carried R3:79-98 (claim with rev null and the stored `claimKey`, the F7 refusal table, the shared 2 s `claimState` cancel poll, settle through `decide`, reports-only ops, `caps()` = `snapshot([]).caps`) and R3:100 (native converter). R3:99 (snapshot hook) is deleted. A granted native ticket is registered through the registry's `recordGrant` like the state-file port's (`S/scheduleClaimPort.ts:220`), so `abortScheduledRuns` reaches runs on both ports.
- **Arm authority (new, ADVISOR.md:79; brief item 1).** Exact adapter change:
  1. `S/scheduleClaimPort.ts`: the per-item view logic of the state-file snapshot (`:382-395`) moves into an exported pure function `stateFileRunViews(view, items)`, and `snapshot` (`:378-398`) calls it. The private `stateRefusals` (`:74-76`) is exported unchanged. No behaviour change on the state-file port.
  2. `nativeClaimPort.snapshot(items)`:
     - empty `items` → native `snapshot` only (this keeps `startScheduledRunsIfOn`'s `snapshot([])` at `S/scheduledRunBoot.ts:34` free of a state-file read);
     - otherwise, first the state-file step, with this call shape (`S/scheduleState.ts:272-277`, as at `S/scheduleClaimPort.ts:379-397`):
       `updateScheduleState((view) => ({ next: null, result: { ok: true, views: stateFileRunViews(view, items) } }), stateRefusals((reason) => ({ ok: false, reason })))`.
       That step honours the seal like the state-file port (`S/scheduleClaimPort.ts:12-15`). A refusal (`sealed`, `unreadable`, `failed`, `unsupported`) answers `{ok:false, reason}`, so the runner records nothing (`S/scheduledRun.ts:654-656`);
     - then the native `snapshot` (bridge, with the same items and hashes);
     - per id: `arm` = the **state-file** view's `arm`. The native `armAt` is **ignored**: it is non-null only when a due entry with the same hash exists (`K/SchedClaims.kt:566-567`), so it cannot tell "unarmed" from "entry owed". `switchOn` and `caps` come from native.
  3. **`entry` (`last`)** = native newest row, unless the state-file ledger entry has a larger `slotAt`, in which case that entry is used. If either side is `'opaque'`, the result is `'opaque'`, which matches A2's `ledger-unreadable` refusal.
     - Why: after the flip the runner reads `last` from the snapshot (`S/scheduledRun.ts:667-671`). Native has no row for a slot the page ran on the state file before the flip. `dueSlot` would return that slot as due, the native claim answers `unarmed` (the slot is not listed, `K/SchedClaims.kt:348`) until grace ends, and then `handleDue` records `missed` (`S/scheduledRun.ts:276-278`) for an occurrence that ran.
  - **Consequences, verified in source:**
    - An owed id reaches `handleDue` with `armed = true` (`:685`), passes `staticReason` (`:231-233`), and the native claim answers `unarmed` (`K/SchedClaims.kt:346-348`). The `default` branch returns with no record (`:318-319`). The slot stays due until the entry lands, or until `now > slotAt + grace`, when `missed` is recorded (`:276-278`).
    - A state-file-unarmed id records `skipped: needs-confirmation` natively, exactly as the state file says. This needs only the switch on (`K/SchedClaims.kt:506-542`), and the row then floors that slot natively, so a stale native entry for it cannot fire that slot.
    - `floorAt` uses the state-file `arm.at` (`:671`).
- **Type changes:** carried R3:102-104 (`ScheduleAbortCause`, `NoteAttemptResult` cancelled).
- **Grace leaf (E-c):** new `S/scheduleGrace.ts` exports `SCHEDULE_GRACE_MS = 15 * 60 * 1000`.
  - `S/scheduledRun.ts:56` becomes a re-export, so the test import stays valid.
  - `S/scheduleClaimPort.ts:67` `DEFAULT_GRACE_MS` imports it.
  - A2's preparer imports the leaf, never the runner.
  - Parity with `SCHED_GRACE_MS` (`K/SchedClaims.kt:28`) is carried in A2's generated vectors (A2-T19).
- **S/scheduledRun.ts:** carried R3:107-110 (cause precedence, `cancelled` → `stopped` or `interrupted`). The request-rest leaf moves to A2. This stage owns every A1 edit of scheduledRun.ts.
- **S/scheduleClaimRegistry.ts:** carried R3:113-116, plus (revision 5, G4 S1(b)):
  - new export **`abortScheduledRuns(cause: ScheduleAbortCause, ids?: readonly string[])`**. It calls `abort?.(cause)` once for every in-flight run, or only for those whose ticket id is in `ids`. It is synchronous, and a throwing callback is logged and does not stop the others (as `:55-63` today);
  - the in-flight record (`:23`, `:31-37`) also keeps the ticket's `id`, so the id filter does not depend on `granted`, which `dropGranted` may clear first;
  - `abortScheduledRunsForRestore()` stays as `abortScheduledRuns('restore')`. Its callers (`S/scheduleRestoreClear.ts:33`, two tests) and the registry's pinned imports (`scheduleModuleGraph.test.ts:46-47`) are unchanged.
- **S/scheduledRunBoot.ts:** carried R3:118-124, with these changes:
  - **open:** owner → `registerPageInstance` → nativeClaimPort → stranded listener → resolveAbandoned → `await nativeSyncStart('boot')` → `await runIntake('boot')` (the hub's seam, below; the intake's first pass, whatever it answers) → set `bootReady` → `startScheduledRunsIfOn()`.
    - `nativeSyncStart` is a registration seam: `registerNativeSync(start)`. A1's default is a resolved no-op, and A2 registers the boot reconcile.
    - The runner never starts before both promises settle, whatever they answer (A2 makes the first settle on the boot reconcile's first answer).
    - **Boot gate (E2).** `startScheduledRunsIfOn` (`:30-51`) also answers false while the module flag `bootReady` is unset. The boot sets it just before its own call, on every path that reaches that call (open, dormant, unavailable, and an `unknown` boot a later re-probe continues). `resetScheduledRunBootForTests` clears it. So a start requested during the boot (A2's boot Gen, or a switch-on command) answers false, and the boot's own call, which reads the switch again, makes the start. Before A2 the boot is the only caller (`:66`), so the pre-flip path is unchanged.
    - The intake import line in this branch is owned by A1-S4b (below).
  - New export `activeClaimPort(): {kind: 'native' | 'state-file', port} | null` for A2's listing.
- **S/scheduleHostLifecycle.ts (new hub, imports nothing from A2 or from the intake):**
  - subscriptions `onHostVisible(fn)` and `onHostHidden(fn)` (multi-subscriber, each guarded by try/catch);
  - **intake seam (E1):** `registerIntake(start: (trigger: 'boot' | 'visible') => Promise<void>)` and `runIntake(trigger)`. With nothing registered, `runIntake` resolves at once. A rejection is logged and counts as settled;
  - **visible:** subscribers, then `runIntake('visible')`;
  - **hidden:** subscribers (not awaited), then `rearmNow()`;
  - busy set: `setBusyConversations` from `onUtilityRunStarted` (new) and `onUtilityRunEnded` (`utilityRuns.svelte.ts`, R3:130);
  - active only when the probe is open.
  - There is no flush, no hook and no pending-key listener.
- **S/scheduleRunEvents.ts:** adds `intake-held`, `probe-unknown`, `probe-gave-up` (typed, no copy; MC-13709 4).
- **Kotlin test (new):** `app/src/test/.../SchedSyncProbeTest.kt`, carrying R3:332 and R3:338:
  - the state is built through `schedStateWith` with a registered sender;
  - probe → `bad-patch` and no file written;
  - closed → `dormant`.

### A1-S4a (parallel with S1; disjoint files; Sonnet coder 2)
- **Stamp accessor (F6, E3):** carried R3:209-212 (`store2/baselineStamp.ts` holder, `{known:false}` start; `store2/bootDispatch.ts` `openStored` records it). It moves here from S2 because the intake's stamp fence needs it (ADVISOR.md:117).
- **`importScheduledPair`** in `conversations/conversationStore.ts`: carried R3:326 (one copy-on-write assignment, `exists` on either turn id, user turn carries `sched:{id, slot}` and `at`).
- **`storage/commitWait.ts` move:** carried R3:327. **Change:** `scheduledRun.ts` keeps importing through the `pluginImport/commitWait.ts` shim in A1, so S4a never edits S1's file. Only the intake imports the new module.
- **S/scheduleVerdict.ts (pure):** carried R3:301 over `attempt-verdict-vectors.json`.

### A1-S4b: intake (after S1 and S4a; Sonnet coder 1 or 2)
- **S/scheduleIntake.ts:** carried R3:299-323 in full (grouping by `(id, slot, slotAt)`, deferred/held/success/no-success/record-less, E4, E5, E8, the synchronous stretch, `saveAndWait` covered, consume order, ack last). Its entry is `startScheduleIntake(trigger)`, which settles when that pass ends. Two changes:
  - step 7 (stale ids) does not revoke. A1 reports them to `onStaleScheduleIds(fn)` (registration; no subscriber in A1). Stale ids recur on every pass until A2 revokes them, because their rows and records stay.
  - step 8 calls `onIntakeSettled(fn)` subscribers (none in A1).
- **Wiring line (E1):** in `S/scheduledRunBoot.ts`'s open branch, before `nativeSyncStart('boot')`, one statement dynamically imports `./scheduleIntake` and passes `startScheduleIntake` to the hub's `registerIntake`. It is a dynamic import, so the boot module's static graph is unchanged (A1-T32), and it exists only on the open path (A1 invariant 1).
- Exposed for PR-B: `heldScheduledReplies()` and `intakeToTail()`.

### A1 ownership and order
| Stage | Files |
|---|---|
| S1 | `src/ts/android/schedHost.ts`; `S/nativeClaimPort.ts`; `S/scheduleClaimPort.ts`; `S/scheduleGrace.ts`; `S/scheduleLedger.ts`; `S/scheduleClaimRegistry.ts`; `S/scheduledRun.ts`; `S/scheduledRunBoot.ts` (all but the intake line); `S/scheduleHostLifecycle.ts`; `src/ts/process/utility/utilityRuns.svelte.ts`; `S/scheduleRunEvents.ts`; `SchedSyncProbeTest.kt` |
| S4a | `store2/baselineStamp.ts`; `store2/bootDispatch.ts`; `conversations/conversationStore.ts`; `src/ts/storage/commitWait.ts` (new); `pluginImport/commitWait.ts` (shim); `S/scheduleVerdict.ts` |
| S4b | `S/scheduleIntake.ts`; `S/scheduledRunBoot.ts` (the intake import-and-register line only) |

Order: S1 ∥ S4a, then S4b. Estimates (judgement): S1 ≈ 830/1,250; S4a ≈ 230/350; S4b ≈ 370/450.

### What A1 exposes to A2 (frozen surface)
- `probeSchedSync`, `nativeSyncState`, `onNativeSyncState`.
- The bridge wrappers. `syncScheduledRuns` already exists (`schedHost.ts:107`); A2's `nativeWrite` becomes its only production caller.
- `createNativeClaimPort` and its `snapshot` (the state-file arm rule), `activeClaimPort()`, `registerNativeSync`, `startScheduledRunsIfOn` (with the boot gate).
- `abortScheduledRuns(cause, ids?)` (`S/scheduleClaimRegistry.ts`).
- `onHostVisible`, `onHostHidden`, `onIntakeSettled`, `onStaleScheduleIds`.
- `bootBaselineStamp()`, `SCHEDULE_GRACE_MS` (leaf), `stateFileRunViews`, `stateRefusals`, `saveAndWait`.

### What A1 ships dormant
- **Dormant twice:**
  - before the flip, the probe answers `dormant` (`K/SchedBridge.kt:107-108`), so Android runs today's state-file path;
  - A1 contains no code that writes a due entry. Its only sync is the probe, which writes nothing (`K/SchedDue.kt:169-171`, before the lock at `:174`).
- If the probe were open with A1 alone, no runner would start: nothing in A1 writes the native switch, a fresh due doc is off, so the native `snapshot([])` says off and `startScheduledRunsIfOn` answers false (`S/scheduledRunBoot.ts:34-36`). No claim, no record and no `missed` follow.

## A1 invariants and compatibility
1. **Dormancy.** While the probe is not open: no sync other than the probe, no native claim, no hub, no intake. `dormant` and `unavailable` run exactly today's path (R3:396, with A2 terms removed).
2. **Intended pre-flip changes** (fixes or fail-closed): owner reset after a rejection; cause precedence (restore wins); a probe answering `unknown` means no scheduled runner for that page life and re-probes (MC-13708). Reminders are untouched.
3. **Arm authority.** On the native port a view's `arm` is the state-file arm, never native's. Its `last` is the newer of native and state-file `slotAt`, and `'opaque'` if either side is opaque. A sealed or unreadable state file refuses the snapshot.
4. **Port selection.** `unknown` never selects a port (N3).
5. **Ack rules (F4), stamp fail-closed (F6), claim mapping (F7):** carried R3:414.
6. **Dirty tracking.** `importScheduledPair` is one assignment. No file under `src/ts/storage/` other than the new `commitWait.ts` and the shim is edited. `dbWriteHook.ts` is untouched.
7. **Compatibility.** `.bin`, `.rtb`, the state file format and the native formats are unchanged (R3:416-421). MC-350: nothing persists differently before the flip.
8. **Boot order (E2).** On the open path the runner's first start comes from the boot's own call, after the boot sync's first answer and the intake's first pass have settled. Any earlier `startScheduledRunsIfOn` answers false.

## A1 acceptance scenarios
- **A1-a:** Probe dormant → state-file port and no other sync. Open → native port. Unavailable → state-file port. Unknown → no port, and a later open re-probe boots native (R3:425).
- **A1-b:** An owner retry succeeds after a failure. The contract suite passes over both ports.
- **A1-c:** A native cancel gives `stopped`. A restore followed by a cancel stays `interrupted`. A stranded or timed-out claim is converted (R3:427-429).
- **A1-d (arm authority):**
  - a state-file-armed id with no native entry and a due slot inside grace: no `recordOutcome`, no report, the claim answered `unarmed`;
  - past grace: `missed` is recorded, never `needs-confirmation`;
  - a state-file-unarmed id with a stale native entry is recorded `skipped: needs-confirmation`;
  - a sealed state file: the snapshot is refused and nothing is recorded.
- **A1-e (flip ledger):** state-file ledger `slotAt = T`, no native row, `now = T + 20 min`: no `missed` record for T.
- **A1-f:** The hub pushes the busy set, re-arms on hide, runs intake on visible, and stays inactive unless the probe is open.
- **A1-g:** The intake paths, carried R3:445-446: ack paths; held, deferred and unreadable never acked; crash convergence; `exists` without double usage; an uncovered save, seal, restore or root swap blocks consume; the stamp fence. Stale ids are reported to the subscriber.
- **A1-h (boot wiring, E1/E2):** production `scheduledRunsAtBoot` with the probe open loads the intake and reaches its first `listOutcomes` call. While that first pass is held, a `startScheduledRunsIfOn()` call answers false and no runner exists. After it settles, the boot's own call starts the runner (native switch on in the fixture).
- **A1-i (local abort, S1(b)):** `abortScheduledRuns('cancelled', [A])` reaches only A's run, with `'cancelled'`; with no ids it reaches every run; the restore wrapper still passes `'restore'`.

## A1 required tests
Classes:
- **R:** fails by assertion on `bad527082`. DESIGNED, NOT DEMONSTRATED until the coder shows the red run.
- **N+M:** a new-behaviour test, shown red against the named mutant or a stub with pre-change behaviour (never an import error).
- **G:** a guard that may pass before and after.

Fixtures follow MC-329 (R3:456-460): bridge replies come from the `K/SchedBridge.kt` encoders' shapes, outbox records from the Kotlin test resources, state-file contents written through `writeScheduleArm` and `updateScheduleState`. DB marks are not used in A1.

| id | scenario | class | pre-fix base / red against | fixture |
|---|---|---|---|---|
| A1-T1 | owner retry (R3 T1) | R | bad527082: the second `pageScheduleOwner()` rejects with the first error | throwing-then-ok source |
| A1-T2 | contract suite both ports (T2) | G state-file; N+M native | port answering `failed` | bridge fake, K shapes |
| A1-T3 | claimKey carried (T3) | N+M | derived key | fake `"$id\|$slot\|$at"` |
| A1-T4 | F7 maps (T4) | N+M | identity map | K code table |
| A1-T5 | cancel poll (T5) | N+M | poll never aborts | claimState fake |
| A1-T6 | noteAttempt cancelled (T6) | R | bad527082 runner gives `interrupted` for a fake port's `cancelled` | refusal fake |
| A1-T7 | restore then cancel (T7) | N+M | `ctx.cause = cause` | registry abort then poll |
| A1-T8 | converter (T8) | R if base has an injection point, else relabeled N+M by the coder (stated in the PR) | base makes no bridge settle | converter spy |
| A1-T9 | selection (T9) | open and unknown rows R (bad527082 always uses the state-file port); dormant and unavailable rows G | – | scripted `ask`: dormant, bad-patch, other, timeout, none; sent text `'probe'` |
| A1-T10 | probe premise (Kotlin) | G | – | SchedSyncProbeTest |
| A1-T11 | resolveAbandoned never acks (T11) | G | – | ack spy |
| A1-T12 | N3 backoff (T12) | N+M | no re-probe | unknown×2 then bad-patch; 6×unknown → no runner, one `probe-gave-up` |
| A1-T13 | N3 post-flip (T13) | R (bad527082 claims on the state file) | – | native entries present, probe timeout: zero claims |
| A1-T14 | dormancy end to end (T17) | G | – | dormant probe: only the probe sync, no hub, no intake, no native op |
| A1-T15 | arm authority (A1-d) | N+M | M-ARM, M-ARM-SEAL | state file via `writeScheduleArm(makeArm)`; native snapshot fake with `armAt:null` and no row; runner with fake clock at slot+3 min and at slot+16 min; second fixture with no state arm and a native `armAt`; sealed via the restore-clear seal |
| A1-T16 | flip ledger merge (A1-e) | N+M | M-LEDGER | state ledger entry written by the state-file port's settle at T; native no row |
| A1-T17 | hub (A1-f) | N+M | rearm removed; busy not pushed | `hostPost` spy, `visibilitychange` events |
| A1-T18 | stamp (T31) | N+M | unknown as null; holder starts known-null | tauri seed; null seed; no `openStored` |
| A1-T19 | idempotent import (T52, E-e) | N+M | import without `exists`; usage on `exists` | conversation fixture |
| A1-T20 | settle gate (T53) | N+M | consume without terminal row; ack before consume; claim-key match | outbox-v1 records |
| A1-T21 | save gate (T54) | N+M | ignores `saveAndWait` | not covered |
| A1-T22 | seal, restore, root (T55) | N+M | no re-check | seal toggled between reads |
| A1-T23 | held never acked, E8 (T56) | N+M | ack all | held rows; non-DB id |
| A1-T24 | no-success (T57) | N+M | ack removed | failure-only records |
| A1-T25 | record-less and crash (T58, T59) | N+M | ack removed; success-only stub | terminal row with no records; interrupted pass |
| A1-T26 | stamp fence (T60) | N+M | raw compare | unknown; mismatch; equal null |
| A1-T27 | turn shape (T61, A1 half) | N+M | no `sched` | import |
| A1-T28 | Gemini and usage (T62) | N+M usage; G signatures | no meter | Gemini stream with signature |
| A1-T29 | stale ids reported (T63, A1 half) | N+M | stale source ignored | outcome row for a gone id → subscriber gets it |
| A1-T30 | unreadable record (T64) | N+M | acked anyway | Kotlin UNREADABLE listing |
| A1-T31 | verdict vectors, shim, readRule (T65-T67) | G | – | existing resources and suites |
| A1-T32 | static graph (T69) | G | – | bootstrap and scheduleModuleGraph tests |
| A1-T33 | local abort export (A1-i) | N+M | M-ABORT-IDS; M-ABORT-CAUSE | two live tickets A and B through `recordGrant` (as `scheduleClaimRelease.test.ts`'s `live(abort)`); A's ticket dropped from `granted` first; B's callback throws once |
| A1-T34 | production boot reaches the intake, boot order (A1-h; sibling of A1-T14) | N+M | M-INTAKE-WIRE; M-BOOTORDER; M-BOOTGATE | real `scheduledRunsAtBoot`; scripted `ask`: probe `bad-patch`, `registerPageInstance` true, native snapshot with switch on (K shapes); `listOutcomes` held by the fake; `./scheduledRun` mocked as in `scheduledRunBoot.test.ts`; a `startScheduledRunsIfOn()` call made while held |

## A1 mutants to kill
| Mutant | Rule broken | Must fail |
|---|---|---|
| M-ARM | native snapshot's `armAt` passed through as `arm` | A1-T15 (in-grace row records `needs-confirmation`) |
| M-ARM-SEAL | state-file read failure answered with empty arms | A1-T15 sealed row |
| M-LEDGER | `entry` from native only | A1-T16 |
| M-OWNER | owner keeps the rejection | A1-T1 |
| M-KEY | derived claimKey | A1-T3 |
| M-MAP1 / M-MAP2 | claim `not-owned` → `failed`; `claims-unreadable` → `failed` | A1-T4 / A1-T2 |
| M-POLL | poll never aborts | A1-T5 |
| M-CANC | `cancelled` → interrupted | A1-T6 |
| M-CAUSE | `ctx.cause = cause` | A1-T7 |
| M-CONV | converter skips settle | A1-T8 |
| M-PROBE1 / M-PROBE2 | open on any non-dormant code; select by channel presence | A1-T9 |
| M-N3a / M-N3b | unknown selects the state-file port; no re-probe | A1-T9, A1-T13 / A1-T12 |
| M-DORM | hub or intake started on dormant | A1-T14 |
| M-ACK0 | resolveAbandoned acks | A1-T11 |
| M-SETTLE | settle on a null decide | A1-T2 |
| M-HUB | `rearmNow` removed from hide | A1-T17 |
| M-STAMP | unknown stamp treated as null | A1-T18, A1-T26 |
| M31, M44 | import without `exists`; usage on `exists` | A1-T19 |
| M32, M38, M42 | consume without terminal row; ack before consume; match by claim key | A1-T20 |
| M33-M37, M40, M41, M45 | carried R3:597-609 | A1-T21..T30 as mapped there |
| M-ABORT-IDS | `ids` ignored (every run aborted), or the filter reads `granted` | A1-T33 |
| M-ABORT-CAUSE | cause hard-coded `'restore'` | A1-T33 |
| M-INTAKE-WIRE | the S4b import-and-register line removed | A1-T34 (no `listOutcomes` call) |
| M-BOOTORDER | `startScheduledRunsIfOn` called before `runIntake('boot')` settles | A1-T34 |
| M-BOOTGATE | `bootReady` check removed | A1-T34 (the call made while held starts a runner) |

## A1 critical contracts for Gate 2 (opus-reviewer)
- **C-A1-1, arm authority (claim port).** Failure: an owed id burns its occurrence as `skipped: needs-confirmation`, or an unarmed id runs. Tests A1-T15 and A1-T16.
- **C-A1-2, settle-gated consume and ack.** Failure: a paid reply is lost, or claims-v1 grows without bound, or the intake is never loaded in production. Tests A1-T19..T30, A1-T34.
- **C-A1-3, import and dirty tracking.** Failure: duplicate or unsaved turns. Tests A1-T19 and A1-T21.
- **C-A1-4, stamp.** Failure: a stale reply is imported into replaced data. Tests A1-T18 and A1-T26.
- **C-A1-5, probe and port selection.** Failure: pre-flip runs stop, or a double run happens under `unknown`, or a visible run appends before a hidden reply of an earlier slot is imported. Tests A1-T9, T12, T13, T14, T34.
- **C-A1-6, claim mapping and cancel.** Failure: a run continues after a native cancel or a local abort, or the restore cause is lost. Tests A1-T2..T8, A1-T33.

---

# PR-A2: writes

## A2 approach and stages

### A2-S2: preparer (Sonnet coder 1; parallel with S3)
- **`prepareDueEntry`** in `S/schedulePrepare.ts`: carried R3:155-206 (steps 1-10). Changes:
  - **Transient set:** `key-unavailable`, `key-changed` and **`key-pending`**.
    - R3:174 made `key-pending` a refusal. Under "only a revocation nulls" a pending key is a key change in flight, which MC-13709 1 names as part of the residual. It must not cost occurrences.
    - The old entry stays until the wrap lands. The wrap's DB write moves the save-mark counter (UNCERTAIN, ADVISOR.md:175); the owed backoff covers it either way.
  - **Step 5.3** uses `hasPendingConnectionKey(conn)`, a read-only wrapper over the private `hasPendingKey` (`keyVaultStore.svelte.ts:135`). There is no listener (ADVISOR.md:131).
  - **Step 11 (memo) is deleted.** The return is `{ok:true, entry, token} | {ok:false, reason, transient?:true}`.
  - **Step 5.5 (N4(a)):** the vault read is `connectionKey` (readable-first, `keyVaultStore.svelte.ts:274-310`). It does not bump for an envelope already readable: `bump` runs only inside a fresh `unwrapEnvelope` (`:237-241`). The TOCTOU re-check is carried.
  - **Step 7 (N1):** the slot window is carried. `SCHEDULE_GRACE_MS` comes from `S/scheduleGrace.ts`. The native `lastSlotAt` is read from A1's `nativeClaimPort.snapshot`, whose `entry` is already the merged ledger.
  - **Every other refusal is non-transient:** format, vertex, bedrock, http, secret-ref, key-not-wrapped, key-reentry, multi-line-key, key-mismatch, needs-plugin, needs-tools, header-control, placement, tripwire, too-large, unarmed, paused, conversation, stamp-unknown, ledger-unreadable, no-slots, prepare-threw.
- `S/scheduleTripwire.ts`: carried R3:186.
- `S/scheduleDue.ts`: `slotsWithin`, carried R3:191.
- **`S/scheduledRequestRest.ts` (new leaf):**
  - carried R3:111: the rest object, the `PrepareDueEntry` signature and the `PrepareRefusal` union with a `transient` classifier;
  - `scheduledRun.ts` changes only its rest import, which is A2's only edit of that file.
- **Vectors:** a TS generator writes `due-entry-vectors.json` and `header-control-vectors.json` under `app/src/test/resources/sched/`, from `prepareDueEntry`. The due vector file carries `graceMs` (E-c).
- **`SchedDueVectorsTest.kt`:** carried R3:330-341, rows 1-2 and 4-6. Row 3 (probe) moved to A1. New row 7 asserts `SCHED_GRACE_MS == vectors.graceMs`.

### A2-S3: revocation, reconcile, commands (Sonnet coder 2; parallel with S2, uses a fake `PrepareDueEntry`)

**S/scheduleRevoke.ts** (imports only `schedHost`, A1's `nativeSyncState`, and events):
- **Writer chain.** `nativeWrite(patch)` is the only production caller of `syncScheduledRuns`, through one FIFO promise chain (the host is FIFO too, `K/SchedBridge.kt:77-97`). The restore clear stays the documented exception.
- **`lastSent`** holds the per-id content token, plus the switch and caps last accepted. Its keys are the ids native may hold.
  - **Boot state `unknown`:** at the boot reconcile every DB run id and every stale id is seeded with the sentinel `UNKNOWN`, which no token equals.
  - A content Gen sets the tokens. A passing revoke deletes its ids.
- **`revoke({nulls?, switchOn?:false, caps?, cancel?}, cause)`:**
  - gated per probe state, carried from the R3:55-60 table;
  - answers `pass | refused(code)`;
  - **pass** = Gen, or one of `due-newer`, `due-mismatched`, `install-lost`, `due-unreadable` (MC-13709 2; native fires nothing in them: `K/SchedRearm.kt:33`, `K/SchedClaims.kt:337-344`; `sync` refuses all four before writing, `K/SchedDue.kt:176-185`);
  - under `unknown`, `dormant` also passes (MC-13707);
  - anything else refuses;
  - on pass, the nulled ids leave `lastSent` and the switch or caps record is updated.
  - It never prepares or reads another id (N6).
- **Callers** (the only code that may null): commands, the arm sweep, non-transient preparer refusals (`invalid-entry` included), and stale ids from A1's `onStaleScheduleIds`.
- **Command epoch.**
  - `beginCommand()` bumps `epoch` and increments `open`.
  - Its `end()` (in `finally`) bumps `epoch` again, decrements `open` and requests `reconcileContent('command')`.
  - The bump at the end closes the race in which a discarded reconcile's re-run reads the state file between a command's native revoke and its state write.
- `registerReconcile(fn)` lets runCommands request a reconcile without importing the reconcile module (E-f).

**S/scheduleReconcile.ts:** `reconcileContent(trigger)`, with injected deps `{prepare, marks, startRunner, now, timers}`.
- **Gate.**
  - It runs only when the probe is open, `scheduleStateSealed()` is false and `restoreInProgress()` is false.
  - Visibility is not required: the hide trigger runs it.
  - It is serialized, with a re-run flag. A caller gets the result of a run that started after its call (E6).
- **Steps.**
  1. Record `startEpoch` and `startMarks = marks()`.
  2. Read the DB run items, `readRunState(ids)` (switch, caps, arms, ledger) and the native snapshot through the port. A failed read is a non-Gen answer.
  3. **Arm sweep (revocations; no preview before it).** One `revoke`, with:
     - nulls for every id in `lastSent` that is no longer a DB run id, is not armed per the state file (`runArmHashOf` + `isArmed`), is paused, or whose conversation is gone, read-only or in a workspace;
     - `switchOn:false` when the state file says off and `lastSent.switch` is not off.

     A refusal sets `owed` and the run goes on.
  4. **Previews.** `prepare` for each armed, unpaused DB run id.
     - Non-transient refusal → collected, then one `revoke({nulls})` before the content patch (F3), and one `prepare-refused` per id and token.
     - Transient → omitted; native keeps what it has; `omitted = true`.
  5. **Build.** This is synchronous: no await between the check and the enqueue.
     - If `epoch !== startEpoch` or `open > 0`: discard, set `owed`, set the re-run flag (rerun after the command's `end()`), and return.
     - Otherwise the patch holds:
       - every prepared entry whose token differs from `lastSent[id]` (`prepAt` is kept for an equal token, N5);
       - `switch:{on:true}` when the state file says on and `lastSent.switch` differs;
       - `caps` when they differ.
     - **The content patch never carries a null.**
     - An empty patch sends nothing.
  6. **Answer.**
     - **Gen**, or an empty patch:
       - update `lastSent`;
       - `owed = omitted || sweepRefused`;
       - after a Gen, the run is marked to start the runner. **`void startRunner()`** (`startScheduledRunsIfOn`) is called once the run has released the reconcile's serialization, and is never awaited by the reconcile: its first call awaits the runner's first pass (`S/scheduledRunBoot.ts:44-50`), which can include whole scheduled runs (`S/scheduledRun.ts:685-688`, `:713-746`). It is idempotent (`S/scheduledRunBoot.ts:30-51`), so this closes N8(b).
       - **Boot (E2):** the boot trigger's Gen makes the same call, which A1's boot gate answers false. The boot therefore defers the runner start to A1's own call after the intake's first pass (A1 invariant 8). Every later Gen (backoff, visible, command, intake-settled, timers, hide) starts or triggers the runner.
     - **`invalid-entry` with an id:**
       - record `invalidTokens[id] = token`;
       - `revoke` that id (Kotlin refused this content, a non-transient refusal);
       - rebuild once without it, bounded by the number of entries;
       - the id is not re-sent until its token changes.
     - **Anything else** (`timeout`, `io`, `lost`, `other`, `too-large`, `due-*`, `install-lost`): `owed = true`, `sync-refused`, schedule the backoff (N8(a)). `too-large` is reachable only past the per-entry pre-bound (R3:206).
  - **Backoff while `owed`:** 30 s, 2 min, then 10 min. After that, owed waits for the next trigger.
- **Triggers** (one list, one `owed` flag; installed by `startNativeSync`, probe open only):

  | Trigger | Runs when |
  |---|---|
  | boot | always; A1's boot awaits its first answer, then the intake's first pass, before its own runner start |
  | visible | always |
  | command `end()` | always |
  | intake-settled (A1 `onIntakeSettled`) | always |
  | local-day rollover | a visible timer at the next local midnight, re-checked on visible |
  | save-mark timer | visible only, 5 s tick: `getSaveMarkCount()` moved since `startMarks` of the last run and unchanged for one tick, or moved and 30 s since the first move (`globalApi.svelte.ts:1007-1010`, `:1381`) |
  | hide | `owed`, or the counter moved since the last `startMarks` |
  | backoff | `owed` |

- **Owed events (MC-13709 1).** At hide, when `owed` is set or the counter moved, emit `sync-owed-at-hide {cause: 'owed' | 'changed'}` once per hide. The next run that ends with `owed = false` after such an event emits `sync-owed-cleared`.
- **Loop bound.**
  - The reconcile writes no DB data: `readRunState`'s patch is null (`runCommands.ts:236-268`), the snapshot is read-only, and the preview makes no DB write (A2-T10, hard guard).
  - So a reconcile cannot move the counter that triggers it.
  - An intake import moves the counter once and causes at most one more run, whose identical tokens send nothing.

**S/scheduleNativeSync.ts (new; the wiring owner, E-f).** Coded after S2 and S3 merge in the branch.
- It imports the real `prepareDueEntry`, `reconcileContent`, `revoke`, `getSaveMarkCount` (a dynamic import of `globalApi.svelte`, so the static graph is unchanged, A2-T37) and `startScheduledRunsIfOn`.
- It registers `registerNativeSync`, `onHostVisible`, `onHostHidden`, `onIntakeSettled` and `onStaleScheduleIds` (→ `revoke({nulls})`).
- **Import graph:**
  - `schedulePrepare` → `runCommands` → `scheduleRevoke`;
  - `scheduleReconcile` → `scheduleRevoke`, with the preparer injected;
  - `scheduleNativeSync` → all of them;
  - nothing imports `scheduleNativeSync` except `scheduledRunBoot` through a dynamic import at the open boot.
  - No cycle.

**S/runCommands.ts** (REOPENED `:31`, `:440-603`, `:634-678`, `:723-770`):
- Every command runs inside `beginCommand()`/`end()`.
- "Must pass" = `revoke` answers pass. Otherwise `'native-refused'`, with the DB and the state file unchanged.
- It imports A1's frozen `startScheduledRunsIfOn` and `activeClaimPort` (`S/scheduledRunBoot.ts`) and `abortScheduledRuns` (`S/scheduleClaimRegistry.ts`, whose value imports stay `./scheduleLedger` and `./scheduleState`). No A1 file is edited in A2-S3.

| Command | Order |
|---|---|
| edit | `revoke({nulls:[id]})` must pass → arm and item writes (unchanged) |
| pause (`setRunPaused` becomes async) | `revoke({nulls:[id]})` must pass → DB write |
| delete | `revoke({nulls:[id]})` must pass → `deleteSchedule` → best-effort arm drop |
| resume, create | DB writes |
| switch off | `revoke({switchOn:false})` must pass → new `setScheduleSwitch(false)` → `abortScheduledRuns('cancelled')` (A1 export; every run in flight) |
| switch on | `setScheduleSwitch(true)` → on a written state, `void startScheduledRunsIfOn()` in every probe state (S1(a)). On the state-file port (`unavailable`, `dormant`) this starts the runner or triggers a pass. With the probe open the native switch is still off, so it answers false and the reconcile from `end()` sends the switch; its Gen starts the runner. Under `unknown` there is no port and it answers false. Not awaited, for the reason in step 6 |
| caps save/reset | validate → `revoke({caps})` must pass → state write |
| cancel / Stop | `revoke({cancel:ids})` must pass → `abortScheduledRuns('cancelled', ids)` (A1 export). On the state-file port `revoke` passes with no call, so this local abort is what stops the run |

- The header comment (`:31`) changes, because a switch writer now exists.
- **`listRuns`:**
  - when `activeClaimPort()` is native, `switchOn`, `caps` and each view's `entry` come from that port's snapshot;
  - `armAt` stays the state-file read at `:739`. That port's `arm` is also the state-file arm (A1), so `:755` cannot list an owed id as `needs-confirmation`;
  - `capNotes`, `capsShape` and `dayUnreadable` stay from `readRunState`.

**S/scheduleRunEvents.ts:** adds `prepare-refused {id, reason}`, `sync-refused {code, id?, channel}`, `sync-owed-at-hide {cause}`, `sync-owed-cleared`.

### A2 ownership and order
| Stage | Files |
|---|---|
| S2 | `S/schedulePrepare.ts`; `S/scheduleTripwire.ts`; `S/scheduleDue.ts`; `S/scheduledRequestRest.ts`; `S/scheduledRun.ts` (rest import only); `src/ts/connections/keyVaultStore.svelte.ts` (`hasPendingConnectionKey` only); the vectors generator; `SchedDueVectorsTest.kt` and `test/resources/sched/*.json` |
| S3 | `S/scheduleRevoke.ts`; `S/scheduleReconcile.ts`; `S/runCommands.ts`; `S/scheduleRunEvents.ts` |
| S3w (after both) | `S/scheduleNativeSync.ts`; `S/scheduledRunBoot.ts` (one dynamic-import line) |

Estimates (judgement): S2 ≈ 640/1,050; S3 ≈ 540/950; S3w ≈ 80/150.

### What A2 ships dormant
With the probe not open, A2 sends no sync other than the probe and prepares nothing. Revocations answer pass without a call (`dormant`/`unavailable`), so the commands run on the state-file port: switch on starts the runner, switch off and Stop abort locally. `unknown` revokes send and pass on Gen, dormant or the four codes. The flip (PR-B) changes no TS production code (A2-T36).

## A2 invariants and compatibility
1. **Only a revocation nulls.** A native entry is removed only by `revoke`, whose callers are commands, the arm sweep, non-transient refusals (including Kotlin's `invalid-entry`) and stale intake ids. A content patch never carries a null. A transient refusal, a failed sync, an epoch discard and a hide never null anything (MC-13709 1; ADVISOR.md:50).
2. **Revocation first and independent (N6).** A revocation carries only its own members, reaches native before the DB or state write, and its outcome depends on no preview or other id.
3. **Softlock rule (MC-13709 2).** The four codes pass. Every other non-Gen answer refuses the command.
4. **No resurrection.** A content patch built while the epoch moved or a command was open is discarded.
5. **Content addressing (N5).** `rev` is the SHA-256 of the canonical entry without `rev` and `prepAt`. An unchanged round sends nothing.
6. **Slot window (N1):** carried R3:410.
7. **Convergence (N8).** Every non-Gen answer, transient omission, refused sweep and discard sets `owed` and schedules the backoff. A Gen with nothing omitted clears it. Every Gen calls `void startScheduledRunsIfOn()` after the reconcile releases its serialization. The runner never starts before the boot reconcile and the intake's first pass settle (A1 invariant 8). On the state-file port the switch-on command starts the runner itself.
8. **Bounded triggers.** No trigger observes `vaultVersion` or `readable`. The reconcile and the preview write no DB data.
9. **Boot completeness.** In the `unknown` state every known id ends the first Gen either sent, revoked or transiently kept.
10. **Arm identity (F5), credential equality (F2), secrets:** carried R3:414-422. No memo key exists any more.
11. **Compatibility:** as in A1 invariant 7. The state file gains no member: `setScheduleSwitch` writes the existing `runs.on`, which the port already reads (`S/scheduleClaimPort.ts:396`).
12. **Local stop.** Switch off and Stop end with `abortScheduledRuns('cancelled', ...)` on every port, after the revoke passes and (for switch off) the state write.

## A2 acceptance scenarios
- **A2-a:** Each supported format yields an entry Kotlin accepts and grants. Each refusal is typed. Pending, CRLF, mismatched and `${NAME}` credentials are handled: pending is kept and owed; the others are refused and nulled.
- **A2-b (N1, N5, N6):** carried R3:435-438.
- **A2-c (softlock):** a delete under each of the four codes passes and writes the DB; under `io` it is refused and the DB is unchanged.
- **A2-d (epoch):**
  - a delete of A and a switch-off during a running reconcile discard its patch;
  - the re-run carries neither A nor `switch:on`;
  - a re-run that starts between a command's revoke and its state write also discards.
- **A2-e (N8):** the boot sync answers `timeout` once and then Gen, with no other trigger. The entries, the switch and the runner start all arrive; the start comes from the backoff Gen, not the boot. A runner start that never settles does not hold later reconciles.
- **A2-f:**
  - a preset model change while visible → the counter moves → the timer reconcile's sweep nulls that id before any preview runs;
  - a URL change then a hide → the hide reconcile sends the replacement, and no null is sent for it.
- **A2-g:** a transient vault refusal three times sends no null, sets `owed` and emits `sync-owed-at-hide` at hide; the next good run emits `sync-owed-cleared`.
- **A2-h:** With the native port, `listRuns` shows an owed id as `active` and the native ledger's `last`.
- **A2-i:** A reconcile with a readable envelope moves no counter and starts no second run.
- **A2-j (S1(a), state-file port):** probe `unavailable`, switch off at boot so no runner exists; the switch-on command starts the runner on that page life.
- **A2-k (S1(b), state-file port):** probe `unavailable`, a run in flight; Stop on its id aborts it with `'cancelled'` and it records `stopped`. Separately, switch off writes `runs.on` false and aborts the run with `'cancelled'`.

## A2 required tests
Classes as in A1, except the base: **A2's pre-change base is main after A1 merges** (E5). An A2 R row fails by assertion there, DESIGNED, NOT DEMONSTRATED until the coder shows the red run on that base. Fixtures (MC-329):
- entries come from `prepareDueEntry`;
- the vectors are generated by TS and read by Kotlin through `sync`/`read`, with a synthetic envelope (≥ 37 bytes, version 1, strict base64);
- bridge replies use the K encoder shapes;
- the counter is a fake `marks()` in reconcile unit tests, and the real `getSaveMarkCount` only in A2-T37's graph check;
- state-file contents are written through `updateScheduleState`, `writeScheduleArm` and the new `setScheduleSwitch`.

| id | scenario | class | pre-fix base / red against | fixture |
|---|---|---|---|---|
| A2-T1 | refusals, one row each (T18) | N+M per row | check deleted | synthetic presets, http, Bedrock, Vertex, tools, enabled MCP, `X\r\nY`, oversize, unarmed, paused, gone conversation |
| A2-T2 | pending is transient (T19, changed) | N+M | M-PEND: pending non-transient → null sent | old envelope plus pending key |
| A2-T3..T6 | equality, CRLF, header/URL ref, pinned/unpinned (T20-T23) | N+M | as R3 | as R3 |
| A2-T7 | vault read (T24) | N+M | M-N4a: direct `unwrapEnvelope` | readable (0 unwraps); transient; reentry; pending during the read |
| A2-T8 | tripwire and headers (T25) | N+M | identity validators | vectors |
| A2-T9 | preview parity (T26) | G | – | captured fetchNative args per format |
| A2-T10 | preview writes nothing (T27) | G, **hard guard**: if red, the coder stops and reports, because the counter trigger would loop | – | `prepareDueEntry` under an installed `dbWriteHook` spy: 0 marks |
| A2-T11 | allowance, DST (T28) | N+M | `runsPerDay` unchanged | 3 imported sched turns (A1 `importScheduledPair`); DST week |
| A2-T12 | slot window (T29) | N+M | M-N1a/b/c | slot at now−3 min; past `once`; allowance 0; state ledger slotAt at flip |
| A2-T13 | arm copy (T30) | N+M | `arm.at = prepAt`; unarmed not refused | `makeArm` |
| A2-T14 | token (T32) | N+M | M-N5a | same input twice; one-field change |
| A2-T15 | preparer throw (T33) | N+M | M-N6b | throwing preview |
| A2-T16 | delete independent of B (T34) | N+M | M-N6a | B's preview throws; B Kotlin-invalid; exact patch `{entries:{A:null}}` |
| A2-T17 | revocation results and softlock | N+M | M-ORDER; M-SOFT | sync `io` → refused, DB unchanged; each of the four codes → pass, DB written; dormant/none → no call; unknown → Gen or dormant pass |
| A2-T18 | no-op round (T37) | N+M | M-N5b | two triggers, no change: 1 sync; `prepAt` kept |
| A2-T19 | Kotlin premises | G | – | SchedDueVectorsTest rows 1-2, 4-7 (row 7 grace parity) |
| A2-T20 | refusal null (T39) | N+M | M27 | prepared once, then an http URL |
| A2-T21 | invalid-entry (T40) | N+M | M-INVALID | Kotlin-shaped refusal for B; no alternation |
| A2-T22 | sweep first (A2-f) | N+M | M-SWEEP | preview fake that blocks; assert the null is sent before the first `prepare` call; also state switch off → `switchOn:false` via revoke |
| A2-T23 | transient keep (T46, changed) | N+M | M-TRANS | key-unavailable ×3: zero nulls, `owed`, backoff timers |
| A2-T24 | coalescing (T47) | N+M | earlier-run result | two callers during a run |
| A2-T25 | listing (T48) | native-ledger row R (main after A1 merges: `listRuns` still reads only the state file there, so `last` is null); owed-arm row N+M | M-LIST | native snapshot fake with a row; state-file arm with no native entry |
| A2-T26 | switch and caps order (T49) | N+M | state write first | sync refused |
| A2-T27 | epoch (replaces T36) | N+M | M-EPOCH; M-EPOCH-END | controllable sync and preview: (a) reconcile running, delete A and switch off; (b) a re-run scheduled between the revoke and `setScheduleSwitch` |
| A2-T28 | N8 boot convergence (A2-e) | N+M | M-OWED; M-START; M-STARTWAIT | boot sync `timeout` then Gen; fake timers advance 30 s; no other trigger: entries, switch and runner start arrive. The boot's own `startScheduledRunsIfOn` answers false (native switch off), so the start comes from the backoff Gen, a non-boot trigger (kills M-START). Second fixture: a fake `startRunner` that never settles; a following trigger's reconcile still runs and answers (kills M-STARTWAIT) |
| A2-T29 | triggers | N+M | M-TIMER; M-HIDE | counter unchanged → no run; moved and settled → one run; moved continuously → run at 30 s; hide with neither → none; hide with owed or moved → one run; midnight rollover → one run |
| A2-T30 | owed events | N+M | M-EVENT | hide while owed → `sync-owed-at-hide`; Gen → `sync-owed-cleared` once |
| A2-T31 | only a revocation nulls | N+M | M-TRANS; M-NULL | scenario sweep (transient, changed token, discard, failed sync, hide): every sync carrying a null comes from `revoke` with a revocation cause |
| A2-T32 | boot unknown state | N+M | M-SENTINEL | DB ids A (armed), B (unarmed), C (transient); native fake holding all three: B nulled, A sent although its token equals the prior page life's, C neither |
| A2-T33 | boot order | N+M | M-BOOTWAIT | boot reconcile held open: no runner start until it answers |
| A2-T34 | stale ids revoked (T63, A2 half) | N+M | M-STALE | A1 intake fake emits a stale id |
| A2-T35 | loop bound | N+M | M-TIMER | a reconcile with an unwrap and a Gen: counter unchanged, exactly 1 run; an intake import → 1 more, no sync |
| A2-T36 | flip readiness (T68) | G | – | the A1+A2 suites with the probe scripted open |
| A2-T37 | static graph and no cycle (T69, E-f) | G | – | bootstrap and scheduleModuleGraph tests extended to the new modules |
| A2-T38 | switch on starts the runner on the state-file port (A2-j; S1(a)) | N+M (no switch writer exists on the base) | M-SWON: red against the revision-4 row, which started nothing | fake probe `unavailable`; state file with no `runs` member (off) at boot, real `scheduledRunsAtBoot` (desktop transport, as `scheduledRunBoot.test.ts`); `./scheduledRun` mocked; assert no runner after boot, then the switch-on command → `runs.on` true and one runner created and started. Guard sub-row (G): probe open with native switch off → no runner until the reconcile's Gen |
| A2-T39 | Stop and switch off abort locally (A2-k; S1(b)) | N+M (no cancel or switch command on the base) | M-LOCALABORT | fake probe `unavailable`; a run in flight through the real state-file port claim (`scheduledRunHarness.ts`, request held); (a) Stop on its id → its abort called once with `'cancelled'`, outcome `stopped`; (b) fresh fixture, switch off → `runs.on` false, abort called with `'cancelled'` |

## A2 mutants to kill
| Mutant | Rule broken | Must fail |
|---|---|---|
| M-NULL | content patch nulls ids not prepared this run | A2-T31, A2-T23 |
| M-TRANS | transient refusal → revoke | A2-T23, A2-T31 |
| M-PEND | `key-pending` classified non-transient | A2-T2 |
| M-SOFT | the four codes refuse | A2-T17 |
| M-ORDER | DB write before revoke | A2-T17 |
| M-EPOCH | discard check removed | A2-T27 (a) |
| M-EPOCH-END | no bump at `end()` | A2-T27 (b) |
| M-OWED | non-Gen answer schedules no backoff | A2-T28 |
| M-START | no `startScheduledRunsIfOn` after Gen | A2-T28 (backoff Gen) |
| M-STARTWAIT | `startRunner()` awaited inside the reconcile's serialization | A2-T28 (second fixture) |
| M-BOOTWAIT | runner started before the boot reconcile settles | A2-T33 |
| M-SWEEP | sweep after previews | A2-T22 |
| M-SENTINEL | `lastSent` starts empty | A2-T32 |
| M-TIMER | timer runs without a counter move | A2-T29, A2-T35 |
| M-HIDE | hide never reconciles | A2-T29 |
| M-EVENT | no owed event | A2-T30 |
| M-LIST | `listRuns` takes `armAt` from native | A2-T25 |
| M-INVALID | no `invalidTokens` | A2-T21 |
| M-STALE | stale ids ignored | A2-T34 |
| M-SWON | switch on without a start (`startScheduledRunsIfOn` call removed from the switch-on command) | A2-T38 |
| M-LOCALABORT | local abort removed from Stop and switch off | A2-T39 (a) and (b) |
| M-N1a/b/c, M-N4a, M-N5a/b, M-N6a/b | carried R3:541-558 | A2-T12, T7, T14/T18, T16/T15 |
| M13-M24, M27, M43 | carried R3:577-590, M27 R3:591, M43 R3:607 | A2-T1..T13, T20, T1 too-large |

## A2 critical contracts for Gate 2 (opus-reviewer)
- **C-A2-1, capture fidelity and credential equality.** Failure: native sends another key or shape, or a key leaks. Tests A2-T1..T10.
- **C-A2-2, the revocation channel and the softlock rule.** Failure: a revoked definition fires after the flip; a delete is blocked by an unrelated id; switch-off is impossible on an unreadable native store; Stop or switch off leaves a run going on the state-file port. Tests A2-T16, T17, T20, T22, T39.
- **C-A2-3, only a revocation nulls, content addressing and the slot window.** Failure: occurrences skipped or burned, churn at hide, or lost in-grace slots. Tests A2-T12, T14, T18, T23, T31, T32.
- **C-A2-4, convergence.** Failure: nothing fires for a page life after one failed boot sync, or after a switch-on on the state-file port. Tests A2-T28, T29, T33, T38.
- **C-A2-5, epoch.** Failure: a deleted id or switch-off is resurrected. Test A2-T27.
- **C-A2-6, due-v1 format.** Failure: an entry is inert or fires the wrong URL. Tests A2-T19, T9.

---

## Risks and trade-offs (both PRs)
- **R1, stale content at hide (MC-13709 1, accepted).** A change made within the reconcile latency before leaving the app may fire with the old request until the sync lands. The typed owed events record it, and a PR-B device row checks it. Revocations are not affected.
- **R2, pick-to-claim window for a replacement that lands while hidden.**
  - The job adds the key to `examined` after any claim result (`K/SchedExecutor.kt:62-63`), so a rev change landing between pick and claim loses that occurrence for the process life.
  - With content addressing this needs a real content change at hide. It is not covered by an MC.
  - It is a PR-B decision: accept as named, or close it natively (ADVISOR.md:153-155).
- **R3, nondeterministic previews (E-g).** A preset whose body contains time or random macros changes its token on every re-preview. While visible that is churn only. At a hide after any save mark it is a hidden replacement, so it falls in R2's window. PR-B's device row and its R2 decision cover it.
- **R4, preview cost.**
  - Up to 50 previews per run, triggered at most once per settled counter move.
  - The PR-B measurement on a Note 9 with 50 schedules decides whether a memo is added. A memo may only skip work and never decides a null.
- **R5, JS after hide is UNVERIFIED** (ADVISOR.md:172). If the hide reconcile often lands only at the next open, R1 widens. PR-B's device row decides.
- **R6, MC-13709 2 limitation.** An id deleted while native was `due-newer` (downgrade) and later readable again is unknown to the page, so its native entry survives until a restore clear. `due-mismatched`, `install-lost` and `due-unreadable` stay unfireable until a clear (`K/SchedDue.kt:236-264`).
- **R7, a failing host before the flip** (A1 invariant 2): carried R3:639.
- **R8, `scheduledRun.ts` is shared with desktop.** A1-T2 runs the contract suite over both ports. A2-T38 and A2-T39 cover the desktop commands (switch on, switch off, Stop).
- **R9, carried limitations:** E8 (a held occurrence of a non-DB id stays held until PR-B's listing) and E5 (an unreadable-record occurrence leaks one row and its files).
- **R10, the boot gate.** A start requested during the boot answers false and relies on the boot's own call, which re-reads the switch. If the boot never reaches that call (an `unknown` probe that gives up), nothing starts on that page life, which is the MC-13708 behaviour already planned.

## Rewrite alternative
Not required. The Gate 1 r3 "Simpler path" (g1-r3.md:145-155) needed no structural change, and r4 found none (g1-r4.md:208-210). The advisor's direction is itself the bounded simplification. No subsystem rewrite is proposed.

## Finding dispositions
**Gate 1 round 4**
- **S1: ADDRESSED.**
  - (a) the switch-on row calls `void startScheduledRunsIfOn()` after the state write in every probe state (A2 command table); with the probe open it answers false until the native switch is on, so the Gen path stays.
  - (b) `abortScheduledRuns(cause, ids?)` is named, owned by A1-S1 (`S/scheduleClaimRegistry.ts`) and in the frozen surface. A2-S3 imports it and edits no A1 file.
  - (c) A2-T38 (M-SWON) and A2-T39 (M-LOCALABORT), both with a fake `unavailable` probe; A1-T33 covers the export itself.
- **E1: ADDRESSED.** The seam is the hub's `registerIntake`/`runIntake` (A1-S1); the dynamic-import-and-register line in `scheduledRunBoot.ts` is owned by A1-S4b. Production-boot row A1-T34, mutant M-INTAKE-WIRE.
- **E2: ADDRESSED.** `void startRunner()` after the reconcile releases its serialization (A2 step 6, M-STARTWAIT). The boot defers the runner start to A1's own call after the intake: open order `nativeSyncStart('boot')` → `runIntake('boot')` → `bootReady` → `startScheduledRunsIfOn`, with the boot gate (A1 invariant 8, A1-T34, M-BOOTORDER, M-BOOTGATE). M-START is killed by A2-T28's backoff Gen, a non-boot trigger.
- **E3: ADDRESSED.** "What A1 ships dormant" now gives the switch reason.
- **E4: ADDRESSED.** PR-B leftover 1 names both cases.
- **E5: ADDRESSED.** A2's base is main after A1 merges; A2-T25 restated.
- **E6: ADDRESSED.** The call shape is written out, and `stateRefusals` is exported by A1-S1.
- **Non-blocking improvements 1-4: NOTED, not adopted.** The brief limits revision 5 to S1 and E1-E6. They remain available to the Orchestrator (item 1 fits PR-B's listing work; items 2-4 are local refinements of A2).

**Gate 1 round 3**
- **N7: ADDRESSED.** The cause is removed, not patched. No database write is classified and nothing nulls on a write (MC-13709 1; ADVISOR.md:68). The counter only triggers a reconcile, whose effect is bounded by content addressing (A2 invariants 1 and 5). Tests A2-T29, T31, T35.
- **N8: ADDRESSED.**
  - (a) every non-Gen answer sets `owed` and schedules the backoff (A2 step 6);
  - (b) every Gen calls `startScheduledRunsIfOn`;
  - (c) the snapshot hook and touches are deleted. The arm sweep nulls only ids the state file no longer arms, and an epoch discard re-runs instead of dropping ids.
  - Tests A2-T28 and A2-T27; mutants M-OWED, M-START, M-EPOCH.
- **E-a, E-b: ADDRESSED by removal** (the hidden-time gate and `contentDirty` are gone).
- **E-c: ADDRESSED.** One constant in `S/scheduleGrace.ts`; parity carried in the vectors (A2-T19 row 7).
- **E-d: ADDRESSED.** `noteAttempt` refuses on any cancel mark at `K/SchedClaims.kt:394-395` (REOPENED this round).
- **E-e: ADDRESSED.** The import test is N+M (A1-T19).
- **E-f: ADDRESSED.** The wiring owner is A2-S3w (`scheduleNativeSync.ts`). The preparer is injected into the reconcile, and runCommands requests a reconcile through `registerReconcile`. No cycle; A2-T37.
- **E-g: ADDRESSED** in R3 (this file) and A2-T18's scope.
- **Maintainer questions:**
  - Q1 (R4 extended): MC-13709 1;
  - Q2 (softlock): MC-13709 2;
  - Q3 (OI-1, OI-2, OI-5, OI-10): MC-13709 4;
  - Q4 (split): MC-13709 3.

**Gate 1 rounds 1 and 2.** F1-F7 and N1, N3-N6 stay CLOSED as G3 recorded (g1-r3.md:37-48). Their tests and mutants are carried and renumbered above. N2 is now answered by MC-13709 1 (option (c) of g1-r2.md:87) plus the arm sweep (option (b)'s safe half). The hide-time null machinery that rounds 2 and 3 built is withdrawn on the advisor's direction.

**Advisor directive (ADVISOR.md:127-139):**
- 1: satisfied by MC-13709.
- 2: two plans, by reference.
- 3: A1 with the arm rule and its test and mutant (A1-T15, M-ARM).
- 4: A2-S2 with steps 5.3 and 11 changed.
- 5: S3 rewritten, with A2 invariant 1 and M-NULL.
- 6: the trigger list, A2-T28.
- 7: A2-T10 is a hard guard.
- 8: A2-T27.
- 9: R1 and R2.
- 10: E-c..E-g.
- 11: PR-B leftovers below.

## Premises
1. **REOPENED, arm authority:**
   - the runner's `armed` is `view.arm !== null` (`S/scheduledRun.ts:685`);
   - `needs-confirmation` at `:231-233`, recorded at `:271-275`;
   - `missed` past grace at `:276-278`;
   - the unarmed claim is dropped at `:309-320`;
   - `last` and `floorAt` at `:667-671`;
   - native `armAt` only for a matching entry (`K/SchedClaims.kt:566-567`);
   - claim checks (`:330-362`), `recordOutcome` needs only the switch (`:506-542`);
   - the state-file snapshot view logic (`S/scheduleClaimPort.ts:378-398`);
   - `listRuns` arm at `runCommands.ts:739`, `:755`.
2. **REOPENED:** `readScheduleArms` and `updateScheduleState` (`scheduleState.ts:128-142`, `:272`). The restore clear seals before the native clear (`scheduleRestoreClear.ts:32-33`, `:60`).
3. **REOPENED, softlock codes:**
   - sync refuses `install-lost` and `due-*` before any write (`K/SchedDue.kt:174-185`);
   - the claim refuses them (`K/SchedClaims.kt:337-344`);
   - candidates need `DueRead.Ready` (`K/SchedRearm.kt:33`).
4. **REOPENED:** sync semantics: only supplied entries are validated (`K/SchedDue.kt:187-190`), a null deletes and marks (`:198-206`, `:223-231`), and the switch is kept when absent (`:207-212`). The bridge rearms after a Gen (`K/SchedBridge.kt:107-115`).
5. **REOPENED:** the save-mark counter only grows (`globalApi.svelte.ts:829`, `:1007-1010`, `:1381`, `:1390`, `:1490`, `:1522`).
6. **REOPENED:** `startScheduledRunsIfOn` is idempotent and returns false with no port (`S/scheduledRunBoot.ts:30-51`).
7. **REOPENED:** the executor defers while visible or busy and adds the key to `examined` after any claim (`K/SchedExecutor.kt:40-63`). Candidates honour grace and `examined` (`K/SchedRearm.kt:32-49`).
8. **REOPENED:** `connectionKey` reads `readable` first; `unwrapEnvelope` bumps only on a fresh unwrap; a pending write bumps but writes no DB data until the wrap (`keyVaultStore.svelte.ts:232-254`, `:274-310`, `:322-367`).
9. **REOPENED:** `runArmHashOf` covers item and model only (`runCommands.ts:166-193`). `readRunState` writes nothing (`:236-268`). Command order (`:440-603`).
10. **REOPENED:** `noteAttempt` refuses on a cancel mark (`K/SchedClaims.kt:394-395`, E-d).
11. **REOPENED:** `schedHost.ts` exports, `ask` outcomes and `syncScheduledRuns` mapping (`schedHost.ts:42-133`). The only grace constants are `scheduledRun.ts:56` and `scheduleClaimPort.ts:67` (grep).
12. **REOPENED:** events are typed with no rendering (`scheduleRunEvents.ts:1-30`).
13. **INHERITED (rev 3, verified by G1-G3):** the probe mapping (`K/SchedBridge.kt:107-108`, `K/SchedDue.kt:169-174`); `checkEntry`/`checkSlots` (`K/SchedDue.kt:314-380`); the preview returns; `pinnedEntry`/`slotConnection`/`assertNoSecretRef`; `bootDispatch.ts:268-284`; `commitWait`; conversationStore lines; the outbox blob fields and consume UNREADABLE (`K/SchedOutbox.kt:428-443`); `utilityRuns.svelte.ts:22-69`; `disarmSchedulesForRestore` callers; `K/SchedPlatform.kt:219-226` onStop → HIDE.
14. **INHERITED FROM SIZING:** convAllowance has no native owner (premise 3); rows vanish after ack (premise 5); `claimState` cannot serve intake (premise 4/5); the flip test files (section 8).
15. **UNVERIFIED (A2-S2 must trace; A2-T10 guards):** the preview makes no DB write (R3 P14). If it does, the coder stops; the preview path is fixed before A2 is coded, with no ignore list (ADVISOR.md:146-148).
16. **UNCERTAIN:** whether a key's wrap landing moves the save-mark counter (ADVISOR.md:175). The backoff covers it either way.
17. **REOPENED this revision (G4 S1, E1, E2, E6):**
    - `startScheduledRunsIfOn` has one production caller, the boot (`S/scheduledRunBoot.ts:66`); it reads `port.snapshot([])` and answers false when the switch is off (`:34-37`); its first call awaits `started`, which resolves after `runner.start()` (`:44-50`); `resetScheduledRunBootForTests` resets the module state (`:70-73`);
    - the registry's only abort export is `abortScheduledRunsForRestore`, which hard-codes `'restore'` (`S/scheduleClaimRegistry.ts:55-63`); in-flight records hold only the callback (`:20-23`, `:31-37`); `dropGranted` clears `granted` alone (`:39-41`); `ScheduleAbortCause` is `'restore'` today (`S/scheduleLedger.ts:13`);
    - the registry's value imports are pinned to `./scheduleLedger` and `./scheduleState` (`scheduleModuleGraph.test.ts:46-47`), which the new export keeps;
    - `stateRefusals` is a private helper (`S/scheduleClaimPort.ts:74-76`); `updateScheduleState(decide, refusals, after?, onEnd?)` (`S/scheduleState.ts:261`, `:272-277`);
    - `runCommands.ts` imports no runner, boot or registry module today (its import block); `scheduledRunBoot.test.ts` mocks `../scheduledRun` (`:25`) and the desktop transport (`:24`), which A2-T38 reuses.
    - INHERITED FROM G1-r4 (not reopened): the intake's first bridge call is `listOutcomes`, and the first-pass ordering hazard of E2 (g1-r4.md:62-66).

## Open items
- **Product questions:** none. MC-13709 settles the residual, the softlock, the split and the plan defaults.
- **Design choices made here, within MC-13709** (for the Gate 1 reviewer, not product):
  - `key-pending` is transient;
  - the flip-ledger merge (A1 point 3);
  - the epoch bumps at both begin and end of a command;
  - the boot gate (`bootReady`) that defers every runner start until the boot's own call after the intake (revision 5, E2).
- **Records:** the session's MC block MC-13700..13709 is used up (Agents/mc/b2b2.md:49). Any further record, such as the design choices above if the Orchestrator wants them recorded, needs a new block from lane A.
- **Leftovers for PR-B** (not A1 or A2):
  1. armed schedules Android refuses for good. Two cases, one maintainer ruling needed before PR-B (ADVISOR.md:176):
     - (a) pre-flip arms Android refuses (http, Bedrock, Vertex, plugin): under the arm rule they read armed, get no entry and record `missed` at each slot;
     - (b) post-flip armed schedules whose preset or connection later becomes non-transiently refused (an http URL, enabled MCP, Bedrock, a multi-line key). The arm hash covers item and model only (`S/runCommands.ts:166-193`), so they stay state-file-armed; A2 step 4 revokes their entry, and the runner records `missed` with reason `'late'` at every slot (`S/scheduledRun.ts:276-277`), where today's page path would run them while visible;
  2. the R2 decision: accept the pick-to-claim window, or close it with a small Kotlin change (a maintainer ruling, beyond MC-13700's PR-B list);
  3. device rows (Note 9, synthetic data): the hide sync landing (R1, R5) and preview cost with 50 schedules (R4);
  4. the flip test updates (`SchedBridgeTest.kt:111`, `SchedClaimsBridgeOpsTest.kt:498`); A1-T9's dormant rows stay as guards;
  5. the export warning, the F3 backstop and `Closes #2344`.

Artifacts: this file only (`C:\Users\yor42\AppData\Local\Temp\risu-b2b2\PLAN5.md`). No repository writes, no scratch files, nothing executed beyond reads, greps, three file hashes and `git log -1`/`git status --short` in the worktree.
