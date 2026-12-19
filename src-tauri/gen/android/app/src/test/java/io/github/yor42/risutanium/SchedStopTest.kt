package io.github.yor42.risutanium

import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// The stop record, the watchdog and the claims-side mark read (cancelCause).
class SchedStopTest {
  private fun stop(aborted: Boolean = false, marked: Boolean = false, bound: Boolean = false) =
    SchedStop({ aborted }, { marked }, { bound })

  @Test
  fun theCausesAreCheckedInOrderAbortMarkBound() {
    assertEquals(StopCause.ABORT, stop(true, true, true).poll())
    assertEquals(StopCause.MARK, stop(false, true, true).poll())
    assertEquals(StopCause.BOUND, stop(false, false, true).poll())
    assertNull(stop().poll())
  }

  @Test
  fun theFirstCauseIsStickyEvenWhenAnotherArrivesOrTheFirstClears() {
    val aborted = AtomicBoolean(false)
    val marked = AtomicBoolean(false)
    val s = SchedStop({ aborted.get() }, { marked.get() }, { false })
    assertNull(s.poll())
    assertFalse(s.isSet)
    marked.set(true)
    assertEquals(StopCause.MARK, s.poll())
    aborted.set(true)
    assertEquals(StopCause.MARK, s.poll())
    marked.set(false)
    aborted.set(false)
    assertEquals(StopCause.MARK, s.poll())
    assertTrue(s.isSet)
    assertEquals(StopCause.MARK, s.cause())
  }

  @Test
  fun aMarkSourceThatThrowsIsNeverACause() {
    val s = SchedStop({ false }, { throw IllegalStateException("read failed") }, { false })
    assertNull(s.poll())
    assertFalse(s.isSet)
  }

  @Test
  fun everyCauseHasItsSettleReason() {
    assertEquals("stopped", StopCause.ABORT.reason)
    assertEquals("stopped", StopCause.MARK.reason)
    assertEquals("interrupted (bound)", StopCause.BOUND.reason)
  }

  // cancelCause: a read problem or a missing or foreign row is no cause; only an own claimed row's mark is.
  private lateinit var kit: SchedKit

  @Before
  fun setUp() {
    kit = SchedKit()
  }

  @After
  fun tearDown() {
    kit.close()
  }

  @Test
  fun cancelCauseReadsOnlyTheOwnersMark() {
    assertNull(kit.claims.cancelCause("a|$T_K1|$T_S1", kit.job))
    kit.arm()
    val granted = kit.grant()
    assertNull(kit.claims.cancelCause(granted.claimKey, kit.job))
    assertNull(kit.claims.cancelCause("a|nope|1", kit.job))
    assertNull(kit.claims.cancelCause(granted.claimKey, SchedOwner(SCHED_HOST_JOB, "INC1", "job-other")))
    kit.claims.mark(ClaimMarkRequest(emptyMap(), SCHED_MARK_SWITCH_OFF), kit.clock.t)
    assertEquals(SCHED_MARK_SWITCH_OFF, kit.claims.cancelCause(granted.claimKey, kit.job))
    assertNull(kit.claims.cancelCause(granted.claimKey, SchedOwner(SCHED_HOST_JOB, "INC1", "job-other")))
  }

  @Test
  fun cancelCauseIsNoCauseForANonReadyLoadAndASettledRow() {
    kit.arm()
    val granted = kit.grant()
    kit.claims.mark(ClaimMarkRequest(emptyMap(), SCHED_MARK_STOP), kit.clock.t)
    assertEquals(SCHED_MARK_STOP, kit.claims.cancelCause(granted.claimKey, kit.job))
    kit.plantClaims("not json at all")
    assertNull(kit.claims.cancelCause(granted.claimKey, kit.job))
    kit.plantClaims("{\"v\":1,\"installId\":\"other\",\"claims\":{}}")
    assertNull(kit.claims.cancelCause(granted.claimKey, kit.job))
  }

  @Test
  fun cancelCauseOfASettledRowIsNone() {
    kit.arm()
    val granted = kit.grant()
    kit.claims.mark(ClaimMarkRequest(emptyMap(), SCHED_MARK_DELETE), kit.clock.t)
    kit.claims.settle(granted.claimKey, kit.job, SCHED_STATE_FAILED, "stopped", 0)
    assertNull(kit.claims.cancelCause(granted.claimKey, kit.job))
  }

  // The watchdog.
  private class SpyCall(val onAbort: () -> Unit = {}) : TransportCall {
    val aborts = AtomicInteger()
    val first = CountDownLatch(1)

    override fun run(): TransportResult = TransportResult.NoHead("io")

    override fun abort() {
      aborts.incrementAndGet()
      first.countDown()
      onAbort()
    }
  }

  private fun awaitDead(w: SchedWatchdog) {
    w.thread.join(5_000)
    assertFalse("the watchdog did not end", w.thread.isAlive)
  }

  @Test
  fun theWatchdogAsksTheHeldCallToAbortWhileACauseIsSetAndNotBefore() {
    val aborted = AtomicBoolean(false)
    val s = SchedStop({ aborted.get() }, { false }, { false })
    val w = SchedWatchdog(s, 5, {})
    val call = SpyCall()
    w.hold(call)
    w.start()
    Thread.sleep(60)
    assertEquals(0, call.aborts.get())
    aborted.set(true)
    assertTrue(call.first.await(5, TimeUnit.SECONDS))
    Thread.sleep(40)
    assertTrue("later polls ask again", call.aborts.get() >= 2)
    w.end()
    awaitDead(w)
  }

  @Test
  fun aClearedHoldIsNeverAborted() {
    val s = SchedStop({ true }, { false }, { false })
    val w = SchedWatchdog(s, 5, {})
    val call = SpyCall()
    w.hold(call)
    w.hold(null)
    w.start()
    Thread.sleep(60)
    assertEquals(0, call.aborts.get())
    w.end()
    awaitDead(w)
  }

  @Test
  fun anAbortThatThrowsDoesNotEndTheWatchdog() {
    val s = SchedStop({ true }, { false }, { false })
    val logs = CopyOnWriteArrayList<String>()
    val w = SchedWatchdog(s, 5, { logs.add(it) })
    val call = SpyCall { throw IllegalStateException("abort failed") }
    w.hold(call)
    w.start()
    val until = System.nanoTime() + 5_000_000_000L
    while (call.aborts.get() < 3 && System.nanoTime() < until) Thread.sleep(5)
    assertTrue(call.aborts.get() >= 3)
    assertTrue(logs.isEmpty())
    w.end()
    awaitDead(w)
  }

  @Test
  fun aFailureInThePollEndsTheWatchdogWithAFixedLogCode() {
    val s = SchedStop({ throw IllegalStateException("poll failed") }, { false }, { false })
    val logs = CopyOnWriteArrayList<String>()
    val w = SchedWatchdog(s, 5, { logs.add(it) })
    w.start()
    awaitDead(w)
    assertEquals(listOf(SCHED_LOG_WATCHDOG), logs.toList())
  }

  @Test
  fun endStopsASleepingWatchdogWithoutWaiting() {
    val s = SchedStop({ false }, { false }, { false })
    val w = SchedWatchdog(s, 60_000, {})
    w.start()
    Thread.sleep(30)
    w.end()
    awaitDead(w)
    assertTrue(w.thread.isDaemon)
  }
}
