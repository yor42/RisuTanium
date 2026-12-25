package io.github.yor42.risutanium

import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private val FIXED_CODES = setOf(
  SCHED_LOG_WORKER, SCHED_LOG_RECEIVER, SCHED_LOG_REGISTRY, SCHED_LOG_REARM, SCHED_LOG_PORT,
  SCHED_LOG_JOB_START, SCHED_LOG_JOB_STOP, SCHED_LOG_JOB_BODY, SCHED_LOG_OBSERVER
)

// B6: no Throwable escapes an Android entry point, a goAsync result always finishes, and every log line is
// one of the fixed codes.
class SchedContainmentTest {
  private val logs = CopyOnWriteArrayList<String>()
  private val log: (String) -> Unit = { logs.add(it) }

  // B2-T15, MB8: exactly the two actions map to a reason.
  @Test
  fun onlyTheTwoBootActionsMapToAReason() {
    assertEquals(RearmReason.BOOT, RearmRegistry.reasonFor("android.intent.action.BOOT_COMPLETED"))
    assertEquals(RearmReason.PACKAGE_REPLACED, RearmRegistry.reasonFor("android.intent.action.MY_PACKAGE_REPLACED"))
    for (other in listOf(null, "", "android.intent.action.MAIN", "android.intent.action.BOOT_COMPLETED ", "android.intent.action.QUICKBOOT_POWERON",
      "android.intent.action.PACKAGE_REPLACED")) {
      assertNull(other, RearmRegistry.reasonFor(other))
    }
  }

  // B2-T33, MB30: a throwing entry never stops the later ones; the log carries a fixed code only.
  @Test
  fun aThrowingRegistryEntryDoesNotStopTheOthers() {
    val ran = ArrayList<String>()
    val now: (() -> Unit) -> Boolean = { task -> task(); true }
    val entries = listOf(
      RearmEntry("one", now) { ran.add("one") },
      RearmEntry("bad", now) { throw IllegalStateException("https://canary.invalid") },
      RearmEntry("two", now) { ran.add("two:$it") },
      RearmEntry("worse", now) { throw OutOfMemoryError("x") },
      RearmEntry("three", now) { ran.add("three") }
    )
    RearmRegistry.rearmAll(entries, RearmReason.BOOT, { }, log)
    assertEquals(listOf("one", "two:BOOT", "three"), ran)
    assertEquals(listOf(SCHED_LOG_REGISTRY, SCHED_LOG_REGISTRY), logs.toList())
  }

  // B2-T15: a boot re-arm of every entry on an empty directory writes nothing and sets no alarm.
  @Test
  fun aBootRearmOnAnEmptyDirectoryCreatesNoFileAndNoAlarm() {
    val k = RearmKit()
    try {
      val entries = listOf(RearmEntry("sched", { task -> task(); true }) { reason -> k.rearm.rearm(reason) })
      RearmRegistry.rearmAll(entries, RearmReason.BOOT, { }, log)
      RearmRegistry.rearmAll(entries, RearmReason.PACKAGE_REPLACED, { }, log)
      assertFalse(File(k.kit.state.store.dir).exists())
      assertTrue(k.alarm.sets.isEmpty())
      assertTrue(k.jobs.attempts.isEmpty())
      assertTrue(k.kit.fs.log.none { it.startsWith("write") || it.startsWith("mkdir") })
      assertTrue(logs.isEmpty())
    } finally {
      k.close()
    }
  }

  // The receiver flow finishes exactly once on every path.
  @Test
  fun theReceiverFlowFinishesOnceWhateverHappens() {
    val finished = AtomicInteger(0)
    // Normal.
    SchedReceiverFlow.run({ task -> task(); true }, { finished.incrementAndGet() }, log) { }
    assertEquals(1, finished.get())
    // The task throws.
    SchedReceiverFlow.run({ task -> task(); true }, { finished.incrementAndGet() }, log) { throw IllegalStateException("x") }
    assertEquals(2, finished.get())
    // The post is refused.
    SchedReceiverFlow.run({ false }, { finished.incrementAndGet() }, log) { }
    assertEquals(3, finished.get())
    // The post throws.
    SchedReceiverFlow.run({ throw IllegalStateException("x") }, { finished.incrementAndGet() }, log) { }
    assertEquals(4, finished.get())
    // finish itself throws.
    SchedReceiverFlow.run({ task -> task(); true }, { throw IllegalStateException("x") }, log) { }
    assertTrue(logs.all { it in FIXED_CODES })
  }

  @Test
  fun theReceiverFlowFinishesAfterTheTaskEndsOnTheWorker() {
    val worker = ExecutorSchedWorker.single(log)
    val gate = CountDownLatch(1)
    val finishedAt = CopyOnWriteArrayList<String>()
    val done = CountDownLatch(1)
    SchedReceiverFlow.run({ task -> worker.post(task) }, { finishedAt.add("finish"); done.countDown() }, log) {
      assertTrue(gate.await(5, TimeUnit.SECONDS))
      finishedAt.add("task")
    }
    assertTrue(finishedAt.isEmpty())
    gate.countDown()
    assertTrue(done.await(5, TimeUnit.SECONDS))
    assertEquals(listOf("task", "finish"), finishedAt.toList())
  }

  // B2-T33: a throwing port on the alarm path and a throwing sweep are contained; nothing escapes.
  @Test
  fun aThrowingPortOnTheAlarmPathIsContained() {
    val k = RearmKit()
    try {
      k.kit.arm()
      k.kit.clock.t = T_S1 + 1000
      k.alarm.throwOnCall = true
      k.jobs.expeditedMode = PortMode.THROW
      k.jobs.plainMode = PortMode.THROW
      k.rearm.rearm(RearmReason.ALARM)
      k.rearm.afterClear()
      assertTrue(k.logs.isNotEmpty())
      assertTrue(k.logs.all { it in FIXED_CODES })
    } finally {
      k.close()
    }
  }

  // B2-T33: an executor that throws still ends the run: runLive cleared, jobFinished and JOB_END posted.
  @Test
  fun aThrowingExecutorStillEndsTheRun() {
    val k = RearmKit()
    try {
      k.kit.arm()
      k.kit.clock.t = T_S1 + 1000
      val exploding = SchedExecutor(k.kit.state, { throw IllegalStateException("https://canary.invalid") }, 31, log)
      val posted = CopyOnWriteArrayList<RearmReason>()
      val finished = AtomicInteger(0)
      val host = SchedJobHost(k.kit.state, exploding, { posted.add(it) }, log)
      assertTrue(host.begin())
      host.body(false) { finished.incrementAndGet() }
      assertFalse(k.kit.state.runLive.get())
      assertTrue(k.kit.state.liveAborts.isEmpty())
      assertEquals(1, finished.get())
      assertEquals(listOf(RearmReason.JOB_END), posted.toList())
      assertEquals(listOf(SCHED_LOG_JOB_BODY), logs.toList())
    } finally {
      k.close()
    }
  }

  @Test
  fun aThrowingJobFinishedAndAThrowingPostAreContained() {
    val k = RearmKit()
    try {
      val host = SchedJobHost(k.kit.state, k.executor, { throw IllegalStateException("x") }, log)
      assertTrue(host.begin())
      host.body(false) { throw IllegalStateException("y") }
      assertFalse(k.kit.state.runLive.get())
      assertEquals(listOf(SCHED_LOG_JOB_BODY, SCHED_LOG_JOB_BODY), logs.toList())
    } finally {
      k.close()
    }
  }

  // The lifecycle callbacks are contained and post the matching reasons.
  @Test
  fun aThrowingLifecycleCallbackIsContained() {
    val posted = CopyOnWriteArrayList<RearmReason>()
    val visibility = SchedVisibility({ posted.add(it) }, log)
    assertFalse(visibility.visible)
    assertTrue(visibility.claimObservation())
    assertFalse(visibility.claimObservation())
    visibility.onStart()
    assertTrue(visibility.visible)
    visibility.onStop()
    assertFalse(visibility.visible)
    assertEquals(listOf(RearmReason.VISIBLE, RearmReason.HIDE), posted.toList())
    val failing = SchedVisibility({ throw IllegalStateException("https://canary.invalid") }, log)
    failing.onStart()
    failing.onStop()
    assertEquals(listOf(SCHED_LOG_OBSERVER, SCHED_LOG_OBSERVER), logs.toList())
  }

  @Test
  fun aWorkerTaskThatThrowsIsContainedAndALaterTaskStillRuns() {
    val worker = ExecutorSchedWorker.single(log)
    val ran = CountDownLatch(1)
    assertTrue(worker.post { throw IllegalStateException("x") })
    assertTrue(worker.post { ran.countDown() })
    assertTrue(ran.await(5, TimeUnit.SECONDS))
    assertEquals(listOf(SCHED_LOG_WORKER), logs.toList())
  }

  @Test
  fun aRefusingExecutorAnswersFalseWithoutThrowing() {
    val executor = Executors.newSingleThreadExecutor()
    val worker = ExecutorSchedWorker(executor, log)
    executor.shutdown()
    assertFalse(worker.post { })
    assertEquals(listOf(SCHED_LOG_WORKER), logs.toList())
  }

  // Source guards for the Android shells, which JVM tests cannot instantiate.
  @Test
  fun theJobServiceRunsOnADedicatedThreadAndContainsEveryCallback() {
    val text = File(schedMainDir(), "SchedJobService.kt").readText()
    assertTrue(text.contains("Thread("))
    assertFalse(text.contains("worker"))
    assertFalse(text.contains("sender"))
    assertEquals(3, Regex("catch \\(e: Throwable\\)").findAll(text).count())
  }

  @Test
  fun everyReceiverContainsThrowablesAndFinishesThePendingResult() {
    for (name in listOf("SchedAlarmReceiver.kt", "BootRearmReceiver.kt")) {
      val text = File(schedMainDir(), name).readText()
      assertTrue(name, text.contains("catch (e: Throwable)"))
      assertTrue(name, text.contains("pending?.finish()"))
      assertTrue(name, text.contains("goAsync()"))
      assertFalse(name, Regex("getExtras|\\.extras|Extra\\(").containsMatchIn(text))
    }
    val alarm = File(schedMainDir(), "SchedAlarmReceiver.kt").readText()
    assertTrue(alarm.contains("RearmReason.ALARM"))
    assertFalse(alarm.contains("schedule("))
    assertFalse(alarm.contains("claim("))
    val boot = File(schedMainDir(), "BootRearmReceiver.kt").readText()
    assertFalse(boot.contains("send("))
    assertFalse(boot.contains("claim("))
  }

  @Test
  fun logsAreFixedCodesOnly() {
    val text = File(schedMainDir(), "SchedPlatform.kt").readText()
    assertTrue(text.contains("Log.w(TAG, code)"))
    for (name in listOf("SchedJobService.kt", "SchedAlarmReceiver.kt", "BootRearmReceiver.kt", "SchedRearm.kt", "SchedExecutor.kt")) {
      assertFalse(name, File(schedMainDir(), name).readText().contains("Log."))
    }
  }
}
