package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

// K-T5, K-T23: the attempt verdict table and its shared vectors; the token-carry vector file's own
// arithmetic (its consumer, the sender, is a later stage).
class SchedVerdictTest {
  private fun vectors(name: String): JsonObj {
    val stream = javaClass.getResourceAsStream("/sched/$name")
    assertNotNull("$name is a test resource", stream)
    return SchedJson.parse(stream!!.readBytes()) as JsonObj
  }

  private fun cases(file: JsonObj, member: String): List<JsonObj> = (file[member] as JsonArr).items.map { it as JsonObj }

  private fun stateOf(name: String): OutboxState? = when (name) {
    "none" -> null
    else -> OutboxState.valueOf(name.uppercase())
  }

  private fun intOrNull(c: JsonObj, name: String): Int? = c.num(name)?.toLongOrNull()?.toInt()

  private fun str(c: JsonObj, name: String): String? = (c[name] as? JsonStr)?.value

  // K-T5 (MK-35, 36, 37): every vector gives its row, class and settle reason.
  @Test
  fun everyVerdictVectorGivesItsRowClassAndReason() {
    val all = cases(vectors("attempt-verdict-vectors.json"), "cases")
    assertTrue(all.size >= 30)
    for (c in all) {
      val verdict = SchedVerdict.of(stateOf(c.str("state")!!), str(c, "outcome"), intOrNull(c, "status"), str(c, "detail"), str(c, "reason"))
      val name = c.str("name")!!
      assertEquals(name, c.str("row"), verdict.row)
      assertEquals(name, c.str("class"), verdict.cls.name.lowercase())
      assertEquals(name, c.str("settleReason"), verdict.reason)
    }
  }

  @Test
  fun theVectorsCoverEveryRowAndTheNamedStatuses() {
    val all = cases(vectors("attempt-verdict-vectors.json"), "cases")
    assertEquals((1..12).map { "V$it" }.toSet(), all.map { it.str("row")!! }.toSet())
    val statuses = all.filter { c -> c.str("outcome") == "done" }.map { intOrNull(it, "status") }.toSet()
    for (s in listOf(199, 200, 201, 299, 300, 302, 402, 428, 429, 500, 503, 529, 530, null)) assertTrue("status $s", s in statuses)
  }

  // MK-36: only 429, 503 and 529 are retried; V4 retries too; nothing else does.
  @Test
  fun onlyTheNamedStatusesAndAConnectFailureRetry() {
    for (status in 100..599) {
      val retry = SchedVerdict.of(OutboxState.TERMINAL, "done", status, null, null).cls == VerdictClass.RETRY
      assertEquals("status $status", status == 429 || status == 503 || status == 529, retry)
    }
    assertEquals(VerdictClass.RETRY, SchedVerdict.of(OutboxState.TERMINAL, "failed", null, "transport", null).cls)
    for (detail in listOf(null, "body-too-large", "body-not-stored")) {
      assertTrue(SchedVerdict.of(OutboxState.TERMINAL, "failed", null, detail, null).cls != VerdictClass.RETRY)
    }
    assertTrue(SchedVerdict.of(OutboxState.TERMINAL, "failed", 200, "transport", null).cls != VerdictClass.RETRY)
    assertTrue(SchedVerdict.of(OutboxState.TERMINAL, "stopped", null, null, null).cls != VerdictClass.RETRY)
  }

  // K-T23: the function is total over every state, outcome, status and detail, including values the reader
  // never produces, and only V1 is a success.
  @Test
  fun theVerdictIsTotal() {
    val outcomes = listOf(null, "done", "failed", "stopped", "paused", "")
    val statuses = listOf(null, -1, 0, 199, 200, 299, 300, 429, 503, 529, 530, 65535)
    val details = listOf(null, "transport", "body-too-large", "body-not-stored", "weird")
    val rows = HashSet<String>()
    for (state in listOf<OutboxState?>(null) + OutboxState.values().toList()) {
      for (outcome in outcomes) for (status in statuses) for (detail in details) {
        for (reason in listOf<String?>(null, "exists")) {
          val v = SchedVerdict.of(state, outcome, status, detail, reason)
          assertTrue(v.row.matches(Regex("V([1-9]|1[0-2])")))
          assertTrue(v.reason.isNotEmpty())
          rows.add(v.row)
          assertEquals(v.row == "V1", v.cls == VerdictClass.SUCCESS)
          if (state != OutboxState.TERMINAL) assertTrue(v.cls != VerdictClass.SUCCESS)
        }
      }
    }
    assertEquals((1..12).map { "V$it" }.toSet(), rows)
  }

  @Test
  fun theListingOverloadReadsStateOutcomeStatusAndDetailOnly() {
    val listing = OutboxListing("k", OutboxState.TERMINAL, outcome = "done", status = 503, blob = "ignored", error = "io")
    assertEquals("V2", SchedVerdict.of(listing, null).row)
    assertEquals("http 503", SchedVerdict.of(listing, null).reason)
    assertEquals("V12", SchedVerdict.of(null, "io").row)
    assertEquals("record (io)", SchedVerdict.of(null, "io").reason)
    assertEquals("prepare", SchedVerdict.of(null, null).reason)
  }

  // The token-carry file is internally consistent with its stated rule (INV-13): its costs and carried
  // amounts add up to the day total, and an attempt that never reached the wire adds nothing.
  @Test
  fun theTokenCarryVectorsFollowTheirOwnRule() {
    val file = vectors("token-carry-vectors.json")
    val t = file.num("promptTokensEstimate")!!.toLongOrNull()!! + file.num("maxTokens")!!.toLongOrNull()!!
    assertEquals(t, file.num("t")!!.toLongOrNull())
    val free = setOf("NoCall", "NotConnected", "SelfStopped:BEFORE_CONNECT", "SelfStopped:BEFORE_WRITE")
    val variants = cases(file, "variants")
    assertEquals(11, variants.size)
    for (v in variants) assertEquals(v.str("result"), if (v.str("result") in free) 0L else t, v.num("cost")!!.toLongOrNull())
    val cost = variants.associate { it.str("result")!! to it.num("cost")!!.toLongOrNull()!! }
    for (s in cases(file, "sequences")) {
      val attempts = (s["attempts"] as JsonArr).items.map { (it as JsonStr).value }
      val costs = attempts.map { cost.getValue(it) }
      val carried = (s["gateCarried"] as JsonArr).items.map { (it as JsonNum).toLongOrNull()!! }
      val after = (s["gateAfterLast"] as? JsonStr)?.value
      val settle = s.num("settleUsed")!!.toLongOrNull()!!
      val name = s.str("name")
      assertEquals(name, costs.dropLast(1) + (if (after != null) listOf(costs.last()) else emptyList()), carried)
      val added = costs.dropLast(1).sum() + (if (after == "cap-tokens") costs.last() else 0L)
      assertEquals(name, added + settle, s.num("dayTotal")!!.toLongOrNull())
      assertEquals(name, costs.sum(), s.num("dayTotal")!!.toLongOrNull())
      assertEquals(name, if (after == "cap-tokens") 0L else costs.last(), settle)
    }
  }
}
