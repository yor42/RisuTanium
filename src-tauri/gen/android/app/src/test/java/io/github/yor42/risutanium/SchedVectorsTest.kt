package io.github.yor42.risutanium

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// The shared vector files under test/resources/sched: record keys (Python uuid5), owner shape, caps clamp
// and occurrence identity. Owner shape and caps are read again by scheduleVectors.test.ts against
// scheduleLedger.ts.
class SchedVectorsTest {
  private lateinit var kit: SchedKit

  @Before
  fun setUp() {
    kit = SchedKit()
  }

  @After
  fun tearDown() {
    kit.close()
  }

  private fun vectors(name: String): JsonObj {
    val stream = javaClass.getResourceAsStream("/sched/$name")
    assertNotNull("$name is a test resource", stream)
    return SchedJson.parse(stream!!.readBytes()) as JsonObj
  }

  private fun cases(file: JsonObj, member: String): List<JsonObj> = (file[member] as JsonArr).items.map { it as JsonObj }

  // B2-T3k, MS28: every key equals Python's uuid5 of the name, lowercase, version 5.
  @Test
  fun recordKeysMatchThePythonUuid5Vectors() {
    val file = vectors("record-key-vectors.json")
    assertEquals(SchedRecordKey.NAMESPACE, file.str("namespace"))
    val all = cases(file, "cases")
    assertTrue(all.size >= 15)
    assertTrue(all.any { c -> c.str("id")!!.any { it.code > 0x7f } })
    val seen = HashSet<String>()
    for (c in all) {
      val key = SchedRecordKey.of(c.str("id")!!, c.str("slot")!!, c.num("slotAt")!!.toLongOrNull()!!, c.num("attempt")!!.toLongOrNull()!!)
      assertEquals(c.str("key"), key)
      assertTrue(key, Regex("^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$").matches(key))
      assertTrue(seen.add(key))
    }
  }

  // B2-T3k: slot, slotAt and attempt each change the key.
  @Test
  fun everyNameComponentChangesTheKey() {
    val base = SchedRecordKey.of("a", T_K1, T_S1, 1)
    assertEquals(base, SchedRecordKey.of("a", T_K1, T_S1, 1))
    assertTrue(base != SchedRecordKey.of("a", T_K1B, T_S1, 1))
    assertTrue(base != SchedRecordKey.of("a", T_K1, T_S1 + 1, 1))
    assertTrue(base != SchedRecordKey.of("a", T_K1, T_S1, 2))
    assertTrue(base != SchedRecordKey.of("b", T_K1, T_S1, 1))
  }

  // B2-T29, MB13: the owner reader accepts exactly three string members.
  @Test
  fun ownerShapeVectors() {
    val file = vectors("owner-shape-vectors.json")
    val owners = cases(file, "owners")
    assertTrue(owners.size >= 15)
    for (c in owners) {
      val name = c.str("name")!!
      val read = SchedOwner.read(SchedJson.parseText(c.str("raw")!!))
      if ((c["valid"] as JsonBool).value) {
        assertEquals(name, SchedOwner(c.str("host")!!, c.str("incarnation")!!, c.str("instance")!!), read)
      } else {
        assertEquals(name, null, read)
      }
    }
    for (c in cases(file, "pairs")) {
      val equal = SchedOwner.equal(SchedJson.parseText(c.str("a")!!), SchedJson.parseText(c.str("b")!!))
      assertEquals(c.str("name"), (c["equal"] as JsonBool).value, equal)
    }
  }

  // B2-T29, MB14: the caps clamp equals scheduleLedger.ts capsOf.
  @Test
  fun capsClampVectors() {
    val file = vectors("caps-vectors.json")
    val all = cases(file, "cases")
    assertTrue(all.size >= 15)
    for (c in all) {
      val name = c.str("name")!!
      val raw: JsonValue? = if ((c["absent"] as JsonBool).value) null else SchedJson.parseText(c.str("raw")!!)
      val caps = SchedCapsReader.of(raw)
      val expected = c.obj("expected")!!
      fun want(member: String): Long = expected.num(member)!!.toLongOrNull()!!
      assertEquals(name, want("replyTokens"), caps.replyTokens)
      assertEquals(name, want("minutes"), caps.minutes)
      assertEquals(name, want("runsPerDay"), caps.runsPerDay)
      assertEquals(name, want("tokensPerDay"), caps.tokensPerDay)
      assertEquals(name, want("maxSchedules"), caps.maxSchedules)
      assertEquals(name, want("lateMinutes"), caps.lateMinutes)
    }
  }

  // B2-T3o, MB18, MB19, MB20, MB43: occurrence identity vectors, through the validator and a real sync.
  @Test
  fun idsSlotKeysAndSlotListsFollowTheIdentityVectors() {
    val file = vectors("slot-identity-vectors.json")
    for (c in cases(file, "ids")) {
      val id = c.str("id")!!
      val valid = (c["valid"] as JsonBool).value
      assertEquals("id " + SchedJson.stringify(JsonStr(id)), valid, SchedDue.isValidId(id))
      val patch = "{\"entries\":{" + SchedJson.stringify(JsonStr(id)) + ":" + kit.entryJson() + "}}"
      val result = kit.sync(patch)
      assertEquals("sync of id " + SchedJson.stringify(JsonStr(id)), valid, result is SyncResult.Ok)
      if (!valid) assertEquals(SCHED_CODE_INVALID_ENTRY, (result as SyncResult.Refused).code)
    }
    for (c in cases(file, "slotKeys")) {
      assertEquals(c.str("key"), (c["valid"] as JsonBool).value, SchedDue.isSlotKey(c.str("key")!!))
    }
    for (c in cases(file, "slotLists")) {
      val list = c.str("slots")!!
      val entry = kit.entryJson(slotsJson = list)
      val result = kit.sync("{\"entries\":{\"s\":$entry}}")
      assertEquals(c.str("name"), (c["valid"] as JsonBool).value, result is SyncResult.Ok)
    }
    val names = cases(file, "names")
    val keys = HashSet<String>()
    for (c in names) {
      val key = SchedClaims.claimKeyOf(c.str("id")!!, c.str("slot")!!, c.num("slotAt")!!.toLongOrNull()!!)
      assertEquals(c.str("name"), key)
      assertTrue(key, keys.add(key))
    }
    assertFalse(keys.isEmpty())
  }
}
