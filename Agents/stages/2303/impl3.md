STATUS: DONE WITH ONE FILE NOT WRITTEN (schedManifest.test.ts: path conflict, see Deviations)

## Summary
S2 platform shell implemented. JVM: full `:app:testUniversalDebugUnitTest` = 866 tests, 0 failures, 1 skipped (Windows-only production rename-over-existing). Sched* filtered run also green. 45 mutants, all killed; sources hash-identical afterwards.

## Files (base src-tauri/gen/android/app/src; lines)
- main: SchedRearm.kt 168, SchedPlatform.kt 349, SchedExecutor.kt 152, SchedJobService.kt 38, SchedAlarmReceiver.kt 32, BootRearmReceiver.kt 67 (RearmRegistry inside)
- main edited: SchedState.kt +4 (liveAborts set + import); AndroidManifest.xml +22 (CRLF kept, bareLF 0, build comments untouched, parses as XML)
- test: SchedExecutorTest 319, SchedRearmTest 450 (holds FakeAlarmPort/FakeJobPort/RearmKit), SchedPlatformTest 174, SchedContainmentTest 238, SchedApiLevelTest 40
- Scratch draft, NOT in repo: C:\Users\yor42\AppData\Local\Temp\risu-b2a\schedManifest.test.ts.draft (unrun)

## Commands
- `JAVA_HOME=C:\Users\yor42\.jdks\temurin-17.0.20`, in src-tauri/gen/android: `.\gradlew.bat --no-daemon --console=plain :app:testUniversalDebugUnitTest --tests "io.github.yor42.risutanium.Sched*"` -> BUILD SUCCESSFUL (new classes: ApiLevel 3, Containment 14, Executor 16, Platform 9 (1 skipped), Rearm 25).
- Same without `--tests` -> BUILD SUCCESSFUL, total 866, fail 0, skip 1.
- Not run: vitest (file not written), pnpm check (no TS touched), device row DV-B2a-1.

## Mutants (harness mutants3.ps1 under pwsh; temp edits, reverted; hash compare before/after: no diff)
All KILLED (first killing test): MS21 visible claim (Executor.aVisibleAppDefersWithoutAClaim); busy ignored (aBusyConversation...); MB1 no-sender claim (withoutASender...); MB9a examined ignored (anExaminedOccurrenceIsExcluded); MB9b no-sender not examined (withoutASender...); MB32 due-now alarm only (14 failing); MB35 no alarm when enqueue skipped (aSyncRearmWhileARunIsLive..., aLiveRunOrATracked...); MB36 backstop at target (6 failing); MB7a runLive not consulted; MB7b tracked not consulted; MB7c runLive not set (theLiveFlagIsSetBeforeTheHandOff); MB7d not cleared (10 failing); MB28 deadline in fallback (everyJobSpec...); MB29a exception escapes (aThrowingPortOnTheAlarmPath...); MB29b no backoff; MB34a/b expedited hard-coded / ignores job flag (theContextsExpeditedFlag...); expedited level 30; MB6 clear cancels running job; clear no abort; live abort not registered (aClearAborts...); MB11a alarm under lock (aClearCancelsAPending...); MB11b sender under lock (sender asserts lock free); MB10 rearm creates file on absent dir (aBootRearmOnAnEmptyDirectory...); HIDE not clearing deferral; BOOT no sweep; MB31 sender on worker (source guard theJobServiceRunsOnADedicatedThread...); MB30a registry stops rest; MB30b finish skipped (theReceiverFlowFinishesAfterTheTaskEnds...); MB8 action check removed; MB37 alarm receiver bypasses rearm(ALARM) (source guard); MB44 day key java.time (SchedApiLevelTest); system stop settles as error; claimed floor ignored; before-arm slot a target; MB15 grace edge exclusive; backoff ignored; JOB_END not posted; MS14a/b/c alarm receiver exported / service exported / PendingIntent mutable; service without BIND_JOB_SERVICE; boot receiver not exported; MY_PACKAGE_REPLACED dropped; boot permission dropped (the last six via SchedPlatformTest's Kotlin manifest parse of the source manifest).
Not mutated: MS1 (no code path can call the sender before claim returns; structural, asserted by theSenderStartsOnlyAfterTheGrantIsOnDiskAndLive), MB31 only by source guard (Android class cannot run on JVM).

## Checklist (brief items)
- F1 rearm: target <= now enqueues/skips and sets alarm now+60 s (T35, T36 a/b/c); enqueue guard on runLive/tracked.
- Alarm: setAndAllowWhileIdle RTC_WAKEUP, explicit, FLAG_IMMUTABLE, request code 0, data URI only; receiver posts rearm(ALARM), goAsync finishes in finally.
- J: HostJobIds.SCHED_RUN 23031 (23100-23199 reserved); jobSpecFor: network ANY, persisted false, no extras, no deadline; expedited iff sdk >= 31; fallback plain; build/schedule exceptions contained, 5-min backoff; isExpeditedJob read in SchedJobService, expedited = sdk>=31 && flag.
- Visible check before claim (ProcessLifecycleOwner observer, seed then addObserver; registered from onStartJob, idempotent `SchedAndroid.observeVisibility`, MainActivity wiring is S3), 5-min deferral; busy via state.busy and entry conversationId.
- B1: no sender -> examined, no claim, no write. B6: Throwable contained in both receivers, job callbacks, worker tasks, observer; logs are fixed SCHED_LOG_* codes only. B7: job thread, runLive atomic outside lock, set in begin() before handoff.
- E6 settle: normal return -> sender outcome; throw -> failed "interrupted (error)", after onStopJob "interrupted (system)", after clear abort "stopped".
- MC-13601: boot receiver handles BOOT_COMPLETED and MY_PACKAGE_REPLACED, reads no extras, posts nothing, starts no send. minSdk 24 guard SchedApiLevelTest.

## Deviations / decisions
1. schedManifest.test.ts NOT written: `src/ts/android/tests/` does not exist; the precedent (launchOptions.test.ts and all android tests) sits directly in `src/ts/android/`. Per the brief I stopped that file and report it; the Orchestrator should say whether to place `src/ts/android/schedManifest.test.ts` (draft in scratch, jsdom DOMParser over the source manifest). Its rows are covered meanwhile by SchedPlatformTest (Kotlin XML parse of the same source manifest).
2. Visible/busy check precedes the no-sender check (plan order); with no sender and a visible app the occurrence defers once, then is examined.
3. Target excludes slots before `arm.at` (claim would refuse `before-arm`); target reads claim-row floors by parsing claims-v1 directly in SchedTarget (SchedClaims has no row accessor); unreadable claims file reads as no floors (claim then refuses and the occurrence is examined). A row with unreadable slotAt blocks its id.
4. Settle reason strings are mine: "interrupted (error)", "interrupted (system)", "stopped" (state failed). Sender returning a non-terminal state settles as error.
5. `afterClear()` (SchedRearm) is the post-clear step for S3: abort live flags, cancel pending job only if not runLive, clear examined/deferred, cancel alarm, rearm(CLEAR). Bridge must call it on the worker after `SchedDue.clear()`.
6. SchedState got `liveAborts` (minimal wiring). Visibility observer, SchedGraph, SchedAndroid.graph(context) are the entry points S3 uses (`graph.post(reason)`, `SchedAndroid.observeVisibility`). No MainActivity edit.
7. gradle mutant harness must run under pwsh 7 (powershell.exe 5.1 turns gradle stderr into errors); first attempt aborted with no source change (hash checked).

## Open questions
- Placement of the manifest vitest file (item 1). DV-B2a-1 device row and `pnpm check` still owed by later stages/Orchestrator.
