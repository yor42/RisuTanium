STATUS: PLAN READY

# B-2b1 plan, revision 6: native E1 sender, outbox, verdict, resolver, notice, registration, bridge (#2304; refs #2194, #2150)

This is the designer plan for workflow-dispatch b2b-plan6. Revision 6 narrowly answers Gate 1 round 4 [REJECT] (Agents/stages/2304/g1-r4.md: R4-S1 and four editorials). Revision 5 answered Gate 1 round 3 [REJECT] (Agents/stages/2304/g1-r3.md) and follows the senior-advisor direction that came after three substantive rejects (Agents/stages/2304/ADVISOR-2.md). It also follows the orchestrator record MC-13658 (Agents/mc/b2b.md:49-51), which takes N1 branch C.

- Inputs still in force: ADVISOR.md B1-B8, plus rulings MC-13541, MC-13542 and MC-13650..13657.
- Worktree: C:\Projects\RisuAI\.claude\worktrees\b2b, at origin/main 2c71d8c8e (read-only).
- K/ = src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/. T/ = src-tauri/gen/android/app/src/test/.
- Test IDs are K-Tn and mutant IDs are MK-n. 2194 IDs keep their own names.
- This is a proposal for Gate 1. It has not been reviewed, approved or gated.

## Revision 6 changes

| Finding | Class | Sections edited |
|---|---|---|
| R4-S1: the transport's own stop between reads had no result value, so a chunked self-stop reported as -1 would end `done` | SUBSTANTIVE, ADDRESSED as the reviewer specified | Transport contract (the sealed `TransportResult` with `SelfStopped`, and the construction rule); End decision row E3 (never done); stop table P4/P6/P7/P8; K-T32 n2 run as n2l and n2c; K-T33; MK-72; AS-24d, AS-31; RK-N (a stop after the last declared byte but before -1 is stopped) |
| R4-E1: how the transport sees the stop record, how abort is scoped, and the watchdog's exit | ADDRESSED | Transport contract (`stop` passed per call, `TransportCall.abort()`); watchdog (`sendEnded` flag, interrupt handler outside the loop, the kit asserts termination) |
| R4-E2: P5 and P6 charged the same check differently | ADDRESSED | Stop table P5/P6 (one check, cost 0); Tokens (cost from the variant; every `NoHead` costs t); INV-13 |
| R4-E3: P10 missed the CLOSE exception, and P8 lacked "Android by source" | ADDRESSED | Stop table P8, P10 |
| R4-E4: acceptance rows with no owning test | ADDRESSED | K-T7 r23-r27; K-T34 (composed J runs); MK-73; AS-1, AS-3 |
| One-pass check (b2b-plan6) | done | End decision E1-E10 cover every variant and end value once. P10 corrected: it said "done or V6", but CAP or STORE_FAIL under a cause is stopped (E9, E10) |

No other section changed.

## Revision 5 changes

| Finding / direction | Class | Sections edited |
|---|---|---|
| R3-S1: a watchdog `disconnect()` does not stop a JDK body read, and a short fixed-length body reads -1 | SUBSTANTIVE, ADDRESSED per ADVISOR-2 D2-D6 | R4 "Stop table" (new; it replaces all stop prose), "Transport contract", "End decision", "Proof classes"; INV-4a/7d; AS-7, 7a, 10a, 11, 24-29; K-T7 (fake transport), K-T32 (JDK rows), K-T33 (end vectors); MK-59, 61, 64-71; RK-K; OI-A |
| ADVISOR-2 D1: keep the stop record, the 1 s poll, HttpURLConnection, INV-7a/b/c | followed | unchanged |
| D2: one stop table and a pure end decision | followed | R4 |
| D3: transport contract, with abort as a request | followed | R4 |
| D4: completeness decided by framing | followed | R4 "End decision", INV-7d |
| D5: proof class per row | followed | "Proof classes", Required tests |
| D6: adopt (a) the seam; reject (b), (c, stream close) and (d) | followed | R4 "Rejected alternatives" |
| N1 branch C (MC-13658) | followed | RK-K, OI-A, P-8b |
| N2: the three JDK rows are written first; a row that differs on CI is reclassified, never patched with slack | followed | Stages S2, K-T32 |
| N3: `Transfer-Encoding` readable | followed (JDK row; Android goes to the device) | K-T32 t10, OI-A |
| R3-E1: the sender cannot see SYSTEM | ADDRESSED | Stop table: ABORT is one cause |
| R3-E2: BOUND reason and the race with the read timeout | ADDRESSED (A-10) | Stop table, AS-26, K-T7 r13, MK-69 |
| R3-E3: `cancelCause` on a non-Ready load | ADDRESSED | Stop table, AS-30, MK-70 |
| R3-E4: watchdog lifecycle | ADDRESSED | Stop table notes |
| R3-E5: CLEAR during the retry wait | ADDRESSED | AS-9d, K-T7 r5c, section 13 map |
| R3-E6: truncated fixed-length body on the JVM | ADDRESSED | AS-7a (RST or chunked), K-T32 t5/t6 |

## Summary

- **Route K (MC-13651).** The E1 sender, outbox, verdict table and W2 resolver are Kotlin and run in the app process. Rust gets a fixture producer and parity guards in the reply_store.rs test module; rust-check.yml runs them in CI.
- **Outbox.** It uses the reply_store v1 shape (MC-13652):
  - the live set is guarded by the outbox mutex, and a key is inserted before its directory exists;
  - readers hold the mutex per record;
  - committed fixtures, marked binary, are the format authority;
  - the reader is at least as strict as Rust.
- **Decisions are pure functions.** V1-V12 (the verdict) and the new attempt-end decision are both pure, with shared vectors. All outcomes come from the durable listing.
- **Sender order.** Prepare (POST, https, reserved headers), then gate(1), then one total, fail-closed unwrap with no notice (MC-13654), then place, open and send.
  - Transport: HttpURLConnection with no redirects, fixed length and `Connection: close`.
  - Retries only on V2, and on V4 (failure inside `connect()`).
  - Tokens are counted per attempt.
- **Stopping (revision 5).** One stop table, indexed by cause and run position, states every stop cell once.
  - A sticky `SchedStop` record takes the first cause: ABORT (clear, legacy disarm or onStopJob), MARK (polled at most every 1 s), or BOUND.
  - The transport thread stops a flowing body itself. A cross-thread `abort()` is only a request; nothing waits for it.
  - Body completeness is decided by framing, never by a bare -1. The transport's own stop is a named result (`SelfStopped`) that never ends done.
  - Stop logic is pinned with a fake transport. Three real-JDK rows pin our transport code.
  - Stopping a stalled body cross-thread is shown by source, not executed. It gates B-2c (MC-13658).
- **Notice.** One contained "reply ready" notice: V1, hidden runs only, and no stop cause. It goes on a channel created at first post, with strings in 8 locales.
- **Registration.** The sender and resolver register in the lazy factory, but `sync` stays `dormant` (`SCHED_SYNC_OPEN = false`) until B-2b2.
- **Bridge.** Ops for B-2b2 are reference design.
- **Size and questions.** Four stages, about 1,950-2,300 production lines. No open product questions.

## Requirements and scope

In scope (MC-13651; brief items 1-9):
- R1: route K and route R's cost
- R2: outbox
- R3: verdict and resolver
- R4: sender, stopping and transport
- R5: notice
- R6: registration and inertness
- R7: bridge
- R8: leftovers and MC-13541

Out of scope:
- B-2b2 work: nativeClaimPort, pageScheduleOwner (OI-3a), boot selection, the preparer (too-large, convAllowance, placeholder, `http://` refused at setup per MC-13655), intake, importScheduledPair, the switch, caps and cancel writers, export leave-out, en.ts keys, and flipping `SCHED_SYNC_OPEN`.
- OI-3b.
- Device end-to-end rows: B-2c (MC-13653). No debug arming path.
- R-3 RearmRegistry: ids 23100-23199 stay reserved.
- The tool park (MC-13541) and screens.

## Approach and stages

### R1. Route K, and what route R would have cost

The ruling is MC-13651. Each reason was REOPENED against source:
- The key stays in Kotlin (K/VaultPolicy.kt:203-220); under R it would cross JNI.
- K/ has no `System.loadLibrary` call (DV-15 is unverified).
- R needs tokio, a static outbox, 3-4 Tauri commands, an owner flag and a no-redirect reqwest client (streamed_fetch.rs:815-821 follows redirects).
- R would collide with #2279 in lib.rs.
- There is a K precedent at K/AppUpdateService.kt:374-403.

R's delta (INHERITED FROM SIZING Q1): Rust +500-650 lines, Kotlin -350 to -450, Rust tests +300, plus DV-15.

Android transport (INHERITED FROM ADVISOR B3 and ADVISOR-2):
- With fixed length and no pooled connection, a POST is not resent.
- 300-303 come back as responses; 307/308 are not followed for POST.
- There is no 401 follow-up.
- A short Content-Length or chunked body throws.
- Cross-thread `disconnect()` closes the raw socket without the stream lock (P-8, P-8b).

Cleartext: release blocks it (build.gradle.kts:54) and debug allows it (:85). B-2b2 refuses `http://` at setup (MC-13655), and the sender refuses any scheme other than https. The network security config is unchanged.

### R2. Outbox

Layout:
- Records live in `noBackupFilesDir/sched/outbox/native-reply/r/<key>/`; consumed records move to `x/`. Names follow reply_store.rs.
- `sched/` subdirectories are not counted as install loss (2303 E2).
- One instance per process: `SchedState.outbox`. Bridge requests run on the sched worker (K/SchedBridge.kt:47-66) and the sender on the job thread (K/SchedExecutor.kt:8-10), so list and consume do race with open.
- The nonce is `SchedState.incarnation`: 32 lowercase hex, the same shape as Rust `Uuid::simple` (K/SchedFiles.kt:73-80).

Lock and live set. Rust guards `LiveSet` with a mutex (reply_store.rs:295-321), inserts into it before mkdir (:590), and its readers hold it per record (:690-711, :845-873). Kotlin mirrors this:
- One private mutex guards a plain `HashSet<String>` live set. It is not the SchedState store lock (K/SchedState.kt:12-13).
- `open` steps:
  1. Under the mutex: check that the key is not live and its directory is absent, then insert it. Otherwise answer `exists`.
  2. Release the mutex.
  3. Run an explicit `mkdirs` step.
  4. Write the ticket temp into the existing directory. Temp creation never creates the record directory.
- Removal from the live set happens under the mutex, in a `finally` after the end write or after a failed open is discarded.
- These operations hold the mutex across the live check, temp sweep, classify and act steps of each record: `list` (per record), single-key `classify`, `readRange` and `consume`.
- The writer's own writes run outside the mutex. Readers skip live keys.
- The resolver and the sender use single-key classify.
- `OutboxFs` (list, size, readRange, bounded readAll, openSyncedWriter, rename, syncDir, mkdirs, removeTree, exists) has a java.io implementation and a fault/barrier fake.
- `SchedOutbox` takes a hook `afterLiveCheck(key)` that defaults to a no-op and runs under the mutex.

Writer:
- `open` refusals (reply_store.rs:577-632):
  - `invalid-key`: not a 36-byte lowercase-hex UUID;
  - `blob-too-large`: over 1 MiB;
  - `exists`;
  - `store`: on IO failure the partial record is removed.
- `open` order: live insert, mkdirs with parent fsync, ticket (temp, fsync, rename, dir fsync), then r-dir fsync.
- Ticket members: format `risu-native-reply-ticket`, v 1, key, createdMs, process, pageVersion 1, blob.
- Body:
  - It streams to `risu-write-<16 lowercase hex>.tmp` (durable_write.rs:32), then fsync, rename to body.bin, dir fsync.
  - Over 32 MiB (streamed_fetch.rs:318) it fails with `body-too-large`.
  - An IO failure gives `body-not-stored`.
- End members, in this order (streamed_fetch.rs:598-638, :700-713): format `risu-native-reply-end`, v, outcome, status, bodyBytes, visibility, detail, error, endedMs.
  - bodyBytes is written only for done.
  - status is null on stopped.
  - visibility takes `unknown|visible|hidden`; production writes visible or hidden at end time.
  - `announced` is never written.
  - error holds only fixed codes: `dns`, `connect`, `timeout`, `tls`, `io`, `aborted`, `protocol`, `short`.
- The writer never creates part.bin or parked.json.

Reader (at least as strict as Rust):
- It mirrors classify (:371-448) and list (:677-714): nothing, unreadable, terminal, dead, incomplete, plus the x/ and temp sweeps.
- Any file other than ticket.json, body.bin, end.json or the writer's temp name makes the record `unreadable`.
- `ReplyJson` reads these as unreadable:
  - a missing or wrongly typed required member;
  - an unknown outcome or detail;
  - visibility outside the set;
  - a duplicate member;
  - a lone surrogate;
  - trailing bytes;
  - an integer with a fraction or exponent, negative, or outside its Rust type (u16 status; u32 v and pageVersion; u64 ms values and bodyBytes).
- Unknown members are ignored.
- Newer or unknown records (MC-350, MC-13603 analog) are unreadable: listed, but never consumed, swept or overwritten.

Read and consume:
- `readRange` serves V1 done records only, at most 64 KiB (chunked_io.rs:379; A-4).
- `consume` mirrors Rust remove (:837-894):
  - It refuses `live`, `unreadable` and `invalid-key`.
  - Otherwise: rename to `x/<key>-<16hex>`, sync r and x, remove, sync x.
  - It answers removed or absent.
- The job never consumes (A-3).

`ReplyJson.write` matches serde_json compact output:
- `"` and `\\` escaped;
- \b \f \n \r \t;
- other characters below 0x20 as lowercase `\u00xx`;
- everything else raw, including U+2028/2029 and `/`.

Parity (rust-check.yml:23-25 and :80-82 run `cargo test --lib --locked` on any PR touching `src-tauri/**`):
- Format authority is the committed fixture set `T/resources/sched/outbox-v1/<case>/`.
  - An `#[ignore]` producer in the reply_store.rs test module writes them, following the `write_v1_fixture` pattern (:1212-1225), with fixed nonce and clock (:906-911) and `with_parts` (:563).
  - The V7 case is built through `write_end`.
- `frozen-722/` is a byte copy of src-tauri/tests/fixtures/native-reply-v1/00000000-0000-4000-8000-000000000722/.
- `.gitattributes` gains `src-tauri/gen/android/app/src/test/resources/sched/outbox-v1/** binary`.
- `outbox-reader-vectors.json` carries a `rust` column and a `kotlin` column.
  - K-T2r (CI) asserts the rust column, that rust-unreadable implies kotlin-unreadable, and that the frozen copy is equal.
  - K-T2 asserts the kotlin column.
  - K-T1 regenerates every fixture case byte for byte.

### R3. Verdict and resolver

`SchedVerdict.of(listing, reason)` is a pure function of state, outcome, status and detail (2194 PLAN:317-335).

| Row | Condition | Class | Settle reason |
|---|---|---|---|
| V1 | done, 200-299 | SUCCESS | done |
| V2 | done, 429/503/529 | RETRY | `http <status>` once no retry is left |
| V3 | done, other or no status | FINAL | `http <status>` / `http` |
| V4 | failed, transport, no status | RETRY | `network` |
| V5 | failed, transport, status present | FINAL | `network` |
| V6 | failed, body-too-large / body-not-stored | FINAL | `body too large` / `body not stored` |
| V7 | failed, detail null | FINAL | `network` (A-8) |
| V8 | stopped | FINAL | reason taken from the stop cause (stop table) |
| V9 | incomplete or dead | INTERRUPTED | `record (no end)` |
| V10 | live | treated as V9 | `record (no end)` |
| V11 | unreadable | HELD | `record (unreadable)`; never deleted |
| V12 | no listing | FINAL | `record (<reason>)` or `prepare` |

- `attempt-verdict-vectors.json` covers every row and the statuses 199, 200, 201, 299, 300, 302, 402, 428, 429, 500, 503, 529, 530 and none. B-2b2's TS copy reads the same file.
- K-T23 checks that the function is total.
- `SchedRecordResolver` (W2) runs over `SweepCandidate` attempts 1..n (K/SchedClaims.kt:440-486):
  - any V1 gives SUCCESS;
  - live, IO or an exception gives UNKNOWN;
  - otherwise OTHER, with a V11 record held.
- A recovered success posts no notice. This is an accepted limitation next to MC-13657.

### R4. E1 sender

Wiring: `SchedSender(state, vault: () -> SchedVault, visible: () -> Boolean, transport: SchedTransport, notice: SchedNotice, clock, sleeper, pollMs = SCHED_STOP_POLL_MS) : RunSender`.
- `pollMs` is 1000 in production and 10 in tests.
- The vault is resolved at send time, never when the graph is built (K/SchedPlatform.kt:228; K/VaultPolicy.kt:257-261).
- `visible` is a provider over the `SchedVisibility` built after the factory (K/SchedPlatform.kt:313-325); it answers false until set.
- RunContext gains `id`, `slot`, `slotAt`, `startedAt` and `caps` (from `DueRead.Ready`, K/SchedDue.kt:114-121).
- The executor accepts only `done|failed|skipped|missed` (K/SchedExecutor.kt:72-74), so a stopped run returns `SendOutcome("failed", <reason>, tokens)`.

Order inside `send(ctx)`:
1. **Prepare.** `request.method` must be `POST`. Headers must be an object of strings with none named (case-insensitively) `Connection`, `Accept-Encoding`, `Content-Length`, `Transfer-Encoding` or `Host`. The body must be a string. Otherwise `prepare (request)`. A scheme other than https gives `prepare (scheme)`. `preset` and `convAllowance` are present by construction: due intake already refuses an entry without them (`SchedDue.kt` checkEntry), so the sender does not repeat the check (P-12; Gate 2 g2-r1 F5, orchestrator wording fix).
2. **Gate 1:** `ctx.gate(1, 0)`. A non-cancel refusal gives failed `gate (<code>)`. A cancel follows the stop table.
3. **Unwrap once.**
   - `Error(INVALIDATED)` gives `key (invalidated)`.
   - `Error(UNREADABLE)` gives `key (unreadable)`.
   - Any other non-Value result (`Error(OTHER)`, `Error(UNAVAILABLE)`, `Flag`; K/VaultPolicy.kt:118-129) gives `key (other)`.
   - No retry, fallback, record or notice (MC-13542, MC-13654). The key is confined by reference; zeroing is not claimed.
4. **Place.** `RISU_SCHED_KEY_PLACEHOLDER_V1` must occur exactly once across the URL, header names and values, and the body.
   - bearer: `Bearer <placeholder>`.
   - header: the placeholder itself.
   - query: one parameter with the placeholder, replaced by the percent-encoded key.
   - A control character or any mismatch gives `prepare (placement)`.
   - Vectors: `placement-vectors.json`.
5. **Attempt n = 1..3.**
   - For n > 1, call `gate(n, carried)` first.
   - Then `kn = SchedRecordKey.of(id, slotKey, slotAt, n)` and `outbox.open(kn, blob)`. A refused open sends no request for that attempt and no later attempt, and settles failed `record (<code>)`.
   - Then the transport call, the end decision, the end write, and a single-key classify.
   - Then the verdict, which comes only from the listing (INV-3). Example: an end write that fails after a complete 200 gives V9 `record (no end)` with no notice.
6. **Retry** on RETRY only: at most 2 retries, waiting 20 s then 60 s (2194 5.7).
   - If `wait + 30 s` (provisional) does not fit the remaining bound, settle now from the last verdict.
   - The wait loop is "poll, then sleep 1 s".
7. **Bound** from send start: min(`caps.minutes`, 150 s) when `ctx.expedited`, otherwise min(`caps.minutes`, 9 min). Both are provisional (DV-16, P-9).
8. **Outcome.**
   - V1: inside `send`, run the notice check (R5), then return `done`. The executor settles after `send` returns (K/SchedExecutor.kt:71-88).
   - FINAL: failed with the verdict reason.
   - INTERRUPTED or HELD: failed `record (...)`.

**Stop record.** `SchedStop` holds one sticky cause, the first one observed. `poll()` checks the causes in the order ABORT, MARK, BOUND and never clears a cause once set.

| Cause | Origin | Learnt from | Settle reason |
|---|---|---|---|
| ABORT | clear, legacy disarm (`afterClear`, K/SchedRearm.kt:115) and onStopJob. The sender cannot tell these apart (RunContext has no systemStop; R3-E1) | `ctx.abort` | `stopped`. The executor maps `stopped` to `interrupted (system)` when `scope.systemStop` is set (only this reason; E6) |
| MARK | Stop, delete, switch-off or restore disarm, written as claims marks (K/SchedDue.kt:224-226; K/SchedClaims.kt:416-432) | `claims.cancelCause(claimKey)`, which re-reads claims-v1.json uncached (K/SchedClaims.kt:17-18), and gate(n) `cancelled` | `stopped` |
| BOUND | the run bound | `clock` | `interrupted (bound)` (A-10; R3-E2) |

- `cancelCause` gives "no cause" for every non-Ready load (NoFile, Fail `install-lost` or `claims-unreadable`), a missing row, a not-owned row, or a row with no mark (K/SchedClaims.kt:207-231, :539-544; R3-E3). Gate(n) and settle then decide, so a transient read problem never becomes a user stop.
- Watchdog (R3-E4, R4-E1):
  - It is a daemon thread, started at the top of `send`, that calls `poll()` every `pollMs`.
  - It sees the current attempt's `TransportCall` through an atomic reference. The sender sets the reference before `run()` and clears it after `run()` returns. When a cause is first set, and on each later poll while a call is held, the watchdog calls that call's `abort()`. An abort therefore never reaches another attempt's or another run's connection. `abort()` may block or do nothing.
  - Exit: the loop checks a `sendEnded` flag on every pass. An interrupt ends it, because the InterruptedException handler sits outside the loop. Any other Throwable is caught outside the loop, logged with a fixed code, and also ends the watchdog.
  - `send` sets `sendEnded` and interrupts the watchdog in a `finally`, without joining. Nothing in `send` waits for `abort()` to return.
  - After each test the kit joins the watchdog with a bound and asserts that it terminated. AS-29 (an abort that never returns) is the only exception.
- Read timeout: set once before `connect()` to the remaining bound plus 15 s. It is only a backstop. The end decision calls `poll()` first, so BOUND is recorded even when the platform's timeout fires first (the R3-E2 race).

**Stop table** (normative; one cell per fact):
- "Any cause" means ABORT, MARK or BOUND.
- "Cost" is this attempt's tokens under the carry rule (Tokens).
- The "Transport result" column names the `TransportResult` the position produces; the End decision row (E1-E10) gives its end record.
- Proof classes are defined in "Proof classes".

| Run position | Who notices | What unblocks | Transport result (End decision row) | Cost | Notice | Proof |
|---|---|---|---|---|---|---|
| P1 prepare | not consulted; a prepare failure is final | - | no call, no end record | 0 | none | F |
| P2 gate(n) | `poll()` just before the gate, and the gate's own `cancelled` (MARK) | - | no call, no open, no request | 0 (the gate carries n-1's per the rule) | none | F (gate with real SchedClaims) |
| P3 unwrap and place | `poll()` before open | - | no call, no end record | 0 | none | F |
| P4 after open, before connect | the transport's check before `connect()` | - | `SelfStopped(BEFORE_CONNECT)` (E3) | 0 | none | F |
| P5 connect | watchdog `abort()` request | the connect timeout (30 s) at worst | `NotConnected` with a cause set (E1) | 0 | none | F; Android by source |
| P6 connected, request body write | the transport's single check after `connect()` returns and before the write (R4-E2: one check, not two); then watchdog `abort()` during the write | the write fails or completes | `SelfStopped(BEFORE_WRITE)` at the check (E3); `NoHead` if the write is aborted (E2) | 0 at the check; t once the write has begun | none | F |
| P7 head wait | the transport's check before `getResponseCode`; watchdog `abort()` | JDK: `disconnect()` throws in the reading thread (executed, ADVISOR-2); Android: socket close (source); the read-timeout backstop | `SelfStopped(BEFORE_HEAD)` at the check (E3); `NoHead` if aborted while waiting (E2) | t | none | F; J (n1); Android by source |
| P8 body flowing | the transport's check before every body read; it closes its own connection | the reading thread itself | `SelfStopped(BETWEEN_READS)` (E3), whatever the framing | t | none | F; J (n2l, n2c); Android by source (the same `disconnect()` path) |
| P9 body stalled | watchdog `abort()` | Android: raw-socket close (source, not executed). JDK: none; it returns at the server's own end or at the read-timeout backstop (g1-r3 probe) | Android by source: `Body(ERROR)` (E8). JDK: whatever the read returns when it ends (E4-E10) | t | none | F (an abort that does nothing); Android by source; Device (OI-A) |
| P10 body complete, before the end write | any later cause | - | `Body(MINUS_ONE)` with LENGTH reached or CHUNKED: done (E4, E6; INV-7d). A CLOSE -1 under a cause is stopped (E7, RK-N) | t | none (a cause is set) | F |
| P11 end written, classify | the recorded cause | - | the call has already returned | t | none | F |
| P12 after a RETRY verdict, retry wait (each step and the last sleep) | `poll()` each step; MARK in the last sleep is caught by gate(n+1) or the watchdog | the sleeper step (1 s) | no call for n+1 | per the carry rule | none | F (fake sleeper) |
| P13 notice check (V1) | `poll()` once | - | - | t | suppressed | F |
| P14 after `send` returns | not consulted by the sender; the executor settles the outcome | - | - | - | - | existing B-2a |

Settle once a cause is set:
- The final verdict is V1: settle `done`, with the notice suppressed (P10, P11, P13).
- The run ended at P2-P12 for any other reason: settle failed, with the cause's reason from the Cause table. This includes a RETRY verdict that the cause prevented from retrying.
- Exception: a non-RETRY final verdict that was written before the cause was first set keeps its own reason. Example: a completed 402 followed by onStopJob keeps `http 402` (AS-11b).
- Settle state and reason are derived from the cause, never from an exception class.

**Transport contract** (`SchedTransport`; ADVISOR-2 D3; R4-S1, R4-E1):
- `transport.open(request, sink, stop): TransportCall` builds one call for one attempt.
  - `stop` is the send's `SchedStop` read view, passed per call. The transport holds no stop state of its own.
  - `TransportCall.run()` makes one connection, returns a `TransportResult` and never throws (B5).
  - `TransportCall.abort()` acts only on that call's connection.
- `abort()` may be called from any thread, any number of times, before, during or after `run()`. It may block or do nothing. The cause is always set before the call.
- After an abort request, `run` returns at the read timeout at worst. How promptly it returns depends on the runtime (proof classes), and no sender outcome depends on it.
- The transport checks `stop.isSet` at four points:
  - before `connect()`;
  - once after `connect()` returns, which is also the check before the request write;
  - before `getResponseCode()`;
  - before every body read, including the read that would return -1 after the last declared byte.

  When the record is set, the transport closes its own connection and returns `SelfStopped(point)`, where point is BEFORE_CONNECT, BEFORE_WRITE, BEFORE_HEAD or BETWEEN_READS.
- `TransportResult` is a sealed type, so no other combination exists:
  - `NotConnected(code)`: `connect()` threw (the V4 boundary, A-8);
  - `NoHead(code)`: after `connect()` returned and before a head (V7);
  - `SelfStopped(point, status?, framing?, bytes)`;
  - `Body(status, framing, bytes, end)`. Framing is LENGTH(n), CHUNKED or CLOSE, read from the response headers. End is MINUS_ONE, ERROR, CAP or STORE_FAIL.
  - `code` is always a fixed code.
- Construction rule (R4-S1):
  - Each value is built only at the one place in the transport where its event happened. `Body(MINUS_ONE)` is built only where a platform read returned -1, `Body(ERROR)` only in the read loop's exception handler, and `SelfStopped` only where a stop check found the record set.
  - The result has no default value; every exit returns its own constructed value.
  - So no value is inferred from -1 or from an exception alone, and a stopped attempt's end never depends on how the transport fills a field.
- `UrlConnectionTransport` (production) sets:
  - `requestMethod=POST`, `instanceFollowRedirects=false`, `setFixedLengthStreamingMode`, connect timeout 30 s;
  - the request headers, then `Connection: close` and `Accept-Encoding: identity` last;
  - `abort()` calls this call's `disconnect()`.
- A 3xx is a done record (V3). E1 bodies may be SSE (2194 PLAN:219, :277, :371).

**End decision** (ADVISOR-2 D4; R4-S1):
- `SchedAttemptEnd.of(result, stopSet)` is pure. Its vectors are in `attempt-end-vectors.json`.
- `stopSet` is read through `poll()` when the decision is made.
- Every `TransportResult` variant and end value maps to exactly one row. This was checked in one pass against the stop table's "Transport result" column.

| Row | Transport result | No stop cause | Stop cause set |
|---|---|---|---|
| E1 | `NotConnected` | failed, transport, no status (V4) | stopped (V8) |
| E2 | `NoHead` | failed, detail null (V7) | stopped |
| E3 | `SelfStopped(any point)` | unreachable: the transport self-stops only after seeing the sticky cause. The vector still decides stopped, never done | stopped |
| E4 | `Body(MINUS_ONE)`, LENGTH(n), bytes = n | done, status (complete) | done (complete; INV-7d) |
| E5 | `Body(MINUS_ONE)`, LENGTH(n), bytes != n | failed, transport, status kept (V5), error `short` | stopped |
| E6 | `Body(MINUS_ONE)`, CHUNKED (the platform saw the terminator) | done | done |
| E7 | `Body(MINUS_ONE)`, CLOSE | done | stopped (an unframed -1 after an abort request is not trusted) |
| E8 | `Body(ERROR)`, any framing | V5 | stopped |
| E9 | `Body(CAP)` | failed body-too-large (V6) | stopped |
| E10 | `Body(STORE_FAIL)` | failed body-not-stored (V6) | stopped |

- The stop check runs before every read. So a stop seen after the last declared byte, but before the read that returns -1, is `SelfStopped` and ends stopped. A chunked terminator is known only from the platform's -1, so the same holds for CHUNKED. This is stated and accepted (RK-N; AS-31).
- SSE travels inside one of these framings. The sender does not parse events.
- A close-delimited body cut short by the peer cannot be told apart from a complete one by any client, so it reads as V1. This is an accepted limitation; intake's parse gate (2194 S6) is the second check.
- A short body giving V5 stays within 2194 5.7, so no new verdict row is needed.

**Proof classes** (ADVISOR-2 D5; N2):

| Class | Rows | Does not prove |
|---|---|---|
| F: JVM, fake transport implementing the contract (latches, fake clock) | every sender, stop, retry, gate, token and verdict row; P1-P14; an abort that does nothing, followed by a complete body (done, no notice) or a short one (stopped); an abort that never returns (`send` still returns) | that the production transport meets the contract |
| J: JVM, real JDK `UrlConnectionTransport`, local server answering `Connection: close` | exactly three stop/EOF rows, written first in S2 (N2): n1 head-wait abort (the server sees the close while it still holds, then stopped); n2 flowing-body stop against a trickling server, run as n2l (Content-Length) and n2c (chunked). Each gives `SelfStopped(BETWEEN_READS)` within one read and an end decision of stopped, and the server sees the close before its last chunk; n3 short Content-Length ended by FIN with no cause (V5). Also non-stop transport rows t1-t10 (K-T32) | Android behaviour; a stalled body |
| Android by source (API 26-36; files byte-identical at tags 8, 9, 10, 14, 15, 16; ADVISOR-2) | `disconnect()` reaches `Http1xStream.cancel`, then `connection.cancel()`, then a raw socket close without the stream lock; short Content-Length and chunked bodies throw | that a thread blocked in a TLS read then returns; vendor builds; API 24-25 |
| Device (OI-A; gates B-2c acceptance, MC-13658) | a stalled body stopped cross-thread: the read ends, the server sees the close, one accept; chunked and Content-Length variants; a short Content-Length by FIN | - |

- Rule (N2): if a J row behaves differently on the CI image, it is reclassified as F plus Device. It is never made to pass by adding timing slack.
- J rows assert ordering with latches. Wall-clock limits serve only as hang timeouts.

**Rejected alternatives** (ADVISOR-2 D6):
- (b) Short read timeouts in a loop: rejected. A JDK read resumes after a timeout, but an Android read timeout can close the socket (Okio.java:219-221).
- (c) Closing the response stream from the watchdog: rejected. The JDK blocks that close, and on Android it drains the source. The captured raw socket stays only as the N1 branch B fallback.
- (d) Another HTTP client: rejected. It would be a new dependency in the key path (MC-13200).

**Tokens** (B2; scheduleClaimPort.ts:22-26; K/SchedClaims.kt:354-411; R4-E2):
- An attempt costs 0 when it never reached the transport (prepare, key or gate failures; V12), or when its result is `NotConnected` (V4) or `SelfStopped(BEFORE_CONNECT or BEFORE_WRITE)`.
- Every other result costs `promptTokensEstimate + maxTokens` (t). This includes every `NoHead`, even one raised right after `connect()` before a byte was written (AS-7c). Over-charging is safe (RK-E). The cost is derived from the result variant alone.
- `gate(n)` carries attempt n-1's cost.
- `usedTokens` carries the uncarried attempt: 0 after `cap-tokens`, attempt n-1's cost after `cancelled`, otherwise the last attempt's cost.
- Vectors: `token-carry-vectors.json`, shared with the TS port. It has a row for each result variant.
**Blob (A-1).** `{v:1, kind:'sched', id, slot, slotAt, attempt, arm:{hash, at}, stamp, installId, conversationId, preset, startedAt, text, format, readRule}`.
- `format` and `readRule` are opaque values taken from `entry.request`.
- The blob is at most 1 MiB and never contains the key, URL or headers.

convAllowance: present by construction (due intake checks it); the sender does not decrement it (OI-B).

### R5. Hidden-run notice (MC-13650, 13656, 13657)

- `SchedNotice` is introduced in S2 and `SchedNotifier` in S3.
- Channel `scheduled_runs_v1`: IMPORTANCE_DEFAULT, created at first post, never at graph build.
- Notification:
  - id 7423 (7421 and 7422 are taken; K/ReplyNotifier.kt), with the record key as tag;
  - `VISIBILITY_PRIVATE`, titled `entry.notice.title`;
  - `setPublicVersion` carrying only `entry.notice.publicTitle` (2194 MS20; K/SchedDue.kt:347-348), falling back to app_name;
  - no body, icon `ic_stat_risutanium`, autoCancel.
- `shouldPost` (pure) requires all of these: V1, no stop cause from `poll()`, `visible()` false, notifications enabled, channel importance not NONE.
- It is not gated on the reply opt-in (MC-13657), and no other notice exists (MC-13654).
- The post is wrapped in try/catch Throwable with a fixed log code and never changes the `done`.
- Strings `sched_channel_name` and `sched_channel_description` go in `values/` plus the 7 app locales (MC-13656). The translator writes them (MC-058) and confirms the folders (OI-F).

### R6. Registration and inertness

- `schedStateWith(fs, outboxFs, dir, b64, wire)` is pure, with no I/O or Keystore access. It registers the sender and resolver, and `SchedAndroid.graph` uses it as the factory (K/SchedPlatform.kt:308-329).
- `const val SCHED_SYNC_OPEN = false` is added. SchedBridge gains a constructor parameter with a default, `syncOpen: Boolean = SCHED_SYNC_OPEN`. `sync` answers `dormant` when `runSender == null || !syncOpen` (today's check is at :77-79).
- `MainActivity.newSchedBridge()` (K/MainActivity.kt:531) is the only production construction. It is unchanged and does not pass `syncOpen`. B-2b2 flips the constant (OI-E).
- The SchedBridgeTest kit (:38) passes `syncOpen = true`, so these tests keep running (K-T31): :97, :108, :119, :236, :266. The test at :87 is unchanged.
- K-T25 pins that a default bridge with a sender answers `dormant` and creates no file.
- K-T25b asserts, in `theActivityWiresTheListenerBranchAndTheLegacyDisarm` (:328-335), that `newSchedBridge` does not contain `syncOpen`.
- Without sync there is no install.json. claim, recordOutcome and noteAttempt then refuse (K/SchedClaims.kt:207-212, :298-302), and outboxList creates nothing.
- `aRunSenderIsNeverRegisteredByDefault` (SchedExecutorTest.kt:315) still holds.

### R7. Bridge surface for B-2b2 (reference design; B-2b2's Gate 1 may amend it)

New `SchedCommand` subclasses (K/BridgeScope.kt:115-127) are parsed in `schedCommand` (:149-199). Arguments are flat scalars; nested values are passed as JSON strings. Replies go through `encodeSchedReply` (:414-436), and a Throwable answers `other`.

| Op | Args | Reply | Rule |
|---|---|---|---|
| claim | instance, id, slot, slotAt, rev?, armHash | {claimKey, recordKey} or code | The owner is built natively (page, current incarnation, registered instance). Another instance answers `not-owned`. No host is taken from the page (:345). `rev` is optional (A-6) |
| noteAttempt | claimKey, instance, n, tokens | {ok} or {code, cause?} | `cause` is an additive GateResult field |
| claimState | claimKey, instance | {owned, state, cancel} | Advisory, for the page's polling |
| settle | claimKey, instance, state, reason, tokens | {} or code | The atomic decide step (A-5). It re-checks `claimed` and owner under the lock (:387-411) and has no cancel check |
| recordOutcome | instance, id, slot, slotAt, skipped or missed, reason | {} or code | Claimless and owner-stamped, with no `day` change. Refusals: `switch-off`, `resolved` (a row with slotAt' >= slotAt), `bad-state`, `io`, `claims-unreadable`. Needs install Ready. Pinned by `record-outcome-vectors.json` |
| snapshot | json [{id, armHash}] | {switchOn, caps, views} | The arm only when its hash matches. The newest row, `opaque` or null |
| listOutcomes / ack / resolveAbandoned | - / json keys / - | rows / {} / rows | :498, :517. resolveAbandoned is a sweep with the resolver, then list |
| outboxList | cursor, limit (default 8) | {items, next} | No `error` or `visibility`. `problem` is a fixed code |
| outboxRead | key, offset, len | {b64, total} or code | V1 only, at most 64 KiB |
| outboxConsume | key | removed, absent or code | R2 refusals |

- B-2b2's adapter evaluates `decide` with `owned: true` and maps `not-owned` to `unowned`. The single caller is at scheduledRun.ts:329 (INHERITED FROM ADVISOR).
- `settle` accepts skipped and missed only for an owned row; recordOutcome fills that gap (this corrects 2302 L8).

### R8. Leftovers and MC-13541

- OI-4: native already answers `too-large` (K/SchedDue.kt:29, :221). Mapping it is B-2b2's job.
- OI-10: the vectors are reused.
- 2303 E3: rev is never bumped by `claimState` or `snapshot`.
- 2303 E4: handled in R6.
- OI-11:
  - register: R6;
  - resolver: R3;
  - bound: R4 step 7, with DV-16 in B-2c;
  - A2: R7;
  - RK-h: tokens;
  - DV-15: void;
  - ack reconciliation: B-2b2.
- OI-3a goes to B-2b2. OI-3b is deferred.
- MC-13541: E1 makes one provider request (MC-13413), and the body (possibly SSE) is stored raw. There is no tool loop, no park, no parked.json and no part.bin. Tool presets are refused by B-2b2 (2194 PLAN:116).

### Stages (MC-13605: each a fresh Sonnet coder, with Opus review per stage)

- **S1:** OutboxFs; SchedOutbox; ReplyJson; SchedVerdict and the resolver; fixtures and `.gitattributes`; reader, verdict and token vectors; the Rust producer and K-T2r. About 800-900 lines. Contracts: format, durability, GC.
- **S2:**
  - First, the J rows n1, n2l, n2c and n3 (N2), using a minimal `UrlConnectionTransport`. Any row that differs is reclassified (proof-class rule) and recorded in the stage handoff.
  - Then: the RunContext fields; `cancelCause` (the review scope names SchedClaims.kt); `SchedNotice`; `SchedStop` and the watchdog; `SchedAttemptEnd` with its vectors; placement; the full transport; the sender; the fake transport kit.
  - About 750-850 lines. Contracts: security, the send gate, stopping, spend.
- **S3:** SchedNotifier; strings (translator); `schedStateWith`; `SCHED_SYNC_OPEN` and `syncOpen` with the SchedBridgeTest changes; the executor `stopped` mapping. About 180-230 lines.
- **S4:** SchedClaims recordOutcome, claimState, snapshot and GateResult.cause; the bridge commands. About 330-420 lines.

Order: S1 to S4. Each stage ends with its tests green, its mutants killed in a scratch copy, `:app:testUniversalDebugUnitTest`, `cargo test --lib` when Rust or fixtures changed, and its review.

## Expected files

New (K/):
- OutboxFs.kt, SchedOutbox.kt, ReplyJson.kt
- SchedVerdict.kt (table and resolver)
- SchedAttemptEnd.kt
- SchedPlacement.kt
- SchedTransport.kt (contract, TransportResult, UrlConnectionTransport)
- SchedStop.kt (record and watchdog)
- SchedSender.kt, SchedNotice.kt, SchedNotifier.kt

Changed (K/):
- SchedState.kt
- SchedExecutor.kt
- SchedClaims.kt
- SchedBridge.kt
- BridgeScope.kt
- SchedPlatform.kt

MainActivity.kt is unchanged.

Root: `.gitattributes` (one line).

Resources: `res/values/strings.xml` plus 7 locale files.

Changed tests: SchedBridgeTest.kt (the kit, plus the text assertion) and SchedExecutorTest.kt.

New tests:
- SchedOutboxTest, SchedOutboxRaceTest, ReplyJsonTest
- SchedVerdictTest, SchedAttemptEndTest, SchedRecordResolverTest
- SchedPlacementTest
- SchedTransportJdkTest (J rows and t-rows), SchedComposedJdkTest (K-T34), SchedTransportConfigTest
- SchedSenderTest and FakeTransport (F), SchedStopTest
- SchedTokenCarryTest, SchedNotifierPolicyTest, SchedRegistrationTest
- SchedClaimsBridgeOpsTest, SchedBridgeOpsParseTest

New resources (T/resources/sched/): `outbox-v1/<case>/...`, `outbox-reader-vectors.json`, `attempt-verdict-vectors.json`, `attempt-end-vectors.json`, `placement-vectors.json`, `token-carry-vectors.json`, `record-outcome-vectors.json`.

Rust: src-tauri/src/reply_store.rs, test module only.

Not touched: the manifest, the network security config, TS, en.ts.

## Invariants and compatibility

- **INV-1:** a ticket exists before any request byte. A refused open sends no request for that attempt and makes no later attempt.
- **INV-2 / INV-2a:** there is one SchedOutbox per process. The live set is touched only under the outbox mutex. Insert happens before mkdir. Readers hold the mutex per record. That mutex is never the SchedState lock.
- **INV-3:** outcomes come only from `SchedVerdict.of` on a fresh listing.
- **INV-4:** every attempt passes noteAttempt first.
- **INV-4a:** the stop table is complete over P1-P14 and every cause. A cause is sticky and decides before any failure class. Nothing waits for `abort()` to return.
- **INV-5:** the plaintext key exists only inside `send` and the transport. It never reaches RunContext, the blob, record files, logs, bridge replies, notifier fields, exception messages leaving the transport, or claims. No URL text reaches errors, logs or replies.
- **INV-6:** none of these is ever sent: a non-POST request, a reserved header, a non-https URL, any non-Value unwrap result, a placement mismatch, or a non-string header or body.
- **INV-7:** a 3xx is never followed.
  - INV-7a: fixed length.
  - INV-7b: `Connection: close`, with no pooled connection.
  - INV-7c: V4 only for a failure inside `connect()`.
- **INV-7d:** completeness is decided by framing (end decision). A complete body (a platform -1 with the declared length reached, or the chunked terminator) is done even when a cause is set. A bare -1 counts as complete only for CLOSE framing with no cause. A `SelfStopped` result is never done.
- **INV-8:** Kotlin records are byte-identical to the fixtures. The rust column holds, and rust-unreadable implies kotlin-unreadable (CI).
- **INV-9:** unreadable, newer and unknown outbox records are never deleted or consumed. An unreadable or newer claims file is never overwritten (K/SchedClaims.kt:19). B-2a's `pruneRows` (:571-583) is unchanged.
- **INV-10:** a production-built bridge answers `dormant` while `SCHED_SYNC_OPEN` is false.
- **INV-11:** at most one notice: V1, hidden, no stop cause, publicTitle only. A failed post changes nothing.
- **INV-12:** the record key is UUIDv5 of `"<id>\n<slotKey>\n<slotAt>\n<n>"`, one per attempt.
- **INV-13:** the day total gains one amount per attempt whose result is not `NotConnected` or `SelfStopped(BEFORE_CONNECT or BEFORE_WRITE)` (Tokens). Nothing is added for V4, V12, stops at P1-P5 or at P6's check, or recordOutcome. Every `NoHead` is charged.

Compatibility:
- MC-175/MC-223: no .bin, .rtb or store2 change.
- MC-350: the outbox stays closed until B-2b2, and newer records are held.
- MC-697: no rewrite.

Critical contracts changed (for opus-reviewer), with the failure scenario each guards:
- **Persisted format** (outbox v1, blob A-1, recordOutcome rows): reader drift drops a held record.
- **Durability and commit order:** a crash after the ticket; consume racing open; the end write failing after a 200.
- **Security enforcement** (POST and https only, reserved headers, fail-closed unwrap, placement, no redirect, fixed length, confinement): a redirect to an attacker host; an invalidated key; a URL or key in an exception.
- **Lifecycle and GC:** the sweep runs under the mutex.
- **Send gate, stop and spend** (stop table, end decision, token carry, V4/V7): Stop or switch-off while streaming keeps billing; a short body is recorded as a reply.

Amendments returned to the 2194 PLAN (OI-C):
- **A-1:** blob `format` and `readRule`.
- **A-2:** slotAt is part of the key.
- **A-3:** the job never consumes.
- **A-4:** readRange is V1 only.
- **A-5:** settle is the atomic decide step; claimState is advisory.
- **A-6:** rev is optional and the owner is native.
- **A-7:** MC-13654 replaces AS-2-8/B2-T11's needs-you notice.
- **A-8:** V4 means a failure inside `connect()`; V7 means after connect, before the head.
- **A-9:** "polls the mark between chunks" (5.8) becomes a poll of at most 1 s for the whole send, plus a transport check between reads.
- **A-10:** a run that reaches the bound settles failed `interrupted (bound)`. 2194 V8 lists only `stopped` and `interrupted (system)` (R3-E2).

## Acceptance scenarios

All rows are proof class F unless marked J or Device.

Delivery and verdicts:
- **AS-1:** hidden 200. k1 done 200 `hidden`; notice (publicTitle) posted inside `send`; then done. Read, then consume. (F: K-T7 r23. Composed J: K-T34 c1.)
- **AS-2:** visible 200. As AS-1, but with no notice.
- **AS-3:** 503 with an error body, then 200. Two records, done, attempt 2. Tokens: gate1 0, gate2 t, settle t. (F: K-T7 r1. Composed J: K-T34 c2.)
- **AS-3b:** refused once, then 200. k1 V4, k2 V1, day t.
- **AS-4:** 503 three times. `http 503`, day 3t.
- **AS-4b:** 429, 429, 200. The waits are 20 s then 60 s.
- **AS-5:** 402. One request, `http 402`, no notice.
- **AS-6:** 302 and 307 are not followed; `http 302`. (Also J t2.)
- **AS-7:** a head (200, and separately 503), then ERROR before any body byte. V5, no retry, `network`. (J t5 uses RST via `setSoLinger(true, 0)`.)
- **AS-7a:** a head, some bytes, then ERROR. V5. (J t6 uses chunked cut short; R3-E6.)
- **AS-7b:** refused three times. V4, day 0.
- **AS-7c:** `NoHead`. V7, day t.
- **AS-8:** invalidated key. No record, no request, `key (invalidated)`, no notice.
- **AS-8b:** `http://`, GET, or a `Connection` header. `prepare (...)` with no gate.

Stops:
- **AS-9:** a mark during the 20 s wait. Sleeper total under 20 s, no gate(2), `stopped`.
- **AS-9b:** a mark before gate(1). `cancelled`; no vault call, no record, no request; `stopped`.
- **AS-9c:** a mark during the last sleep step. No k2; `stopped`.
- **AS-9d (R3-E5):** a CLEAR during the wait. No k2; `stopped`.
- **AS-10a:** a CLEAR while the body flows. Abort requested, end stopped, `stopped`, no notice.
- **AS-10b:** a CLEAR after a V1 end, before the notice. done; no notice.
- **AS-11:** onStopJob (ABORT) mid-body. `stopped`, then the executor maps it to `interrupted (system)`.
- **AS-11b:** onStopJob after a completed 402. `http 402` is kept.
- **AS-24:** a real `mark()` with causes `switch-off`, `stop` and `delete`, at P8 (flowing) and separately at P9 (a stalled fake that returns only after `abort()`). Abort is requested within one poll. End stopped, `stopped`, no notice, no gate(2). The Android half of P9 is Device (OI-A).
- **AS-24b:** a mark at P7 (head wait). End stopped, status null. (J n1: the server sees the close while it is still holding.)
- **AS-24c:** control. The same stream with no mark completes `done` and posts.
- **AS-24d (J n2l, n2c):** a trickling server and a mark, with Content-Length and with chunked framing. The transport stops within one read and returns `SelfStopped(BETWEEN_READS)`. The end decision gives stopped, never done (for chunked too). The server sees the close before its last chunk.
- **AS-25:** the body completes (LENGTH reached, or chunked terminator), then a cause is set before the end write. done, no notice.
- **AS-26 (R3-E2):** BOUND mid-body. End stopped, settle `interrupted (bound)`. If the platform's read timeout fires first, `poll()` at the end decision still records BOUND.
- **AS-27 (J n3, F):** a short Content-Length ended by FIN with no cause. V5 `network`, no retry.
- **AS-28:** an abort that does nothing, then a complete body: done, no notice. Then the same with a short body: stopped.
- **AS-29:** an abort that never returns. `send` returns when the transport returns, and the watchdog is left blocked (daemon).
- **AS-30 (R3-E3):** claims-v1.json is unreadable during streaming. `cancelCause` reports no cause and the run completes. Gate and settle decide.
- **AS-31 (R4-S1):** a cause is set after the last declared byte but before the read that returns -1. `SelfStopped(BETWEEN_READS)`, stopped, no notice (RK-N).

Resolver, format and inertness:
- **AS-12 to AS-14:**
  - Death after the ticket: OTHER.
  - Death after a V1 end: SUCCESS, `recovered`, no notice.
  - k1 V1 with k2 unreadable: SUCCESS, and k2 is held.
- **AS-15:** over 32 MiB: `body-too-large`.
- **AS-16:** fixtures match, and both vector columns hold.
- **AS-17:** a production-built bridge with registration answers `dormant` and leaves no files.
- **AS-18:** bridge round trips.
- **AS-19 (Device, DV-B2a-1 shape, MC-13653):** Note 9, release and debug. Update, reboot, open, hide. No crash, no notification, no `scheduled_runs_v1` channel in dumpsys, no `sched/outbox`.
- **AS-20:** (a) a writer blocked after mkdir; (b) consume blocked after its live check while open runs. The record survives both.
- **AS-21:** expedited, 429 at 100 s. No wait is started; `http 429`.
- **AS-22:** the end write fails after a 200. `record (no end)`, no notice.
- **AS-23:** a refused open at attempt 1, and separately at attempt 2. No request for that attempt; `record (<code>)`.

## 2194 section 13 map (2194 PLAN:41)

AS-W1..W6 belong to W-1 (#2277).

| 2194 | B-2b1 native half | Elsewhere |
|---|---|---|
| AS-2-1 | AS-1 | import: B-2b2; DV-7: B-2c |
| AS-2-2 | none (rearm is B-2a) | DV-8: B-2c |
| AS-2-3 | none (the executor defers while visible, B-2a) | page run: B-2b2 |
| AS-2-4 | K-T29 (one instance) | mirror: B-2b2; DV-13: B-2c |
| AS-2-5 | gate after marks (AS-9b, 9c, K-T9); sending attempt stopped (AS-10a ABORT, AS-24 MARK, AS-24b) | stalled body on Android: Device (OI-A); late V1 held and consume: B-2b2 |
| AS-2-6 | none | B-2b2 |
| AS-2-7 | none (`late` is B-2a) | B-2b2 |
| AS-2-8 | AS-8 (A-7, MC-13654) | - |
| AS-2-9 | AS-24 (`switch-off`), AS-24d | no further claims: B-2a; stalled body: Device |
| AS-2-10, 11, 12, 14 | none | B-2b2 |
| AS-2-13 | AS-3, AS-3b | import once: B-2b2 |
| AS-2-15 | AS-5 | consume: B-2b2 |
| AS-2-16 | AS-4 | consume: B-2b2 |
| AS-2-17 | AS-9, 9c (MARK), AS-9d (restore CLEAR during the wait) | - |
| AS-2-18 | AS-6 | B-2b2 |

## Required tests

- JVM tests run in `:app:testUniversalDebugUnitTest` (ci.yml:248). Rust tests run in `cargo test --lib --locked` (rust-check.yml:80-82).
- Every reproducer is DESIGNED, NOT DEMONSTRATED. Its pre-fix base is the stage code with the named mutant applied.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| K-T1 | writer bytes | compat guard; reproducer vs MK-1, 32 | S1+MK-32: bodyBytes is 0 instead of null on a failed record | outbox-v1 Rust-produced cases + frozen-722 (MC-329) |
| K-T2 | reader, kotlin column | reproducer vs MK-2, 3, 31, 34, 47 | S1+MK-34: `status-1e2` reads as terminal | outbox-reader-vectors.json |
| K-T2r | rust column; implication; frozen copy | compat guard (CI) | n/a | same |
| K-T3 | ticket before send; the job never consumes | reproducer vs MK-4, 44 | S2+MK-4: a request is sent with no ticket | fakes |
| K-T4 | write faults | reproducer vs MK-5 | S1+MK-5: no r-dir fsync | fault fake |
| K-T5 | verdict vectors | reproducer vs MK-35, 36, 37 | S1+MK-36: 402 reads RETRY | attempt-verdict-vectors.json |
| K-T6 | resolver | reproducer vs MK-38 | S1+MK-38: OTHER where SUCCESS is expected | SchedOutbox records |
| K-T7 | F sender rows. r1 AS-3; r1b 3b; r2 23; r3 5; r4 4; r5 9; r5b 9c; r5c 9d; r6 9b; r7 6; r8 7; r9 7a; r10 7b; r11 7c; r12 15; r13 26; r14 4b; r15 22; r16 24; r16b 24b; r16c 24c; r17 25; r18 28; r19 29; r20 30; r21 AS-10a; r22 AS-11; r23 AS-1; r24 AS-2; r25 AS-8b (with K-T27); r26 AS-10b; r27 AS-11b (the real sender: a later ABORT keeps `http 402`; K-T14 covers only the executor mapping); r28 AS-31 | reproducers vs MK-7, 13, 15, 16, 20, 24, 28, 39-43, 45, 46, 58, 59, 61, 68, 69, 70, 73 | S2+MK-59 (the watchdog polls only `ctx.abort`): in r16 the stalled fake is never asked to abort and the bounded wait fails. S2+MK-68 (`send` waits for `abort()`): r19 never returns | FakeTransport (latch-driven phases; `abort()` that is honoured, ignored or never returns); real SchedClaims and `mark()`; fault OutboxFs; fake sleeper and clock; pollMs 10 |
| K-T8 | placement | reproducer vs MK-8, 16b, 17 | S2+MK-8: a doubled placeholder is sent | placement-vectors.json |
| K-T9 | gate per attempt with real claims | reproducer vs MK-41 | S2+MK-41: r5b with the watchdog disabled sends attempt 2 | real `mark()` |
| K-T10 | token carry | reproducer vs MK-6, 29, 48 | S2+MK-48: AS-23's day total is t | token-carry-vectors.json |
| K-T11 | unwrap fails closed (INVALIDATED, UNREADABLE, OTHER, UNAVAILABLE, Flag) | reproducer vs MK-9b, 22, 46b, 63 | S2+MK-63: `Flag` sends | fake vault |
| K-T12 | key and URL confinement | reproducer vs MK-9, 26, 49 | S2+MK-49: the scan finds `canary-host.invalid` | synthetic key, URL canary, throwing fake per placement |
| K-T13 | notice policy and builder | reproducer vs MK-10, 24, 50-53, 62 | S3+MK-62: V1 with a MARK posts | pure `shouldPost`; builder seam |
| K-T14 | executor `stopped` mapping | reproducer vs MK-11, 54 | S3+MK-54: AS-11b gives `interrupted (system)` | SchedExecutorTest |
| K-T15 | registration | reproducer vs MK-12, 30 | S3+MK-30: vault called at build | temp state |
| K-T16 | list on an absent root | compat guard | n/a | empty dir |
| K-T17 | recordOutcome | reproducer vs MK-55, 56 | S4+MK-55: a row is written with the switch off | record-outcome-vectors.json |
| K-T18 | bridge parse | reproducer vs MK-14 | S4+MK-14: a nested argument is accepted | literals |
| K-T19 | outboxRead V1 only | reproducer vs MK-45b | S1+MK-45b: a 503 body is served | done-503 |
| K-T20 | consume refusals | reproducer vs MK-43b, 14b | S1+MK-14b: a v2 record is removed | v2 ticket |
| K-T21 | claimState cause | reproducer vs MK-15b | S4+MK-15b: no `cancel` | real `mark()` |
| K-T22a/b | writer barrier and consume barrier (AS-20) | reproducer vs MK-18 / MK-19 | S1+MK-19: consume removes the empty dir and open answers `store` | `afterLiveCheck` hook; mkdir barrier |
| K-T23 | verdict totality | compat guard | n/a | reader outputs |
| K-T24 | bound by expedited (AS-21) | reproducer vs MK-25 | S2+MK-25: the wait starts | fake clock |
| K-T25 / 25b | default bridge dormant / `newSchedBridge` text | reproducer vs MK-23 / 23b | S3+MK-23: non-dormant and install.json appears | default bridge / activity text |
| K-T26 | transport configuration and header ownership | reproducer vs MK-13, 27, 28, 60 | S2+MK-60: keep-alive is recorded | recording HttpURLConnection subclass |
| K-T27 | scheme | reproducer vs MK-21 | S2+MK-21: transport called | fakes |
| K-T28 | native owner | reproducer vs MK-33 | S4+MK-33: `android-job` becomes live | real claims |
| K-T29 / 29d | one instance / second instance | reproducer vs MK-57 / diagnostic | S1/S4+MK-57: open record listed not `live` (incomplete or dead), temp swept | real state |
| K-T30 | per-attempt keys | reproducer vs MK-58 | S2+MK-58: attempt 2 answers `exists` | record-key-vectors.json |
| K-T31 | B-2a bridge guards with `syncOpen = true` | compat guard | n/a | SchedBridgeTest kit |
| K-T32 | J rows (real JDK `UrlConnectionTransport`, loopback, server sends `Connection: close`). n1 head-wait abort (AS-24b); n2l and n2c flowing-body stop, with Content-Length and with chunked framing, each asserting `SelfStopped(BETWEEN_READS)` and an end decision of stopped (AS-24d); n3 short CL by FIN (AS-27). t1 one accept per call; t2 3xx returned; t3 refused gives `NotConnected`; t4 closed before head gives `NoHead`; t5 head then RST gives `Body(ERROR)`; t6 chunked cut short gives `Body(ERROR)`; t7 close-delimited FIN gives `Body(MINUS_ONE, CLOSE)`; t8 cap; t9 `call` never throws; t10 `Transfer-Encoding` and `Content-Length` readable (N3) | reproducers vs MK-66 (n1), MK-67 (n2l, n2c), MK-72 (n2c), MK-64 (n3); t-rows compat guards | S2+MK-66 (`abort()` does not call `disconnect`): the n1 server never sees a close while holding, and the bounded wait fails. MK-67: n2l and n2c read to the end. MK-72 (the self-stop reported as `Body(MINUS_ONE)`): n2c decides done | loopback ServerSocket with latches; ordering asserted, timeouts only catch hangs; reclassify per N2 |
| K-T33 | end decision vectors: every row E1-E10 in both cause columns, including `SelfStopped` at each point with its unreachable no-cause cell deciding stopped; a vector-file totality check over the sealed variants | reproducer vs MK-61, 64, 65, 71 | S2+MK-64 (-1 is complete whatever the count): LENGTH-short with no cause reads done | attempt-end-vectors.json |
| K-T34 | composed J runs: c1 AS-1 (hidden 200, record, notice), c2 AS-3 (503 then 200, two records). Real `UrlConnectionTransport` and sender, real SchedOutbox and SchedClaims, fake vault and notifier, loopback server | compat guard (passes before and after; it checks the composition, not a single rule) | n/a | loopback ServerSocket answering `Connection: close` |
| K-D1 | Note 9 dormancy (AS-19) | diagnostic (device) | n/a | synthetic profile |
| K-D2 | stalled-body cross-thread abort, plus a short CL by FIN, on a device (OI-A) | diagnostic (device); gates B-2c acceptance (MC-13658) | n/a | loopback server; production transport class |

## Mutants to kill

Each mutant breaks one rule and is run in a scratch copy outside the repository.

| id | rule broken | must fail |
|---|---|---|
| MK-1 | serializer escapes | K-T1 |
| MK-2 | duplicate member accepted | K-T2 |
| MK-3 | body size mismatch accepted | K-T2 |
| MK-4 | ticket after send | K-T3 |
| MK-5 | no r-dir fsync | K-T4 |
| MK-6 | cap-tokens attempt carried twice | K-T10 |
| MK-7 | status dropped on ERROR after head | K-T7 r8 |
| MK-8 | placeholder twice accepted | K-T8 |
| MK-9 | exception text in end.error | K-T12 |
| MK-9b | fallback key | K-T11 |
| MK-10 | importance NONE ignored | K-T13 |
| MK-11 | `stopped` not mapped under systemStop | K-T14 |
| MK-12 | registration absent | K-T15 |
| MK-13 | redirects followed | K-T7 r7, K-T26 |
| MK-14 / 14b | nested arguments accepted / consume allows v2 | K-T18 / K-T20 |
| MK-15 / 15b | retry delays or count / claimState without cause | K-T7 r14 / K-T21 |
| MK-16 / 16b | the wait does not poll / query not percent-encoded | K-T7 r5 / K-T8 |
| MK-17 | CR/LF key accepted | K-T8 |
| MK-18 / 19 | insert after ticket / reader without the per-record hold | K-T22a / K-T22b |
| MK-20 | `NoHead` written as V4 | K-T7 r11, K-T33 |
| MK-21 | scheme check removed | K-T27 |
| MK-22 | unwrap before gate(1) | K-T11 |
| MK-23 / 23b | `SCHED_SYNC_OPEN` true / production passes `syncOpen` | K-T25 / K-T25b |
| MK-24 | notice posted under ABORT | K-T13, K-T7 r26 |
| MK-25 | bound ignores expedited | K-T24 |
| MK-26 | transport throws | K-T12, K-T32 t9 |
| MK-27 / 28 | no fixed length / no `Connection: close` | K-T26 |
| MK-29 | V4 charged | K-T10 |
| MK-30 | vault resolved at registration | K-T15 |
| MK-31 | parked.json or part.bin accepted | K-T2 |
| MK-32 | bodyBytes on failed or stopped | K-T1 |
| MK-33 | page-supplied owner accepted | K-T28 |
| MK-34 | float or exponent integer accepted | K-T2 |
| MK-35 / 36 / 37 | 529 not retryable / 402 or 500 retryable / success narrowed to 200 | K-T5 (and K-T7 r3 for 36) |
| MK-38 | resolver checks the last attempt only | K-T6 |
| MK-39 | outcome or notice from the transport result | K-T7 r15, r1 |
| MK-40 | refused open still sends | K-T7 r2 |
| MK-41 | no gate for n > 1 | K-T9, K-T7 r5b |
| MK-42 | no gate(1), or gate(1) `cancelled` recorded as `gate (cancelled)` | K-T7 r6 |
| MK-43 / 43b | V5 retried / unreadable consumed | K-T7 r8, r9 / K-T20 |
| MK-44 | job consumes | K-T3 |
| MK-45 / 45b | no body cap / readRange serves non-V1 | K-T7 r12 / K-T19 |
| MK-46 / 46b | redirect classed V4 / notice on key failure | K-T7 r7 / K-T11 |
| MK-47 | nonce check removed | K-T2 |
| MK-48 | refused open charged | K-T10 |
| MK-49 | URL host or path in errors, logs or replies | K-T12 |
| MK-50 / 51 / 52 / 53 | notice on non-V1 / public version carries title / notice when visible / a throwing post changes the outcome | K-T13 |
| MK-54 | any failed reason mapped to `interrupted (system)` | K-T14 |
| MK-55 / 56 | recordOutcome ignores switch-off / resolved | K-T17 |
| MK-57 | bridge ops use a second instance | K-T29 |
| MK-58 | one key for every attempt | K-T30, K-T7 r1 |
| MK-59 | watchdog ignores marks | K-T7 r16, r16b |
| MK-60 | request header overrides a transport header, or non-POST accepted | K-T26 |
| MK-61 | a complete body under a cause ends stopped | K-T33, K-T7 r17 |
| MK-62 | shouldPost ignores MARK | K-T13 |
| MK-63 | an unlisted unwrap result proceeds | K-T11 |
| MK-64 | -1 is complete whatever the count | K-T33, K-T32 n3 |
| MK-65 | failure class decided before the stop cause (ERROR under a cause gives V5) | K-T33, K-T7 r16 |
| MK-66 | `abort()` does not call `disconnect()` | K-T32 n1 |
| MK-67 | transport thread does not check the stop record between reads | K-T32 n2l, n2c |
| MK-68 | `send` waits for `abort()` to return | K-T7 r19 |
| MK-69 | BOUND settles `stopped` | K-T7 r13 |
| MK-70 | `cancelCause` turns a non-Ready load into a cause | K-T7 r20 |
| MK-71 | CLOSE-framed -1 under a cause gives done | K-T33 |
| MK-72 | the transport reports its own stop between reads as `Body(MINUS_ONE)` instead of `SelfStopped` (R4-S1) | K-T32 n2c |
| MK-73 | a cause set after a non-RETRY final verdict overrides that verdict's reason | K-T7 r27 |

## 2194 test and mutant map (2194 PLAN:41, by behaviour)

| 2194 | Where pinned |
|---|---|
| MS1 | B-2a (claim before the sender); K-T3 |
| MS2, MS3, MS11, MS14, MS21, MS23 | B-2a |
| MS4-8, 17-19, 22, 24-27, 29, 30, 33, 35-37, 38/39 candidate | B-2b2. The verdict side of 38/39 is K-T5; the outbox side of MS7 is K-T20 |
| MS9 | K-T5, K-T7 r3 |
| MS10 | K-T7 r9, K-T33 |
| MS12 | not applicable under K: no FetchRegistry |
| MS13 | K-T12 |
| MS15 | K-T11 |
| MS16 | K-T10 |
| MS20 | K-T13 (MK-51) |
| MS28 | B-2a vectors; K-T30 |
| MS31 | K-T30, K-T7 r1 |
| MS32 | K-T7 r2 |
| MS34 | K-T29 |
| MS40 | K-T7 r15, r1, r3 |
| MS41 | K-T9, K-T7 r5b |
| MS42 | K-T7 r6 |
| MS43 | K-T7 r7, K-T26, K-T32 t2 |
| MS44 | K-T7 r8 |
| MS45 | K-T19 |
| MS46 | K-T5 |
| MS47 | K-T5, K-T7 r3 |

2194 test rows:
- B2-T3: B-2a + K-T6.
- B2-T6: K-T10. Kill switch means no claim: B-2a. convAllowance: B-2b2 (OI-B).
- B2-T7 r1-r8: K-T7 r1-r9.
- B2-T9: K-T12, K-T26.
- B2-T11: K-T11 (A-7).
- B2-T13: K-T13.
- B2-T16: B-2a + K-T30.
- B2-T17 / 17d: K-T29 / 29d.
- B2-T18: K-T5, K-T23.
- B2-T19: existing Rust tests in CI.
- Everything else: B-2a or B-2b2.

## Risks and trade-offs

- **RK-A (P-8):** Android transport behaviour is CONFIRMED BY SOURCE under INV-7a/7b, not executed. Device rows go to B-2c.
- **RK-B (P-11):** the WebMessage reply size; outboxList pages 8 records at a time.
- **RK-D (P-9):** the bounds are provisional (DV-16).
- **RK-E:** the upper-bound token charge over-claims, which is safe for caps.
- **RK-F:** V3 bodies wait for intake, bounded by 50 runs x 3 attempts x 32 MiB (K/SchedDue.kt:54). The outbox stays closed until B-2b2.
- **RK-G (A-8):** a flaky link is not retried once the body write has begun.
- **RK-H:** a long non-streaming generation can hit the expedited bound.
- **RK-I:** B-2b2 must flip `SCHED_SYNC_OPEN` (OI-E).
- **RK-J:** barrier and latch tests use bounded waits only as hang timeouts.
- **RK-K (MC-13658):** the 1 s stop bound is executed for a flowing body and for the head wait on the JDK (J n1, n2). For a stalled body on Android it rests on source (P-8b) and has not been executed. The device row K-D2 gates B-2c acceptance. On the JDK, a stalled body is not stopped until the server ends it or the read-timeout backstop fires (g1-r3 probe). No sender outcome depends on promptness; only spend does. If the device shows N1 branch B, only `UrlConnectionTransport` changes, to the captured raw-socket close, after advisor or Gate 1 review.
- **RK-L:** a stop just after a V1 end suppresses the notice while intake still imports the reply.
- **RK-M:** a close-delimited body cut short by the peer reads as V1. Intake's parse gate is the second check.
- **RK-N:** a reply that finished in the same instant as a stop can be recorded as stopped: a CLOSE -1 under a cause (E7), and a stop seen after the last declared byte or chunk but before the read that returns -1 (E3, AS-31). Both err towards stopped, never towards importing a truncated reply.
- **Trade-off:** the strict reader holds more than Rust does. `claimState` is advisory.

## Finding dispositions

Gate 1 round 4 (g1-r4.md):

| Finding | Disposition |
|---|---|
| R4-S1 | ADDRESSED as the reviewer specified: `SelfStopped` result (sealed `TransportResult`, construction rule), End decision E3 (never done; the no-cause cell is unreachable and stated), K-T32 n2l and n2c, K-T33, MK-72. The LENGTH bytes = n case is stated: a stop seen before the -1 read is stopped (RK-N, AS-31) |
| R4-E1 | ADDRESSED: `stop` passed per call; `TransportCall.abort()` scoped to one call; watchdog exit by flag or interrupt; the kit asserts termination (except AS-29) |
| R4-E2 | ADDRESSED: one check at P6 (cost 0); cost derived from the variant; every `NoHead` costs t; INV-13 |
| R4-E3 | ADDRESSED: P10 CLOSE exception; P8 "Android by source" |
| R4-E4 | ADDRESSED: K-T7 r23-r27, K-T34 c1/c2, MK-73 |

Gate 1 round 3 (g1-r3.md):

| Finding | Disposition |
|---|---|
| R3-S1 | ADDRESSED per ADVISOR-2 and MC-13658. Abort is a request that nothing waits for. The stop table, the transport contract, the end decision (completeness by framing), F rows for all stop logic, three J rows, Android by source, and K-D2 gating B-2c. The false sentences about repeated disconnect taking effect and stopping within one read call are removed. RK-K is rewritten. The -1 decision point is pinned: K-T33, MK-64, MK-65, MK-71 |
| R3-E1 | ADDRESSED: ABORT is one cause; the executor maps it using systemStop |
| R3-E2 | ADDRESSED: `interrupted (bound)` (A-10); `poll()` runs at the decision; read timeout = bound + 15 s; AS-26, MK-69 |
| R3-E3 | ADDRESSED: a non-Ready load gives no cause; AS-30, MK-70 |
| R3-E4 | ADDRESSED: daemon thread, `finally` stop, fixed-code catch, bounded join in tests |
| R3-E5 | ADDRESSED: AS-9d, K-T7 r5c, section 13 map |
| R3-E6 | ADDRESSED: t5 uses RST and t6 uses chunked; a FIN short body is its own row (n3) |

ADVISOR-2:
- D1-D6: followed.
- D7: no maintainer question on this path. MC-13658 records the orchestrator's reading.
- N1: branch C.
- N2: Stages S2.
- N3: K-T32 t10; the Android half is in OI-A.

Earlier rounds:
- g1-r1 and g1-r2 were resolved; round 3 confirmed it.
- ADVISOR B1-B8 and MC-13654..13657 are folded in.
- B3: A-8 sits within the MC-13148 addendum (subrun.md:70). Round 3 ACCEPTED this.

## Premises

- P-1 REOPENED: MC-13541, 13542, 13650..13658 (b2b.md:49-51 for 13658); MC-13148 addendum.
- P-2 REOPENED: reply_store.rs :577-632, :677-714, :837-894, :1212-1225. INHERITED FROM g1-r1..r3: :88, :263-266, :295-321, :609-611.
- P-3 REOPENED: streamed_fetch.rs :318, :598-638, :700-713; durable_write.rs:32; chunked_io.rs:379.
- P-4 REOPENED: K/SchedState.kt, SchedExecutor.kt :72-74, SchedClaims.kt, SchedBridge.kt, MainActivity.kt:531, SchedRearm afterClear, SchedBridgeTest kit. INHERITED FROM g1-r2/r3: SchedDue.kt:224-226; SchedClaims.kt:17-18, :207-231, :539-544, :571-583.
- P-5 REOPENED: VaultPolicy.kt:203-220. INHERITED FROM g1-r2: :118-129.
- P-6 REOPENED: ReplyNotifier.kt; strings only in values and values-ko.
- P-7 REOPENED: build.gradle.kts:54/:85; ci.yml:248; rust-check.yml:23-25/:80-82; scheduleClaimPort.ts:22-26.
- P-8 INHERITED FROM ADVISOR (B3): no resend, 3xx returned, no 401 follow-up.
- P-8b INHERITED FROM ADVISOR-2 (AOSP okhttp at 8-16): `disconnect` reaches `Http1xStream.cancel`, then `connection.cancel()`, then a raw socket close; short bodies throw; Okio read-timeout close. Not executed.
- P-8c INHERITED FROM g1-r3 and ADVISOR-2 (executed on Temurin 17.0.20): a JDK cross-thread `disconnect()` stops a head wait but not a stalled body; a short Content-Length by FIN reads -1; the reading thread's own close stops a flowing body at once (with response `Connection: close`). The CI image's patch level was not checked; the N2 rule covers any difference.
- P-9 UNVERIFIED: JobScheduler budgets.
- P-10 INHERITED FROM SIZING: Q1, Q3, Q6.
- P-11 UNVERIFIED: WebMessage size.
- P-12 INHERITED: the type checks.
- P-13 REOPENED: scheduleClaimPort.ts. INHERITED: scheduledRun.ts:329, scheduleClaimPort.ts:310.
- P-15 REOPENED: 2194 PLAN :41, :219, :253, :277, :317-335, :371, :746-782; sections 14 and 15.
- P-16 INHERITED FROM g1-r4: the R4-S1 failure scenario (reasoned, not executed).

## Open items

There are no open product questions.

For the orchestrator:
- **OI-A (gates B-2c acceptance; MC-13658):** run K-D2 on a device through a guard-permitted route once one exists. It covers the stalled-body cross-thread abort (chunked and Content-Length), the read's end time, the abort call's return, the server seeing the close and one accept, a short Content-Length by FIN, and `Transfer-Encoding` readability (N3). Also: rows r3 and r4, stop during connect, DV-16 and P-11. If K-D2 shows N1 branch B, change only the transport class after advisor or Gate 1 review.
- **OI-B:** the convAllowance decrement owner (B-2b2).
- **OI-C:** write A-1..A-10 back to Agents/stages/2194/PLAN.md, by its owning session.
- **OI-E:** B-2b2 flips `SCHED_SYNC_OPEN`.
- **OI-F:** the translator confirms the 7 locale folders.

Artifacts: C:\Users\yor42\AppData\Local\Temp\risu-b2b\PLAN.md (revision 6; it overwrites my revision 5). Scratch: r6-block.txt and r6.ps1 in the same folder. Nothing was written to the repository.
