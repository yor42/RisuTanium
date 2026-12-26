package io.github.yor42.risutanium

import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private fun inline(): SchedWorker = object : SchedWorker {
  override fun post(task: () -> Unit): Boolean {
    task()
    return true
  }
}

class RemindRearmTest {
  private val logs = CopyOnWriteArrayList<String>()
  private val log: (String) -> Unit = { logs.add(it) }
  private val ran = CopyOnWriteArrayList<String>()
  private val finished = AtomicInteger(0)

  private fun entries(
    sched: () -> SchedWorker = { inline() },
    remind: () -> SchedWorker = { inline() }
  ) = RearmRegistry.entries(sched, { ran.add("sched:$it") }, remind, { ran.add("remind:$it") })

  private fun rearm(entries: List<RearmEntry>, reason: RearmReason = RearmReason.BOOT) =
    RearmRegistry.rearmAll(entries, reason, { finished.incrementAndGet() }, log)

  @Test
  fun n15TheRegistryHoldsBothFeaturesAndStillTwoActions() {
    assertEquals(listOf("sched", "remind"), entries().map { it.name })
    assertEquals(RearmReason.BOOT, RearmRegistry.reasonFor(RearmRegistry.ACTION_BOOT))
    assertEquals(RearmReason.PACKAGE_REPLACED, RearmRegistry.reasonFor(RearmRegistry.ACTION_PACKAGE_REPLACED))
    assertEquals(2, remindSource("BootRearmReceiver.kt").split("android.intent.action.").size - 1)
  }

  @Test
  fun n15TheReasonReachesEachFeatureAsItsOwnPass() {
    rearm(entries(), RearmReason.BOOT)
    rearm(entries(), RearmReason.PACKAGE_REPLACED)
    rearm(entries(), RearmReason.ALARM)
    assertEquals(
      listOf("sched:BOOT", "remind:BOOT", "sched:PACKAGE_REPLACED", "remind:PACKAGE_REPLACED", "sched:ALARM"),
      ran.toList()
    )
    assertEquals(3, finished.get())
    assertTrue(logs.isEmpty())
  }

  @Test
  fun n14AScheduledGraphThatCannotBeBuiltDoesNotStopTheReminders() {
    rearm(entries(sched = { throw IllegalStateException("graph") }))
    assertEquals(listOf("remind:BOOT"), ran.toList())
    assertEquals(1, finished.get())
    assertEquals(listOf(SCHED_LOG_RECEIVER), logs.toList())
  }

  @Test
  fun n14EachFeatureRunsOnItsOwnWorker() {
    val threads = CopyOnWriteArrayList<String>()
    val schedWorker = ExecutorSchedWorker.single(log)
    val remind = remindWorker(log)
    val done = CountDownLatch(1)
    RearmRegistry.rearmAll(
      RearmRegistry.entries(
        { schedWorker },
        { threads.add("sched on " + Thread.currentThread().name) },
        { remind },
        { threads.add("remind on " + Thread.currentThread().name) }
      ),
      RearmReason.BOOT,
      { done.countDown() },
      log
    )
    assertTrue(done.await(5, TimeUnit.SECONDS))
    assertEquals(setOf("sched on sched-worker", "remind on remind-worker"), threads.toSet())
  }

  @Test
  fun n14ABlockedEntryHoldsTheFinishUntilItEndsAndItStillFinishesOnce() {
    val gate = CountDownLatch(1)
    val started = CountDownLatch(1)
    val done = CountDownLatch(1)
    val slow = ExecutorSchedWorker.single(log)
    val list = listOf(
      RearmEntry("slow", { task -> slow.post(task) }) {
        started.countDown()
        assertTrue(gate.await(5, TimeUnit.SECONDS))
      },
      RearmEntry("refused", { false }) { ran.add("refused") },
      RearmEntry("unpostable", { throw IllegalStateException("x") }) { ran.add("unpostable") },
      RearmEntry("fails", { task -> inline().post(task) }) { throw IllegalStateException("y") },
      RearmEntry("fine", { task -> inline().post(task) }) { ran.add("fine") }
    )
    RearmRegistry.rearmAll(list, RearmReason.BOOT, {
      finished.incrementAndGet()
      done.countDown()
    }, log)
    assertTrue(started.await(5, TimeUnit.SECONDS))
    assertEquals(0, finished.get())
    assertEquals(listOf("fine"), ran.toList())
    gate.countDown()
    assertTrue(done.await(5, TimeUnit.SECONDS))
    assertEquals(1, finished.get())
    assertTrue(logs.contains(SCHED_LOG_REGISTRY))
    assertFalse(logs.contains(SCHED_LOG_WORKER))
  }

  @Test
  fun n14AllRefusedAndNoEntriesStillFinishOnceAndAThrowingFinishIsContained() {
    rearm(listOf(RearmEntry("a", { false }) { }, RearmEntry("b", { false }) { }))
    assertEquals(1, finished.get())
    rearm(emptyList())
    assertEquals(2, finished.get())
    RearmRegistry.rearmAll(entries(), RearmReason.BOOT, { throw IllegalStateException("x") }, log)
    assertTrue(logs.contains(SCHED_LOG_RECEIVER))
  }

  @Test
  fun n14TheReceiverBuildsNoGraphBeforeTheEntries() {
    val receiver = remindSource("BootRearmReceiver.kt").substringAfter("class BootRearmReceiver")
    assertFalse(receiver.contains(".graph("))
    assertTrue(receiver.contains("RearmRegistry.entries(app)"))
    val registry = remindSource("BootRearmReceiver.kt").substringAfter("fun entries(context: Context)").substringBefore("fun entries(\n")
    assertTrue(registry.contains("{ SchedAndroid.graph(context).worker }"))
    assertTrue(registry.contains("{ RemindAndroid.graph(context).worker }"))
    assertTrue(registry.contains("RemindAndroid.graph(context).core.pass(pass)"))
  }
}
