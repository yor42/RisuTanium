package io.github.yor42.risutanium

import java.io.File
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// due-entry-vectors.json holds entries the page's preparer produced (scheduleDueVectors.test.ts regenerates it from the real
// producer), so native reads exactly what the page writes: it accepts each entry, a claim with the entry's own arm hash and
// revision is granted, and every inert variant is refused by sync.
class SchedDueVectorsTest {
  private lateinit var kit: SchedKit

  @Before
  fun setUp() {
    kit = SchedKit()
  }

  @After
  fun tearDown() {
    kit.close()
  }

  private fun vectors(): JsonObj {
    val stream = javaClass.getResourceAsStream("/sched/due-entry-vectors.json")
    assertNotNull("due-entry-vectors.json is a test resource", stream)
    return SchedJson.parse(stream!!.readBytes()) as JsonObj
  }

  private fun items(file: JsonObj, member: String): List<JsonObj> = (file[member] as JsonArr).items.map { it as JsonObj }

  private fun patch(id: String, entry: JsonObj): String =
    "{\"switch\":{\"on\":true},\"entries\":{" + SchedJson.stringify(JsonStr(id)) + ":" + SchedJson.stringify(entry) + "}}"

  private fun long(obj: JsonObj, member: String): Long = obj.num(member)!!.toLongOrNull()!!

  private fun slotOf(row: JsonObj): Pair<String, Long> = row.obj("slot")!!.let { it.str("key")!! to long(it, "at") }

  private fun claim(row: JsonObj, now: Long): ClaimResult {
    val (key, at) = slotOf(row)
    return kit.claims.claim(kit.job, row.str("id")!!, key, at, row.str("rev"), row.str("armHash")!!, now)
  }

  // Row 1: every produced entry is a valid v1 run entry for native.
  @Test
  fun everyProducedEntryIsAccepted() {
    val rows = items(vectors(), "entries")
    assertTrue(rows.size >= 4)
    for (row in rows) {
      val result = kit.sync(patch(row.str("id")!!, row.obj("entry")!!))
      assertTrue(row.str("name"), result is SyncResult.Ok)
    }
  }

  // Row 1: every inert variant is refused as invalid-entry and nothing is stored.
  @Test
  fun everyInertVariantIsRefused() {
    val file = vectors()
    val id = items(file, "entries").first().str("id")!!
    val inert = items(file, "inert")
    assertTrue(inert.size >= 8)
    for (row in inert) {
      val result = kit.sync(patch(id, row.obj("entry")!!))
      assertTrue(row.str("name"), result is SyncResult.Refused)
      assertEquals(row.str("name"), SCHED_CODE_INVALID_ENTRY, (result as SyncResult.Refused).code)
    }
    assertEquals(null, kit.dueBytes())
  }

  // Row 2: a claim with the entry's own arm hash and revision is granted; a slot before the arm is answered before-arm.
  @Test
  fun aClaimWithTheEntrysOwnArmHashIsGrantedAndABeforeArmSlotIsNot() {
    val file = vectors()
    val row = items(file, "entries").first()
    assertTrue(kit.sync(patch(row.str("id")!!, row.obj("entry")!!)) is SyncResult.Ok)
    val granted = claim(row, slotOf(row).second + 1000)
    assertTrue(granted is ClaimResult.Granted)

    val early = file.obj("beforeArm")!!
    val other = SchedKit()
    try {
      assertTrue(other.sync(patch(early.str("id")!!, early.obj("entry")!!)) is SyncResult.Ok)
      val (key, at) = slotOf(early)
      val refused = other.claims.claim(other.job, early.str("id")!!, key, at, early.str("rev"), early.str("armHash")!!, at + 1000)
      assertEquals(SCHED_CODE_BEFORE_ARM, (refused as ClaimResult.Refused).code)
    } finally {
      other.close()
    }
  }

  // Row 4: a second sync of the identical entry keeps the revision, so a claim with that revision is granted.
  @Test
  fun aSecondSyncOfTheIdenticalEntryStillGrantsItsRevision() {
    val row = items(vectors(), "entries").first()
    val text = patch(row.str("id")!!, row.obj("entry")!!)
    assertTrue(kit.sync(text) is SyncResult.Ok)
    assertTrue(kit.sync(text) is SyncResult.Ok)
    assertTrue(claim(row, slotOf(row).second + 1000) is ClaimResult.Granted)
  }

  // Row 5: a stored inert entry does not make a patch that deletes another entry refuse.
  @Test
  fun aStoredInertEntryDoesNotRefuseADeleteOfAnother() {
    val rows = items(vectors(), "entries")
    val a = rows[0]
    val b = rows[1]
    val both = "{\"switch\":{\"on\":true},\"entries\":{" +
      SchedJson.stringify(JsonStr("A")) + ":" + SchedJson.stringify(a.obj("entry")!!) + "," +
      SchedJson.stringify(JsonStr("B")) + ":" + SchedJson.stringify(b.obj("entry")!!) + "}}"
    assertTrue(kit.sync(both) is SyncResult.Ok)
    val doc = SchedJson.parse(kit.dueBytes()!!) as JsonObj
    (doc.obj("entries")!!.obj("B")!!)["slots"] = JsonArr()
    File(kit.path(SCHED_DUE_FILE)).writeBytes(SchedJson.toBytes(doc))
    val read = kit.state.due.read() as DueRead.Ready
    assertEquals(setOf("B"), read.inert)

    assertTrue(kit.sync("{\"entries\":{\"A\":null}}") is SyncResult.Ok)
    val after = kit.state.due.read() as DueRead.Ready
    assertEquals(setOf("B"), after.inert)
    assertTrue(after.entries.isEmpty())
  }

  // Row 6: an entry with no slots is invalid; a claim at slotAt plus the grace is granted and one millisecond later is late.
  @Test
  fun theGraceEndsExactlyAtTheSlotPlusGrace() {
    val file = vectors()
    val grace = long(file, "graceMs")
    val row = items(file, "entries").first()
    val (_, at) = slotOf(row)
    assertTrue(kit.sync(patch(row.str("id")!!, row.obj("entry")!!)) is SyncResult.Ok)
    assertTrue(claim(row, at + grace) is ClaimResult.Granted)

    val late = SchedKit()
    try {
      assertTrue(late.sync(patch(row.str("id")!!, row.obj("entry")!!)) is SyncResult.Ok)
      val (key, slotAt) = slotOf(row)
      val refused = late.claims.claim(late.job, row.str("id")!!, key, slotAt, row.str("rev"), row.str("armHash")!!, slotAt + grace + 1)
      assertEquals(SCHED_CODE_LATE, (refused as ClaimResult.Refused).code)
    } finally {
      late.close()
    }
  }

  // Row 7: the grace the page uses is the grace native uses.
  @Test
  fun theGraceTheVectorsCarryIsNativesGrace() {
    assertEquals(SchedCapsReader.of(null).lateMinutes * 60_000L, long(vectors(), "graceMs"))
  }
}
