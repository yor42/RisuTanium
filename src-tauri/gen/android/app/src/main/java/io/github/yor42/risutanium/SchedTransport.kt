package io.github.yor42.risutanium

import java.io.InputStream
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import java.util.concurrent.atomic.AtomicReference
import javax.net.ssl.SSLException

// The transport of one scheduled send: the contract, its sealed result and the HttpURLConnection
// implementation. Plain Kotlin with no android imports.
//
//   - transport.open(request, sink, stop) builds one call for one attempt. run() makes one connection,
//     returns a TransportResult and never throws. abort() acts only on that call's connection, may be
//     called from any thread any number of times, and may block or do nothing: no outcome depends on it.
//   - The transport checks the stop record at four points and, when it is set, closes its own connection
//     and returns SelfStopped: before connect(), once after connect() returns (which is also the check
//     before the request write), before getResponseCode() and before every body read, including the read
//     that would return -1.
//   - Each result value is built only where its event happened. Body(MINUS_ONE) only where a platform read
//     returned -1 (or, for a status that has no stream, where no read exists), Body(ERROR) only in the
//     read loop's exception handler, SelfStopped only where a stop check found the record set. There is no
//     default value, and no value is inferred from -1 or an exception alone.
//   - No exception text, URL, header or body text ever leaves this file: the codes are fixed.

enum class StopPoint { BEFORE_CONNECT, BEFORE_WRITE, BEFORE_HEAD, BETWEEN_READS }

sealed class Framing {
  class Length(val n: Long) : Framing()
  object Chunked : Framing()
  object Close : Framing()
}

enum class BodyEnd { MINUS_ONE, ERROR, CAP, STORE_FAIL }

sealed class TransportResult {
  // connect() threw (V4).
  class NotConnected(val code: String) : TransportResult()

  // After connect() returned and before a usable head (V7).
  class NoHead(val code: String) : TransportResult()

  class SelfStopped(val point: StopPoint, val status: Int?, val framing: Framing?, val bytes: Long) : TransportResult()

  // `code` is the fixed error code of an ERROR end, else null.
  class Body(val status: Int, val framing: Framing, val bytes: Long, val end: BodyEnd, val code: String? = null) : TransportResult()
}

// What the transport writes the response body into; OutboxBodySink adapts to it.
interface BodySink {
  fun write(buffer: ByteArray, off: Int, len: Int): BodyResult
  fun finish(): BodyResult
}

fun OutboxBodySink.asBodySink(): BodySink = object : BodySink {
  override fun write(buffer: ByteArray, off: Int, len: Int): BodyResult = this@asBodySink.write(buffer, off, len)
  override fun finish(): BodyResult = this@asBodySink.finish()
}

class TransportRequest(
  val url: String,
  val headers: List<Pair<String, String>>,
  val body: ByteArray,
  // A backstop only: the remaining bound plus 15 s.
  val readTimeoutMs: Int
)

interface TransportCall {
  fun run(): TransportResult
  fun abort()
}

interface SchedTransport {
  fun open(request: TransportRequest, sink: BodySink, stop: StopView): TransportCall
}

// How the body is framed, in the platform's own precedence: no-body statuses, then chunked, then a
// Content-Length, then close-delimited.
object SchedFraming {
  fun of(status: Int, transferEncoding: String?, contentLength: String?): Framing {
    if (status in 100..199 || status == 204 || status == 304) return Framing.Length(0)
    if (transferEncoding != null && transferEncoding.split(',').any { it.trim().equals("chunked", ignoreCase = true) }) {
      return Framing.Chunked
    }
    val length = contentLength?.trim()?.takeIf { it.isNotEmpty() && it.all { c -> c in '0'..'9' } }?.toLongOrNull()
    return if (length != null) Framing.Length(length) else Framing.Close
  }
}

// The fixed error code of a transport exception.
fun transportCode(e: Throwable): String = when (e) {
  is UnknownHostException -> "dns"
  is ConnectException, is NoRouteToHostException -> "connect"
  is SocketTimeoutException -> "timeout"
  is SSLException -> "tls"
  else -> "io"
}

const val SCHED_CONNECT_TIMEOUT_MS = 30_000

// `opener` maps the request URL to a connection; production uses the URL's own handler. A test supplies
// its own to reach a loopback server, so the https check stays in the sender with no switch of its own.
class UrlConnectionTransport(
  private val opener: (String) -> HttpURLConnection = { url -> URL(url).openConnection() as HttpURLConnection }
) : SchedTransport {
  override fun open(request: TransportRequest, sink: BodySink, stop: StopView): TransportCall =
    UrlConnectionCall(opener, request, sink, stop)
}

private class UrlConnectionCall(
  private val opener: (String) -> HttpURLConnection,
  private val request: TransportRequest,
  private val sink: BodySink,
  private val stop: StopView
) : TransportCall {
  private val connection = AtomicReference<HttpURLConnection?>(null)

  override fun abort() {
    connection.get()?.disconnect()
  }

  override fun run(): TransportResult {
    return try {
      exchange()
    } catch (e: Throwable) {
      TransportResult.NoHead("io")
    } finally {
      try {
        connection.get()?.disconnect()
      } catch (e: Throwable) {
        // Closing a connection that is already gone changes nothing.
      }
    }
  }

  private fun exchange(): TransportResult {
    if (stop.isSet) return TransportResult.SelfStopped(StopPoint.BEFORE_CONNECT, null, null, 0)
    val conn = try {
      opener(request.url)
    } catch (e: Throwable) {
      return TransportResult.NotConnected(transportCode(e))
    }
    connection.set(conn)
    try {
      conn.requestMethod = "POST"
      conn.instanceFollowRedirects = false
      conn.doOutput = true
      conn.useCaches = false
      conn.setFixedLengthStreamingMode(request.body.size.toLong())
      conn.connectTimeout = SCHED_CONNECT_TIMEOUT_MS
      conn.readTimeout = request.readTimeoutMs
      for ((name, value) in request.headers) conn.setRequestProperty(name, value)
      conn.setRequestProperty("Connection", "close")
      conn.setRequestProperty("Accept-Encoding", "identity")
      conn.connect()
    } catch (e: Throwable) {
      return TransportResult.NotConnected(transportCode(e))
    }
    if (stop.isSet) return TransportResult.SelfStopped(StopPoint.BEFORE_WRITE, null, null, 0)
    try {
      conn.outputStream.use { it.write(request.body) }
    } catch (e: Throwable) {
      return TransportResult.NoHead(transportCode(e))
    }
    if (stop.isSet) return TransportResult.SelfStopped(StopPoint.BEFORE_HEAD, null, null, 0)
    val status = try {
      conn.responseCode
    } catch (e: Throwable) {
      return TransportResult.NoHead(transportCode(e))
    }
    if (status !in 100..599) return TransportResult.NoHead("protocol")
    val framing = try {
      SchedFraming.of(status, conn.getHeaderField("Transfer-Encoding"), conn.getHeaderField("Content-Length"))
    } catch (e: Throwable) {
      return TransportResult.NoHead(transportCode(e))
    }
    return readBody(conn, status, framing)
  }

  private fun readBody(conn: HttpURLConnection, status: Int, framing: Framing): TransportResult {
    val stream: InputStream? = try {
      if (status >= 400) conn.errorStream else conn.inputStream
    } catch (e: Throwable) {
      return TransportResult.Body(status, framing, 0, BodyEnd.ERROR, transportCode(e))
    }
    var bytes = 0L
    if (stream == null) {
      // No stream is an empty body: there is no platform read, so the end is built here.
      if (stop.isSet) return TransportResult.SelfStopped(StopPoint.BETWEEN_READS, status, framing, 0)
      return minusOne(status, framing, 0)
    }
    val buffer = ByteArray(8192)
    while (true) {
      if (stop.isSet) return TransportResult.SelfStopped(StopPoint.BETWEEN_READS, status, framing, bytes)
      val n = try {
        stream.read(buffer)
      } catch (e: Throwable) {
        return TransportResult.Body(status, framing, bytes, BodyEnd.ERROR, transportCode(e))
      }
      if (n < 0) return minusOne(status, framing, bytes)
      when (sink.write(buffer, 0, n)) {
        BodyResult.OK -> bytes += n
        BodyResult.CAP -> return TransportResult.Body(status, framing, bytes, BodyEnd.CAP)
        BodyResult.STORE_FAIL -> return TransportResult.Body(status, framing, bytes, BodyEnd.STORE_FAIL)
      }
    }
  }

  // The body is finalised before the end is built, so a finalise failure is a stored-body failure.
  private fun minusOne(status: Int, framing: Framing, bytes: Long): TransportResult = when (sink.finish()) {
    BodyResult.OK -> TransportResult.Body(status, framing, bytes, BodyEnd.MINUS_ONE)
    BodyResult.CAP -> TransportResult.Body(status, framing, bytes, BodyEnd.CAP)
    BodyResult.STORE_FAIL -> TransportResult.Body(status, framing, bytes, BodyEnd.STORE_FAIL)
  }
}
