package io.github.yor42.risutanium

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// The send gate (noteAttempt), settle and the cancel marks, over the real due and claims ops.
class SchedGateTest {
  private lateinit var kit: SchedKit
  private lateinit var key: String

  @Before
  fun setUp() {
    kit = SchedKit()
    kit.arm()
    key = kit.grant().claimKey
  }

  @After
  fun tearDown() {
    kit.close()
  }

  private fun dayTokens(): Long = kit.claimsTree().obj("day")!!.num("tokens")!!.toLongOrNull()!!
  private fun attempt(): Long = kit.row(key).num("attempt")!!.toLongOrNull()!!
  private fun gate(n: Long, used: Long = 0, owner: SchedOwner = kit.job): GateResult = kit.claims.noteAttempt(key, owner, n, used)

  // B2-T3g: n = 1 confirms the grant, writes nothing and does not read the day.
  @Test
  fun attemptOneConfirmsWithoutWritingAndWithoutReadingTheDay() {
    val before = kit.claimsBytes()
    assertTrue(gate(1).ok)
    assertArrayEquals(before, kit.claimsBytes())
    kit.rewriteClaims { it["day"] = JsonStr("unreadable") }
    val damaged = kit.claimsBytes()
    kit.fs.log.clear()
    assertTrue(gate(1).ok)
    assertArrayEquals(damaged, kit.claimsBytes())
    assertTrue(kit.fs.log.isEmpty())
  }

  // B2-T3g, B2-T3k: n = 2 writes attempt 2 and its key, plus attempt 1's tokens, before it answers.
  @Test
  fun attemptTwoWritesTheAttemptKeyAndTokensBeforeAnsweringOk() {
    assertTrue(gate(2, 250).ok)
    assertEquals(2L, attempt())
    assertEquals(SchedRecordKey.of("a", T_K1, T_S1, 2), kit.row(key).str("recordKey"))
    assertEquals(250L, dayTokens())
    // Grant key and attempt-2 key differ.
    assertTrue(SchedRecordKey.of("a", T_K1, T_S1, 1) != SchedRecordKey.of("a", T_K1, T_S1, 2))
    assertTrue(gate(3, 100).ok)
    assertEquals(SchedRecordKey.of("a", T_K1, T_S1, 3), kit.row(key).str("recordKey"))
    assertEquals(350L, dayTokens())
  }

  // B2-T3g: a repeat, a skip or a nonsense n is stale and writes nothing.
  @Test
  fun staleAttemptNumbersAreRefusedWithoutAWrite() {
    assertTrue(gate(2).ok)
    val before = kit.claimsBytes()
    for (n in listOf(1L, 2L, 4L, 0L, -1L, 100L)) {
      val r = gate(n)
      assertFalse("n=$n", r.ok)
      assertEquals("n=$n", SCHED_CODE_STALE, r.code)
    }
    assertArrayEquals(before, kit.claimsBytes())
  }

  // B2-T3g: with the daily token cap reached only the day is written and the attempt is kept.
  @Test
  fun theTokenCapWritesTheDayOnlyAndKeepsTheAttempt() {
    kit.sync("""{"caps":{"tokensPerDay":1000}}""")
    val r = gate(2, 1000)
    assertEquals(SCHED_CODE_CAP_TOKENS, r.code)
    assertEquals(1L, attempt())
    assertEquals(SchedRecordKey.of("a", T_K1, T_S1, 1), kit.row(key).str("recordKey"))
    assertEquals(1000L, dayTokens())
  }

  // B2-T3g: a malformed day refuses n >= 2 and nothing is written.
  @Test
  fun aMalformedDayRefusesAttemptTwoWithoutAWrite() {
    kit.rewriteClaims { it["day"] = JsonStr("x") }
    val before = kit.claimsBytes()
    assertEquals(SCHED_CODE_DAY_UNREADABLE, gate(2, 5).code)
    assertArrayEquals(before, kit.claimsBytes())
  }

  // B2-T3g: a mark from each cancel source refuses every attempt as cancelled and writes nothing; a
  // following settle adds attempt 1's tokens once.
  @Test
  fun everyCancelSourceClosesTheGateWithoutAWrite() {
    val sources = listOf<(SchedKit) -> Unit>(
      { k -> assertTrue(k.sync("""{"entries":{"a":null}}""") is SyncResult.Ok) },
      { k -> assertTrue(k.sync("""{"switch":{"on":false}}""") is SyncResult.Ok) },
      { k -> assertTrue(k.sync("""{"cancel":["a"]}""") is SyncResult.Ok) },
      { k -> assertEquals(ClearResult.OK, k.state.due.clear()) }
    )
    val causes = listOf("delete", "switch-off", "stop", "restore")
    for ((index, source) in sources.withIndex()) {
      val k = SchedKit()
      try {
        k.arm()
        val claimKey = k.grant().claimKey
        source(k)
        assertEquals(causes[index], k.row(claimKey).obj("cancel")!!.str("cause"))
        val before = k.claimsBytes()
        for (n in listOf(1L, 2L)) {
          val r = k.claims.noteAttempt(claimKey, k.job, n, 500)
          assertFalse(r.ok)
          assertEquals(causes[index] + " n=" + n, SCHED_CODE_CANCELLED, r.code)
        }
        assertArrayEquals(causes[index], before, k.claimsBytes())
        assertTrue(k.claims.settle(claimKey, k.job, "failed", "stopped", 40).ok)
        assertEquals(40L, k.claimsTree().obj("day")!!.num("tokens")!!.toLongOrNull())
        assertEquals("stopped", k.row(claimKey).str("reason"))
      } finally {
        k.close()
      }
    }
  }

  // MS16, B2-T6: tokens reach the day through noteAttempt and settle once per attempt, never doubled.
  @Test
  fun tokensAreCountedOncePerAttempt() {
    assertTrue(gate(2, 100).ok)
    assertTrue(gate(3, 200).ok)
    kit.clock.t += 1000
    assertTrue(kit.claims.settle(key, kit.job, "done", null, 300).ok)
    assertEquals(600L, dayTokens())
  }

  // B2-T3: only the owner of a claimed row passes the gate or settles it.
  @Test
  fun anotherOwnerOrAnUnknownKeyIsNotOwned() {
    val other = SchedOwner(SCHED_HOST_JOB, kit.incarnation, "job-2")
    val before = kit.claimsBytes()
    for (owner in listOf(other, SchedOwner(SCHED_HOST_JOB, "INC2", "job-1"), SchedOwner(SCHED_HOST_PAGE, kit.incarnation, "job-1"))) {
      assertEquals(SCHED_CODE_NOT_OWNED, gate(2, 0, owner).code)
      assertEquals(SCHED_CODE_NOT_OWNED, gate(1, 0, owner).code)
    }
    assertEquals(SCHED_CODE_NOT_OWNED, kit.claims.noteAttempt("nope", kit.job, 1, 0).code)
    assertArrayEquals(before, kit.claimsBytes())
    kit.claims.settle(key, other, "done", null, 0)
    assertArrayEquals(before, kit.claimsBytes())
    assertEquals("claimed", kit.row(key).str("state"))
  }

  // MB24: a refused settle still drops the live key inside its lock hold.
  @Test
  fun aRefusedSettleStillDropsTheLiveKeyInsideItsHold() {
    val other = SchedOwner(SCHED_HOST_JOB, kit.incarnation, "job-2")
    assertTrue(kit.claims.isLive(key))
    val seen = ArrayList<Boolean>()
    kit.lock.beforeRelease = { seen.add(kit.claims.isLive(key)) }
    assertEquals(SCHED_CODE_NOT_OWNED, kit.claims.settle(key, other, "done", null, 0).code)
    kit.lock.beforeRelease = null
    assertEquals(listOf(false), seen)
    assertFalse(kit.claims.isLive(key))
    assertEquals("claimed", kit.row(key).str("state"))
  }

  // B2-T3: a settled row is terminal; a second settle or a gate call finds it not owned and rewrites nothing.
  @Test
  fun settleNeverRewritesATerminalRow() {
    assertTrue(kit.claims.settle(key, kit.job, "done", null, 10).ok)
    assertFalse(kit.claims.isLive(key))
    val before = kit.claimsBytes()
    assertEquals(SCHED_CODE_NOT_OWNED, kit.claims.settle(key, kit.job, "failed", "error", 99).code)
    assertEquals(SCHED_CODE_NOT_OWNED, gate(1).code)
    assertEquals(SCHED_CODE_NOT_OWNED, gate(2).code)
    assertArrayEquals(before, kit.claimsBytes())
    assertEquals("done", kit.row(key).str("state"))
    assertNull(kit.row(key).str("reason"))
  }

  @Test
  fun settleRefusesAStateThatIsNotTerminal() {
    assertEquals(SCHED_CODE_BAD_STATE, kit.claims.settle(key, kit.job, "claimed", null, 0).code)
    assertEquals("claimed", kit.row(key).str("state"))
    assertFalse(kit.claims.isLive(key))
  }

  // B2-T5n (b): a failure at the rename keeps the row claimed and the live key dropped.
  @Test
  fun aFailedSettleWriteDropsTheLiveKeyAndKeepsTheRowClaimed() {
    val before = kit.claimsBytes()
    kit.fs.failRename = { it.endsWith(SCHED_CLAIMS_FILE) }
    assertEquals(SCHED_CODE_IO, kit.claims.settle(key, kit.job, "done", null, 0).code)
    assertFalse(kit.claims.isLive(key))
    assertArrayEquals(before, kit.claimsBytes())
  }

  // B2-T5n (a): a failed gate write answers io and keeps the attempt.
  @Test
  fun aFailedAttemptTwoWriteAnswersIoAndKeepsTheFile() {
    val before = kit.claimsBytes()
    kit.fs.failRename = { it.endsWith(SCHED_CLAIMS_FILE) }
    assertEquals(SCHED_CODE_IO, gate(2, 5).code)
    assertArrayEquals(before, kit.claimsBytes())
    assertEquals(1L, attempt())
  }

  // B2-T3: noteAttempt and settle after a sweep refuse: the sweep converted an abandoned row.
  @Test
  fun afterASweepConvertedTheRowTheGateAndSettleRefuse() {
    // A restart: a second state over the same files, same incarnation, empty live set.
    val restarted = SchedState(kit.fs, kit.root.path.replace('\\', '/'), { null }, kit.clock, kit.incarnation, CountingLock())
    assertEquals(1, restarted.claims.sweep(T_S1 + 5000).converted)
    assertEquals("failed", kit.row(key).str("state"))
    val before = kit.claimsBytes()
    assertEquals(SCHED_CODE_NOT_OWNED, gate(2).code)
    assertEquals(SCHED_CODE_NOT_OWNED, gate(1).code)
    assertEquals(SCHED_CODE_NOT_OWNED, kit.claims.settle(key, kit.job, "done", null, 0).code)
    assertArrayEquals(before, kit.claimsBytes())
    assertEquals("interrupted", kit.row(key).str("reason"))
  }
}
