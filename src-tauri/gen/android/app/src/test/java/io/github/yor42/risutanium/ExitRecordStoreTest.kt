package io.github.yor42.risutanium

import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ExitRecordStoreTest {
  @get:Rule
  val temp = TemporaryFolder()

  private val opened = ArrayList<ExitRecordStore>()

  @After
  fun closeStores() {
    for (store in opened) store.close()
  }

  private val dir: File by lazy { File(temp.root, "exit-record") }

  private fun store(
    sync: (File, FileOutputStream) -> Unit = { _, _ -> },
    open: (File, Boolean) -> FileOutputStream = { f, append -> FileOutputStream(f, append) },
    now: () -> Long = { 1_000L }
  ): ExitRecordStore = ExitRecordStore(dir, sync, open, now).also { opened.add(it) }

  // Closes every store opened so far and returns a fresh one, as the next process would.
  private fun nextProcess(
    sync: (File, FileOutputStream) -> Unit = { _, _ -> },
    open: (File, Boolean) -> FileOutputStream = { f, append -> FileOutputStream(f, append) },
    now: () -> Long = { 1_000L }
  ): ExitRecordStore {
    for (s in opened) s.close()
    return store(sync, open, now)
  }

  private fun file(name: String) = File(dir, name)

  private fun mark(store: ExitRecordSink, i: Int) = store.appendMark(i * 1_000L, i * 1_000L, 1, 0, 10.0, 20.0, null)

  private fun loss(store: ExitRecordSink, e: Long = 1L, md: Boolean = false) = store.appendLoss(
    LossInput(
      t = e, e = e, pid = 7, crash = true, lowMem = false, action = RendererLossAction.RELAUNCH, loop = false,
      fg = true, dur = true, okb = true, av = 10L, tot = 20L, thr = 5L
    )
  )

  private fun stall(store: ExitRecordSink, i: Int) = store.appendStall(StallInput(i * 1_000L, i.toLong(), 0, 1))

  private fun row(t: Long, pid: Int = 1) = ExitRow(t, pid, 3, 0, 100, "proc", "desc")

  private fun lineCount(name: String): Int = file(name).readBytes().count { it == '\n'.code.toByte() } - 1

  // ---- T-K2 ----

  @Test
  fun aTornTailIsSkippedCountedAndSealedByTheNextAppend() {
    val first = store()
    repeat(3) { mark(first, it + 1) }
    val bytes = file("marks.cur").readBytes()
    file("marks.cur").writeBytes(bytes.copyOf(bytes.size - 5))

    val second = nextProcess()
    val snap = second.snapshot()
    assertEquals(2, snap.marks.size)
    assertEquals(1, snap.torn["marks"])
    assertEquals(0, snap.damaged["marks"])
    mark(second, 10)

    val third = nextProcess().snapshot()
    assertEquals(3, third.marks.size)
    assertEquals(1, third.damaged["marks"])
    assertEquals(0, third.torn["marks"])
    val text = String(file("marks.cur").readBytes(), Charsets.UTF_8)
    assertFalse(text.contains("\n\n"))
    assertEquals(5, text.count { it == '\n' })
  }

  // ---- T-K3 ----

  @Test
  fun aCrcBadLineIsSkippedAndItsNeighboursAreRead() {
    val first = store()
    repeat(3) { mark(first, it + 1) }
    val bytes = file("marks.cur").readBytes()
    val newlines = bytes.indices.filter { bytes[it] == '\n'.code.toByte() }
    val at = newlines[1] + 1 + 14
    bytes[at] = (bytes[at].toInt() xor 1).toByte()
    file("marks.cur").writeBytes(bytes)

    val snap = nextProcess().snapshot()
    assertEquals(2, snap.marks.size)
    assertEquals(1, snap.damaged["marks"])
    assertEquals(listOf(1_000L, 3_000L), snap.marks.map { it.e })
  }

  // ---- T-K4 ----

  @Test
  fun rotationCountsEveryLineAndTheRingKeepsTheNewest() {
    val s = store()
    repeat(300) { mark(s, it) }
    assertTrue(file("marks.prev").exists())
    assertTrue(lineCount("marks.cur") <= 100)
    val snap = nextProcess().snapshot()
    assertTrue(snap.marks.size in 100..200)
    assertEquals(299_000L, snap.marks.maxOf { it.e })
    assertTrue(snap.disabled.isEmpty())
  }

  @Test
  fun anAbsentPrevAtTheFirstRotationIsNotAFailure() {
    val s = store()
    repeat(101) { mark(s, it) }
    assertTrue(s.snapshot().disabled.isEmpty())
    assertEquals(1, lineCount("marks.cur"))
    assertEquals(100, lineCount("marks.prev"))
  }

  @Test
  fun aDamagedLineCountsTowardsTheSegmentBound() {
    val first = store()
    repeat(50) { mark(first, it) }
    val bytes = file("marks.cur").readBytes()
    val newlines = bytes.indices.filter { bytes[it] == '\n'.code.toByte() }
    val at = newlines[10] + 1 + 14
    bytes[at] = (bytes[at].toInt() xor 1).toByte()
    file("marks.cur").writeBytes(bytes)

    val second = nextProcess()
    repeat(51) { mark(second, 100 + it) }
    assertTrue(file("marks.prev").exists())
    assertEquals(100, lineCount("marks.prev"))
    assertEquals(1, lineCount("marks.cur"))
  }

  @Test
  fun anOnlyPrevStateReadsEveryLineAndGetsAFreshCur() {
    val first = store()
    repeat(101) { mark(first, it) }
    first.close()
    assertTrue(file("marks.cur").delete())
    val snap = nextProcess().snapshot()
    assertEquals(100, snap.marks.size)
    assertTrue(file("marks.cur").exists())
  }

  @Test
  fun anOnlyCurStateIsRead() {
    val first = store()
    repeat(5) { mark(first, it) }
    assertFalse(file("marks.prev").exists())
    assertEquals(5, nextProcess().snapshot().marks.size)
  }

  // ---- T-K5 ----

  @Test
  fun anUnknownHeaderIsKeptByteIdenticalAndTheRingStartsFresh() {
    dir.mkdirs()
    val alien = "RTXR9 marks\nsomething else\n".toByteArray()
    file("marks.cur").writeBytes(alien)
    val snap = store().snapshot()
    assertEquals(listOf("marks.cur.1000"), snap.kept)
    assertArrayEquals(alien, File(dir, "kept/marks.cur.1000").readBytes())
    assertTrue(snap.disabled.isEmpty())
    assertArrayEquals(ExitRecordFormat.headerBytes("marks"), file("marks.cur").readBytes())
  }

  @Test
  fun randomBytesUnderARingNameAreKeptToo() {
    dir.mkdirs()
    val noise = ByteArray(300) { (it * 37 + 11).toByte() }
    file("losses.prev").writeBytes(noise)
    val snap = store().snapshot()
    assertEquals(1, snap.kept.size)
    assertArrayEquals(noise, File(dir, "kept/" + snap.kept[0]).readBytes())
  }

  @Test
  fun aCollisionGetsASuffixAndTheEarlierKeptFileIsUnchanged() {
    File(dir, "kept").mkdirs()
    val earlier = byteArrayOf(1, 2, 3)
    File(dir, "kept/marks.cur.1000").writeBytes(earlier)
    file("marks.cur").writeBytes("RTXR9 marks\n".toByteArray())
    val snap = store().snapshot()
    assertTrue(snap.kept.contains("marks.cur.1000-1"))
    assertArrayEquals(earlier, File(dir, "kept/marks.cur.1000").readBytes())
    assertArrayEquals("RTXR9 marks\n".toByteArray(), File(dir, "kept/marks.cur.1000-1").readBytes())
  }

  @Test
  fun aNewFileHoldingOnlyAHeaderPrefixIsDeleted() {
    dir.mkdirs()
    for (content in listOf(ByteArray(0), "RTXR".toByteArray(), ExitRecordFormat.headerBytes("marks"))) {
      file("marks.new").writeBytes(content)
      val snap = nextProcess().snapshot()
      assertTrue(snap.kept.isEmpty())
      assertFalse(file("marks.new").exists())
    }
  }

  @Test
  fun aNewFileHoldingMoreThanTheHeaderIsKept() {
    dir.mkdirs()
    val more = ExitRecordFormat.headerBytes("marks") + "payload".toByteArray()
    file("marks.new").writeBytes(more)
    val snap = store().snapshot()
    assertEquals(1, snap.kept.size)
    assertArrayEquals(more, File(dir, "kept/" + snap.kept[0]).readBytes())
  }

  @Test
  fun aCurThatIsAHeaderPrefixHoldsNoRecordAndIsRecreated() {
    dir.mkdirs()
    file("marks.cur").writeBytes("RTXR1 ma".toByteArray())
    val s = store()
    val snap = s.snapshot()
    assertTrue(snap.kept.isEmpty())
    assertTrue(snap.disabled.isEmpty())
    mark(s, 1)
    assertEquals(1, nextProcess().snapshot().marks.size)
  }

  @Test
  fun theNinthSetAsideDisablesTheRingAndDeletesNothing() {
    File(dir, "kept").mkdirs()
    for (i in 1..8) File(dir, "kept/old$i").writeBytes(byteArrayOf(i.toByte()))
    val alien = "RTXR9 marks\n".toByteArray()
    file("marks.cur").writeBytes(alien)
    val s = store()
    val snap = s.snapshot()
    assertEquals("kept files full", snap.disabled["marks"])
    assertArrayEquals(alien, file("marks.cur").readBytes())
    assertEquals(8, File(dir, "kept").list()!!.size)
    mark(s, 1)
    assertArrayEquals(alien, file("marks.cur").readBytes())
    loss(s)
    assertEquals(1, s.snapshot().losses.size)
  }

  @Test
  fun aFileWithAnotherNameIsNeverTouchedOrCounted() {
    dir.mkdirs()
    val foreign = byteArrayOf(9, 9, 9)
    File(dir, "foreign.bin").writeBytes(foreign)
    val s = store()
    mark(s, 1)
    val snap = s.snapshot()
    assertTrue(snap.kept.isEmpty())
    assertArrayEquals(foreign, File(dir, "foreign.bin").readBytes())
  }

  @Test
  fun anOversizedFileOfARingNameIsKeptWhole() {
    dir.mkdirs()
    val big = ExitRecordFormat.headerBytes("marks") + ByteArray(RING_FILE_MAX_BYTES + 1)
    file("marks.cur").writeBytes(big)
    val snap = store().snapshot()
    assertEquals(1, snap.kept.size)
    assertEquals(big.size.toLong(), File(dir, "kept/" + snap.kept[0]).length())
  }

  // ---- T-K6 ----

  @Test
  fun theProcessOrdinalIsOnePlusTheMaximumOverAllRings() {
    assertEquals(1, store().snapshot().p)
    val a = nextProcess()
    mark(a, 1)
    loss(a)
    assertEquals(1, a.snapshot().p)
    val b = nextProcess()
    loss(b)
    assertEquals(2, b.snapshot().p)
    val c = nextProcess()
    assertEquals(3, c.snapshot().p)
  }

  @Test
  fun aTornNewestLineDoesNotCountTowardsTheOrdinal() {
    val a = store()
    loss(a)
    val b = nextProcess()
    loss(b)
    val bytes = file("losses.cur").readBytes()
    file("losses.cur").writeBytes(bytes.copyOf(bytes.size - 3))
    assertEquals(2, nextProcess().snapshot().p)
  }

  @Test
  fun anExitRowsSeenOrdinalCountsTowardsTheOrdinal() {
    val a = store()
    assertEquals(1, a.snapshot().p)
    a.ingestExits(listOf(row(5)))
    val b = nextProcess()
    assertEquals(2, b.snapshot().p)
    assertEquals(1, b.snapshot().exits[0].seen)
  }

  // ---- exits ----

  @Test
  fun exitRowsAreIngestedOnceAcrossProcesses() {
    val a = store()
    a.ingestExits(listOf(row(300), row(100), row(200)))
    assertEquals(listOf(100L, 200L, 300L), a.snapshot().exits.map { it.t })
    a.ingestExits(listOf(row(300), row(100), row(200)))
    assertEquals(3, a.snapshot().exits.size)
    val b = nextProcess()
    b.ingestExits(listOf(row(400), row(300)))
    assertEquals(listOf(100L, 200L, 300L, 400L), b.snapshot().exits.map { it.t })
    assertEquals(2, b.snapshot().exits.last().seen)
  }

  // ---- T-K14 ----

  @Test
  fun syncsMatchTheDurabilityClassOfEachWrite() {
    val syncs = ArrayList<String>()
    val s = store(sync = { f, _ -> syncs.add(f.name) })
    s.snapshot()
    syncs.clear()

    loss(s)
    assertEquals(listOf("losses.cur"), syncs)
    syncs.clear()
    mark(s, 1)
    assertTrue(syncs.isEmpty())
    stall(s, 1)
    assertTrue(syncs.isEmpty())
    s.ingestExits(listOf(row(1), row(2), row(3)))
    assertEquals(listOf("exits.cur"), syncs)
    syncs.clear()
  }

  @Test
  fun anExitBatchThatRotatesSyncsTheOutgoingSegmentBeforeItBecomesPrev() {
    val syncs = ArrayList<String>()
    val prevExistedAtSync = ArrayList<Boolean>()
    val openAtSync = ArrayList<Boolean>()
    val s = store(sync = { f, stream ->
      syncs.add(f.name)
      prevExistedAtSync.add(file("exits.prev").exists())
      openAtSync.add(stream.channel.isOpen)
    })
    s.snapshot()
    syncs.clear()
    prevExistedAtSync.clear()
    openAtSync.clear()

    s.ingestExits((1..15).map { row(it.toLong()) })
    assertEquals(listOf("exits.cur", "exits.new", "exits.cur"), syncs)
    // Only the first sync (the outgoing segment) happens before the rename to .prev.
    assertEquals(listOf(false, true, true), prevExistedAtSync)
    assertEquals(listOf(true, true, true), openAtSync)
    assertEquals(10, lineCount("exits.prev"))
    assertEquals(5, lineCount("exits.cur"))
    syncs.clear()
    s.ingestExits(listOf(row(16)))
    assertEquals(listOf("exits.cur"), syncs)
  }

  @Test
  fun aMarkRotationNeverSyncs() {
    val syncs = ArrayList<String>()
    val s = store(sync = { f, _ -> syncs.add(f.name) })
    s.snapshot()
    syncs.clear()
    repeat(150) { mark(s, it) }
    assertTrue(file("marks.prev").exists())
    assertTrue(syncs.none { it.startsWith("marks.cur") })
  }

  @Test
  fun aBlockedRotationStopsAppendsAtTwiceTheSegmentSize() {
    val s = store()
    s.snapshot()
    val blocker = file("marks.prev")
    assertTrue(blocker.mkdirs())
    assertTrue(File(blocker, "keep").createNewFile())
    repeat(400) { mark(s, it) }
    assertEquals(2 * (MARKS_CAP / 2), lineCount("marks.cur"))
    val size = file("marks.cur").length()
    mark(s, 1_000)
    assertEquals(size, file("marks.cur").length())
    assertEquals(200, s.snapshot().marks.size)
  }

  @Test
  fun aRotatingLossSyncsTheFreshFileBeforeItReplacesCurAndEndsOnCur() {
    val first = store()
    repeat(25) { loss(first, it + 1L) }
    val syncs = ArrayList<String>()
    var curExistedAtFreshSync: Boolean? = null
    val rotating = nextProcess(sync = { f, _ ->
      if (f.name == "losses.new") curExistedAtFreshSync = file("losses.cur").exists()
      syncs.add(f.name)
    })
    rotating.snapshot()
    assertTrue(syncs.isEmpty())
    // The 25 lines fill losses.cur: this loss rotates.
    loss(rotating, 99L)
    assertEquals(listOf("losses.new", "losses.cur"), syncs)
    assertEquals(false, curExistedAtFreshSync)
    assertEquals(26, rotating.snapshot().losses.size)
    assertEquals(25, lineCount("losses.prev"))
    assertEquals(1, lineCount("losses.cur"))
  }
  // ---- T-K15 ----

  @Test
  fun everyLineIsVisibleToAnIndependentReaderWhileTheStoreIsOpen() {
    val s = store()
    mark(s, 1)
    loss(s)
    s.ingestExits(listOf(row(1)))
    fun items(name: String, ring: String): Int =
      FileInputStream(file(name)).use { stream ->
        val bytes = stream.readBytes()
        when (ring) {
          RING_MARKS -> ExitRecordFormat.parseSegment(bytes, ring, ExitRecordFormat::parseMark).items.size
          RING_LOSSES -> ExitRecordFormat.parseSegment(bytes, ring, ExitRecordFormat::parseLoss).items.size
          else -> ExitRecordFormat.parseSegment(bytes, ring, ExitRecordFormat::parseExit).items.size
        }
      }
    assertEquals(1, items("marks.cur", RING_MARKS))
    assertEquals(1, items("losses.cur", RING_LOSSES))
    assertEquals(1, items("exits.cur", RING_EXITS))
  }

  // ---- T-K17 ----

  @Test
  fun droppedMarksAreCountedAndCarriedByTheNextMarkAndEveryLossUntilThen() {
    val s = store()
    repeat(41) { s.appendMark(it.toLong(), 0L, 1, 0, 10.0, 20.0, null) }
    assertEquals(40, s.snapshot().marks.size)
    loss(s, 1L)
    loss(s, 2L)
    assertEquals(listOf(1, 1), s.snapshot().losses.map { it.md })
    s.appendMark(5L, 1_000_000L, 1, 1, 10.0, 20.0, null)
    assertEquals(1, s.snapshot().marks.last().d)
    loss(s, 3L)
    assertEquals(0, s.snapshot().losses.last().md)
    s.appendMark(6L, 1_000_001L, 1, 1, 10.0, 20.0, null)
    assertEquals(0, s.snapshot().marks.last().d)
  }

  @Test
  fun invalidMarksAreIgnoredWithoutCountingAsDropped() {
    val s = store()
    s.appendMark(1, 1, 1, 9, 1.0, 1.0, null)
    s.appendMark(1, 1, 0, 0, 1.0, 1.0, null)
    loss(s)
    assertEquals(0, s.snapshot().marks.size)
    assertEquals(0, s.snapshot().losses[0].md)
  }

  @Test
  fun marksNumberTheirSequenceFromOnePerProcess() {
    val s = store()
    repeat(3) { mark(s, it) }
    assertEquals(listOf(1L, 2L, 3L), s.snapshot().marks.map { it.s })
  }

  // ---- failures ----

  private class FaultStream(file: File, append: Boolean, allow: Int) : FileOutputStream(file, append) {
    private var left = allow

    override fun write(b: ByteArray) {
      write(b, 0, b.size)
    }

    override fun write(b: ByteArray, off: Int, len: Int) {
      val n = minOf(left, len)
      if (n > 0) super.write(b, off, n)
      left -= n
      if (n < len) throw IOException("fault")
    }

    override fun write(b: Int) {
      if (left <= 0) throw IOException("fault")
      super.write(b)
      left--
    }
  }

  // ---- T-K18 ----

  @Test
  fun aSyncFailureDisablesOnlyThatRingAndTheLineStaysReadable() {
    val s = store(sync = { f, _ -> if (f.name == "losses.cur") throw IOException("sync") })
    s.snapshot()
    loss(s, 1L)
    val snap = s.snapshot()
    assertEquals("sync failed (IOException)", snap.disabled["losses"])
    assertEquals(1, snap.disabled.size)
    val length = file("losses.cur").length()
    loss(s, 2L)
    assertEquals(length, file("losses.cur").length())
    mark(s, 1)
    s.ingestExits(listOf(row(1)))
    assertEquals(1, s.snapshot().marks.size)
    assertEquals(1, s.snapshot().exits.size)

    val again = nextProcess().snapshot()
    assertEquals(1, again.losses.size)
    assertEquals(1, again.marks.size)
    assertEquals(1, again.exits.size)
    assertTrue(again.disabled.isEmpty())
  }

  // ---- T-K19 ----

  @Test
  fun aShortWriteDisablesTheRingAndLeavesOneTornLineForTheNextProcessToSeal() {
    val first = store()
    repeat(2) { mark(first, it + 1) }
    val broken = nextProcess(open = { f, append ->
      if (f.name == "marks.cur" && append) FaultStream(f, append, 10) else FileOutputStream(f, append)
    })
    mark(broken, 5)
    assertEquals("write failed (IOException)", broken.snapshot().disabled["marks"])
    val length = file("marks.cur").length()
    mark(broken, 6)
    assertEquals(length, file("marks.cur").length())

    val third = nextProcess()
    val snap = third.snapshot()
    assertEquals(2, snap.marks.size)
    assertEquals(1, snap.torn["marks"])
    mark(third, 7)
    val fourth = nextProcess().snapshot()
    assertEquals(3, fourth.marks.size)
    assertEquals(1, fourth.damaged["marks"])
    assertEquals(0, fourth.torn["marks"])
  }

  @Test
  fun aFailedFreshFileDuringRotationDisablesTheRingAndTheNextOpenReadsTheOnlyPrev() {
    var armed = false
    val s = store(open = { f, append ->
      if (armed && f.name == "marks.new") FaultStream(f, append, 3) else FileOutputStream(f, append)
    })
    repeat(100) { mark(s, it) }
    val before = file("marks.cur").readBytes()
    armed = true
    mark(s, 100)
    assertEquals("write failed (IOException)", s.snapshot().disabled["marks"])
    assertArrayEquals(before, file("marks.prev").readBytes())
    assertFalse(file("marks.cur").exists())
    assertEquals(3L, file("marks.new").length())
    mark(s, 101)
    assertFalse(file("marks.cur").exists())

    val next = nextProcess()
    val snap = next.snapshot()
    assertFalse(file("marks.new").exists())
    assertEquals(100, snap.marks.size)
    assertTrue(snap.disabled.isEmpty())
    assertTrue(file("marks.cur").exists())
  }

  @Test
  fun anOpenScanFailureDisablesEveryRingAndChangesNothing() {
    val seed = store()
    loss(seed)
    mark(seed, 1)
    seed.close()
    assertTrue(file("marks.cur").delete())
    assertTrue(file("marks.cur").mkdirs())
    val lossBytes = file("losses.cur").readBytes()
    val before = dir.list()!!.sorted()

    val s = nextProcess()
    loss(s, 5L)
    mark(s, 2)
    s.ingestExits(listOf(row(1)))
    s.appendStall(StallInput(1L, 1L, 0, 1))
    val snap = s.snapshot()
    assertEquals(setOf("marks", "losses", "exits", "stalls"), snap.disabled.keys)
    assertEquals("open scan failed (IOException)", snap.disabled["losses"])
    assertEquals(before, dir.list()!!.sorted())
    assertTrue(file("marks.cur").isDirectory)
    assertArrayEquals(lossBytes, file("losses.cur").readBytes())
  }

  @Test
  fun theOpenScanReadsEveryRingBeforeItActsOnAny() {
    val seed = store()
    loss(seed)
    seed.close()
    file("losses.cur").writeBytes("RTXR9 losses\n".toByteArray())
    assertTrue(file("exits.cur").delete())
    assertTrue(file("exits.cur").mkdirs())
    val before = dir.list()!!.sorted()
    nextProcess().snapshot()
    assertEquals(before, dir.list()!!.sorted())
    assertFalse(File(dir, "kept").exists())
  }

  @Test
  fun aFailedFolderCreationDisablesEveryRing() {
    val blocker = File(temp.root, "exit-record")
    blocker.writeBytes(byteArrayOf(1))
    val snap = store().snapshot()
    assertEquals(4, snap.disabled.size)
    assertNotNull(snap.disabled["marks"])
  }

  // ---- bridge mode key ----

  @Test
  fun aMarkKeepsItsBridgeModeAcrossProcessesBesideAnOlderLine() {
    val old = ExitRecordFormat.headerBytes(RING_MARKS) +
      ExitRecordFormat.encodeLine("t=1700000000000 e=4000 p=1 s=1 c=1 k=1 u=450 l=1000")
    dir.mkdirs()
    file("marks.cur").writeBytes(old)

    val first = nextProcess()
    first.appendMark(10L, 1_000L, 1, 0, 10.0, 20.0, BridgeMode.LEGACY)
    first.appendMark(11L, 2_000L, 1, 1, 10.0, 20.0, null)
    first.appendMark(12L, 3_000L, 2, 0, 10.0, 20.0, BridgeMode.LISTENER)

    val snap = nextProcess().snapshot()
    assertEquals(listOf(BridgeMode.LEGACY, null, BridgeMode.LISTENER, null), snap.marks.sortedBy { it.t }.map { it.bm })
    assertEquals(0, snap.damaged["marks"])
    val text = String(file("marks.cur").readBytes(), Charsets.UTF_8)
    assertEquals(2, Regex(" bm=").findAll(text).count())
    assertFalse(text.contains("bm=-"))
  }

  // ---- renderer stalls ----

  // Lines exactly as the store writes them: the ring header, then encodeLine of the payload.
  private fun stallsFile(vararg payloads: String): ByteArray =
    payloads.fold(ExitRecordFormat.headerBytes("stalls")) { acc, p -> acc + ExitRecordFormat.encodeLine(p) }

  private val utc = java.util.TimeZone.getTimeZone("UTC")

  private fun viewOf(s: ExitRecordSink): String =
    ExitRecordFormat.render("HEAD", utc, s.snapshot(), ExitsStatus.Ok())

  @Test
  fun stallLinesOfAFolderShowInTheViewNewestFirstWithTheirKinds() {
    dir.mkdirs()
    file("stalls.cur").writeBytes(
      stallsFile("t=100 e=50 p=1 k=0 n=1", "t=1000 e=500 p=2 k=0 n=1", "t=5000 e=4500 p=2 k=1 n=3")
    )
    val text = viewOf(store())
    assertTrue(text, text.contains("renderer unresponsive (3):"))
    val again = text.indexOf("p=2 responsive again, 3 reports")
    val first = text.indexOf("p=2 unresponsive")
    val older = text.indexOf("p=1 unresponsive")
    assertTrue(text, again >= 0 && first > again && older > first)
  }

  @Test
  fun aStallLineCountsTowardsTheProcessOrdinal() {
    dir.mkdirs()
    file("stalls.cur").writeBytes(stallsFile("t=1 e=1 p=5 k=0 n=1"))
    assertEquals(6, store().snapshot().p)
  }

  @Test
  fun aDamagedAndATornStallLineAreCountedBesideTheGoodOne() {
    dir.mkdirs()
    val good = ExitRecordFormat.encodeLine("t=1 e=1 p=1 k=0 n=1")
    val bad = ExitRecordFormat.encodeLine("t=2 e=2 p=1 k=1 n=1").also { it[it.size - 3] = (it[it.size - 3].toInt() xor 1).toByte() }
    val torn = ExitRecordFormat.encodeLine("t=3 e=3 p=1 k=1 n=1").let { it.copyOf(it.size - 4) }
    file("stalls.cur").writeBytes(ExitRecordFormat.headerBytes("stalls") + good + bad + torn)
    val s = store()
    val text = viewOf(s)
    assertTrue(text, text.contains("renderer unresponsive (1):"))
    assertTrue(text, text.contains("stalls damaged=1 torn=1"))
    assertEquals(1, s.snapshot().stalls.size)
  }

  @Test
  fun aStallFileWithAnUnknownHeaderIsKeptByteIdenticalAndTheRingStartsFresh() {
    dir.mkdirs()
    val alien = "RTXR9 stalls\nsomething else\n".toByteArray()
    file("stalls.cur").writeBytes(alien)
    val snap = store().snapshot()
    assertEquals(listOf("stalls.cur.1000"), snap.kept)
    assertArrayEquals(alien, File(dir, "kept/stalls.cur.1000").readBytes())
    assertTrue(snap.disabled.isEmpty())
    assertArrayEquals(ExitRecordFormat.headerBytes("stalls"), file("stalls.cur").readBytes())
  }

  @Test
  fun anOversizedStallFileIsKeptWhole() {
    dir.mkdirs()
    val big = ExitRecordFormat.headerBytes("stalls") + ByteArray(RING_FILE_MAX_BYTES + 1)
    file("stalls.cur").writeBytes(big)
    val snap = store().snapshot()
    assertEquals(1, snap.kept.size)
    assertEquals(big.size.toLong(), File(dir, "kept/" + snap.kept[0]).length())
  }

  @Test
  fun aStallsNewFileWithMoreThanTheHeaderIsKeptAndOneWithOnlyAHeaderIsDeleted() {
    dir.mkdirs()
    val more = ExitRecordFormat.headerBytes("stalls") + "payload".toByteArray()
    file("stalls.new").writeBytes(more)
    val snap = store().snapshot()
    assertEquals(listOf("stalls.new.1000"), snap.kept)
    assertArrayEquals(more, File(dir, "kept/stalls.new.1000").readBytes())
    assertFalse(file("stalls.new").exists())
    assertArrayEquals(ExitRecordFormat.headerBytes("stalls"), file("stalls.cur").readBytes())

    val clean = File(temp.root, "clean-record")
    clean.mkdirs()
    File(clean, "stalls.new").writeBytes(ExitRecordFormat.headerBytes("stalls"))
    val other = ExitRecordStore(clean, { _, _ -> }, { f, append -> FileOutputStream(f, append) }, { 1_000L }).also { opened.add(it) }
    assertTrue(other.snapshot().kept.isEmpty())
    assertFalse(File(clean, "stalls.new").exists())
  }

  @Test
  fun theStallRingKeepsExactlyTheNewestTwentyLinesAcrossProcessesAndTheViewListsThemNewestFirst() {
    val a = store()
    repeat(15) { stall(a, it + 1) }
    val ordinalA = a.snapshot().p
    val b = nextProcess()
    val ordinalB = b.snapshot().p
    assertEquals(ordinalA + 1, ordinalB)
    repeat(15) { stall(b, it + 16) }

    val c = nextProcess()
    val snap = c.snapshot()
    assertEquals(STALLS_CAP, snap.stalls.size)
    assertEquals((11L..30L).toSet(), snap.stalls.map { it.e }.toSet())
    assertTrue(snap.stalls.filter { it.e > 15L }.all { it.p == ordinalB })
    assertTrue(snap.stalls.filter { it.e <= 15L }.all { it.p == ordinalA })
    val text = ExitRecordFormat.render("HEAD", utc, snap, ExitsStatus.Ok())
    assertTrue(text, text.contains("renderer unresponsive (20):"))
    val at = listOf(30, 21, 11).map { text.indexOf("1970-01-01T00:00:$it.000Z p=") }
    assertTrue(text, at[0] >= 0 && at[1] > at[0] && at[2] > at[1])
  }

  @Test
  fun aDamagedLineInThePreviousStallSegmentIsCountedAndItsNeighboursAreKept() {
    val a = store()
    repeat(15) { stall(a, it + 1) }
    assertTrue(file("stalls.prev").exists())
    a.close()
    val bytes = file("stalls.prev").readBytes()
    val newlines = bytes.indices.filter { bytes[it] == '\n'.code.toByte() }
    val at = newlines[2] - 1
    bytes[at] = (bytes[at].toInt() xor 1).toByte()
    file("stalls.prev").writeBytes(bytes)

    val snap = nextProcess().snapshot()
    assertEquals(1, snap.damaged["stalls"])
    assertEquals(14, snap.stalls.size)
    assertFalse(snap.stalls.map { it.e }.contains(2L))
  }

  @Test
  fun aStallIsWrittenToItsFileAndReadByTheNextProcess() {
    val a = store()
    a.appendStall(StallInput(t = 7_000L, e = 700L, k = 1, n = 4))
    assertEquals(listOf(ExitStall(7_000L, 700L, a.snapshot().p, 1, 4)), a.snapshot().stalls)
    val b = nextProcess().snapshot()
    assertEquals(listOf(ExitStall(7_000L, 700L, 1, 1, 4)), b.stalls)
    assertEquals(2, b.p)
  }

  @Test
  fun aFolderWithoutStallFilesGetsAHeaderOnlyStallsFileAndItsOtherFilesStayIntact() {
    val before = store()
    mark(before, 1)
    loss(before)
    before.ingestExits(listOf(row(5)))
    val files = listOf("marks.cur", "losses.cur", "exits.cur")
    val bytes = files.map { file(it).readBytes() }
    before.close()
    file("stalls.cur").delete()

    val items = nextProcess().snapshot()
    assertEquals(1, items.marks.size)
    assertEquals(1, items.losses.size)
    assertEquals(1, items.exits.size)
    assertTrue(items.stalls.isEmpty())
    assertEquals(bytes.map { it.toList() }, files.map { file(it).readBytes().toList() })
    assertArrayEquals(ExitRecordFormat.headerBytes("stalls"), file("stalls.cur").readBytes())
  }

  // Compatibility guard: a folder the base build wrote, with a mark line from before the bm key, reads
  // identically and its files' bytes are unchanged by the open.
  @Test
  fun aFolderTheBaseBuildWroteReadsIdenticallyAndItsBytesAreUnchangedByTheOpen() {
    val first = store()
    mark(first, 1)
    mark(first, 2)
    loss(first, 3L)
    first.ingestExits(listOf(row(5), row(6)))
    first.close()
    val legacy = ExitRecordFormat.encodeLine("t=1700000000000 e=4000 p=1 s=9 c=1 k=1 u=450 l=1000")
    file("marks.cur").appendBytes(legacy)
    val files = listOf("marks.cur", "losses.cur", "exits.cur")
    val bytes = files.map { file(it).readBytes().toList() }

    val s = nextProcess()
    val snap = s.snapshot()
    assertEquals(3, snap.marks.size)
    assertEquals(1, snap.losses.size)
    assertEquals(2, snap.exits.size)
    assertEquals(0, snap.damaged["marks"])
    assertEquals(bytes, files.map { file(it).readBytes().toList() })
    s.close()
    assertEquals(bytes, files.map { file(it).readBytes().toList() })
  }
}
