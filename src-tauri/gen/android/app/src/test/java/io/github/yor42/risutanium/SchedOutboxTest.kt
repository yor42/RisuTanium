package io.github.yor42.risutanium

import java.io.File
import java.io.IOException
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.StandardOpenOption
import java.util.Collections
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

const val OB_NONCE = "0123456789abcdef0123456789abcdef"
const val OB_MS = 1_700_000_000_000L

fun obKey(n: Int): String = "00000000-0000-4000-8000-" + n.toString().padStart(12, '0')

// The directory fsync of the test file system: a real fsync where the platform opens a directory.
fun testDirSync(path: String) {
  try {
    FileChannel.open(File(path).toPath(), StandardOpenOption.READ).use { it.force(true) }
  } catch (e: IOException) {
    // Windows cannot open a directory for reading; the order of calls is what the tests assert.
  }
}

// Wraps a real OutboxFs: `log` records every step in order, `fail` throws on a chosen step, `afterMkdirs`
// runs after a directory was created (a barrier for the race tests). Writer steps are named by the temp
// file, every other step by the last path segment (a rename by its target).
class FaultOutboxFs(private val inner: OutboxFs = FileOutboxFs(::testDirSync)) : OutboxFs {
  val log: MutableList<String> = Collections.synchronizedList(ArrayList())

  @Volatile
  var fail: ((op: String, name: String) -> Boolean)? = null

  @Volatile
  var afterMkdirs: ((path: String) -> Unit)? = null

  private fun name(path: String) = path.substringAfterLast('/')

  private fun step(op: String, path: String) {
    log.add("$op:${name(path)}")
    if (fail?.invoke(op, name(path)) == true) throw IOException(op)
  }

  override fun listNames(dir: String): List<String>? {
    step("listNames", dir)
    return inner.listNames(dir)
  }

  override fun listDirNames(dir: String): List<String>? {
    step("listDirNames", dir)
    return inner.listDirNames(dir)
  }

  override fun size(path: String): Long? {
    step("size", path)
    return inner.size(path)
  }

  override fun readAll(path: String, maxBytes: Int): ByteArray? {
    step("readAll", path)
    return inner.readAll(path, maxBytes)
  }

  override fun readRange(path: String, offset: Long, len: Int): ByteArray {
    step("readRange", path)
    return inner.readRange(path, offset, len)
  }

  override fun createWriter(path: String): OutboxWriter {
    step("createWriter", path)
    val real = inner.createWriter(path)
    return object : OutboxWriter {
      override fun write(bytes: ByteArray, off: Int, len: Int) {
        step("write", path)
        real.write(bytes, off, len)
      }

      override fun sync() {
        step("sync", path)
        real.sync()
      }

      override fun close() = real.close()
    }
  }

  override fun rename(from: String, to: String) {
    step("rename", to)
    inner.rename(from, to)
  }

  override fun syncDir(path: String) {
    step("syncDir", path)
    inner.syncDir(path)
  }

  override fun mkdirs(path: String) {
    step("mkdirs", path)
    inner.mkdirs(path)
    afterMkdirs?.invoke(path)
  }

  override fun removeTree(path: String) {
    step("removeTree", path)
    inner.removeTree(path)
  }

  override fun exists(path: String): Boolean = inner.exists(path)
}

// A temp directory, a fault file system and one outbox over them, with a counted temp name.
class OutboxKit(
  val nonce: String = OB_NONCE,
  val clock: () -> Long = { OB_MS },
  afterLiveCheck: (String) -> Unit = {}
) {
  val dir: File = Files.createTempDirectory("sched-outbox").toFile()
  val fs = FaultOutboxFs()
  val root: String = dir.path.replace('\\', '/') + "/sched/outbox/native-reply"
  private var tempCounter = 0

  val outbox = SchedOutbox(fs, root, nonce, clock, { synchronized(this) { "risu-write-" + (++tempCounter).toString(16).padStart(16, '0') + ".tmp" } }, afterLiveCheck)

  fun recordDir(key: String): File = File("$root/r/$key")

  fun open(key: String, blob: String = "{}"): OutboxRecord = (outbox.open(key, blob) as OutboxOpen.Opened).record

  // A finished V1 record: body written and an end of the given status.
  fun finishDone(key: String, body: ByteArray, status: Int = 200, visibility: String = "visible") {
    open(key).use { record ->
      val sink = record.openBody()
      assertEquals(BodyResult.OK, sink.write(body, 0, body.size))
      assertEquals(BodyResult.OK, sink.finish())
      assertTrue(record.writeEnd(OutboxEnd("done", status, null, null, visibility)))
    }
  }

  fun finishFailed(key: String, detail: String? = "transport", status: Int? = null, error: String? = "io") {
    open(key).use { record -> assertTrue(record.writeEnd(OutboxEnd("failed", status, detail, error, "visible"))) }
  }

  // Another process: the same files read with a different nonce.
  fun otherProcess(): SchedOutbox = SchedOutbox(FileOutboxFs(::testDirSync), root, "f".repeat(32), clock)

  fun names(key: String): List<String> = recordDir(key).list()!!.sorted()

  fun close() {
    dir.deleteRecursively()
  }
}

// K-T1, K-T2, K-T4, K-T16, K-T19, K-T20, K-T29: the outbox writer, reader, faults and consume.
class SchedOutboxTest {
  private lateinit var kit: OutboxKit

  @Before
  fun setUp() {
    kit = OutboxKit()
  }

  @After
  fun tearDown() {
    kit.close()
  }

  private fun resource(path: String): ByteArray {
    val stream = javaClass.getResourceAsStream("/sched/$path")
    assertNotNull("$path is a test resource", stream)
    return stream!!.readBytes()
  }

  private fun fixtureNames(case: String): List<String> =
    listOf("ticket.json", "body.bin", "end.json").filter { javaClass.getResource("/sched/outbox-v1/$case/$it") != null }

  // Every character class the writer escapes, plus non-ASCII text.
  private val escapesBlob =
    "{\"k\":\"a\\\\b/\u2028\u0001\t\n\r\b\u000c\u001f \uD55C\uAE00 \uD83D\uDE42\"}"
  private val plainBlob = "{\"v\":1,\"kind\":\"sched\"}"
  private val doneBody = "data: {\"t\":\"\uD55C\"}\n\ndata: [DONE]\n\n".toByteArray(Charsets.UTF_8)

  private fun produceFixtureCases() {
    kit.open(obKey(1), escapesBlob).use { record ->
      val sink = record.openBody()
      assertEquals(BodyResult.OK, sink.write(doneBody, 0, doneBody.size))
      assertEquals(BodyResult.OK, sink.finish())
      assertTrue(record.writeEnd(OutboxEnd("done", 200, null, null, "hidden")))
    }
    kit.open(obKey(2), plainBlob).use { assertTrue(it.writeEnd(OutboxEnd("failed", null, null, "io", "visible"))) }
    kit.open(obKey(3), plainBlob).use { assertTrue(it.writeEnd(OutboxEnd("stopped", null, null, "aborted", "hidden"))) }
    kit.open(obKey(4), plainBlob).close()
  }

  // K-T1: the Kotlin writer reproduces the Rust-produced bytes of every fixture case, file for file.
  @Test
  fun theWriterReproducesTheRustProducedFixtureBytes() {
    produceFixtureCases()
    for ((case, n) in listOf("done" to 1, "failed-v7" to 2, "stopped" to 3, "dead" to 4)) {
      val expectedNames = fixtureNames(case).sorted()
      assertEquals("$case: the file set", expectedNames, kit.names(obKey(n)))
      for (name in expectedNames) {
        assertArrayEquals("$case/$name", resource("outbox-v1/$case/$name"), File(kit.recordDir(obKey(n)), name).readBytes())
      }
    }
  }

  // K-T1: the fixtures are also read as written, and the frozen v1 record reads as a finished V1 reply.
  @Test
  fun theFixturesReadAsTheirCases() {
    for ((case, n) in listOf("done" to 1, "failed-v7" to 2, "stopped" to 3, "dead" to 4, "frozen-722" to 722)) {
      val target = kit.recordDir(obKey(n))
      target.mkdirs()
      for (name in fixtureNames(case)) File(target, name).writeBytes(resource("outbox-v1/$case/$name"))
    }
    val other = kit.otherProcess()
    val byKey = other.list()!!.associateBy { it.key }
    assertEquals(OutboxState.TERMINAL, byKey.getValue(obKey(1)).state)
    assertEquals("done", byKey.getValue(obKey(1)).outcome)
    assertEquals("hidden", byKey.getValue(obKey(1)).visibility)
    assertEquals(doneBody.size.toLong(), byKey.getValue(obKey(1)).bodyBytes)
    assertEquals(escapesBlob, byKey.getValue(obKey(1)).blob)
    assertEquals("failed", byKey.getValue(obKey(2)).outcome)
    assertNull(byKey.getValue(obKey(2)).status)
    assertNull(byKey.getValue(obKey(2)).detail)
    assertEquals("stopped", byKey.getValue(obKey(3)).outcome)
    assertEquals("aborted", byKey.getValue(obKey(3)).error)
    assertEquals(OutboxState.DEAD, byKey.getValue(obKey(4)).state)
    val frozen = byKey.getValue(obKey(722))
    assertEquals(OutboxState.TERMINAL, frozen.state)
    assertEquals("unknown", frozen.visibility)
    assertEquals("{\"target\":\"synthetic\"}", frozen.blob)
    assertEquals(55L, frozen.bodyBytes)
  }

  // K-T1 (MK-32): bodyBytes only on done; status never on stopped; detail only on failed; a free-text error
  // is written as a fixed code.
  @Test
  fun anEndCarriesOnlyTheMembersItsOutcomeAllows() {
    kit.open(obKey(1)).use { assertTrue(it.writeEnd(OutboxEnd("failed", 200, "transport", "connection refused to host", "visible"))) }
    kit.open(obKey(2)).use { assertTrue(it.writeEnd(OutboxEnd("stopped", 200, "transport", "aborted", "hidden"))) }
    val failed = String(File(kit.recordDir(obKey(1)), "end.json").readBytes(), Charsets.UTF_8)
    assertEquals(
      "{\"format\":\"risu-native-reply-end\",\"v\":1,\"outcome\":\"failed\",\"status\":200,\"bodyBytes\":null," +
        "\"visibility\":\"visible\",\"detail\":\"transport\",\"error\":\"io\",\"endedMs\":$OB_MS}",
      failed
    )
    val stopped = String(File(kit.recordDir(obKey(2)), "end.json").readBytes(), Charsets.UTF_8)
    assertEquals(
      "{\"format\":\"risu-native-reply-end\",\"v\":1,\"outcome\":\"stopped\",\"status\":null,\"bodyBytes\":null," +
        "\"visibility\":\"hidden\",\"detail\":null,\"error\":\"aborted\",\"endedMs\":$OB_MS}",
      stopped
    )
  }

  private fun loadVectors(): JsonObj = SchedJson.parse(resource("outbox-reader-vectors.json")) as JsonObj

  private fun vectorBytes(text: String): ByteArray {
    if (!text.startsWith("hex:")) return text.toByteArray(Charsets.UTF_8)
    val hex = text.substring(4)
    return ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
  }

  // K-T2: every reader vector, kotlin column. MK-2, 3, 31, 34, 47 each break at least one case.
  @Test
  fun theReaderMatchesTheKotlinColumnOfEveryVector() {
    val file = loadVectors()
    val key = file.str("key")!!
    val cases = (file["cases"] as JsonArr).items.map { it as JsonObj }
    assertTrue(cases.size >= 40)
    for (case in cases) {
      val local = OutboxKit(nonce = file.str("nonce")!!)
      try {
        val dir = local.recordDir(key)
        dir.mkdirs()
        for ((name, content) in (case["files"] as JsonObj).members) {
          File(dir, name).writeBytes(vectorBytes((content as JsonStr).value))
        }
        val listed = local.outbox.list()!!
        assertTrue(case.str("name")!!, listed.size <= 1)
        val got = when (listed.firstOrNull()?.state) {
          null -> "nothing"
          OutboxState.TERMINAL -> "terminal"
          OutboxState.INCOMPLETE -> "incomplete"
          OutboxState.DEAD -> "dead"
          OutboxState.UNREADABLE -> "unreadable"
          OutboxState.LIVE -> "live"
        }
        assertEquals(case.str("name"), case.str("kotlin"), got)
        // Rust-unreadable implies kotlin-unreadable (asserted in Rust as well).
        if (case.str("rust") == "unreadable") assertEquals(case.str("name"), "unreadable", got)
        // The single-key classify agrees with the listing.
        val lookup = local.outbox.classify(key)
        if (got == "nothing") assertTrue(lookup is OutboxLookup.Absent) else assertEquals((lookup as OutboxLookup.Found).listing.state, listed.first().state)
      } finally {
        local.close()
      }
    }
  }

  // K-T2 (MK-47): a ticket naming another process is dead, the same process incomplete.
  @Test
  fun anOpenRecordWithoutAnEndIsIncompleteHereAndDeadElsewhere() {
    kit.open(obKey(1)).close()
    assertEquals(OutboxState.INCOMPLETE, (kit.outbox.classify(obKey(1)) as OutboxLookup.Found).listing.state)
    assertEquals(OutboxState.DEAD, (kit.otherProcess().classify(obKey(1)) as OutboxLookup.Found).listing.state)
  }

  // K-T4 (MK-5): open writes the ticket through a synced temp, renames it, flushes the record directory and
  // then the r directory; the ticket is durable only after the last of these.
  @Test
  fun openFlushesTheTicketThenTheRecordDirectoryThenTheRecordsDirectory() {
    kit.open(obKey(1)).close()
    val log = kit.fs.log
    val rename = log.indexOf("rename:ticket.json")
    assertTrue(rename > 0)
    assertEquals("syncDir:${obKey(1)}", log[rename + 1])
    assertEquals("syncDir:r", log[rename + 2])
    assertTrue(log.indexOf("sync:risu-write-0000000000000001.tmp") in 0 until rename)
    assertTrue(log.indexOf("mkdirs:${obKey(1)}") in 0 until log.indexOf("createWriter:risu-write-0000000000000001.tmp"))
  }

  // K-T4: a fault at any step of open refuses with `store`, leaves no record and leaves the key free.
  @Test
  fun aFaultAtAnyStepOfOpenRefusesAsStoreAndLeavesNothing() {
    val steps = listOf(
      "createWriter" to "risu-write-0000000000000001.tmp",
      "write" to "risu-write-0000000000000001.tmp",
      "sync" to "risu-write-0000000000000001.tmp",
      "rename" to "ticket.json",
      "syncDir" to obKey(1),
      "syncDir" to "r",
      "mkdirs" to obKey(1)
    )
    for ((op, name) in steps) {
      val local = OutboxKit()
      try {
        local.fs.fail = { o, n -> o == op && n == name }
        val result = local.outbox.open(obKey(1), "{}")
        assertTrue("$op:$name", result is OutboxOpen.Refused)
        assertEquals("$op:$name", "store", (result as OutboxOpen.Refused).code)
        local.fs.fail = null
        assertFalse("$op:$name: no record directory", local.recordDir(obKey(1)).exists())
        assertTrue("$op:$name: the key is free again", local.outbox.open(obKey(1), "{}") is OutboxOpen.Opened)
      } finally {
        local.close()
      }
    }
  }

  @Test
  fun openRefusesInvalidKeysOversizeBlobsAndKeysThatExist() {
    for (bad in listOf("", "../x", "a/b", "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA", obKey(1) + "0", "00000000-0000-4000-8000-00000000000g")) {
      assertEquals(bad, "invalid-key", (kit.outbox.open(bad, "{}") as OutboxOpen.Refused).code)
    }
    assertEquals("blob-too-large", (kit.outbox.open(obKey(1), "x".repeat(OUTBOX_MAX_BLOB_BYTES + 1)) as OutboxOpen.Refused).code)
    assertFalse(File(kit.root).exists())
    kit.open(obKey(1), "x".repeat(OUTBOX_MAX_BLOB_BYTES)).close()
    // The directory exists, whether or not the key is live.
    assertEquals("exists", (kit.outbox.open(obKey(1), "{}") as OutboxOpen.Refused).code)
    val live = kit.open(obKey(2))
    assertEquals("exists", (kit.outbox.open(obKey(2), "{}") as OutboxOpen.Refused).code)
    live.close()
  }

  // K-T16: an absent root lists nothing and creates nothing.
  @Test
  fun listingAnAbsentRootCreatesNothing() {
    assertEquals(0, kit.outbox.list()!!.size)
    assertTrue(kit.outbox.classify(obKey(1)) is OutboxLookup.Absent)
    assertEquals(OutboxConsume.Absent::class, kit.outbox.consume(obKey(1))::class)
    assertFalse(File(kit.root).exists())
    assertFalse(File(kit.dir, "sched").exists())
  }

  // K-T29: a record a send still writes is listed live, never swept, classified or consumed.
  @Test
  fun anOpenRecordIsLiveAndItsTempIsNotSwept() {
    val record = kit.open(obKey(1))
    val temp = File(kit.recordDir(obKey(1)), "risu-write-0123456789abcdef.tmp")
    temp.writeBytes(byteArrayOf(1))
    assertEquals(OutboxState.LIVE, kit.outbox.list()!!.single().state)
    assertEquals(OutboxState.LIVE, (kit.outbox.classify(obKey(1)) as OutboxLookup.Found).listing.state)
    assertEquals("live", (kit.outbox.consume(obKey(1)) as OutboxConsume.Refused).code)
    assertEquals("live", (kit.outbox.readRange(obKey(1), 0, 10) as OutboxRange.Refused).code)
    assertTrue(temp.exists())
    record.close()
    assertEquals(OutboxState.INCOMPLETE, kit.outbox.list()!!.single().state)
    assertFalse("a finished writer's temp is swept", temp.exists())
  }

  @Test
  fun listSweepsTempsAndEmptyDirectoriesAndTheConsumedArea() {
    File(kit.root, "r/${obKey(1)}").mkdirs()
    File(kit.root, "r/${obKey(2)}").mkdirs()
    File(kit.root, "r/${obKey(2)}/risu-write-0123456789abcdef.tmp").writeBytes(byteArrayOf(1))
    File(kit.root, "x/${obKey(3)}-0123456789abcdef").mkdirs()
    File(kit.root, "x/${obKey(3)}-0123456789abcdef/ticket.json").writeBytes(byteArrayOf(1))
    assertEquals(0, kit.outbox.list()!!.size)
    assertFalse(File(kit.root, "r/${obKey(1)}").exists())
    assertFalse(File(kit.root, "r/${obKey(2)}").exists())
    assertEquals(0, File(kit.root, "x").list()!!.size)
  }

  // K-T20 (MK-14b, MK-43b): a newer, unknown or unreadable record is listed and never consumed or swept.
  @Test
  fun anUnreadableOrNewerRecordIsHeldAndNeverConsumed() {
    val newer = kit.recordDir(obKey(1))
    newer.mkdirs()
    File(newer, "ticket.json").writeText(
      "{\"format\":\"risu-native-reply-ticket\",\"v\":2,\"key\":\"${obKey(1)}\",\"createdMs\":1,\"process\":\"$OB_NONCE\",\"pageVersion\":1,\"blob\":\"{}\"}"
    )
    val stray = kit.recordDir(obKey(2))
    stray.mkdirs()
    File(stray, "ticket.json").writeText("not json")
    File(stray, "risu-write-0123456789abcdef.tmp").writeBytes(byteArrayOf(1))
    for (n in 1..2) {
      val listing = kit.outbox.list()!!.single { it.key == obKey(n) }
      assertEquals(OutboxState.UNREADABLE, listing.state)
      assertNotNull(listing.problem)
      assertEquals("unreadable", (kit.outbox.consume(obKey(n)) as OutboxConsume.Refused).code)
      assertTrue(kit.recordDir(obKey(n)).exists())
    }
    assertEquals("ticket-version", kit.outbox.list()!!.single { it.key == obKey(1) }.problem)
    assertEquals(setOf("ticket.json"), File(newer.path).list()!!.toSet())
    assertEquals("unreadable", (kit.outbox.readRange(obKey(1), 0, 1) as OutboxRange.Refused).code)
  }

  // K-T19 (MK-45b): only a done record with a 2xx status serves its body, at most 64 KiB a read.
  @Test
  fun readRangeServesOnlyAFinishedV1Record() {
    val body = ByteArray(70_000) { (it % 251).toByte() }
    kit.finishDone(obKey(1), body)
    kit.finishDone(obKey(2), "error".toByteArray(), status = 503)
    kit.finishFailed(obKey(3))
    kit.open(obKey(4)).close()
    val range = kit.outbox.readRange(obKey(1), 0, 1_000_000) as OutboxRange.Bytes
    assertEquals(70_000L, range.total)
    assertEquals(OUTBOX_RANGE_MAX, range.bytes.size)
    assertArrayEquals(body.copyOfRange(0, OUTBOX_RANGE_MAX), range.bytes)
    val tail = kit.outbox.readRange(obKey(1), 69_990, 100) as OutboxRange.Bytes
    assertArrayEquals(body.copyOfRange(69_990, 70_000), tail.bytes)
    assertEquals(0, (kit.outbox.readRange(obKey(1), 80_000, 10) as OutboxRange.Bytes).bytes.size)
    for (n in 2..4) assertEquals("state", (kit.outbox.readRange(obKey(n), 0, 10) as OutboxRange.Refused).code)
    assertEquals("state", (kit.outbox.readRange(obKey(9), 0, 10) as OutboxRange.Refused).code)
    assertEquals("invalid-key", (kit.outbox.readRange("x", 0, 10) as OutboxRange.Refused).code)
  }

  // Consume: rename to x/<key>-<16hex>, flush r and x, remove, flush x; refusals leave the record.
  @Test
  fun consumeRemovesFinishedIncompleteAndDeadRecordsAndAnswersAbsent() {
    kit.finishDone(obKey(1), "ok".toByteArray())
    kit.finishFailed(obKey(2))
    kit.open(obKey(3)).close()
    kit.fs.log.clear()
    val removed = kit.outbox.consume(obKey(1)) as OutboxConsume.Removed
    assertTrue(removed.flushed)
    val renameAt = kit.fs.log.indexOfFirst { it.startsWith("rename:${obKey(1)}-") }
    assertTrue(renameAt >= 0)
    assertEquals(listOf("syncDir:r", "syncDir:x"), kit.fs.log.subList(renameAt + 1, renameAt + 3))
    assertEquals("syncDir:x", kit.fs.log.last())
    assertFalse(kit.recordDir(obKey(1)).exists())
    assertEquals(0, File(kit.root, "x").list()!!.size)
    assertTrue(kit.outbox.consume(obKey(2)) is OutboxConsume.Removed)
    assertTrue(kit.otherProcess().consume(obKey(3)) is OutboxConsume.Removed)
    assertTrue(kit.outbox.consume(obKey(1)) is OutboxConsume.Absent)
    assertEquals("invalid-key", (kit.outbox.consume("../x") as OutboxConsume.Refused).code)
    assertEquals(0, kit.outbox.list()!!.size)
  }

  // A flush that fails after the rename still removes the record and reports it.
  @Test
  fun aFailedFlushAfterTheRenameIsReportedNotHidden() {
    kit.finishDone(obKey(1), "ok".toByteArray())
    kit.fs.fail = { op, name -> op == "syncDir" && name == "x" }
    val removed = kit.outbox.consume(obKey(1)) as OutboxConsume.Removed
    assertFalse(removed.flushed)
    assertFalse(kit.recordDir(obKey(1)).exists())
  }

  // Body: written to a temp, finalised inside the sink; a failure there is STORE_FAIL, not a done end.
  @Test
  fun aFailureWhileFinalisingTheBodyIsAStoreFailureAndLeavesNoDoneEnd() {
    kit.open(obKey(1)).use { record ->
      val sink = record.openBody()
      assertEquals(BodyResult.OK, sink.write(ByteArray(10), 0, 10))
      kit.fs.fail = { op, name -> op == "rename" && name == "body.bin" }
      assertEquals(BodyResult.STORE_FAIL, sink.finish())
      kit.fs.fail = null
      assertEquals(BodyResult.STORE_FAIL, sink.write(ByteArray(1), 0, 1))
      assertFalse("a done end needs a finalised body", record.writeEnd(OutboxEnd("done", 200, null, null, "visible")))
      assertTrue(record.writeEnd(OutboxEnd("failed", 200, "body-not-stored", "io", "visible")))
    }
    assertEquals(listOf("end.json", "ticket.json"), kit.names(obKey(1)))
    assertEquals("body not stored", SchedVerdict.of(kit.outbox.list()!!.single(), null).reason)
  }

  @Test
  fun aWriteFaultOnTheBodyIsAStoreFailureAndTheTempIsRemoved() {
    kit.open(obKey(1)).use { record ->
      val sink = record.openBody()
      kit.fs.fail = { op, _ -> op == "write" }
      assertEquals(BodyResult.STORE_FAIL, sink.write(ByteArray(10), 0, 10))
      kit.fs.fail = null
      assertEquals(listOf("ticket.json"), kit.names(obKey(1)))
    }
  }

  // AS-15: the body cap. One byte over 32 MiB ends the body as CAP and removes the temp.
  @Test
  fun aBodyOverTheCapIsCapAndLeavesNoTemp() {
    kit.open(obKey(1)).use { record ->
      val sink = record.openBody()
      val chunk = ByteArray(1024 * 1024)
      for (i in 0 until 32) assertEquals(BodyResult.OK, sink.write(chunk, 0, chunk.size))
      assertEquals(OUTBOX_BODY_CAP, sink.bytes)
      assertEquals(BodyResult.CAP, sink.write(chunk, 0, 1))
      assertEquals(BodyResult.CAP, sink.finish())
      assertTrue(record.writeEnd(OutboxEnd("failed", 200, "body-too-large", "io", "visible")))
    }
    assertEquals(listOf("end.json", "ticket.json"), kit.names(obKey(1)))
    assertEquals("body too large", SchedVerdict.of(kit.outbox.list()!!.single(), null).reason)
  }

  // R5-E5: a non-done end removes the writer's temp and any finalised body, so the record has the shape
  // of the Rust-produced failed and stopped fixtures.
  @Test
  fun aNonDoneEndLeavesOnlyTheTicketAndTheEnd() {
    kit.open(obKey(1)).use { record ->
      val sink = record.openBody()
      sink.write(ByteArray(5), 0, 5)
      assertTrue(record.writeEnd(OutboxEnd("stopped", null, null, "aborted", "hidden")))
    }
    assertEquals(listOf("end.json", "ticket.json"), kit.names(obKey(1)))
    kit.open(obKey(2)).use { record ->
      val sink = record.openBody()
      sink.write(ByteArray(5), 0, 5)
      assertEquals(BodyResult.OK, sink.finish())
      assertTrue(File(kit.recordDir(obKey(2)), "body.bin").exists())
      assertTrue(record.writeEnd(OutboxEnd("failed", 200, "transport", "short", "visible")))
    }
    assertEquals(listOf("end.json", "ticket.json"), kit.names(obKey(2)))
    assertEquals("network", SchedVerdict.of(kit.outbox.classify(obKey(2)).let { (it as OutboxLookup.Found).listing }, null).reason)
  }

  // A write never creates the record directory: an end that arrives after the record was removed fails.
  @Test
  fun anEndAfterTheDirectoryWasRemovedFailsInsteadOfRecreatingIt() {
    val record = kit.open(obKey(1))
    kit.recordDir(obKey(1)).deleteRecursively()
    assertFalse(record.writeEnd(OutboxEnd("failed", null, null, "io", "visible")))
    record.close()
    assertFalse(kit.recordDir(obKey(1)).exists())
  }

  // R5-E6: a lone surrogate in the blob is written as U+FFFD, so the ticket stays readable.
  @Test
  fun aBlobWithALoneSurrogateIsStillReadable() {
    kit.open(obKey(1), "a\uD800b").close()
    val listing = kit.outbox.list()!!.single()
    assertEquals(OutboxState.INCOMPLETE, listing.state)
    assertEquals("a\uFFFDb", listing.blob)
  }

  // A transient read failure is an IO failure for a single key, never an unreadable (held) record.
  @Test
  fun aReadFailureIsAnIoFailureNotAnUnreadableRecord() {
    kit.finishDone(obKey(1), "ok".toByteArray())
    kit.fs.fail = { op, name -> op == "readAll" && name == "end.json" }
    assertTrue(kit.outbox.classify(obKey(1)) is OutboxLookup.IoFailure)
    assertEquals("io", (kit.outbox.consume(obKey(1)) as OutboxConsume.Refused).code)
    assertEquals("io", (kit.outbox.readRange(obKey(1), 0, 1) as OutboxRange.Refused).code)
    kit.fs.fail = null
    assertTrue(kit.outbox.classify(obKey(1)) is OutboxLookup.Found)
  }
}
