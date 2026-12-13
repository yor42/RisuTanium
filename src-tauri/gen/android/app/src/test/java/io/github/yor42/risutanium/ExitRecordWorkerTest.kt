package io.github.yor42.risutanium

import java.util.TimeZone
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ExitRecordWorkerTest {
  private val uncaught = CopyOnWriteArrayList<Throwable>()
  private val executor = Executors.newSingleThreadExecutor { task ->
    Thread(task).apply {
      isDaemon = true
      setUncaughtExceptionHandler { _, error -> uncaught.add(error) }
    }
  }

  @After
  fun stop() {
    executor.shutdownNow()
  }

  // Waits until every job posted so far has run.
  private fun drain() {
    val done = java.util.concurrent.CountDownLatch(1)
    executor.execute { done.countDown() }
    assertTrue(done.await(5, TimeUnit.SECONDS))
  }

  private class FakeSink : ExitRecordSink {
    var ingestFault: Throwable? = null
    var markFault: Throwable? = null
    var lossFault: Throwable? = null
    var snapshotFault: Throwable? = null
    var stallFault: Throwable? = null
    val stalls = CopyOnWriteArrayList<StallInput>()
    val ingested = CopyOnWriteArrayList<List<ExitRow>>()
    val marks = CopyOnWriteArrayList<Int>()
    val modes = CopyOnWriteArrayList<BridgeMode?>()
    val losses = CopyOnWriteArrayList<Long>()
    val snapshots = CopyOnWriteArrayList<Int>()

    override fun ingestExits(rows: List<ExitRow>) {
      ingestFault?.let { throw it }
      ingested.add(rows)
    }

    override fun appendMark(t: Long, e: Long, call: Int, kind: Int, used: Double, limit: Double, bm: BridgeMode?) {
      markFault?.let { throw it }
      marks.add(call)
      modes.add(bm)
    }

    override fun appendLoss(input: LossInput) {
      lossFault?.let { throw it }
      losses.add(input.t)
    }

    override fun appendStall(input: StallInput) {
      stallFault?.let { throw it }
      stalls.add(input)
    }

    override fun snapshot(): ExitRecordSnapshot {
      snapshotFault?.let { throw it }
      snapshots.add(1)
      return ExitRecordSnapshot(1, emptyList(), emptyList(), emptyList(), emptyMap(), emptyMap(), emptyList(), emptyMap())
    }
  }

  private val loss = LossInput(1L, 1L, 1, true, null, null, null, null, true, true, null, null, null)
  private val utc = TimeZone.getTimeZone("UTC")

  private fun render(worker: ExitRecordWorker): String {
    val out = CopyOnWriteArrayList<String>()
    worker.render("HEAD", utc) { out.add(it) }
    drain()
    return out.single()
  }

  @Test
  fun aFailedFetchOnlyNotesItAndTheStoreStaysUsable() {
    val sink = FakeSink()
    val worker = ExitRecordWorker(executor, sink) { _, _ -> }
    worker.ingest { throw SecurityException("no") }
    drain()
    assertTrue(uncaught.isEmpty())
    assertNull(worker.failedClass())
    worker.mark(1, 1, 1, 0, 1.0, 1.0, null)
    assertEquals(listOf(1), sink.marks.toList())
    assertTrue(render(worker).contains("exit reasons unavailable: SecurityException"))
    assertEquals(1, sink.ingested.size)
    assertTrue(sink.ingested[0].isEmpty())
  }

  @Test
  fun theIngestAlwaysOpensTheStoreEvenWithNoExitList() {
    val sink = FakeSink()
    val worker = ExitRecordWorker(executor, sink) { _, _ -> }
    worker.ingest { null }
    drain()
    assertEquals(1, sink.ingested.size)
    assertTrue(render(worker).contains("needs Android 11 (API 30)"))
  }

  @Test
  fun aSinkErrorDuringTheIngestFailsTheRecordForTheProcess() {
    val sink = FakeSink().also { it.ingestFault = StackOverflowError() }
    val worker = ExitRecordWorker(executor, sink) { _, _ -> }
    worker.ingest { emptyList() }
    drain()
    assertTrue(uncaught.isEmpty())
    assertEquals("StackOverflowError", worker.failedClass())
    worker.mark(1, 1, 1, 0, 1.0, 1.0, null)
    worker.loss(loss)
    assertTrue(sink.marks.isEmpty())
    assertTrue(sink.losses.isEmpty())
    assertEquals("HEAD\nrecord unavailable: StackOverflowError", render(worker))
    assertTrue(sink.snapshots.isEmpty())
  }

  @Test
  fun aSinkFaultOnTheCallersThreadDoesNotPropagateAndFailsTheRecord() {
    val sink = FakeSink().also { it.markFault = IllegalStateException("x") }
    val worker = ExitRecordWorker(executor, sink) { _, _ -> }
    worker.mark(1, 1, 1, 0, 1.0, 1.0, null)
    assertEquals("IllegalStateException", worker.failedClass())
    worker.loss(loss)
    assertTrue(sink.losses.isEmpty())
  }

  // An Error, not an Exception: a wrapper that catches Exception only lets it out before fail().
  @Test
  fun anErrorFromTheSinkOnTheCallersThreadIsContainedByMarkAndByLoss() {
    val markSink = FakeSink().also { it.markFault = StackOverflowError() }
    val markWorker = ExitRecordWorker(executor, markSink) { _, _ -> }
    markWorker.mark(1, 1, 1, 0, 1.0, 1.0, null)
    assertEquals("StackOverflowError", markWorker.failedClass())

    val lossSink = FakeSink().also { it.lossFault = StackOverflowError() }
    val lossWorker = ExitRecordWorker(executor, lossSink) { _, _ -> }
    lossWorker.loss(loss)
    assertEquals("StackOverflowError", lossWorker.failedClass())
    lossWorker.mark(1, 1, 1, 0, 1.0, 1.0, null)
    assertTrue(lossSink.marks.isEmpty())
  }

  @Test
  fun theOsLowMemoryAnswerReachesTheViewAndAThrowReadsAsUnknown() {
    val yes = ExitRecordWorker(executor, FakeSink()) { _, _ -> }
    yes.ingest({ true }) { emptyList() }
    assertTrue(render(yes).contains("low-memory kill report supported: yes"))
    val no = ExitRecordWorker(executor, FakeSink()) { _, _ -> }
    no.ingest({ false }) { emptyList() }
    assertTrue(render(no).contains("low-memory kill report supported: no"))
    val thrown = ExitRecordWorker(executor, FakeSink()) { _, _ -> }
    thrown.ingest({ throw SecurityException("x") }) { emptyList() }
    val text = render(thrown)
    assertTrue(text.contains("low-memory kill report supported: unknown"))
    assertTrue(text.contains("exit reasons ("))
    assertNull(thrown.failedClass())
  }

  @Test
  fun aFailingSnapshotDeliversTheFallbackLineAndFailsTheRecord() {
    val sink = FakeSink().also { it.snapshotFault = IllegalStateException("x") }
    val worker = ExitRecordWorker(executor, sink) { _, _ -> }
    assertEquals("HEAD\nrecord unavailable: IllegalStateException", render(worker))
    assertEquals("IllegalStateException", worker.failedClass())
    assertTrue(uncaught.isEmpty())
  }

  @Test
  fun aDeliverAndALogThatThrowErrorsNeverReachTheExecutor() {
    val sink = FakeSink().also { it.ingestFault = StackOverflowError() }
    val worker = ExitRecordWorker(executor, sink) { _, _ -> throw OutOfMemoryError() }
    worker.ingest { emptyList() }
    worker.render("HEAD", utc) { throw StackOverflowError() }
    drain()
    assertTrue(uncaught.isEmpty())
    val ran = java.util.concurrent.CountDownLatch(1)
    executor.execute { ran.countDown() }
    assertTrue(ran.await(5, TimeUnit.SECONDS))
  }

  @Test
  fun aRejectedPostStillDeliversText() {
    executor.shutdownNow()
    val sink = FakeSink()
    val worker = ExitRecordWorker(executor, sink) { _, _ -> }
    val out = CopyOnWriteArrayList<String>()
    worker.ingest { emptyList() }
    worker.render("HEAD", utc) { out.add(it) }
    assertEquals(1, out.size)
    assertTrue(out[0].startsWith("HEAD\nrecord unavailable: "))
  }

  @Test
  fun aWorkingRecordRendersTheSnapshotInFifoOrderBehindTheIngest() {
    val sink = FakeSink()
    val worker = ExitRecordWorker(executor, sink) { _, _ -> }
    worker.ingest { listOf(ExitRow(1, 1, 3, 0, 1, "p", "d")) }
    val text = render(worker)
    assertTrue(text.startsWith("HEAD\n"))
    assertTrue(text.contains("exit reasons ("))
    worker.loss(loss)
    assertEquals(listOf(1L), sink.losses.toList())
  }

  @Test
  fun theBridgeModeOfAMarkReachesTheSink() {
    val sink = FakeSink()
    val worker = ExitRecordWorker(executor, sink) { _, _ -> }
    worker.mark(1, 1, 1, 0, 1.0, 1.0, BridgeMode.LEGACY)
    worker.mark(2, 2, 1, 1, 1.0, 1.0, null)
    assertEquals(listOf<BridgeMode?>(BridgeMode.LEGACY, null), sink.modes.toList())
  }

  // ---- stalls ----

  private val stallInput = StallInput(t = 1L, e = 2L, k = 0, n = 1)

  @Test
  fun aStallIsWrittenByTheExecutorNotOnTheCallersThread() {
    val queued = ArrayList<Runnable>()
    val sink = FakeSink()
    val worker = ExitRecordWorker({ queued.add(it) }, sink) { _, _ -> }
    worker.stall(stallInput)
    assertTrue(sink.stalls.isEmpty())
    assertEquals(1, queued.size)
    queued.single().run()
    assertEquals(listOf(stallInput), sink.stalls.toList())
  }

  @Test
  fun aStallSinkFaultFailsTheRecordWithoutReachingTheCallerOrTheExecutor() {
    val sink = FakeSink().also { it.stallFault = StackOverflowError() }
    val worker = ExitRecordWorker(executor, sink) { _, _ -> }
    worker.stall(stallInput)
    drain()
    assertTrue(uncaught.isEmpty())
    assertEquals("StackOverflowError", worker.failedClass())
  }

  @Test
  fun aStallIsDroppedOnceTheRecordHasFailedEvenIfItWasPostedBefore() {
    val queued = ArrayList<Runnable>()
    val sink = FakeSink()
    val worker = ExitRecordWorker({ queued.add(it) }, sink) { _, _ -> }
    worker.stall(stallInput)
    sink.markFault = IllegalStateException("x")
    worker.mark(1, 1, 1, 0, 1.0, 1.0, null)
    assertEquals("IllegalStateException", worker.failedClass())
    queued.single().run()
    assertTrue(sink.stalls.isEmpty())
    worker.stall(stallInput)
    assertEquals(1, queued.size)
  }

  @Test
  fun aRejectedStallPostIsContained() {
    executor.shutdownNow()
    val sink = FakeSink()
    val worker = ExitRecordWorker(executor, sink) { _, _ -> }
    worker.stall(stallInput)
    assertTrue(sink.stalls.isEmpty())
    assertEquals("RejectedExecutionException", worker.failedClass())
  }
}
