package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// K-T33: the end decision, row by row, from attempt-end-vectors.json.
class SchedAttemptEndTest {
  private fun vectors(): List<JsonObj> {
    val root = SchedJson.parse(javaClass.getResourceAsStream("/sched/attempt-end-vectors.json")!!.readBytes()) as JsonObj
    return (root["cases"] as JsonArr).items.map { it as JsonObj }
  }

  private fun int(o: JsonObj, name: String): Int? = o.num(name)?.toLongOrNull()?.toInt()

  private fun framingOf(o: JsonObj): Framing? = when (o.str("framing")) {
    "LENGTH" -> Framing.Length(o.num("length")!!.toLongOrNull()!!)
    "CHUNKED" -> Framing.Chunked
    "CLOSE" -> Framing.Close
    null -> null
    else -> throw AssertionError("unknown framing")
  }

  private fun resultOf(o: JsonObj): TransportResult = when (o.str("kind")) {
    "NotConnected" -> TransportResult.NotConnected(o.str("code")!!)
    "NoHead" -> TransportResult.NoHead(o.str("code")!!)
    "SelfStopped" -> TransportResult.SelfStopped(StopPoint.valueOf(o.str("point")!!), int(o, "status"), framingOf(o), o.num("bytes")!!.toLongOrNull()!!)
    "Body" -> TransportResult.Body(int(o, "status")!!, framingOf(o)!!, o.num("bytes")!!.toLongOrNull()!!, BodyEnd.valueOf(o.str("end")!!), o.str("code"))
    else -> throw AssertionError("unknown result kind")
  }

  // Exhaustive over the sealed type: a new variant stops this from compiling until it has a vector kind.
  private fun kindOf(r: TransportResult): String = when (r) {
    is TransportResult.NotConnected -> "NotConnected"
    is TransportResult.NoHead -> "NoHead"
    is TransportResult.SelfStopped -> "SelfStopped"
    is TransportResult.Body -> "Body"
  }

  @Test
  fun everyVectorGivesItsEndRecord() {
    val cases = vectors()
    assertTrue(cases.size >= 40)
    for (c in cases) {
      val result = resultOf(c["result"] as JsonObj)
      val end = SchedAttemptEnd.of(result, (c["stopSet"] as JsonBool).value)
      val name = c.str("name")
      assertEquals(name, c.str("outcome"), end.outcome)
      assertEquals(name, int(c, "status"), end.status)
      assertEquals(name, c.str("detail"), end.detail)
      assertEquals(name, c.str("error"), end.error)
    }
  }

  // The file covers every sealed variant, every stop point, every body end and every MINUS_ONE framing, each
  // in both cause columns, so a variant added later fails here before it can ship unmapped.
  @Test
  fun theVectorsCoverEveryVariantInBothCauseColumns() {
    val seen = HashSet<String>()
    for (c in vectors()) {
      val result = resultOf(c["result"] as JsonObj)
      val stop = (c["stopSet"] as JsonBool).value
      val tag = when (result) {
        is TransportResult.NotConnected -> "NotConnected"
        is TransportResult.NoHead -> "NoHead"
        is TransportResult.SelfStopped -> "SelfStopped:" + result.point.name
        is TransportResult.Body -> "Body:" + result.end.name + if (result.end == BodyEnd.MINUS_ONE) ":" + result.framing.javaClass.simpleName else ""
      }
      seen.add("$tag/$stop")
    }
    val expected = ArrayList<String>()
    for (stop in listOf(true, false)) {
      expected.add("NotConnected/$stop")
      expected.add("NoHead/$stop")
      for (p in StopPoint.values()) expected.add("SelfStopped:${p.name}/$stop")
      for (f in listOf("Length", "Chunked", "Close")) expected.add("Body:MINUS_ONE:$f/$stop")
      for (e in listOf(BodyEnd.ERROR, BodyEnd.CAP, BodyEnd.STORE_FAIL)) expected.add("Body:${e.name}/$stop")
    }
    for (e in expected) assertTrue("no vector for $e", e in seen)
  }

  // INV-7d: a complete body is done under a cause; a bare -1 is complete only for close framing with no cause.
  @Test
  fun aCompleteBodyIsDoneUnderACauseAndAnUnframedMinusOneIsNot() {
    val length = TransportResult.Body(200, Framing.Length(4), 4, BodyEnd.MINUS_ONE)
    val chunked = TransportResult.Body(200, Framing.Chunked, 4, BodyEnd.MINUS_ONE)
    val close = TransportResult.Body(200, Framing.Close, 4, BodyEnd.MINUS_ONE)
    assertEquals("done", SchedAttemptEnd.of(length, true).outcome)
    assertEquals("done", SchedAttemptEnd.of(chunked, true).outcome)
    assertEquals("done", SchedAttemptEnd.of(close, false).outcome)
    assertEquals("stopped", SchedAttemptEnd.of(close, true).outcome)
  }

  // A self-stop is never done, whatever the framing and whether or not the record reads set.
  @Test
  fun aSelfStopIsNeverDone() {
    for (point in StopPoint.values()) {
      for (framing in listOf(Framing.Length(5), Framing.Chunked, Framing.Close, null)) {
        for (stop in listOf(false, true)) {
          val end = SchedAttemptEnd.of(TransportResult.SelfStopped(point, 200, framing, 5), stop)
          assertEquals("stopped", end.outcome)
          assertNull(end.status)
        }
      }
    }
  }

  // The failure class never wins over a cause (MK-65).
  @Test
  fun aCauseDecidesBeforeTheFailureClass() {
    val error = TransportResult.Body(200, Framing.Length(9), 1, BodyEnd.ERROR, "io")
    assertEquals("failed", SchedAttemptEnd.of(error, false).outcome)
    assertEquals("stopped", SchedAttemptEnd.of(error, true).outcome)
  }

  @Test
  fun theCostOfEachVariantFollowsTheStopPoint() {
    assertEquals(0L, SchedAttemptEnd.cost(null, 1500))
    assertEquals(0L, SchedAttemptEnd.cost(TransportResult.NotConnected("connect"), 1500))
    assertEquals(1500L, SchedAttemptEnd.cost(TransportResult.NoHead("io"), 1500))
  }
}
