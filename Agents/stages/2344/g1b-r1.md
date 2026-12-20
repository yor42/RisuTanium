[REJECT]

# Gate 1 round 1, #2344 PR-B plan (`Agents/stages/2344/PLANB.md`)

Reviewer: opus-reviewer (fresh, independent). Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\b2b2`, HEAD `812861511`; working tree dirty only with `M Agents/mc/b2b2b.md` (MC-13802/13803 added) and `?? Agents/stages/2344/PLANB.md`. No application file is modified. Method: source reads and greps, one byte count; no tests, gradle or vitest run (Gate 1). Every claim below is from source reading unless marked executed.

## Summary

The plan has the right shape (one intake pass before the prompts, a standalone confirm in both formats, F3 in `prepare`, the flip last), and most cited file:line premises check out. Five SUBSTANTIVE findings block it:

1. The held/deferred counts named in the warning include occurrences that hold no reply, or whose reply is already in the database. The plan's premise that every deferred occurrence has a record is false.
2. Gating device row D1, and observation row D3, cannot run with Wi-Fi off. Every native run job requires `NETWORK_TYPE_ANY`, so no native attempt starts.
3. Reproducer K-T2 models the platform client wrongly, and the pre-fix failure it states is false.
4. Mutant M-B11 survives T-B2b as specified.
5. The flip turns `SchedRegistrationTest.kt` red, and the plan does not list that file. Separately, a `pnpm check` type break sits in a TS test the plan does not list.

There is one Maintainer question: a Wi-Fi window ruling for D1 and D3 (MC-3773). There are no new-risk holds.

## Findings

### S1. SUBSTANTIVE: the export counts include occurrences that hold no reply outside the database
- **Classification:** defect.
- **Follow-up class:** fix-in-this-PR.
- **Contract:** MC-223/MC-774. The confirm names the scheduled replies this device holds outside the database. The brief adds: "counts correct".
- **Plan text:** B-S1 item 1 defines deferred as "occurrences whose `handle` answered `deferred` (`:396-406`); each of these has at least one record". Held is all held occurrences plus strays, through `heldNow` (`scheduleIntake.ts:504`).
- **What the source shows:** `handle` also answers `deferred` and `held` in states where no reply is outside the database.
  - `ack()` returns `{ kind: 'deferred' }` whenever the host's `ack` is not ok (`scheduleIntake.ts:321-324`). It is reached after a successful import, commit and consume (`:385-392`), and after a no-success or record-less occurrence was reported and consumed (`:415-419`). In the first case the reply is already in the database. In the others there is no reply, and record-less occurrences have no record at all. So "each of these has at least one record" is false.
  - `hold(occurrence, 'consume')` at `:389-391` runs after `saveAndWait` covered the import, so the reply is in the saved database. At `:416-418` it comes from a no-success occurrence, which has failure records only.
  - `heldNow` (`:504`) counts every held key, whatever the reason.
- **Failure scenario:** take a host `ack` that fails once (bridge timeout, `SCHED_HOST_TIMEOUT_MS`, `schedHost.ts:13`), or a consume that fails after a covered import. A `.rtb` export then asks "N scheduled replies are not in this backup", but the reply is in the file. On a no-success occurrence it names a reply that never existed.
- **Test gap:** T-B1's rows have no ack failure and no consume failure, and its "record-less (not counted)" and "no-success (not counted)" rows assume ack succeeds. An implementation that counts every `deferred` and `held` outcome passes T-B1, and M-B5 does not cover this.
- **Closure condition:**
  1. The plan defines the counted set precisely: deferred only from the two pre-import branches (`:396-406`); held only for occurrences with an unreadable record (`:407-408`), a success record whose import was refused before the write (`blockedBy`/parse/stretch reasons, `:337-380`), and strays. It decides and states whether `not-saved` (`:386-388`, pair written in memory but not covered) is counted.
  2. T-B1 gains rows for an ack failure after a successful import, an ack failure on a record-less occurrence, a consume failure after a covered import, and a no-success consume failure. Each is not counted.
  3. A mutant that counts every `deferred`/`held` outcome is killed.

### S2. SUBSTANTIVE: device row D1 (gating) and observation row D3 cannot run with Wi-Fi off
- **Classification:** verification-gap.
- **Follow-up class:** fix-in-this-PR (plan). Unfixed, it becomes blocks-merge as a failed gating row.
- **Contract:** R-B5 makes D1, D2, D5 and D6 the flip's gate. D1 needs "an outcome row is written, reopening runs the intake (row acked, typed failed event)" with "Wi-Fi off".
- **What the source shows:** every native run job requires a network.
  - `jobSpecFor` builds `JobSpec(HostJobIds.SCHED_RUN, ...)` with the default `networkAny = true` (`K/SchedPlatform.kt:58-70`). The comment at `:67-68` reads "every spec is network ANY".
  - `schedule` applies `setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)` (`:284`).
  - Both enqueue paths use it (`K/SchedRearm.kt:138`, `:146`), and the alarm only re-arms (`K/SchedAlarmReceiver.kt:20-21`).
  - The Note 9 runs keep Wi-Fi and mobile data off, and allow network only through `adb reverse` (`docs/workflow/live-checks.md:33`, `:66`). `adb reverse` is not a device network, so the job's connectivity constraint is never met (platform behaviour, reasoning, not executed).
- **Failure scenario:**
  - D1: the job stays pending (`dumpsys jobscheduler` shows it unsatisfied) and no native attempt or outbox record is written while hidden.
  - D3: there is no run to observe.
  - D5: it degenerates, since nothing ever ran.
  - The plan's sentence "Every native attempt therefore ends `failed` (io) after its retries" does not hold. With Wi-Fi off the attempts never start.
  - If the page runner later claims the slot on reopen, an outcome row may appear by the page path. D1 would then pass without the native background path running.
- **Closure condition:** either
  - (a) get a Wi-Fi window ruling for these rows (MC-3773; see Maintainer questions), with the connection on a `*.invalid` host so DNS fails and the run ends `NotConnected` → V4 → `network` after 3 attempts with nothing sent; or
  - (b) restate D1 and D3 with acceptance a Wi-Fi-off device can reach, and name what then stays unproven about the native background send.

  In either case, D1's acceptance must require evidence that the native job ran (for example a `dumpsys jobscheduler` execution record or the outbox record's `hidden` end), not only an outcome row.

### S3. SUBSTANTIVE: K-T2 models the platform client wrongly, and its stated pre-fix failure is false
- **Classification:** verification-gap.
- **Follow-up class:** fix-in-this-PR.
- **Plan text:** K-T2 uses "a fake transport that throws `IllegalArgumentException` on a control character, as the platform client does". Expected pre-fix failure: "3 transport calls (V4 retries), reason not `prepare (request)`".
- **What the source shows:**
  - The platform client never throws. `UrlConnectionCall.exchange` calls `setRequestProperty` inside a try, and any throw there returns `TransportResult.NotConnected(transportCode(e))` (`K/SchedTransport.kt:147-161`). `NotConnected` maps to failed with `transport` and no status, which is V4 RETRY at cost 0 (`K/SchedAttemptEnd.kt:27-28`, `:58`; `K/SchedVerdict.kt:45-46`).
  - A fake that throws reaches the sender's own catch, which gives `NoHead("io")` (`K/SchedSender.kt:181-183`). That is V7: final, not retried, and charged `tokens`. The existing test r11 says exactly this: "NoHead is V7, never retried, charged t" (`KT/SchedSenderTest.kt:425`).
  - So with K-T2 as written, the pre-fix run gives 1 transport call, reason `network` and used tokens 1500. Pre-fix it is red for a different reason than the plan states, and it never shows the retry the Gate 2 failure statement (b) names ("a bad entry retries three times").
- **Closure condition:** K-T2's fake mirrors `UrlConnectionCall`: a `FakeTransport` script returning `TransportResult.NotConnected(...)` for each call, as r10 does (`KT/SchedSenderTest.kt:414-423`). The pre-fix expectation is restated as 3 transport calls, gates `1,2,3`, reason `network`, used tokens 0. The post-fix expectation is 0 calls, `prepare (request)`, no record and no gate.

### S4. SUBSTANTIVE: mutant M-B11 is not killed by T-B2b as specified
- **Classification:** verification-gap.
- **Follow-up class:** fix-in-this-PR.
- **Plan text:** M-B11 ("`.bin` pass moved after the fork-only consent") must fail T-B2b's order row ("the pass call precedes the first `alertConfirm`"). T-B2b is "T-B2 answering yes", and T-B2's profile "has no other fork-only data".
- **What the source shows:**
  - With no fork-only kind present, `confirmForkOnlyLeaveOut` asks nothing (`backuplocal.ts:1425-1472`; each per-kind confirm asks only when its item is present, for example `:1345-1350`).
  - With no unreadable key, `confirmOmitConnectionKeys` asks nothing. The key confirm's text is null when nothing is named (`exportKeys.ts:69-84`).
  - Under M-B11 the first `alertConfirm` is therefore still the replies confirm, which follows the pass. The order row passes and the mutant survives.
- **Closure condition:** T-B2b's fixture makes a fork-only prompt fire, for example an Iris history line as in `exportIrisHistory.svelte.test.ts:426-449`, and preferably also the key confirm. T-B2b asserts the order: pass call, then the fork-only prompt, then the key prompt (if present), then the replies prompt. M-B11 is shown red.

### S5. SUBSTANTIVE: the flip breaks a fourth Kotlin test file, and a TS test file is unlisted
- **Classification:** defect.
- **Follow-up class:** fix-in-this-PR.
- **Plan text:** "Flip: one constant, comment updates, and 3 Kotlin test files (the brief names 2; `SchedSyncProbeTest.kt:84` is a third)". The expected test list has four Kotlin files.
- **What the source shows:**
  - `KT/SchedRegistrationTest.kt:163-178`, `aProductionBuiltBridgeOverTheRegisteredStateAnswersDormantAndLeavesNoFile`, builds the bridge with no `syncOpen` over a state with a registered sender. It asserts `dormant` and no `sched` directory. After the flip the default is `true` (`K/SchedBridge.kt:46`) and the state has a sender, so this test answers `gen` and writes files.
  - Separately, if `IntakeStart` resolves with a count (B-S1 item 2), `registerIntake(vi.fn(async () => { }))` at `scheduledRunBootNative.test.ts:214-216` no longer type-checks. `pnpm check` covers `src/**/*.ts`, tests included (`tsconfig.json` include). That file is not in the expected list either; the hub test file is listed.
- **Failure scenario:** B-S3's coder works under a grant that misses the file, and the red test (or `pnpm check` error) surfaces only at the stage-end run. The intent of the AS-17/INV-10 test then has to be redecided ad hoc.
- **Closure condition:**
  1. The plan lists `KT/SchedRegistrationTest.kt` with its new intent (a K-T5-like row "production-built bridge with the registered sender answers gen", or a guard rewritten against an explicit `syncOpen = false`).
  2. The plan lists `scheduledRunBootNative.test.ts` (and checks `scheduleNativeBoot.test.ts`'s mocked `startScheduleIntake`) for the `IntakeStart` type change.
  3. The flip premise is restated after a grep of `SchedBridge(` constructions without `syncOpen` in `src/test`.

### E1. EDITORIAL: invariant 2 and B-S1 item 4 misstate the prompt order
B-S1 item 4 says the placement means "every wait comes before the first prompt". Invariant 2 says "Every wait ... happens before the first prompt of that export".
- Full `.bin`: the unchecked-sizes, oversize and upstream-oversize prompts (`backuplocal.ts:1932`, `:1945`, `:1958`) run before `binKeySnapshot` (`:1969`).
- Partial `.bin`: the explanation and earlier prompts (`:2254`, `:2261`, `:2296`, `:2300`, `:2308`, `:2391`, `:2395`) also come first.
- Existing waits already sit between prompts: `vectorsPresent`/`irisHistoryPresent` (`:1433-1434`).

The comment the plan cites (`:1967-1968`) states the real rule: no wait between the last prompt and the writer. The placement the plan picks meets that rule. Restate invariant 2 that way.

### E2. EDITORIAL: R-B3's mechanism is wrong; its conclusion holds
A `setRequestProperty` throw becomes `NotConnected` inside `UrlConnectionCall` (`K/SchedTransport.kt:155`, `:159-160`). That is V4, retried 3 times, cost 0. It is not `NoHead("io")`, which would be V7, final and charged (see S3). "Nothing is sent and nothing billed" stays true by this path. Whether Android's client rejects a non-ASCII value remains UNVERIFIED by me as well: there is no client source in the repository.

### E3. EDITORIAL: K-T1's "query placement so placement never decides" is not true for the `plain` row
The `plain` vector carries `Authorization: Bearer RISU_SCHED_KEY_PLACEHOLDER_V1` (`header-control-vectors.json:12-16`). With a query URL the placeholder count is 2, so `SchedPlacement.place` gives `Mismatch` and the sender reports `prepare (placement)` (`K/SchedPlacement.kt:38-40`; `K/SchedSender.kt:141`). The row's assertion "never `prepare (request)`" still holds. State this, or give that row bearer placement, so sendable rows reach the transport where intended.

### E4. EDITORIAL: copy direction promises an import that does not happen for held replies
B-S1 item 7 says the text "says this device keeps them and adds them to their conversations later". That is not true for:
- held replies whose conversation is gone, read-only or full, or whose id is gone. They stay held with no "merge anyway" (MC-13704; `scheduleIntake.ts:287-296`);
- unreadable records, which are never imported (`:407-408`; PLAN R9, E5).

Direct the copy to say only that this device keeps them, and to make no "later" promise for the unreadable part (`docs/workflow/ui-copy.md` accuracy).

### E5. EDITORIAL: say what happens to `ScheduleIntake.held()` and `toTail()`
The plan removes the module exports `heldScheduledReplies`/`intakeToTail` (`scheduleIntake.ts:633-641`; 0 callers, confirmed by grep). The interface methods `held()` and `toTail()` (`:227-228`, `:531-540`) are separate: `scheduleIntake.test.ts` uses `intake.held()` at 15 sites (`:228`-`:581`). State whether they stay, or whether those rows move to the count.

## Checked premises (verified, no finding)
- **Intake:**
  - pass structure `scheduleIntake.ts:444-511`, `start` `:513-530`, strays `:475-485`, `heldNow` `:504`, `handle` `:395-420`;
  - the dead exports have 0 callers (grep over `src`; the interface `held()` is used, E5).
- **Hub:** `IntakeTrigger`/`IntakeStart` `scheduleHostLifecycle.ts:16-17`; `runIntake` `:60-69`; imports nothing from the intake (`:1-2`); the boot registers `startScheduleIntake` (`scheduledRunBoot.ts:112`), so a probe `open` with a failed incarnation or registration (`:96-103`) leaves the intake unregistered, which gives the unchecked confirm (AS-3), as intended.
- **Probe:**
  - `nativeSyncState` `schedHost.ts:424-427`; no channel gives `unavailable` (`:50-52`, `:320-321`; `hostBridge.ts:261-266`, with no side effect off Android).
  - Each bridge call is bounded at 15 s (`schedHost.ts:13`, `:54-62`).
  - `saveAndWait` is bounded by `ACK_CEILING_MS` = 120 s (`commitWait.ts:93-118`; `saveAck.svelte.ts:32`).
  - The save loop's only `isBusy` check is the parked auto-export (`store2/saveLoop.ts:1396`), so an export's busy entry does not stall the pass's commit.
  - The pass is therefore bounded, not unbounded; see the non-blocking improvement on duration and cancel.
- **`.bin` sites and decline:**
  - `backuplocal.ts:1964-1977` and `:2399-2410`; both writers open only after the confirms (`:1984-1986`, `:2417-2421`); the decline path is `{status:'declined', cause:'incomplete-data-declined'}`.
  - `.bin` writers: `SaveLocalBackup`, `SavePartialLocalBackup` and `exportThisTabBackup` all reach the two `...WithModules` functions (`:1828-1857`, `:2246-2292`); grep for `new LocalWriter(` and the writer functions found no other `.bin` writer.
  - Utility conversations are named in the fork-only consent (`:1446`), and the pass runs before it, so R-B1 holds for `.bin`.
- **`.rtb`:**
  - deps doc pattern `rtbExport.ts:117-128`; key snapshot `:257`; conversation confirm `:262-265`; seal `:274-281`; writer `:282-288`; `saveFirst` `:292` (after the writer opens; the pass and confirm before `:257` precede both); collection paused while busy (`:12-14`); live deps `:571-572`;
  - 5 `RtbExportDeps` literal sites confirmed (`rtbNativeHarness.ts:103`, `rtbExportDialogBusy.test.ts:98`, `rtbExportKeys.test.ts:159`, `rtbExportTask.test.ts:229`, `rtbFixtures.ts:534`; `rtbSealedExport.test.ts:151` spreads `rtbDeps`).
- **F3:**
  - `prepare` `K/SchedSender.kt:81-103`, inline reserved check `:89`, `failed("prepare (request)")` `:109` before scheme, gate, unwrap and placement;
  - `checkEntry` validates neither the method nor the headers (`K/SchedDue.kt:314-350`);
  - the placement refuses control characters in the key (`K/SchedPlacement.kt:34-37`);
  - the page predicate `scheduleTripwire.ts:15-46`, token class `:17`;
  - the vectors file is produced by `scheduleDueVectors.test.ts:164-197` and holds a raw DEL (executed: 1 byte `0x7f` in the file); `SchedJson` accepts a raw DEL and refuses raw C0 only (`SchedJson.kt:302`);
  - r25 at `KT/SchedSenderTest.kt:746-774`. Tab is refused by both sides; the predicates agree on all 17 rows by reading.
- **Flip:**
  - `K/SchedBridge.kt:11-13`, `:31-33`, `:46`, `:107-116`; `SchedState.kt:17-19`;
  - test sites `SchedBridgeTest.kt:106-119`, `:359-363` (the construction guard stays valid), `SchedClaimsBridgeOpsTest.kt:498`, `SchedSyncProbeTest.kt:54-59`, `:81-89` (the `bridge(state,false)` helper relies on the default and must pass `syncOpen = false` explicitly, which K-T7 covers);
  - `BridgeScopeTest.kt:725` only encodes a reply and is unaffected; `SchedBridgeTest.kt:398-422` sends no `sync`.
- **MC-13802/13803:** the plan keeps both as recorded limitations with device rows only, with no disarm sweep and no R2 Kotlin. This matches `Agents/mc/b2b2b.md`. Their invariants hold in the plan and no reopen trigger fired.
- **https mock claim:**
  - no `networkSecurityConfig` exists (grep over `src-tauri/gen/android/app`); cleartext is enabled only for debug through a placeholder (`build.gradle.kts:54`, `:85`), and the sender refuses http (`K/SchedSender.kt:110`);
  - the claim "no on-device V1 success path" holds.
  - D6 can be reached: on BASE the http refusal lives only in the preparer (`schedulePrepare.ts:351-352`), which does not run while dormant, so an http schedule can be armed on the state file; arming UI exists (`ScheduledRunsSection.svelte`, `ScheduleRunCard.svelte`).
- **MC-13709 1** accepts "otherwise at next app open", so D2's FAIL rule is consistent with the ruling (`Agents/Maintainer-Context.md:56204`).

## Maintainer questions
- **Wi-Fi window for D1/D3 (S2).** Live-checks requires a maintainer ruling for any Wi-Fi window on a Note 9 run (MC-3773, `live-checks.md:33`). The flip's native background path cannot be shown on the device otherwise. Option: Wi-Fi on for D1 and D3 only, connection URL on a `*.invalid` host, CDP and resolver blocks as usual. The run ends `network` after three `NotConnected` attempts, and nothing reaches a real service.

## Non-blocking improvements (advisory)
1. **Bound and cancel the export's wait.**
   - The pass awaits up to `ACK_CEILING_MS` (120 s) per success occurrence plus 15 s per bridge call, and uses its own `new AbortController()` (`scheduleIntake.ts:385`), so the export's Cancel cannot stop it.
   - Racing `runIntakeForCount('export')` against a ceiling and `session.cancel` (a timeout giving the unchecked confirm), and reporting a progress phase, would keep the warning honest and the export responsive.
   - Benefit: no multi-minute silent wait on a slow store. Cost: about 15 lines and one test row.
2. **Close R-B3 in this PR instead of a follow-up.**
   - Refusing values with a character `>= 0x7f` (DEL is already refused) on both sides takes one producer row change (`value-non-ascii-text` to `sendable: false`), the regenerated vectors, and the same predicate.
   - Benefit: no confirmed schedule that retries 3 times on every slot and never sends. Cost: a header with non-ASCII text, rare in provider requests, is refused at confirm.
3. **Load the hub lazily.** `exportScheduledReplies.ts` could import the hub and `schedHost` dynamically, so `backuplocal.ts`'s static graph does not gain `utilityRuns.svelte` for every desktop and web export.

## Simpler path (MC-777, advisory)
None found that removes a failure class. The intake pass is already the single authority on what is held, so counting there is the minimal mechanism. The count-definition defect (S1) is local to `handle`'s outcome kinds and needs no rewrite: one extra outcome tag, for example `{kind:'deferred', counted:boolean}`, settles it. Narrowing the header vectors (improvement 2) is the only simplification that removes a class (R-B3).

## Rebuttals from the previous round
None (round 1 of PR-B's Gate 1).

## Gate routing note
Gate 2 as `opus-reviewer` on the three named contracts fits. On the senior-advisor question in Open items: AGENTS.md asks for a challenge on expensive-to-reverse plans. `ADVISOR.md:122-124` and `:141-155` already set PR-B's content, and the plan adds no structure beyond it. I found no structural issue that would warrant a new challenge; the Orchestrator decides.

## Evidence and artifacts
- Commands run (read-only):
  - `git log --oneline -3`, `git status --short`, `git diff Agents/mc/b2b2b.md` in the worktree;
  - line counts of the intake, hub and `schedHost` files and the Kotlin `Sched*` files;
  - `Select-String` over `exportIrisHistory.svelte.test.ts`;
  - a byte count of `0x7f` in `header-control-vectors.json` (result 1);
  - `package.json` `check` script and `tsconfig.json` include (`src/**/*.ts`).
- Greps: callers of `heldScheduledReplies`/`intakeToTail`/`.held()`; `.bin`/`.rtb` writer entry points; `RtbExportDeps` literals; `SCHED_SYNC_OPEN`/`dormant`/`productionBridge` in Kotlin tests; `networkAny`/`JobSpec(`/`setRequiredNetworkType`; `networkSecurityConfig`; `isBusy()`; `registerIntake`; `__risuTaniumHost` users in drive and storage tests.
- Nothing was executed against the code: no vitest, gradle or `pnpm check`.
- Artifacts: this file only, `C:\Users\yor42\AppData\Local\Temp\risu-b2b2\g1b-r1.md`. No repository writes.
