package io.github.yor42.risutanium

import java.util.TimeZone
import java.util.concurrent.Executor

// Runs the exit record's entry points and contains everything they throw: no method here throws,
// and no Throwable reaches the caller's thread or the executor's uncaught-exception handler. A
// failure of the sink (the store) is final for the process: the record is FAILED, later marks,
// losses and stalls are dropped, and the view says so instead of going blank. A failure of the OS exit-list
// fetch is only a note; the store stays usable. Plain JVM, so the containment is testable.
class ExitRecordWorker(
  private val executor: Executor,
  private val sink: ExitRecordSink,
  private val log: (String, Throwable) -> Unit
) {
  private class Failure(val cause: String)

  @Volatile private var failure: Failure? = null
  @Volatile private var exits: ExitsStatus = ExitsStatus.NotRead

  fun failedClass(): String? = failure?.cause

  private fun fail(job: String, error: Throwable) {
    if (failure == null) failure = Failure(error.javaClass.simpleName)
    try {
      log("exit record $job failed", error)
    } catch (_: Throwable) {
    }
  }

  // Posts the one ingest of the process. A null fetch result means the OS has no exit list (below
  // API 30). The store is opened by this job whatever the API level, so its open scan runs off the
  // caller's thread and the process ordinal is fixed early.
  // `lowMemoryReport` is the OS's isLowMemoryKillReportSupported(); a throw there reads as unknown.
  fun ingest(lowMemoryReport: () -> Boolean? = { null }, fetch: () -> List<ExitRow>?) {
    try {
      executor.execute { runIngest(fetch, lowMemoryReport) }
    } catch (error: Throwable) {
      fail("ingest post", error)
    }
  }

  private fun runIngest(fetch: () -> List<ExitRow>?, lowMemoryReport: () -> Boolean?) {
    var rows: List<ExitRow>? = null
    try {
      rows = fetch()
      exits = if (rows == null) ExitsStatus.NeedsApi30 else ExitsStatus.Ok(supported(lowMemoryReport))
    } catch (error: Throwable) {
      exits = ExitsStatus.Unavailable(error.javaClass.simpleName)
    }
    if (failure != null) return
    try {
      sink.ingestExits(rows ?: emptyList())
    } catch (error: Throwable) {
      fail("ingest", error)
    }
  }

  private fun supported(read: () -> Boolean?): Boolean? =
    try {
      read()
    } catch (_: Throwable) {
      null
    }

  // Posts one render behind the ingest (the executor is a single thread, so it is FIFO). The text
  // always arrives: the view, or the header and the reason it is unavailable.
  fun render(header: String, tz: TimeZone, deliver: (String) -> Unit) {
    try {
      executor.execute { runRender(header, tz, deliver) }
    } catch (error: Throwable) {
      fail("render post", error)
      deliverQuietly(deliver, unavailable(header))
    }
  }

  private fun unavailable(header: String): String = header + "\nrecord unavailable: " + (failure?.cause ?: "unknown")

  private fun runRender(header: String, tz: TimeZone, deliver: (String) -> Unit) {
    val text = if (failure != null) {
      unavailable(header)
    } else {
      try {
        ExitRecordFormat.render(header, tz, sink.snapshot(), exits)
      } catch (error: Throwable) {
        fail("render", error)
        header + "\nrecord unavailable: " + error.javaClass.simpleName
      }
    }
    deliverQuietly(deliver, text)
  }

  private fun deliverQuietly(deliver: (String) -> Unit, text: String) {
    try {
      deliver(text)
    } catch (_: Throwable) {
    }
  }

  // Marks and losses run on the caller's thread (the JavaBridge or main thread).
  fun mark(t: Long, e: Long, call: Int, kind: Int, used: Double, limit: Double, bm: BridgeMode?) {
    if (failure != null) return
    try {
      sink.appendMark(t, e, call, kind, used, limit, bm)
    } catch (error: Throwable) {
      fail("mark", error)
    }
  }

  fun loss(input: LossInput) {
    if (failure != null) return
    try {
      sink.appendLoss(input)
    } catch (error: Throwable) {
      fail("loss", error)
    }
  }

  // Stall callbacks arrive on the main thread, so the write is posted to the executor; no file I/O
  // runs on the caller's thread.
  fun stall(input: StallInput) {
    if (failure != null) return
    try {
      executor.execute { runStall(input) }
    } catch (error: Throwable) {
      fail("stall post", error)
    }
  }

  private fun runStall(input: StallInput) {
    if (failure != null) return
    try {
      sink.appendStall(input)
    } catch (error: Throwable) {
      fail("stall", error)
    }
  }
}
