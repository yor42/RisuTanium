package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// K-T10: the token carry, from token-carry-vectors.json: each result variant's cost, and each sequence run
// through the real sender, the real claims gate and the real day counter.
class SchedTokenCarryTest {
  private fun vectors(): JsonObj =
    SchedJson.parse(javaClass.getResourceAsStream("/sched/token-carry-vectors.json")!!.readBytes()) as JsonObj

  private fun long(o: JsonObj, name: String): Long = o.num(name)!!.toLongOrNull()!!

  private fun resultOf(name: String, status: Int?): TransportResult? {
    val parts = name.split(':')
    return when (parts[0]) {
      "NoCall" -> null
      "NotConnected" -> TransportResult.NotConnected("connect")
      "NoHead" -> TransportResult.NoHead("io")
      "SelfStopped" -> TransportResult.SelfStopped(StopPoint.valueOf(parts[1]), status, Framing.Length(100), 3)
      "Body" -> TransportResult.Body(status ?: 200, Framing.Length(100), 3, BodyEnd.valueOf(parts[1]), "io")
      else -> throw AssertionError("unknown result $name")
    }
  }

  @Test
  fun everyVariantCostsWhatItsRuleSays() {
    val root = vectors()
    val t = long(root, "t")
    assertEquals(long(root, "promptTokensEstimate") + long(root, "maxTokens"), t)
    val variants = (root["variants"] as JsonArr).items.map { it as JsonObj }
    assertEquals(11, variants.size)
    for (v in variants) {
      val name = v.str("result")!!
      assertEquals(name, long(v, "cost"), SchedAttemptEnd.cost(resultOf(name, 200), t))
    }
  }

  @Test
  fun everySequenceCarriesItsTokensThroughTheSender() {
    val sequences = (vectors()["sequences"] as JsonArr).items.map { it as JsonObj }
    assertTrue(sequences.size >= 12)
    for (s in sequences) {
      val name = s.str("name")!!
      val attempts = (s["attempts"] as JsonArr).items.map { (it as JsonStr).value }
      val statuses = (s["statuses"] as JsonArr).items.map { (it as? JsonNum)?.toLongOrNull()?.toInt() }
      val gateAfterLast = s.str("gateAfterLast")
      val capped = gateAfterLast == "cap-tokens"
      val kit = SenderKit(caps = if (capped) "{\"tokensPerDay\":1000}" else null)
      try {
        val held = ArrayList<OutboxRecord>()
        attempts.forEachIndexed { i, a ->
          if (a == "NoCall") {
            held.add(kit.ob.open(kit.key((i + 1).toLong())))
          } else {
            kit.transport.then { c ->
              when (val r = resultOf(a, statuses[i])) {
                is TransportResult.Body -> if (r.end == BodyEnd.MINUS_ONE) c.complete(statuses[i]!!) else r
                else -> r!!
              }
            }
          }
        }
        if (gateAfterLast == "cancelled") {
          kit.beforeGate = { n -> if (n == attempts.size + 1L) kit.mark() }
        }
        val before = s.num("dayBefore")?.toLongOrNull() ?: 0L
        if (before > 0) {
          kit.sched.rewriteClaims { doc -> doc.obj("day")!!["tokens"] = JsonNum.of(before) }
        }
        val out = kit.send()
        val expectedGates = ArrayList<Pair<Long, Long>>()
        expectedGates.add(1L to 0L)
        (s["gateCarried"] as JsonArr).items.forEachIndexed { i, c -> expectedGates.add((i + 2L) to (c as JsonNum).toLongOrNull()!!) }
        assertEquals("$name gates", expectedGates, kit.gates.toList())
        assertEquals("$name settle", long(s, "settleUsed"), out.usedTokens)
        kit.sched.claims.settle(kit.claimKey, kit.sched.job, out.state, out.reason, out.usedTokens)
        val day = kit.sched.claimsTree().obj("day")!!
        assertEquals("$name day", before + long(s, "dayTotal"), day.num("tokens")!!.toLongOrNull())
        for (h in held) h.close()
      } finally {
        kit.close()
      }
    }
  }
}
