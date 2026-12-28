package io.github.yor42.risutanium

import java.io.File
import java.nio.file.Files
import java.time.Instant
import java.time.ZoneOffset
import java.util.Base64
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.locks.ReentrantLock
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

const val T_DAY = 86_400_000L
const val T_S1 = 1_800_000_000_000L
// The late-start limit until the user changes it.
const val SCHED_GRACE_MS = 15L * 60 * 1000
const val T_S1B = T_S1 + 60_000L
const val T_S2 = T_S1 + T_DAY
const val T_ARM = T_S1 - 1_000_000L
const val T_K0 = "2027-01-14T08:00"
const val T_K1 = "2027-01-15T08:00"
const val T_K1B = "2027-01-15T08:01"
const val T_K2 = "2027-01-16T08:00"

class TestClock(var t: Long) : SchedClock {
  override fun now(): Long = t
  override fun dayKey(at: Long): String = Instant.ofEpochMilli(at).atZone(ZoneOffset.UTC).toLocalDate().toString()
}

// Counts outermost lock takes and runs a hook just before the outermost release.
class CountingLock : ReentrantLock() {
  @Volatile var takes = 0
  @Volatile var beforeRelease: (() -> Unit)? = null

  override fun lock() {
    if (!isHeldByCurrentThread) takes++
    super.lock()
  }

  override fun unlock() {
    if (holdCount == 1) beforeRelease?.invoke()
    super.unlock()
  }
}

// A real SchedState over a temp directory: the real due and claims ops, a fault-injecting FsOps, a fixed
// clock and a counting lock.
class SchedKit(val incarnation: String = "INC1") {
  val root: File = Files.createTempDirectory("sched-claims").toFile()
  val fs = FaultFsOps(TempFsOps(root))
  val lock = CountingLock()
  val clock = TestClock(T_S1)
  val state = SchedState(
    fs,
    root.path.replace('\\', '/'),
    { text -> try { Base64.getDecoder().decode(text) } catch (e: IllegalArgumentException) { null } },
    clock,
    incarnation,
    lock
  )
  val claims get() = state.claims
  val job = SchedOwner(SCHED_HOST_JOB, incarnation, "job-1")

  private val envelope: String = Base64.getEncoder().encodeToString(VaultEnvelope.seal(ByteArray(8) { 1 }, ByteArray(44) { 2 }))

  fun close() {
    root.deleteRecursively()
  }

  fun path(name: String): String = state.store.path(name)

  fun claimsBytes(): ByteArray? = File(path(SCHED_CLAIMS_FILE)).takeIf { it.isFile }?.readBytes()
  fun dueBytes(): ByteArray? = File(path(SCHED_DUE_FILE)).takeIf { it.isFile }?.readBytes()
  fun claimsTree(): JsonObj = SchedJson.parse(claimsBytes()!!) as JsonObj
  fun rows(): JsonObj = claimsTree().obj("claims")!!
  fun row(key: String): JsonObj = rows().obj(key)!!

  fun plantClaims(text: String) {
    File(state.store.dir).mkdirs()
    File(path(SCHED_CLAIMS_FILE)).writeBytes(text.toByteArray(Charsets.UTF_8))
  }

  fun rewriteClaims(edit: (JsonObj) -> Unit) {
    val doc = claimsTree()
    edit(doc)
    File(path(SCHED_CLAIMS_FILE)).writeBytes(SchedJson.toBytes(doc))
  }

  fun entryJson(
    rev: String = "r1",
    hash: String = "h",
    armAt: Long = T_ARM,
    slots: List<Pair<String, Long>> = listOf(T_K1 to T_S1),
    slotsJson: String? = null
  ): String {
    val list = slotsJson ?: ("[" + slots.joinToString(",") { """{"key":"${it.first}","at":${it.second}}""" } + "]")
    return """{"kind":"run","exec":"e1","rev":"$rev","arm":{"hv":1,"hash":"$hash","at":$armAt},"stamp":"s","conversationId":"c1","text":"hi","preset":null,"slots":$list,"prepAt":400,"request":{"format":"openai","method":"POST","url":"https://x.invalid/v1","headers":{},"body":"{}"},"credential":{"envelope":"$envelope","placement":{"kind":"bearer","name":"Authorization"}},"maxTokens":100,"promptTokensEstimate":10,"convAllowance":0,"notice":{"title":"t","publicTitle":"p"}}"""
  }

  fun arm(
    id: String = "a",
    slots: List<Pair<String, Long>> = listOf(T_K1 to T_S1),
    rev: String = "r1",
    hash: String = "h",
    armAt: Long = T_ARM,
    switchOn: Boolean = true,
    caps: String? = null
  ): SyncResult {
    val parts = ArrayList<String>()
    parts.add("\"switch\":{\"on\":$switchOn}")
    if (caps != null) parts.add("\"caps\":$caps")
    parts.add("\"entries\":{" + SchedJson.stringify(JsonStr(id)) + ":" + entryJson(rev, hash, armAt, slots) + "}")
    return state.due.sync("{" + parts.joinToString(",") + "}")
  }

  fun sync(patch: String): SyncResult = state.due.sync(patch)

  fun claim(
    id: String = "a",
    slotKey: String = T_K1,
    slotAt: Long = T_S1,
    rev: String = "r1",
    hash: String = "h",
    owner: SchedOwner = job,
    now: Long = clock.t
  ): ClaimResult = claims.claim(owner, id, slotKey, slotAt, rev, hash, now)

  fun grant(id: String = "a", slotKey: String = T_K1, slotAt: Long = T_S1, owner: SchedOwner = job, now: Long = slotAt + 1000): ClaimResult.Granted {
    clock.t = now
    return claim(id, slotKey, slotAt, "r1", "h", owner, now) as ClaimResult.Granted
  }
}

class SchedClaimsTest {
  private lateinit var kit: SchedKit

  @Before
  fun setUp() {
    kit = SchedKit()
  }

  @After
  fun tearDown() {
    kit.close()
  }

  private fun refusal(r: ClaimResult): String = (r as ClaimResult.Refused).code

  // B2-T3, B2-T3k: the grant is on disk, live and carries every member the plan names.
  @Test
  fun aGrantIsOnDiskAndLiveWithTheRowTheStoreDefines() {
    kit.arm()
    val granted = kit.grant(now = T_S1 + 5000)
    assertEquals("a|$T_K1|$T_S1", granted.claimKey)
    assertEquals(SchedRecordKey.of("a", T_K1, T_S1, 1), granted.recordKey)
    assertTrue(kit.claims.isLive(granted.claimKey))
    val row = kit.row(granted.claimKey)
    assertEquals(listOf("id", "slot", "slotAt", "state", "attempt", "owner", "at", "startedAt", "recordKey"), row.keys())
    assertEquals("claimed", row.str("state"))
    assertEquals(1L, row.num("attempt")!!.toLongOrNull())
    assertEquals(T_S1 + 5000, row.num("at")!!.toLongOrNull())
    assertEquals(kit.job, SchedOwner.read(row["owner"]))
    val tree = kit.claimsTree()
    assertEquals(listOf("v", "installId", "claims", "day"), tree.keys())
    val day = tree.obj("day")!!
    assertEquals(kit.clock.dayKey(T_S1 + 5000), day.str("date"))
    assertEquals(1L, day.num("runs")!!.toLongOrNull())
    assertEquals(0L, day.num("tokens")!!.toLongOrNull())
  }

  // B2-T3: one lock hold per claim.
  @Test
  fun aClaimTakesTheStoreLockOnce() {
    kit.arm()
    kit.clock.t = T_S1 + 1
    val before = kit.lock.takes
    assertTrue(kit.claim() is ClaimResult.Granted)
    assertEquals(1, kit.lock.takes - before)
  }

  // MB22: the live key is in the set before the claim's lock hold ends.
  @Test
  fun theLiveKeyJoinsInsideTheClaimsLockHold() {
    kit.arm()
    kit.clock.t = T_S1 + 1
    val key = "a|$T_K1|$T_S1"
    val seen = ArrayList<Boolean>()
    kit.lock.beforeRelease = { seen.add(kit.claims.isLive(key)) }
    assertTrue(kit.claim() is ClaimResult.Granted)
    kit.lock.beforeRelease = null
    assertEquals(listOf(true), seen)
  }

  // B2-T3: of two concurrent claimers exactly one wins.
  @Test
  fun ofTwoConcurrentClaimersOneWins() {
    kit.arm()
    kit.clock.t = T_S1 + 1
    val barrier = CyclicBarrier(2)
    val results = ConcurrentLinkedQueue<ClaimResult>()
    val threads = (1..2).map { n ->
      Thread {
        barrier.await()
        results.add(kit.claim(owner = SchedOwner(SCHED_HOST_JOB, kit.incarnation, "job-$n")))
      }
    }
    threads.forEach { it.start() }
    threads.forEach { it.join() }
    assertEquals(1, results.count { it is ClaimResult.Granted })
    assertEquals(listOf(SCHED_CODE_RESOLVED), results.filterIsInstance<ClaimResult.Refused>().map { it.code })
    assertEquals(1, kit.rows().members.size)
    assertEquals(1, kit.claims.liveKeys().size)
  }

  // B2-T3o: a later instant under the same slot key is a new occurrence; equal or earlier is resolved.
  @Test
  fun aLaterInstantOfTheSameSlotKeyIsANewOccurrenceAndEqualOrEarlierIsResolved() {
    kit.arm(slots = listOf(T_K1 to T_S1))
    val first = kit.grant()
    assertEquals(SCHED_CODE_RESOLVED, refusal(kit.claim()))
    assertTrue(kit.claims.settle(first.claimKey, kit.job, "done", null, 0).ok)
    assertEquals(SCHED_CODE_RESOLVED, refusal(kit.claim(now = T_S1 + 2000)))
    // The same slot key one day later: a different instant.
    kit.arm(slots = listOf(T_K1 to T_S2), rev = "r2")
    val second = kit.claim(slotAt = T_S2, rev = "r2", now = T_S2 + 1000) as ClaimResult.Granted
    assertEquals("a|$T_K1|$T_S2", second.claimKey)
    assertEquals(2, kit.rows().members.size)
    assertTrue(SchedRecordKey.of("a", T_K1, T_S1, 1) != second.recordKey)
    // An earlier instant of the id is resolved, even in the grace window.
    kit.arm(slots = listOf(T_K0 to T_S1 - T_DAY, T_K2 to T_S2 + T_DAY), rev = "r3", armAt = T_S1 - 2 * T_DAY)
    assertEquals(SCHED_CODE_RESOLVED, refusal(kit.claim(slotKey = T_K0, slotAt = T_S1 - T_DAY, rev = "r3", now = T_S1 - T_DAY + 1000)))
  }

  // B2-T3o, F4: a slot before the arm instant is refused, the arm instant itself is granted.
  @Test
  fun aSlotBeforeTheArmInstantIsRefusedAndTheArmInstantIsGranted() {
    val armAt = T_S1
    kit.arm(slots = listOf(T_K0 to armAt - 1, T_K1 to armAt), armAt = armAt)
    kit.clock.t = armAt + 1000
    assertEquals(SCHED_CODE_BEFORE_ARM, refusal(kit.claim(slotKey = T_K0, slotAt = armAt - 1)))
    assertTrue(kit.claim(slotKey = T_K1, slotAt = armAt) is ClaimResult.Granted)
  }

  // B2-T3o, B2-T6: the ordered refusals.
  @Test
  fun refusalsFollowTheDocumentedChecks() {
    // Nothing synced: no install, so nothing is armed and nothing is created.
    assertEquals(SCHED_CODE_UNARMED, refusal(kit.claim()))
    assertNull(kit.claimsBytes())
    kit.arm(switchOn = false)
    assertEquals(SCHED_CODE_SWITCH_OFF, refusal(kit.claim(now = T_S1 + 1)))
    kit.arm(switchOn = true)
    kit.clock.t = T_S1 + 1
    assertEquals(SCHED_CODE_UNARMED, refusal(kit.claim(id = "other")))
    assertEquals(SCHED_CODE_UNARMED, refusal(kit.claim(rev = "r2")))
    assertEquals(SCHED_CODE_UNARMED, refusal(kit.claim(hash = "h2")))
    assertEquals(SCHED_CODE_UNARMED, refusal(kit.claim(slotKey = T_K2)))
    assertEquals(SCHED_CODE_UNARMED, refusal(kit.claim(slotAt = T_S1 + 1)))
    assertEquals(SCHED_CODE_FUTURE, refusal(kit.claim(now = T_S1 - 1)))
    assertNull(kit.claimsBytes())
  }

  // B2-T8: the grace edge is inclusive; settle after the grace still ends done.
  @Test
  fun theGraceEdgeIsInclusiveAndSettleIgnoresLateness() {
    kit.arm(slots = listOf(T_K1 to T_S1, T_K2 to T_S2))
    val edge = kit.claim(now = T_S1 + SCHED_GRACE_MS)
    assertTrue(edge is ClaimResult.Granted)
    assertTrue(kit.claims.isLive((edge as ClaimResult.Granted).claimKey))
    kit.clock.t = T_S1 + SCHED_GRACE_MS + 60_000
    assertTrue(kit.claims.settle(edge.claimKey, kit.job, "done", null, 0).ok)
    assertEquals("done", kit.row(edge.claimKey).str("state"))
    assertEquals(SCHED_CODE_LATE, refusal(kit.claim(slotKey = T_K2, slotAt = T_S2, now = T_S2 + SCHED_GRACE_MS + 1)))
    assertTrue(kit.claim(slotKey = T_K2, slotAt = T_S2, now = T_S2 + SCHED_GRACE_MS) is ClaimResult.Granted)
  }

  // MC-17480: the stored late-start limit decides, its edge is inclusive, and the value in force is the one
  // stored at the claim: a lowered one refuses, a raised one grants.
  @Test
  fun theStoredLateStartLimitDecides() {
    kit.arm(slots = listOf(T_K1 to T_S1, T_K2 to T_S2), caps = """{"lateMinutes":60}""")
    val edge = T_S1 + 60 * 60_000L
    assertEquals(SCHED_CODE_LATE, refusal(kit.claim(now = edge + 1)))
    kit.sync("""{"caps":{"lateMinutes":30}}""")
    assertEquals(SCHED_CODE_LATE, refusal(kit.claim(now = edge)))
    kit.sync("""{"caps":{"lateMinutes":60}}""")
    assertTrue(kit.claim(now = edge) is ClaimResult.Granted)
    assertEquals(SCHED_CODE_RESOLVED, refusal(kit.claim(now = edge)))
  }

  @Test
  fun aLateStartLimitOfZeroOrAHugeOneNeverRefuses() {
    for (value in listOf("0", "9007199254740991", "1e300")) {
      val own = SchedKit()
      try {
        own.arm(caps = "{\"lateMinutes\":$value,\"runsPerDay\":0}")
        assertTrue(value, own.claim(now = T_S1 + 4000 * T_DAY) is ClaimResult.Granted)
      } finally {
        own.close()
      }
    }
  }

  // MC-17084: a limit of 0 refuses nothing, at the claim and at a later attempt.
  @Test
  fun limitsOfZeroNeverRefuse() {
    kit.arm(slots = listOf(T_K1 to T_S1, T_K1B to T_S1B), caps = """{"runsPerDay":0,"tokensPerDay":0}""")
    val a = kit.grant()
    kit.clock.t = T_S1 + 2000
    assertTrue(kit.claims.noteAttempt(a.claimKey, kit.job, 2, 9_000_000_000L).ok)
    assertTrue(kit.claims.settle(a.claimKey, kit.job, "done", null, 0).ok)
    assertTrue(kit.claim(slotKey = T_K1B, slotAt = T_S1B, now = T_S1B + 1000) is ClaimResult.Granted)
  }

  // B2-T6: run and token caps, the day roll and a malformed day.
  @Test
  fun capsDayRollAndAMalformedDay() {
    kit.arm(slots = listOf(T_K1 to T_S1, T_K1B to T_S1B, T_K2 to T_S2), caps = """{"runsPerDay":1,"tokensPerDay":1000}""")
    val a = kit.grant()
    assertEquals(SCHED_CODE_CAP_RUNS, refusal(kit.claim(slotKey = T_K1B, slotAt = T_S1B, now = T_S1B + 1000)))
    kit.clock.t = T_S1B + 2000
    assertTrue(kit.claims.settle(a.claimKey, kit.job, "done", null, 1000).ok)
    assertEquals(1000L, kit.claimsTree().obj("day")!!.num("tokens")!!.toLongOrNull())
    // Tokens at the cap refuse a claim that the run cap alone would allow on a fresh day count.
    kit.rewriteClaims { it.obj("day")!!["runs"] = JsonNum.of(0) }
    assertEquals(SCHED_CODE_CAP_TOKENS, refusal(kit.claim(slotKey = T_K1B, slotAt = T_S1B, now = T_S1B + 3000)))
    // The next local day starts at zero.
    val b = kit.claim(slotKey = T_K2, slotAt = T_S2, now = T_S2 + 1000) as ClaimResult.Granted
    assertEquals(1L, kit.claimsTree().obj("day")!!.num("runs")!!.toLongOrNull())
    assertEquals(0L, kit.claimsTree().obj("day")!!.num("tokens")!!.toLongOrNull())
    kit.clock.t = T_S2 + 2000
    assertTrue(kit.claims.settle(b.claimKey, kit.job, "done", null, 0).ok)
    // A malformed day refuses and leaves the file byte-identical.
    kit.rewriteClaims { it["day"] = JsonStr("x") }
    val before = kit.claimsBytes()
    kit.arm(slots = listOf(T_K1 to T_S1, T_K1B to T_S1B, T_K2 to T_S2, "2027-01-17T08:00" to T_S2 + T_DAY), rev = "r1", caps = """{"runsPerDay":50}""")
    assertEquals(SCHED_CODE_DAY_UNREADABLE, refusal(kit.claim(slotKey = "2027-01-17T08:00", slotAt = T_S2 + T_DAY, now = T_S2 + T_DAY + 1000)))
    assertArrayEquals(before, kit.claimsBytes())
  }

  // B2-T22: an unreadable, newer or mismatched claims file is kept byte-identical by every op.
  @Test
  fun anUnreadableNewerOrMismatchedClaimsFileIsNeverOverwritten() {
    kit.arm()
    val granted = kit.grant()
    val good = String(kit.claimsBytes()!!, Charsets.UTF_8)
    val installId = kit.claimsTree().str("installId")!!
    val cases = listOf(
      "{" to SCHED_CODE_CLAIMS_UNREADABLE,
      good.replaceFirst("\"v\":1", "\"v\":2") to SCHED_CODE_CLAIMS_UNREADABLE,
      good.replace("\"installId\":\"", "\"installId\":\"x") to SCHED_CODE_CLAIMS_UNREADABLE,
      """{"v":1,"installId":"$installId","claims":[]}""" to SCHED_CODE_CLAIMS_UNREADABLE
    )
    for ((text, code) in cases) {
      kit.plantClaims(text)
      val before = kit.claimsBytes()
      kit.clock.t = T_S1 + 1000
      assertEquals(text, code, refusal(kit.claim()))
      assertEquals(code, kit.claims.noteAttempt(granted.claimKey, kit.job, 2, 0).code)
      assertEquals(code, kit.claims.settle(granted.claimKey, kit.job, "done", null, 0).code)
      val sweep = kit.claims.sweep(T_S1 + 2000)
      assertEquals(0, sweep.converted)
      assertEquals(0, kit.claims.listOutcomes().size)
      assertEquals(AckResult.OK, kit.claims.ackOutcomes(listOf(granted.claimKey)))
      assertEquals(MarkResult.OK, kit.claims.mark(ClaimMarkRequest(mapOf("a" to "delete"), "switch-off"), 5))
      assertEquals(ClearResult.OK, kit.state.due.clear())
      assertArrayEquals(text, before, kit.claimsBytes())
    }
  }

  // B2-T5n (a): a failure before the rename leaves the claims file as it was and nothing live.
  @Test
  fun aFailureBeforeTheRenameRefusesAndKeepsTheFile() {
    kit.arm()
    kit.clock.t = T_S1 + 1
    kit.fs.failRename = { it.endsWith(SCHED_CLAIMS_FILE) }
    assertEquals(SCHED_CODE_IO, refusal(kit.claim()))
    assertNull(kit.claimsBytes())
    assertTrue(kit.claims.liveKeys().isEmpty())
    kit.fs.failRename = null
    val granted = kit.grant()
    val before = kit.claimsBytes()
    kit.arm(slots = listOf(T_K1 to T_S1, T_K1B to T_S1B))
    kit.fs.failWrite = { it.endsWith("$SCHED_CLAIMS_FILE.tmp") }
    kit.clock.t = T_S1B + 1
    assertEquals(SCHED_CODE_IO, refusal(kit.claim(slotKey = T_K1B, slotAt = T_S1B)))
    assertArrayEquals(before, kit.claimsBytes())
    assertEquals(setOf(granted.claimKey), kit.claims.liveKeys())
  }

  // B2-T5n (b), MB38: a directory-fsync failure after the rename answers io, the key is not live, and the
  // visible row is an abandoned claim the next sweep converts once.
  @Test
  fun aDirectorySyncFailureAfterTheRenameIsNotLiveAndTheSweepConvertsIt() {
    kit.arm()
    kit.clock.t = T_S1 + 1
    kit.fs.failSyncDir = { it.endsWith("/$SCHED_DIR_NAME") }
    assertEquals(SCHED_CODE_IO, refusal(kit.claim()))
    kit.fs.failSyncDir = null
    val key = "a|$T_K1|$T_S1"
    assertEquals("claimed", kit.row(key).str("state"))
    assertTrue(kit.claims.liveKeys().isEmpty())
    assertEquals(1, kit.claims.sweep(T_S1 + 2).converted)
    assertEquals("failed", kit.row(key).str("state"))
    assertEquals("interrupted", kit.row(key).str("reason"))
    assertEquals(SCHED_CODE_RESOLVED, refusal(kit.claim()))
  }

  // B2-T5n (c): the claims file is written as temp, rename, directory sync.
  @Test
  fun theClaimsWriteOrderIsTempRenameDirectorySync() {
    kit.arm()
    kit.fs.log.clear()
    kit.grant()
    assertEquals(listOf("write:claims-v1.json.tmp", "rename:claims-v1.json", "syncDir:sched"), kit.fs.log)
  }

  // B2-T3: the due store's cancel marks reach claimed rows; a delete and a stop name their cause.
  @Test
  fun markCausesAreWrittenOncePerRowAndKeepTheFirst() {
    kit.arm()
    val granted = kit.grant()
    assertEquals(MarkResult.OK, kit.claims.mark(ClaimMarkRequest(mapOf("a" to "stop"), null), 77))
    val first = kit.row(granted.claimKey).obj("cancel")!!
    assertEquals("stop", first.str("cause"))
    assertEquals(77L, first.num("at")!!.toLongOrNull())
    val bytes = kit.claimsBytes()
    assertEquals(MarkResult.OK, kit.claims.mark(ClaimMarkRequest(mapOf("a" to "delete"), "switch-off"), 99))
    assertArrayEquals(bytes, kit.claimsBytes())
  }

  // The claims file is created only by a granted claim: a refused claim and every other op write nothing.
  @Test
  fun onlyAGrantCreatesTheClaimsFile() {
    kit.arm()
    kit.clock.t = T_S1 + 1
    assertTrue(kit.claim(rev = "zz") is ClaimResult.Refused)
    assertEquals(0, kit.claims.sweep(T_S1 + 2).converted)
    assertEquals(0, kit.claims.listOutcomes().size)
    assertEquals(MarkResult.OK, kit.claims.mark(ClaimMarkRequest(emptyMap(), "restore"), 1))
    assertFalse(File(kit.path(SCHED_CLAIMS_FILE)).exists())
    assertTrue(kit.claim() is ClaimResult.Granted)
    assertTrue(File(kit.path(SCHED_CLAIMS_FILE)).exists())
  }

  // ---- resolveByYou (Run now's marker): rows come from the real recordOutcome, as the page writes them ----

  private val page get() = SchedOwner(SCHED_HOST_PAGE, kit.incarnation, "p1")

  private fun recordMissed(slotKey: String = T_K1, slotAt: Long = T_S1, state: String = "missed", reason: String = "app-closed") {
    assertTrue(kit.claims.recordOutcome(page, "a", slotKey, slotAt, state, reason, slotAt + 1000).ok)
  }

  private fun resolve(
    slotKey: String = T_K1,
    slotAt: Long = T_S1,
    state: String = "missed",
    reason: String? = "app-closed",
    id: String = "a"
  ): ResolveByYouResult = kit.claims.resolveByYou(id, slotKey, slotAt, state, reason, T_S2)

  private fun resolveCode(r: ResolveByYouResult): String = (r as ResolveByYouResult.Refused).code

  // K1: the row becomes done by you with the new instant, `reported` is dropped, the owner, an unknown member
  // and every other row stay, and exactly one temp, rename, directory-sync write happens.
  @Test
  fun resolveByYouMarksTheMissedRowDoneByYouAndKeepsTheRest() {
    kit.arm()
    recordMissed()
    kit.rewriteClaims { doc ->
      doc.obj("claims")!!.obj("a|$T_K1|$T_S1")!!["extra"] = JsonStr("kept")
      doc["unknown"] = JsonStr("kept")
    }
    assertEquals(AckResult.OK, kit.claims.ackOutcomes(listOf("a|$T_K1|$T_S1")))
    assertEquals(JsonBool(true), kit.row("a|$T_K1|$T_S1")["reported"])
    kit.fs.log.clear()
    assertTrue(resolve() is ResolveByYouResult.Resolved)
    assertEquals(listOf("write:claims-v1.json.tmp", "rename:claims-v1.json", "syncDir:sched"), kit.fs.log)
    val row = kit.row("a|$T_K1|$T_S1")
    assertEquals("done", row.str("state"))
    assertEquals(SCHED_REASON_BY_YOU, row.str("reason"))
    assertEquals(T_S2, row.num("at")!!.toLongOrNull())
    assertNull(row["reported"])
    assertEquals(listOf("at", "extra", "id", "owner", "reason", "slot", "slotAt", "state"), row.keys().sorted())
    assertEquals(page, SchedOwner.read(row["owner"]))
    assertEquals(JsonStr("kept"), kit.claimsTree()["unknown"])
    assertEquals(T_S1, row.num("slotAt")!!.toLongOrNull())
  }

  // K2: one outermost lock take, and the write happens inside the hold.
  @Test
  fun resolveByYouTakesTheStoreLockOnceAndWritesInsideIt() {
    kit.arm()
    recordMissed()
    val held = ArrayList<Boolean>()
    kit.fs.failWrite = { held.add(kit.lock.isHeldByCurrentThread); false }
    val before = kit.lock.takes
    assertTrue(resolve() is ResolveByYouResult.Resolved)
    kit.fs.failWrite = null
    assertEquals(1, kit.lock.takes - before)
    assertEquals(listOf(true), held)
  }

  // K3: a greater slotAt row of the id (or one whose slotAt cannot be read) makes the older slot resolved
  // with nothing written; the newest row is the one that can be marked, and the older row is left as it was.
  @Test
  fun aNewerRowOfTheIdMakesTheOlderSlotResolvedAndOnlyTheNewestIsMarked() {
    kit.arm()
    recordMissed(T_K1, T_S1)
    recordMissed(T_K2, T_S2)
    val before = kit.claimsBytes()
    kit.fs.log.clear()
    assertEquals(SCHED_CODE_RESOLVED, resolveCode(resolve(T_K1, T_S1)))
    assertArrayEquals(before, kit.claimsBytes())
    assertTrue(kit.fs.log.isEmpty())
    assertTrue(resolve(T_K2, T_S2) is ResolveByYouResult.Resolved)
    assertEquals("done", kit.row("a|$T_K2|$T_S2").str("state"))
    assertEquals("missed", kit.row("a|$T_K1|$T_S1").str("state"))
    assertNull(kit.row("a|$T_K1|$T_S1")["reported"])
    // A row of the id whose slotAt is unreadable is never walked past.
    kit.rewriteClaims { doc ->
      val odd = JsonObj()
      odd["id"] = JsonStr("a")
      odd["slotAt"] = JsonStr("x")
      doc.obj("claims")!!["a|zz|x"] = odd
    }
    val unreadable = kit.claimsBytes()
    assertEquals(SCHED_CODE_RESOLVED, resolveCode(resolve(T_K2, T_S2)))
    assertArrayEquals(unreadable, kit.claimsBytes())
  }

  // K4: a claimed row is never turned done (the job's settle needs `claimed`), and its settle still works.
  @Test
  fun resolveByYouRefusesAClaimedRowAndTheJobStillSettlesIt() {
    kit.arm()
    val granted = kit.grant()
    val before = kit.claimsBytes()
    assertEquals(SCHED_CODE_BUSY, resolveCode(resolve(state = "missed", reason = null)))
    assertEquals(SCHED_CODE_BUSY, resolveCode(resolve(state = "skipped", reason = "x")))
    assertArrayEquals(before, kit.claimsBytes())
    assertEquals("claimed", kit.row(granted.claimKey).str("state"))
    assertTrue(kit.claims.settle(granted.claimKey, kit.job, "done", null, 0).ok)
    assertEquals("done", kit.row(granted.claimKey).str("state"))
  }

  // K5: the state and the reason must still be the ones the page saw; a missing row or file is absent; a bad
  // argument or an unreadable file is refused; every refusal writes nothing.
  @Test
  fun resolveByYouRefusesAChangedOrAbsentRowAndBadInputAndWritesNothing() {
    // No install and no claims file: absent, and nothing is created.
    assertEquals(SCHED_CODE_ABSENT, resolveCode(resolve()))
    kit.arm()
    assertEquals(SCHED_CODE_ABSENT, resolveCode(resolve()))
    assertNull(kit.claimsBytes())
    recordMissed()
    val before = kit.claimsBytes()
    kit.fs.log.clear()
    assertEquals(SCHED_CODE_CHANGED, resolveCode(resolve(state = "skipped", reason = "app-closed")))
    assertEquals(SCHED_CODE_CHANGED, resolveCode(resolve(reason = null)))
    assertEquals(SCHED_CODE_CHANGED, resolveCode(resolve(reason = "other")))
    assertEquals(SCHED_CODE_ABSENT, resolveCode(resolve(slotKey = T_K1B)))
    assertEquals(SCHED_CODE_ABSENT, resolveCode(resolve(id = "b")))
    assertEquals(SCHED_CODE_RESOLVED, resolveCode(resolve(slotAt = T_S1 - 1)))
    assertEquals(SCHED_CODE_BAD_STATE, resolveCode(resolve(state = "done")))
    assertEquals(SCHED_CODE_BAD_STATE, resolveCode(resolve(state = "claimed")))
    assertEquals(SCHED_CODE_BAD_STATE, resolveCode(resolve(id = "a|b")))
    assertEquals(SCHED_CODE_BAD_STATE, resolveCode(resolve(slotKey = "nope")))
    assertEquals(SCHED_CODE_BAD_STATE, resolveCode(resolve(slotAt = -1)))
    assertArrayEquals(before, kit.claimsBytes())
    assertTrue(kit.fs.log.isEmpty())
    kit.plantClaims("{")
    val broken = kit.claimsBytes()
    assertEquals(SCHED_CODE_CLAIMS_UNREADABLE, resolveCode(resolve()))
    assertArrayEquals(broken, kit.claimsBytes())
  }

  // A missed row that carries no reason is matched by a null reason.
  @Test
  fun aNullReasonMatchesARowWithoutOne() {
    kit.arm()
    recordMissed()
    kit.rewriteClaims { it.obj("claims")!!.obj("a|$T_K1|$T_S1")!!.members.remove("reason") }
    assertEquals(SCHED_CODE_CHANGED, resolveCode(resolve(reason = "app-closed")))
    assertTrue(resolve(reason = null) is ResolveByYouResult.Resolved)
  }

  // K6: a repeat answers Already and writes nothing, whatever state or reason the repeat names.
  @Test
  fun aRepeatedResolveByYouAnswersAlreadyAndWritesNothing() {
    kit.arm()
    recordMissed()
    assertTrue(resolve() is ResolveByYouResult.Resolved)
    val before = kit.claimsBytes()
    kit.fs.log.clear()
    assertTrue(resolve() is ResolveByYouResult.Already)
    assertTrue(resolve(state = "skipped", reason = null) is ResolveByYouResult.Already)
    assertArrayEquals(before, kit.claimsBytes())
    assertTrue(kit.fs.log.isEmpty())
  }

  // K7: the switch is not read and no day counter is written, switch on or off.
  @Test
  fun resolveByYouIgnoresTheSwitchAndLeavesTheDayAlone() {
    kit.arm()
    recordMissed()
    val day = JsonObj()
    day["date"] = JsonStr("2027-01-15")
    day["runs"] = JsonNum.of(3)
    day["tokens"] = JsonNum.of(7)
    kit.rewriteClaims { it["day"] = day }
    val dayBefore = SchedJson.stringify(kit.claimsTree()["day"]!!)
    assertTrue(kit.sync("""{"switch":{"on":false}}""") is SyncResult.Ok)
    assertTrue(resolve() is ResolveByYouResult.Resolved)
    assertEquals("done", kit.row("a|$T_K1|$T_S1").str("state"))
    assertEquals(dayBefore, SchedJson.stringify(kit.claimsTree()["day"]!!))
  }

  // K7b: a file without a day member gains none.
  @Test
  fun resolveByYouDoesNotCreateADayMember() {
    kit.arm()
    recordMissed()
    assertNull(kit.claimsTree()["day"])
    assertTrue(resolve() is ResolveByYouResult.Resolved)
    assertNull(kit.claimsTree()["day"])
  }

  // K8 guard (passes before and after): a job claim of the resolved slot is refused as resolved, so the runner
  // never fires slot S again.
  @Test
  fun aResolvedSlotCannotBeClaimedByTheJob() {
    kit.arm()
    recordMissed()
    assertTrue(resolve() is ResolveByYouResult.Resolved)
    assertEquals(SCHED_CODE_RESOLVED, refusal(kit.claim(now = T_S1 + 1000)))
  }

  // A failed write answers io, and the file is as it was.
  @Test
  fun aFailedWriteAnswersIoAndKeepsTheFile() {
    kit.arm()
    recordMissed()
    val before = kit.claimsBytes()
    kit.fs.failRename = { it.endsWith(SCHED_CLAIMS_FILE) }
    assertEquals(SCHED_CODE_IO, resolveCode(resolve()))
    kit.fs.failRename = null
    assertArrayEquals(before, kit.claimsBytes())
  }
}

// S1.6: the process-wide state and its seams.
class SchedStateTest {
  private lateinit var kit: SchedKit

  @Before
  fun setUp() {
    kit = SchedKit()
    SchedProcess.resetForTest()
  }

  @After
  fun tearDown() {
    SchedProcess.resetForTest()
    kit.close()
  }

  private fun fresh(): SchedState = SchedState(kit.fs, kit.root.path.replace('\\', '/'), { null })

  // I-L1: the store, the claims and the state share the one lock.
  @Test
  fun theStoreAndTheStateShareOneLock() {
    val state = fresh()
    assertTrue(state.store.lock === state.lock)
  }

  // The incarnation is a random 32-hex id, new for each process state.
  @Test
  fun theIncarnationIs32LowercaseHexAndDiffersPerState() {
    val a = fresh()
    val b = fresh()
    assertEquals(32, a.incarnation.length)
    assertTrue(a.incarnation.all { it in '0'..'9' || it in 'a'..'f' })
    assertTrue(a.incarnation != b.incarnation)
    assertEquals(a.incarnation, a.claims.incarnation)
  }

  // I-D3: no production state registers a sender or a resolver.
  @Test
  fun aNewStateRegistersNoSenderAndNoResolverAndHoldsNoSet() {
    val state = fresh()
    assertNull(state.runSender)
    assertNull(state.verdictResolver)
    assertFalse(state.runLive.get())
    assertTrue(state.examined.isEmpty() && state.deferredUntil.isEmpty() && state.busy.isEmpty())
    assertEquals(0L, state.enqueueBackoffUntil)
    assertFalse(File(state.store.dir).exists())
  }

  @Test
  fun theSeamsRegisterAndClear() {
    val state = fresh()
    val sender = RunSender { SendOutcome("done", null, 0) }
    val resolver = RecordVerdictResolver { RecordVerdict.UNKNOWN }
    state.registerRunSender(sender)
    state.registerVerdictResolver(resolver)
    assertTrue(state.runSender === sender)
    assertTrue(state.verdictResolver === resolver)
    state.registerRunSender(null)
    state.registerVerdictResolver(null)
    assertNull(state.runSender)
    assertNull(state.verdictResolver)
  }

  // E4: the process state is built lazily on first touch, once, and a second configure is ignored.
  @Test
  fun theProcessStateIsLazySingleAndConfiguredOnce() {
    assertNull(SchedProcess.state())
    var builds = 0
    SchedProcess.configure { builds++; fresh() }
    assertEquals(0, builds)
    val first = SchedProcess.state()!!
    assertTrue(first === SchedProcess.state())
    assertEquals(1, builds)
    SchedProcess.configure { builds++; fresh() }
    assertTrue(first === SchedProcess.state())
    assertEquals(1, builds)
  }

  // registerPageInstance reaches the claims: a page row of another instance is abandoned afterwards.
  @Test
  fun registeringAPageInstanceAbandonsTheOldInstancesClaims() {
    kit.arm()
    val owner = SchedOwner(SCHED_HOST_PAGE, kit.incarnation, "page-1")
    val granted = kit.grant(owner = owner)
    assertEquals(0, kit.state.registerPageInstance("page-1").converted)
    assertEquals("claimed", kit.row(granted.claimKey).str("state"))
    assertEquals(1, kit.state.registerPageInstance("page-2").converted)
    assertEquals("failed", kit.row(granted.claimKey).str("state"))
  }
}