package io.github.yor42.risutanium

import java.util.GregorianCalendar
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ExitRecordFormatTest {
  private val mark = ExitMark(t = 1_700_000_000_000L, e = 4_000L, p = 3, s = 7, c = 2, k = 1, u = 450L, l = 1_000L, d = 4)
  private val loss = ExitLoss(
    t = 1_700_000_000_500L, e = 5_000L, p = 3, pid = 4242, crash = true, lowMem = false,
    action = RendererLossAction.RELAUNCH, loop = false, fg = true, dur = true, okb = true,
    av = 2_000L, tot = 8_000L, thr = 500L, md = 1
  )

  private fun payloadOf(line: ByteArray): String {
    val text = String(line, Charsets.UTF_8)
    return ExitRecordFormat.decodeLine(text.removeSuffix("\n"))!!
  }

  // ---- T-K1 ----

  @Test
  fun marksLossesAndExitsRoundTripThroughTheirLines() {
    val m = ExitRecordFormat.parseMark(payloadOf(ExitRecordFormat.encodeLine(ExitRecordFormat.encodeMark(mark))))
    assertEquals(mark, m)
    val x = ExitRecordFormat.parseLoss(payloadOf(ExitRecordFormat.encodeLine(ExitRecordFormat.encodeLoss(loss))))
    assertEquals(loss, x)
    val nulls = loss.copy(lowMem = null, action = null, loop = null, fg = null, av = null, tot = null, thr = null)
    assertEquals(nulls, ExitRecordFormat.parseLoss(ExitRecordFormat.encodeLoss(nulls)))
    val row = ExitRow(t = 9, pid = 5, reason = 3, status = 0, importance = 400, proc = "io.a b/c", desc = "kill é", seen = 2)
    assertEquals(row, ExitRecordFormat.parseExit(ExitRecordFormat.encodeExit(row)))
    assertEquals(mark.copy(d = 0), ExitRecordFormat.parseMark(ExitRecordFormat.encodeMark(mark.copy(d = 0))))
  }

  @Test
  fun anUnknownKeyIsIgnoredAndAMissingKeyOrBadValueDamagesTheLine() {
    val base = ExitRecordFormat.encodeMark(mark)
    assertEquals(mark, ExitRecordFormat.parseMark("$base future=zz"))
    assertNull(ExitRecordFormat.parseMark(base.replace("p=3 ", "")))
    assertNull(ExitRecordFormat.parseMark(base.replace("t=1700000000000", "t=99999999999999999999")))
    assertNull(ExitRecordFormat.parseMark(base.replace("k=1", "k=x")))
    val exit = ExitRecordFormat.encodeExit(ExitRow(1, 1, 1, 1, 1, "a", "b", 1))
    assertNull(ExitRecordFormat.parseExit(exit.replace("proc=a", "proc=%G1")))
    assertNull(ExitRecordFormat.parseExit(exit.replace("proc=a", "proc=%4")))
  }

  @Test
  fun escapedTextIsCappedWithoutSplittingACodePoint() {
    val emoji = "😀".repeat(20)
    val escaped = ExitRecordFormat.escape(emoji, EXIT_PROC_CAP)
    assertEquals(60, escaped.length)
    assertEquals("😀".repeat(5), ExitRecordFormat.unescape(escaped))
    val desc = ExitRecordFormat.escape("é".repeat(100), EXIT_DESC_CAP)
    assertTrue(desc.length <= EXIT_DESC_CAP)
    assertEquals("é".repeat(desc.length / 6), ExitRecordFormat.unescape(desc))
    assertEquals("", ExitRecordFormat.escape("", 10))
  }

  @Test
  fun aBadCrcOrALineWithoutOneIsNotDecoded() {
    val line = String(ExitRecordFormat.encodeLine("t=1"), Charsets.UTF_8).removeSuffix("\n")
    assertEquals("t=1", ExitRecordFormat.decodeLine(line))
    assertNull(ExitRecordFormat.decodeLine(line.replace("t=1", "t=2")))
    assertNull(ExitRecordFormat.decodeLine("t=1"))
    assertNull(ExitRecordFormat.decodeLine(""))
  }

  @Test
  fun aSegmentCountsDamagedAndTornLines() {
    val header = ExitRecordFormat.headerBytes(RING_MARKS)
    val good = ExitRecordFormat.encodeLine(ExitRecordFormat.encodeMark(mark))
    val bad = ExitRecordFormat.encodeLine("t=1 junk")
    val torn = good.copyOf(good.size - 4)
    val parsed = ExitRecordFormat.parseSegment(header + good + bad + good + torn, RING_MARKS, ExitRecordFormat::parseMark)
    assertEquals(2, parsed.items.size)
    assertEquals(1, parsed.damaged)
    assertTrue(parsed.torn)
    assertEquals(4, parsed.lineCount)
  }

  @Test
  fun aHeaderIsClassifiedAsOkPrefixOrUnknown() {
    val header = ExitRecordFormat.headerBytes(RING_MARKS)
    assertEquals(HeaderState.OK, ExitRecordFormat.classifyHeader(header, RING_MARKS))
    assertEquals(HeaderState.OK, ExitRecordFormat.classifyHeader(header + "x".toByteArray(), RING_MARKS))
    assertEquals(HeaderState.PREFIX, ExitRecordFormat.classifyHeader(ByteArray(0), RING_MARKS))
    assertEquals(HeaderState.PREFIX, ExitRecordFormat.classifyHeader(header.copyOf(5), RING_MARKS))
    assertEquals(HeaderState.UNKNOWN, ExitRecordFormat.classifyHeader("RTXR2 marks\n".toByteArray(), RING_MARKS))
    assertEquals(HeaderState.UNKNOWN, ExitRecordFormat.classifyHeader(header, RING_LOSSES))
  }

  // ---- T-K7 ----

  private fun row(t: Long, pid: Int) = ExitRow(t, pid, 3, 0, 100, "p", "d")

  @Test
  fun exitDedupeKeepsATieAdmitsANewPidAtTheSameTimeAndSortsAscending() {
    val retained = listOf(row(100, 1), row(200, 2))
    assertEquals(emptyList<ExitRow>(), ExitRecordFormat.newExits(listOf(row(200, 2), row(100, 1)), retained))
    assertEquals(listOf(row(200, 3)), ExitRecordFormat.newExits(listOf(row(200, 2), row(200, 3)), retained))
    val unordered = listOf(row(400, 1), row(300, 9), row(200, 2), row(300, 1))
    assertEquals(listOf(row(300, 1), row(300, 9), row(400, 1)), ExitRecordFormat.newExits(unordered, retained))
    assertEquals(
      listOf(row(1, 1), row(2, 1)),
      ExitRecordFormat.newExits(listOf(row(2, 1), row(1, 1), row(2, 1)), emptyList())
    )
  }

  @Test
  fun anOldRowThatRotationDroppedDoesNotReturn() {
    val retained = listOf(row(500, 1))
    assertEquals(emptyList<ExitRow>(), ExitRecordFormat.newExits(listOf(row(100, 7)), retained))
  }

  // ---- T-K8 ----

  @Test
  fun aMarkIsValidatedByKindAndCallOrdinal() {
    assertNotNull(ExitRecordFormat.validateMark(1, 0, 10.0, 20.0))
    assertNotNull(ExitRecordFormat.validateMark(5, 7, 10.0, 20.0))
    assertNotNull(ExitRecordFormat.validateMark(0, 8, 10.0, 20.0))
    assertNull(ExitRecordFormat.validateMark(1, 9, 10.0, 20.0))
    assertNull(ExitRecordFormat.validateMark(1, -1, 10.0, 20.0))
    assertNull(ExitRecordFormat.validateMark(0, 0, 10.0, 20.0))
    assertNull(ExitRecordFormat.validateMark(0, 7, 10.0, 20.0))
    assertNull(ExitRecordFormat.validateMark(1, 8, 10.0, 20.0))
  }

  @Test
  fun aHeapValueThatIsNotAUsableSizeBecomesNull() {
    val nan = ExitRecordFormat.validateMark(1, 0, Double.NaN, -1.0)!!
    assertNull(nan.u)
    assertNull(nan.l)
    val big = ExitRecordFormat.validateMark(1, 0, 1.0e16, Double.POSITIVE_INFINITY)!!
    assertNull(big.u)
    assertNull(big.l)
    val ok = ExitRecordFormat.validateMark(1, 0, 123.0, 0.0)!!
    assertEquals(123L, ok.u)
    assertEquals(0L, ok.l)
  }

  @Test
  fun theBucketGivesFortyThenRefillsOnePerQuarterSecond() {
    val bucket = MarkRateBucket()
    repeat(40) { assertTrue(bucket.tryTake(1_000L)) }
    assertFalse(bucket.tryTake(1_000L))
    assertFalse(bucket.tryTake(1_249L))
    assertTrue(bucket.tryTake(1_250L))
    assertFalse(bucket.tryTake(1_250L))
    assertTrue(bucket.tryTake(1_500L))
    assertTrue(bucket.tryTake(1_000_000L))
    repeat(39) { assertTrue(bucket.tryTake(1_000_000L)) }
    assertFalse(bucket.tryTake(1_000_000L))
  }

  // ---- T-K9 ----

  private fun snapshot(
    marks: List<ExitMark> = emptyList(),
    losses: List<ExitLoss> = emptyList(),
    exits: List<ExitRow> = emptyList(),
    damaged: Map<String, Int> = emptyMap(),
    torn: Map<String, Int> = emptyMap(),
    kept: List<String> = emptyList(),
    disabled: Map<String, String> = emptyMap(),
    stalls: List<ExitStall> = emptyList()
  ) = ExitRecordSnapshot(4, marks, losses, exits, damaged, torn, kept, disabled, stalls)

  private val header = "RisuTanium 1.2.3, Android API 35, Pixel 6a"
  private val utc = TimeZone.getTimeZone("UTC")

  @Test
  fun theTextStartsWithTheHeaderAndHasEverySection() {
    assertEquals(header, ExitRecordFormat.headerLine("1.2.3", 35, "Pixel 6a"))
    val text = ExitRecordFormat.render(
      header, utc, snapshot(damaged = mapOf("marks" to 2), torn = mapOf("losses" to 1), kept = listOf("marks.cur.5")),
      ExitsStatus.Ok()
    )
    assertTrue(text.startsWith("$header\n"))
    assertTrue(text.contains("exit reasons (0):"))
    assertTrue(text.contains("low-memory kill report supported: unknown"))
    assertTrue(text.contains("losses (0):"))
    assertTrue(text.contains("marks (0):"))
    assertTrue(text.contains("renderer unresponsive (0):"))
    assertTrue(text.contains("stalls damaged=0 torn=0"))
    assertTrue(text.contains("marks damaged=2 torn=0"))
    assertTrue(text.contains("losses damaged=0 torn=1"))
    assertTrue(text.contains("kept files: marks.cur.5"))
    assertTrue(text.contains("disabled rings: none"))
  }

  @Test
  fun theExitSectionSaysWhyItIsMissing() {
    val old = ExitRecordFormat.render(header, utc, snapshot(), ExitsStatus.NeedsApi30)
    assertTrue(old.contains("exit reasons: needs Android 11 (API 30)"))
    assertTrue(old.contains("low-memory kill report supported: needs API 30"))
    val failed = ExitRecordFormat.render(header, utc, snapshot(), ExitsStatus.Unavailable("SecurityException"))
    assertTrue(failed.contains("exit reasons unavailable: SecurityException"))
    val low = ExitRecordFormat.render(header, utc, snapshot(exits = listOf(row(1, 1))), ExitsStatus.Ok(true))
    assertTrue(low.contains("low-memory kill report supported: yes"))
    assertTrue(low.contains("LOW_MEMORY"))
  }

  // The line is the OS's own answer, never inferred from which reasons the rows happen to show.
  @Test
  fun theLowMemoryReportLineFollowsTheOsAnswerNotTheRows() {
    val lowRow = snapshot(exits = listOf(row(1, 1)))
    val noRow = snapshot()
    assertTrue(ExitRecordFormat.render(header, utc, noRow, ExitsStatus.Ok(true)).contains("supported: yes"))
    assertTrue(ExitRecordFormat.render(header, utc, lowRow, ExitsStatus.Ok(false)).contains("supported: no"))
    assertTrue(ExitRecordFormat.render(header, utc, lowRow, ExitsStatus.Ok(null)).contains("supported: unknown"))
    assertTrue(ExitRecordFormat.render(header, utc, noRow, ExitsStatus.NotRead).contains("supported: unknown"))
    assertTrue(ExitRecordFormat.render(header, utc, noRow, ExitsStatus.Unavailable("X")).contains("supported: unknown"))
  }

  @Test
  fun pssAndRssRoundTripAndAnOlderLineWithoutThemReadsAsNull() {
    val row = ExitRow(t = 9, pid = 5, reason = 3, status = 0, importance = 400, proc = "p", desc = "d", seen = 2, pss = 1234, rss = 5678)
    val line = ExitRecordFormat.encodeExit(row)
    assertTrue(line.endsWith("pss=1234 rss=5678"))
    assertEquals(row, ExitRecordFormat.parseExit(line))
    val older = "t=9 pid=5 reason=3 status=0 imp=400 proc=p desc=d seen=2"
    assertEquals(row.copy(pss = null, rss = null), ExitRecordFormat.parseExit(older))
    assertEquals(row.copy(pss = null, rss = null), ExitRecordFormat.parseExit(ExitRecordFormat.encodeExit(row.copy(pss = null, rss = null))))
    assertNull(ExitRecordFormat.parseExit("$older pss=x"))
    assertTrue(ExitRecordFormat.render(header, utc, snapshot(exits = listOf(row)), ExitsStatus.Ok(true)).contains("pssKb=1234 rssKb=5678"))
  }

  @Test
  fun disabledRingsAreListedWithTheirReason() {
    val text = ExitRecordFormat.render(
      header, utc, snapshot(disabled = mapOf("marks" to "write failed (IOException)")), ExitsStatus.Ok()
    )
    assertTrue(text.contains("marks disabled: write failed (IOException)"))
  }

  @Test
  fun aTimeIsShownInTheGivenZoneWithItsOffset() {
    val midnightUtc = GregorianCalendar(utc).apply { clear(); set(2026, 11, 11, 0, 0, 0) }.timeInMillis
    val text = ExitRecordFormat.render(
      header, TimeZone.getTimeZone("Asia/Seoul"), snapshot(losses = listOf(loss.copy(t = midnightUtc))), ExitsStatus.Ok()
    )
    assertTrue(text, text.contains("2026-12-11T09:00:00.000+09:00"))
    assertTrue(text.contains("decision=RELAUNCH"))
  }

  private fun m(s: Long, k: Int, e: Long, t: Long, p: Int = 3, u: Long? = 450L) =
    ExitMark(t = t, e = e, p = p, s = s, c = 3, k = k, u = u, l = 1_000L, d = 0)

  @Test
  fun theDerivedLineTakesTheHighestSequenceOfTheLossProcessAndAgesItFromTheElapsedClock() {
    val marks = listOf(
      m(s = 1, k = 0, e = 1_000, t = 900_000),
      m(s = 2, k = 1, e = 2_000, t = 800_000),
      // The wall clock stepped back: this later mark has the earlier time.
      m(s = 3, k = 0, e = 2_500, t = 100),
      m(s = 4, k = 8, e = 2_900, t = 50),
      m(s = 9, k = 1, e = 100, t = 999_999, p = 2)
    )
    val text = ExitRecordFormat.render(header, utc, snapshot(marks = marks, losses = listOf(loss.copy(p = 3, e = 3_000))), ExitsStatus.Ok())
    val derived = text.lines().first { it.contains("last mark:") }
    assertTrue(derived, derived.contains("start call 3, 500 ms before the loss, heap 45%"))
    assertTrue(derived.contains("[call was running]"))
    assertFalse(derived.contains("stopped-unstarted"))
  }

  @Test
  fun anEndMarkJustBeforeTheLossIsFlaggedAndDroppedMarksMakeTheLineUnreliable() {
    val marks = listOf(m(s = 1, k = 1, e = 2_000, t = 1))
    val near = ExitRecordFormat.render(header, utc, snapshot(marks = marks, losses = listOf(loss.copy(e = 6_999, md = 0))), ExitsStatus.Ok())
    assertTrue(near.contains("[call had just ended]"))
    val far = ExitRecordFormat.render(header, utc, snapshot(marks = marks, losses = listOf(loss.copy(e = 7_000, md = 2))), ExitsStatus.Ok())
    assertFalse(far.contains("[call had just ended]"))
    assertTrue(far.contains("[2 marks dropped: may be unreliable]"))
  }

  @Test
  fun aLossWithoutAMarkOfItsProcessSaysSo() {
    val text = ExitRecordFormat.render(header, utc, snapshot(marks = listOf(m(1, 0, 1, 1, p = 1)), losses = listOf(loss)), ExitsStatus.Ok())
    assertTrue(text.contains("last mark: none in this process"))
  }

  // ---- bridge mode key ----

  // A mark line exactly as the build before the bm key wrote it.
  private val oldMarkPayload = "t=1700000000000 e=4000 p=3 s=7 c=2 k=1 u=450 l=1000 d=4"

  private fun markPayloadWith(bm: String) = "$oldMarkPayload bm=$bm"

  private fun roundTrip(payload: String): ExitMark? =
    ExitRecordFormat.parseMark(payloadOf(ExitRecordFormat.encodeLine(payload)))

  @Test
  fun aMarkLineWithTheListenerOrLegacyCodeRendersItsBridgeMode() {
    val listener = roundTrip(markPayloadWith("L"))!!
    val legacy = roundTrip(markPayloadWith("G"))!!.copy(p = 4)
    assertEquals(BridgeMode.LISTENER, listener.bm)
    assertEquals(BridgeMode.LEGACY, legacy.bm)
    val text = ExitRecordFormat.render(header, utc, snapshot(marks = listOf(listener, legacy)), ExitsStatus.Ok())
    assertTrue(text, text.contains("p=3 s=7 call=2 ran heap=450/1000 dropped=4 bridge=listener\n"))
    assertTrue(text, text.contains("p=4 s=7 call=2 ran heap=450/1000 dropped=4 bridge=legacy\n"))
  }

  @Test
  fun aMarkLineWrittenBeforeTheBridgeModeKeyReadsAndRendersAsItDid() {
    val parsed = roundTrip(oldMarkPayload)!!
    assertNull(parsed.bm)
    assertEquals(mark, parsed)
    assertEquals(oldMarkPayload, ExitRecordFormat.encodeMark(parsed))
    val text = ExitRecordFormat.render(header, utc, snapshot(marks = listOf(parsed)), ExitsStatus.Ok())
    assertTrue(text, text.contains("p=3 s=7 call=2 ran heap=450/1000 dropped=4\n"))
    assertFalse(text.contains("bridge="))
  }

  @Test
  fun theWrittenMarkLineEndsWithTheModeCodeAndRoundTrips() {
    assertEquals("$oldMarkPayload bm=L", ExitRecordFormat.encodeMark(mark.copy(bm = BridgeMode.LISTENER)))
    assertEquals("$oldMarkPayload bm=G", ExitRecordFormat.encodeMark(mark.copy(bm = BridgeMode.LEGACY)))
    for (mode in BridgeMode.values()) {
      assertEquals(mark.copy(bm = mode), roundTrip(ExitRecordFormat.encodeMark(mark.copy(bm = mode))))
    }
    assertEquals("t=1 e=2 p=3 s=4 c=5 k=1 u=- l=- bm=L", ExitRecordFormat.encodeMark(ExitMark(1, 2, 3, 4, 5, 1, null, null, 0, BridgeMode.LISTENER)))
  }

  @Test
  fun anUnknownBridgeModeValueIsIgnoredAndTheLineIsNotDamaged() {
    val header = ExitRecordFormat.headerBytes(RING_MARKS)
    for (value in listOf("X", "", "listener", "l", "LG")) {
      val parsed = roundTrip(markPayloadWith(value))
      assertNotNull(value, parsed)
      assertNull(value, parsed!!.bm)
      val segment = ExitRecordFormat.parseSegment(
        header + ExitRecordFormat.encodeLine(markPayloadWith(value)), RING_MARKS, ExitRecordFormat::parseMark
      )
      assertEquals(value, 1, segment.items.size)
      assertEquals(value, 0, segment.damaged)
      val text = ExitRecordFormat.render(this.header, utc, snapshot(marks = segment.items), ExitsStatus.Ok())
      assertFalse(value, text.contains("bridge="))
    }
  }

  @Test
  fun aBridgeModeCodeEditedAfterWritingFailsTheLineCheck() {
    val line = String(ExitRecordFormat.encodeLine(markPayloadWith("L")), Charsets.UTF_8).removeSuffix("\n")
    assertNull(ExitRecordFormat.decodeLine(line.removeSuffix("L") + "G"))
    val bytes = ExitRecordFormat.headerBytes(RING_MARKS) + (line.removeSuffix("L") + "G\n").toByteArray()
    val segment = ExitRecordFormat.parseSegment(bytes, RING_MARKS, ExitRecordFormat::parseMark)
    assertEquals(0, segment.items.size)
    assertEquals(1, segment.damaged)
  }

  // The reader of the build before the key ignores a key it does not know; this is the same rule for the fields it reads.
  @Test
  fun theFieldsAnOlderReaderUsesAreUnchangedByTheBridgeModeKey() {
    val parsed = roundTrip(markPayloadWith("G"))!!
    assertEquals(mark, parsed.copy(bm = null))
  }

  // ---- renderer stalls ----

  private fun stallLine(payload: String): ExitStall? =
    ExitRecordFormat.parseStall(payloadOf(ExitRecordFormat.encodeLine(payload)))

  @Test
  fun aStallLineIsWrittenInOneFixedKeyOrderAndRoundTrips() {
    val stall = ExitStall(t = 1000L, e = 500L, p = 2, k = 0, n = 1)
    assertEquals("t=1000 e=500 p=2 k=0 n=1", ExitRecordFormat.encodeStall(stall))
    assertEquals(stall, stallLine(ExitRecordFormat.encodeStall(stall)))
    val again = ExitStall(t = 5000L, e = 4500L, p = 2, k = 1, n = 3)
    assertEquals("t=5000 e=4500 p=2 k=1 n=3", ExitRecordFormat.encodeStall(again))
    assertEquals(again, stallLine(ExitRecordFormat.encodeStall(again)))
  }

  @Test
  fun theStallKindCodesAreTheOnesTheLinesStore() {
    assertEquals(0, STALL_KIND_UNRESPONSIVE)
    assertEquals(1, STALL_KIND_RESPONSIVE)
  }

  @Test
  fun anUnknownStallKindReadsAndRendersByNumberAndIsNotDamage() {
    val parsed = stallLine("t=1 e=2 p=3 k=7 n=1")
    assertEquals(ExitStall(1L, 2L, 3, 7, 1), parsed)
    val text = ExitRecordFormat.render(header, utc, snapshot(stalls = listOf(parsed!!)), ExitsStatus.Ok())
    assertTrue(text, text.contains("p=3 kind7\n"))
  }

  @Test
  fun aStallLineMissingAKeyOrCarryingABadValueOrABadCrcIsDamaged() {
    val good = "t=1 e=2 p=3 k=0 n=1"
    assertNotNull(ExitRecordFormat.parseStall(good))
    assertNull(ExitRecordFormat.parseStall("t=1 e=2 p=3 k=0"))
    assertNull(ExitRecordFormat.parseStall("t=1 e=2 p=3 n=1"))
    assertNull(ExitRecordFormat.parseStall("t=1 e=2 p=3 k=0 n=x"))
    assertNull(ExitRecordFormat.parseStall("t=1 e=2 p=3 k=y n=1"))
    assertEquals(ExitStall(1L, 2L, 3, 0, 1), ExitRecordFormat.parseStall("$good future=zz"))
    val line = String(ExitRecordFormat.encodeLine(good), Charsets.UTF_8).removeSuffix("\n")
    val bytes = ExitRecordFormat.headerBytes(RING_STALLS) + (line.removeSuffix("1") + "2\n").toByteArray()
    val segment = ExitRecordFormat.parseSegment(bytes, RING_STALLS, ExitRecordFormat::parseStall)
    assertEquals(0, segment.items.size)
    assertEquals(1, segment.damaged)
  }

  @Test
  fun theStallSectionListsNewestFirstWithItsKindsAndReportCounts() {
    val stalls = listOf(
      ExitStall(t = 100L, e = 50L, p = 1, k = 0, n = 1),
      ExitStall(t = 1000L, e = 500L, p = 2, k = 0, n = 1),
      ExitStall(t = 5000L, e = 4500L, p = 2, k = 1, n = 3)
    )
    val text = ExitRecordFormat.render(header, utc, snapshot(stalls = stalls), ExitsStatus.Ok())
    assertTrue(text, text.contains("renderer unresponsive (3):"))
    val again = text.indexOf("1970-01-01T00:00:05.000Z p=2 responsive again, 3 reports\n")
    val first = text.indexOf("1970-01-01T00:00:01.000Z p=2 unresponsive\n")
    val older = text.indexOf("1970-01-01T00:00:00.100Z p=1 unresponsive\n")
    assertTrue(text, again >= 0 && first > again && older > first)
    assertFalse(text.contains(" ms after"))
  }

  @Test
  fun aResponsiveStallLineSaysOneReportInTheSingularAndAnyOtherCountInThePlural() {
    fun lineFor(n: Int) = ExitRecordFormat.render(
      header, utc, snapshot(stalls = listOf(ExitStall(1_000L, 1L, 2, 1, n))), ExitsStatus.Ok()
    )
    assertTrue(lineFor(1).contains("p=2 responsive again, 1 report\n"))
    assertTrue(lineFor(0).contains("p=2 responsive again, 0 reports\n"))
    assertTrue(lineFor(2).contains("p=2 responsive again, 2 reports\n"))
  }

  @Test
  fun theStallSectionSitsBetweenTheLossesAndTheMarks() {
    val text = ExitRecordFormat.render(header, utc, snapshot(), ExitsStatus.Ok())
    val losses = text.indexOf("losses (0):")
    val stalls = text.indexOf("renderer unresponsive (0):")
    val marks = text.indexOf("marks (0):")
    assertTrue(text, text.indexOf("exit reasons (0):") in 0 until losses)
    assertTrue(text, stalls > losses && marks > stalls)
  }

  @Test
  fun theDamagedAndTornListNamesTheStallRing() {
    val text = ExitRecordFormat.render(
      header, utc, snapshot(damaged = mapOf("stalls" to 2), torn = mapOf("stalls" to 1)), ExitsStatus.Ok()
    )
    assertTrue(text, text.contains("stalls damaged=2 torn=1"))
  }
}
