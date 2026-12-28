package io.github.yor42.risutanium

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// The two-phase sweep, report-once outcomes, prune and the owner classification.
class SchedSweepTest {
  private lateinit var kit: SchedKit

  @Before
  fun setUp() {
    kit = SchedKit()
    kit.arm(slots = listOf(T_K1 to T_S1, T_K1B to T_S1B))
  }

  @After
  fun tearDown() {
    kit.close()
  }

  private fun sweep(now: Long = T_S1 + 10_000): SweepResult = kit.claims.sweep(now)

  // A claim of another process: the same files, a state with an empty live set.
  private fun restarted(incarnation: String = kit.incarnation): SchedState =
    SchedState(kit.fs, kit.root.path.replace('\\', '/'), { null }, kit.clock, incarnation, CountingLock())

  private fun withResolver(resolver: RecordVerdictResolver): SchedState {
    val state = restarted()
    state.registerVerdictResolver(resolver)
    return state
  }

  // B2-T3: a sweep right after a grant leaves it.
  @Test
  fun aSweepRightAfterAGrantLeavesTheClaim() {
    val granted = kit.grant()
    val before = kit.claimsBytes()
    assertEquals(0, sweep().converted)
    assertArrayEquals(before, kit.claimsBytes())
    assertEquals("claimed", kit.row(granted.claimKey).str("state"))
  }

  // B2-T3: a stranded row of this incarnation (not live) and a row of an earlier incarnation convert
  // once to failed: interrupted and are never granted again.
  @Test
  fun strandedAndEarlierIncarnationRowsConvertOnceAndAreNeverRegranted() {
    val stranded = kit.grant(slotKey = T_K1, slotAt = T_S1)
    val earlier = kit.claims.claim(SchedOwner(SCHED_HOST_JOB, "OLD", "job-9"), "a", T_K1B, T_S1B, "r1", "h", T_S1B + 1000) as ClaimResult.Granted
    val result = restarted().claims.sweep(T_S1B + 2000)
    assertEquals(2, result.converted)
    for (key in listOf(stranded.claimKey, earlier.claimKey)) {
      assertEquals("failed", kit.row(key).str("state"))
      assertEquals("interrupted", kit.row(key).str("reason"))
      assertEquals(T_S1B + 2000, kit.row(key).num("at")!!.toLongOrNull())
    }
    val again = restarted().claims.sweep(T_S1B + 3000)
    assertEquals(0, again.converted)
    kit.clock.t = T_S1 + 3000
    assertEquals(SCHED_CODE_RESOLVED, (kit.claim() as ClaimResult.Refused).code)
  }

  // B2-T3w: SUCCESS recovers, OTHER and no resolver fail, UNKNOWN and a throwing resolver keep the claim.
  @Test
  fun theResolverVerdictDecidesTheConversion() {
    val a = kit.grant(slotKey = T_K1, slotAt = T_S1)
    val b = kit.claims.claim(SchedOwner(SCHED_HOST_JOB, "OLD", "j"), "a", T_K1B, T_S1B, "r1", "h", T_S1B + 1000) as ClaimResult.Granted
    val verdicts = mapOf(a.claimKey to RecordVerdict.SUCCESS, b.claimKey to RecordVerdict.UNKNOWN)
    val seen = ArrayList<SweepCandidate>()
    val state = withResolver { c -> seen.add(c); verdicts.getValue(c.claimKey) }
    assertEquals(1, state.claims.sweep(T_S1B + 2000).converted)
    assertEquals("done", kit.row(a.claimKey).str("state"))
    assertEquals("recovered", kit.row(a.claimKey).str("reason"))
    assertEquals("claimed", kit.row(b.claimKey).str("state"))
    assertEquals(2, seen.size)
    assertEquals(1L, seen.first { it.claimKey == a.claimKey }.attempt)
    assertEquals(SchedRecordKey.of("a", T_K1, T_S1, 1), seen.first { it.claimKey == a.claimKey }.recordKey)
    // A resolver that throws keeps the claim.
    val throwing = withResolver { throw IllegalStateException("boom") }
    assertEquals(0, throwing.claims.sweep(T_S1B + 3000).converted)
    assertEquals("claimed", kit.row(b.claimKey).str("state"))
    // OTHER, and no resolver at all, fail it.
    val other = withResolver { RecordVerdict.OTHER }
    assertEquals(1, other.claims.sweep(T_S1B + 4000).converted)
    assertEquals("failed", kit.row(b.claimKey).str("state"))
  }

  @Test
  fun withNoResolverAnAbandonedClaimReadsOther() {
    val a = kit.grant()
    assertEquals(1, restarted().claims.sweep(T_S1 + 5000).converted)
    assertEquals("failed", kit.row(a.claimKey).str("state"))
    assertEquals("interrupted", kit.row(a.claimKey).str("reason"))
  }

  // B2-T3w, MB26, B2-T27: the resolver runs without the store lock.
  @Test
  fun theResolverIsCalledWithoutTheStoreLock() {
    kit.grant()
    val lock = CountingLock()
    val state = SchedState(kit.fs, kit.root.path.replace('\\', '/'), { null }, kit.clock, kit.incarnation, lock)
    val heldDuringCall = ArrayList<Boolean>()
    state.registerVerdictResolver(RecordVerdictResolver { heldDuringCall.add(lock.isHeldByCurrentThread); RecordVerdict.OTHER })
    assertEquals(1, state.claims.sweep(T_S1 + 5000).converted)
    assertEquals(listOf(false), heldDuringCall)
  }

  // B2-T3w, MB25: a row that changed between the phases is not converted.
  @Test
  fun aRowChangedBetweenThePhasesIsNotConverted() {
    val a = kit.grant()
    val cases = listOf<Pair<String, (JsonObj) -> Unit>>(
      "attempt" to { row -> row["attempt"] = JsonNum.of(2) },
      "recordKey" to { row -> row["recordKey"] = JsonStr("other-key") },
      "owner" to { row -> row["owner"] = SchedOwner(SCHED_HOST_JOB, "OLD", "job-2").toJson() },
      "settled" to { row -> row["state"] = JsonStr("done") }
    )
    for ((name, change) in cases) {
      kit.rewriteClaims { doc -> doc.obj("claims")!!.obj(a.claimKey)!!.let { row ->
        row["state"] = JsonStr("claimed")
        row["attempt"] = JsonNum.of(1)
        row["recordKey"] = JsonStr(SchedRecordKey.of("a", T_K1, T_S1, 1))
        row["owner"] = kit.job.toJson()
        row.members.remove("reason")
      } }
      val state = withResolver { _ ->
        kit.rewriteClaims { doc -> change(doc.obj("claims")!!.obj(a.claimKey)!!) }
        RecordVerdict.OTHER
      }
      val result = state.claims.sweep(T_S1 + 5000)
      assertEquals(name, 0, result.converted)
      val state2 = kit.row(a.claimKey).str("state")
      assertTrue(name, state2 == "claimed" || state2 == "done")
      assertNull(name, kit.row(a.claimKey).str("reason"))
    }
  }

  // B2-T3w: a row that is no longer abandoned when phase 3 runs (its page instance registered meanwhile)
  // is not converted.
  @Test
  fun aRowThatBecameLiveBetweenThePhasesIsNotConverted() {
    val owner = SchedOwner(SCHED_HOST_PAGE, kit.incarnation, "page-1")
    val a = kit.grant(owner = owner)
    val state = restarted()
    state.registerVerdictResolver(RecordVerdictResolver { RecordVerdict.UNKNOWN })
    assertEquals(0, state.claims.registerPageInstance("page-2", T_S1 + 3000).converted)
    assertEquals("claimed", kit.row(a.claimKey).str("state"))
    state.registerVerdictResolver(RecordVerdictResolver {
      state.claims.registerPageInstance("page-1", T_S1 + 4000)
      RecordVerdict.OTHER
    })
    assertEquals(0, state.claims.sweep(T_S1 + 5000).converted)
    assertEquals("claimed", kit.row(a.claimKey).str("state"))
  }

  // B2-T3: terminal rows are untouched, and a sweep with nothing to do writes nothing.
  @Test
  fun terminalRowsAreUntouchedAndNothingToDoWritesNothing() {
    val a = kit.grant()
    assertTrue(kit.claims.settle(a.claimKey, kit.job, "done", null, 0).ok)
    val before = kit.claimsBytes()
    kit.fs.log.clear()
    assertEquals(0, restarted().claims.sweep(T_S1 + 9000).converted)
    assertArrayEquals(before, kit.claimsBytes())
    assertTrue(kit.fs.log.none { it.startsWith("write:") || it.startsWith("rename:") })
  }

  // B2-T3: outcomes are reported once; a claimed row is not an outcome; ack ignores claimed and unknown keys.
  @Test
  fun outcomesAreReportedOnceAndAckIgnoresClaimedRows() {
    val a = kit.grant(slotKey = T_K1, slotAt = T_S1)
    val b = kit.claims.claim(SchedOwner(SCHED_HOST_JOB, "OLD", "j"), "a", T_K1B, T_S1B, "r1", "h", T_S1B + 1000) as ClaimResult.Granted
    assertTrue(kit.claims.listOutcomes().isEmpty())
    assertEquals(2, restarted().claims.sweep(T_S1B + 2000).converted)
    val outcomes = kit.claims.listOutcomes()
    assertEquals(2, outcomes.size)
    val one = outcomes.first { it.claimKey == b.claimKey }
    assertEquals("a", one.id)
    assertEquals(T_K1B, one.slot)
    assertEquals(T_S1B, one.slotAt)
    assertEquals("failed", one.state)
    assertEquals("interrupted", one.reason)
    assertEquals(T_S1B + 2000, one.at)
    val before = kit.claimsBytes()
    assertEquals(AckResult.OK, kit.claims.ackOutcomes(listOf("unknown|key|1")))
    assertArrayEquals(before, kit.claimsBytes())
    assertEquals(AckResult.OK, kit.claims.ackOutcomes(listOf(b.claimKey)))
    assertEquals(listOf(a.claimKey), kit.claims.listOutcomes().map { it.claimKey })
    assertEquals(AckResult.OK, kit.claims.ackOutcomes(listOf(a.claimKey, b.claimKey)))
    assertTrue(kit.claims.listOutcomes().isEmpty())
    assertEquals(true, (kit.row(a.claimKey)["reported"] as JsonBool).value)
  }

  // An ack never marks a claimed row reported.
  @Test
  fun anAckLeavesAClaimedRowAlone() {
    val a = kit.grant()
    val before = kit.claimsBytes()
    assertEquals(AckResult.OK, kit.claims.ackOutcomes(listOf(a.claimKey)))
    assertArrayEquals(before, kit.claimsBytes())
    assertNull(kit.row(a.claimKey)["reported"])
  }

  @Test
  fun anAckThatFailsToWriteAnswersIoAndLeavesTheFile() {
    val a = kit.grant()
    kit.clock.t = T_S1 + 2000
    assertTrue(kit.claims.settle(a.claimKey, kit.job, "done", null, 0).ok)
    val before = kit.claimsBytes()
    kit.fs.failRename = { it.endsWith(SCHED_CLAIMS_FILE) }
    assertEquals(AckResult.IO, kit.claims.ackOutcomes(listOf(a.claimKey)))
    assertArrayEquals(before, kit.claimsBytes())
    assertEquals(1, kit.claims.listOutcomes().size)
  }

  // B2-T3: prune drops reported terminal rows older than eight days; unreported, younger and unknown rows stay, and so
  // does the newest row of an id, which alone says that its slot was dealt with.
  @Test
  fun pruneDropsOnlyOldReportedTerminalRows() {
    val a = kit.grant(slotKey = T_K1, slotAt = T_S1)
    kit.clock.t = T_S1 + 2000
    assertTrue(kit.claims.settle(a.claimKey, kit.job, "done", null, 0).ok)
    kit.rewriteClaims { doc ->
      val rows = doc.obj("claims")!!
      fun terminal(state: String, at: Long, reported: Boolean?): JsonObj {
        val r = JsonObj()
        r["id"] = JsonStr("p")
        r["slot"] = JsonStr(T_K0)
        r["slotAt"] = JsonNum.of(1)
        r["state"] = JsonStr(state)
        r["at"] = JsonNum.of(at)
        if (reported != null) r["reported"] = JsonBool(reported)
        return r
      }
      rows["old-reported"] = terminal("done", 1000, true)
      rows["old-unreported"] = terminal("failed", 1000, null)
      rows["old-reported-false"] = terminal("failed", 1000, false)
      rows["young-reported"] = terminal("done", T_S1 + 1000, true)
      rows["unknown-state"] = terminal("weird", 1000, true)
      rows["edge-reported"] = terminal("skipped", T_S1 + 9000 - SCHED_REPORTED_KEEP_MS, true)
      rows["just-over"] = terminal("missed", T_S1 + 9000 - SCHED_REPORTED_KEEP_MS - 1, true)
      rows["newest"] = terminal("done", 1000, true).also { it["slotAt"] = JsonNum.of(2) }
    }
    val result = kit.claims.prune(T_S1 + 9000)
    assertEquals(2, result.pruned)
    val keys = kit.rows().keys()
    assertFalse("old-reported" in keys)
    assertFalse("just-over" in keys)
    assertEquals(listOf(a.claimKey, "old-unreported", "old-reported-false", "young-reported", "unknown-state", "edge-reported", "newest"), keys)
    assertEquals(0, kit.claims.prune(T_S1 + 9000).pruned)
    // The sweep prunes in the same pass.
    kit.rewriteClaims { doc -> doc.obj("claims")!!.members.remove("young-reported") }
    kit.rewriteClaims { doc ->
      val r = doc.obj("claims")!!.obj("edge-reported")!!
      r["at"] = JsonNum.of(5)
    }
    assertEquals(1, sweep(T_S1 + 9000).pruned)
    assertFalse("edge-reported" in kit.rows().keys())
  }

  // With no limit on a late start, a one-time run that was done and told long ago does not run again.
  @Test
  fun aOneTimeRunIsNotRepeatedAfterItsRowGrewOld() {
    kit.arm(caps = """{"lateMinutes":0}""")
    val a = kit.grant()
    kit.clock.t = T_S1 + 2000
    assertTrue(kit.claims.settle(a.claimKey, kit.job, "done", null, 0).ok)
    assertEquals(AckResult.OK, kit.claims.ackOutcomes(listOf(a.claimKey)))
    val later = T_S1 + 30 * T_DAY
    kit.clock.t = later
    sweep(later)
    assertEquals(null, kit.state.withStoreLock { SchedTarget.pick(kit.state, later) })
    assertEquals(SCHED_CODE_RESOLVED, (kit.claim(now = later) as ClaimResult.Refused).code)
  }

  // B2-T3: page rows. None registered: kept. The registered instance: kept. Another instance of this
  // incarnation: abandoned once a page registered. An earlier incarnation: abandoned.
  @Test
  fun pageRowsAreAbandonedOnlyAfterAPageInstanceRegisters() {
    val p1 = SchedOwner(SCHED_HOST_PAGE, kit.incarnation, "page-1")
    val old = SchedOwner(SCHED_HOST_PAGE, "OLD", "page-0")
    val a = kit.grant(slotKey = T_K1, slotAt = T_S1, owner = p1)
    val b = kit.claims.claim(old, "a", T_K1B, T_S1B, "r1", "h", T_S1B + 1000) as ClaimResult.Granted
    assertTrue(kit.claims.liveKeys().isEmpty())
    // No page registered: the same-incarnation row is pending (kept); the earlier incarnation converts.
    assertEquals(1, kit.claims.sweep(T_S1B + 2000).converted)
    assertEquals("claimed", kit.row(a.claimKey).str("state"))
    assertEquals("failed", kit.row(b.claimKey).str("state"))
    // The row's own instance registers: kept.
    assertEquals(0, kit.claims.registerPageInstance("page-1", T_S1B + 3000).converted)
    assertEquals("claimed", kit.row(a.claimKey).str("state"))
    // A new page instance registers: the old instance's claim is abandoned.
    assertEquals(1, kit.claims.registerPageInstance("page-2", T_S1B + 4000).converted)
    assertEquals("failed", kit.row(a.claimKey).str("state"))
  }

  // Foreign host rows of this incarnation are kept; a malformed owner is abandoned.
  @Test
  fun aForeignHostIsKeptAndAMalformedOwnerIsAbandoned() {
    val foreign = SchedOwner("desktop", kit.incarnation, "d1")
    val a = kit.grant(slotKey = T_K1, slotAt = T_S1, owner = foreign)
    val b = kit.claims.claim(kit.job, "a", T_K1B, T_S1B, "r1", "h", T_S1B + 1000) as ClaimResult.Granted
    kit.rewriteClaims { doc ->
      val owner = JsonObj()
      owner["host"] = JsonNum.of(1)
      doc.obj("claims")!!.obj(b.claimKey)!!["owner"] = owner
    }
    assertEquals(1, kit.claims.sweep(T_S1B + 2000).converted)
    assertEquals("claimed", kit.row(a.claimKey).str("state"))
    assertEquals("failed", kit.row(b.claimKey).str("state"))
  }

  // Unknown members of the file and of a row survive a sweep that rewrites it.
  @Test
  fun unknownMembersSurviveASweepRewrite() {
    val a = kit.grant()
    kit.rewriteClaims { doc ->
      doc["future"] = SchedJson.parseText("""{"n":[0.10,1e400]}""")!!
      doc.obj("claims")!!.obj(a.claimKey)!!["extra"] = JsonStr("한")
    }
    assertEquals(1, restarted().claims.sweep(T_S1 + 5000).converted)
    val text = String(kit.claimsBytes()!!, Charsets.UTF_8)
    assertTrue(text.contains("\"future\":{\"n\":[0.10,1e400]}"))
    assertTrue(text.contains("\"extra\":\"한\""))
  }
}
