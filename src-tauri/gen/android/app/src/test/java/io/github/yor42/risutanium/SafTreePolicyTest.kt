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
    assertTrue(rows.size >= 10)
    for (kind in listOf("refused", "is-directory", "uncertain")) assertTrue(kind, rows.any { it.second == kind })
    return rows
  }

  // The shared table saf-tree-v1/names.txt: raw name, then the nameEnc Rust sends for it.
  private fun nameRows(): List<Pair<String, String>> {
    val stream = javaClass.classLoader!!.getResourceAsStream("saf-tree-v1/names.txt")!!
    val rows = stream.bufferedReader(Charsets.UTF_8).use { it.readLines() }
      .map { it.trimEnd('\r') }
      .filter { it.isNotEmpty() && !it.startsWith("#") }
      .map {
        val columns = it.split('\t')
        assertEquals(it, 2, columns.size)
        columns[0] to columns[1]
      }
    assertTrue(rows.size >= 9)
    return rows
  }

  private fun thrownBy(block: () -> Unit): Throwable? = try {
    block()
    null
  } catch (error: Throwable) {
    error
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

  @Test
  fun writeModesExcludeReadAndPlainW() {
    for (mode in listOf("wt", "wa", "rw")) assertTrue(mode, SafTreePolicy.isWriteMode(mode))
    for (mode in listOf("r", "w", "", "rwt", null)) assertFalse(mode ?: "null", SafTreePolicy.isWriteMode(mode))
  }

  @Test
  fun deleteCheckedRefusesDirectoriesWithoutDeleting() {
    var deletes = 0
    val directory = thrownBy { SafTreePolicy.deleteChecked({ "vnd.android.document/directory" }, { deletes += 1; true }) }
    assertEquals("is-directory", SafTreePolicy.kindFor(directory!!))
    assertEquals(0, deletes)

    val absent = thrownBy { SafTreePolicy.deleteChecked({ null }, { deletes += 1; true }) }
    assertEquals("not-found", SafTreePolicy.kindFor(absent!!))
    assertEquals(0, deletes)

    assertNull(thrownBy { SafTreePolicy.deleteChecked({ "text/plain" }, { deletes += 1; true }) })
    assertEquals(1, deletes)

    // A provider that says it did not delete has not said that nothing changed.
    val refusedByProvider = thrownBy { SafTreePolicy.deleteChecked({ "text/plain" }, { deletes += 1; false }) }
    assertEquals("uncertain", SafTreePolicy.kindFor(refusedByProvider!!))
    assertEquals(2, deletes)

    val denied = thrownBy { SafTreePolicy.deleteChecked({ "text/plain" }, { throw SecurityException("no grant") }) }
    assertEquals("security", SafTreePolicy.kindFor(denied!!))
  }

  @Test
  fun changedReplyNeverThrows() {
    assertEquals("{\"id\":\"primary:Docs/a.txt\"}", SafTreePolicy.changedReply { "primary:Docs/a.txt" })
    assertEquals("{\"id\":\"primary:caf\\\\u00e9\"}", SafTreePolicy.changedReply { "primary:café" })
    assertEquals("{\"id\":\"q\\\"\\\\u005c\"}", SafTreePolicy.changedReply { "q\"\\" })
    val marker = "{\"unrepresentable\":true}"
    assertEquals(marker, SafTreePolicy.changedReply { "lone\uD800surrogate" })
    assertEquals(marker, SafTreePolicy.changedReply { null })
    assertEquals(marker, SafTreePolicy.changedReply { throw IllegalArgumentException("bad uri") })
    assertEquals(marker, SafTreePolicy.changedReply { throw StackOverflowError() })
    assertEquals(marker, SafTreePolicy.changedReply { "a".repeat(SafTreePolicy.MAX_FIELD_CHARS + 1) })
    val reply = SafTreePolicy.changedReply { "primary:日本😀" }
    assertTrue(reply, reply.all { it.code in 0x20..0x7E })
  }

  @Test
  fun decodeNameInvertsEncode() {
    for ((raw, encoded) in nameRows()) assertEquals(encoded, raw, SafTreePolicy.decodeName(encoded))
    assertEquals("a+b", SafTreePolicy.decodeName("a+b"))
    assertEquals("a b", SafTreePolicy.decodeName("a%20b"))
    for (bad in listOf("%G1", "%2", "abc%", "a%zzb", "%C3", "%FF%FE", "%C0%80", "%ED%A0%80", "é", "a b", "a\u0000b", "")) {
      val error = thrownBy { SafTreePolicy.decodeName(bad) }
      assertTrue(bad, error is IllegalArgumentException)
      val refused = thrownBy { SafTreePolicy.refuseName(bad) }
      assertEquals(bad, "refused", SafTreePolicy.kindFor(refused!!))
    }
    assertEquals("plain.dat", SafTreePolicy.refuseName("plain.dat"))
  }

  @Test
  fun flagSupportsMoveIsTheAndroidConstant() {
    assertEquals(256, SafTreePolicy.FLAG_SUPPORTS_MOVE)
    assertEquals(android.provider.DocumentsContract.Document.FLAG_SUPPORTS_MOVE, SafTreePolicy.FLAG_SUPPORTS_MOVE)
  }

  @Test
  fun pickerOpensInInternalStorage() {
    // The app accepts Internal storage only; a picker that opens on the Downloads root hands back a
    // Downloads-provider tree the app refuses.
    assertEquals("android.provider.extra.INITIAL_URI", SafTreePolicy.EXTRA_INITIAL_URI)
    assertEquals(android.provider.DocumentsContract.EXTRA_INITIAL_URI, SafTreePolicy.EXTRA_INITIAL_URI)
    assertEquals("content://com.android.externalstorage.documents/document/primary%3A", SafTreePolicy.INTERNAL_STORAGE_ROOT_URI)
  }

  @Test
  fun initialUriKeepsOnlyAnInternalStorageDocumentUri() {
    val root = SafTreePolicy.INTERNAL_STORAGE_ROOT_URI
    val fixture = "content://com.android.externalstorage.documents/document/primary%3ARisuSafSelftest"
    assertEquals(root, SafTreePolicy.initialUriFor(null))
    assertEquals(root, SafTreePolicy.initialUriFor(""))
    assertEquals(fixture, SafTreePolicy.initialUriFor(fixture))
    assertEquals(root, SafTreePolicy.initialUriFor("content://com.android.providers.downloads.documents/tree/downloads"))
    assertEquals(root, SafTreePolicy.initialUriFor(fixture + " x"))
    assertEquals(root, SafTreePolicy.initialUriFor(fixture + "#frag"))
    assertEquals(root, SafTreePolicy.initialUriFor(fixture + "?q=1"))
    assertEquals(root, SafTreePolicy.initialUriFor(fixture + "\u00e9"))
    assertEquals(root, SafTreePolicy.initialUriFor(root + "a".repeat(600)))
    assertEquals(root, SafTreePolicy.initialUriFor(root + "a".repeat(512 - root.length + 1)))
    assertEquals(root + "a".repeat(512 - root.length), SafTreePolicy.initialUriFor(root + "a".repeat(512 - root.length)))
  }
  @Test
  fun afterCallTagsEveryPostCallFailureUncertain() {
    val failures = listOf<Throwable>(
      java.io.IOException("io"),
      IllegalStateException("state"),
      IllegalArgumentException("arg"),
      java.io.FileNotFoundException("gone"),
      RuntimeException("runtime"),
      OutOfMemoryError(),
      StackOverflowError()
    )
    for (failure in failures) {
      val error = thrownBy { SafTreePolicy.afterCall<String> { throw failure } }
      assertTrue(failure.javaClass.name, error is Uncertain)
      assertEquals(failure.javaClass.name, "uncertain", SafTreePolicy.kindFor(error!!))
      assertEquals(failure, error.cause)
    }
    val denied = SecurityException("no grant")
    val security = thrownBy { SafTreePolicy.afterCall<String> { throw denied } }
    assertTrue(security === denied)
    assertEquals("security", SafTreePolicy.kindFor(security!!))
    assertEquals("uncertain", SafTreePolicy.kindFor(thrownBy { SafTreePolicy.afterCall<String> { null } }!!))
    assertEquals("value", SafTreePolicy.afterCall { "value" })
    assertEquals("refused", SafTreePolicy.kindFor(thrownBy { SafTreePolicy.refuseUnless(false) }!!))
    assertNull(thrownBy { SafTreePolicy.refuseUnless(true) })
  }

  @Test
  fun createDirAsksForTheDirectoryMimeAndReplyIsTheProvidersId() {
    val parent = "content://com.android.externalstorage.documents/tree/primary%3ANotes/document/primary%3ANotes"
    val seen = mutableListOf<Pair<String, String>>()
    val reply = SafTreePolicy.createDirReply(parent, "new%20dir", { name, mime ->
      seen.add(name to mime)
      "created"
    }, { "primary:Notes/new dir" })
    assertEquals(listOf("new dir" to "vnd.android.document/directory"), seen)
    assertEquals("{\"id\":\"primary:Notes/new dir\"}", reply)
  }

  @Test
  fun createDirRefusesBeforeTheProviderCall() {
    val parent = "content://com.android.externalstorage.documents/tree/primary%3ANotes/document/primary%3ANotes"
    var called = false
    val create = { _: String, _: String -> called = true; "created" }
    for (badName in listOf("%G1", "", "a b", "é")) {
      val error = thrownBy { SafTreePolicy.createDirReply(parent, badName, create, { "id" }) }
      assertEquals(badName, "refused", SafTreePolicy.kindFor(error!!))
    }
    val badParent = thrownBy { SafTreePolicy.createDirReply("not a uri", "x", create, { "id" }) }
    assertEquals("refused", SafTreePolicy.kindFor(badParent!!))
    assertFalse("no provider call was made", called)
  }

  @Test
  fun createDirAfterTheCallIsUncertainAndTheReplyNeverThrows() {
    val parent = "content://com.android.externalstorage.documents/tree/primary%3ANotes/document/primary%3ANotes"
    val thrown = thrownBy { SafTreePolicy.createDirReply<String>(parent, "x", { _, _ -> throw IllegalStateException("Failed to create") }, { "id" }) }
    assertEquals("uncertain", SafTreePolicy.kindFor(thrown!!))
    val nullResult = thrownBy { SafTreePolicy.createDirReply<String>(parent, "x", { _, _ -> null }, { "id" }) }
    assertEquals("uncertain", SafTreePolicy.kindFor(nullResult!!))
    val denied = thrownBy { SafTreePolicy.createDirReply<String>(parent, "x", { _, _ -> throw SecurityException("no grant") }, { "id" }) }
    assertEquals("security", SafTreePolicy.kindFor(denied!!))
    // An id that cannot be read after the call is the unrepresentable marker, not a thrown error.
    assertEquals("{\"unrepresentable\":true}", SafTreePolicy.createDirReply(parent, "x", { _, _ -> "made" }, { throw IllegalArgumentException("bad") }))
  }

  @Test
  fun mutatingRejectionsSettleOnceWithTheirKinds() {
    val cases = listOf<Pair<Throwable, String>>(Refused() to "refused", IsDirectory() to "is-directory", Uncertain(null) to "uncertain")
    for ((error, kind) in cases) {
      val log = Log()
      SafTreePolicy.complete({ throw error }, log.settler)
      assertEquals(listOf("reject:$kind"), log.events)
    }
  }

  // A root query with a stand-in client: the outcome as a kind or the row, and how often it was closed.
  private fun rootOutcome(client: Any?, ask: () -> String?): Pair<String, Int> {
    var closed = 0
    var reply = ""
    val error = thrownBy { reply = SafTreePolicy.rootReply({ client }, { ask() }, { closed += 1 }) }
    return (if (error == null) reply else SafTreePolicy.kindFor(error)) to closed
  }

  @Test
  fun rootNullAnswerOfTheProviderIsNotFound() {
    assertEquals("not-found" to 1, rootOutcome("client") { null })
  }

  @Test
  fun rootWithoutAProviderClientIsIo() {
    var asked = false
    assertEquals("io" to 0, rootOutcome(null) { asked = true; null })
    assertFalse("nothing was asked", asked)
  }

  @Test
  fun rootFailuresKeepTheirKindAndTheClientIsClosed() {
    assertEquals("io" to 1, rootOutcome("client") { throw Exception("the provider died") })
    assertEquals("security" to 1, rootOutcome("client") { throw SecurityException("no grant") })
    assertEquals("not-found" to 1, rootOutcome("client") { throw java.io.FileNotFoundException("no row") })
  }

  @Test
  fun rootRowIsReturnedAndTheClientIsClosed() {
    assertEquals("{\"id\":\"primary:Notes\"}" to 1, rootOutcome("client") { "{\"id\":\"primary:Notes\"}" })
  }
}
