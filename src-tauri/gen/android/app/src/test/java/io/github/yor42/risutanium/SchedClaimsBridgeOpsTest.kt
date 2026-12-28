package io.github.yor42.risutanium

import java.io.File
import java.util.Base64
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// Runs every task on the caller, so a request is answered before run() returns.
private class OpsWorker : SchedWorker {
  override fun post(task: () -> Unit): Boolean {
    task()
    return true
  }
}

// The claims and outbox operations as the page reaches them: toCommand parses the call, the production
// bridge (no `syncOpen`) answers it, over a real SchedState with the one SchedOutbox of the process and a
// real file system. The arming helpers are the SchedKit's, which writes the same files.
private class OpsKit {
  val kit = SchedKit()
  private val dir = kit.root.path.replace('\\', '/')
  val outbox = SchedOutbox(FaultOutboxFs(), SchedOutbox.rootUnder(dir), kit.incarnation, { kit.clock.t })
  val state = SchedState(
    kit.fs,
    dir,
    { text -> try { Base64.getDecoder().decode(text) } catch (e: IllegalArgumentException) { null } },
    kit.clock,
    kit.incarnation,
    kit.lock,
    outbox
  )
  val logs = ArrayList<String>()
  var stateProvider: () -> SchedState? = { state }
  val bridge = SchedBridge({ stateProvider() }, { OpsWorker() }, { }, { }, { logs.add(it) })
  private var nextId = 1

  fun call(method: String, vararg args: Any?): JsonObj {
    val command = toCommand("sched", method, args.toList(), nextId++) as BridgeCommand.SchedCommand
    var reply: String? = null
    bridge.run(command) { reply = it }
    return SchedJson.parseText(reply!!) as JsonObj
  }

  fun register(instance: String = "p1") {
    state.registerPageInstance(instance)
  }

  // Arms entry "a", registers the page and grants the first slot through the bridge.
  fun grantThroughBridge(instance: String = "p1"): String {
    kit.arm()
    register(instance)
    kit.clock.t = T_S1 + 1000
    val reply = call("claim", instance, "a", T_K1, T_S1, "r1", "h")
    assertTrue(reply.toString(), isOk(reply))
    return reply.str("claimKey")!!
  }

  fun finishDone(key: String, body: ByteArray, status: Int = 200) {
    (outbox.open(key, "{\"target\":\"t\"}") as OutboxOpen.Opened).record.use { record ->
      val sink = record.openBody()
      assertEquals(BodyResult.OK, sink.write(body, 0, body.size))
      assertEquals(BodyResult.OK, sink.finish())
      assertTrue(record.writeEnd(OutboxEnd("done", status, null, null, "visible")))
    }
  }

  fun rootEntries(): List<String> = kit.root.list()!!.toList()

  fun close() = kit.close()
}

private fun isOk(reply: JsonObj): Boolean = (reply["ok"] as JsonBool).value

private fun codeOf(reply: JsonObj): String? = if (isOk(reply)) null else reply.str("code")

// K-T17, K-T21, K-T28, K-T29 (bridge half) and the claims and outbox operations of the bridge (R7).
class SchedClaimsBridgeOpsTest {
  private lateinit var ops: OpsKit

  @Before
  fun setUp() {
    ops = OpsKit()
  }

  @After
  fun tearDown() {
    ops.close()
  }

  private fun resource(path: String): ByteArray {
    val stream = javaClass.getResourceAsStream("/sched/$path")
    assertNotNull("$path is a test resource", stream)
    return stream!!.readBytes()
  }

  // ---- recordOutcome vectors (K-T17) ----

  private fun plantFrom(kit: SchedKit, planted: JsonObj) {
    val installId = (kit.state.store.installState() as InstallState.Ready).id
    val raw = planted.str("raw")
    if (raw != null) {
      kit.plantClaims(raw.replace("@INSTALL@", installId))
      return
    }
    val doc = JsonObj()
    doc["v"] = JsonNum(planted.num("v")!!.lexeme)
    doc["installId"] = JsonStr(installId)
    doc["claims"] = planted["rows"]!!
    planted["day"]?.let { doc["day"] = it }
    kit.plantClaims(SchedJson.stringify(doc))
  }

  // K-T17: every vector. MK-55 (switch-off ignored) and MK-56 (resolved ignored) each turn a case red.
  @Test
  fun everyRecordOutcomeVectorHolds() {
    val file = SchedJson.parse(resource("record-outcome-vectors.json")) as JsonObj
    val owner = SchedOwner.read(file.obj("owner"))!!
    val now = file.num("now")!!.toLongOrNull()!!
    val cases = (file["cases"] as JsonArr).items.map { it as JsonObj }
    assertTrue(cases.size >= 20)
    for (case in cases) {
      val name = case.str("name")!!
      val local = OpsKit()
      try {
        val kit = local.kit
        when (case.str("install")) {
          "on" -> kit.arm()
          "off" -> kit.arm(switchOn = false)
          else -> Unit
        }
        case.obj("claims")?.let { plantFrom(kit, it) }
        if ((case["faultWrite"] as? JsonBool)?.value == true) kit.fs.failWrite = { it.endsWith("$SCHED_CLAIMS_FILE.tmp") }
        val before = kit.claimsBytes()?.toList()
        kit.clock.t = now
        val call = case.obj("call")!!
        val result = local.state.claims.recordOutcome(
          owner,
          call.str("id")!!,
          call.str("slot")!!,
          call.num("slotAt")!!.toLongOrNull()!!,
          call.str("state")!!,
          call.str("reason")!!,
          now
        )
        val expect = case.obj("expect")!!
        assertEquals("$name: code", expect.str("code"), result.code)
        assertEquals("$name: ok", expect.str("code") == null, result.ok)
        val after = kit.claimsBytes()?.toList()
        if ((expect["written"] as JsonBool).value) {
          assertNotEquals("$name: the file changed", before, after)
          val tree = kit.claimsTree()
          val row = kit.row(expect.str("rowKey")!!)
          assertEquals("$name: row", SchedJson.stringify(expect["row"]!!), SchedJson.stringify(row))
          expect["members"]?.let { assertEquals("$name: members", (it as JsonArr).items.map { m -> (m as JsonStr).value }, tree.keys()) }
          expect["rowKeys"]?.let { assertEquals("$name: rows", (it as JsonArr).items.map { m -> (m as JsonStr).value }, kit.rows().keys()) }
          assertEquals("$name: day", expect["day"]?.let { SchedJson.stringify(it) }, tree["day"]?.let { SchedJson.stringify(it) })
        } else {
          assertEquals("$name: the file is unchanged", before, after)
        }
        if (case.str("install") == "none") assertFalse("$name: nothing created", File(kit.state.store.dir).exists())
      } finally {
        local.close()
      }
    }
  }

  // ---- claim, owner (K-T28, K-T29 bridge half) ----

  // K-T28 (MK-33): the owner is built natively. The row names the page host, this incarnation and the
  // registered instance, and no android-job claim joins the live set, even for an instance named like the job.
  @Test
  fun aBridgeClaimIsOwnedByThePageOfThisIncarnationAndNeverLive() {
    val key = ops.grantThroughBridge("p1")
    assertEquals("a|$T_K1|$T_S1", key)
    val row = ops.kit.row(key)
    assertEquals(SchedOwner(SCHED_HOST_PAGE, ops.kit.incarnation, "p1"), SchedOwner.read(row["owner"]))
    assertEquals(SchedRecordKey.of("a", T_K1, T_S1, 1), row.str("recordKey"))
    assertFalse(ops.state.claims.isLive(key))
    assertTrue(ops.state.claims.liveKeys().isEmpty())
  }

  @Test
  fun aPageInstanceNamedLikeTheJobStillGetsThePageHost() {
    ops.kit.arm()
    ops.register("android-job")
    ops.kit.clock.t = T_S1 + 1000
    val reply = ops.call("claim", "android-job", "a", T_K1, T_S1, "r1", "h")
    assertTrue(isOk(reply))
    val row = ops.kit.row(reply.str("claimKey")!!)
    assertEquals(SCHED_HOST_PAGE, row.obj("owner")!!.str("host"))
    assertTrue(ops.state.claims.liveKeys().isEmpty())
  }

  // K-T29 bridge half (MK-57): only the registered instance acts; another instance, or none registered,
  // is refused and writes nothing.
  @Test
  fun onlyTheRegisteredPageInstanceMayClaimOrRecord() {
    ops.kit.arm()
    ops.kit.clock.t = T_S1 + 1000
    assertEquals("not-owned", codeOf(ops.call("claim", "p1", "a", T_K1, T_S1, "r1", "h")))
    ops.register("p1")
    assertEquals("not-owned", codeOf(ops.call("claim", "p2", "a", T_K1, T_S1, "r1", "h")))
    assertEquals("not-owned", codeOf(ops.call("recordOutcome", "p2", "a", T_K1, T_S1, "skipped", "x")))
    assertNull(ops.kit.claimsBytes())
    assertTrue(isOk(ops.call("claim", "p1", "a", T_K1, T_S1, "r1", "h")))
  }

  // ---- liveRuns (K1, K4) ----

  private fun liveIds(reply: JsonObj): List<String> {
    assertTrue(reply.toString(), isOk(reply))
    return (reply["ids"] as JsonArr).items.map { (it as JsonStr).value }
  }

  // A job claim made on the bridge's own state, whose live set liveRuns reads (the kit's own state is another set).
  private fun jobGrant(slotKey: String = T_K1, slotAt: Long = T_S1): ClaimResult.Granted {
    ops.kit.clock.t = slotAt + 1000
    return ops.state.claims.claim(ops.kit.job, "a", slotKey, slotAt, "r1", "h", ops.kit.clock.t) as ClaimResult.Granted
  }

  // K1: a live job claim lists its schedule id once, however many slots it holds, and the list is empty after
  // the settle. A page-owned claim is never live, so it never appears.
  @Test
  fun liveRunsListsTheDistinctIdsOfLiveJobClaimsOnly() {
    ops.kit.arm(slots = listOf(T_K1 to T_S1, T_K1B to T_S1B))
    ops.register("p1")
    assertEquals(emptyList<String>(), liveIds(ops.call("liveRuns")))
    val granted = jobGrant()
    assertEquals(listOf("a"), liveIds(ops.call("liveRuns")))
    val second = jobGrant(T_K1B, T_S1B)
    assertEquals(listOf("a"), liveIds(ops.call("liveRuns")))
    assertTrue(ops.state.claims.settle(granted.claimKey, ops.kit.job, "done", null, 0).ok)
    assertEquals(listOf("a"), liveIds(ops.call("liveRuns")))
    assertTrue(ops.state.claims.settle(second.claimKey, ops.kit.job, "done", null, 0).ok)
    assertEquals(emptyList<String>(), liveIds(ops.call("liveRuns")))
  }

  @Test
  fun liveRunsNeverListsAPageOwnedClaim() {
    ops.grantThroughBridge("p1")
    assertEquals(emptyList<String>(), liveIds(ops.call("liveRuns")))
  }

  // A settle whose write fails drops the live key and leaves the row claimed; it is not listed.
  @Test
  fun liveRunsDoesNotListARunWhoseSettleWriteFailed() {
    ops.kit.arm()
    val granted = jobGrant()
    assertEquals(listOf("a"), liveIds(ops.call("liveRuns")))
    ops.kit.fs.failWrite = { it.endsWith("$SCHED_CLAIMS_FILE.tmp") }
    ops.state.claims.settle(granted.claimKey, ops.kit.job, "done", null, 0)
    ops.kit.fs.failWrite = null
    assertEquals("claimed", ops.kit.row(granted.claimKey).str("state"))
    assertEquals(emptyList<String>(), liveIds(ops.call("liveRuns")))
  }

  // K4: without an install the answer is an empty list and no file or directory is created.
  @Test
  fun liveRunsWithoutAnInstallAnswersEmptyAndCreatesNothing() {
    assertEquals(emptyList<String>(), liveIds(ops.call("liveRuns")))
    assertFalse(File(ops.kit.state.store.dir).exists())
  }

  // A second page instance abandons the first one's claim: the first instance can no longer settle it.
  @Test
  fun aSecondRegisteredInstanceTakesTheAuthorityAway() {
    val key = ops.grantThroughBridge("p1")
    ops.register("p2")
    assertEquals("not-owned", codeOf(ops.call("settle", key, "p1", "done", null, 0)))
    assertEquals("not-owned", codeOf(ops.call("noteAttempt", key, "p1", 1, 0)))
    val state = ops.call("claimState", key, "p1")
    assertFalse((state["owned"] as JsonBool).value)
    assertEquals("failed", ops.kit.row(key).str("state"))
  }

  @Test
  fun theRevIsOptionalAndTheArmHashIsNot() {
    ops.kit.arm()
    ops.register()
    ops.kit.clock.t = T_S1 + 1000
    assertEquals("unarmed", codeOf(ops.call("claim", "p1", "a", T_K1, T_S1, "r1", "wrong")))
    assertEquals("unarmed", codeOf(ops.call("claim", "p1", "a", T_K1, T_S1, "other-rev", "h")))
    assertTrue(isOk(ops.call("claim", "p1", "a", T_K1, T_S1, null, "h")))
  }

  @Test
  fun aFiveArgumentClaimHasNoRevAndIsGranted() {
    ops.kit.arm()
    ops.register()
    ops.kit.clock.t = T_S1 + 1000
    assertTrue(isOk(ops.call("claim", "p1", "a", T_K1, T_S1, "h")))
  }

  @Test
  fun aClaimRefusalPassesTheStoreCode() {
    ops.kit.arm(switchOn = false)
    ops.register()
    ops.kit.clock.t = T_S1 + 1000
    assertEquals("switch-off", codeOf(ops.call("claim", "p1", "a", T_K1, T_S1, "r1", "h")))
    ops.kit.arm()
    ops.kit.clock.t = T_S1 - 5
    assertEquals("future", codeOf(ops.call("claim", "p1", "a", T_K1, T_S1, "r1", "h")))
  }

  // ---- noteAttempt, claimState, settle (K-T21) ----

  @Test
  fun noteAttemptGatesAttemptOneAndRefusesAStaleNumber() {
    val key = ops.grantThroughBridge()
    assertTrue(isOk(ops.call("noteAttempt", key, "p1", 1, 0)))
    assertEquals("stale", codeOf(ops.call("noteAttempt", key, "p1", 3, 0)))
    assertEquals("not-owned", codeOf(ops.call("noteAttempt", "a|$T_K1|1", "p1", 1, 0)))
  }

  // K-T21 (MK-15b): a cancel mark written by the real due store reaches the page as the cause, in claimState
  // and in the gate's refusal.
  @Test
  fun aCancelMarkShowsItsCauseInClaimStateAndInTheGateRefusal() {
    val key = ops.grantThroughBridge()
    val before = ops.call("claimState", key, "p1")
    assertTrue((before["owned"] as JsonBool).value)
    assertEquals("claimed", before.str("state"))
    assertEquals(JsonNull, before["cancel"])
    ops.kit.sync("""{"switch":{"on":false}}""")
    val after = ops.call("claimState", key, "p1")
    assertTrue((after["owned"] as JsonBool).value)
    assertEquals("switch-off", after.str("cancel"))
    val gate = ops.call("noteAttempt", key, "p1", 1, 0)
    assertEquals("cancelled", codeOf(gate))
    assertEquals("switch-off", gate.str("cause"))
  }

  @Test
  fun claimStateIsAnAdvisoryReadThatWritesNothing() {
    val key = ops.grantThroughBridge()
    val bytes = ops.kit.claimsBytes()!!.toList()
    ops.kit.fs.log.clear()
    ops.call("claimState", key, "p1")
    ops.call("claimState", key, "p2")
    ops.call("claimState", "nope", "p1")
    assertEquals(bytes, ops.kit.claimsBytes()!!.toList())
    assertTrue(ops.kit.fs.log.isEmpty())
    val other = ops.call("claimState", key, "p2")
    assertFalse((other["owned"] as JsonBool).value)
    assertEquals(JsonNull, other["state"])
    assertEquals(JsonNull, other["cancel"])
  }

  @Test
  fun settleEndsTheClaimAndCarriesTheTokens() {
    val key = ops.grantThroughBridge()
    val settled = ops.call("settle", key, "p1", "done", null, 500)
    assertTrue(isOk(settled))
    val row = ops.kit.row(key)
    assertEquals("done", row.str("state"))
    assertEquals(500L, ops.kit.claimsTree().obj("day")!!.num("tokens")!!.toLongOrNull())
    val state = ops.call("claimState", key, "p1")
    assertFalse((state["owned"] as JsonBool).value)
    assertEquals("done", state.str("state"))
    assertEquals("not-owned", codeOf(ops.call("settle", key, "p1", "done", null, 0)))
  }

  @Test
  fun settleAcceptsSkippedAndMissedForAnOwnedRowAndRefusesOtherStates() {
    val key = ops.grantThroughBridge()
    assertEquals("bad-state", codeOf(ops.call("settle", key, "p1", "claimed", null, 0)))
    assertEquals("bad-state", codeOf(ops.call("settle", key, "p1", "weird", null, 0)))
    assertTrue(isOk(ops.call("settle", key, "p1", "skipped", "no-key", 0)))
    assertEquals("skipped", ops.kit.row(key).str("state"))
    assertEquals("no-key", ops.kit.row(key).str("reason"))
  }

  @Test
  fun settleIgnoresACancelMarkAndLeavesTheDecisionToThePage() {
    val key = ops.grantThroughBridge()
    ops.kit.sync("""{"switch":{"on":false}}""")
    assertTrue(isOk(ops.call("settle", key, "p1", "failed", "stopped", 0)))
    assertEquals("failed", ops.kit.row(key).str("state"))
  }

  // ---- recordOutcome through the bridge, listOutcomes, ack, resolveAbandoned ----

  @Test
  fun aRecordedOutcomeIsOwnerStampedListedAndAcked() {
    ops.kit.arm()
    ops.register()
    ops.kit.clock.t = T_S1 + 1000
    assertTrue(isOk(ops.call("recordOutcome", "p1", "a", T_K1, T_S1, "missed", "app-closed")))
    val row = ops.kit.row("a|$T_K1|$T_S1")
    assertEquals(SchedOwner(SCHED_HOST_PAGE, ops.kit.incarnation, "p1"), SchedOwner.read(row["owner"]))
    assertNull(ops.kit.claimsTree()["day"])
    val listed = ops.call("listOutcomes")
    val rows = (listed["rows"] as JsonArr).items.map { it as JsonObj }
    assertEquals(1, rows.size)
    assertEquals("a|$T_K1|$T_S1", rows[0].str("claimKey"))
    assertEquals("missed", rows[0].str("state"))
    assertEquals("app-closed", rows[0].str("reason"))
    assertEquals(T_S1 + 1000, rows[0].num("at")!!.toLongOrNull())
    assertTrue(isOk(ops.call("ack", "[\"a|$T_K1|$T_S1\"]")))
    assertTrue((ops.call("listOutcomes")["rows"] as JsonArr).items.isEmpty())
  }

  @Test
  fun aRecordOutcomeRefusalPassesTheCode() {
    ops.kit.arm()
    ops.register()
    ops.kit.clock.t = T_S1 + 1000
    assertEquals("bad-state", codeOf(ops.call("recordOutcome", "p1", "a", T_K1, T_S1, "done", "x")))
    assertTrue(isOk(ops.call("recordOutcome", "p1", "a", T_K1, T_S1, "skipped", "x")))
    assertEquals("resolved", codeOf(ops.call("recordOutcome", "p1", "a", T_K1, T_S1, "skipped", "x")))
    ops.kit.sync("""{"switch":{"on":false}}""")
    assertEquals("switch-off", codeOf(ops.call("recordOutcome", "p1", "a", T_K1B, T_S1B, "skipped", "x")))
  }

  // K9 (MK7): only the registered page instance may mark a row done by you; another instance, or none
  // registered, is refused not-owned and writes nothing. The answer carries `already`, and a refusal of the
  // claims op passes its code.
  @Test
  fun resolveByYouIsForTheRegisteredPageAndAnswersAlreadyOnARepeat() {
    ops.kit.arm()
    ops.kit.clock.t = T_S1 + 1000
    assertEquals("not-owned", codeOf(ops.call("resolveByYou", "p1", "a", T_K1, T_S1, "missed", "app-closed")))
    assertNull(ops.kit.claimsBytes())
    ops.register("p1")
    assertTrue(isOk(ops.call("recordOutcome", "p1", "a", T_K1, T_S1, "missed", "app-closed")))
    val before = ops.kit.claimsBytes()!!.toList()
    assertEquals("not-owned", codeOf(ops.call("resolveByYou", "p2", "a", T_K1, T_S1, "missed", "app-closed")))
    assertEquals(before, ops.kit.claimsBytes()!!.toList())
    assertEquals("changed", codeOf(ops.call("resolveByYou", "p1", "a", T_K1, T_S1, "skipped", "app-closed")))
    assertEquals("absent", codeOf(ops.call("resolveByYou", "p1", "b", T_K1, T_S1, "missed", "app-closed")))
    assertEquals(before, ops.kit.claimsBytes()!!.toList())
    val first = ops.call("resolveByYou", "p1", "a", T_K1, T_S1, "missed", "app-closed")
    assertTrue(first.toString(), isOk(first))
    assertFalse((first["already"] as JsonBool).value)
    val row = ops.kit.row("a|$T_K1|$T_S1")
    assertEquals("done", row.str("state"))
    assertEquals("by-you", row.str("reason"))
    assertEquals(SchedOwner(SCHED_HOST_PAGE, ops.kit.incarnation, "p1"), SchedOwner.read(row["owner"]))
    val again = ops.call("resolveByYou", "p1", "a", T_K1, T_S1, "missed", "app-closed")
    assertTrue(isOk(again))
    assertTrue((again["already"] as JsonBool).value)
    assertEquals("sched.resolveByYou", again.str("method"))
  }

  @Test
  fun resolveByYouTakesTheStoreLockOnceThroughTheBridge() {
    ops.kit.arm()
    ops.register()
    ops.kit.clock.t = T_S1 + 1000
    assertTrue(isOk(ops.call("recordOutcome", "p1", "a", T_K1, T_S1, "missed", "app-closed")))
    val before = ops.kit.lock.takes
    assertTrue(isOk(ops.call("resolveByYou", "p1", "a", T_K1, T_S1, "missed", "app-closed")))
    assertEquals(1, ops.kit.lock.takes - before)
  }

  @Test
  fun anAckWithABadTextChangesNothingAndAnswersOther() {
    ops.kit.arm()
    ops.register()
    ops.kit.clock.t = T_S1 + 1000
    ops.call("recordOutcome", "p1", "a", T_K1, T_S1, "skipped", "x")
    for (text in listOf("not json", "{}", "[1]", "[\"k\",2]")) assertEquals(text, "other", codeOf(ops.call("ack", text)))
    assertEquals(1, (ops.call("listOutcomes")["rows"] as JsonArr).items.size)
  }

  @Test
  fun resolveAbandonedSweepsWithTheResolverThenLists() {
    ops.kit.arm()
    ops.kit.clock.t = T_S1 + 1000
    ops.kit.grant(owner = SchedOwner(SCHED_HOST_JOB, "OLD-INCARNATION", "j"))
    val swept = ops.call("resolveAbandoned")
    assertTrue(isOk(swept))
    val rows = (swept["rows"] as JsonArr).items.map { it as JsonObj }
    assertEquals(1, rows.size)
    assertEquals("failed", rows[0].str("state"))
    assertEquals("interrupted", rows[0].str("reason"))
  }

  @Test
  fun resolveAbandonedReadsARecoveredReplyAsDone() {
    ops.kit.arm()
    ops.kit.clock.t = T_S1 + 1000
    ops.kit.grant(owner = SchedOwner(SCHED_HOST_JOB, "OLD-INCARNATION", "j"))
    ops.state.registerVerdictResolver(RecordVerdictResolver { RecordVerdict.SUCCESS })
    val rows = (ops.call("resolveAbandoned")["rows"] as JsonArr).items.map { it as JsonObj }
    assertEquals("done", rows.single().str("state"))
    assertEquals("recovered", rows.single().str("reason"))
  }

  // ---- snapshot ----

  @Test
  fun aSnapshotShowsTheArmOnlyForAMatchingHashAndTheNewestRow() {
    ops.kit.arm(slots = listOf(T_K1 to T_S1, T_K2 to T_S2))
    ops.kit.arm(id = "b", slots = listOf(T_K1B to T_S1B), hash = "h2")
    ops.register()
    ops.kit.clock.t = T_S1 + 1000
    val key = ops.call("claim", "p1", "a", T_K1, T_S1, "r1", "h").str("claimKey")!!
    assertTrue(isOk(ops.call("settle", key, "p1", "done", null, 0)))
    ops.kit.clock.t = T_S2 + 1000
    assertTrue(isOk(ops.call("recordOutcome", "p1", "a", T_K2, T_S2, "missed", "app-closed")))
    val reply = ops.call("snapshot", """[{"id":"a","armHash":"h"},{"id":"b","armHash":"WRONG"},{"id":"c","armHash":null}]""")
    assertTrue(isOk(reply))
    assertTrue((reply["switchOn"] as JsonBool).value)
    val caps = SchedCapsReader.of(null)
    val replyCaps = reply.obj("caps")!!
    assertEquals(caps.runsPerDay, replyCaps.num("runsPerDay")!!.toLongOrNull())
    assertEquals(caps.tokensPerDay, replyCaps.num("tokensPerDay")!!.toLongOrNull())
    assertEquals(listOf("replyTokens", "minutes", "runsPerDay", "tokensPerDay", "maxSchedules", "lateMinutes"), replyCaps.keys())
    val views = (reply["views"] as JsonArr).items.map { it as JsonObj }
    assertEquals(listOf("a", "b", "c"), views.map { it.str("id") })
    assertEquals(T_ARM, views[0].obj("arm")!!.num("at")!!.toLongOrNull())
    val entry = views[0].obj("entry")!!
    assertEquals(T_K2, entry.str("slot"))
    assertEquals(T_S2, entry.num("slotAt")!!.toLongOrNull())
    assertEquals("missed", entry.str("state"))
    assertEquals("app-closed", entry.str("reason"))
    assertEquals("p1", entry.obj("owner")!!.str("instance"))
    assertNull(entry["attempts"])
    assertEquals(JsonNull, views[1]["arm"])
    assertEquals(JsonNull, views[1]["entry"])
    assertEquals(JsonNull, views[2]["arm"])
  }

  @Test
  fun aSnapshotOfAClaimedRowCarriesItsAttempts() {
    val key = ops.grantThroughBridge()
    val entry = (ops.call("snapshot", """[{"id":"a","armHash":"h"}]""")["views"] as JsonArr).items.single().let { (it as JsonObj).obj("entry")!! }
    assertEquals("claimed", entry.str("state"))
    assertEquals(1L, entry.num("attempts")!!.toLongOrNull())
    assertNotNull(key)
  }

  @Test
  fun aSnapshotNeverWritesOrCreatesAFile() {
    ops.kit.arm()
    ops.kit.fs.log.clear()
    val before = ops.rootEntries().sorted()
    ops.call("snapshot", """[{"id":"a","armHash":"h"}]""")
    assertNull(ops.kit.claimsBytes())
    assertEquals(before, ops.rootEntries().sorted())
    assertTrue(ops.kit.fs.log.isEmpty())
  }

  @Test
  fun aSnapshotReadsARowItCannotUnderstandAsOpaque() {
    ops.kit.arm()
    ops.register()
    ops.kit.clock.t = T_S1 + 1000
    ops.call("claim", "p1", "a", T_K1, T_S1, "r1", "h")
    ops.kit.rewriteClaims { doc ->
      val rows = doc.obj("claims")!!
      val odd = JsonObj()
      odd["id"] = JsonStr("a")
      odd["slotAt"] = JsonStr("x")
      rows["a|zz|x"] = odd
    }
    val views = (ops.call("snapshot", """[{"id":"a","armHash":"h"}]""")["views"] as JsonArr).items
    val view = views.single() as JsonObj
    assertEquals(JsonStr("opaque"), view["entry"])
    assertEquals(T_ARM, view.obj("arm")!!.num("at")!!.toLongOrNull())
  }

  @Test
  fun anUnreadableClaimsFileMakesEveryViewOpaqueAndIsNotTouched() {
    ops.kit.arm()
    ops.kit.plantClaims("{not json")
    val bytes = ops.kit.claimsBytes()!!.toList()
    val view = (ops.call("snapshot", """[{"id":"a","armHash":"h"}]""")["views"] as JsonArr).items.single() as JsonObj
    assertEquals(JsonStr("opaque"), view["entry"])
    assertEquals(bytes, ops.kit.claimsBytes()!!.toList())
  }

  @Test
  fun aSnapshotWithABadItemAnswersOther() {
    ops.kit.arm()
    for (text in listOf("nope", "{}", "[1]", """[{"id":"a|b"}]""", """[{"id":"a","armHash":5}]""", """[{"armHash":"h"}]""")) {
      assertEquals(text, "other", codeOf(ops.call("snapshot", text)))
    }
  }

  // MC-17084: the number of schedules has no maximum, so a snapshot names any number of them.
  @Test
  fun aSnapshotOfManyItemsAnswersEveryOne() {
    ops.kit.arm()
    val many = (0 until 1000).joinToString(",", "[", "]") { """{"id":"e$it","armHash":null}""" }
    assertEquals(1000, (ops.call("snapshot", many)["views"] as JsonArr).items.size)
  }

  // ---- no install: refuse or read nothing and create nothing ----

  @Test
  fun withoutAnInstallEveryNewOperationRefusesOrReadsNothingAndCreatesNoFile() {
    ops.register()
    ops.kit.fs.log.clear()
    assertEquals("unarmed", codeOf(ops.call("claim", "p1", "a", T_K1, T_S1, "r1", "h")))
    assertEquals("not-owned", codeOf(ops.call("noteAttempt", "a|$T_K1|$T_S1", "p1", 1, 0)))
    assertFalse((ops.call("claimState", "a|$T_K1|$T_S1", "p1")["owned"] as JsonBool).value)
    assertEquals("not-owned", codeOf(ops.call("settle", "a|$T_K1|$T_S1", "p1", "done", null, 0)))
    assertEquals("switch-off", codeOf(ops.call("recordOutcome", "p1", "a", T_K1, T_S1, "skipped", "x")))
    assertEquals("absent", codeOf(ops.call("resolveByYou", "p1", "a", T_K1, T_S1, "missed", null)))
    val snapshot = ops.call("snapshot", """[{"id":"a","armHash":"h"}]""")
    assertFalse((snapshot["switchOn"] as JsonBool).value)
    val view = (snapshot["views"] as JsonArr).items.single() as JsonObj
    assertEquals(JsonNull, view["arm"])
    assertEquals(JsonNull, view["entry"])
    assertTrue((ops.call("listOutcomes")["rows"] as JsonArr).items.isEmpty())
    assertTrue(isOk(ops.call("ack", "[\"k\"]")))
    assertTrue((ops.call("resolveAbandoned")["rows"] as JsonArr).items.isEmpty())
    val list = ops.call("outboxList")
    assertTrue((list["items"] as JsonArr).items.isEmpty())
    assertEquals(JsonNull, list["next"])
    assertEquals("state", codeOf(ops.call("outboxRead", obKey(1), 0, 10)))
    assertEquals("absent", ops.call("outboxConsume", obKey(1)).str("result"))
    assertTrue(ops.rootEntries().isEmpty())
    assertTrue(ops.kit.fs.log.isEmpty())
  }

  // R7: every request that carries an id is answered, whatever the process state.
  @Test
  fun everyNewOperationAnswersOtherWhenThereIsNoState() {
    ops.stateProvider = { null }
    val calls = listOf(
      listOf("claim", "p1", "a", T_K1, T_S1, "r1", "h"),
      listOf("noteAttempt", "k", "p1", 1, 0),
      listOf("claimState", "k", "p1"),
      listOf("settle", "k", "p1", "done", null, 0),
      listOf("recordOutcome", "p1", "a", T_K1, T_S1, "skipped", "x"),
      listOf("resolveByYou", "p1", "a", T_K1, T_S1, "missed", null),
      listOf("snapshot", "[]"),
      listOf("listOutcomes"),
      listOf("ack", "[]"),
      listOf("resolveAbandoned"),
      listOf("outboxList"),
      listOf("outboxRead", obKey(1), 0, 10),
      listOf("outboxConsume", obKey(1))
    )
    for (call in calls) {
      val reply = ops.call(call[0] as String, *call.drop(1).toTypedArray())
      assertEquals(call[0] as String, "other", codeOf(reply))
      assertEquals("sched.${call[0]}", reply.str("method"))
    }
  }

  // ---- outbox ----

  @Test
  fun outboxListPagesByCursorAndLimitAndNamesNoErrorOrVisibility() {
    for (n in 1..10) ops.finishDone(obKey(n), "body$n".toByteArray())
    val first = ops.call("outboxList")
    val firstItems = (first["items"] as JsonArr).items.map { it as JsonObj }
    assertEquals((1..8).map { obKey(it) }, firstItems.map { it.str("key") })
    assertEquals(obKey(8), first.str("next"))
    val item = firstItems[0]
    assertEquals(
      listOf("key", "state", "createdMs", "pageVersion", "blob", "outcome", "status", "bodyBytes", "detail", "announced", "problem"),
      item.keys()
    )
    assertEquals("terminal", item.str("state"))
    assertEquals("done", item.str("outcome"))
    assertEquals(200L, item.num("status")!!.toLongOrNull())
    assertEquals(5L, item.num("bodyBytes")!!.toLongOrNull())
    assertEquals(JsonNull, item["problem"])
    val second = ops.call("outboxList", obKey(8), 8)
    assertEquals(listOf(obKey(9), obKey(10)), (second["items"] as JsonArr).items.map { (it as JsonObj).str("key") })
    assertEquals(JsonNull, second["next"])
    val small = ops.call("outboxList", "", 3)
    assertEquals(3, (small["items"] as JsonArr).items.size)
    assertEquals(obKey(3), small.str("next"))
    assertEquals("invalid-key", codeOf(ops.call("outboxList", "not-a-key", 3)))
  }

  @Test
  fun anUnreadableRecordIsListedWithAFixedProblemCode() {
    ops.finishDone(obKey(1), "x".toByteArray())
    val dir = File(SchedOutbox.rootUnder(ops.kit.root.path.replace('\\', '/')) + "/r/" + obKey(1))
    File(dir, "parked.json").writeText("{}")
    val item = (ops.call("outboxList")["items"] as JsonArr).items.single() as JsonObj
    assertEquals("unreadable", item.str("state"))
    assertTrue(item.str("problem")!!.matches(Regex("[a-z][a-z-]{0,31}")))
  }

  @Test
  fun outboxReadServesAFinishedV1BodyInPiecesAndClampsTheLength() {
    val body = ByteArray(100_000) { (it % 251).toByte() }
    ops.finishDone(obKey(1), body)
    val whole = ops.call("outboxRead", obKey(1), 0, 200_000)
    assertTrue(isOk(whole))
    assertEquals(100_000L, whole.num("total")!!.toLongOrNull())
    val first = Base64.getDecoder().decode(whole.str("b64")!!)
    assertEquals(OUTBOX_RANGE_MAX, first.size)
    assertEquals(body.copyOfRange(0, OUTBOX_RANGE_MAX).toList(), first.toList())
    val tail = Base64.getDecoder().decode(ops.call("outboxRead", obKey(1), 99_990, 50).str("b64")!!)
    assertEquals(body.copyOfRange(99_990, 100_000).toList(), tail.toList())
  }

  @Test
  fun outboxReadRefusesWhatIsNotAFinishedV1Reply() {
    ops.finishDone(obKey(2), "fail".toByteArray(), status = 503)
    assertEquals("state", codeOf(ops.call("outboxRead", obKey(2), 0, 10)))
    assertEquals("invalid-key", codeOf(ops.call("outboxRead", "not-a-key", 0, 10)))
    assertEquals("state", codeOf(ops.call("outboxRead", obKey(9), 0, 10)))
  }

  @Test
  fun outboxConsumeRemovesAFinishedRecordOnceAndAnswersAbsentAfter() {
    ops.finishDone(obKey(1), "x".toByteArray())
    val removed = ops.call("outboxConsume", obKey(1))
    assertTrue(isOk(removed))
    assertEquals("removed", removed.str("result"))
    assertTrue((removed["flushed"] as JsonBool).value)
    assertEquals("absent", ops.call("outboxConsume", obKey(1)).str("result"))
    assertEquals("invalid-key", codeOf(ops.call("outboxConsume", "x")))
    assertTrue((ops.call("outboxList")["items"] as JsonArr).items.isEmpty())
  }

  @Test
  fun anUnreadableRecordIsNeverConsumed() {
    ops.finishDone(obKey(1), "x".toByteArray())
    val dir = File(SchedOutbox.rootUnder(ops.kit.root.path.replace('\\', '/')) + "/r/" + obKey(1))
    File(dir, "part.bin").writeText("x")
    assertEquals("unreadable", codeOf(ops.call("outboxConsume", obKey(1))))
    assertTrue(File(dir, "end.json").isFile)
  }

  // K-T29 bridge half (MK-57): the bridge reads the state's one outbox, so a record the sender holds open is
  // `live` to a list, a read and a consume, and nothing about it is swept or removed.
  @Test
  fun aRecordHeldOpenBySenderIsLiveToEveryBridgeOperation() {
    val record = (ops.outbox.open(obKey(1), "{}") as OutboxOpen.Opened).record
    try {
      val item = (ops.call("outboxList")["items"] as JsonArr).items.single() as JsonObj
      assertEquals("live", item.str("state"))
      assertEquals("live", codeOf(ops.call("outboxRead", obKey(1), 0, 10)))
      assertEquals("live", codeOf(ops.call("outboxConsume", obKey(1))))
    } finally {
      record.close()
    }
    val after = (ops.call("outboxList")["items"] as JsonArr).items.single() as JsonObj
    assertEquals("incomplete", after.str("state"))
  }

  // Lock order: the outbox operations never take the store lock, and the claims operations never take the
  // outbox mutex, so the two cannot meet in the other order.
  @Test
  fun theOutboxOperationsNeverTakeTheStoreLock() {
    ops.finishDone(obKey(1), "x".toByteArray())
    val before = ops.kit.lock.takes
    ops.call("outboxList")
    ops.call("outboxRead", obKey(1), 0, 10)
    ops.call("outboxConsume", obKey(1))
    assertEquals(before, ops.kit.lock.takes)
  }

  @Test
  fun aClaimTakesTheStoreLockOnceThroughTheBridge() {
    ops.kit.arm()
    ops.register()
    ops.kit.clock.t = T_S1 + 1000
    val before = ops.kit.lock.takes
    assertTrue(isOk(ops.call("claim", "p1", "a", T_K1, T_S1, "r1", "h")))
    assertEquals(1, ops.kit.lock.takes - before)
  }

  @Test
  fun noReplyEchoesAnEntryTextOrAUrl() {
    val key = ops.grantThroughBridge()
    val replies = listOf(
      ops.call("claimState", key, "p1"),
      ops.call("snapshot", """[{"id":"a","armHash":"h"}]"""),
      ops.call("noteAttempt", key, "p1", 1, 0),
      ops.call("settle", key, "p1", "done", null, 0),
      ops.call("listOutcomes")
    )
    for (reply in replies) {
      val text = SchedJson.stringify(reply)
      assertFalse(text, text.contains("x.invalid"))
      assertFalse(text, text.contains("\"hi\""))
    }
  }
}
