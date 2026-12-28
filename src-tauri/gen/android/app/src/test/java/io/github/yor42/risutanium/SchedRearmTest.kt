package io.github.yor42.risutanium

import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

enum class PortMode { OK, REFUSED, THROW }

// Records every call and checks that none is made with the store lock held (I-L1).
class FakeAlarmPort(private val lock: ReentrantLock) : AlarmPort {
  val sets = CopyOnWriteArrayList<Long>()
  @Volatile var cancels = 0
  @Volatile var violations = 0
  @Volatile var throwOnCall = false

  override fun set(atMs: Long) {
    if (lock.isHeldByCurrentThread) violations++
    if (throwOnCall) throw IllegalStateException("alarm https://canary.invalid")
    sets.add(atMs)
  }

  override fun cancel() {
    if (lock.isHeldByCurrentThread) violations++
    if (throwOnCall) throw IllegalStateException("alarm https://canary.invalid")
    cancels++
  }

  fun last(): Long? = sets.lastOrNull()
}

// A scheduler that keeps a scheduled job tracked until the test retires it, as JobScheduler does until
// onJobCompletedLocked.
class FakeJobPort(private val lock: ReentrantLock) : JobPort {
  val attempts = CopyOnWriteArrayList<JobSpec>()
  val cancelled = CopyOnWriteArrayList<Int>()
  val threads = CopyOnWriteArrayList<String>()
  val fromRearm = CopyOnWriteArrayList<Boolean>()
  @Volatile var tracked = false
  @Volatile var violations = 0
  @Volatile var expeditedMode = PortMode.OK
  @Volatile var plainMode = PortMode.OK
  @Volatile var trackedThrows = false

  override fun isTracked(id: Int): Boolean {
    if (lock.isHeldByCurrentThread) violations++
    if (trackedThrows) throw IllegalStateException("tracked https://canary.invalid")
    return tracked
  }

  override fun schedule(spec: JobSpec): Boolean {
    if (lock.isHeldByCurrentThread) violations++
    threads.add(Thread.currentThread().name)
    fromRearm.add(Thread.currentThread().stackTrace.any { it.className.endsWith("SchedRearm") && it.methodName == "rearm" })
    attempts.add(spec)
    return when (if (spec.expedited) expeditedMode else plainMode) {
      PortMode.THROW -> throw IllegalStateException("schedule https://canary.invalid")
      PortMode.REFUSED -> false
      PortMode.OK -> {
        tracked = true
        true
      }
    }
  }

  override fun cancel(id: Int) {
    if (lock.isHeldByCurrentThread) violations++
    cancelled.add(id)
  }
}

// A real SchedState with fake ports: the logic of rearm, the executor and the job host.
class RearmKit(val sdk: Int = 31) {
  val kit = SchedKit()
  val logs = CopyOnWriteArrayList<String>()
  val alarm = FakeAlarmPort(kit.lock)
  val jobs = FakeJobPort(kit.lock)
  @Volatile var visible = false
  val rearm = SchedRearm(kit.state, alarm, jobs, sdk) { logs.add(it) }
  val executor = SchedExecutor(kit.state, { visible }, sdk) { logs.add(it) }
  val host = SchedJobHost(kit.state, executor, { reason -> rearm.rearm(reason) }) { logs.add(it) }
  val sent = CopyOnWriteArrayList<String>()

  fun close() = kit.close()

  fun armTwo() = kit.sync(
    """{"switch":{"on":true},"entries":{"a":${kit.entryJson(slots = listOf(T_K1 to T_S1))},"b":${kit.entryJson(slots = listOf(T_K1B to T_S1B))}}}"""
  )

  fun sender(block: (RunContext) -> SendOutcome = { SendOutcome("done", null, 0) }) {
    kit.state.registerRunSender(
      RunSender { ctx ->
        assertFalse(kit.lock.isHeldByCurrentThread)
        sent.add(ctx.entry.id)
        block(ctx)
      }
    )
  }

  fun runJob(expedited: Boolean = false) {
    assertTrue(host.begin())
    host.body(expedited) { }
  }

  fun portViolations(): Int = alarm.violations + jobs.violations
}

class SchedRearmTest {
  private lateinit var k: RearmKit

  @Before
  fun setUp() {
    k = RearmKit()
  }

  @After
  fun tearDown() {
    k.close()
  }

  private val keyA get() = SchedClaims.claimKeyOf("a", T_K1, T_S1)

  // MB10, B2-T15, B2-T32: re-arming an absent directory creates nothing and sets no alarm.
  @Test
  fun anAbsentDirectoryCreatesNothingAndSetsNoAlarm() {
    for (reason in RearmReason.values()) k.rearm.rearm(reason)
    assertFalse(File(k.kit.state.store.dir).exists())
    assertTrue(k.kit.fs.log.none { it.startsWith("write") || it.startsWith("mkdir") || it.startsWith("rename") || it.startsWith("syncDir") })
    assertTrue(k.alarm.sets.isEmpty())
    assertTrue(k.jobs.attempts.isEmpty())
    assertTrue(k.alarm.cancels > 0)
  }

  // B2-T26: the target table.
  @Test
  fun aFutureSlotSetsTheAlarmThereAndEnqueuesNothing() {
    k.kit.arm()
    k.kit.clock.t = T_S1 - 5000
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(listOf(T_S1), k.alarm.sets.toList())
    assertTrue(k.jobs.attempts.isEmpty())
  }

  @Test
  fun aSlotInsideTheGraceIsDueNowAndTheGraceEdgeIsInclusive() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + SCHED_GRACE_MS
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(1, k.jobs.attempts.size)
    assertEquals(T_S1 + SCHED_GRACE_MS + SCHED_BACKSTOP_MS, k.alarm.last())
  }

  @Test
  fun aSlotOutsideTheGraceIsIgnored() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + SCHED_GRACE_MS + 1
    k.rearm.rearm(RearmReason.SYNC)
    assertTrue(k.alarm.sets.isEmpty())
    assertTrue(k.jobs.attempts.isEmpty())
    assertEquals(1, k.alarm.cancels)
  }

  private val missedDays = listOf("2027-01-13T08:00" to T_S1 - 2 * T_DAY, T_K0 to T_S1 - T_DAY, T_K1 to T_S1, T_K2 to T_S2)

  private fun pickAt(now: Long): String? = k.kit.state.withStoreLock { SchedTarget.pick(k.kit.state, now)?.slot?.key }

  // Several missed runs in time: the latest one is the only choice, as on the page, and claiming it leaves none.
  @Test
  fun ofSeveralMissedSlotsOnlyTheLatestIsChosenAndTheScheduleCatchesUpOnce() {
    k.kit.arm(slots = missedDays, armAt = T_S1 - 3 * T_DAY, caps = """{"lateMinutes":0}""")
    val now = T_S1 + 5 * 60 * 60_000L
    k.kit.clock.t = now
    k.sender()
    assertEquals(T_K1, pickAt(now))
    k.runJob()
    assertEquals(listOf("a"), k.sent.toList())
    assertEquals(null, pickAt(now))
    assertEquals(T_S2, k.alarm.last())
  }

  // The latest missed slot was put off or looked at: no earlier one takes its place.
  @Test
  fun anEarlierMissedSlotNeverTakesThePlaceOfTheLatest() {
    k.kit.arm(slots = missedDays, armAt = T_S1 - 3 * T_DAY, caps = """{"lateMinutes":0}""")
    val now = T_S1 + 1000
    k.kit.state.withStoreLock { k.kit.state.deferredUntil[keyA] = now + SCHED_DEFER_MS }
    assertEquals(null, pickAt(now))
    k.kit.state.withStoreLock { k.kit.state.deferredUntil.clear() }
    k.kit.state.withStoreLock { k.kit.state.examined.add(keyA) }
    assertEquals(null, pickAt(now))
  }

  @Test
  fun aLatestSlotThatIsTooLateLeavesOnlyTheComingOne() {
    k.kit.arm(slots = missedDays, armAt = T_S1 - 3 * T_DAY, caps = """{"lateMinutes":60}""")
    k.kit.clock.t = T_S1 + 60 * 60_000L + 1
    k.rearm.rearm(RearmReason.SYNC)
    assertTrue(k.jobs.attempts.isEmpty())
    assertEquals(listOf(T_S2), k.alarm.sets.toList())
  }

  // A run that waits long wakes the device every 15 minutes, not every minute, and never past a coming slot.
  @Test
  fun theBackstopOfALongLateRunIsSlowerAndNeverPassesAComingSlot() {
    k.kit.arm(slots = missedDays, armAt = T_S1 - 3 * T_DAY, caps = """{"lateMinutes":0}""")
    k.kit.clock.t = T_S1 + SCHED_LATE_BACKSTOP_MS
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(k.kit.clock.t + SCHED_BACKSTOP_MS, k.alarm.last())
    k.kit.clock.t = T_S1 + SCHED_LATE_BACKSTOP_MS + 1
    k.rearm.rearm(RearmReason.ALARM)
    assertEquals(k.kit.clock.t + SCHED_LATE_BACKSTOP_MS, k.alarm.last())
    k.kit.clock.t = T_S2 - 60_000L
    k.rearm.rearm(RearmReason.ALARM)
    assertEquals(T_S2, k.alarm.last())
    assertEquals(1, k.jobs.attempts.size)
  }

  @Test
  fun switchOffAndAnEmptyDueCancelOnly() {
    k.kit.arm(switchOn = false)
    k.kit.clock.t = T_S1 + 1000
    k.rearm.rearm(RearmReason.SYNC)
    assertTrue(k.alarm.sets.isEmpty())
    assertTrue(k.jobs.attempts.isEmpty())
    assertEquals(1, k.alarm.cancels)
    k.kit.sync("""{"switch":{"on":true},"entries":{"a":null}}""")
    k.rearm.rearm(RearmReason.SYNC)
    assertTrue(k.alarm.sets.isEmpty())
    assertEquals(2, k.alarm.cancels)
  }

  // MB9: an examined occurrence is never a target again in this incarnation.
  @Test
  fun anExaminedOccurrenceIsExcluded() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.kit.state.withStoreLock { k.kit.state.examined.add(keyA) }
    k.rearm.rearm(RearmReason.SYNC)
    assertTrue(k.alarm.sets.isEmpty())
    assertTrue(k.jobs.attempts.isEmpty())
  }

  // MB21: a slot at or below the id's highest claim row is excluded; a later slot is the target.
  @Test
  fun aSlotBelowTheClaimedFloorIsExcludedAndALaterOneIsTheTarget() {
    k.kit.arm(slots = listOf(T_K1 to T_S1, T_K2 to T_S2))
    k.kit.grant()
    k.kit.clock.t = T_S1 + 1000
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(listOf(T_S2), k.alarm.sets.toList())
    assertTrue(k.jobs.attempts.isEmpty())
    k.kit.arm(slots = listOf(T_K1 to T_S1), rev = "r2")
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(1, k.alarm.sets.size)
    assertEquals(1, k.alarm.cancels)
  }

  @Test
  fun aSlotBeforeTheArmInstantIsNotATarget() {
    k.kit.arm(armAt = T_S1 + 10)
    k.kit.clock.t = T_S1 + 1000
    k.rearm.rearm(RearmReason.SYNC)
    assertTrue(k.alarm.sets.isEmpty())
    assertTrue(k.jobs.attempts.isEmpty())
  }

  @Test
  fun aDeferralMovesTheTargetAndHideClearsIt() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.kit.state.withStoreLock { k.kit.state.deferredUntil[keyA] = T_S1 + 1000 + SCHED_DEFER_MS }
    k.rearm.rearm(RearmReason.VISIBLE)
    assertEquals(listOf(T_S1 + 1000 + SCHED_DEFER_MS), k.alarm.sets.toList())
    assertTrue(k.jobs.attempts.isEmpty())
    k.rearm.rearm(RearmReason.HIDE)
    assertEquals(1, k.jobs.attempts.size)
    assertTrue(k.kit.state.deferredUntil.isEmpty())
  }

  // B2-T35: the rearm outcome at and before now.
  @Test
  fun aTargetAtOrBeforeNowEnqueuesAndLeavesTheBackstopAlarmAtExactlyNowPlusSixtySeconds() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1234
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(1, k.jobs.attempts.size)
    assertEquals(listOf(T_S1 + 1234 + 60_000L), k.alarm.sets.toList())
  }

  @Test
  fun anEnqueueFailureBacksOffAndTheNextRearmAlarmsAtTheBackoff() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.jobs.expeditedMode = PortMode.REFUSED
    k.jobs.plainMode = PortMode.THROW
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(listOf(true, false), k.jobs.attempts.map { it.expedited })
    assertEquals(T_S1 + 1000 + SCHED_BACKOFF_MS, k.kit.state.enqueueBackoffUntil)
    assertEquals(listOf(T_S1 + 1000 + 60_000L), k.alarm.sets.toList())
    k.kit.clock.t = T_S1 + 2000
    k.rearm.rearm(RearmReason.ALARM)
    assertEquals(2, k.jobs.attempts.size)
    assertEquals(T_S1 + 1000 + SCHED_BACKOFF_MS, k.alarm.last())
  }

  // B2-T10p: the enqueue specs and the fallback.
  @Test
  fun anExpeditedRefusalFallsBackToThePlainJobAndNeverAddsADeadline() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.jobs.expeditedMode = PortMode.REFUSED
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(listOf(true, false), k.jobs.attempts.map { it.expedited })
    assertTrue(k.jobs.attempts.all { it.overrideDeadlineMs == null && !it.persisted && it.networkAny && !it.hasExtras })
    assertEquals(0L, k.kit.state.enqueueBackoffUntil)
  }

  @Test
  fun anExpeditedThrowFallsBackAndAThrowingPlainJobIsContainedWithOneBackoff() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.jobs.expeditedMode = PortMode.THROW
    k.jobs.plainMode = PortMode.THROW
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(2, k.jobs.attempts.size)
    assertEquals(T_S1 + 1000 + SCHED_BACKOFF_MS, k.kit.state.enqueueBackoffUntil)
    assertTrue(k.logs.all { it == SCHED_LOG_PORT })
    assertTrue(k.logs.isNotEmpty())
  }

  @Test
  fun belowTheExpeditedLevelOnlyThePlainJobIsTried() {
    val old = RearmKit(sdk = 30)
    try {
      old.kit.arm()
      old.kit.clock.t = T_S1 + 1000
      old.rearm.rearm(RearmReason.SYNC)
      assertEquals(listOf(false), old.jobs.attempts.map { it.expedited })
    } finally {
      old.close()
    }
  }

  @Test
  fun aThrowingTrackedQueryBacksOffAndSchedulesNothing() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.jobs.trackedThrows = true
    k.rearm.rearm(RearmReason.SYNC)
    assertTrue(k.jobs.attempts.isEmpty())
    assertEquals(T_S1 + 1000 + SCHED_BACKOFF_MS, k.kit.state.enqueueBackoffUntil)
  }

  // B2-T25: the enqueue guard and the thread and caller of the enqueue.
  @Test
  fun aLiveRunOrATrackedJobIsNeverRescheduled() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.kit.state.runLive.set(true)
    k.rearm.rearm(RearmReason.SYNC)
    assertTrue(k.jobs.attempts.isEmpty())
    assertEquals(listOf(T_S1 + 1000 + 60_000L), k.alarm.sets.toList())
    k.kit.state.runLive.set(false)
    k.jobs.tracked = true
    k.rearm.rearm(RearmReason.SYNC)
    assertTrue(k.jobs.attempts.isEmpty())
    k.jobs.tracked = false
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(1, k.jobs.attempts.size)
  }

  @Test
  fun everyEnqueueRunsOnTheWorkerFromRearm() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    val worker = ExecutorSchedWorker.single { k.logs.add(it) }
    val done = CountDownLatch(1)
    assertTrue(worker.post { k.rearm.rearm(RearmReason.SYNC) })
    assertTrue(worker.post { done.countDown() })
    assertTrue(done.await(5, TimeUnit.SECONDS))
    assertEquals(listOf("sched-worker"), k.jobs.threads.toList())
    assertEquals(listOf(true), k.jobs.fromRearm.toList())
  }

  @Test
  fun theLiveFlagIsSetBeforeTheHandOff() {
    assertFalse(k.kit.state.runLive.get())
    assertTrue(k.host.begin())
    assertTrue(k.kit.state.runLive.get())
    assertFalse(k.host.begin())
    k.host.abortStart()
    assertFalse(k.kit.state.runLive.get())
  }

  // B2-T36 (a): a second occurrence due while the finished job is not yet retired runs after the backstop.
  @Test
  fun anOccurrenceDueWhileTheFinishedJobIsNotRetiredRunsAfterTheBackstopAlarm() {
    k.armTwo()
    k.sender()
    k.kit.clock.t = T_S1B + 1000
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(1, k.jobs.attempts.size)
    assertEquals(k.kit.clock.t + 60_000L, k.alarm.last())
    k.runJob()
    assertEquals(listOf("a"), k.sent.toList())
    assertEquals(1, k.jobs.attempts.size)
    assertEquals(k.kit.clock.t + 60_000L, k.alarm.last())
    k.jobs.tracked = false
    k.kit.clock.t += 60_000L
    k.rearm.rearm(RearmReason.ALARM)
    assertEquals(2, k.jobs.attempts.size)
    k.runJob()
    assertEquals(listOf("a", "b"), k.sent.toList())
    assertEquals("done", k.kit.row(SchedClaims.claimKeyOf("b", T_K1B, T_S1B)).str("state"))
    assertEquals(0, k.portViolations())
  }

  // B2-T36 (b): a sync re-arm while a run is live leaves the backstop alarm.
  @Test
  fun aSyncRearmWhileARunIsLiveStillLeavesTheBackstopAlarm() {
    k.armTwo()
    k.kit.clock.t = T_S1B + 1000
    k.kit.state.runLive.set(true)
    k.rearm.rearm(RearmReason.SYNC)
    assertTrue(k.jobs.attempts.isEmpty())
    assertEquals(k.kit.clock.t + 60_000L, k.alarm.last())
  }

  // B2-T36 (c): the alarm fires with a tracked job and nothing due: it moves or cancels, no enqueue.
  @Test
  fun anAlarmWithNothingDueMovesOrCancelsTheAlarmAndEnqueuesNothing() {
    k.kit.arm(slots = listOf(T_K1 to T_S2))
    k.kit.clock.t = T_S2 - 90_000L
    k.jobs.tracked = true
    k.rearm.rearm(RearmReason.ALARM)
    assertEquals(listOf(T_S2), k.alarm.sets.toList())
    assertTrue(k.jobs.attempts.isEmpty())
    k.kit.sync("""{"entries":{"a":null}}""")
    k.rearm.rearm(RearmReason.ALARM)
    assertEquals(1, k.alarm.sets.size)
    assertEquals(1, k.alarm.cancels)
    assertTrue(k.jobs.attempts.isEmpty())
  }

  // MB37: the alarm path re-runs the re-arm, so a due occurrence is enqueued by it.
  @Test
  fun theAlarmReasonEnqueuesThroughRearm() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.rearm.rearm(RearmReason.ALARM)
    assertEquals(listOf(true), k.jobs.fromRearm.toList())
  }

  // B2-T27: no port call is made under the lock, across every reason.
  @Test
  fun noPortIsCalledUnderTheStoreLock() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    for (reason in RearmReason.values()) {
      k.jobs.tracked = false
      k.rearm.rearm(reason)
    }
    k.rearm.afterClear()
    assertEquals(0, k.portViolations())
    assertTrue(k.jobs.attempts.isNotEmpty())
  }

  // BOOT, PACKAGE_REPLACED and VISIBLE run the sweep first: a stranded claim converts.
  @Test
  fun bootPackageAndVisibleSweepBeforeTheTarget() {
    k.kit.arm()
    k.kit.grant(owner = SchedOwner(SCHED_HOST_JOB, "OLD", "j"))
    for (reason in listOf(RearmReason.BOOT, RearmReason.PACKAGE_REPLACED, RearmReason.VISIBLE)) {
      k.kit.rewriteClaims { doc ->
        val row = doc.obj("claims")!!.members.values.first() as JsonObj
        row["state"] = JsonStr("claimed")
        row.members.remove("reason")
      }
      k.rearm.rearm(reason)
      assertEquals("failed", k.kit.row("a|$T_K1|$T_S1").str("state"))
    }
    k.kit.rewriteClaims { doc ->
      val row = doc.obj("claims")!!.members.values.first() as JsonObj
      row["state"] = JsonStr("claimed")
    }
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals("claimed", k.kit.row("a|$T_K1|$T_S1").str("state"))
  }

  @Test
  fun aBackoffInThePastIsHarmless() {
    k.kit.arm()
    k.kit.clock.t = T_S1 + 1000
    k.kit.state.withStoreLock { k.kit.state.enqueueBackoffUntil = T_S1 }
    k.rearm.rearm(RearmReason.SYNC)
    assertEquals(1, k.jobs.attempts.size)
  }
}
