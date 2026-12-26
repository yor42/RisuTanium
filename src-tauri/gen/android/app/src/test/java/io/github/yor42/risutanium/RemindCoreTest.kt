package io.github.yor42.risutanium

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RemindCoreTest {
  private val worlds = ArrayList<World>()
  private val world = world()
  private val t = REMIND_T0

  private fun world() = World().also { worlds.add(it) }

  @After
  fun tearDown() = worlds.forEach { it.close() }

  private fun code(reply: RemindReply): String? = (reply as? RemindReply.Refused)?.code
  private fun code(reply: RemindSyncReply): String? = (reply as? RemindSyncReply.Refused)?.code

  private val emoji500 = "😀".repeat(500)

  @Test
  fun n3DueItemsPostAndTheAlarmMovesToTheFutureOne() {
    val one = Spec("one", t + MINUTE, late = "$emoji500 (09:00)")
    val two = Spec("two", t + 2 * MINUTE)
    val three = Spec("three", t + 3 * MINUTE)
    val later = Spec("later", t + 3 * HOUR)
    world.sync(one, two, three, later)
    world.clock.advanceTo(t + 7 * MINUTE)
    world.page.calls = 0
    world.core.pass(RemindPass.ALARM, one.at)
    assertEquals(
      listOf(
        Posted("one", "Reminder", "$emoji500 (09:00)", "conv-one"),
        Posted("two", "Reminder", "text of two", "conv-two"),
        Posted("three", "Reminder", "text of three", "conv-three")
      ),
      world.poster.posts
    )
    assertEquals(SetAlarm(later.at, later.at), world.alarm.current)
    assertEquals(listOf("later"), world.itemKeys())
    assertEquals(1, world.page.calls)
    assertEquals("notified", world.fate("one"))
    assertEquals(RemindOutcome("one", "notified", null, world.clock.now, one.at), world.outcomes()["one"])
  }

  @Test
  fun n3TheLateTextIsUsedOnlyMoreThanFiveMinutesLate() {
    val exact = Spec("exact", t + MINUTE)
    val over = Spec("over", t + MINUTE - 1)
    world.sync(exact, over)
    world.clock.advanceTo(t + 6 * MINUTE)
    world.core.pass(RemindPass.ALARM, over.at)
    assertEquals(listOf("text of exact", "late over"), world.poster.posts.map { it.body })
  }

  @Test
  fun n3TheSwitchPermissionAndAThrowingPostGiveTheirReasons() {
    for ((name, reason) in listOf("off" to "reminders-off", "denied" to "notifications-off", "throws" to "not-delivered")) {
      val w = world()
      w.sync(Spec(name, w.clock.now + MINUTE))
      w.clock.advance(2 * MINUTE)
      w.poster.permitted = name != "denied"
      w.poster.failPost = name == "throws"
      w.sync(Spec(name, w.clock.now - MINUTE), notify = name != "off")
      assertEquals(name, "missed:$reason", w.fate(name))
      assertTrue(name, w.poster.posts.isEmpty())
    }
  }

  @Test
  fun n3TheAlarmPassRecordsNotificationsOffAndNotAllowedIsFinal() {
    world.sync(Spec("k", t + MINUTE))
    world.clock.advanceTo(t + 2 * HOUR)
    world.poster.permitted = false
    world.page.calls = 0
    world.fire()
    assertEquals("missed:notifications-off", world.fate("k"))
    assertEquals(1, world.page.calls)
    assertNull(world.alarm.current)
  }

  @Test
  fun n3ThePageIsToldOnceOnlyWhenAPassRecordedSomething() {
    val k = Spec("k", t + MINUTE)
    world.sync(k)
    assertEquals(0, world.page.calls)
    world.clock.advanceTo(t + 2 * MINUTE)
    world.core.pass(RemindPass.BOOT)
    world.core.pass(RemindPass.PACKAGE_REPLACED)
    assertEquals(0, world.page.calls)
    world.page.fail = true
    world.fire()
    assertEquals(1, world.page.calls)
    assertEquals("notified", world.fate("k"))
    assertTrue("remind-page" in world.logs)
  }

  @Test
  fun n3AnUnsettableAlarmAnswersAlarmAndTheFileIsSaved() {
    world.alarm.fail = true
    assertEquals("alarm", code(world.syncReply(Spec("k", t + HOUR))))
    assertEquals(listOf("k"), world.itemKeys())
    assertTrue("remind-alarm" in world.logs)
  }

  @Test
  fun n7AnAbsentDueKeyIsDroppedWithoutPostOrOutcome() {
    world.sync(Spec("k", t + MINUTE))
    world.clock.advanceTo(t + 2 * MINUTE)
    val reply = world.sync()
    assertTrue(reply.pending.isEmpty())
    assertTrue(reply.outcomes.isEmpty())
    assertTrue(world.poster.posts.isEmpty())
    assertEquals("gone", world.fate("k"))
  }

  @Test
  fun n7AHeldKeyMovedIntoTheFutureDoesNotPost() {
    world.sync(Spec("k", t + MINUTE))
    world.clock.advanceTo(t + 2 * MINUTE)
    val reply = world.sync(Spec("k", t + HOUR, text = "moved"))
    assertEquals(listOf("k"), reply.pending)
    assertTrue(world.poster.posts.isEmpty())
    assertEquals(SetAlarm(t + HOUR, t + HOUR), world.alarm.current)
  }

  @Test
  fun n7AHeldKeyWithANewPastTimeIsJudgedAtTheNewTime() {
    world.sync(Spec("near", t + 10 * HOUR), Spec("far", t + 10 * HOUR))
    world.clock.advanceTo(t + 2 * HOUR)
    world.sync(Spec("near", t + 2 * HOUR - MINUTE, text = "edited"), Spec("far", t + MINUTE))
    assertEquals(listOf("near"), world.poster.posts.map { it.tag })
    assertEquals("edited", world.poster.posts.single().body)
    assertEquals("missed:not-delivered", world.fate("far"))
    assertEquals(t + MINUTE, world.outcomes()["far"]!!.slotAt)
  }

  @Test
  fun n7AKeyThatIsNotHeldIsAddedOnlyForTheFutureAndWithoutAnOutcome() {
    val reply = world.sync(Spec("past", t - 1), Spec("now", t), Spec("future", t + 1))
    assertEquals(listOf("future"), reply.pending)
    assertTrue(world.poster.posts.isEmpty())
    world.clock.advanceTo(t + 1)
    world.fire()
    assertEquals("notified", world.fate("future"))
    val again = world.sync(Spec("future", t + HOUR))
    assertTrue(again.pending.isEmpty())
    assertEquals(listOf("future"), again.outcomes.map { it.key })
  }

  @Test
  fun n7AMalformedPayloadChangesNothing() {
    world.sync(Spec("k", t + HOUR))
    val before = world.bytes()!!
    val alarm = world.alarm.current
    for (text in listOf(
      "", "{", "[]", """{"v":2,"notify":true,"title":"t","items":[]}""", """{"v":1,"notify":"yes","title":"t","items":[]}""",
      """{"v":1,"notify":true,"items":[]}""", """{"v":1,"notify":true,"title":"t","items":{}}"""
    )) {
      assertEquals(text, "malformed", code(world.core.sync(text)))
    }
    assertArrayEquals(before, world.bytes())
    assertEquals(alarm, world.alarm.current)
    for (text in listOf("{}", "[1]", """["a",2]""")) assertEquals(text, "malformed", code(world.core.ack(text)))
  }

  // One row of the verdict grid. Rows with `from` run through the alarm pass, the others through sync.
  private class Row(val late: Long, val from: String, val start: Long, val on: Boolean, val sync: Boolean, val live: Boolean)

  private fun runRow(row: Row): Pair<String, Int> {
    val w = world()
    val at = w.clock.now + MINUTE
    val spec = Spec("k", at)
    w.sync(spec, notify = row.on)
    if (!row.live) w.restart()
    w.clock.now = at + row.late
    w.clock.sinceBoot = w.clock.now - (at + row.start)
    if (row.sync) {
      w.sync(spec, notify = row.on)
    } else {
      val from = when (row.from) {
        "due" -> at
        "later" -> at + 1
        else -> null
      }
      w.core.pass(RemindPass.ALARM, from)
    }
    return w.fate("k") to w.postCount("k")
  }

  @Test
  fun n8PassAndSyncFollowTheVerdictOnAFreshAndALiveCore() {
    for (sync in listOf(true, false)) {
      for (late in listOf(0L, HOUR - 1, HOUR, 3 * HOUR)) {
        for (from in if (sync) listOf("missing") else listOf("due", "later", "missing")) {
          for (start in listOf(-HOUR, 0L, 1L)) {
            if (late < start) continue
            for (on in listOf(true, false)) {
              val deliver = on && start <= 0 && (from == "due" || late < HOUR)
              val expected = when {
                deliver -> "notified"
                !sync -> "held"
                !on -> "missed:reminders-off"
                else -> "missed:not-delivered"
              }
              for (live in listOf(true, false)) {
                val name = "sync=$sync late=$late from=$from start=$start on=$on live=$live"
                val result = runRow(Row(late, from, start, on, sync, live))
                assertEquals(name, expected to (if (deliver) 1 else 0), result)
              }
            }
          }
        }
      }
    }
  }

  @Test
  fun n8AClaimedItemIsNeverPostedAgain() {
    world.plant(
      """{"v":1,"notify":true,"title":"t","items":{"k":{"at":${t - 10 * MINUTE},"text":"a","late":"b","conversationId":"c","claimedAt":${t - 10 * MINUTE}}},"outcomes":{}}"""
    )
    world.sync(Spec("k", t - 10 * MINUTE))
    assertTrue(world.poster.posts.isEmpty())
    assertEquals("missed:not-delivered", world.fate("k"))
  }

  @Test
  fun n8TheSwitchOffInEitherTheStoredOrTheSentValueNeverPosts() {
    for ((stored, sent) in listOf(false to true, true to false, false to false)) {
      val w = world()
      val spec = Spec("k", w.clock.now + MINUTE)
      w.sync(spec, notify = stored)
      w.clock.advance(2 * MINUTE)
      w.sync(spec, notify = sent)
      assertEquals("$stored $sent", "missed:reminders-off", w.fate("k"))
      assertTrue(w.poster.posts.isEmpty())
    }
  }

  @Test
  fun n8WithTheSwitchOffNoAlarmIsSet() {
    world.sync(Spec("k", t + HOUR))
    assertEquals(SetAlarm(t + HOUR, t + HOUR), world.alarm.current)
    world.sync(Spec("k", t + HOUR), notify = false)
    assertNull(world.alarm.current)
    world.core.pass(RemindPass.BOOT)
    assertNull(world.alarm.current)
    world.sync(Spec("k", t + HOUR))
    assertEquals(SetAlarm(t + HOUR, t + HOUR), world.alarm.current)
  }

  @Test
  fun n9BootAndUpdatePassesOnlySetTheAlarm() {
    val at = t + MINUTE
    for (pass in listOf(RemindPass.BOOT, RemindPass.PACKAGE_REPLACED)) {
      // late, started after the due time, expected alarm
      val rows = listOf(
        Triple(HOUR - 1, false, true),
        Triple(HOUR, false, false),
        Triple(MINUTE, true, false),
        Triple(-MINUTE, false, false)
      )
      for ((late, restartedAfter, handed) in rows) {
        val w = world()
        w.sync(Spec("k", at))
        val before = w.bytes()!!
        w.restart()
        w.alarm.current = null
        w.clock.now = at + late
        w.clock.sinceBoot = if (restartedAfter) late - 1 else LONG_UP
        w.core.pass(pass)
        val name = "$pass late=$late after=$restartedAfter"
        assertArrayEquals(name, before, w.bytes())
        assertTrue(name, w.poster.posts.isEmpty())
        when {
          late < 0 -> assertEquals(name, SetAlarm(at, at), w.alarm.current)
          handed -> {
            assertEquals(name, SetAlarm(w.clock.now + 5 * SECOND, at), w.alarm.current)
            w.clock.advance(5 * SECOND)
            w.fire()
            assertEquals(name, 1, w.postCount("k"))
            assertEquals(name, "notified", w.fate("k"))
            assertNull(name, w.alarm.current)
          }
          else -> assertNull(name, w.alarm.current)
        }
      }
    }
  }

  @Test
  fun n9TheHandOffAlarmAnswersForTheEarliestOfWhatItCovers() {
    val early = Spec("early", t + MINUTE)
    val later = Spec("later", t + 2 * HOUR)
    world.sync(early, later)
    world.clock.advanceTo(t + 2 * MINUTE)
    world.core.pass(RemindPass.BOOT)
    assertEquals(SetAlarm(world.clock.now + 5 * SECOND, early.at), world.alarm.current)
  }

  @Test
  fun n9AClaimedItemWaitsForTheNextAlarmOrSync() {
    world.plant(
      """{"v":1,"notify":true,"title":"t","items":{"k":{"at":${t - MINUTE},"text":"a","late":"b","conversationId":"c","claimedAt":${t - MINUTE}}},"outcomes":{}}"""
    )
    val before = world.bytes()!!
    world.core.pass(RemindPass.BOOT)
    assertArrayEquals(before, world.bytes())
    assertEquals(SetAlarm(t + 10 * MINUTE, t), world.alarm.current)
  }

  private fun claimedPlant(vararg outcomes: String) = world.plant(
    """{"v":1,"notify":true,"title":"t","items":{"shown":{"at":${t - MINUTE},"text":"a","late":"b","conversationId":"c","claimedAt":1},"lost":{"at":${t - MINUTE},"text":"a","late":"b","conversationId":"c","claimedAt":1},"held":{"at":${t + HOUR},"text":"a","late":"b","conversationId":"c"}},"outcomes":{${outcomes.joinToString(",")}}}"""
  )

  @Test
  fun n11ClearSettlesClaimsDropsTheItemsAndKeepsTheOutcomes() {
    claimedPlant(""""old":{"state":"notified","at":1,"slotAt":1}""")
    world.poster.active.add("shown")
    world.alarm.current = SetAlarm(t + HOUR, t + HOUR)
    assertNull(code(world.core.clear()))
    assertNull(world.alarm.current)
    assertTrue(world.itemKeys().isEmpty())
    assertEquals(setOf("old", "shown", "lost"), world.outcomes().keys)
    assertEquals("notified", world.fate("shown"))
    assertEquals("missed:not-delivered", world.fate("lost"))
    for (key in listOf("shown", "lost")) world.sync(Spec(key, t + HOUR))
    assertTrue(world.itemKeys().isEmpty())
    world.clock.advanceTo(t + HOUR)
    world.core.pass(RemindPass.ALARM, t)
    assertTrue(world.poster.posts.isEmpty())
  }

  @Test
  fun n11ClearAnswersIoWhenItsWriteIsNotDurable() {
    for (step in listOf("pre", "post")) {
      claimedPlant()
      world.fs.failRename = null
      world.fs.failSyncDir = null
      if (step == "pre") world.fs.failRename = { true } else world.fs.failSyncDir = REMIND_DIR_ONLY
      assertEquals(step, "io", code(world.core.clear()))
      assertNull(step, world.alarm.current)
    }
  }

  @Test
  fun n11ClearOfAnAbsentFileCreatesNothing() {
    world.alarm.current = SetAlarm(t, t)
    assertNull(code(world.core.clear()))
    assertNull(world.alarm.current)
    assertFalse(world.dir.exists())
    assertTrue(world.fs.log.isEmpty())
  }

  private fun withTwoOutcomes() {
    world.sync(Spec("a", t + MINUTE), Spec("b", t + MINUTE))
    world.clock.advanceTo(t + 2 * MINUTE)
    world.fire()
  }

  @Test
  fun n12AckRemovesOnlyTheNamedOutcomes() {
    withTwoOutcomes()
    assertNull(code(world.core.ack(keysText("a", "unknown"))))
    assertEquals(setOf("b"), world.outcomes().keys)
    assertEquals(listOf("b"), world.sync().outcomes.map { it.key })
  }

  @Test
  fun n12AnUnwrittenAckLeavesTheOutcomes() {
    withTwoOutcomes()
    world.fs.failRename = { true }
    assertEquals("io", code(world.core.ack(keysText("a", "b"))))
    assertEquals(setOf("a", "b"), world.outcomes().keys)
  }

  @Test
  fun n12AnAckOfAnAbsentFileIsOk() {
    assertNull(code(world.core.ack(keysText("a"))))
    assertNull(world.bytes())
  }

  @Test
  fun n22TheChannelIsPreparedByASyncThatHoldsAnItemAndBeforeAnyPost() {
    assertTrue(world.poster.events.isEmpty())
    world.sync()
    assertTrue(world.poster.events.isEmpty())
    world.sync(Spec("k", t + MINUTE))
    assertEquals(listOf("prepare"), world.poster.events)
    world.clock.advanceTo(t + 2 * MINUTE)
    world.poster.events.clear()
    world.sync(Spec("k", t + MINUTE))
    assertEquals(listOf("prepare", "post"), world.poster.events)
  }

  @Test
  fun n22AThrowingPrepareDoesNotFailTheSync() {
    world.poster.failPrepare = true
    assertEquals(listOf("k"), world.sync(Spec("k", t + MINUTE)).pending)
    assertTrue("remind-poster" in world.logs)
  }
}
