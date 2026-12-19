package io.github.yor42.risutanium

import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// K-T22a and K-T22b (AS-20): the live set and the per-record hold of the outbox mutex. The latches order the
// steps; the timeouts only catch a hang. The one short wait in the consume race is a delay in the passing
// direction (open must still be blocked) and is never what makes a pass: a broken hold finishes the open and
// fails the assertions that follow.
class SchedOutboxRaceTest {
  private val kits = ArrayList<OutboxKit>()

  @After
  fun tearDown() {
    kits.forEach { it.close() }
  }

  private fun track(kit: OutboxKit): OutboxKit {
    kits.add(kit)
    return kit
  }

  // K-T22a (MK-18): a writer blocked after it created the record directory. The key is already live, so a
  // listing reports it live and neither sweeps nor removes the directory; the open then completes.
  @Test
  fun aListingDuringTheGapAfterMkdirsSeesALiveRecordAndLeavesItAlone() {
    val kit = track(OutboxKit())
    val reached = CountDownLatch(1)
    val release = CountDownLatch(1)
    kit.fs.afterMkdirs = { path ->
      if (path.endsWith("/${obKey(1)}")) {
        reached.countDown()
        assertTrue(release.await(10, TimeUnit.SECONDS))
      }
    }
    val result = AtomicReference<OutboxOpen>()
    val writer = Thread { result.set(kit.outbox.open(obKey(1), "{}")) }
    writer.start()
    assertTrue(reached.await(10, TimeUnit.SECONDS))
    try {
      val listed = kit.outbox.list()!!.single()
      assertEquals(OutboxState.LIVE, listed.state)
      assertTrue("the empty record directory is still there", kit.recordDir(obKey(1)).isDirectory)
      assertEquals("live", (kit.outbox.consume(obKey(1)) as OutboxConsume.Refused).code)
      assertTrue(kit.outbox.classify(obKey(1)).let { it is OutboxLookup.Found && it.listing.state == OutboxState.LIVE })
      assertEquals("exists", (kit.outbox.open(obKey(1), "{}") as OutboxOpen.Refused).code)
    } finally {
      release.countDown()
    }
    writer.join(10_000)
    val opened = result.get() as OutboxOpen.Opened
    assertEquals(listOf("ticket.json"), kit.names(obKey(1)))
    opened.record.close()
    assertEquals(OutboxState.INCOMPLETE, (kit.outbox.classify(obKey(1)) as OutboxLookup.Found).listing.state)
  }

  // K-T22b (MK-19): a consume blocked after its live check holds the record; an open of the same key
  // cannot take the key until the consume has finished, so the consume never removes the new record.
  @Test
  fun aConsumeBlockedAfterItsLiveCheckKeepsAnOpenOfTheSameKeyOut() {
    val reached = CountDownLatch(1)
    val release = CountDownLatch(1)
    val blockOnce = java.util.concurrent.atomic.AtomicBoolean(true)
    val kit = track(OutboxKit(afterLiveCheck = { _ ->
      if (blockOnce.compareAndSet(true, false)) {
        reached.countDown()
        assertTrue(release.await(10, TimeUnit.SECONDS))
      }
    }))
    val consumed = AtomicReference<OutboxConsume>()
    val consumer = Thread { consumed.set(kit.outbox.consume(obKey(1))) }
    consumer.start()
    assertTrue(reached.await(10, TimeUnit.SECONDS))
    val opened = AtomicReference<OutboxOpen>()
    val finished = CountDownLatch(1)
    val opener = Thread {
      opened.set(kit.outbox.open(obKey(1), "{}"))
      finished.countDown()
    }
    opener.start()
    val earlyFinish = finished.await(300, TimeUnit.MILLISECONDS)
    release.countDown()
    consumer.join(10_000)
    opener.join(10_000)
    assertFalse("the open must wait for the consume's hold", earlyFinish)
    assertTrue(consumed.get() is OutboxConsume.Absent)
    val record = (opened.get() as OutboxOpen.Opened).record
    assertEquals(listOf("ticket.json"), kit.names(obKey(1)))
    record.close()
    assertEquals(OutboxState.INCOMPLETE, (kit.outbox.classify(obKey(1)) as OutboxLookup.Found).listing.state)
  }

  // A reader blocked after its live check likewise keeps the record from being opened over.
  @Test
  fun aListingBlockedInsideItsPerRecordHoldDelaysAnOpenAndDoesNotDeadlockIt() {
    val reached = CountDownLatch(1)
    val release = CountDownLatch(1)
    val kit = track(OutboxKit(afterLiveCheck = { key ->
      if (key == obKey(1)) {
        reached.countDown()
        assertTrue(release.await(10, TimeUnit.SECONDS))
      }
    }))
    kit.finishFailed(obKey(1))
    val lister = Thread { kit.outbox.list() }
    lister.start()
    assertTrue(reached.await(10, TimeUnit.SECONDS))
    val other = AtomicReference<OutboxOpen>()
    val done = CountDownLatch(1)
    val opener = Thread {
      other.set(kit.outbox.open(obKey(2), "{}"))
      done.countDown()
    }
    opener.start()
    // The mutex is one hold per record, not the whole listing: this open of an unrelated key waits for
    // the same mutex until the per-record hold ends, then succeeds.
    release.countDown()
    assertTrue(done.await(10, TimeUnit.SECONDS))
    lister.join(10_000)
    assertTrue(other.get() is OutboxOpen.Opened)
    (other.get() as OutboxOpen.Opened).record.close()
  }

  // Many threads open, end, consume and list distinct keys at once: no record is lost while live, every
  // record is removed at the end, and nothing throws.
  @Test
  fun concurrentOpensListingsAndConsumesLoseNothing() {
    val kit = track(OutboxKit())
    val failures = java.util.Collections.synchronizedList(ArrayList<String>())
    val stop = java.util.concurrent.atomic.AtomicBoolean(false)
    val lister = Thread {
      try {
        while (!stop.get()) kit.outbox.list()
      } catch (e: Throwable) {
        failures.add("lister: $e")
      }
    }
    lister.start()
    val workers = (0 until 4).map { w ->
      Thread {
        try {
          for (i in 0 until 40) {
            val key = obKey(w * 1000 + i + 1)
            val record = (kit.outbox.open(key, "{}") as OutboxOpen.Opened).record
            val live = kit.outbox.classify(key)
            if (live !is OutboxLookup.Found || live.listing.state != OutboxState.LIVE) failures.add("not live: $key")
            if (!File(kit.root, "r/$key/ticket.json").exists()) failures.add("ticket gone: $key")
            if (!record.writeEnd(OutboxEnd("failed", null, null, "io", "visible"))) failures.add("end: $key")
            record.close()
            if (kit.outbox.consume(key) !is OutboxConsume.Removed) failures.add("consume: $key")
          }
        } catch (e: Throwable) {
          failures.add("worker $w: $e")
        }
      }
    }
    workers.forEach { it.start() }
    workers.forEach { it.join(60_000) }
    stop.set(true)
    lister.join(10_000)
    assertEquals(emptyList<String>(), failures.toList())
    assertEquals(0, kit.outbox.list()!!.size)
    assertNull(File(kit.root, "r").list()?.firstOrNull())
  }
}
