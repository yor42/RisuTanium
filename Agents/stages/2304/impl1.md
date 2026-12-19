STATUS: S1 IMPLEMENTED, tests green, all S1 mutants killed. Not reviewed. No git writes.

# B-2b1 S1 implementation report (b2b-impl1)

## Summary
- Worktree C:\Projects\RisuAI\.claude\worktrees\b2b (claude/b2b at 2c71d8c8e). The main checkout was not touched.
- First attempt was blocked by the write-scope hook (cwd resolved to the main checkout). It resumed after the grant, with no work lost.
- Nothing outside the allowed list was written. The only tracked files changed are `.gitattributes` (+1 line) and `reply_store.rs` (+138 lines, test module only).
- `SchedJson.kt` was edited temporarily for MK-2 and restored, hash-identical.

## Files (K/ = src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/, T/ = .../src/test/java/io/github/yor42/risutanium/)
| File | Lines | Content |
|---|---|---|
| K/OutboxFs.kt | ~111 | `OutboxFs`/`OutboxWriter` interfaces; `FileOutboxFs` (java.io, API 24 only, `dirSync` injected) |
| K/ReplyJson.kt | ~201 | ticket/end writer (serde_json compact form) and the strict reader |
| K/SchedOutbox.kt | ~490 | `SchedOutbox` (mutex, live set, open, list, classify, readRange, consume), `OutboxRecord`, `OutboxBodySink`, listing and result types |
| K/SchedVerdict.kt | ~79 | `SchedVerdict.of` (V1-V12) and `SchedRecordResolver` |
| T/SchedOutboxTest.kt | ~520 | also holds the shared helpers `FaultOutboxFs` and `OutboxKit` (the other S1 tests and S2 reuse them) |
| T/SchedOutboxRaceTest.kt | ~165 | |
| T/ReplyJsonTest.kt | ~126 | |
| T/SchedVerdictTest.kt | ~112 | |
| T/SchedRecordResolverTest.kt | ~123 | |
| resources/sched/outbox-reader-vectors.json | 55 | 44 cases, rust and kotlin columns |
| resources/sched/attempt-verdict-vectors.json | 37 | |
| resources/sched/token-carry-vectors.json | 33 | |
| resources/sched/outbox-v1/{done,failed-v7,stopped,dead,frozen-722}/ | 11 files | produced by the Rust `#[ignore]` producer; frozen-722 is a byte copy of the frozen fixture |
| src-tauri/src/reply_store.rs | +138 | test module only |
| .gitattributes | +1 | `.../sched/outbox-v1/** binary`, CRLF kept |

Line counts are from the final files and approximate (the Windows line counter is unreliable for a few of them).

- All new Kotlin files are LF with ASCII only. The Write tool turned some `\uXXXX` escapes into raw characters. I found them with a scan and restored the escapes (`\uFFFD` in ReplyJson, and U+2028, Korean and emoji in SchedOutboxTest). The final scan shows 0 non-ASCII characters in all nine files.
- reply_store.rs and .gitattributes are CRLF; I preserved that.
- The Rust diff has 0 non-ASCII characters.
- The generator for the three vector files is a scratch script outside the repository: `C:\Users\yor42\AppData\Local\Temp\risu-b2b\gen-vectors.mjs`. It is not committed. Edit its cases, not the JSON bytes.

## Commands and results
- `cargo fetch --locked --target aarch64-linux-android`, then `node .github/scripts/android-prepare.mjs` (gitignored outputs only): ok.
- Producer, run once on purpose: `cargo test --lib --locked write_outbox_v1_fixtures -- --ignored`. 1 passed, and the fixtures were written.
- `cargo test --lib --locked` (full): 1309 passed, 0 failed, 4 ignored.
  - The new tests are `outbox_fixtures_match_the_rust_producer` (compat guard), `outbox_frozen_copy_is_the_frozen_v1_fixture` and `outbox_reader_vectors_hold_the_rust_column` (K-T2r).
  - K-T2r failed once against my first draft. serde_json does not reject a lone surrogate inside an ignored (unknown) member, so Rust reads that case as incomplete. I recorded rust=`incomplete`, kotlin=`unreadable` for that case, which is legal under the implication.
- `.\gradlew.bat --no-daemon --console=plain :app:testUniversalDebugUnitTest` (JAVA_HOME temurin-17.0.20), full unit suite: BUILD SUCCESSFUL, 941 tests, 0 failures, 1 skipped (an existing skip).
- Only the filtered S1 classes were run during mutants: 48 tests.
  - SchedOutboxTest 22
  - SchedOutboxRaceTest 4
  - ReplyJsonTest 6
  - SchedVerdictTest 6
  - SchedRecordResolverTest 10

## Red-before-green record
- The first Gradle run of the S1 tests had 3 failing tests. All three were mistakes in my test code or helper code:
  1. `deleteRecursively` raced against a concurrent removal. I replaced it with a symlink-safe `deleteTree` in `FileOutboxFs.removeTree`.
  2. A test key that was not actually invalid.
  3. A too-high case-count assertion.
- The Rust `outbox_reader_vectors_hold_the_rust_column` test failed on the first run (the lone-surrogate case), as described above.
- Each row is shown red against a mutant of the real code (table below). I did not write stubs first; the mutant runs are the red evidence.

## Mutants
Each ran as a temporary edit to the real file under the filtered S1 tests. The file was restored in a `finally`, and hashes were verified identical afterwards for SchedOutbox.kt, SchedVerdict.kt, SchedJson.kt and ReplyJson.kt. Logs: `logs\mutants.txt` and `logs\mutants2.txt` in the same folder.

| Mutant | Edit | Killed by | Result |
|---|---|---|---|
| MK-1 | `\n` escape removed | ReplyJsonTest.theWriterEscapesLikeSerdeJson; SchedOutboxTest.theWriterReproducesTheRustProducedFixtureBytes | killed |
| MK-2 | duplicate member accepted (SchedJson) | ReplyJsonTest.theTicketReaderRejectsWhatSerdeRejects; SchedJsonTest.duplicateKeyIsUnreadable; SchedOutboxTest.theReaderMatchesTheKotlinColumnOfEveryVector | killed |
| MK-3 | body size mismatch accepted | SchedOutboxTest.theReaderMatchesTheKotlinColumnOfEveryVector | killed |
| MK-5 | no r-dir fsync | SchedOutboxTest.openFlushesTheTicketThenTheRecordDirectoryThenTheRecordsDirectory; ...aFaultAtAnyStepOfOpenRefusesAsStoreAndLeavesNothing | killed |
| MK-14b / 43b | consume allows an unreadable or newer record | SchedOutboxTest.anUnreadableOrNewerRecordIsHeldAndNeverConsumed | killed (one edit covers both ids) |
| MK-18 | key inserted after the ticket | SchedOutboxRaceTest.aListingDuringTheGapAfterMkdirsSeesALiveRecordAndLeavesItAlone; ...concurrentOpensListingsAndConsumesLoseNothing | killed |
| MK-19 | consume without the shared mutex | SchedOutboxRaceTest.aConsumeBlockedAfterItsLiveCheckKeepsAnOpenOfTheSameKeyOut; ...concurrentOpensListingsAndConsumesLoseNothing | killed |
| MK-31 | parked.json and part.bin accepted | SchedOutboxTest.theReaderMatchesTheKotlinColumnOfEveryVector | killed |
| MK-32 | bodyBytes on a failed end | SchedOutboxTest.theWriterReproducesTheRustProducedFixtureBytes; ...anEndCarriesOnlyTheMembersItsOutcomeAllows | killed |
| MK-34 | fraction or exponent integer accepted | ReplyJsonTest (both reader tests); SchedOutboxTest.theReaderMatchesTheKotlinColumnOfEveryVector | killed |
| MK-35 | 529 not retryable | SchedVerdictTest.onlyTheNamedStatusesAndAConnectFailureRetry; ...everyVerdictVectorGivesItsRowClassAndReason | killed |
| MK-36 | 402 retryable | same two tests | killed |
| MK-37 | success narrowed to 200 | SchedVerdictTest.everyVerdictVectorGivesItsRowClassAndReason | killed |
| MK-38 | resolver checks the last attempt only | SchedRecordResolverTest (3 tests) | killed |
| MK-45b | readRange serves non-V1 | SchedOutboxTest.readRangeServesOnlyAFinishedV1Record | killed |
| MK-47 | nonce check removed | SchedOutboxTest (3 tests) | killed |
| MK-57 | list ignores the live set | SchedOutboxRaceTest (2 tests); SchedOutboxTest.anOpenRecordIsLiveAndItsTempIsNotSwept | killed |
| own S1a | a non-done end keeps body.bin | SchedOutboxTest.aNonDoneEndLeavesOnlyTheTicketAndTheEnd | killed |
| own S1b | resolver treats an IO failure as OTHER | SchedRecordResolverTest.aReadFailureOrAnExceptionIsUnknown | killed |
| own S1c | lone surrogate written raw | ReplyJsonTest.aLoneSurrogateIsWrittenAsTheReplacementCharacter; SchedOutboxTest.aBlobWithALoneSurrogateIsStillReadable | killed |
| own S1d | a body finalise failure ignored | SchedOutboxTest.aFailureWhileFinalisingTheBodyIsAStoreFailureAndLeavesNoDoneEnd | killed |

- Survived: none.
- MK-1, 2, 3, 31, 34, 47 and K-T2r are also covered by the vector file. The Rust side was shown red by the lone-surrogate case before I corrected that case's rust column.
- No Rust-side mutant was run. K-T2r is a compat guard, not a reproducer.

## Test-row mapping
| Row | Test |
|---|---|
| K-T1 | SchedOutboxTest `theWriterReproducesTheRustProducedFixtureBytes`, `theFixturesReadAsTheirCases`, `anEndCarriesOnlyTheMembersItsOutcomeAllows` |
| K-T2 | `theReaderMatchesTheKotlinColumnOfEveryVector` |
| K-T2r | Rust `outbox_*` tests |
| K-T4 | `openFlushes...`, `aFaultAtAnyStepOfOpen...`, body fault tests |
| K-T5 | `everyVerdictVectorGivesItsRowClassAndReason` |
| K-T6 | SchedRecordResolverTest |
| K-T16 | `listingAnAbsentRootCreatesNothing` |
| K-T19 | `readRangeServesOnlyAFinishedV1Record` |
| K-T20 | `anUnreadableOrNewerRecordIsHeldAndNeverConsumed` |
| K-T22a / b | SchedOutboxRaceTest |
| K-T23 | `theVerdictIsTotal` |
| K-T29 | `anOpenRecordIsLiveAndItsTempIsNotSwept` (the one-instance bridge half is S4) |
| token-carry file | `theTokenCarryVectorsFollowTheirOwnRule` checks the file's own arithmetic only; K-T10 consumes it in S2 |

## Decisions made where the plan left room (R5-E items and others)
1. **R5-E5.**
   - The body is finalised inside `OutboxBodySink.finish()` (fsync, close, rename to body.bin, syncDir). A failure there is `STORE_FAIL` (E10), so the transport must call `finish()` before it builds `Body(MINUS_ONE)`.
   - A directory flush that fails after the rename is tolerated, as in Rust.
   - `writeEnd(done)` returns false and writes nothing when the body is not finalised.
   - A non-done `writeEnd` removes the writer temp and any finalised body.bin first, so the record has the fixture shape: ticket plus end only.
2. **R5-E6 surrogate.** The writer replaces a lone surrogate with U+FFFD. The reader rejects a lone surrogate anywhere in the document, including unknown members.
3. **R5-E6 lock order.** The outbox mutex is never held while taking the SchedState store lock, and nothing here takes the store lock. The resolver runs without it. This is stated in the SchedOutbox header comment. S4's bridge ops must keep it.
4. **R5-E6, E3 fallback and K-T32 t9.** These are S2 items. The V8 default reason is `stopped` (the verdict vector says so), so E3's no-cause cell has a settle reason.
5. **Writer-side member enforcement** (my addition, made so the fixture shape holds):
   - bodyBytes only for done.
   - status is never written for stopped.
   - detail only for failed.
   - done carries no error.
   - An `error` outside the fixed code set is written as `"io"`, so no free text reaches end.json (INV-5, MK-9).
6. **V8 reason.** `SchedVerdict.of` returns reason `stopped` for V8. The sender replaces it from the stop cause (BOUND gives `interrupted (bound)`).
7. **V12 reason.** `of(null, reason)` gives `record (<reason>)`, and `of(null, null)` gives `prepare`.
8. **Resolver rule.** Any V1 gives SUCCESS first. Otherwise a live record or an IO failure gives UNKNOWN. Otherwise OTHER. An unreadable record is held and counts as OTHER.
9. **Transient read errors.** An IOException while reading is `OutboxLookup.IoFailure` (resolver UNKNOWN; consume and readRange refuse with `io`). In `list()` such a record shows as UNREADABLE with problem `io`. Only parse and shape failures are held as unreadable.
10. **ReplyJson** reuses `SchedJson.parse`. It inherits SchedJson's depth limit (64) and 16 MiB size limit, which are stricter than Rust.
11. **Reader strictness beyond Rust** (all recorded as kotlin-column differences in the vector file):
    - any extra file;
    - a missing optional member;
    - a visibility outside the three values;
    - u64 values above i64.
12. **Problem codes** (fixed, for the listing): `no-ticket`, `stray-file`, `ticket-unreadable`, `ticket-version`, `ticket-key`, `end-unreadable`, `end-version`, `done-body`, `io`.
13. **`afterLiveCheck`** runs under the mutex in list (per record), classify, readRange and consume, never in `open`. The writer-side barrier is the `afterMkdirs` hook of the test fault fs.
14. **Test helpers.** `FaultOutboxFs`, `OutboxKit` and `testDirSync` are top-level in SchedOutboxTest.kt and are intended for reuse by S2 tests (same package).

## Deviations from the plan
- None to behaviour.
- K-T22b has one short fixed wait of 300 ms. It only checks, in the passing direction, that the open is still blocked. A broken hold finishes the open early and also fails the assertions that follow. Comments say so.
- The token-carry vector file's format is mine, because the plan gave none. Fields:
  - `variants[{result, cost}]` and `sequences[{attempts, gateAfterLast, gateCarried, settleUsed, dayTotal}]`.
  - Result names: `NoCall`, `NotConnected`, `NoHead`, `SelfStopped:<POINT>` and `Body:<END>`.
  - S2's K-T10 should consume it and may extend it. The TS port reads the same file.

## For S2-S4
- **S3 wiring.**
  - `SchedOutbox.rootUnder(noBackupDir)` gives the root, and the constructor is `SchedOutbox(fs, root, nonce, clock, tempName?, afterLiveCheck?)`.
  - The nonce is `SchedState.incarnation`.
  - `SchedState.kt` was not touched; S3 needs a field or factory for the one per-process instance.
  - Production fs: `FileOutboxFs { AndroidDirSync.sync(it) }`. Register the resolver as `SchedRecordResolver(outbox)`.
- **Sender, S2.**
  - `open()` returns `Opened(record)` or `Refused(code)`, where code is one of invalid-key, blob-too-large, exists, store. A refusal settles as `record (<code>)`.
  - Always `record.close()` in a `finally` after the end write; close releases the live key. Classify afterwards.
  - Use `record.openBody()`, then `sink.write(buf, off, len)` (OK, CAP or STORE_FAIL), then `sink.finish()` before building `Body(MINUS_ONE)`; map CAP to E9 and STORE_FAIL (from write or finish) to E10.
  - `writeEnd(OutboxEnd(outcome, status, detail, error, visibility))` returns false when nothing was written. That gives V9 `record (no end)` and no notice.
  - The verdict is `SchedVerdict.of(lookup.listing, reason)`, and only from a `Found` lookup. `Absent`, `Invalid` and `IoFailure` mean no listing (V12).
- **Bridge ops, S4.**
  - `list()`, `classify`, `readRange` and `consume` are ready.
  - `OutboxListing.problem` is a fixed code.
  - `consume`'s `Removed(flushed)` carries the flush flag.
- **FileOutboxFs.rename** refuses an existing target. The writer never renames over a file.
- **Gradle.** The S1 tests need no Android classes and run in the same unit-test task.
- **CI.** K-T2r runs in `cargo test --lib --locked` for any PR touching `src-tauri/**`. The three Rust tests need the committed resources. They read `CARGO_MANIFEST_DIR/gen/android/app/src/test/resources/sched`.
- **Review focus (critical contracts).**
  - open order and the live-set insertion before mkdir;
  - consume's single mutex hold;
  - the reader's strictness against Rust (the vector file's kotlin versus rust columns);
  - the end-writer's member enforcement.

## Assumptions and omissions
- The Windows host cannot fsync a directory, so `testDirSync` is a no-op there. The order of fsync calls is asserted through the fault log, not durability.
- Not run: any Android-device or release build, and the pnpm suites (not relevant to S1).
- No amendment requests. `SchedState.kt` was not needed for S1; the wiring is S3's, as the brief said.
