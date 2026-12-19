package io.github.yor42.risutanium

import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

// The fake transport of the F proof class: it implements the SchedTransport contract with latch-driven
// phases and an abort() that is honoured, ignored or never returns. A script is the behaviour of one call
// (one attempt); it runs on the sender's thread.

enum class AbortMode { HONOUR, IGNORE, NEVER_RETURNS }

const val FAKE_HANG_MS = 10_000L

class FakeCall(
  val index: Int,
  val request: TransportRequest,
  val sink: BodySink,
  val stop: StopView,
  private val mode: AbortMode,
  private val script: (FakeCall) -> TransportResult
) : TransportCall {
  // Counted down when run() starts.
  val inFlight = CountDownLatch(1)

  // Counted down by a script once it is writing its body.
  val inFlightFlowing = CountDownLatch(1)

  // Counted down by the first abort() request.
  val abortRequested = CountDownLatch(1)
  val aborts = AtomicInteger()

  // For scripts that wait for the test.
  val release = CountDownLatch(1)

  override fun run(): TransportResult {
    inFlight.countDown()
    return script(this)
  }

  override fun abort() {
    aborts.incrementAndGet()
    abortRequested.countDown()
    if (mode == AbortMode.NEVER_RETURNS) {
      while (true) {
        try {
          Thread.sleep(1_000)
        } catch (e: InterruptedException) {
          // An abort that never returns also ignores interrupts.
        }
      }
    }
  }

  fun awaitAbort(): Boolean = abortRequested.await(FAKE_HANG_MS, TimeUnit.MILLISECONDS)

  fun awaitRelease(): Boolean = release.await(FAKE_HANG_MS, TimeUnit.MILLISECONDS)

  // Waits until a cause is visible to the transport.
  fun awaitStop(): Boolean {
    val until = System.nanoTime() + FAKE_HANG_MS * 1_000_000
    while (!stop.isSet && System.nanoTime() < until) Thread.sleep(2)
    return stop.isSet
  }

  // Writes `text` to the sink, finishes it and returns the complete LENGTH body.
  fun complete(status: Int, text: String = "data: {}\n\n"): TransportResult {
    val bytes = text.toByteArray(Charsets.UTF_8)
    if (bytes.isNotEmpty()) sink.write(bytes, 0, bytes.size)
    return when (sink.finish()) {
      BodyResult.OK -> TransportResult.Body(status, Framing.Length(bytes.size.toLong()), bytes.size.toLong(), BodyEnd.MINUS_ONE)
      BodyResult.CAP -> TransportResult.Body(status, Framing.Length(bytes.size.toLong()), bytes.size.toLong(), BodyEnd.CAP)
      BodyResult.STORE_FAIL -> TransportResult.Body(status, Framing.Length(bytes.size.toLong()), bytes.size.toLong(), BodyEnd.STORE_FAIL)
    }
  }

  fun selfStopped(status: Int = 200, bytes: Long = 0): TransportResult =
    TransportResult.SelfStopped(StopPoint.BETWEEN_READS, status, Framing.Length(100), bytes)
}

class FakeTransport(@Volatile var mode: AbortMode = AbortMode.HONOUR) : SchedTransport {
  val calls = CopyOnWriteArrayList<FakeCall>()
  private val scripts = java.util.concurrent.ConcurrentLinkedQueue<(FakeCall) -> TransportResult>()

  // The next call runs this script. A call with no script left completes 200.
  fun then(script: (FakeCall) -> TransportResult): FakeTransport {
    scripts.add(script)
    return this
  }

  fun thenStatus(status: Int, text: String = "data: {}\n\n"): FakeTransport = then { it.complete(status, text) }

  override fun open(request: TransportRequest, sink: BodySink, stop: StopView): TransportCall {
    val script = scripts.poll() ?: { c: FakeCall -> c.complete(200) }
    val call = FakeCall(calls.size, request, sink, stop, mode, script)
    calls.add(call)
    return call
  }
}
