RECOMMENDATION: PROCEED WITH CHANGES - keep route K, the v1 shape and the four stages; before Gate 1 fix the outbox lock and live-set order (B1), the token rule (B2), the retry and abort rules of the transport (B3, B4), and keep `sync` structurally closed until B-2b2 (B6). One point needs a maintainer clarification (notice text source, MC-13656).

# Senior-advisor challenge: #2304 B-2b1 PLAN (b2b-plan1)

Dispatch b2b-adv1, 2026-12-19. Trigger: expensive-to-reverse plan (eligible). Direction only; no repository write.

## Summary
- No RETHINK. Route K (MC-13651), the reply_store v1 shape (MC-13652), fail-closed unwrap (MC-13542) and the stage split hold up against source.
- Binding before Gate 1: B1-B6. Advisory: B7, B8. All eight are direction for the designer; none reopens a ruling.
- Two plan statements contradict code that B-2a shipped: the token rule (B2) and the 9 minute bound (B4, already found by the 2303 advisor).
- The plan is stale against rulings made after it was written: its STATUS line and OPQ-1 to OPQ-4 are answered by MC-13654 to MC-13657, and R5 takes the notice titles from the due entry while MC-13656 says the notice text is an Android resource (see "Return to the maintainer").
- Platform question (5) is mostly closed by source: with fixed-length streaming and no pooled connection, Android's HttpURLConnection does not resend a POST and returns a 3xx as a response. Source read, not a device check.

Evidence scope. Read in worktree b2b at 2c71d8c8e (HEAD checked; untracked there: Agents/mc/b2b.md, Agents/stages/2304/): 2304 PLAN and SIZING, mc/b2b.md, mc/b2a.md, 2303 STAGE_HANDOFF and ADVISOR, 2194 PLAN :38-45, 5.1-5.8 and 11; K/SchedState.kt, SchedExecutor.kt, SchedClaims.kt, SchedBridge.kt (all whole), SchedDue.kt :286-403, SchedPlatform.kt :225-334, SchedRearm.kt :60-155, VaultPolicy.kt :140-263, KeystoreCipher.kt :20-85, BridgeScope.kt :100-204; reply_store.rs :1-990 and :1180-1264, streamed_fetch.rs :300-358, :560-721, :806-835, :884-983, durable_write.rs :18-67; scheduleClaimPort.ts :20-150, :250-291, scheduledRun.ts :285-354; ci.yml :1-60, :200-260 and a grep of ci-relevance.sh; app/build.gradle.kts (grep). Not read: AppUpdateService.kt :374-403 (the plan's precedent; not needed after the platform source read), HostMessageListener.kt, SchedJson.kt, chunked_io.rs, the test sources. Nothing was executed; no test was run.
Platform source: AOSP platform/external/okhttp, tags android-9.0.0_r1 and android-14.0.0_r1, fetched today to %TEMP%\risu-b2b-adv-aosp (HttpURLConnectionImpl.java, HttpEngine.java, StreamAllocation.java byte-identical between the two tags by `cmp`; HttpHandler.java and RealConnection.java from the 9.0 tag only). API 24-27 and 35-36 and Samsung builds were not opened. JobScheduler limits are reused from 2303 ADVISOR.md:23, not re-read.

## ROOT CAUSE
The plan ports the Rust store "line for line" but describes it as files and field orders only. It leaves out the two things that make reply_store safe to share between a writer thread and a reader thread: the live-set lock held across each per-record decision, and the insert into the live set before the record directory exists. It also re-derives the token and runtime rules from 2194's prose instead of from the code B-2a merged, and from the Rust runner's failure shapes instead of from what a Kotlin transport can actually observe.

## MISSED INSIGHT
1. Kotlin is the only writer and the only reader of this store (2194 PLAN:315). So the format authority after S1 is the committed fixture bytes, checked in CI by the Kotlin tests. "Byte-identical to the Rust producer" (INV-8) is a claim CI cannot hold (no cargo test in CI; ci-relevance.sh `is_android` does not even match src-tauri/src or src-tauri/tests) and that no reader needs. MC-13652 asks for the same files and fields and that a later Rust reader could read the records: that is a reader-direction guard.
2. A Kotlin transport knows one fact the Rust runner's record never carried: whether the request was fully written before the failure. The binding verdict table already has a row for "failed, no detail" (V7, final, "not produced today"). That row lets K separate "nothing left the device" from "the provider has the prompt and has not answered" without a new row or a new field.
3. In the app process the page and the job share one SchedState (SchedJobService has no android:process; SIZING Q1). Bridge requests run on the sched worker (SchedBridge.kt:47-66) and the sender on the job thread (SchedExecutor.kt:8-10). So `outboxList` and `outboxConsume` do run concurrently with `open`.
4. The one production caller of `settle(decide)` passes a verdict it computed earlier and declines when sealed or unowned (scheduledRun.ts:329). Native `settle` is already a compare-and-set on claimed and owner under the claims lock (SchedClaims.kt:387-411, :539-544). No read op is needed to keep that atomic.

## RECOMMENDED STRATEGY
Verdict: PROCEED WITH CHANGES. Ranked.

### Binding

**B1. Outbox lock and live-set order (durability, one-store rule). CHANGE.**
- Observed: Rust inserts the key into the live set first (reply_store.rs:590), then creates directories and writes the ticket; the guard drops only after the last write (:461-469). `list`, `finished_record`, `read_partial`, `park` and `remove` each hold the live-set lock across "is it live, classify, act" (:693-711, :719-733, :845-873); `list` sweeps temps and removes an empty directory inside that hold (:705-710).
- The plan adds the key "then ... to the live set" last (PLAN:75) and names no lock or thread model for SchedOutbox (grep of PLAN for lock, mutex, thread: only the claims lock).
- Failure: the page calls `outboxList` while the job is between mkdir and the ticket rename. The lister sees a non-live directory, removes the ticket temp (`risu-write-*.tmp`) or the empty directory, and the open fails `store` after the gate passed; or `outboxConsume` answers `absent` and removes the directory under the writer. With the order as planned, INV-2 holds by construction and still does not protect the record.
- Direction: SchedOutbox owns one mutex of its own (not the SchedState store lock, which no port may be called under, SchedState.kt:12-13). Insert before any directory is touched; `exists` when the insert fails or the directory exists; remove in a finally after the end write. `list` (per record), single-key classify, `readRange` and the classify-plus-rename half of `consume` each run under that mutex. The resolver uses the single-key classify, never `list`.
- Tests: a barrier fake that blocks the writer after mkdir and after the ticket temp exists, then runs list and consume; mutants "insert after ticket" and "list without the hold". Rust has the same test shape (reply_store.rs:937-967 Gate).

**B2. Token rule (caps, 2194 5.8). CHANGE.**
- Observed: `noteAttempt(n, usedTokens)` adds `usedTokens` to the day for every n >= 2 (SchedClaims.kt:370-378); `settle` adds its `usedTokens` again (:402-406). The page port states the rule both must follow: each amount is the tokens of exactly one attempt; `noteAttempt(n)` carries attempt n-1's; `settle` carries the attempt no gate carried, zero after a gate that wrote and refused (scheduleClaimPort.ts:22-26).
- The plan passes `usedSoFar` to each gate and settles "the total" (PLAN:211-212); AS-3 expects settle with 3x(estimate + max) (PLAN:404). For 429, 503, 200 the day receives 5x or 6x one attempt instead of 3x, and B2-T10 would pin that.
- Direction: adopt the port's rule word for word. `SendOutcome.usedTokens` is the uncarried attempt only. A `cancelled` gate writes nothing (:361), so that attempt's predecessor is still uncarried; a `cap-tokens` gate has written it (:376-378). Rewrite AS-3 and B2-T10 against the day member of claims-v1.json, and share one vector file with the TS port tests.
- Also decide what an attempt costs when nothing left the device (see B3): the plan charges the full upper bound to "each attempt that reached step 4d", so three refused connections spend three upper bounds of the day cap. Recommended: an attempt whose verdict is V4 costs 0.

**B3. Transport: which failures are retried, and the resend question (send gate, MC-13148 addendum). CHANGE the classification, KEEP HttpURLConnection.**
- Resend, by source (Android 9 and 14 identical): the body is buffered only when neither fixed length nor chunking is set (HttpURLConnectionImpl.java:356-365); with a fixed length the request sink is the stream sink (HttpEngine.java:251), and recovery is refused unless the sink is null or a RetryableSink (StreamAllocation.java:345-348) and refused outright on a connection that was not recycled (:336-342). A follow-up with a streamed body throws HttpRetryException instead of resending (HttpURLConnectionImpl.java:435-436). 307 and 308 are not followed for a POST (HttpEngine.java:908-915); 300-303 return null when redirects are off (:921), so the 3xx comes back as a response. 401 follows up only with an Authenticator; the app sets none (grep of K/ for Authenticator: 0 matches). This version has no 408 follow-up.
- So P-8 reads CONFIRMED BY SOURCE for those two tags, conditional on two things that are now load-bearing: `setFixedLengthStreamingMode` and no pooled connection to the provider host (`Connection: close`, and no other HttpURLConnection user of that host). State both as invariants with a mutant each; the JDK tests cannot kill the Android half, so name that in the test table and keep rows r3 and r4 for B-2c.
- The real resend risk is the plan's own retry. A pre-head read timeout maps to `timeout`, detail transport, status null, which is V4, RETRY (PLAN:141, :205). With a 120 s idle timeout and a request whose head arrives only when generation ends, the provider has the full prompt and is generating; the job then sends it twice more. The Rust producer has the same shape (streamed_fetch.rs:905-915), but 2194 5.7 gives the reason for the head boundary as "the provider accepted the request and may bill it", and that reason already applies once the body is delivered.
- Direction: V4 (failed, transport, no status) only when the failure is known to precede the first request byte (DNS, connect, TLS handshake). A failure after the body was written and before a head ends `failed` with detail absent, which is V7, final, `network`. This uses the existing table and keeps I-S11. Record it as a reading that narrows the MC-13148 addendum, as OI-10 did.
- State whether E1 bodies may be SSE. PLAN:304 says "non-streaming", yet the preparer builds the request "exactly as streamed_fetch would receive it" (2194 5.2) and the blob carries a stream read rule (A-1). The idle timeout and the pre-head rule depend on the answer.
- Deterministic failures must not enter the retry loop: see B5 for cleartext.

**B4. Run bound and abort. CHANGE.**
- The plan clamps at `min(caps.minutes, 9)` (PLAN:191) and never reads `ctx.expedited` (grep of PLAN: 0 matches), which B-2a added for this purpose (SchedState.kt:27, SchedExecutor.kt:18, :64). 2303 ADVISOR.md:23 and B5: an expedited job is promised at least 1 minute and defaults to 3; "the run bound must not assert 9 min". The waits alone are 80 s.
- Direction: two named bounds chosen by `ctx.expedited`, numbers marked provisional for DV-16. Before each wait, check that the wait plus a minimum attempt budget fits the remaining bound; if not, settle now from the last verdict (`http 429`, `network`). The outcome is then the true reason and a finished record, not `interrupted (system)` from a stop mid-wait.
- Abort: `disconnect()` does nothing before the engine exists (HttpURLConnectionImpl.java:131-133), and a cancel during name resolution only sets a flag that is read after it (StreamAllocation.java:154, :181, :260-272). The watchdog therefore needs a sticky flag that the transport thread re-reads before it writes the body and between reads, and it must repeat `disconnect()` until the transport returns. The end is `stopped` because the flag is set, never because of the exception class.
- A run whose abort flag is set posts no notice, even with a V1 record (a clear can land between end and notice; intake will hold that record).

**B5. Key handling (MC-13542, MC-13655, I-S4). KEEP fail-closed for OTHER; CHANGE four statements.**
- No scrubbing is possible: `unwrap` returns `VaultResult.Value(String)` (VaultPolicy.kt:215) and the connection API takes strings. INV-5 should promise confinement of references and name every sink checked; drop "CharArray" and any zeroing claim, or add a byte-returning unwrap as its own reviewed change (not recommended here).
- Cleartext: Android refuses `http://` with a plain IOException before connecting (HttpHandler.java:110-115, HttpURLConnectionImpl.java:457-458). The plan maps that to `io`, which is V4: three records, 80 s of waits and three token charges for a request that never left. Debug builds allow cleartext (build.gradle.kts:85), so there the key would be sent in the clear. Direction: the sender refuses any scheme but `https` itself, before unwrap and before the ticket, as `prepare (scheme)`, no retry, no tokens. That makes "the native send fails closed" (MC-13655) independent of the build type. The check sits above the transport seam, so the local-server transport tests still run over http.
- Order: gate(1) first, then unwrap, then open. A run cancelled before its first gate then never materialises the key. AS-8 is unchanged (no record, no connection).
- No exception object leaves the transport. Platform messages carry the URL, which holds the key under query placement (HttpURLConnectionImpl.java:250-251; the cleartext message carries the host). Catch Throwable at the transport boundary and on the watchdog thread and return a fixed code; extend B2-T12 with a fake transport whose exception message contains the synthetic key under each placement kind.
- Registration must stay free of I/O and Keystore calls (SchedPlatform.kt:228 "built once on first touch with no I/O"): pass the vault as a provider resolved at send, not `VaultService.shared.policy` at graph build, which would create the service on every boot receiver start (VaultPolicy.kt:257-261).
- KEEP: OTHER fails closed with its own reason and no retry; no key in RunContext, blob, end or notification; the placement vectors.

**B6. Inertness (2303 B1, MC-350). CHANGE one predicate.**
- B-2a made dormancy structural because the channel accepts any main-frame message (2303 ADVISOR.md:16, :32; SchedBridge.kt:77-79). Registering the sender in B-2b1 removes that guard one PR before the code that defines what a valid entry and blob are (the preparer and intake, B-2b2). From then on a build can be made to write install.json, due-v1, claims-v1 and outbox records and to send in the background, and whatever it wrote binds B-2b2 under MC-350, including blob amendment A-1 whose `readRule` has no producer yet.
- Direction: keep registration in S3 as ruled (MC-13651), and keep `sync` answering `dormant` through a second, compile-time predicate that B-2b2 flips in the PR that adds the first caller. JVM tests drive `SchedDue.sync` directly, as B-2a's do. Without sync there is no install.json, so claim, recordOutcome and the outbox ops all refuse or read nothing (SchedClaims.kt:207-212). AS-17 then reads "sync is still dormant; sender and resolver are registered; no file".
- AS-19 should be the DV-B2a-1 shape: release and debug halves, update in place, boot, open, hide. The new construction path runs under R8 only in release.

### Advisory

**B7. Second writer and parity (MC-13652, RK-C). KEEP the shape and the fixtures; CHANGE what is claimed and what the reader accepts.**
- Reword INV-8: Kotlin output is byte-identical to the committed outbox-v1 fixtures, which the Rust v1 writer produced at a named commit; Rust `classify` reads them. B2-T2r is a compatibility guard run in S1 and whenever reply_store.rs or the fixtures change, with the command and output in the handoff. The producer pattern already exists (reply_store.rs:1197-1242, `with_parts` :563, fixed nonce and clock :906-911), so "Rust test module only" is achievable.
- Cheap extra pin: let the Kotlin test also read the record Rust already froze (src-tauri/tests/fixtures/native-reply-v1/00000000-0000-4000-8000-000000000722) and reproduce its ticket and end bytes from the same inputs. One fixture, two readers; it needs no new Rust code for the done case.
- Reader: require "at least as strict as Rust", not serde parity on malformed input. Exact parity has no consumer and many edges (a duplicate of an unknown member, `status` above u16, a float for an integer, a lone surrogate escape, trailing bytes). A stricter reader only ever holds more.
- Totality hole: the plan's reader yields `parked` for a valid parked.json (PLAN:94) but V1-V12 have no parked input, and nothing in this store writes parked.json or part.bin. Direction: any file the Kotlin writer does not produce, other than its temp names, makes the record `unreadable` (V11, held, never consumed); add a test that SchedVerdict.of is total over every reader output.
- Field drift to fix: Rust writes `bodyBytes` null for failed and stopped ends (streamed_fetch.rs:621-623, :705-708) and the visibility read at end time (:604, values reply_notice.rs:45-49). The plan writes the constant "hidden" (PLAN:84) although the app can come forward during a run.
- A-3 (the job never consumes) is right; keep it.

**B8. claimState, settle and the bridge surface. CHANGE A-5's wording; the rest is cheap to amend.**
- Define native `settle` as the one atomic step it already is. B-2b2's adapter evaluates `decide` with the page's own seal state and `owned: true`, sends, and maps `not-owned` to `unowned`. There is no read-then-write window, and the one production caller behaves exactly as today. `claimState` stays as an advisory read for cancel polling, like `snapshot` ("every write decision is made again inside the operation that writes", scheduleClaimPort.ts:59-60). The plan's trade-off text says a lost race returns `cancelled`; `settle` has no cancel check (SchedClaims.kt:396).
- Bridge `claim` must build the owner natively or refuse any owner whose host is not `page`, whose incarnation is not current, or whose instance is not the registered page instance; a page-supplied `android-job` owner would enter the live set (SchedClaims.kt:345).
- `recordOutcome` is called "ownerless" (PLAN:274) and "existing row shape ... owner" (PLAN:373). Pick one, write it into the SchedClaims header comment and a vector: it is the only new persisted row shape in S4.
- Bridge op shapes are not persisted and ship in the same APK as their caller. Mark them reference design that B-2b2's Gate 1 may amend, so S4 review effort goes to the two claims writes.

### On the six questions
1. Drift: real only for the Kotlin store against later Kotlin builds, and that is pinned in CI by the fixtures. A Kotlin-owned reader and writer with the v1 shape is the safer statement of what the plan already builds (B7).
2. Commit order and crash windows: ticket, send, body, end and the resolver over attempts 1..n are sound once B1 holds. Checked windows: crash before open reads V12, OTHER; after the ticket reads dead, V9, OTHER; after a done end reads V1, SUCCESS, `recovered`; a failed settle write leaves the row claimed and not live (SchedClaims.kt:408-410), which the next sweep resolves the same way. A recovered success posts no notice: name it as an accepted limitation next to MC-13657.
3. Key: B5.
4. claimState: B8.
5. HttpURLConnection: B3, B4.
6. Stage order holds. Inertness holds only by convention: B6.

### Return to the maintainer
- One clarification. MC-13656: "the channel name and description, and the notice text, are Android resources". PLAN R5 takes the private and public titles from the due entry (`notice.title`, `notice.publicTitle`, required by SchedDue.kt:347-348) and makes only the channel strings resources. Resources follow the device locale; due-entry titles follow the in-app language and may carry a schedule name. Ask which the ruling means unless the AskUserQuestion wording already settles it.
- B3's narrowing is, in my reading, inside the MC-13148 addendum and a Gate 1 matter. It trades a retry on a flaky link for no second charge; if the orchestrator classes that as product, it is one question.
- Nothing else: no persisted-format, security or scope choice here falls outside MC-13541, MC-13542 and MC-13650 to MC-13657.

Housekeeping for the designer: fold MC-13654 to MC-13657 into the plan (STATUS line, OPQ list, A-7, MS46); return A-1 to A-6 to the 2194 plan as OI-C says.

## NEXT INVESTIGATION
1. SSE or not (B3). If E1 bodies are always SSE: the head arrives early, keep a short idle timeout, and the V7 rule is rarely hit. If non-streaming bodies are allowed: the pre-head wait must be bounded by the run bound, not by 120 s, and the V7 rule is required.
2. Fixture producer (B7). If the Rust test can produce all five cases through `open_record`, `write_body` and `write_end` with fixed nonce and clock: proceed as planned. If a case needs a change outside the test module: hand-author that case from the documented field order and let Rust `classify` read it; do not touch production Rust.
3. B-2c device rows to name now: r3 (3xx returned, no second connection), r4 (head then reset), a stop during connect (B4), and DV-16 run time for expedited and plain jobs. If DV-16 shows a typical reply does not fit one expedited job, retries move across jobs; that adds a row state and is forward-compatible, so it does not block B-2b1.

## DO NOT
- Move the live-set insert after the ticket, or reuse the SchedState lock for the outbox: the first is the B1 race, the second breaks I-L1.
- Claim CI enforces Rust parity, or add a cargo job in this PR: OI-D is a follow-up.
- Port `parked` or `part.bin` reading "for parity": it adds a state with no verdict row.
- Drop fixed-length streaming or `Connection: close` as a simplification: they are what makes one attempt one send on Android.
- Switch to OkHttp or another client: a new dependency (MC-13200) for no gain over the verified platform behaviour.
- Widen the network security config, or add a debug arming path (MC-13655, MC-13653).
- Reopen route R or the v1 shape (MC-13651, MC-13652).

## UNCERTAINTY
- Platform source is AOSP at two tags; API 24-27, 35-36 and Samsung builds were not opened, and nothing ran on a device. The "no pooled connection" condition is argued, not observed.
- B2's 5x or 6x depends on whether `usedSoFar` is per attempt or cumulative; either way it is not 3x. Derived by reading, not by a test.
- Whether a failed mid-body request write should count as sent (B3) is a judgement; I lean final.
- MC-13656's intent for the notice title is unknown to me; only its recorded wording was read.
- The WebMessage reply size (P-11) and the JobScheduler numbers remain as the plan and 2303 ADVISOR state them.
