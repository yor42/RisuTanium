package io.github.yor42.risutanium

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.SocketException
import java.net.URL
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

// A recording stand-in for the platform connection: what the transport sets on it, in order, and what it
// reads from it, with hooks for the instants the stop checks sit at.
class StubConnection(
  url: URL,
  private val status: Int = 200,
  private val headerFields: Map<String, String> = emptyMap(),
  private val body: () -> InputStream? = { ByteArrayInputStream("ok".toByteArray()) },
  private val errorBody: () -> InputStream? = { null }
) : HttpURLConnection(url) {
  val events = CopyOnWriteArrayList<String>()
  val props = ArrayList<Pair<String, String>>()
  val written = ByteArrayOutputStream()
  val closed = CountDownLatch(1)

  @Volatile
  var onConnect: () -> Unit = {}

  @Volatile
  var onOutputClosed: () -> Unit = {}

  @Volatile
  var headWait: CountDownLatch? = null

  @Volatile
  var inHead = CountDownLatch(1)

  override fun connect() {
    events.add("connect")
    onConnect()
  }

  override fun disconnect() {
    events.add("disconnect")
    closed.countDown()
  }

  override fun usingProxy(): Boolean = false

  fun fixed(): Long = fixedContentLengthLong

  override fun setRequestProperty(key: String, value: String) {
    props.add(key to value)
  }

  override fun getOutputStream(): OutputStream {
    events.add("outputStream")
    return object : OutputStream() {
      override fun write(b: Int) {
        written.write(b)
      }

      override fun write(b: ByteArray, off: Int, len: Int) {
        written.write(b, off, len)
      }

      override fun close() {
        events.add("outputClosed")
        onOutputClosed()
      }
    }
  }

  override fun getResponseCode(): Int {
    events.add("responseCode")
    val wait = headWait
    if (wait != null) {
      inHead.countDown()
      closed.await(10, TimeUnit.SECONDS)
      throw SocketException("Socket closed")
    }
    return status
  }

  override fun getHeaderField(name: String?): String? = headerFields.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value

  override fun getInputStream(): InputStream {
    events.add("inputStream")
    if (status >= 400) throw FileNotFoundException(url.toString())
    return body() ?: throw IOException("no stream")
  }

  override fun getErrorStream(): InputStream? {
    events.add("errorStream")
    return errorBody()
  }
}

// K-T26: the transport's configuration and header ownership against a recording connection, plus the
// stop-check rows of the transport against a scripted body stream (independent of any network).
class SchedTransportConfigTest {
  private val stop = FlagStop()

  private fun request(headers: List<Pair<String, String>> = listOf("Content-Type" to "application/json")) =
    TransportRequest("https://canary-host.invalid/v1?key=canary-key", headers, "{\"m\":1}".toByteArray(), 4321)

  private fun transport(conn: StubConnection, opens: AtomicInteger = AtomicInteger()) =
    UrlConnectionTransport { _ -> opens.incrementAndGet(); conn }

  private fun stub(
    status: Int = 200,
    headers: Map<String, String> = mapOf("Content-Length" to "2"),
    body: () -> InputStream? = { ByteArrayInputStream("ok".toByteArray()) },
    errorBody: () -> InputStream? = { null }
  ) = StubConnection(URL("http://127.0.0.1/"), status, headers, body, errorBody)

  @Test
  fun theTransportSendsOneNonRedirectingFixedLengthClosingPost() {
    val conn = stub()
    val result = transport(conn).open(request(), RecordingSink(), stop).run()
    assertTrue(result is TransportResult.Body)
    assertEquals("POST", conn.requestMethod)
    assertFalse(conn.instanceFollowRedirects)
    assertEquals(7L, conn.fixed())
    assertEquals(30_000, conn.connectTimeout)
    assertEquals(4321, conn.readTimeout)
    assertEquals("{\"m\":1}", conn.written.toString("UTF-8"))
    assertEquals(listOf("connect", "outputStream", "outputClosed", "responseCode", "inputStream", "disconnect"), conn.events.toList())
    assertEquals("Connection" to "close", conn.props[conn.props.size - 2])
    assertEquals("Accept-Encoding" to "identity", conn.props.last())
    assertEquals("Content-Type" to "application/json", conn.props.first())
  }

  // MK-60: a request header never overrides a transport header: the transport's are set last.
  @Test
  fun theTransportOwnsConnectionAndAcceptEncodingEvenAgainstARequestHeader() {
    val conn = stub()
    transport(conn).open(request(listOf("Connection" to "keep-alive", "Accept-Encoding" to "gzip")), RecordingSink(), stop).run()
    val finalValues = LinkedHashMap<String, String>()
    for ((k, v) in conn.props) finalValues[k] = v
    assertEquals("close", finalValues["Connection"])
    assertEquals("identity", finalValues["Accept-Encoding"])
  }

  // MK-66: abort() reaches this call's connection.
  @Test
  fun abortDisconnectsTheConnectionOfTheCallInTheHeadWait() {
    val conn = stub()
    conn.headWait = CountDownLatch(1)
    val call = transport(conn).open(request(), RecordingSink(), stop)
    val async = AsyncCall(call).start()
    assertTrue(conn.inHead.await(10, TimeUnit.SECONDS))
    call.abort()
    val result = async.finish()
    assertTrue(result is TransportResult.NoHead)
    assertTrue(conn.events.contains("disconnect"))
  }

  @Test
  fun anAbortBeforeRunOrAfterItReturnedDoesNothingHarmful() {
    val conn = stub()
    val call = transport(conn).open(request(), RecordingSink(), stop)
    call.abort()
    assertTrue(call.run() is TransportResult.Body)
    call.abort()
  }

  @Test
  fun aStopBeforeConnectOpensNothing() {
    val opens = AtomicInteger()
    stop.flag = true
    val result = transport(stub(), opens).open(request(), RecordingSink(), stop).run()
    assertTrue(result is TransportResult.SelfStopped)
    assertEquals(StopPoint.BEFORE_CONNECT, (result as TransportResult.SelfStopped).point)
    assertEquals(0, opens.get())
  }

  @Test
  fun aStopAfterConnectNeverWritesTheRequest() {
    val conn = stub()
    conn.onConnect = { stop.flag = true }
    val result = transport(conn).open(request(), RecordingSink(), stop).run() as TransportResult.SelfStopped
    assertEquals(StopPoint.BEFORE_WRITE, result.point)
    assertFalse(conn.events.contains("outputStream"))
    assertTrue(conn.events.contains("disconnect"))
  }

  @Test
  fun aStopAfterTheWriteNeverWaitsForTheHead() {
    val conn = stub()
    conn.onOutputClosed = { stop.flag = true }
    val result = transport(conn).open(request(), RecordingSink(), stop).run() as TransportResult.SelfStopped
    assertEquals(StopPoint.BEFORE_HEAD, result.point)
    assertFalse(conn.events.contains("responseCode"))
  }

  // MK-67 and MK-72 (the stub-connection killers named for a J row that differs on another JDK): the stop is
  // read before every body read, so one read after it was set never happens, and the result is SelfStopped.
  @Test
  fun theStopRecordIsReadBeforeEveryBodyReadForEveryFraming() {
    for (framing in listOf("Content-Length" to "100", "Transfer-Encoding" to "chunked", "X-None" to "1")) {
      stop.flag = false
      val reads = AtomicInteger()
      val conn = stub(
        headers = mapOf(framing),
        body = {
          object : InputStream() {
            override fun read(): Int = throw IllegalStateException()

            override fun read(b: ByteArray, off: Int, len: Int): Int {
              reads.incrementAndGet()
              b[off] = 1
              stop.flag = true
              return 1
            }
          }
        }
      )
      val result = transport(conn).open(request(), RecordingSink(), stop).run()
      assertTrue("${framing.first}: $result", result is TransportResult.SelfStopped)
      result as TransportResult.SelfStopped
      assertEquals(StopPoint.BETWEEN_READS, result.point)
      assertEquals(1, reads.get())
      assertEquals(1L, result.bytes)
      assertEquals(200, result.status)
    }
  }

  // AS-31: a cause set after the last declared byte but before the read that would return -1.
  @Test
  fun aCauseAfterTheLastDeclaredByteNeverReadsTheTerminator() {
    val reads = AtomicInteger()
    val conn = stub(
      headers = mapOf("Content-Length" to "5"),
      body = {
        object : InputStream() {
          override fun read(): Int = throw IllegalStateException()

          override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (reads.incrementAndGet() > 1) return -1
            for (i in 0 until 5) b[off + i] = 1
            stop.flag = true
            return 5
          }
        }
      }
    )
    val sink = RecordingSink()
    val result = transport(conn).open(request(), sink, stop).run() as TransportResult.SelfStopped
    assertEquals(StopPoint.BETWEEN_READS, result.point)
    assertEquals(5L, result.bytes)
    assertEquals(1, reads.get())
    assertFalse(sink.finished.get())
    assertEquals("stopped", SchedAttemptEnd.of(result, true).outcome)
  }

  // R5-E1: an error status reads the error stream; a null one is an empty body, never an error.
  @Test
  fun anErrorStatusReadsTheErrorStreamAndNullIsAnEmptyBody() {
    val withBody = stub(status = 503, headers = mapOf("Content-Length" to "3"), errorBody = { ByteArrayInputStream("bad".toByteArray()) })
    val sink = RecordingSink()
    val ok = transport(withBody).open(request(), sink, stop).run() as TransportResult.Body
    assertEquals(BodyEnd.MINUS_ONE, ok.end)
    assertEquals("bad", sink.received.toString("UTF-8"))
    assertFalse(withBody.events.contains("inputStream"))

    val empty = stub(status = 503, headers = mapOf("Content-Length" to "0"), errorBody = { null })
    val none = transport(empty).open(request(), RecordingSink(), stop).run() as TransportResult.Body
    assertEquals(BodyEnd.MINUS_ONE, none.end)
    assertEquals(0L, none.bytes)
    assertEquals(503, none.status)
  }

  @Test
  fun aStreamThatCannotBeObtainedIsAnErrorWithAFixedCode() {
    val conn = stub(body = { throw IOException("canary-host.invalid canary-key") })
    val result = transport(conn).open(request(), RecordingSink(), stop).run() as TransportResult.Body
    assertEquals(BodyEnd.ERROR, result.end)
    assertEquals("io", result.code)
    assertNotNull(result.code)
  }

  @Test
  fun aStatusOutsideTheHttpRangeIsNoHeadProtocol() {
    for (status in listOf(-1, 0, 99, 600)) {
      val result = transport(stub(status = status)).open(request(), RecordingSink(), stop).run() as TransportResult.NoHead
      assertEquals("protocol", result.code)
    }
  }

  @Test
  fun theFramingClassifierFollowsThePlatformsPrecedence() {
    assertTrue(SchedFraming.of(204, "chunked", "5") is Framing.Length)
    assertEquals(0L, (SchedFraming.of(204, null, null) as Framing.Length).n)
    assertEquals(0L, (SchedFraming.of(304, null, "9") as Framing.Length).n)
    assertTrue(SchedFraming.of(200, "chunked", "5") is Framing.Chunked)
    assertTrue(SchedFraming.of(200, "gzip, Chunked", null) is Framing.Chunked)
    assertEquals(5L, (SchedFraming.of(200, null, "5") as Framing.Length).n)
    assertEquals(5L, (SchedFraming.of(200, "identity", " 5 ") as Framing.Length).n)
    assertTrue(SchedFraming.of(200, null, null) is Framing.Close)
    assertTrue(SchedFraming.of(200, null, "-1") is Framing.Close)
    assertTrue(SchedFraming.of(200, null, "abc") is Framing.Close)
  }
}
