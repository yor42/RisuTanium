package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SafTreePolicyTest {
  // The shared table saf-tree-v1/errors.txt: Throwable class, kind string, Rust kind. Rust pins the
  // kind strings from its side, so a kind renamed on one side only fails a test on the other.
  private fun errorRows(): List<Pair<Throwable, String>> {
    val stream = javaClass.classLoader!!.getResourceAsStream("saf-tree-v1/errors.txt")!!
    val rows = stream.bufferedReader(Charsets.UTF_8).use { it.readLines() }
      .map { it.trimEnd('\r') }
      .filter { it.isNotEmpty() && !it.startsWith("#") }
      .map {
        val columns = it.split('\t')
        assertEquals(it, 3, columns.size)
        (Class.forName(columns[0]).getDeclaredConstructor().newInstance() as Throwable) to columns[1]
      }
    assertTrue(rows.size >= 7)
    return rows
  }

  @Test
  fun exceptionsMapToKinds() {
    for ((error, kind) in errorRows()) assertEquals(error.javaClass.name, kind, SafTreePolicy.kindFor(error))
  }

  @Test
  fun directoryMimeIsExactlyTheProviderConstant() {
    assertTrue(SafTreePolicy.isDirectoryMime("vnd.android.document/directory"))
    assertFalse(SafTreePolicy.isDirectoryMime("text/plain"))
    assertFalse(SafTreePolicy.isDirectoryMime("vnd.android.document/directory "))
    assertFalse(SafTreePolicy.isDirectoryMime(""))
    assertFalse(SafTreePolicy.isDirectoryMime(null))
  }

  @Test
  fun openModesAreAnAllowlistThatNeverHasPlainW() {
    for (mode in listOf("r", "wt", "wa", "rw")) assertTrue(mode, SafTreePolicy.isAllowedMode(mode))
    for (mode in listOf("w", "rwt", "R", "", " r", "ra", "rwa")) assertFalse(mode, SafTreePolicy.isAllowedMode(mode))
    assertFalse(SafTreePolicy.isAllowedMode(null))
  }

  @Test
  fun uriShapesAcceptFinishedStringsOnly() {
    val tree = "content://com.android.externalstorage.documents/tree/primary%3ADocs"
    val doc = "$tree/document/primary%3ADocs%2Fa.txt"
    assertTrue(SafTreePolicy.isTreeUriShape(tree))
    assertFalse(SafTreePolicy.isTreeUriShape(doc))
    assertTrue(SafTreePolicy.isDocumentUriShape(doc))
    assertFalse(SafTreePolicy.isDocumentUriShape(tree))
    for (bad in listOf(
      null,
      "",
      "file:///sdcard/Documents",
      "content://",
      "content:///tree/x",
      "content://a/tree/",
      "content://a/tree/x/y",
      "content://a/tree/x?y",
      "content://a/tree/x#y",
      "content://a/tree/x y",
      "content://a/tree/é",
      "content://a/tree/x\n",
      "content://a/tree/x/document/",
      "content://a/tree/x/document/y/z",
      "content://a/tree/x/document/y?z=1"
    )) {
      assertFalse(bad ?: "null", SafTreePolicy.isTreeUriShape(bad) || SafTreePolicy.isDocumentUriShape(bad))
    }
    assertFalse(SafTreePolicy.isTreeUriShape("content://a/tree/" + "x".repeat(20000)))
  }

  @Test
  fun asciiNamesCrossAsEscapedUnits() {
    assertEquals("plain name.txt", SafTreePolicy.asciiEscape("plain name.txt"))
    assertEquals("", SafTreePolicy.asciiEscape(""))
    assertEquals("a\\u005cb", SafTreePolicy.asciiEscape("a\\b"))
    assertEquals("caf\\u00e9", SafTreePolicy.asciiEscape("café"))
    assertEquals("\\u2028\\u2029\\u000a\\u0000", SafTreePolicy.asciiEscape("  \n\u0000"))
    assertEquals("\\uac00", SafTreePolicy.asciiEscape("가"))
  }

  @Test
  fun emojiCrossesAsItsSurrogatePair() {
    assertEquals("x\\ud83d\\ude00y", SafTreePolicy.asciiEscape("x😀y"))
  }

  @Test
  fun everyEscapedReplyIsPlainAscii() {
    val text = "mix   😀 é \\ \u007f \u0080"
    val out = SafTreePolicy.asciiEscape(text)!!
    assertTrue(out, out.all { it.code in 0x20..0x7E })
  }

  @Test
  fun unpairedSurrogatesHaveNoForm() {
    assertNull(SafTreePolicy.asciiEscape("a\uD800b"))
    assertNull(SafTreePolicy.asciiEscape("a\uDC00b"))
    assertNull(SafTreePolicy.asciiEscape("end\uD83D"))
    assertNull(SafTreePolicy.asciiEscape("\uDE00\uD83D"))
  }

  @Test
  fun overlongFieldHasNoForm() {
    assertEquals(SafTreePolicy.MAX_FIELD_CHARS, SafTreePolicy.asciiEscape("a".repeat(SafTreePolicy.MAX_FIELD_CHARS))!!.length)
    assertNull(SafTreePolicy.asciiEscape("a".repeat(SafTreePolicy.MAX_FIELD_CHARS + 1)))
  }

  @Test
  fun pickOutcomeHasNoSideEffectAndNamesEveryResult() {
    assertTrue(SafTreePolicy.pickOutcome(0, null, 0) is SafTreePolicy.PickOutcome.Cancelled)
    assertTrue(SafTreePolicy.pickOutcome(0, "content://a/tree/x", 3) is SafTreePolicy.PickOutcome.Cancelled)
    val picked = SafTreePolicy.pickOutcome(-1, "content://a/tree/x", 67) as SafTreePolicy.PickOutcome.Picked
    assertEquals("content://a/tree/x", picked.uri)
    assertEquals(67, picked.flags)
    assertEquals("io", (SafTreePolicy.pickOutcome(-1, null, 0) as SafTreePolicy.PickOutcome.Failed).kind)
    assertEquals("io", (SafTreePolicy.pickOutcome(7, "content://a/tree/x", 0) as SafTreePolicy.PickOutcome.Failed).kind)
  }

  private class Log {
    val events = mutableListOf<String>()
    val settler = Settler({ events.add("resolve:$it") }, { events.add("reject:$it") })
  }

  @Test
  fun aTaskThatReturnsResolvesOnce() {
    val log = Log()
    SafTreePolicy.complete({ "{}" }, log.settler)
    assertEquals(listOf("resolve:{}"), log.events)
    assertFalse(log.settler.reject("io"))
    assertFalse(log.settler.resolve("{}"))
    assertEquals(1, log.events.size)
  }

  @Test
  fun everyThrowableRejectsOnceWithItsKind() {
    val cases = errorRows() + listOf<Pair<Throwable, String>>(StackOverflowError() to "io")
    for ((error, kind) in cases) {
      val log = Log()
      SafTreePolicy.complete({ throw error }, log.settler)
      assertEquals(listOf("reject:$kind"), log.events)
    }
  }

  @Test
  fun aDeliveryThatThrowsIsNeverFollowedByTheOtherOutcome() {
    val events = mutableListOf<String>()
    val settler = Settler({ events.add("resolve"); throw IllegalStateException("send failed") }, { events.add("reject") })
    var lost: String? = null
    SafTreePolicy.complete({ "{\"fd\":5}" }, settler) { lost = it }
    assertEquals(listOf("resolve"), events)
    assertEquals("{\"fd\":5}", lost)
    assertFalse(settler.reject("io"))
    assertEquals(listOf("resolve"), events)
  }

  @Test
  fun aDeliveredReplyIsNotReportedLost() {
    val log = Log()
    var lost = false
    SafTreePolicy.complete({ "{}" }, log.settler) { lost = true }
    assertFalse(lost)
  }
}
