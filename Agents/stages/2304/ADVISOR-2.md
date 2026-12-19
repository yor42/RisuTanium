RECOMMENDATION: PROCEED WITH CHANGES - keep the stop record, the 1 s poll and HttpURLConnection; adopt (a) as a re-allocation of proof across the transport seam the plan already has; write the stop rule as one table with a pure end-decision function; prove body completeness by framing, not by -1; reject (b), (c, stream close) and (d).

# Senior-advisor direction 2: #2304 B-2b1 PLAN revision 4 (b2b-adv2)

Dispatch b2b-adv2, 2026-12-19. Trigger: three consecutive substantive Gate 1 rejects: eligible. Direction only; no repository write.

## Summary
- No RETHINK. The three rejects are three missing cells of one table the plan never wrote.
- Only one cell cannot be shown on the CI JVM: stopping a body read that is blocked with no bytes arriving. Every other stop case is JVM-provable, two of them through the real JDK transport (executed here).
- The Android half of that cell is now closed by source for API 26-36: the hop r3 left open reaches the raw socket close. It is not executed on a device.
- (b) is the dangerous candidate: it passes on the JDK and breaks on Android.
- No maintainer question on the recommended path; three conditional ones are in D7.

Scope. Worktree b2b at 2c71d8c8e (HEAD checked; untracked: Agents/mc/b2b.md, Agents/stages/2304/). Read whole: PLAN rev 4, g1-r3.md, ADVISOR.md, mc/b2b.md, r3's Probe.java. Read in part: g1-r1.md, g1-r2.md (headings, R2-S1); 2194 PLAN :36-45, :269-337, :409-426, :695-714, :746-780; live-checks.md :40-63. Not read: SIZING.md, Kotlin and test sources beyond greps. Nothing ran on Android.

## ROOT CAUSE
1. **The stop rule exists only as prose in five sections.** Four causes meet about twelve places a run can be in. Each round found one unstated cell: r1 S1 (gate(1) with a mark), r2 S1 (streaming with a mark), r3 S1 (a blocked body read; a body that ends short). Patching the cell found leaves the next one.
2. **The end of an attempt is inferred from what the platform call did** (an exception, a -1, a return). CI and production run different implementations of that call: the JDK's client and `com.android.okhttp`. K-T7 pins sender rules through local-server rows, so each rule is pinned through behaviour nobody ships.
3. **The plan treats the abort as an effect, not a request.** AS-24 asserts its timing and the server-side close. Neither is the sender's to guarantee.

## MISSED INSIGHT
1. **Blocked and flowing are different cases.** While bytes arrive, the transport thread sees the stop record between reads and closes its own connection; no cross-thread call is involved. Executed on Temurin 17: the reading thread's own `disconnect()` or stream `close()` returns in 0 ms and the server sees the close at once, for a chunked body, and for Content-Length and close-delimited bodies when the response carries `Connection: close`. A cross-thread abort is needed only where the thread waits with nothing arriving: connect, the head wait, a stalled body. The JDK honours it during the head wait (r3: 514 ms). A long non-streaming generation is a head wait, not a stalled body.
2. **A short body is reported three ways.**

   | Body framing | JDK 17 | Android okhttp (a14 Http1xStream) |
   |---|---|---|
   | Content-Length, cut by FIN | clean -1 (r3); JBR 25 throws | ProtocolException (:394-396) |
   | Content-Length, cut by RST | SocketException (executed) | exception |
   | chunked, cut short | "Premature EOF" (executed) | ProtocolException (:440-442) |
   | no length, not chunked | clean -1 (executed) | clean -1 (:487-492) |

   "-1 means complete" is wrong in exactly one cell. A byte count against the declared length gives one rule for both runtimes.
3. **The seam already exists.** `SchedSender` takes `transport` (PLAN:224), the production class sits over a connection-factory seam (:302), and K-T12 uses a fake transport. Direction (a) moves rows across it and writes its contract. It adds no mechanism.
4. **The seam makes a deferred device check cheap.** If the Android premise is wrong, one class changes. No persisted format, verdict row or claims rule depends on it, and `SCHED_SYNC_OPEN` keeps the build inert.

## RECOMMENDED STRATEGY

**D1. KEEP.** `SchedStop` (sticky, first cause), the 1 s mark poll (A-9), the watchdog, HttpURLConnection, INV-7a/7b/7c, the verdict table, the retry rule. R3-E1 to R3-E5 stand as written; D4 absorbs R3-E6.

**D2. CHANGE: one stop table, and a pure end decision.**
- One normative table replaces the prose in R4 "Stop causes", the transport bullets, R5 and INV-4a/7d/11. Rows are the places a run can be. Columns: who notices, what unblocks, record written, settle, tokens, notice, and the proof class of D5.
- Rows, at least: prepare; gate(n); unwrap and place; record open; connect; request body write; head wait; body flowing; body stalled; body complete before the end write; end write and classify; retry wait with its last sleep step; notice check; after `send` returns.
- The end of an attempt becomes a pure function of the transport result and "a stop cause is set", with a shared vector file, as `SchedVerdict.of` is. That table has drawn no finding since it took this form. A stop cause is tested before any failure class, in every phase.
- Name the backstop: the read timeout bounds a stop the platform ignores. Set it so the stop record always decides first; that settles R3-E2's race.

**D3. CHANGE: the transport contract, with the abort as a request.**
- One call is one connection. It returns a value and never throws (B5).
- The result carries the phase reached (not connected; request sent, no head; head with status), the body state (complete, short, error, too large, not stored) and a fixed code.
- `abort` may be called from any thread, more than once. It may block and it may do nothing. The cause is set before the call; nothing waits for it to return (r3's requirement). Repeating it covers the window before the engine exists and is not relied on.
- After an abort request the call returns at the read timeout at worst. Promptness is a platform property, stated per runtime in D5. No sender outcome depends on it.
- The transport thread also checks the stop record itself, before connect, before the body write, before the head wait and between reads, and then closes its own connection.

**D4. CHANGE: the completeness rule (replaces "reached EOF" in INV-7d and AS-25).**

| The read loop saw | No abort requested | Abort requested |
|---|---|---|
| -1, length declared, count equals it | complete: `done`, row by status | complete: `done` (INV-7d holds) |
| -1, length declared, count short | failed, transport, status kept: V5 | `stopped`: V8 |
| an exception during the body | V5 | V8 |
| -1, no length declared | complete: `done` | `stopped`: V8 |

- The last cell is conservative: after the transport asked the platform to drop the connection, an unframed -1 is not trusted. Cost: a reply that finished in the same instant as a stop is recorded stopped; RK-L accepts the neighbouring case.
- A close-delimited body cut by the peer cannot be told from a complete one by any client. It is V1; the parse gate at intake (2194 S6) is the second gate. Name it an accepted limitation.
- V5 for a short body is inside binding 5.7. No new verdict row, so nothing returns to the 2194 plan.
- Pin: a stub connection whose stream returns -1 short of the declared length (independent of JDK version); a mutant "-1 is complete whatever the count"; a real-socket FIN row as a compatibility guard.

**D5. CHANGE: say for every stop and EOF test what it proves.**

| Proof class | Rows | Does not prove |
|---|---|---|
| JVM, fake transport: the sender's logic under D3 | AS-9/9b/9c, AS-10a/10b, AS-11/11b, AS-21, AS-24/24b/24c (all causes), AS-25, K-T7 r5, r6, r13, r16-r17, MK-59/61/62; all retry, gate, token and verdict rows. New: an abort that does nothing, then a complete body (`done`, no notice), then a short one (`stopped`); an abort that never returns (send still returns). Ordered by latches and a fake clock | that the production transport meets the contract on any runtime |
| JVM, real JDK transport, local server: our transport code on the JDK client | K-T26; 3xx returned; refused connect (V4); closed before the head (V7); head then RST (V5); short Content-Length by FIN (V5); chunked cut short (V5); close-delimited FIN (`done`); body cap; one accept; **head-wait abort** (kills "abort never calls disconnect"); **flowing-body stop** against a trickling server (stopped within one read, server sees the close). Test servers answer `Connection: close` | Android behaviour; a stalled body |
| Android by source (API 26-36; files byte-identical at tags 8, 9, 10, 14, 15, 16) | cross-thread `disconnect()` closes the raw socket without the stream lock; short Content-Length and chunked bodies throw; HTTP/1.1 only | that a read blocked in the TLS socket then returns; vendor builds; API 24-25 |
| Device only | a stalled body stopped cross-thread: the read ends and `disconnect()` returns within about 1 s, the server sees the close, one accept; r3 and r4 of OI-A | - |

- K-T7's fixture line changes to match: sender rows use the fake; the transport rows and two or three composed rows (AS-1, AS-3) keep the local server. This stays inside MC-13653.
- AS-24 drops "within about pollMs" and "the server sees the client close" as JVM assertions for a held stream; they move to the flowing-body row and the device row. RK-K then says: the 1 s bound is executed for flowing bodies and head waits on the JDK, and rests on source plus the device row for a stalled body on Android.

**D6. The four candidates.**
- **(a) seam: ADOPT**, as D3 and D5.
- **(b) short read timeouts in a loop: REJECT.** On the JDK a body read resumes after a timeout (executed), so the tests would pass. On Android a read timeout can close the socket (a14 Okio.java:219-221, armed by RealConnection :139, :266). The head wait cannot be sliced on either (JDK executed: after the first timeout `getResponseCode` rethrows at once).
- **(c) close from the watchdog.** The response stream: REJECT. The JDK blocks the close behind the read (executed, 3690 ms); on Android `close()` drains the source the reader is using (Http1xStream :410, :472). A captured socket: HOLD as the fallback of N1 branch B only. It needs a wrapping SSLSocketFactory (a TLS construction change, so a security contract) and a local TLS server in the JVM tests.
- **(d) another client: REJECT for now.** Nothing is on the classpath: the app and the five Tauri Android modules (tauri 2.12.7 per Cargo.lock; dialog, fs, opener, shell) declare only androidx, material and jackson. Its one real merit: a bundled OkHttp would run the same code in CI and on the phone. That is a new dependency in the key-handling path, which MC-13200 does not pre-approve.

**D7. Maintainer.**
- None on the recommended path. Reading for the orchestrator to record: MC-13653 already accepts B-2b1 without device end-to-end rows and the build stays inert, so "the stalled-body abort on Android has no executed pin until the device row" is inside that ruling. If the orchestrator classes it as a security choice, it is one question.
- Conditional: a device route that needs a tool outside the Note 9 r3 set (N1); bundling OkHttp; dropping the mid-flight stop (binding AS-2-5, AS-2-9, 5.8).

## NEXT INVESTIGATION
**N1. Device check of the stalled-body abort.** Observation needed: the production transport class, on a phone, against a loopback server that sends a head and a few bytes and then holds (once chunked, once Content-Length); `disconnect()` from a second thread; record the read's end time, the call's return time, whether the server saw the close, and the accept count; plus one short Content-Length body ended by FIN. A transport-only instrumented test fits: it needs no schedule, arming path or app state, so it is not a row MC-13653 defers. Debug allows loopback cleartext (build.gradle.kts:85); androidTest dependencies are declared (:133-134), with no `src/androidTest` yet. live-checks.md:55 rules out `app_process` tools on the Note 9 profile, so the orchestrator checks which route the guard permits.
- Branch A, the read ends within about 1 s and the server sees the close: keep `disconnect()`; RK-K cites the run.
- Branch B, the read stays blocked or the call blocks: change the abort to the captured raw-socket close (okhttp hands the raw socket to the factory, a14 RealConnection :181). Return to an advisor or Gate 1 first. Only the transport class changes.
- Branch C, no permitted route now: revision 5 proceeds on source; the row is named in OI-A and gates B-2c acceptance; RK-K says "by source, not executed".

**N2. First step of S2.** The coder writes the three JDK transport rows first (head-wait abort, flowing-body stop, short Content-Length). A row that behaves differently on the CI image is reclassified to "fake plus device", not repaired with timing slack.

**N3. Optional.** For `done` in the last D4 cell on chunked bodies, pin that `Transfer-Encoding` is readable on both runtimes (JDK: yes, executed; Android: not checked).

## DO NOT
- Adopt (b): green CI, broken phone (D6).
- Assert wall-clock timing or a server-side close for a held stream in a JVM test, or make r16 green with a trickling server and still call it the pin for a stalled stream: that is r3's defect with a passing test.
- Add a hand-off thread so `send` returns while the read stays blocked: the record looks prompt and the socket stays open. It fixes the test, not the spend.
- Decide an outcome from an exception class or from -1 alone: the runtimes disagree.
- Let anything wait for the abort call to return: on the JDK it blocked 9.5 s (r3).
- Reopen route R, the v1 shape or the two-PR split (MC-13651, MC-13652), or add a debug arming path (MC-13653).

## UNCERTAINTY
- Source shows the raw socket is closed. That a thread blocked in a TLS read then returns is how okhttp's cancel is meant to work; I did not read Conscrypt or libcore.
- API 24-25 (minSdk 24) carry an older okhttp; I read its `disconnect()` one level deep. The predecessor's B3 claims were made at tags 9 and 14 only. Samsung builds were not opened.
- JDK results are from Temurin 17.0.20 on Windows loopback; r3 saw JBR 25 differ on the short Content-Length case. The CI image's patch level was not checked.
- The JDK holding a Content-Length socket at least 6 s without a response `Connection: close` is observed; its cause is inferred.
- Whether the guard permits an instrumented test on the Note 9: I read only live-checks.md :40-63.

## Evidence
Executed on Temurin 17.0.20 (`jshell --feedback silent -`, source on stdin, no file written). POST, fixed-length streaming, `Connection: close`, `Accept-Encoding: identity`, loopback ServerSocket; one accept in every case:
- Read timeout 500 ms, server pauses 1.5 s mid-body: Content-Length and chunked both read `+5, timeout, timeout, +5, -1`. Head held 1.5 s: five timeouts within 814 ms, no status.
- A second thread closes the stream of a held chunked body: `close()` returned after 3690 ms, when the server closed.
- FIN after 5 bytes: no length gave -1; chunked gave "Premature EOF". RST on Content-Length 100 gave "Connection reset". `getHeaderField` returned Content-Length and Transfer-Encoding.
- The reading thread stops after 5 reads of a trickling body. Chunked: server saw the close 0 ms later, for `disconnect()` and `close()`. Content-Length 100000 without a response `Connection: close`: 6120 and 6112 ms (the server's own end); with it: 0 ms, also close-delimited. A first run shared state between cases and was discarded.

Observed (source):
- AOSP platform/external/okhttp, fetched today to `%TEMP%\risu-b2b-adv2-aosp`: Http1xStream :102-105 (`cancel` calls `connection.cancel()`), :394-396, :440-442, :487-492, :410, :472; RealConnection :139, :181, :266, :330-332; Okio.java :219-221; HttpsHandler :43-44, :82. `cmp`: Http1xStream, HttpURLConnectionImpl, StreamAllocation and RealConnection identical at android-8.0.0_r1, 9, 10, 14, 15.0.0_r1, 16.0.0_r1. At 7.0.0_r1 and 7.1.2_r1 three of the four paths are absent and HttpURLConnectionImpl differs (:130-134).
- Classpath: app/build.gradle.kts:126-134; the `build.gradle.kts` of tauri-2.12.7/mobile/android and the four plugin modules in tauri.settings.gradle (read from the main checkout; generated file); grep for okhttp, okio, cronet, ktor, volley, retrofit under src-tauri: 0 matches.

Reused, not re-run: r3's probe (g1-r3.md:80-86); the predecessor's B3 and B4 source reading.

Disclosure: the role limits Write to this file. The AOSP copies were saved by shell into a new scratch folder of mine, outside every repository.
