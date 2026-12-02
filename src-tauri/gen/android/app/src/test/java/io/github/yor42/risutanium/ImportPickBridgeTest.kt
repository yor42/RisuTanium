package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// The legacy object must answer the same links as the channel reply, as JSON text the page parses.
class ImportPickBridgeTest {
  private val capture = ImportPickCapture { 100_000L }
  private val bridge = ImportPickBridge(capture)
  private val token = "0123456789abcdef0123456789abcdef"
  private val other = "fedcba9876543210fedcba9876543210"
  private val get = "android.intent.action.GET_CONTENT"
  private val uris = listOf("content://com.example.docs/document/1", "content://com.example.docs/a\"b\\c")

  private fun picked(data: String?, clip: List<String>) {
    assertTrue(bridge.arm(token))
    capture.onLaunch(get, 5)
    capture.onResult(5, -1, data, clip)
  }

  @Test
  fun takeAllAnswersTheChannelArrayAsTextOnce() {
    picked(null, uris)
    assertEquals("[]", bridge.takeAll(other))
    val text = bridge.takeAll(token)
    assertEquals("[\"content://com.example.docs/document/1\",\"content://com.example.docs/a\\\"b\\\\c\"]", text)
    assertEquals("{\"id\":4,\"method\":\"importPick.takeAll\",\"uris\":$text}", encodeImportPickAllReply(4, uris))
    assertEquals("[]", bridge.takeAll(token))
  }

  @Test
  fun takeAnswersTheDataLinkOrAnEmptyString() {
    picked(uris[0], emptyList())
    assertEquals(uris[0], bridge.take(token))
    assertEquals("", bridge.take(token))
    picked(null, uris)
    assertEquals("", bridge.take(token))
    assertEquals("[]", bridge.takeAll(token))
  }
}
