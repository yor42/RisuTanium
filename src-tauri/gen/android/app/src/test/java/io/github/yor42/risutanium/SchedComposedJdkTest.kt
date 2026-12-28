package io.github.yor42.risutanium

import java.util.concurrent.CopyOnWriteArrayList
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// K-T34: composed J runs. The real UrlConnectionTransport, sender, SchedOutbox and SchedClaims, with a fake
// vault and notifier and a loopback server that answers `Connection: close`. The sender holds an https URL;
// the transport's opener maps it to the plain loopback socket, so the sender has no scheme switch.
// A compat guard: it passes with and without a single rule, and checks the composition.
class SchedComposedJdkTest {
  private lateinit var k: SenderKit
  private val servers = ArrayList<LoopServer>()

  @Before
  fun setUp() {
    k = SenderKit()
  }

  @After
  fun tearDown() {
    for (s in servers) s.close()
    val deadline = System.nanoTime() + 3_000_000_000L
    while (liveWatchdogs().isNotEmpty() && System.nanoTime() < deadline) Thread.sleep(5)
    val alive = liveWatchdogs()
    k.close()
    assertTrue("a watchdog thread outlived its send: $alive", alive.isEmpty())
  }

  private fun serve(handler: (java.net.Socket, Int) -> Unit): Pair<LoopServer, CopyOnWriteArrayList<String>> {
    val heads = CopyOnWriteArrayList<String>()
    val count = java.util.concurrent.atomic.AtomicInteger()
    val server = LoopServer { s ->
      val n = count.incrementAndGet()
      heads.add(LoopServer.readRequest(s))
      handler(s, n)
    }
    servers.add(server)
    return server to heads
  }

  private fun senderOver(server: LoopServer): SchedSender = SchedSender(
    k.sched.state, k.ob.outbox, { k.vault }, { k.visible }, UrlConnectionTransport(server.opener()), k.notice,
    { k.now.get() }, { ms -> k.sleeps.add(ms); k.now.addAndGet(ms) }, 10, { k.logs.add(it) }
  )

  // AS-1: a hidden 200 over a real socket: one request with the placed key, the record, one notice, done.
  @Test
  fun c1AHiddenOkIsRecordedAndNotifiedOnce() {
    val (server, heads) = serve { s, _ ->
      val out = s.getOutputStream()
      out.write(LoopServer.head("200 OK", "Content-Type: text/event-stream", "Transfer-Encoding: chunked"))
      LoopServer.chunk(out, "data: {\"t\":\"hi\"}\n\n")
      LoopServer.chunk(out, "data: [DONE]\n\n")
      out.write("0\r\n\r\n".toByteArray())
    }
    val out = senderOver(server).send(k.context())
    assertEquals(SCHED_STATE_DONE, out.state)
    assertEquals(1, server.accepts.get())
    val head = heads[0].lowercase()
    assertTrue(head.startsWith("post /v1/chat"))
    assertTrue(head.contains("authorization: bearer $SENDER_KEY".lowercase()))
    assertTrue(head.contains("connection: close"))
    assertTrue(head.contains("accept-encoding: identity"))
    assertEquals("V1", SchedVerdict.of(k.listing(1), null).row)
    val range = k.ob.outbox.readRange(k.key(1), 0, 1000) as OutboxRange.Bytes
    assertEquals("data: {\"t\":\"hi\"}\n\ndata: [DONE]\n\n", String(range.bytes, Charsets.UTF_8))
    assertEquals(listOf(Triple(k.key(1), "t", "p")), k.notice.posts.toList())
  }

  // AS-3: a 503 with an error body, then a 200: two connections, two records, attempt 2 done.
  @Test
  fun c2AFiveOhThreeThenAnOkIsTwoRecordsAndTwoConnections() {
    val (server, _) = serve { s, n ->
      if (n == 1) {
        s.getOutputStream().write(LoopServer.head("503 Service Unavailable", "Content-Length: 17") + "{\"error\":\"busy\"}\n".toByteArray())
      } else {
        s.getOutputStream().write(LoopServer.head("200 OK", "Content-Length: 2") + "ok".toByteArray())
      }
    }
    val out = senderOver(server).send(k.context())
    assertEquals(SCHED_STATE_DONE, out.state)
    assertEquals(2, server.accepts.get())
    assertEquals("V2", SchedVerdict.of(k.listing(1), null).row)
    assertEquals("V1", SchedVerdict.of(k.listing(2), null).row)
    assertEquals(SENDER_T, out.usedTokens)
    assertEquals(listOf(1L to 0L, 2L to SENDER_T), k.gates.toList())
    assertEquals(20_000L, k.sleeps.sum())
    assertEquals(1, k.notice.posts.size)
  }

  // A reply that used the provider's own web search, served in pieces that cut characters apart, is stored as it came.
  private fun recordsAsSent(name: String) {
    val body = javaClass.getResourceAsStream("/sched/search-replies/$name")!!.use { it.readBytes() }
    val piece = 7
    assertTrue("no piece of $name starts inside a character", (piece until body.size step piece).any { body[it].toInt() and 0xC0 == 0x80 })
    val (server, _) = serve { s, _ ->
      val out = s.getOutputStream()
      out.write(LoopServer.head("200 OK", "Content-Type: text/event-stream", "Transfer-Encoding: chunked"))
      for (from in body.indices step piece) {
        val length = minOf(piece, body.size - from)
        out.write((Integer.toHexString(length) + "\r\n").toByteArray(Charsets.ISO_8859_1))
        out.write(body, from, length)
        out.write("\r\n".toByteArray(Charsets.ISO_8859_1))
        out.flush()
      }
      out.write("0\r\n\r\n".toByteArray(Charsets.ISO_8859_1))
    }
    val out = senderOver(server).send(k.context())
    assertEquals(SCHED_STATE_DONE, out.state)
    assertEquals(1, server.accepts.get())
    assertEquals("V1", SchedVerdict.of(k.listing(1), null).row)
    val range = k.ob.outbox.readRange(k.key(1), 0, OUTBOX_RANGE_MAX) as OutboxRange.Bytes
    assertArrayEquals(body, range.bytes)
    assertEquals(1, k.notice.posts.size)
  }

  @Test
  fun c3AClaudeSearchReplyIsStoredAsSent() = recordsAsSent("anthropic.txt")

  @Test
  fun c4APausedClaudeSearchReplyIsStoredAsSent() = recordsAsSent("anthropic-paused.txt")

  @Test
  fun c5AResponsesSearchReplyIsStoredAsSent() = recordsAsSent("responses.txt")

  @Test
  fun c6AGeminiSearchReplyIsStoredAsSent() = recordsAsSent("gemini.txt")

  @Test
  fun c7AChatSearchReplyIsStoredAsSent() = recordsAsSent("openai-chat.txt")
}
