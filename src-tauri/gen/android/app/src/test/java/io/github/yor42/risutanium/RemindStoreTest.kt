package io.github.yor42.risutanium

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RemindStoreTest {
  private val world = World()
  private val t = REMIND_T0

  @After
  fun tearDown() = world.close()

  private fun code(reply: RemindSyncReply): String? = (reply as? RemindSyncReply.Refused)?.code
  private fun code(reply: RemindReply): String? = (reply as? RemindReply.Refused)?.code

  @Test
  fun n1RoundTripKeepsUnknownMembersAtFileItemAndOutcomeLevel() {
    world.plant(
      """{"v":1,"future":{"a":1.50},"notify":true,"title":"old","items":{"k1":{"at":${t + HOUR},"text":"a","late":"b","conversationId":"c","extra":[1,2]}},"outcomes":{"k0":{"state":"notified","at":5,"slotAt":4,"more":"x"}}}"""
    )
    val reply = world.sync(Spec("k1", t + 2 * HOUR, text = "new text"), Spec("k2", t + 3 * HOUR))
    assertEquals(listOf("k1", "k2"), reply.pending)
    assertEquals(listOf("k0"), reply.outcomes.map { it.key })
    val doc = world.doc()
    assertEquals("""{"a":1.50}""", SchedJson.stringify(doc["future"]!!))
    val item = doc.obj("items")!!.obj("k1")!!
    assertEquals("[1,2]", SchedJson.stringify(item["extra"]!!))
    assertEquals("new text", item.str("text"))
    assertEquals("x", doc.obj("outcomes")!!.obj("k0")!!.str("more"))
    assertEquals("Reminder", doc.str("title"))
  }

  @Test
  fun n1ANewerVersionIsRefusedWithBytesUnchanged() {
    val text = """{"v":2,"notify":true,"title":"t","items":{},"outcomes":{}}"""
    world.plant(text)
    assertEquals("newer", code(world.syncReply(Spec("k", t + HOUR))))
    assertEquals("newer", code(world.core.ack(keysText("k"))))
    for (pass in RemindPass.values()) {
      world.alarm.current = SetAlarm(t, t)
      world.core.pass(pass, t)
      assertNull(pass.name, world.alarm.current)
    }
    assertArrayEquals(text.toByteArray(), world.bytes())
    assertTrue(world.poster.posts.isEmpty())
    assertTrue(world.keptFiles().isEmpty())
  }

  @Test
  fun n1AMalformedItemOrOutcomeIsSkippedAndItsBytesKept() {
    val bad = """{"at":${t - MINUTE},"late":"b","conversationId":"c"}"""
    val badClaim = """{"at":${t - MINUTE},"text":"a","late":"b","conversationId":"c","claimedAt":"x"}"""
    val badOutcome = """{"state":"nope","at":1,"slotAt":1}"""
    world.plant(
      """{"v":1,"notify":true,"title":"t","items":{"bad":$bad,"claim":$badClaim,"good":{"at":${t - MINUTE},"text":"a","late":"b","conversationId":"c"}},"outcomes":{"odd":$badOutcome}}"""
    )
    world.core.pass(RemindPass.ALARM, t - HOUR)
    assertEquals(listOf("good"), world.poster.posts.map { it.tag })
    val reply = world.sync(Spec("bad", t + HOUR), Spec("fresh", t + HOUR))
    assertEquals(listOf("fresh"), reply.pending)
    assertEquals(listOf("good"), reply.outcomes.map { it.key })
    assertNull(code(world.core.ack(keysText("good", "odd"))))
    val items = world.doc().obj("items")!!
    assertEquals(bad, SchedJson.stringify(items["bad"]!!))
    assertEquals(badClaim, SchedJson.stringify(items["claim"]!!))
    assertEquals(badOutcome, SchedJson.stringify(world.doc().obj("outcomes")!!["odd"]!!))
    assertNull(code(world.core.clear()))
    assertTrue(world.itemKeys().isEmpty())
    assertEquals(badOutcome, SchedJson.stringify(world.doc().obj("outcomes")!!["odd"]!!))
  }

  @Test
  fun n1BoundsOfAPayloadItem() {
    val emoji = "😀"
    val good = listOf(
      Spec("k".repeat(512), t + HOUR, text = emoji.repeat(500), late = "x".repeat(1500), conversationId = "c".repeat(200)),
      Spec("zero", t + HOUR, text = "", late = "")
    )
    val bad = listOf(
      Spec("k".repeat(513), t + HOUR), Spec("", t + HOUR), Spec("tab\t", t + HOUR),
      Spec("a", t + HOUR, text = emoji.repeat(501)), Spec("b", t + HOUR, late = "x".repeat(1501)),
      Spec("c", t + HOUR, conversationId = "c".repeat(201)), Spec("d", t + HOUR, conversationId = ""),
      Spec("e", t + HOUR, conversationId = "x\u007f"), Spec("f", -1), Spec("g", SCHED_MAX_AT + 1)
    )
    val reply = world.sync(*(good + bad).toTypedArray())
    assertEquals(good.map { it.key }, reply.pending)
    assertEquals(good.map { it.key }, world.itemKeys())
  }

  @Test
  fun n1AHeldKeyWhoseNewItemIsMalformedIsNoLongerHeld() {
    world.sync(Spec("k", t + HOUR))
    val reply = world.sync(Spec("k", t + HOUR, conversationId = ""))
    assertTrue(reply.pending.isEmpty())
    assertTrue(reply.outcomes.isEmpty())
  }

  @Test
  fun n2ACorruptFileNeverPostsAndTheNextSyncKeepsItAsideAndWorks() {
    for (text in listOf("{", "[]", """{"v":1}""", """{"v":1,"notify":true,"title":"t","items":[],"outcomes":{}}""")) {
      world.plant(text)
      for (pass in RemindPass.values()) {
        world.alarm.current = SetAlarm(t, t)
        world.core.pass(pass, t)
        assertNull(text, world.alarm.current)
      }
      assertEquals(text, "io", code(world.core.ack(keysText("k"))))
      assertEquals(text, text, world.text())
      assertTrue(world.poster.posts.isEmpty())
      world.logs.clear()
      world.sync(Spec("k", t + HOUR))
      assertEquals(text, text, world.keptFiles().single().readText())
      assertEquals(listOf("remind-set-aside"), world.logs)
      assertEquals(listOf("k"), world.itemKeys())
      world.keptFiles().forEach { it.delete() }
    }
  }

  @Test
  fun n2ASecondCorruptFileDoesNotReplaceTheFirst() {
    world.plant("first {")
    world.sync()
    world.plant("second {")
    world.sync()
    assertEquals(listOf("first {", "second {"), world.keptFiles().map { it.readText() })
  }

  @Test
  fun n2AFailedRenameOverwritesNothing() {
    world.plant("broken {")
    world.fs.failRename = { true }
    assertEquals("io", code(world.syncReply(Spec("k", t + HOUR))))
    assertEquals("broken {", world.text())
    assertTrue(world.keptFiles().isEmpty())
    assertTrue("remind-set-aside" !in world.logs)
  }

  @Test
  fun n2AFailedFolderSyncAfterSettingAsideAnswersIoAndKeepsTheBytes() {
    world.plant("broken {")
    world.fs.failSyncDir = REMIND_DIR_ONLY
    assertEquals("io", code(world.syncReply(Spec("k", t + HOUR))))
    assertEquals("broken {", world.keptFiles().single().readText())
    assertNull(world.bytes())
  }
}
