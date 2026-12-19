package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// The outbox ticket and end codec: serde_json compatible output and a reader at least as strict as serde.
class ReplyJsonTest {
  private val key = "00000000-0000-4000-8000-000000000722"

  private fun ticket(blob: String = "{}") =
    ReplyTicket(REPLY_TICKET_FORMAT, 1, key, 1_700_000_000_000L, "0123456789abcdef0123456789abcdef", 1, blob)

  private fun text(bytes: ByteArray) = String(bytes, Charsets.UTF_8)

  private val goodTicket =
    "{\"format\":\"risu-native-reply-ticket\",\"v\":1,\"key\":\"$key\",\"createdMs\":5,\"process\":\"p\",\"pageVersion\":1,\"blob\":\"{}\"}"
  private val goodEnd =
    "{\"format\":\"risu-native-reply-end\",\"v\":1,\"outcome\":\"failed\",\"status\":null,\"bodyBytes\":null," +
      "\"visibility\":\"hidden\",\"detail\":null,\"error\":null,\"endedMs\":9}"

  // MK-1: every escape class, in the serde_json compact form.
  @Test
  fun theWriterEscapesLikeSerdeJson() {
    val blob = "q\" b\\ s/ \b\u000c\n\r\t \u0000\u0001\u001f \u007f \u2028\u2029 \uD55C \uD83D\uDE42"
    val out = text(ReplyJson.writeTicket(ticket(blob)))
    assertEquals(
      "{\"format\":\"risu-native-reply-ticket\",\"v\":1,\"key\":\"$key\",\"createdMs\":1700000000000," +
        "\"process\":\"0123456789abcdef0123456789abcdef\",\"pageVersion\":1," +
        "\"blob\":\"q\\\" b\\\\ s/ \\b\\f\\n\\r\\t \\u0000\\u0001\\u001f \u007f \u2028\u2029 \uD55C \uD83D\uDE42\"}",
      out
    )
    assertEquals(blob, ReplyJson.readTicket(out.toByteArray(Charsets.UTF_8))!!.blob)
  }

  // R5-E6: a lone surrogate is written as U+FFFD; a valid pair is kept.
  @Test
  fun aLoneSurrogateIsWrittenAsTheReplacementCharacter() {
    val out = text(ReplyJson.writeTicket(ticket("a\uD800b\uDC00c\uD83D\uDE42d\uD83D")))
    assertTrue(out.contains("\"blob\":\"a\uFFFDb\uFFFDc\uD83D\uDE42d\uFFFD\""))
    assertNotNull(ReplyJson.readTicket(out.toByteArray(Charsets.UTF_8)))
  }

  @Test
  fun theEndWriterKeepsMemberOrderNullsAndOmitsAnnounced() {
    val done = ReplyEndFile(REPLY_END_FORMAT, 1, "done", 200, 55, "visible", null, null, 7, false)
    assertEquals(
      "{\"format\":\"risu-native-reply-end\",\"v\":1,\"outcome\":\"done\",\"status\":200,\"bodyBytes\":55," +
        "\"visibility\":\"visible\",\"detail\":null,\"error\":null,\"endedMs\":7}",
      text(ReplyJson.writeEnd(done))
    )
    val announced = ReplyEndFile(REPLY_END_FORMAT, 1, "failed", null, null, "unknown", "transport", "dns", 8, true)
    assertTrue(text(ReplyJson.writeEnd(announced)).endsWith(",\"endedMs\":8,\"announced\":true}"))
    val round = ReplyJson.readEnd(ReplyJson.writeEnd(announced))!!
    assertTrue(round.announced)
    assertEquals("transport", round.detail)
    assertNull(round.status)
  }

  @Test
  fun aGoodTicketAndEndReadWithUnknownMembersIgnored() {
    val t = ReplyJson.readTicket(goodTicket.replace("\"v\":1,", "\"v\":1,\"extra\":{\"a\":[1,\"x\"]},").toByteArray())!!
    assertEquals(5L, t.createdMs)
    assertEquals("p", t.process)
    val e = ReplyJson.readEnd(goodEnd.replace("\"v\":1,", "\"v\":1,\"more\":true,").toByteArray())!!
    assertEquals("failed", e.outcome)
    assertFalse(e.announced)
    assertEquals(9L, e.endedMs)
  }

  private fun unreadableTicket(vararg texts: String) {
    for (t in texts) assertNull(t, ReplyJson.readTicket(t.toByteArray(Charsets.UTF_8)))
  }

  private fun unreadableEnd(vararg texts: String) {
    for (t in texts) assertNull(t, ReplyJson.readEnd(t.toByteArray(Charsets.UTF_8)))
  }

  // MK-2: duplicates, trailing bytes, a lone surrogate anywhere, missing or mistyped members.
  @Test
  fun theTicketReaderRejectsWhatSerdeRejects() {
    unreadableTicket(
      "",
      "[]",
      "{",
      goodTicket + " x",
      goodTicket + goodTicket,
      goodTicket.replace("\"v\":1,", "\"v\":1,\"v\":1,"),
      goodTicket.replace("\"blob\":\"{}\"", "\"blob\":\"\\ud800\""),
      goodTicket.replace("\"v\":1,", "\"v\":1,\"x\":\"\\udc00\","),
      goodTicket.replace("\"v\":1,", "\"v\":1,\"\\ud800\":1,"),
      goodTicket.replace("\"key\":\"$key\",", ""),
      goodTicket.replace("\"blob\":\"{}\"", "\"blob\":null"),
      goodTicket.replace("\"pageVersion\":1", "\"pageVersion\":\"1\""),
      goodTicket.replace("\"createdMs\":5", "\"createdMs\":-5"),
      goodTicket.replace("\"createdMs\":5", "\"createdMs\":5.0"),
      goodTicket.replace("\"createdMs\":5", "\"createdMs\":5e0"),
      goodTicket.replace("\"createdMs\":5", "\"createdMs\":05"),
      goodTicket.replace("\"pageVersion\":1", "\"pageVersion\":4294967296")
    )
    assertNull(ReplyJson.readTicket(byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()) + goodTicket.toByteArray()))
    assertNull(ReplyJson.readTicket("{\"format\":\"\u00ff".toByteArray(Charsets.ISO_8859_1)))
    assertNotNull(ReplyJson.readTicket((goodTicket + " \n").toByteArray()))
    assertNotNull(ReplyJson.readTicket(goodTicket.replace("\"blob\":\"{}\"", "\"blob\":\"\\ud83d\\ude42\"").toByteArray()))
    assertNotNull(ReplyJson.readTicket(goodTicket.replace("\"pageVersion\":1", "\"pageVersion\":4294967295").toByteArray()))
  }

  // MK-34: an integer with a fraction or exponent, negative, or outside its Rust type is unreadable.
  @Test
  fun theEndReaderRejectsWhatSerdeRejectsAndMoreThanItAllows() {
    unreadableEnd(
      goodEnd.replace("\"status\":null", "\"status\":1e2"),
      goodEnd.replace("\"status\":null", "\"status\":200.0"),
      goodEnd.replace("\"status\":null", "\"status\":-1"),
      goodEnd.replace("\"status\":null", "\"status\":65536"),
      goodEnd.replace("\"status\":null", "\"status\":\"200\""),
      goodEnd.replace("\"bodyBytes\":null", "\"bodyBytes\":2.5"),
      goodEnd.replace("\"bodyBytes\":null", "\"bodyBytes\":-1"),
      goodEnd.replace("\"outcome\":\"failed\"", "\"outcome\":\"paused\""),
      goodEnd.replace("\"detail\":null", "\"detail\":\"weird\""),
      goodEnd.replace("\"detail\":null", "\"detail\":5"),
      goodEnd.replace("\"visibility\":\"hidden\"", "\"visibility\":\"weird\""),
      goodEnd.replace("\"error\":null", "\"error\":5"),
      goodEnd.replace("\"endedMs\":9", "\"endedMs\":null"),
      goodEnd.replace("\"status\":null,", ""),
      goodEnd.replace("\"error\":null,", ""),
      goodEnd.replace("\"v\":1,", "\"v\":1.0,"),
      goodEnd.replace("\"v\":1,", "\"v\":1,\"announced\":\"yes\","),
      goodEnd.replace("\"v\":1,", "\"v\":1,\"announced\":null,")
    )
    assertNotNull(ReplyJson.readEnd(goodEnd.replace("\"status\":null", "\"status\":65535").toByteArray()))
    assertTrue(ReplyJson.readEnd(goodEnd.replace("\"v\":1,", "\"v\":1,\"announced\":true,").toByteArray())!!.announced)
    // The reader returns format and v as read; an unknown one is the classifier's decision.
    assertEquals(2L, ReplyJson.readEnd(goodEnd.replace("\"v\":1,", "\"v\":2,").toByteArray())!!.v)
  }
}
