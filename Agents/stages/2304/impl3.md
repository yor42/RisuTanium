STATUS: S3 IMPLEMENTED, full suite green, all S3 mutants killed. Not reviewed. No git writes.

# B-2b1 S3 implementation report (b2b-impl3)

## Summary
- Worktree C:\Projects\RisuAI\.claude\worktrees\b2b (claude/b2b, base 2c71d8c8e, S1 and S2 kept uncommitted). The main checkout was not touched.
- Only granted files were written (plus scratch under %TEMP%\risu-b2b\s3). SchedSender.kt was edited only as a temporary scratch mutation (MK-24, 50, 52, 53, 62), restored with identical hash; it has no net change from S2. SchedNotice.kt was not touched.
- Full suite: `.\gradlew.bat --no-daemon --console=plain :app:testUniversalDebugUnitTest` (JAVA_HOME temurin-17.0.20, cwd src-tauri\gen\android): BUILD SUCCESSFUL, 1067 tests, 0 failures, 0 errors, 1 skipped (existing). S2 ended at 1044, so S3 adds 23. `pnpm check` and cargo were not run (no TS or Rust change).

## Files and lines (K = main/java/io/github/yor42/risutanium/, T = test/java/io/github/yor42/risutanium/)
| File | Lines | Note |
|---|---|---|
| K/SchedNotifier.kt (new, LF, ASCII) | 104 | channel `scheduled_runs_v1`, id 7423, `SchedNoticePlan`/`schedNoticePlan`, `schedNoticeAllowed`, `SchedNotifier : SchedNotice` |
| K/SchedState.kt (CRLF kept) | +44 (S3 part) | `outbox` ctor param, `SchedWiring`, `schedStateWith`, header comment |
| K/SchedExecutor.kt (CRLF kept) | +20/-4 | RunContext fields, caps read, `stopped` mapping, header comment |
| K/SchedBridge.kt (CRLF kept) | +9/-2 | `SCHED_SYNC_OPEN = false`, `syncOpen` ctor param, dormant check |
| K/SchedPlatform.kt (CRLF kept) | +16/-1 | graph factory uses `schedStateWith`; vault adapter; visibility holder |
| main/res/values/strings.xml (CRLF kept) | +2 | `sched_channel_name`, `sched_channel_description` |
| T/SchedNotifierPolicyTest.kt (new) | 175 | 12 tests, K-T13 |
| T/SchedRegistrationTest.kt (new) | 179 | 6 tests, K-T15 and AS-17 |
| T/SchedBridgeTest.kt (CRLF kept) | +30 | `syncOpen = true` in the kit, K-T25, K-T25b |
| T/SchedExecutorTest.kt (CRLF kept) | +80 | K-T14 and context pass-through |

Shell writes: to keep CRLF I changed the existing granted files (SchedState, SchedExecutor, SchedBridge, SchedPlatform, strings.xml, SchedBridgeTest, SchedExecutorTest) with a PowerShell exact-text replace (scratch helper edit.ps1; each replace asserted exactly one match). I also used a PowerShell replace on my own new SchedNotifierPolicyTest.kt and SchedRegistrationTest.kt (a path fix and a refactor). No non-granted file was written by any route. CR counts equal LF counts in every CRLF file afterwards; the new Kotlin is LF and ASCII-only.

## Design as built
- **Notifier (R5).** `SchedNotifier(context)` implements `SchedNotice`. `allowed()` = `schedNoticeAllowed(areNotificationsEnabled, SDK_INT, channelImportance)`; unreadable state counts as not allowed. `post()` creates the channel (IMPORTANCE_DEFAULT, created here, never at graph build), re-checks `allowed()` (the channel's importance is only readable once it exists), builds a `VISIBILITY_PRIVATE` notification titled by the entry's `notice.title`, with `setPublicVersion` carrying only `notice.publicTitle`; empty text falls back to app_name. No body, icon `ic_stat_risutanium`, autoCancel, tag = record key, id 7423, tap opens the launch intent. Not gated on the reply opt-in. It does not catch: the sender already wraps `post` and logs `sched-notice` (S2).
- **Registration (R6).** `schedStateWith(fs, outboxFs, dir, base64, wire, clock, incarnation, lock)` is pure: it builds one `SchedOutbox` (nonce = incarnation, `rootUnder(dir)`), the `SchedState` (new last ctor param `outbox`), registers `SchedSender(state, outbox, wire.vault, wire.visible, wire.transport, wire.notice, log = wire.log)` and `SchedRecordResolver(outbox)`. `SchedWiring(vault: () -> SchedVault, visible, notice, transport, log)` carries lazy ports. In `SchedAndroid.graph` the vault is `{ SchedVault { VaultService.shared.policy.unwrap(it) } }`, so `VaultService.shared` and the Keystore are touched only when a send asks.
- **Dormancy.** `const val SCHED_SYNC_OPEN = false` and `SchedBridge(..., syncOpen: Boolean = SCHED_SYNC_OPEN)` as the last parameter; `sync` answers `dormant` when `runSender == null || !syncOpen`. MainActivity is unchanged and does not pass `syncOpen`.
- **Executor.** `runOne` reads the pick and the caps in one store-lock hold (the caps from the same `DueRead.Ready`, `SchedCapsReader.of(null)` as the fallback), takes the claim time once (`claimedAt`, used for the claim and for `startedAt`), and passes id, slot key, slot at, claim time and caps into `RunContext` (the S2 amendment). A normal return of `failed` with reason exactly `stopped` is settled `interrupted (system)` only when `scope.systemStop` is set; every other outcome is kept.

## Strings (English only; translator writes the rest)
Added to values/strings.xml:
- `sched_channel_name` = "Scheduled replies"
- `sched_channel_description` = "A scheduled reply finished while the app was in the background."
Non-English key names for the translator (OI-F: confirm the folders; the res tree has values, values-ko, values-night only): `sched_channel_name`, `sched_channel_description`. values-night has no strings.xml entries for the reply keys, so it is probably not a translation folder; I did not check further.

## Red before green (mutants, the evidence per row)
Runner: %TEMP%\risu-b2b\s3\mut.ps1, log mutants-log.txt. Each mutant is a scratch edit of the real file, restored in a `finally`, hash compared after every restore (all True). Each run executed SchedNotifierPolicyTest, SchedRegistrationTest, SchedBridgeTest, SchedExecutorTest and SchedSenderTest (109 tests), cwd checked, and "tests ran" is required before a result is read. BASE (no edit) was green (SURVIVED = passes, as expected).
| Mutant | Edit | Killed by |
|---|---|---|
| MK-10 | importance NONE ignored (`schedNoticeAllowed`) | SchedNotifierPolicyTest.aSwitchedOffChannelOrAppNeverAllowsANotice |
| MK-11 | `stopped` mapped without the systemStop check | SchedExecutorTest.aStoppedReplyAfterAClearKeepsStopped |
| MK-54 | every failed reason mapped under systemStop | SchedExecutorTest.everyOtherOutcomeIsKeptWhenOnStopJobArrivesAfterIt (AS-11b `http 402` kept) |
| MK-12 | sender not registered | SchedRegistrationTest (3 tests incl. the AS-17 test) |
| MK-12b | resolver not registered | SchedRegistrationTest (3 tests) |
| MK-30 | vault resolved at registration (`wire.vault.also { it() }`) | SchedRegistrationTest.theRegisteredSenderUsesTheWiredPortsAndResolvesTheVaultAtSendTime and buildingTheStateTouchesNoFileAndNoPort |
| MK-23 | `SCHED_SYNC_OPEN = true` | SchedBridgeTest.aProductionBuiltBridgeWithASenderAnswersDormantAndCreatesNoFile and SchedRegistrationTest AS-17 test |
| own-bridge | `!syncOpen` check removed | the same two tests |
| own-outbox-null | state built with no outbox | SchedRegistrationTest (2 tests) |
| own-vis | wired visibility ignored | SchedRegistrationTest.theRegisteredSenderReadsTheWiredVisibility |
| own-slot / own-claimedAt / own-caps | the executor passes the inert defaults | SchedExecutorTest.theContextCarriesTheClaimedOccurrenceAndTheCaps (each) |
| MK-62 | notice checks only `abort`, not MARK/BOUND (`stop.poll`) | SchedNotifierPolicyTest.aMarkAfterTheV1End... and theBoundReachedAfterTheV1End... |
| MK-24 | notice posted under ABORT (stopSet false) | the two above, plus SchedSenderTest r18, r26 and others |
| MK-50 | notice on a non-V1 verdict | SchedNotifierPolicyTest.noVerdictOtherThanV1Posts, SchedSenderTest r3, r15, r28 |
| MK-51 | public version carries the title | SchedNotifierPolicyTest.thePlanKeepsTheTitleOutOfThePublicVersion |
| MK-52 | notice when visible | SchedNotifierPolicyTest.aVisiblePageGetsNoNotice, SchedRegistrationTest, SchedSenderTest r24 |
| MK-53 | a throwing post changes the outcome | SchedNotifierPolicyTest.aThrowingPostNeverChangesTheOutcome, SchedSenderTest r24b |
- Survived: none. Compile errors: none. Hash mismatches: none.
- **Not mutated on the real file:** MK-23b (production `newSchedBridge` passes `syncOpen`): MainActivity.kt is not on the allowed list. I ran the K-T25b slice logic in memory instead (scratch k25b.mjs): the real construction text has no `syncOpen`; the same text with `syncOpen = true` appended does, so `assertFalse(construction.contains("syncOpen"))` would fail. This is an execution of the string logic, not of the Gradle test against a mutated file.
- **shouldPost itself** (SchedNotice.kt) was not mutated (not on the allowed list). The truth-table test pins it; MK-52 and MK-62 were killed through the sender call site instead.
- The red-before-green for the test rows is the mutant table. No stubs were written first; all first compile and test runs of the new tests were green.

## Inertness proof (INV-10, AS-17)
- SchedBridgeTest.aProductionBuiltBridgeWithASenderAnswersDormantAndCreatesNoFile: a bridge built with the five production arguments (no `syncOpen`), sender registered on a real state, answers `{"id":70,"method":"sched.sync","ok":false,"code":"dormant"}`; `noFileWork()` true, the fake fs log is empty, the sched dir does not exist, no rearm event.
- SchedRegistrationTest.aProductionBuiltBridgeOverTheRegisteredStateAnswersDormantAndLeavesNoFile: a state from `schedStateWith` (real FileFsOps, FileOutboxFs) in a temp dir, sender registered, same bridge, same answer; the temp dir has zero entries afterwards (no sched dir, no install.json, no outbox), no rearm.
- SchedRegistrationTest.buildingTheStateTouchesNoFileAndNoPort: building the state creates nothing and calls no vault, notifier or transport.
- MK-23 and own-bridge turn both red (above).
- B-2a's sync tests keep running: the kit's bridge passes `syncOpen = true` (K-T31); the one test that expected a missing sender (`syncWithoutASenderIsDormantAndTouchesNothing`) is unchanged and passes.

## Deviations and decisions
1. **`SchedWiring` and the signature.** The plan's `wire` is a `SchedWiring` of lazy ports (vault supplier, visible, notice, transport, log). `schedStateWith` has three extra defaulted parameters (clock, incarnation, lock) as test seams. The state's outbox is a new defaulted last constructor parameter of `SchedState` (null where no outbox is wired); existing constructor calls are unchanged.
2. **Visibility fallback.** The graph's `visible` for the sender is `visibilityRef.get()?.visible ?: true` (fail-safe: no notice) because the state factory runs before the visibility object exists; the sender only reads it at send time, after `graph()` has set it.
3. **Post re-check.** `post()` checks `allowed()` again after creating the channel, because the channel's importance can only be read once the channel exists (the sender's earlier check sees an unknown importance as allowed).
4. **Caps read.** `runOne` reads the due file a second time inside the same lock hold to get the caps (`SchedCandidate`, in SchedRearm.kt, carries none and is not on the list). Same hold, so the pick and the caps agree.
5. **Builder seam.** The Android notification cannot run on the JVM, so K-T13's builder is the pure `schedNoticePlan` (titles, tag, id, channel). The private/public/no-body calls are pinned by a source guard (`theNotifierIsPrivateHasNoBodyAndIsNotGatedOnTheReplyOptIn`, comments stripped, tests for `setVisibility(VISIBILITY_PRIVATE)`, `setPublicVersion(`, IMPORTANCE_DEFAULT, no `optedIn`, no `ReplyNotifier`, no `setContentText`, no `setStyle`, and the two string keys). A source guard is weaker than an executed builder; a device check of the real notification (K-D) remains for B-2b2 or the device rows.
6. **Executor `stopped` rule.** Only the exact reason `stopped` is rewritten, and only on a normal return of state `failed`; the throw path already had this mapping. The settle tokens of the outcome are kept (tested).
7. **Notification tap.** The notice opens the app's launch intent (FLAG_IMMUTABLE, no extras). The plan names no target; a chat deep link is B-2b2's decision.
8. **Header comment edits** in SchedState.kt, SchedExecutor.kt and SchedBridge.kt describe the new behaviour (no line numbers, no history).

## Existing diagnostics
- The build prints existing Kotlin warnings (MainActivity SOFT_INPUT_ADJUST_RESIZE; SchedSender.kt "initializer is redundant" for `result` and `causeAtEnd` from S2; SchedSenderTest unused parameter). No new warnings from S3 files were seen in the output tails I read; I did not scan the whole log.

## Notes for S4 and B-2b2
- `SchedState.outbox` is the one per-process `SchedOutbox?` (non-null in production). S4's bridge ops use it and must keep the lock order (the outbox mutex is never held while taking `state.lock`). The SchedBridge constructor has no outbox parameter yet; S4 can read `state.outbox` inside `request { }`.
- `SchedBridge` takes `syncOpen` as its last constructor parameter; S4's new commands do not need it. B-2b2 flips `SCHED_SYNC_OPEN` and must update `aProductionBuiltBridge...` (two tests) and the K-T25b text guard.
- `SchedAndroid.graph` is the only place that wires the sender; the notifier is created per process, and the channel appears at the first post.
- For the translator: keys `sched_channel_name` and `sched_channel_description` (values/ only so far).
- `RunContext.startedAt` is the claim time (= the row's `at`).

## Not run
- `pnpm check`, cargo, any device or release build, any Android runtime run of the notifier (JVM only).
