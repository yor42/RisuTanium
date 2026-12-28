package io.github.yor42.risutanium

import java.io.File
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

const val SENDER_KEY = "sk-canary-key-0123456789"
const val SENDER_HOST = "canary-host.invalid"
const val SENDER_T = 1500L

class FakeVault(@Volatile var result: VaultResult = VaultResult.Value(SENDER_KEY)) : SchedVault {
  val calls = AtomicInteger()

  @Volatile
  var throwing: RuntimeException? = null

  override fun unwrap(envelope: String): VaultResult {
    calls.incrementAndGet()
    throwing?.let { throw it }
    return result
  }
}

class FakeNotice : SchedNotice {
  @Volatile
  var allowed = true

  @Volatile
  var failing = false
  val posts = CopyOnWriteArrayList<Triple<String, String, String>>()

  override fun allowed(): Boolean = allowed

  override fun post(recordKey: String, title: String, publicTitle: String) {
    if (failing) throw IllegalStateException("notice failed")
    posts.add(Triple(recordKey, title, publicTitle))
  }
}

// Watchdog threads an earlier test left blocked on purpose (an abort that never returns).
val SENDER_LEAKED_WATCHDOGS: MutableSet<Thread> = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap())

fun liveWatchdogs(): List<Thread> =
  Thread.getAllStackTraces().keys.filter { it.name == "sched-watchdog" && it.isAlive && it !in SENDER_LEAKED_WATCHDOGS }

// The real state, claims and outbox around a fake transport, vault, notifier, clock and sleeper.
class SenderKit(
  url: String = "https://$SENDER_HOST/v1/chat",
  method: String = "POST",
  headers: String = "{\"Authorization\":\"Bearer $SCHED_KEY_PLACEHOLDER\",\"Content-Type\":\"application/json\"}",
  placement: String = "{\"kind\":\"bearer\",\"name\":\"Authorization\"}",
  bodyJson: String = "\"{\\\"m\\\":1}\"",
  val expedited: Boolean = false,
  pollMs: Long = 10,
  caps: String? = null
) {
  val sched = SchedKit()
  val now = AtomicLong(T_S1 + 1000)
  val abort = AtomicBoolean(false)

  @Volatile
  var afterClassify: (() -> Unit)? = null
  val ob = OutboxKit(clock = { now.get() }, afterLiveCheck = { afterClassify?.invoke() })
  val transport = FakeTransport()
  val vault = FakeVault()
  val notice = FakeNotice()

  @Volatile
  var visible = false
  val logs = CopyOnWriteArrayList<String>()
  val sleeps = CopyOnWriteArrayList<Long>()
  val gates = CopyOnWriteArrayList<Pair<Long, Long>>()

  @Volatile
  var beforeGate: ((Long) -> Unit)? = null

  @Volatile
  var onSleep: ((Int) -> Unit)? = null
  private val pool: ExecutorService = Executors.newCachedThreadPool { r -> Thread(r).also { it.isDaemon = true } }

  private val envelope: String = Base64.getEncoder().encodeToString(VaultEnvelope.seal(ByteArray(8) { 1 }, ByteArray(44) { 2 }))

  init {
    val entry = """{"kind":"run","exec":"e1","rev":"r1","arm":{"hv":1,"hash":"h","at":$T_ARM},"stamp":"s","conversationId":"c1","text":"hi","preset":null,"slots":[{"key":"$T_K1","at":$T_S1}],"prepAt":400,"request":{"format":"openai","method":"$method","url":"$url","headers":$headers,"body":$bodyJson,"readRule":{"p":"x"}},"credential":{"envelope":"$envelope","placement":$placement},"maxTokens":500,"promptTokensEstimate":1000,"convAllowance":0,"notice":{"title":"t","publicTitle":"p"}}"""
    val capsPart = if (caps != null) ",\"caps\":$caps" else ""
    val result = sched.sync("{\"switch\":{\"on\":true}$capsPart,\"entries\":{\"a\":$entry}}")
    check(result is SyncResult.Ok) { "arm failed" }
  }

  private val granted: ClaimResult.Granted = sched.grant()
  val claimKey: String = granted.claimKey

  fun key(attempt: Long): String = SchedRecordKey.of("a", T_K1, T_S1, attempt)

  fun context(): RunContext {
    val ready = sched.state.due.read() as DueRead.Ready
    return RunContext(
      claimKey,
      sched.job,
      ready.entries["a"]!!,
      granted.recordKey,
      abort,
      expedited,
      { attempt, tokens ->
        beforeGate?.invoke(attempt)
        gates.add(attempt to tokens)
        sched.claims.noteAttempt(claimKey, sched.job, attempt, tokens)
      },
      "a",
      T_K1,
      T_S1,
      T_S1 + 1000,
      ready.caps
    )
  }

  val sender = SchedSender(
    sched.state,
    ob.outbox,
    { vault },
    { visible },
    transport,
    notice,
    { now.get() },
    { ms ->
      sleeps.add(ms)
      onSleep?.invoke(sleeps.size)
      now.addAndGet(ms)
    },
    pollMs,
    { logs.add(it) }
  )

  fun send(): SendOutcome = sender.send(context())

  fun sendAsync(): Future<SendOutcome> = pool.submit<SendOutcome> { send() }

  fun mark(cause: String = SCHED_MARK_STOP) {
    sched.claims.mark(ClaimMarkRequest(emptyMap(), cause), now.get())
  }

  fun listing(attempt: Long): OutboxListing? =
    (ob.outbox.classify(key(attempt)) as? OutboxLookup.Found)?.listing

  fun close() {
    pool.shutdownNow()
    ob.close()
    sched.close()
  }
}

fun awaitOutcome(f: Future<SendOutcome>): SendOutcome = f.get(FAKE_HANG_MS, TimeUnit.MILLISECONDS)

// K-T3, K-T7 (the F sender rows), K-T9, K-T11, K-T12, K-T24, K-T27, K-T30.
class SchedSenderTest {
  private lateinit var k: SenderKit

  @Before
  fun setUp() {
    k = SenderKit()
  }

  @After
  fun tearDown() {
    val deadline = System.nanoTime() + 3_000_000_000L
    while (liveWatchdogs().isNotEmpty() && System.nanoTime() < deadline) Thread.sleep(5)
    val alive = liveWatchdogs()
    k.close()
    assertTrue("a watchdog thread outlived its send: $alive", alive.isEmpty())
  }

  private fun stalled(c: FakeCall): TransportResult {
    c.awaitAbort()
    return TransportResult.Body(200, Framing.Length(100), 0, BodyEnd.ERROR, "io")
  }

  private fun flowing(c: FakeCall): TransportResult {
    c.sink.write(ByteArray(10), 0, 10)
    c.inFlightFlowing.countDown()
    while (!c.stop.isSet) Thread.sleep(2)
    return c.selfStopped(200, 10)
  }

  // AS-3 (K-T7 r1, K-T30): 503 with a body, then 200: two records, attempt 2 done, tokens 0 then t then t.
  @Test
  fun r1AFiveOhThreeThenAnOkTwoRecordsAndTheTokensCarried() {
    k.transport.thenStatus(503, "{\"error\":\"busy\"}").thenStatus(200)
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertEquals(SENDER_T, out.usedTokens)
    assertEquals(listOf(1L to 0L, 2L to SENDER_T), k.gates.toList())
    assertEquals(2, k.transport.calls.size)
    assertEquals("V2", SchedVerdict.of(k.listing(1), null).row)
    assertEquals("V1", SchedVerdict.of(k.listing(2), null).row)
    assertTrue(k.key(1) != k.key(2))
    assertEquals(20_000L, k.sleeps.sum())
  }

  // AS-3b (r1b): refused once, then 200: k1 V4, k2 V1, the day carries t.
  @Test
  fun r1bARefusedAttemptThenAnOk() {
    k.transport.then { TransportResult.NotConnected("connect") }.thenStatus(200)
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertEquals("V4", SchedVerdict.of(k.listing(1), null).row)
    assertEquals("V1", SchedVerdict.of(k.listing(2), null).row)
    assertEquals(SENDER_T, out.usedTokens)
    assertEquals(listOf(1L to 0L, 2L to 0L), k.gates.toList())
  }

  // AS-23 (r2): a refused open at attempt 1, and separately at attempt 2.
  @Test
  fun r2ARefusedOpenSendsNoRequestForThatAttempt() {
    val held = k.ob.open(k.key(1))
    val first = k.send()
    held.close()
    assertEquals(SCHED_STATE_FAILED, first.state)
    assertEquals("record (exists)", first.reason)
    assertEquals(0, k.transport.calls.size)
    assertEquals(0L, first.usedTokens)
  }

  @Test
  fun r2bARefusedOpenAtAttemptTwoKeepsTheFirstAttemptsTokens() {
    val other = SenderKit()
    try {
      other.transport.thenStatus(503)
      val held = other.ob.open(other.key(2))
      val out = other.send()
      held.close()
      assertEquals("record (exists)", out.reason)
      assertEquals(1, other.transport.calls.size)
      assertEquals(0L, out.usedTokens)
      assertEquals(listOf(1L to 0L, 2L to SENDER_T), other.gates.toList())
    } finally {
      other.close()
    }
  }

  // AS-5 (r3): 402, one request, no retry, no notice.
  @Test
  fun r3AFourOhTwoIsFinalWithOneRequestAndNoNotice() {
    k.transport.thenStatus(402, "{\"error\":\"pay\"}")
    val out = k.send()
    assertEquals(SCHED_STATE_FAILED, out.state)
    assertEquals("http 402", out.reason)
    assertEquals(1, k.transport.calls.size)
    assertTrue(k.notice.posts.isEmpty())
    assertTrue(k.sleeps.isEmpty())
  }

  // AS-4 (r4): 503 three times, http 503, day 3t, waits 20 s then 60 s.
  @Test
  fun r4ThreeFiveOhThreesSettleOnTheLastWithThreeTimesT() {
    k.transport.thenStatus(503).thenStatus(503).thenStatus(503)
    val out = k.send()
    assertEquals("http 503", out.reason)
    assertEquals(3, k.transport.calls.size)
    assertEquals(listOf(1L to 0L, 2L to SENDER_T, 3L to SENDER_T), k.gates.toList())
    assertEquals(SENDER_T, out.usedTokens)
    assertEquals(80_000L, k.sleeps.sum())
  }

  // AS-4b (r14): 429, 429, 200, waits 20 s then 60 s.
  @Test
  fun r14TheRetryWaitsAreTwentyThenSixtySeconds() {
    k.transport.thenStatus(429).thenStatus(429).thenStatus(200)
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    val first = k.sleeps.take(20)
    assertTrue(first.all { it == 1_000L })
    assertEquals(20_000L, first.sum())
    assertEquals(60_000L, k.sleeps.drop(20).sum())
    assertEquals(80, k.sleeps.size)
  }

  // AS-9 (r5): a mark during the 20 s wait ends the wait early: no gate(2), stopped.
  @Test
  fun r5AMarkDuringTheWaitStopsBeforeGateTwo() {
    k.transport.thenStatus(503)
    k.onSleep = { n -> if (n == 3) k.mark() }
    val out = k.send()
    assertEquals(SCHED_STATE_FAILED, out.state)
    assertEquals("stopped", out.reason)
    assertTrue(k.sleeps.sum() < 20_000L)
    assertEquals(listOf(1L to 0L), k.gates.toList())
    assertEquals(1, k.transport.calls.size)
    assertNull(k.listing(2))
  }

  // AS-9c (r5b): a mark during the last sleep step. No k2.
  @Test
  fun r5bAMarkDuringTheLastSleepStepSendsNoSecondAttempt() {
    k.transport.thenStatus(503)
    k.onSleep = { n -> if (n == 20) k.mark() }
    val out = k.send()
    assertEquals("stopped", out.reason)
    assertEquals(1, k.transport.calls.size)
    assertNull(k.listing(2))
  }

  // AS-9d (r5c): a CLEAR (ABORT) during the wait.
  @Test
  fun r5cAClearDuringTheWaitSendsNoSecondAttempt() {
    k.transport.thenStatus(503)
    k.onSleep = { n -> if (n == 5) k.abort.set(true) }
    val out = k.send()
    assertEquals("stopped", out.reason)
    assertEquals(1, k.transport.calls.size)
    assertEquals(SENDER_T, out.usedTokens)
    assertNull(k.listing(2))
  }

  // K-T9 (MK-41): a mark that lands between the last poll and gate(2) is caught by the gate itself.
  @Test
  fun k9TheGateOfAttemptTwoCatchesAMarkTheWatchdogHasNotSeen() {
    k.transport.thenStatus(503)
    k.beforeGate = { n -> if (n == 2L) k.mark() }
    val out = k.send()
    assertEquals(SCHED_STATE_FAILED, out.state)
    assertEquals("stopped", out.reason)
    assertEquals(1, k.transport.calls.size)
    assertNull(k.listing(2))
    assertEquals(SENDER_T, out.usedTokens)
  }

  // AS-9b (r6): a mark before gate(1) sends nothing; and a gate(1) that answers cancelled is stopped, never
  // `gate (cancelled)`.
  @Test
  fun r6AMarkBeforeGateOneSendsNothing() {
    k.mark()
    val out = k.send()
    assertEquals("stopped", out.reason)
    assertEquals(0, k.vault.calls.get())
    assertEquals(0, k.transport.calls.size)
    assertNull(k.listing(1))
  }

  @Test
  fun r6bAGateThatAnswersCancelledIsStoppedNotAGateRefusal() {
    k.beforeGate = { n -> if (n == 1L) k.mark() }
    val out = k.send()
    assertEquals("stopped", out.reason)
    assertEquals(0, k.vault.calls.get())
    assertEquals(0, k.transport.calls.size)
    assertTrue(k.notice.posts.isEmpty())
  }

  // AS-6 (r7): 302 and 307 are not followed; the record is done with that status.
  @Test
  fun r7ARedirectStatusIsADoneRecordNotFollowed() {
    for (status in listOf(302, 307)) {
      val one = SenderKit()
      try {
        one.transport.thenStatus(status)
        val out = one.send()
        assertEquals("http $status", out.reason)
        assertEquals(1, one.transport.calls.size)
        assertEquals("V3", SchedVerdict.of(one.listing(1), null).row)
      } finally {
        one.close()
      }
    }
  }

  // AS-7 (r8): a head (200, and separately 503), then ERROR before any body byte: V5, no retry.
  @Test
  fun r8AnErrorAfterTheHeadIsFinalAndKeepsTheStatus() {
    for (status in listOf(200, 503)) {
      val one = SenderKit()
      try {
        one.transport.then { TransportResult.Body(status, Framing.Length(100), 0, BodyEnd.ERROR, "io") }
        val out = one.send()
        assertEquals("network", out.reason)
        assertEquals(1, one.transport.calls.size)
        val listing = one.listing(1)!!
        assertEquals(status, listing.status)
        assertEquals("V5", SchedVerdict.of(listing, null).row)
        assertEquals(SENDER_T, out.usedTokens)
      } finally {
        one.close()
      }
    }
  }

  // AS-7a (r9): a head, some bytes, then ERROR.
  @Test
  fun r9AnErrorAfterSomeBytesIsFinal() {
    k.transport.then { c ->
      c.sink.write("abc".toByteArray(), 0, 3)
      TransportResult.Body(200, Framing.Chunked, 3, BodyEnd.ERROR, "io")
    }
    val out = k.send()
    assertEquals("network", out.reason)
    assertEquals(1, k.transport.calls.size)
    assertEquals("V5", SchedVerdict.of(k.listing(1), null).row)
  }

  // AS-7b (r10): refused three times: V4, no tokens.
  @Test
  fun r10RefusedThreeTimesChargesNothing() {
    for (i in 1..3) k.transport.then { TransportResult.NotConnected("connect") }
    val out = k.send()
    assertEquals("network", out.reason)
    assertEquals(3, k.transport.calls.size)
    assertEquals(0L, out.usedTokens)
    assertEquals(listOf(1L to 0L, 2L to 0L, 3L to 0L), k.gates.toList())
  }

  // AS-7c (r11): NoHead is V7, never retried, charged t.
  @Test
  fun r11NoHeadIsV7AndIsCharged() {
    k.transport.then { TransportResult.NoHead("io") }
    val out = k.send()
    assertEquals("network", out.reason)
    assertEquals(1, k.transport.calls.size)
    assertEquals(SENDER_T, out.usedTokens)
    val listing = k.listing(1)!!
    assertNull(listing.detail)
    assertEquals("V7", SchedVerdict.of(listing, null).row)
  }

  // AS-15 (r12): over 32 MiB, body-too-large, through the real record sink.
  @Test
  fun r12ABodyOverTheCapIsBodyTooLarge() {
    k.transport.then { c ->
      // Writes past the 32 MiB cap, but never unboundedly: 40 MiB at most.
      val chunk = ByteArray(1024 * 1024)
      var result = BodyResult.OK
      var written = 0L
      var chunks = 0
      while (result == BodyResult.OK && chunks < 40) {
        result = c.sink.write(chunk, 0, chunk.size)
        if (result == BodyResult.OK) written += chunk.size
        chunks++
      }
      when (result) {
        BodyResult.CAP -> TransportResult.Body(200, Framing.Close, written, BodyEnd.CAP)
        BodyResult.STORE_FAIL -> TransportResult.Body(200, Framing.Close, written, BodyEnd.STORE_FAIL)
        BodyResult.OK -> {
          c.sink.finish()
          TransportResult.Body(200, Framing.Close, written, BodyEnd.MINUS_ONE)
        }
      }
    }
    val out = k.send()
    assertEquals("body too large", out.reason)
    assertEquals(1, k.transport.calls.size)
    assertEquals("V6", SchedVerdict.of(k.listing(1), null).row)
  }

  // AS-26 (r13): BOUND while a body stalls; the watchdog records BOUND, the run settles interrupted (bound).
  @Test
  fun r13TheBoundMidBodyIsInterruptedBound() {
    k.transport.then { c -> stalled(c) }
    val f = k.sendAsync()
    val call = waitForCall(0)
    assertTrue(call.inFlight.await(FAKE_HANG_MS, TimeUnit.MILLISECONDS))
    k.now.addAndGet(301_000L)
    val out = awaitOutcome(f)
    assertEquals("interrupted (bound)", out.reason)
    assertTrue(call.aborts.get() >= 1)
    assertTrue(k.notice.posts.isEmpty())
  }

  // MC-17084: with the time limit off, or far above the platform's, the platform's own bound still ends the run.
  @Test
  fun r13cThePlatformBoundEndsARunWithoutATimeLimit() {
    for (minutes in listOf("0", "10", "9007199254740991")) {
      val kit = SenderKit(caps = "{\"minutes\":$minutes}")
      try {
        kit.transport.then { c ->
          kit.now.addAndGet(SCHED_BOUND_JOB_MS - 1_000L)
          c.complete(503)
        }.then { c ->
          kit.now.addAndGet(2_000L)
          c.complete(200)
        }
        val inside = kit.send()
        assertEquals("$minutes: ended by the answer, before the bound", "http 503", inside.reason)
      } finally {
        kit.close()
      }
      val late = SenderKit(caps = "{\"minutes\":$minutes}")
      try {
        late.transport.then { c ->
          late.now.addAndGet(SCHED_BOUND_JOB_MS + 1_000L)
          TransportResult.Body(200, Framing.Length(100), 4, BodyEnd.ERROR, "timeout")
        }
        assertEquals(minutes, "interrupted (bound)", late.send().reason)
      } finally {
        late.close()
      }
    }
  }

  // AS-26: if the platform's read timeout fires first, the end decision's poll still records BOUND.
  @Test
  fun r13bTheReadTimeoutFiringFirstStillRecordsTheBound() {
    k.transport.then { c ->
      k.now.addAndGet(301_000L)
      TransportResult.Body(200, Framing.Length(100), 4, BodyEnd.ERROR, "timeout")
    }
    val out = k.send()
    assertEquals("interrupted (bound)", out.reason)
  }

  private fun waitForCall(index: Int): FakeCall {
    val until = System.nanoTime() + FAKE_HANG_MS * 1_000_000
    while (k.transport.calls.size <= index && System.nanoTime() < until) Thread.sleep(2)
    return k.transport.calls[index]
  }

  // AS-22 (r15): the end write fails after a 200: record (no end), no notice.
  @Test
  fun r15AFailedEndWriteIsNoEndAndNoNotice() {
    k.ob.fs.fail = { op, name -> op == "rename" && name == "end.json" }
    val out = k.send()
    assertEquals(SCHED_STATE_FAILED, out.state)
    assertEquals("record (no end)", out.reason)
    assertTrue(k.notice.posts.isEmpty())
  }

  // AS-24 (r16): a real mark() with each cause at P8 (flowing) and P9 (a stalled fake that returns only after
  // abort()). Abort is requested, the end is stopped, no notice, no gate(2).
  @Test
  fun r16AMarkStopsAFlowingBodyAndAStalledOne() {
    for (cause in listOf(SCHED_MARK_SWITCH_OFF, SCHED_MARK_STOP, SCHED_MARK_DELETE)) {
      for (flowingBody in listOf(true, false)) {
        val one = SenderKit()
        try {
          one.transport.then { c -> if (flowingBody) flowing(c) else stalled(c) }
          val f = one.sendAsync()
          val until = System.nanoTime() + FAKE_HANG_MS * 1_000_000
          while (one.transport.calls.isEmpty() && System.nanoTime() < until) Thread.sleep(2)
          val call = one.transport.calls[0]
          assertTrue(call.inFlight.await(FAKE_HANG_MS, TimeUnit.MILLISECONDS))
          if (flowingBody) assertTrue(call.inFlightFlowing.await(FAKE_HANG_MS, TimeUnit.MILLISECONDS))
          one.mark(cause)
          val out = awaitOutcome(f)
          assertEquals("$cause flowing=$flowingBody", "stopped", out.reason)
          assertEquals(SCHED_STATE_FAILED, out.state)
          assertTrue(call.aborts.get() >= 1)
          assertTrue(one.notice.posts.isEmpty())
          assertEquals(listOf(1L to 0L), one.gates.toList())
          assertEquals("V8", SchedVerdict.of(one.listing(1), null).row)
        } finally {
          one.close()
        }
      }
    }
  }

  // AS-24b (r16b): a mark in the head wait: NoHead, stopped, no status.
  @Test
  fun r16bAMarkInTheHeadWaitEndsStoppedWithNoStatus() {
    k.transport.then { c ->
      c.awaitAbort()
      TransportResult.NoHead("io")
    }
    val f = k.sendAsync()
    waitForCall(0).inFlight.await(FAKE_HANG_MS, TimeUnit.MILLISECONDS)
    k.mark()
    val out = awaitOutcome(f)
    assertEquals("stopped", out.reason)
    assertNull(k.listing(1)!!.status)
  }

  // AS-24c (r16c): the control: the same stream with no mark completes and posts.
  @Test
  fun r16cTheControlStreamCompletesAndPosts() {
    k.transport.then { c ->
      c.sink.write(ByteArray(10), 0, 10)
      c.complete(200, "")
    }
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertEquals(1, k.notice.posts.size)
  }

  // AS-25 (r17): the body completes, then a cause is set before the end write: done, no notice.
  @Test
  fun r17ACompleteBodyUnderACauseIsDoneWithNoNotice() {
    k.transport.then { c ->
      val result = c.complete(200, "data: x\n\n")
      k.abort.set(true)
      result
    }
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertTrue(k.notice.posts.isEmpty())
    assertEquals("V1", SchedVerdict.of(k.listing(1), null).row)
  }

  // AS-28 (r18): an abort that does nothing, then a complete body: done, no notice; then a short body: stopped.
  @Test
  fun r18AnIgnoredAbortThenACompleteBodyIsDone() {
    k.transport.mode = AbortMode.IGNORE
    k.transport.then { c ->
      c.awaitRelease()
      c.complete(200)
    }
    val f = k.sendAsync()
    val call = waitForCall(0)
    k.abort.set(true)
    assertTrue(call.awaitAbort())
    call.release.countDown()
    val out = awaitOutcome(f)
    assertEquals(SCHED_STATE_DONE, out.state)
    assertTrue(k.notice.posts.isEmpty())
  }

  @Test
  fun r18bAnIgnoredAbortThenAShortBodyIsStopped() {
    k.transport.mode = AbortMode.IGNORE
    k.transport.then { c ->
      c.awaitRelease()
      c.sink.write(ByteArray(10), 0, 10)
      c.sink.finish()
      TransportResult.Body(200, Framing.Length(100), 10, BodyEnd.MINUS_ONE)
    }
    val f = k.sendAsync()
    val call = waitForCall(0)
    k.abort.set(true)
    assertTrue(call.awaitAbort())
    call.release.countDown()
    val out = awaitOutcome(f)
    assertEquals(SCHED_STATE_FAILED, out.state)
    assertEquals("stopped", out.reason)
  }

  // AS-27 (F half): a short body with no cause is V5.
  @Test
  fun r18cAShortBodyWithNoCauseIsV5() {
    k.transport.then { c ->
      c.sink.write(ByteArray(10), 0, 10)
      c.sink.finish()
      TransportResult.Body(200, Framing.Length(100), 10, BodyEnd.MINUS_ONE)
    }
    val out = k.send()
    assertEquals("network", out.reason)
    assertEquals("V5", SchedVerdict.of(k.listing(1), null).row)
    assertEquals(1, k.transport.calls.size)
  }

  // AS-29 (r19): an abort that never returns. send still returns when the transport returns; the watchdog
  // stays blocked (daemon).
  @Test
  fun r19AnAbortThatNeverReturnsDoesNotHoldSendBack() {
    val before = Thread.getAllStackTraces().keys.filter { it.name == "sched-watchdog" }.toSet()
    k.transport.mode = AbortMode.NEVER_RETURNS
    k.transport.then { c ->
      c.awaitRelease()
      c.complete(200)
    }
    val f = k.sendAsync()
    val call = waitForCall(0)
    k.abort.set(true)
    assertTrue(call.awaitAbort())
    call.release.countDown()
    val out = awaitOutcome(f)
    assertEquals(SCHED_STATE_DONE, out.state)
    for (t in Thread.getAllStackTraces().keys) {
      if (t.name == "sched-watchdog" && t !in before) SENDER_LEAKED_WATCHDOGS.add(t)
    }
  }

  // AS-30 (r20): the claims file is unreadable while the body streams: no cause, the run completes.
  @Test
  fun r20AnUnreadableClaimsFileIsNeverAUserStop() {
    k.transport.then { c ->
      k.sched.plantClaims("this is not json")
      Thread.sleep(150)
      c.complete(200)
    }
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertEquals(0, k.transport.calls[0].aborts.get())
  }

  // AS-10a (r21): a CLEAR while the body flows.
  @Test
  fun r21AClearWhileTheBodyFlowsStopsTheRun() {
    k.transport.then { c -> flowing(c) }
    val f = k.sendAsync()
    val call = waitForCall(0)
    assertTrue(call.inFlightFlowing.await(FAKE_HANG_MS, TimeUnit.MILLISECONDS))
    k.abort.set(true)
    val out = awaitOutcome(f)
    assertEquals("stopped", out.reason)
    assertTrue(call.aborts.get() >= 1)
    assertTrue(k.notice.posts.isEmpty())
    assertEquals("V8", SchedVerdict.of(k.listing(1), null).row)
  }

  // AS-11 (r22): onStopJob (ABORT with systemStop) mid-body: the sender reports stopped; the executor maps it.
  @Test
  fun r22AnOnStopJobMidBodyIsStopped() {
    val scope = JobScope()
    val own = SenderKit()
    try {
      own.transport.then { c -> flowing(c) }
      val ctx = own.context()
      val shared = RunContext(
        ctx.claimKey, ctx.owner, ctx.entry, ctx.recordKey, scope.abort, false, ctx.gate, ctx.id, ctx.slot, ctx.slotAt, ctx.startedAt, ctx.caps
      )
      val f = Executors.newSingleThreadExecutor { r -> Thread(r).also { it.isDaemon = true } }.submit<SendOutcome> { own.sender.send(shared) }
      val deadline = System.nanoTime() + FAKE_HANG_MS * 1_000_000
      while (own.transport.calls.isEmpty() && System.nanoTime() < deadline) Thread.sleep(2)
      assertTrue(own.transport.calls[0].inFlightFlowing.await(FAKE_HANG_MS, TimeUnit.MILLISECONDS))
      scope.systemStop.set(true)
      scope.abort.set(true)
      val out = awaitOutcome(f)
      assertEquals("stopped", out.reason)
      assertEquals(SCHED_STATE_FAILED, out.state)
    } finally {
      own.close()
    }
  }

  // AS-1 (r23): hidden 200: the notice carries the public title, then done.
  @Test
  fun r23AHiddenOkPostsOneNoticeThenIsDone() {
    k.transport.thenStatus(200, "data: hello\n\n")
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertEquals(listOf(Triple(k.key(1), "t", "p")), k.notice.posts.toList())
    val listing = k.listing(1)!!
    assertEquals("hidden", listing.visibility)
    val range = k.ob.outbox.readRange(k.key(1), 0, 100) as OutboxRange.Bytes
    assertEquals("data: hello\n\n", String(range.bytes, Charsets.UTF_8))
  }

  // AS-2 (r24): visible 200: no notice.
  @Test
  fun r24AVisibleOkPostsNothing() {
    k.visible = true
    k.transport.thenStatus(200)
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertTrue(k.notice.posts.isEmpty())
  }

  @Test
  fun r24bADisabledNoticeAndAFailingPostNeverChangeTheOutcome() {
    k.notice.allowed = false
    k.transport.thenStatus(200)
    assertEquals(SCHED_STATE_DONE, k.send().state)
    assertTrue(k.notice.posts.isEmpty())
    val other = SenderKit()
    try {
      other.notice.failing = true
      other.transport.thenStatus(200)
      val out = other.send()
      assertEquals(SCHED_STATE_DONE, out.state)
      assertEquals(listOf(SCHED_LOG_NOTICE), other.logs.toList())
    } finally {
      other.close()
    }
  }

  // AS-8b (r25, K-T27): prepare refusals send nothing and never call the gate.
  @Test
  fun r25PrepareRefusalsCallNoGateAndNoTransport() {
    val cases = listOf(
      SenderKit(url = "http://$SENDER_HOST/v1") to "prepare (scheme)",
      SenderKit(url = "ftp://$SENDER_HOST/v1") to "prepare (scheme)",
      SenderKit(method = "GET") to "prepare (request)",
      SenderKit(headers = "{\"Connection\":\"keep-alive\",\"Authorization\":\"Bearer $SCHED_KEY_PLACEHOLDER\"}") to "prepare (request)",
      SenderKit(headers = "{\"accept-encoding\":\"gzip\",\"Authorization\":\"Bearer $SCHED_KEY_PLACEHOLDER\"}") to "prepare (request)",
      SenderKit(headers = "{\"Content-Length\":\"1\",\"Authorization\":\"Bearer $SCHED_KEY_PLACEHOLDER\"}") to "prepare (request)",
      SenderKit(headers = "{\"Transfer-Encoding\":\"chunked\",\"Authorization\":\"Bearer $SCHED_KEY_PLACEHOLDER\"}") to "prepare (request)",
      SenderKit(headers = "{\"HOST\":\"x\",\"Authorization\":\"Bearer $SCHED_KEY_PLACEHOLDER\"}") to "prepare (request)",
      SenderKit(headers = "{\"Authorization\":7}") to "prepare (request)",
      SenderKit(bodyJson = "{\"a\":1}") to "prepare (request)"
    )
    try {
      for ((one, reason) in cases) {
        val out = one.send()
        assertEquals(reason, out.reason)
        assertEquals(SCHED_STATE_FAILED, out.state)
        assertTrue(one.gates.isEmpty())
        assertEquals(0, one.vault.calls.get())
        assertEquals(0, one.transport.calls.size)
        assertTrue(one.notice.posts.isEmpty())
      }
    } finally {
      for ((one, _) in cases) one.close()
    }
  }

  // K-T1: every row of the page-produced header vectors, both polarities. Each row gets the bearer header the
  // placement needs unless it carries its own Authorization, so a sendable row always places.
  @Test
  fun kT1EveryHeaderVectorRowIsSentOrRefusedBeforeAnyGate() {
    val root = SchedJson.parse(javaClass.getResourceAsStream("/sched/header-control-vectors.json")!!.readBytes()) as JsonObj
    val rows = (root["cases"] as JsonArr).items.map { it as JsonObj }
    assertTrue(rows.size >= 18)
    assertEquals((root["reserved"] as JsonArr).items.map { (it as JsonStr).value }.toSet(), SchedHeaderRules.reserved)
    var refused = 0
    var sent = 0
    for (row in rows) {
      val name = row.str("name")!!
      val members = LinkedHashMap<String, JsonValue>((row["headers"] as JsonObj).members)
      if (members.keys.none { it == "Authorization" }) members["Authorization"] = JsonStr("Bearer $SCHED_KEY_PLACEHOLDER")
      val one = SenderKit(headers = SchedJson.stringify(JsonObj(members)))
      try {
        one.transport.thenStatus(200)
        val out = one.send()
        if ((row["sendable"] as JsonBool).value) {
          sent++
          assertEquals(name, 1, one.transport.calls.size)
          assertTrue(name, out.reason?.startsWith("prepare") != true)
        } else {
          refused++
          assertEquals(name, "prepare (request)", out.reason)
          assertEquals(name, SCHED_STATE_FAILED, out.state)
          assertTrue(name, one.gates.isEmpty())
          assertEquals(name, 0, one.vault.calls.get())
          assertEquals(name, 0, one.transport.calls.size)
        }
      } finally {
        one.close()
      }
    }
    assertTrue(refused > 0 && sent > 0)
  }

  // K-T2: a header value with CR is refused once in prepare; no attempt, record, gate or token charge follows.
  @Test
  fun kT2ACarriageReturnValueSendsNothingAndIsNotRetried() {
    val one = SenderKit(headers = "{\"X-Note\":\"a\\rb\",\"Authorization\":\"Bearer $SCHED_KEY_PLACEHOLDER\"}")
    try {
      for (i in 1..3) one.transport.then { TransportResult.NotConnected("connect") }
      val out = one.send()
      assertEquals("prepare (request)", out.reason)
      assertEquals(SCHED_STATE_FAILED, out.state)
      assertEquals(0L, out.usedTokens)
      assertEquals(0, one.transport.calls.size)
      assertTrue(one.gates.isEmpty())
      assertNull(one.listing(1))
    } finally {
      one.close()
    }
  }

  // K-T3: ordinary headers, a non-ASCII value and a provider version header pass the predicate and reach the transport (what the platform client does with a non-ASCII value is not verified).
  @Test
  fun kT3OrdinaryAndNonAsciiValuesReachTheTransport() {
    val plain = k
    plain.transport.thenStatus(200)
    assertEquals(SCHED_STATE_DONE, plain.send().state)
    val more = SenderKit(
      headers = "{\"anthropic-version\":\"2023-06-01\",\"X-Note\":\"café\",\"Authorization\":\"Bearer $SCHED_KEY_PLACEHOLDER\"}"
    )
    try {
      more.transport.thenStatus(200)
      val out = more.send()
      assertEquals(SCHED_STATE_DONE, out.state)
      assertEquals(1, more.transport.calls.size)
    } finally {
      more.close()
    }
  }

  // AS-10b (r26): a CLEAR after a V1 end, before the notice: done, no notice.
  @Test
  fun r26AClearAfterTheV1EndSuppressesTheNoticeButStaysDone() {
    k.transport.thenStatus(200)
    k.afterClassify = { k.abort.set(true) }
    val out = k.send()
    assertEquals(SCHED_STATE_DONE, out.state)
    assertTrue(k.notice.posts.isEmpty())
  }

  // AS-11b (r27, MK-73): a later ABORT keeps a completed 402's own reason.
  @Test
  fun r27ALaterAbortKeepsAFinalVerdictsReason() {
    k.transport.thenStatus(402)
    k.afterClassify = { k.abort.set(true) }
    val out = k.send()
    assertEquals(SCHED_STATE_FAILED, out.state)
    assertEquals("http 402", out.reason)
  }

  // AS-31 (r28): a cause set after the last declared byte but before the read that returns -1: the
  // transport reports SelfStopped, the run is stopped with no notice.
  @Test
  fun r28ACauseBeforeTheTerminatingReadIsStopped() {
    k.transport.then { c ->
      c.sink.write(ByteArray(5), 0, 5)
      c.selfStopped(200, 5)
    }
    val out = k.send()
    assertEquals("stopped", out.reason)
    assertTrue(k.notice.posts.isEmpty())
    assertEquals("V8", SchedVerdict.of(k.listing(1), null).row)
  }

  // AS-21 (K-T24, MK-25): an expedited run is bound at 150 s: a 429 at 100 s starts no wait.
  @Test
  fun k24AnExpeditedRunsBoundIgnoresTheRetryWait() {
    val expedited = SenderKit(expedited = true)
    try {
      expedited.transport.then { c ->
        expedited.now.addAndGet(100_000L)
        c.complete(429)
      }
      val out = expedited.send()
      assertEquals("http 429", out.reason)
      assertTrue(expedited.sleeps.isEmpty())
      assertEquals(1, expedited.transport.calls.size)
    } finally {
      expedited.close()
    }
    k.transport.then { c ->
      k.now.addAndGet(100_000L)
      c.complete(429)
    }.thenStatus(200)
    val job = k.send()
    assertEquals(SCHED_STATE_DONE, job.state)
    assertFalse(k.sleeps.isEmpty())
  }

  // K-T3 (MK-4, MK-40, MK-44): the ticket is durable before the first request byte; the job never consumes.
  @Test
  fun k3TheTicketExistsBeforeTheRequestAndNothingIsConsumed() {
    val tickets = CopyOnWriteArrayList<Boolean>()
    k.transport.then { c ->
      tickets.add(File(k.ob.recordDir(k.key(1)), "ticket.json").isFile)
      c.complete(200)
    }
    k.send()
    assertEquals(listOf(true), tickets.toList())
    assertTrue(k.ob.recordDir(k.key(1)).isDirectory)
    assertEquals(setOf("body.bin", "end.json", "ticket.json"), k.ob.names(k.key(1)).toSet())
  }

  // K-T11 (MK-9b, 22, 46b, 63): every non-Value unwrap result fails closed, with no record, no request, no
  // notice, and only after gate(1).
  @Test
  fun k11EveryNonValueUnwrapFailsClosed() {
    val cases = listOf(
      VaultResult.Error(VaultErrorCode.INVALIDATED) to "key (invalidated)",
      VaultResult.Error(VaultErrorCode.UNREADABLE) to "key (unreadable)",
      VaultResult.Error(VaultErrorCode.OTHER) to "key (other)",
      VaultResult.Error(VaultErrorCode.UNAVAILABLE) to "key (other)",
      VaultResult.Flag(true) to "key (other)",
      VaultResult.Flag(false) to "key (other)"
    )
    for ((result, reason) in cases) {
      val one = SenderKit()
      try {
        one.vault.result = result
        val out = one.send()
        assertEquals(SCHED_STATE_FAILED, out.state)
        assertEquals(reason, out.reason)
        assertEquals(1, one.vault.calls.get())
        assertEquals(0, one.transport.calls.size)
        assertNull(one.listing(1))
        assertTrue(one.notice.posts.isEmpty())
        assertEquals(listOf(1L to 0L), one.gates.toList())
      } finally {
        one.close()
      }
    }
    val thrown = SenderKit()
    try {
      thrown.vault.throwing = IllegalStateException("$SENDER_KEY boom")
      val out = thrown.send()
      assertEquals("key (other)", out.reason)
      assertEquals(0, thrown.transport.calls.size)
    } finally {
      thrown.close()
    }
  }

  // K-T11 (MK-22): a gate(1) refusal comes before the unwrap.
  @Test
  fun k11bTheVaultIsNotCalledWhenGateOneRefuses() {
    k.beforeGate = { n -> if (n == 1L) k.sched.claims.settle(k.claimKey, k.sched.job, SCHED_STATE_FAILED, "x", 0) }
    val out = k.send()
    assertEquals("gate (not-owned)", out.reason)
    assertEquals(0, k.vault.calls.get())
  }

  // K-T12 (MK-9, 26, 49): neither the key nor the URL text reaches the records, the claims file, a log, a
  // reply or an outcome, whatever the placement and however the transport fails.
  @Test
  fun k12NeitherTheKeyNorTheUrlLeavesTheSender() {
    val placements = listOf(
      Triple("bearer", "{\"kind\":\"bearer\",\"name\":\"Authorization\"}", "{\"Authorization\":\"Bearer $SCHED_KEY_PLACEHOLDER\"}"),
      Triple("header", "{\"kind\":\"header\",\"name\":\"x-api-key\"}", "{\"x-api-key\":\"$SCHED_KEY_PLACEHOLDER\"}"),
      Triple("query", "{\"kind\":\"query\",\"name\":\"key\"}", "{}")
    )
    for ((label, placement, headers) in placements) {
      val url = if (label == "query") "https://$SENDER_HOST/v1?key=$SCHED_KEY_PLACEHOLDER" else "https://$SENDER_HOST/v1"
      for (mode in listOf("throws", "error-body", "ok")) {
        val one = SenderKit(url = url, headers = headers, placement = placement)
        try {
          val placed = CopyOnWriteArrayList<Boolean>()
          one.transport.then { c ->
            val seen = c.request.url + c.request.headers.joinToString { it.first + it.second }
            placed.add(seen.contains(SENDER_KEY))
            when (mode) {
              "throws" -> throw IllegalStateException("fail $seen")
              "error-body" -> TransportResult.Body(200, Framing.Length(9), 1, BodyEnd.ERROR, "io")
              else -> c.complete(200, "hello")
            }
          }
          val out = one.send()
          assertEquals(listOf(true), placed.toList())
          val texts = ArrayList<String>()
          texts.add(out.reason ?: "")
          texts.addAll(one.logs)
          for (root in listOf(one.ob.dir, one.sched.root)) {
            root.walkTopDown().filter { it.isFile && it.name != SCHED_DUE_FILE }.forEach { texts.add(String(it.readBytes(), Charsets.ISO_8859_1)) }
          }
          for (text in texts) {
            assertFalse("$label/$mode leaked the key", text.contains(SENDER_KEY))
            assertFalse("$label/$mode leaked the host", text.contains(SENDER_HOST))
          }
        } finally {
          one.close()
        }
      }
    }
  }

  // K-T30 (MK-58): each attempt has its own key, from the shared vectors.
  @Test
  fun k30EveryAttemptHasItsOwnKeyFromTheSharedVectors() {
    val root = SchedJson.parse(javaClass.getResourceAsStream("/sched/record-key-vectors.json")!!.readBytes()) as JsonObj
    val cases = (root["cases"] as JsonArr).items
    assertTrue(cases.size >= 10)
    for (item in cases) {
      val c = item as JsonObj
      assertEquals(
        c.str("key"),
        SchedRecordKey.of(c.str("id")!!, c.str("slot")!!, c.num("slotAt")!!.toLongOrNull()!!, c.num("attempt")!!.toLongOrNull()!!)
      )
    }
    k.transport.thenStatus(429).thenStatus(503).thenStatus(200)
    k.send()
    val keys = (1L..3L).map { k.key(it) }
    assertEquals(3, keys.toSet().size)
    for (n in 1L..3L) assertNotNull(k.listing(n))
  }

  @Test
  fun theSenderStopsRetryingWhenTheBoundCannotFitTheWait() {
    val small = SenderKit(caps = "{\"minutes\":1}")
    try {
      small.transport.then { c ->
        small.now.addAndGet(20_000L)
        c.complete(503)
      }.thenStatus(200)
      val out = small.send()
      assertEquals("http 503", out.reason)
      assertEquals(1, small.transport.calls.size)
      assertTrue(small.sleeps.isEmpty())
    } finally {
      small.close()
    }
  }
}
