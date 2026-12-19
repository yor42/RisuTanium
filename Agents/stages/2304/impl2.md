STATUS: S2 IMPLEMENTED, tests green, all mutants killed. Not reviewed. No git writes.

# B-2b1 S2 implementation report (b2b-impl2)

## Summary
- Worktree C:\Projects\RisuAI\.claude\worktrees\b2b (claude/b2b, base 2c71d8c8e, S1 kept uncommitted). The main checkout was not touched.
- Wrote only files on the allowed list (plus scratch under %TEMP%\risu-b2b). SchedExecutor.kt, SchedOutbox.kt, SchedOutboxTest.kt and every other file were not edited. Mutant runs edited SchedOutbox.kt once (MK-45) as a temporary scratch mutation; restored, hash identical.
- Full suite: `.\gradlew.bat --no-daemon --console=plain :app:testUniversalDebugUnitTest` (JAVA_HOME temurin-17.0.20): BUILD SUCCESSFUL, 1044 tests, 0 failures, 1 skipped (the existing skip). S1 ended at 941, so S2 adds 103 tests. `pnpm check` and cargo were not run (no TS or Rust change).

## Files and line counts (K = main/java/io/github/yor42/risutanium/)
| File | Lines | Note |
|---|---|---|
| K/SchedTransport.kt | 218 | contract, sealed TransportResult, SchedFraming, UrlConnectionTransport, BodySink adapter |
| K/SchedStop.kt | 105 | StopCause, StopView, SchedStop, SchedWatchdog |
| K/SchedSender.kt | 277 | SchedSender, SchedVault |
| K/SchedAttemptEnd.kt | 63 | end decision E1-E10 plus token cost |
| K/SchedPlacement.kt | 90 | |
| K/SchedNotice.kt | 22 | SchedNotice interface and SchedNoticePolicy.shouldPost (decision type only; SchedNotifier is S3) |
| K/SchedState.kt | +9 / -1 | RunContext fields only (CRLF kept) |
| K/SchedClaims.kt | +11 | cancelCause only (CRLF kept) |
| T/SchedTransportJdkTest.kt | 498 | J rows n1, n2l, n2c, n3, t1-t10 plus LoopServer, FlagStop, RecordingSink, AsyncCall helpers |
| T/SchedTransportConfigTest.kt | 314 | K-T26 and the stub-connection tests |
| T/SchedSenderTest.kt | 976 | SenderKit, K-T3, K-T7 r1-r28, K-T9, K-T11, K-T12, K-T24, K-T27, K-T30 |
| T/FakeTransport.kt | 100 | |
| T/SchedStopTest.kt | 195 | |
| T/SchedAttemptEndTest.kt | 123 | K-T33 |
| T/SchedPlacementTest.kt | 68 | K-T8 |
| T/SchedTokenCarryTest.kt | 87 | K-T10 |
| T/SchedComposedJdkTest.kt | 94 | K-T34 c1, c2 |
| R/attempt-end-vectors.json | 629 | 42 cases |
| R/placement-vectors.json | 436 | 27 cases |
| R/token-carry-vectors.json | 34 | extended: `statuses`, `dayBefore`, rows `stop-before-head` |
| R/record-key-vectors.json | not touched | K-T30 consumes it as is |

New Kotlin is LF, ASCII only (the Write tool turns `\uXXXX` escapes into raw characters; I found and replaced the one in SchedPlacementTest). placement-vectors.json holds one raw UTF-8 e-acute as data.

## J rows (N2): outcomes and reclassification
Written and run first, with the production UrlConnectionTransport, on Temurin 17.0.20: all of n1, n2l, n2c, n3 and t1-t10 passed on the first run. **No row was reclassified. No timing slack was added.**
- n1: abort() during the head wait gives NoHead, the server sees the close while it holds, end decision stopped with no status.
- n2l and n2c: SelfStopped(BETWEEN_READS), end decision stopped, the server sees the close before its last part.
- n3: a short Content-Length ended by FIN with no cause gives V5 (the test asserts the end decision, so it holds on any JDK that reports the short end as -1 or as an exception).
- t5 deviates from the plan text: head plus three body bytes, then RST once the sink has received them (a bare head followed by RST can lose the head on some stacks, so the "ERROR before any body byte" case is covered by the stub tests and r8 instead).

## Red before green
Per row I ran the code first and then broke it. The evidence is the mutant table below (every S2 row is shown red against a mutant of the real code, with the named killer). The only first-run red results were mistakes in my own test code: the token-carry sequence `cap-tokens-after-refused-attempt` could not be reached with a carry of 0 (fixed by adding `dayBefore` to the vector), and one compile error in SchedSender.kt (fixed).

## Mutants (62 run; scratch edit of the real file, restored in `finally`; hash compared after every restore: no mismatch)
Runner: scratch\mutants.ps1 in %TEMP%\risu-b2b\s2, log mutants-log.txt. Each run executed all S2 classes plus the S1 classes. My first run used the wrong working directory and gradle never started; the script then wrongly printed "SURVIVED". I fixed the runner (working directory and a "tests ran" check) and re-ran every mutant; only the second run is reported.
| Mutant | Edit | Killed by (first names) |
|---|---|---|
| MK-4 | an extra request before any ticket | K-T34 c1/c2, r7, r9 (the fake sees no ticket) |
| MK-6 | cap-tokens attempt carried twice | SchedTokenCarryTest |
| MK-7 | status dropped on ERROR | K-T33 vectors, r8, r9, t6 |
| MK-8 | placeholder twice accepted | K-T8 vectors |
| MK-9 | exception text as the transport code | t9, aStreamThatCannotBeObtained |
| MK-9b | fallback key after a vault exception | k11 |
| MK-13 | redirects followed | K-T26 config |
| MK-15 | retry delay 20/20 | r4, r14 |
| MK-16 | wait does not poll | r5 |
| MK-16b | query not percent-encoded | K-T8 |
| MK-17 | CR/LF key accepted | K-T8 |
| MK-20 | NoHead written as V4 | K-T33, r11, token carry, t4 |
| MK-21 | scheme check removed | r25 |
| MK-22 | unwrap before gate(1) | r6, r6b, k11, k11b |
| MK-24 | notice under ABORT | r17, r18, r26 |
| MK-25 | bound ignores expedited | k24 |
| MK-26 | run() can throw | t9 |
| MK-27 / 28 | no fixed length / no Connection: close | K-T26 config (28 also K-T34 c1) |
| MK-29 | V4 charged | K-T10, r1b, r10, K-T33 cost test |
| MK-39 | verdict from the transport result | r15, r18b, r18c |
| MK-40 | refused open still sends | r2, r2b |
| MK-41 | no gate for n > 1 | k9, r2b, r10, c2 and 4 more |
| MK-42 | gate(1) cancelled recorded as `gate (cancelled)` | r6b |
| MK-43 | V5 retried | r8, r9, r18c |
| MK-45 | no body cap (SchedOutbox scratch edit) | r12 and S1 aBodyOverTheCap |
| MK-46 | 3xx classed as a transport failure | r7, t2 |
| MK-46b | notice on key failure | k11 |
| MK-48 | refused open charged | r2, r2b, K-T10 |
| MK-49 | URL in a log | k12 |
| MK-58 | one key for every attempt | k30, r10, c2 and 6 more |
| MK-59 | watchdog ignores marks | r16, r5, r16b, SchedStopTest |
| MK-60 | request header overrides a transport header | K-T26 config |
| MK-61 | complete body under a cause ends stopped | K-T33, r17-style rows, c2 and 25 more |
| MK-64 | -1 complete whatever the count | K-T33, r18b, r18c, n3 |
| MK-65 | failure class before the cause | K-T33, r16 |
| MK-66 | abort() does not call disconnect | n1 (J) and config abort test |
| MK-67 | no stop check between reads | n2c, n2l (J) and two stub tests |
| MK-68 | send waits for abort() | r19 (and 22 more through the hung send) |
| MK-69 | BOUND settles `stopped` | r13, r13b, SchedStopTest |
| MK-70 | cancelCause turns a non-Ready load into a cause | r20, SchedStopTest (2) |
| MK-71 | CLOSE -1 under a cause gives done | K-T33, t7 |
| MK-72 | self-stop reported as Body(MINUS_ONE) | n2c, n2l (J) and two stub tests |
| MK-73 | a later cause overrides a final verdict's reason | r27 |
| MK-63 | an unlisted unwrap result proceeds (Flag) | k11 |
Own mutants (not in the plan): own-fit (`<=` instead of `<` at the retry fit), own-carry (carry 0), own-steps (one sleep, no 1 s steps), own-cause-ignored (cause not used at settle), own-before-connect, own-before-write, own-before-head, own-input-stream (getInputStream for every status, R5-E1), own-status-range, own-framing-order (R5-E2), own-null-stream (R5-E1), own-e3 (SelfStopped no-cause cell), own-e6-chunked, own-cost-head, own-bearer-prefix, own-order (cause order), own-mark-throws. All killed.
- Survived: none. Compile errors: none. Hash mismatches: none.
- R5-E4: MK-66, MK-67 and MK-72 each have two killers: the J row and a stub-connection unit test in SchedTransportConfigTest (a scripted body stream that sets the stop record between reads; abort reaches disconnect). If a J row differs on another JDK, the stub test remains. MK-66 additionally goes to K-D2.

## Gate 1 editorials honoured
- R5-E1: body stream is `errorStream` for status >= 400 and `inputStream` otherwise; a null stream is an empty body built as `Body(MINUS_ONE, bytes 0)` (after the stop check); an exception obtaining the stream is `Body(ERROR)`; a status outside 100..599 is `NoHead("protocol")`. Pinned by stub and J tests (own-input-stream, own-null-stream, own-status-range).
- R5-E2: SchedFraming.of mirrors the platform: no-body statuses (1xx, 204, 304), then chunked, then Content-Length, then close. Vectors in SchedTransportConfigTest and J t10 (both headers present gives CHUNKED).
- R5-E3: the opener seam is a constructor parameter of UrlConnectionTransport (`opener: (String) -> HttpURLConnection`). The sender holds an https URL and has no scheme switch; the transport does not check the scheme; tests map the https URL to a loopback `http://127.0.0.1` connection. No production http allowance.
- R5-E4: see above.
- R5-E6 (S2 items): E3's no-cause cell decides stopped with settle reason `stopped` (the V8 default); t9 and MK-26 are about run() never throwing; the no-cause short body F row is r18c.

## Deviations and decisions (with reasons)
1. **SchedSender constructor.** It has an `outbox: SchedOutbox` and a `log` parameter beyond the plan's list, because SchedState has no outbox (S3 wires it) and the watchdog and notice failures need a fixed-code log. Order: `(state, outbox, vault, visible, transport, notice, clock, sleeper, pollMs, log)`; clock, sleeper, pollMs and log have defaults.
2. **RunContext defaults.** The new fields `id` (= entry.id), `slot` ("" ), `slotAt` (0), `startedAt` (0), `caps` (defaults) have inert defaults, because SchedExecutor.kt (the only constructor of RunContext) is not on my allowed list. **Amendment request for S3:** SchedExecutor.runOne must pass `pick.id`, `pick.slot.key`, `pick.slot.at`, the claim time and the caps from `DueRead.Ready`; until then a registered sender would use blank values. The sender is not registered in production before S3.
3. **Retry fit uses `<`** (`wait + 30 s < remaining`), so AS-21 (expedited bound 150 s, 429 at 100 s) starts no wait: with `<=` the 20 s wait would fit exactly at 50 s remaining.
4. **Settle reason on V1** is the verdict's reason `done` (SendOutcome("done", "done", t)). Confirm that B-2b2 expects this rather than null.
5. **Cause timing.** The stop record is polled once when the end decision is made (`causeAtEnd`). A final verdict recorded with no cause keeps its own reason even if a cause arrives afterwards (AS-11b, MK-73); an exhausted RETRY verdict is treated the same way. A cause present at that poll replaces any non-V1 verdict's reason with the cause's reason.
6. **Transport throw.** A throwing transport (open or run) is mapped to `NoHead("io")` in the sender (V7), as the contract says run never throws; it is charged t.
7. **Prepare order.** request shape (POST, header object of strings, no reserved names, string body) then scheme; both before gate(1), as AS-8b.
8. **Placement.** `bearer` requires the header `name` (case-insensitive) to be exactly `Bearer <placeholder>`; `header` exactly the placeholder; `query` a parameter `name=<placeholder>`. An empty key or any control character is a mismatch. The plan did not fix these details; the vectors are the authority and B-2b2's preparer must produce them.
9. **Shell writes.** To keep CRLF I changed SchedClaims.kt and SchedState.kt with a PowerShell text replace on the granted paths (the Edit tool cannot keep CRLF on multi-line edits); the two generated vector files (attempt-end, placement) were written by a scratch node script, and a few test edits were done with the same replace. All of these paths were on the granted list. I did not use the shell to reach any other file. `git diff --ignore-cr-at-eol --stat` of the two edited files equals the plain stat, so no line endings changed.
10. **Token-carry vectors** extended (K-T10): `statuses`, `dayBefore` (one row: the day already at the cap), a new row `stop-before-head`. S1's own arithmetic test still passes.
11. **Scratch runner flaw.** Reported under Mutants.

## Test-row mapping
K-T3 k3; K-T7 r1-r28 (SchedSenderTest, names `rN...`); K-T8 SchedPlacementTest; K-T9 k9; K-T10 SchedTokenCarryTest; K-T11 k11/k11b; K-T12 k12 plus t9; K-T24 k24; K-T26 SchedTransportConfigTest; K-T27 r25; K-T30 k30; K-T32 SchedTransportJdkTest; K-T33 SchedAttemptEndTest; K-T34 SchedComposedJdkTest (compat guard).

## Notes for S3 and S4
- S3: register `SchedSender(state, outbox, { vault }, { visibility }, UrlConnectionTransport(), notifier, ...)` with a `SchedVault` adapter over `KeyVaultPolicy.unwrap(envelopeText)` resolved at send time; `SchedNotice` needs `allowed()` (notifications enabled and channel importance not NONE) and `post(recordKey, title, publicTitle)`; `SchedNoticePolicy.shouldPost` is the pure rule K-T13 pins. The notice record key is the attempt's key; the sender calls post only inside a V1 hidden run.
- S3: the executor must (a) pass the new RunContext fields (amendment above) and (b) map `stopped` to `interrupted (system)` only when `scope.systemStop` is set. The sender's reasons are `stopped`, `interrupted (bound)` (BOUND), `gate (<code>)`, `key (...)`, `prepare (...)`, `record (...)` and the verdict reasons.
- S3: `SCHED_STOP_POLL_MS` (1000) is the production pollMs; the sender's default uses it.
- S4: GateResult has no `cause`; the sender decides a user stop from `cancelCause` plus the gate's `cancelled`. `SchedClaims.cancelCause(claimKey, owner): String?` is public for any B-2b2 use; it takes the store lock and reads claims-v1.json uncached.
- Leaked thread rule for tests: the AS-29 test (r19) leaves one blocked daemon watchdog on purpose and records it in SENDER_LEAKED_WATCHDOGS; every sender test asserts no other `sched-watchdog` thread outlives its send.
- K-D2 (device, OI-A) remains: a stalled body stopped cross-thread on Android is shown by source only.

## Not run / assumptions
- Not run: the Rust tests (no Rust change), `pnpm check` (no TS change), any device or release build.
- The host JDK is Temurin 17.0.20, the CI JDK major; the J rows did not differ.
- The Windows host cannot fsync a directory (S1 note), so durability order is asserted through the fault log.
