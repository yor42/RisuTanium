STATUS: DONE (S1.5 claims-v1 and S1.6 SchedState implemented; 116 Sched* JVM tests pass; 66 mutants, all killed)

## Summary
- New main files SchedClaims.kt, SchedState.kt; new tests SchedClaimsTest.kt (holds SchedKit harness, CountingLock, TestClock and class SchedStateTest), SchedGateTest.kt, SchedSweepTest.kt, SchedVectorsTest.kt; four vector files and the Python generator. SchedDue.kt, SchedFiles.kt and SchedDueTest.kt were NOT edited: SchedClaims implements the existing `ClaimMarks` interface and SchedStore already takes the shared lock, so no wiring edit was needed. `NoClaimMarks` stays (S1a tests use it).
- No git writes, no formatter, no build-file change. All files LF, ASCII-only comments in main, no java.time or java.util.Base64 in main (grep checked).

## Files (base dir src-tauri/gen/android/app/src; lines)
- main/.../SchedClaims.kt 590; SchedState.kt 107
- test/.../SchedClaimsTest.kt 503 (15 + 6 tests), SchedGateTest.kt 223 (14), SchedSweepTest.kt 314 (15), SchedVectorsTest.kt 135 (5)
- test/resources/sched/: record-key-vectors.json 114 (generated), gen-record-key-vectors.py 65, owner-shape-vectors.json 37, caps-vectors.json 186, slot-identity-vectors.json 79

## Verification (executed)
- `JAVA_HOME=C:\Users\yor42\.jdks\temurin-17.0.20`, in src-tauri/gen/android: `.\gradlew.bat --no-daemon --console=plain :app:testUniversalDebugUnitTest --tests "io.github.yor42.risutanium.Sched*"` -> BUILD SUCCESSFUL. Final baseline (run 2 of the mutant harness, after the last test additions): 116 tests, 0 failures (S1a classes: SchedDueTest 35, SchedFilesTest 11, SchedJsonTest 15 included). Not run: the full unit suite, pnpm check (no TS touched).
- Python derivation (re-run): `python -I -c "import uuid;print(uuid.uuid5(uuid.NAMESPACE_URL,'urn:risutanium:sched:record-key:v1'))"` -> bfea0ad8-3343-5ccf-81b4-63097c527e49 (matches the plan). Vectors: `python -I gen-record-key-vectors.py` (15 cases incl. Korean, emoji, ZWJ family, combining mark, U+2028, quotes/backslash, slotAt 0 and 2^53-1, attempts 1-3; the derivation command is in the generator header and the vector file's `derivation` member).
- caps-vectors.json expected values were computed by a line-for-line Node re-implementation of capsOf/CAP_RANGES (scratch script in the report folder, not committed); owner-shape and slot-identity vectors are hand-authored (identity rule from DESIGN B3.4; no producer exists).

## API summary (for S2/S3 coders)
- `SchedClaims(store, due: () -> DueRead, clock: SchedClock, incarnation, resolver: () -> RecordVerdictResolver?)` implements `ClaimMarks`. Ops: `claim(owner, id, slotKey, slotAt, rev, armHash, now): ClaimResult{Granted(claimKey, recordKey, attempt)|Refused(code)}`, `noteAttempt(claimKey, owner, n, usedTokens): GateResult`, `settle(claimKey, owner, state, reason?, usedTokens): GateResult`, `mark`, `sweep(now): SweepResult`, `prune(now)`, `listOutcomes()`, `ackOutcomes(keys)`, `registerPageInstance(instance, now)`, `isLive`, `liveKeys`, `SchedClaims.claimKeyOf`. Refusal codes are consts (`SCHED_CODE_*`), fixed strings.
- `SchedClock {now(); dayKey(at)}`, `SystemSchedClock`, `calendarDayKey` (Calendar + TimeZone). `SchedOwner` (read/equal/toJson). `SchedRecordKey.of`. `RecordVerdict`, `RecordVerdictResolver` (fun interface, takes `SweepCandidate`).
- `SchedState(fs, noBackupDir, base64, clock, incarnation = random 32-hex, lock = ReentrantLock())` builds store, claims, due over one lock; holds examined, deferredUntil, busy, enqueueBackoffUntil (guarded by lock), `runLive` AtomicBoolean, `runSender` and `verdictResolver` (none registered; `registerRunSender`, `registerVerdictResolver`), `registerPageInstance`. `SchedProcess.configure(factory)` / `state()` is the lazy process-wide holder (E4); S2 supplies the Context-based factory. `RunSender`, `RunContext(claimKey, owner, entry, recordKey, abort: AtomicBoolean, expedited, gate)` and `SendOutcome(state, reason, usedTokens)` are the minimal sender seam types I defined; S2 may adjust.

## Plan rows covered
B2-T3 (grant on disk + live, one lock take, two threads one grant, stranded and earlier-incarnation rows convert once and are never re-granted, sweep right after a grant leaves it, settle/noteAttempt after a sweep refuse, other owner refused, refused settle drops live key, page/foreign/malformed classification), B2-T3g (all send-gate rows incl. each of the four cancel sources, cap-tokens, day-unreadable, stale set, io), B2-T3o claim half (later slotAt new occurrence, resolved, before-arm at arm.at-1/arm.at, key = id|slotKey|slotAt) plus validator vectors, B2-T3k, B2-T3w, B2-T6, B2-T8, B2-T22, B2-T27 (resolver without lock; CountingLock), B2-T29 (owner and caps vectors), B2-T5n (a)(b)(c) for claims, S1.6 state tests. Not here: rows needing S2-S4 (T10.., T14, T15, T20, T24-T26, T28, T31-T37).

## Mutant table (temporary edits to main sources, each reverted; source hashes identical afterwards; harness and results in the scratch folder `mut/`)
Run 1 (64 mutants; results.txt) plus run 2 (2 survivors rerun after adding tests; results2.txt). "Killed by" lists the first killing tests.
- MS2 sweep abandons live job claim: killed (SchedSweepTest.aSweepRightAfterAGrantLeavesTheClaim)
- MB21a resolved floor removed; MB21b/MS3 floor strict (equal instant re-granted): killed (SchedClaimsTest.aLaterInstantOfTheSameSlotKeyIsANewOccurrenceAndEqualOrEarlierIsResolved, ofTwoConcurrentClaimersOneWins, SchedSweepTest.strandedAndEarlierIncarnationRowsConvertOnceAndAreNeverRegranted)
- MS16a noteAttempt drops tokens; MS16b settle drops tokens: killed (SchedGateTest.tokensAreCountedOncePerAttempt, SchedClaimsTest.capsDayRollAndAMalformedDay)
- MS22 settle refused after grace: killed (SchedClaimsTest.theGraceEdgeIsInclusiveAndSettleIgnoresLateness)
- MS28a name without attempt, MS28b without slotAt, MS28c version 3, MS28d uppercase: killed (SchedVectorsTest.recordKeysMatchThePythonUuid5Vectors, everyNameComponentChangesTheKey)
- MB3 unreadable/newer/mismatched claims overwritten: killed (SchedClaimsTest.anUnreadableNewerOrMismatchedClaimsFileIsNeverOverwritten)
- MB5a write failure ignored, MB5b dir-fsync failure answered ok: killed (SchedClaimsTest.aDirectorySyncFailureAfterTheRenameIsNotLiveAndTheSweepConvertsIt, aFailureBeforeTheRenameRefusesAndKeepsTheFile)
- MB38 live insert despite post-rename io: killed (same two tests)
- MB13 owner reader accepts non-string: killed (SchedVectorsTest.ownerShapeVectors)
- MB14 caps minutes max 16: killed (SchedVectorsTest.capsClampVectors, SchedDueTest.capsClampVectors)
- MB15 grace edge exclusive: killed (theGraceEdgeIsInclusiveAndSettleIgnoresLateness)
- MB18 claims key without slotAt: killed (SchedClaimsTest.aGrantIsOnDiskAndLive..., +4 more)
- MB19 id with pipe accepted; MB20 non-increasing at accepted: killed (SchedDueTest.idRules/slotRules and SchedVectorsTest.idsSlotKeysAndSlotListsFollowTheIdentityVectors)
- MB22 live insert after claim returns: killed (SchedClaimsTest.theLiveKeyJoinsInsideTheClaimsLockHold, aClaimTakesTheStoreLockOnce)
- MB23a no owner check, MB23b no claimed check: killed (SchedGateTest.anotherOwnerOrAnUnknownKeyIsNotOwned, settleNeverRewritesATerminalRow)
- MB24 refused settle keeps live key: killed (SchedGateTest.aRefusedSettleStillDropsTheLiveKeyInsideItsHold, settleRefusesAStateThatIsNotTerminal)
- MB25a no attempt/recordKey compare, MB25b no owner compare: killed (SchedSweepTest.aRowChangedBetweenThePhasesIsNotConverted)
- MB25c phase 3 without re-classification: SURVIVED run 1; test aRowThatBecameLiveBetweenThePhasesIsNotConverted added; KILLED run 2
- MB26 resolver under the lock: killed (SchedSweepTest.theResolverIsCalledWithoutTheStoreLock)
- MB27 UNKNOWN converted: killed (SchedSweepTest.theResolverVerdictDecidesTheConversion)
- MB40 ignores cancel mark: killed (SchedGateTest.everyCancelSourceClosesTheGateWithoutAWrite); MB41 n=1 refused: killed (attemptOneConfirmsWithoutWriting...); MB42a n=1 writes: killed (same); MB42b cancelled refusal writes day tokens: killed (everyCancelSourceCloses...)
- MB43a before-arm removed, MB43b off by one: killed (SchedClaimsTest.aSlotBeforeTheArmInstantIsRefusedAndTheArmInstantIsGranted)
- Extra: MX1 skipped n allowed, MX2 page row abandoned pre-registration, MX3 foreign host abandoned, MX4 registered page instance abandoned, MX5 prune edge, MX6 prune unreported, MX7 listOutcomes ignores reported, MX9 day never rolls, MX10 mark overwrite, MX11 future, MX12 switch, MX13 rev, MX14 hash, MX15 slot instant, MX23 slot key, MX16/MX17 cap off-by-one, MX18 token cap in gate, MX19 run not counted, MX20 attempt key, MX21 recovered reason, MX22 page registration not stored: all killed. MX8 ack marks claimed rows: SURVIVED run 1; test anAckLeavesAClaimedRowAlone added; KILLED run 2.
- SchedState: MS-S2 constant incarnation, MS-S3 store lock not shared, MS-S4 process state rebuilt per touch, MS-S6 configure ignored, MS-S8 resolver not wired into claims, MS-S9 due not wired to claims marks: all killed (SchedStateTest.*, SchedGateTest.everyCancelSource..., SchedSweepTest.*).
- Plan ids that live in S2/S3 (MS1, MS14, MS21, MB1, MB7, MB11, MB28-MB37, MB44 etc.) are outside these files and not attempted. MS1 (sender before grant written) has no executor yet; the store-side guarantee (row on disk before Granted returns) is asserted by aGrantIsOnDiskAndLiveWithTheRowTheStoreDefines.

## Deviations, assumptions and decisions
1. No edits to SchedDue.kt or SchedFiles.kt: the S1a interface (`ClaimMarks`, `SchedStore(lock)`) already fits. `SchedDue` is constructed with `SchedClaims` as `ClaimMarks` in SchedState; SchedClaims reads due through a `() -> DueRead` lambda (breaks the construction cycle).
2. Classification differs from TS `classifyClaim` where the plan says so: Kotlin checks incarnation before host (earlier incarnation of any host, malformed owner -> abandoned; TS reports other-host first when host differs). Owner reading and equality are shared via owner-shape-vectors.json; classification has no shared vector.
3. A cancel mark is any `cancel` member on a row (presence, not shape): fail-closed. First cause wins; a row with a mark is never re-marked.
4. `resolved` also fires for an existing row of the id with an unreadable `slotAt` (fail-closed).
5. Claim for `android-job` owners joins the live set regardless of owner.incarnation (only the production caller supplies the current one); tests use that to plant earlier-incarnation rows.
6. Day tokens are read as finite non-negative numbers (page parity) and written as an integer lexeme when integral.
7. settle: `state` must be done/failed/skipped/missed else `bad-state` (live key still dropped). settle clears `reported`.
8. noteAttempt cap-tokens writes the day only; if that write fails the answer is `io`.
9. Sweep never calls the resolver for UNKNOWN rows again within a pass; an exception from the resolver reads UNKNOWN (row kept).
10. `registerPageInstance(instance, now)` registers under the lock and then runs the two-phase sweep.
11. Clock: `claim` takes `now` as the plan says; noteAttempt/settle/sweep-less ops use `clock.now()`.
12. Test-only: `SchedState` takes an optional `lock` parameter so tests inject a counting lock.
13. I do not re-assert plan-wide behaviours that need the platform shell (examined set, deferral, alarm); SchedState holds those fields but nothing uses them yet.

## Open questions / amendment requests
None blocking. For the reviewer: confirm items 2-4 (classification order, cancel presence, resolved fail-closed) and that the RunSender/RunContext shapes in SchedState.kt are acceptable seams for S2.
