STATUS: DONE (S3 bridge implemented; full JVM module green; 30 mutants all killed)

## Summary
S3 channel ops are in: new SchedBridge.kt, sched commands/reply encoders in BridgeScope.kt, one new HostMessageListener branch, MainActivity wiring. Full `:app:testUniversalDebugUnitTest` = 892 tests, 0 failures, 1 skipped (the Windows-only production-rename row from S2). No git writes, no formatter. proguard-rules.pro and build.gradle.kts untouched (no new JavascriptInterface object). SchedRearm.kt and SchedState.kt were NOT edited (S2's afterClear(), SchedGraph and observeVisibility sufficed). SchedPlatform.kt not edited either (not in my write list), so `clearForLegacy` lives in SchedBridge.kt as `clearSchedForLegacy(...)`.

## Files (base src-tauri/gen/android/app/src; lines)
- main/.../SchedBridge.kt NEW 138 (LF, ASCII)
- main/.../BridgeScope.kt 444 (CRLF kept; +SchedCommand hierarchy, `"sched"` case, schedCommand(), SCHED_INSTANCE_MAX, SchedResult, encodeSchedReply)
- main/.../HostMessageListener.kt (CRLF kept; +constructor param `sched: SchedBridge`, +one `is BridgeCommand.SchedCommand` branch)
- main/.../MainActivity.kt (CRLF kept; listener branch: SchedAndroid.observeVisibility + newSchedBridge(); addSeparateHostObjects: clearSchedForLegacy(...); new newSchedBridge())
- test/.../SchedBridgeTest.kt NEW 316 (23 tests); BridgeScopeTest.kt +3 tests (65 total)
- Pre-existing edits preserved (git status before: AndroidManifest.xml modified, S1-S2 files untracked); mutant hashes of the four edited main files identical before and after.

## Page-facing protocol (for the S4 TS accessor)
Message: `{bridge:'sched', method, args, id?}` via hostRequest/hostPost. Reply to a request: `{id, method:'sched.<method>', ok:true|false, ...}`. hostRequest matches `sched.<method>` already (hostBridge.ts repliesTo).
- `incarnation` args [] , id REQUIRED -> `{ok:true, incarnation:'<32 hex>'}`
- `sync` args [patchJsonString], id REQUIRED -> `{ok:true, gen:<number>}` | `{ok:false, code, entry?}`. The patch is a JSON STRING (toCommand rejects nested values): `JSON.stringify({switch?:{on}, caps?, entries?:{[id]:Entry|null}, cancel?:[id]})`. `entry` is present only for `invalid-entry` and holds the offending entry id only.
- `clear` args [], id REQUIRED -> `{ok:true}` | `{ok:false, code:'io'}`
- `registerPage` args [instance string, 1..256 chars], id REQUIRED -> `{ok:true}`
- `rearm` args [], id OPTIONAL (hostPost = silent; hostRequest = answered `{ok:true}`) -> runs rearm(PAGE)
- `busy` args [JSON array string of conversation id strings], id OPTIONAL -> `{ok:true}`; replaces the whole busy set; non-array or a non-string element -> `{ok:false, code:'other'}`, set unchanged
- Codes (fixed): `dormant` (sync without a registered RunSender, no file touched; the B-2a production answer), `other` (malformed with id, Throwable on the worker, missing store, worker could not queue, bad busy text), `io`, and the S1 sync codes `install-lost`, `due-unreadable`, `due-newer`, `due-mismatched`, `bad-patch`, `invalid-entry`, `too-large`.
- A call without an integer id to incarnation/sync/clear/registerPage is DROPPED (no reply). An id that is present but not an integer drops rearm/busy too. Malformed args WITH an id -> `{ok:false, code:'other'}` with the request's method name.
- The page must treat `clear` ok:false and timeout as restore failure (A7); a `dormant` sync is the normal B-2a answer.

## Behaviour notes
- All blocking work runs on the sched worker (SchedBridge.request); the reply is posted to main by HostMessageListener. The sender never runs on the worker, so sync/clear answer while a sender is blocked (B7).
- sync: dormant check first (no FsOps call at all), else SchedDue.sync(text); on ok, contained rearm(SYNC), then the reply. A throwing rearm never changes the sync answer.
- clear: SchedDue.clear() then SchedRearm.afterClear() (also when the clear answers io: live runs are aborted either way); afterClear contained.
- registerPage: SchedState.registerPageInstance (sweeps) then rearm(PAGE).
- Main-frame/app-origin checks are the existing acceptsBridgeMessage in onPostMessage, unchanged and applied before any sched dispatch.
- LISTENER mode: SchedAndroid.observeVisibility(applicationContext) (idempotent, contained) then newSchedBridge() (lambdas over SchedAndroid.graph(applicationContext); graph build does no I/O). LEGACY mode (and the listener-registration-failed fallback, both go through addSeparateHostObjects): no sched object, clearSchedForLegacy posts due.clear() + afterClear() to the worker at page creation (MC-13602); absent directory creates nothing.

## Commands and results
- `$env:JAVA_HOME='C:\Users\yor42\.jdks\temurin-17.0.20'` in src-tauri/gen/android under pwsh 7: `.\gradlew.bat --no-daemon --console=plain :app:testUniversalDebugUnitTest --tests io.github.yor42.risutanium.SchedBridgeTest --tests io.github.yor42.risutanium.BridgeScopeTest` -> BUILD SUCCESSFUL (SchedBridgeTest 23, BridgeScopeTest 65, 0 failures).
- Same without `--tests` (full module) -> BUILD SUCCESSFUL, total 892, failures 0, skipped 1. Logs: impl4-full.txt, impl4-full2.txt.
- Not run: vitest, pnpm check (no TS touched); DV-B2a-1 device row (later).
- Only compiler warning is the pre-existing SOFT_INPUT_ADJUST_RESIZE deprecation in MainActivity.

## Mutants (harness mutants4.ps1, results mutant-results-impl4.txt and -run1.txt; each temp edit reverted, SHA-256 of the four edited main files identical before and after). All 30 KILLED; each line = first killing test(s)
- MB17 sync writes without a sender: SchedBridgeTest.syncWithoutASenderIsDormantAndTouchesNothing
- MB12 refusal echoes the patch text: aRefusedSyncAnswersTheFixedCodeAndNamesTheEntryOnly, aTextThatIsNotAPatchAnswersBadPatchWithoutEchoingIt
- refusal code replaced by other: same two
- sync does not rearm: aThrowingRearmAfterASyncNeverChangesTheSyncAnswer, syncWithASenderWritesAnswersTheGenerationAndRearms (+1)
- clear: afterClear before the clear: clearEmptiesTheDueCopyBeforeAfterClearRuns
- clear: afterClear skipped: clearAbortsEveryLiveRun, aClearThatFailsAnswersIoAndStillDropsTheLiveRuns, clearEmptiesTheDueCopyBeforeAfterClearRuns (4 failing; first attempt matched twice and was rerun with a unique pattern)
- clear: io answered ok: aClearThatFailsAnswersIoAndStillDropsTheLiveRuns
- E5 Throwable on the worker not contained: aThrowingHandlerAnswersOtherAndLogsOnlyTheFixedCode
- E5 error answers dropped: aRefusedSync..., aThrowingHandler..., aClearThatFails... (7 failing)
- E5 unqueued request not answered: aWorkerThatCannotQueueStillAnswersOther
- E5 malformed with id not answered: aMalformedCallWithAnIdAnswersOtherAndOneWithoutIsDroppedByToCommand
- E5 deliver failure not contained: aThrowingDeliverIsContained
- rearm failure after sync changes the answer: aThrowingRearmAfterASyncNeverChangesTheSyncAnswer
- busy appends instead of replacing; busy accepts a non-string element: busyReplacesTheWholeSetAndAMalformedTextChangesNothing
- registerPage does not register: registerPageRegistersTheInstanceAndRearms
- rearm op does not rearm: rearmIsAnsweredWithAnIdAndSilentWithout (+1)
- incarnation answers empty: incarnationAnswersTheProcessIncarnation
- B7 request runs on the calling thread: syncAndClearAnswerWhileASenderIsBlocked (thread-name assertion), aWorkerThatCannotQueueStillAnswersOther
- legacy: native copy not cleared; legacy: afterClear skipped: theLegacyPathClearsTheDueCopyAndDropsTheLiveRuns
- legacy: disarm call dropped from the activity; listener: observer registration dropped; legacy registers a sched object: theActivityWiresTheListenerBranchAndTheLegacyDisarm (source guard over MainActivity; the first is a compile-valid `listOf(` replacement)
- listener replies off the main thread: theListenerRunsASchedRequestOnTheWorkerAndRepliesOnTheMainThread (source guard)
- toCommand sched case dropped: BridgeScopeTest.schedRequestsNeedAnIdAndAMalformedOneIsAnswered, schedRearmAndBusy...
- rearm with a non-integer id accepted: BridgeScopeTest.schedRearmAndBusyWorkWithOrWithoutAnId
- sync without an id accepted: BridgeScopeTest.schedRequestsNeedAnIdAndAMalformedOneIsAnswered (+1)
- reply carries no ok flag: BridgeScopeTest.schedRepliesNameTheIdAndMethodAndCarryFixedCodes (+5)
- Mutant processes: one earlier harness launch was stopped by me (wrong timeout) after it mutated SchedBridge.kt; I restored it and verified the SHA-256 against the pre-mutation hash before relaunching.
- Not mutated: MB31 for the job service (S2 source guard); the page-origin check (existing acceptsBridgeMessage rows).

## Deviations / decisions
1. Command class named `SchedRearmNow` (not `SchedRearm`) to avoid shadowing the top-level class SchedRearm. `SchedMalformed` and a `SchedCommand` sealed parent were added so HostMessageListener needs one `when` branch.
2. rearm and busy accept an optional id (answered with one, silent without), rather than being strictly id-less; incarnation/sync/clear/registerPage require one.
3. `clearForLegacy` is the top-level `clearSchedForLegacy(...)` in SchedBridge.kt (SchedPlatform.kt not in my write list); the activity calls it from addSeparateHostObjects so the listener-registration-failure fallback is covered too.
4. clear runs afterClear() even when the clear answers `io`.
5. busy has no count or length cap; it only requires a JSON array of strings. registerPage instance bound 1..256 (SCHED_INSTANCE_MAX).
6. Reply `entry` member (offending entry id, JSON-escaped) is the only page text echoed; all else is fixed codes.
7. schedManifest.test.ts placement from impl3 is still open for the Orchestrator.

## Open questions
- Is echoing the invalid entry id (`entry`) acceptable under I-B1 "fixed codes only"? It is the page's own id, never logged. Drop it if the reviewer reads I-B1 strictly (one-line change in SchedBridge.sync plus two test assertions).
- DV-B2a-1 (Note 9 dormant row) and `pnpm check` remain with S4/Orchestrator.
