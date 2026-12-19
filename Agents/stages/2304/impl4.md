STATUS: S4 IMPLEMENTED, full suite green, all S4 mutants killed. Not reviewed. No git writes.

# B-2b1 S4 report (b2b-impl4)

## Summary
- Worktree C:\Projects\RisuAI\.claude\worktrees\b2b (claude/b2b, S1-S3 kept uncommitted). Main checkout untouched. Only the 7 granted files were written (plus scratch under %TEMP%\risu-b2b\s4).
- Full suite: `.\gradlew.bat --no-daemon --console=plain :app:testUniversalDebugUnitTest` (JAVA_HOME temurin-17.0.20, cwd src-tauri\gen\android): BUILD SUCCESSFUL, 1116 tests, 0 failures, 0 errors, 1 skipped (existing). S3 ended at 1067; S4 adds 49 (37 + 10 + 2). `pnpm check` and cargo not run (no TS or Rust change).
- Shell writes: SchedClaims.kt, BridgeScope.kt, SchedBridge.kt and SchedBridgeTest.kt are CRLF; I edited them with PowerShell exact-text replaces (scratch edit-*.ps1, each replace asserted one match, LF converted back to CRLF). CR count equals LF count afterwards. New Kotlin and the JSON are LF and ASCII-only. No non-granted file was written by any route.

## Files and lines (K = main/java/io/github/yor42/risutanium/, T = test/java/..., R = test/resources/sched/)
| File | Lines now | Change |
|---|---|---|
| K/SchedClaims.kt (CRLF) | 763 | ~+170: `GateResult.cause` + `cancelled()`, `ClaimStateRead`, `SnapshotItem/Entry/View/Read`, `claim(rev: String?)`, `pageOwner`, `claimState`, `recordOutcome`, `snapshot`, `causeOf`, `newestView`, header comment |
| K/BridgeScope.kt (CRLF) | 653 | ~+165: 12 `SchedCommand` classes, `schedOpCommand` parse, bounds consts, `SchedResult.Fields`, `Error.cause`, `encodeBase64` |
| K/SchedBridge.kt (CRLF) | 329 | ~+175: 12 handlers, header comment |
| T/SchedClaimsBridgeOpsTest.kt (new) | 684 | 37 tests |
| T/SchedBridgeOpsParseTest.kt (new) | 169 | 10 tests |
| T/SchedBridgeTest.kt (CRLF) | 436 | +2 tests (absent install; throwing state) |
| R/record-outcome-vectors.json (new) | 190 | 22 cases |
(git diff --stat of the three main files and SchedBridgeTest against the base also counts S1-S3 edits; the S4 share is the figures above.)

## Design as built (R7)
- **GateResult.cause**: third ctor param, set only by `GateResult.cancelled(cause)` (noteAttempt on a cancel mark). `cancelCause` keeps its behaviour through the shared `causeOf` (MK-70 untouched). R-3 RearmRegistry room and job ids 23100-23199 untouched.
- **pageOwner(instance)**: the only owner source. Host `page`, `claims.incarnation`, the instance; null unless `instance` is the registered page instance. No wire argument carries a host or incarnation (a 7th claim argument is malformed).
- **Bridge ops run inside `state.withStoreLock { pageOwner check + claims op }`** (reentrant), so a registration cannot slip between check and write; one outermost lock take per op (tested). `resolveAbandoned` and `ack` are not under the lock (sweep requires that). The outbox ops never take the store lock (tested), so the outbox mutex is never held while taking state.lock.
- **recordOutcome(owner, id, slot, slotAt, state, reason, now)**: order bad-state (state not skipped/missed, invalid id or slot key, slotAt outside 0..SCHED_MAX_AT), install/claims readable (`load(true)`, so a first row creates the file), due readable, switch on, `resolved` (any row of the id with slotAt >= slotAt or an unreadable slotAt), write (`io`). Row member order: id, slot, slotAt, state, owner, at, reason. No `day` write, no attempt, no recordKey.
- **claimState(claimKey, owner)**: read only. `owned` = row claimed and owner equal; `state` shown only for a matching owner; `cancel` = cause (or `unknown`) only while owned.
- **snapshot(items)**: read only (never writes or creates). arm.at only for an equal hash; newest row = greatest slotAt of the asked id; a row of the id with an unreadable slotAt/fields, or an unreadable claims file, reads `opaque`. No install: `switchOn:false`, default caps, null arms and entries.
- **claim rev**: `rev: String?` in `SchedClaims.claim` (null skips the rev compare, the arm hash is always compared). Bridge accepts 5 args (no rev) or 6 args (rev string or null).

## Bridge surface for B-2b2 (exact)
Wire: `hostRequest('sched', method, args)`; the reply is `{"id","method":"sched.<method>","ok":true,...}` or `{"id","method","ok":false,"code":"<c>"[,"entry"][,"cause"]}`. Every call needs an integer id (without it the call is dropped); a wrong arity, a nested value (list/map), a boolean, a fraction, an over-long text, an invalid entry id or slot key answers code `other`. A Throwable, a missing state or an unqueueable call also answers `other`.

Bounds: instance 1..256; key-like texts 1..1024; reason 0..256 (recordOutcome) / null or 0..256 (settle); state 1..32; json texts <= 1 MiB; whole numbers 0..2^53-1 (n >= 1); snapshot <= 256 items; outboxList limit 1..64 (default 8).

| Op | Args (in order) | Success reply members | Refusal codes |
|---|---|---|---|
| claim | instance, id, slot, slotAt, [rev (string or null),] armHash | `claimKey`, `recordKey` | `not-owned` (instance not the registered page instance) and the store codes: `unarmed`, `before-arm`, `future`, `resolved`, `late`, `switch-off`, `day-unreadable`, `cap-runs`, `cap-tokens`, `claims-unreadable`, `install-lost`, `due-unreadable`, `due-newer`, `due-mismatched`, `io` |
| noteAttempt | claimKey, instance, n, tokens | `{}` (ok) | `not-owned`, `cancelled` (+ `"cause"`: delete/switch-off/stop/restore or `unknown`), `stale`, `day-unreadable`, `cap-tokens`, `claims-unreadable`, `io` |
| claimState | claimKey, instance | `owned` (bool), `state` (string or null), `cancel` (cause string or null) | `claims-unreadable`, `install-lost` (an unregistered instance or absent install answers owned:false, not an error) |
| settle | claimKey, instance, state, reason (string or null), tokens | `{}` | `not-owned`, `bad-state`, `claims-unreadable`, `io` |
| recordOutcome | instance, id, slot, slotAt, state (skipped or missed), reason | `{}` | `not-owned`, `bad-state`, `switch-off`, `resolved`, `claims-unreadable`, `io`, plus `install-lost`, `due-unreadable`, `due-newer`, `due-mismatched` |
| snapshot | json text `[{id, armHash (string or null)}]` | `switchOn`, `caps{replyTokens,minutes,runsPerDay,tokensPerDay,maxSchedules}`, `views[{id, arm:{at}\|null, entry: null \| "opaque" \| {slot,slotAt,state,reason?,at,owner:{host,incarnation,instance}\|null,attempts?}}]` in request order | `other` (bad text), `install-lost`, `due-unreadable`, `due-newer`, `due-mismatched` |
| listOutcomes | - | `rows[{claimKey,id,slot,slotAt,state,reason?,at}]` | - |
| ack | json text array of claimKeys | `{}` | `other` (bad text), `io` |
| resolveAbandoned | - | `rows` (as listOutcomes) after a sweep with the registered resolver | `io` |
| outboxList | [cursor (key or ""/null), [limit]] | `items[{key,state (live/unreadable/terminal/incomplete/dead),createdMs,pageVersion,blob,outcome,status,bodyBytes,detail,announced,problem}]` (no error/visibility), `next` (last key of the page or null) | `invalid-key` (bad cursor), `io`, `other` (no outbox wired) |
| outboxRead | key, offset, len | `b64`, `total` (len clamped to 64 KiB by the outbox) | `invalid-key`, `live`, `unreadable`, `state` (not a finished 2xx done record, or absent), `io` |
| outboxConsume | key | `result:"removed"` + `flushed`, or `result:"absent"` | `invalid-key`, `live`, `unreadable`, `io` |

Notes: `too-large` is already native (K/SchedDue.kt) and arrives from `sync`, not from these ops (OI-4: mapping is B-2b2's). `ack`/`outboxList` cost: `outboxList` classifies the whole outbox on each page (SchedOutbox.list), then pages; fine at the expected record counts, worth knowing for B-2b2. B-2b2's decide adapter maps `not-owned` to `unowned` and calls `settle` for the atomic step; `settle` has no cancel check by design. Production build: `SCHED_SYNC_OPEN` is still false, `newSchedBridge` unchanged, no `syncOpen`.

## Red before green (per row)
Runner `%TEMP%\risu-b2b\s4\mut.ps1`, log `mutants-log.txt`. Each mutant is a scratch edit of the real file in place, restored in a `finally`, SHA-256 compared with the green hash after every restore (all True; final hashes equal the green ones). Each run executes SchedClaimsBridgeOpsTest, SchedBridgeOpsParseTest, SchedBridgeTest and SchedClaimsTest; compile errors and a missing fresh result file are reported separately (none occurred). BASE (no edit) was green (SURVIVED = passes, as expected). The reproducers were written together with the code, so the evidence is the mutant table, not a stub-first run.

| Mutant | Edit | Killed by |
|---|---|---|
| MK-55 | recordOutcome ignores switch-off | everyRecordOutcomeVectorHolds, aRecordOutcomeRefusalPassesTheCode |
| MK-56 | recordOutcome ignores resolved | the same two |
| MK-15b | claimState without cause | aCancelMarkShowsItsCauseInClaimStateAndInTheGateRefusal |
| MK-15b-gate | noteAttempt cancelled without cause | the same test |
| MK-33 | pageOwner host = android-job | aBridgeClaimIsOwnedByThePage...NeverLive, aPageInstanceNamedLikeTheJob..., aSecondRegisteredInstance..., aRecordedOutcomeIsOwnerStamped... |
| MK-33-incarnation | owner incarnation = instance | aBridgeClaimIsOwned..., aRecordedOutcomeIsOwnerStamped... |
| MK-57-instance | pageOwner ignores the registered instance | onlyTheRegisteredPageInstanceMayClaimOrRecord |
| MK-57-outbox-list / -read / -consume | the op builds a second SchedOutbox over the same root | aRecordHeldOpenBySenderIsLiveToEveryBridgeOperation (each of the three) |
| MK-14 | a nested/non-string argument is accepted as text | aNestedArgumentIsNeverAccepted, aBooleanOrAFractionIsMalformed... |
| own-rev | rev compared when null | aFiveArgumentClaimHasNoRevAndIsGranted, theRevIsOptionalAndTheArmHashIsNot |
| own-day | recordOutcome writes day | everyRecordOutcomeVectorHolds, aRecordedOutcomeIsOwnerStamped... |
| own-snapshot-hash | arm shown without a hash match | aSnapshotShowsTheArmOnlyForAMatchingHashAndTheNewestRow |
| own-newest | first row instead of newest | the same test |
| own-outbox-lock | outboxList takes the store lock | theOutboxOperationsNeverTakeTheStoreLock |
| own-owned | claimState owned for any state | settleEndsTheClaimAndCarriesTheTokens |
| own-cause-reply | bridge drops the cause | aCancelMarkShowsItsCause... |
| own-b64 | base64 padding wrong | outboxReadServesAFinishedV1Body..., theBase64EncoderMatchesTheJdk... |
| own-cursor | cursor inclusive | outboxListPagesByCursorAndLimit... |
| own-limit | page one too long | the same test |
| own-nofile | recordOutcome with no install succeeds | withoutAnInstallEveryNewOperation..., everyRecordOutcomeVectorHolds, SchedBridgeTest absent-install test |
- Survived: none. Compile errors: none. Hash mismatches: none.
- K-T18 literals: SchedBridgeOpsParseTest (valid shapes, nested/boolean/fraction in every position, arity, ids, bounds, no owner/host argument).
- K-T29 bridge half: instance rule (MK-57-instance) and one outbox for list/read/consume (MK-57-outbox-*). The S1 half (open record listed not live, temp swept) is the outbox test's, unchanged.

## Inertness (INV-10, AS-17)
- `SCHED_SYNC_OPEN` is still false; MainActivity untouched; the new ops use no `syncOpen` flag and work only when an install exists (sync, still dormant, is what creates it).
- withoutAnInstallEveryNewOperationRefusesOrReadsNothingAndCreatesNoFile (production bridge, real files): claim `unarmed`, noteAttempt/settle `not-owned`, claimState owned:false, recordOutcome `switch-off`, snapshot switchOn:false with null views, listOutcomes/resolveAbandoned empty rows, ack ok, outboxList empty, outboxRead `state`, outboxConsume `absent`; the temp dir has zero entries and the fault fs log is empty.
- SchedBridgeTest.theClaimsAndOutboxOperationsOnAnAbsentInstall...: same through the kit; the state there wires no outbox so outbox ops answer `other`; no file work. aThrowingStateAnswersEveryNewOperationOther...: every op answers `other`, log is the fixed `sched-bridge`, the exception text is not echoed.

## Deviations and decisions
1. **Extra refusal codes.** recordOutcome also answers `not-owned` (unregistered instance, the bridge rule) and passes `install-lost`/`due-*` like `claim`; a missing install answers `switch-off`. The plan lists five codes; these are additive. claimState and snapshot add `claims-unreadable`/`install-lost` or due codes only as the read problems they are.
2. **recordOutcome validates id, slot key and slotAt** (`bad-state`) so the `id|slot|slotAt` key stays injective in the persisted file; the plan names only the state check. The vectors pin it.
3. **claim arity.** `rev?` is "5 args without, 6 with (string or null)", since a positional optional cannot be omitted mid-list.
4. **Unregistered instance on claimState** answers owned:false, not `not-owned` (advisory read).
5. **Snapshot opaque rule** is per id: any unreadable row of the asked id makes that view opaque (conservative; TS reads non-run entries as opaque).
6. **outboxList** classifies every record on each call and then pages (uses `SchedOutbox.list`, S1). A names-only listing would need an S1 change; not done.
7. **encodeBase64** is a tiny pure-Kotlin encoder (minSdk 24 has no java.util.Base64); tested against the JDK for lengths 0..40 and 64 KiB.
8. No `sync` change; `SchedResult.Error` gained an optional third `cause`; `SchedResult.Fields` carries pre-encoded members (no nested decoding in the bridge).

## Existing diagnostics
Build prints the existing SchedSender.kt "initializer is redundant" warnings (S2) and earlier ones; no new warning from S4 files was seen in the tails I read; I did not scan the whole log.

## Not run
`pnpm check`, cargo, any device or release build; no runtime run of the bridge inside the WebView (JVM only; toCommand and the bridge are exercised in-process).

## Amendment requests
None.
