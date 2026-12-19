package io.github.yor42.risutanium

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.Proxy
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

const val JDK_HANG_MS = 10_000L

class FlagStop : StopView {
  @Volatile
  var flag = false

  override val isSet: Boolean get() = flag
}

// A body sink that keeps what it was given and lets a test wait for the first write.
class RecordingSink(private val result: BodyResult = BodyResult.OK) : BodySink {
  val received = ByteArrayOutputStream()
  val firstWrite = CountDownLatch(1)
  val finished = AtomicBoolean(false)

  @Synchronized
  override fun write(buffer: ByteArray, off: Int, len: Int): BodyResult {
    if (result != BodyResult.OK) return result
    received.write(buffer, off, len)
    firstWrite.countDown()
    return BodyResult.OK
  }

  override fun finish(): BodyResult {
    finished.set(true)
    return BodyResult.OK
  }
}

// A loopback server on an ephemeral port. Each accepted connection runs `handler` on its own daemon thread;
// close() closes the listener and every accepted socket, so a call stuck on a test failure is released.
class LoopServer(private val handler: (Socket) -> Unit) : AutoCloseable {
  private val listener = ServerSocket(0, 50, InetAddress.getLoopbackAddress())
  private val sockets = ConcurrentLinkedQueue<Socket>()
  val accepts = AtomicInteger()
  val errors = ConcurrentLinkedQueue<Throwable>()
  val port: Int get() = listener.localPort

  init {
    val acceptor = Thread {
      try {
        while (true) {
          val s = listener.accept()
          sockets.add(s)
          accepts.incrementAndGet()
          Thread {
            try {
              handler(s)
            } catch (e: Throwable) {
              errors.add(e)
            } finally {
              try {
                s.close()
              } catch (e: IOException) {
              }
            }
          }.also { it.isDaemon = true }.start()
        }
      } catch (e: IOException) {
        // closed
      }
    }
    acceptor.isDaemon = true
    acceptor.start()
  }

  // The https URL a sender would hold; the opener below maps it to the plain loopback socket.
  fun opener(): (String) -> HttpURLConnection = { _ ->
    URL("http://127.0.0.1:$port/v1/chat").openConnection(Proxy.NO_PROXY) as HttpURLConnection
  }

  override fun close() {
    try {
      listener.close()
    } catch (e: IOException) {
    }
    for (s in sockets) {
      try {
        s.close()
      } catch (e: IOException) {
      }
    }
  }

  companion object {
    // The request head and body, read to the declared length.
    fun readRequest(s: Socket): String {
      val input = s.getInputStream()
      val head = StringBuilder()
      while (!head.endsWith("\r\n\r\n")) {
        val b = input.read()
        if (b < 0) break
        head.append(b.toChar())
      }
      val m = Regex("(?i)content-length: *(\\d+)").find(head)
      val len = m?.groupValues?.get(1)?.toInt() ?: 0
      var left = len
      while (left > 0) {
        val b = input.read()
        if (b < 0) break
        left--
      }
      return head.toString()
    }

    fun head(status: String, vararg lines: String): ByteArray =
      (("HTTP/1.1 $status\r\n") + lines.joinToString("") { it + "\r\n" } + "Connection: close\r\n\r\n").toByteArray(Charsets.ISO_8859_1)

    fun chunk(out: OutputStream, text: String) {
      out.write((Integer.toHexString(text.length) + "\r\n" + text + "\r\n").toByteArray(Charsets.ISO_8859_1))
      out.flush()
    }

    // True once the peer has closed (EOF or a reset) within the hang timeout.
    fun awaitClose(s: Socket): Boolean {
      s.soTimeout = JDK_HANG_MS.toInt()
      return try {
        s.getInputStream().read() < 0
      } catch (e: java.net.SocketTimeoutException) {
        false
      } catch (e: IOException) {
        true
      }
    }
  }
}

fun jdkRequest(readTimeoutMs: Int = 30_000): TransportRequest =
  TransportRequest("https://loopback.invalid/v1/chat", listOf("Content-Type" to "application/json"), "{\"m\":1}".toByteArray(), readTimeoutMs)

// A call run on its own thread; `result` is set when run() returns.
class AsyncCall(val call: TransportCall) {
  val result = AtomicReference<TransportResult?>(null)
  val thread = Thread { result.set(call.run()) }.also { it.isDaemon = true }

  fun start(): AsyncCall {
    thread.start()
    return this
  }

  fun finish(): TransportResult {
    thread.join(JDK_HANG_MS)
    assertFalse("the call did not return", thread.isAlive)
    return result.get()!!
  }
}

// K-T32: the J rows and the transport rows against the real JDK UrlConnectionTransport and a loopback
// server that answers `Connection: close`. Ordering is asserted with latches; the timeouts only catch hangs.
class SchedTransportJdkTest {
  private val servers = ArrayList<LoopServer>()
  private val stop = FlagStop()

  private fun serve(handler: (Socket) -> Unit): LoopServer = LoopServer(handler).also { servers.add(it) }

  @After
  fun closeServers() {
    for (s in servers) s.close()
  }

  private fun call(server: LoopServer, sink: BodySink = RecordingSink(), request: TransportRequest = jdkRequest()): TransportCall =
    UrlConnectionTransport(server.opener()).open(request, sink, stop)

  // n1 (AS-24b): a head wait stopped by abort(). The server holds without answering and sees the close.
  @Test
  fun n1AnAbortDuringTheHeadWaitClosesTheConnection() {
    val holding = CountDownLatch(1)
    val sawClose = CountDownLatch(1)
    val server = serve { s ->
      LoopServer.readRequest(s)
      holding.countDown()
      if (LoopServer.awaitClose(s)) sawClose.countDown()
    }
    val c = call(server)
    val async = AsyncCall(c).start()
    assertTrue(holding.await(JDK_HANG_MS, TimeUnit.MILLISECONDS))
    c.abort()
    assertTrue("the server never saw the close while it was still holding", sawClose.await(5, TimeUnit.SECONDS))
    val result = async.finish()
    assertTrue(result is TransportResult.NoHead)
    val end = SchedAttemptEnd.of(result, true)
    assertEquals("stopped", end.outcome)
    assertNull(end.status)
  }

  private fun trickle(chunked: Boolean) {
    val release = CountDownLatch(1)
    val sawCloseBeforeLast = AtomicBoolean(false)
    val finishedServer = CountDownLatch(1)
    val server = serve { s ->
      LoopServer.readRequest(s)
      val out = s.getOutputStream()
      out.write(LoopServer.head("200 OK", if (chunked) "Transfer-Encoding: chunked" else "Content-Length: 1000"))
      fun part(text: String) {
        if (chunked) LoopServer.chunk(out, text) else {
          out.write(text.toByteArray(Charsets.ISO_8859_1))
          out.flush()
        }
      }
      part("aaaaaaaaaa")
      release.await(JDK_HANG_MS, TimeUnit.MILLISECONDS)
      part("bbbbbbbbbb")
      if (LoopServer.awaitClose(s)) sawCloseBeforeLast.set(true)
      finishedServer.countDown()
      try {
        part("cccccccccc")
      } catch (e: IOException) {
      }
    }
    val sink = RecordingSink()
    val async = AsyncCall(call(server, sink)).start()
    assertTrue(sink.firstWrite.await(JDK_HANG_MS, TimeUnit.MILLISECONDS))
    stop.flag = true
    release.countDown()
    val result = async.finish()
    assertTrue("expected SelfStopped but was $result", result is TransportResult.SelfStopped)
    result as TransportResult.SelfStopped
    assertEquals(StopPoint.BETWEEN_READS, result.point)
    assertEquals(200, result.status)
    assertTrue(result.bytes >= 10 && result.bytes < 30)
    assertEquals("stopped", SchedAttemptEnd.of(result, true).outcome)
    assertEquals("stopped", SchedAttemptEnd.of(result, false).outcome)
    assertTrue(finishedServer.await(JDK_HANG_MS, TimeUnit.MILLISECONDS))
    assertTrue("the server did not see the close before its last part", sawCloseBeforeLast.get())
  }

  // n2l (AS-24d): a flowing Content-Length body stopped on the reading thread.
  @Test
  fun n2lAFlowingContentLengthBodyStopsWithinOneRead() = trickle(false)

  // n2c (AS-24d): the same with chunked framing; the stop is never a done body.
  @Test
  fun n2cAFlowingChunkedBodyStopsWithinOneRead() = trickle(true)

  // n3 (AS-27): a short Content-Length ended by FIN with no cause is a transport failure that keeps the
  // status, however this JDK reports the short end.
  @Test
  fun n3AShortContentLengthEndedByFinIsNotDone() {
    val server = serve { s ->
      LoopServer.readRequest(s)
      val out = s.getOutputStream()
      out.write(LoopServer.head("200 OK", "Content-Length: 100"))
      out.write("0123456789".toByteArray())
      out.flush()
    }
    val result = AsyncCall(call(server)).start().finish()
    val end = SchedAttemptEnd.of(result, false)
    assertEquals("failed", end.outcome)
    assertEquals("transport", end.detail)
    assertEquals(200, end.status)
    assertEquals("V5", SchedVerdict.of(OutboxState.TERMINAL, end.outcome, end.status, end.detail, null).row)
  }

  @Test
  fun t1OneAcceptPerCall() {
    val server = serve { s ->
      LoopServer.readRequest(s)
      s.getOutputStream().write(LoopServer.head("200 OK", "Content-Length: 2") + "ok".toByteArray())
    }
    val sink = RecordingSink()
    val result = AsyncCall(call(server, sink)).start().finish() as TransportResult.Body
    assertEquals(BodyEnd.MINUS_ONE, result.end)
    assertEquals(200, result.status)
    assertTrue(result.framing is Framing.Length)
    assertEquals(2L, (result.framing as Framing.Length).n)
    assertEquals(2L, result.bytes)
    assertEquals("ok", sink.received.toString("UTF-8"))
    assertTrue(sink.finished.get())
    assertEquals(1, server.accepts.get())
    assertEquals("done", SchedAttemptEnd.of(result, false).outcome)
  }

  @Test
  fun t2AThreeHundredIsReturnedNotFollowed() {
    val server = serve { s ->
      LoopServer.readRequest(s)
      s.getOutputStream().write(LoopServer.head("302 Found", "Location: https://elsewhere.invalid/x", "Content-Length: 0"))
    }
    for (status in listOf("302 Found", "307 Temporary Redirect")) {
      val again = serve { s ->
        LoopServer.readRequest(s)
        s.getOutputStream().write(LoopServer.head(status, "Location: https://elsewhere.invalid/x", "Content-Length: 0"))
      }
      val result = AsyncCall(call(again)).start().finish() as TransportResult.Body
      assertEquals(status.substring(0, 3).toInt(), result.status)
      assertEquals(1, again.accepts.get())
      val end = SchedAttemptEnd.of(result, false)
      assertEquals("done", end.outcome)
    }
    assertEquals(0, server.accepts.get())
  }

  @Test
  fun t3ARefusedConnectionIsNotConnected() {
    val dead = ServerSocket(0, 1, InetAddress.getLoopbackAddress())
    val port = dead.localPort
    dead.close()
    val opener: (String) -> HttpURLConnection = { URL("http://127.0.0.1:$port/").openConnection(Proxy.NO_PROXY) as HttpURLConnection }
    val result = UrlConnectionTransport(opener).open(jdkRequest(), RecordingSink(), stop).run()
    assertTrue(result is TransportResult.NotConnected)
    assertEquals("connect", (result as TransportResult.NotConnected).code)
    assertEquals("V4", verdictOf(SchedAttemptEnd.of(result, false)))
  }

  private fun verdictOf(end: AttemptEnd): String {
    val state = OutboxState.TERMINAL
    return SchedVerdict.of(state, end.outcome, end.status, end.detail, null).row
  }

  @Test
  fun t4AConnectionClosedBeforeTheHeadIsNoHead() {
    val server = serve { s -> LoopServer.readRequest(s) }
    val result = AsyncCall(call(server)).start().finish()
    assertTrue("was $result", result is TransportResult.NoHead)
    assertEquals(1, server.accepts.get())
    assertEquals("V7", verdictOf(SchedAttemptEnd.of(result, false)))
  }

  @Test
  fun t5AResetAfterTheHeadIsAnErrorThatKeepsTheStatus() {
    val resetNow = CountDownLatch(1)
    val sink = RecordingSink()
    val server = serve { s ->
      LoopServer.readRequest(s)
      val out = s.getOutputStream()
      out.write(LoopServer.head("200 OK", "Content-Length: 100") + "abc".toByteArray())
      out.flush()
      sink.firstWrite.await(JDK_HANG_MS, TimeUnit.MILLISECONDS)
      s.setSoLinger(true, 0)
      resetNow.countDown()
    }
    val result = AsyncCall(call(server, sink)).start().finish()
    assertTrue("was $result", result is TransportResult.Body)
    result as TransportResult.Body
    assertEquals(BodyEnd.ERROR, result.end)
    assertEquals(200, result.status)
    assertNotNull(result.code)
    assertEquals("V5", verdictOf(SchedAttemptEnd.of(result, false)))
  }

  @Test
  fun t6AChunkedBodyCutShortIsAnError() {
    val sink = RecordingSink()
    val server = serve { s ->
      LoopServer.readRequest(s)
      val out = s.getOutputStream()
      out.write(LoopServer.head("200 OK", "Transfer-Encoding: chunked"))
      LoopServer.chunk(out, "hello")
      sink.firstWrite.await(JDK_HANG_MS, TimeUnit.MILLISECONDS)
    }
    val result = AsyncCall(call(server, sink)).start().finish() as TransportResult.Body
    assertEquals(BodyEnd.ERROR, result.end)
    assertTrue(result.framing is Framing.Chunked)
    assertEquals("V5", verdictOf(SchedAttemptEnd.of(result, false)))
  }

  @Test
  fun t7ACloseDelimitedBodyEndedByFinIsMinusOneWithCloseFraming() {
    val server = serve { s ->
      LoopServer.readRequest(s)
      s.getOutputStream().write(LoopServer.head("200 OK") + "data: x\n\n".toByteArray())
    }
    val result = AsyncCall(call(server)).start().finish() as TransportResult.Body
    assertEquals(BodyEnd.MINUS_ONE, result.end)
    assertTrue(result.framing is Framing.Close)
    assertEquals(9L, result.bytes)
    assertEquals("done", SchedAttemptEnd.of(result, false).outcome)
    assertEquals("stopped", SchedAttemptEnd.of(result, true).outcome)
  }

  @Test
  fun t8ABodyOverTheCapEndsCap() {
    val server = serve { s ->
      LoopServer.readRequest(s)
      s.getOutputStream().write(LoopServer.head("200 OK", "Content-Length: 4") + "abcd".toByteArray())
    }
    val result = AsyncCall(call(server, RecordingSink(BodyResult.CAP))).start().finish() as TransportResult.Body
    assertEquals(BodyEnd.CAP, result.end)
    assertEquals("body-too-large", SchedAttemptEnd.of(result, false).detail)
    val stored = AsyncCall(call(server, RecordingSink(BodyResult.STORE_FAIL))).start().finish() as TransportResult.Body
    assertEquals(BodyEnd.STORE_FAIL, stored.end)
    assertEquals("body-not-stored", SchedAttemptEnd.of(stored, false).detail)
  }

  @Test
  fun t9RunNeverThrows() {
    val opens = UrlConnectionTransport { _ -> throw IllegalStateException("canary-host.invalid secret-canary") }
      .open(jdkRequest(), RecordingSink(), stop).run()
    assertTrue(opens is TransportResult.NotConnected)
    assertEquals("io", (opens as TransportResult.NotConnected).code)
    val server = serve { s ->
      LoopServer.readRequest(s)
      s.getOutputStream().write(LoopServer.head("200 OK", "Content-Length: 2") + "ok".toByteArray())
    }
    val throwingSink = object : BodySink {
      override fun write(buffer: ByteArray, off: Int, len: Int): BodyResult = throw IllegalStateException("canary")
      override fun finish(): BodyResult = BodyResult.OK
    }
    val result = AsyncCall(call(server, throwingSink)).start().finish()
    assertTrue(result is TransportResult.NoHead)
    assertEquals("io", (result as TransportResult.NoHead).code)
  }

  @Test
  fun t10TransferEncodingAndContentLengthAreReadable() {
    val server = serve { s ->
      LoopServer.readRequest(s)
      val out = s.getOutputStream()
      out.write(LoopServer.head("200 OK", "Transfer-Encoding: chunked", "Content-Length: 5"))
      LoopServer.chunk(out, "0123456789")
      out.write("0\r\n\r\n".toByteArray())
    }
    val both = AsyncCall(call(server)).start().finish() as TransportResult.Body
    assertTrue("framing was ${both.framing}", both.framing is Framing.Chunked)
    assertEquals(10L, both.bytes)
    assertEquals("done", SchedAttemptEnd.of(both, false).outcome)
    val lengthOnly = serve { s ->
      LoopServer.readRequest(s)
      s.getOutputStream().write(LoopServer.head("200 OK", "Content-Length: 3") + "abc".toByteArray())
    }
    val plain = AsyncCall(call(lengthOnly)).start().finish() as TransportResult.Body
    assertEquals(3L, (plain.framing as Framing.Length).n)
  }

  // A 503 with a body is read from the error stream, so it ends as a done record the verdict can retry.
  @Test
  fun anErrorStatusBodyIsReadFromTheErrorStream() {
    val server = serve { s ->
      LoopServer.readRequest(s)
      s.getOutputStream().write(LoopServer.head("503 Service Unavailable", "Content-Length: 3") + "bad".toByteArray())
    }
    val sink = RecordingSink()
    val result = AsyncCall(call(server, sink)).start().finish() as TransportResult.Body
    assertEquals(503, result.status)
    assertEquals(BodyEnd.MINUS_ONE, result.end)
    assertEquals("bad", sink.received.toString("UTF-8"))
    assertEquals("V2", verdictOf(SchedAttemptEnd.of(result, false)))
  }

  // A 503 with an empty body has no error stream on this JDK: that is an empty body, never an error.
  @Test
  fun anEmptyErrorBodyIsAnEmptyBody() {
    val server = serve { s ->
      LoopServer.readRequest(s)
      s.getOutputStream().write(LoopServer.head("503 Service Unavailable", "Content-Length: 0"))
    }
    val result = AsyncCall(call(server)).start().finish() as TransportResult.Body
    assertEquals(503, result.status)
    assertEquals(BodyEnd.MINUS_ONE, result.end)
    assertEquals(0L, result.bytes)
  }

  @Test
  fun aGarbageStatusLineIsNoHead() {
    val server = serve { s ->
      LoopServer.readRequest(s)
      s.getOutputStream().write("garbage\r\n\r\n".toByteArray())
    }
    val result = AsyncCall(call(server)).start().finish()
    assertTrue("was $result", result is TransportResult.NoHead)
  }

  // A transport that was asked to stop before it started never connects.
  @Test
  fun aStopBeforeConnectNeverOpensAConnection() {
    val server = serve { s -> LoopServer.readRequest(s) }
    stop.flag = true
    val result = call(server).run()
    assertTrue(result is TransportResult.SelfStopped)
    assertEquals(StopPoint.BEFORE_CONNECT, (result as TransportResult.SelfStopped).point)
    assertEquals(0, server.accepts.get())
  }
}
