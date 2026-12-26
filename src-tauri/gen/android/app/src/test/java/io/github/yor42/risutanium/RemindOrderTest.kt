package io.github.yor42.risutanium

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Faults, process deaths, clock changes and the order of the passes.
class RemindOrderTest {
  private val worlds = ArrayList<World>()
  private val t = REMIND_T0

  private fun world() = World().also { worlds.add(it) }

  @After
  fun tearDown() = worlds.forEach { it.close() }

  private fun code(reply: RemindReply): String? = (reply as? RemindReply.Refused)?.code
  private fun code(reply: RemindSyncReply): String? = (reply as? RemindSyncReply.Refused)?.code

  // A held item `k` due a minute after the start, its alarm set.
  private fun held(vararg more: Spec): Pair<World, Spec> {
    val w = world()
    val k = Spec("k", w.clock.now + MINUTE)
    w.sync(k, *more)
    return w to k
  }

  @Test
  fun n4AClaimWriteThatFailsBeforeTheRenamePostsNothingAndRetries() {
    for (late in listOf(0L, 3 * HOUR)) {
      val (w, k) = held()
      w.clock.advanceTo(k.at + late)
      w.fs.failRename = once()
      w.fire()
      assertTrue(w.poster.posts.isEmpty())
      assertEquals("held", w.fate("k"))
      assertEquals(SetAlarm(w.clock.now + 10 * MINUTE, k.at), w.alarm.current)
      w.clock.advance(10 * MINUTE)
      w.fire()
      assertEquals("late=$late", 1, w.postCount("k"))
      assertEquals("notified", w.fate("k"))
    }
  }

  @Test
  fun n4AClaimWriteThatIsNotDurablePostsNothingAndTheNextPassRecordsMissed() {
    val (w, k) = held()
    w.clock.advanceTo(k.at)
    w.fs.failSyncDir = once(REMIND_DIR_ONLY)
    w.fire()
    assertTrue(w.poster.posts.isEmpty())
    assertEquals(SetAlarm(k.at + 10 * MINUTE, k.at), w.alarm.current)
    w.clock.advance(10 * MINUTE)
    w.fire()
    assertTrue(w.poster.posts.isEmpty())
    assertEquals("missed:not-delivered", w.fate("k"))
  }

  @Test
  fun n4AnUndurableClaimUndoneByAPowerLossIsMissedAtTheOpen() {
    val (w, k) = held()
    val old = w.bytes()!!
    w.clock.advanceTo(k.at)
    w.fs.failSyncDir = once(REMIND_DIR_ONLY)
    w.fire()
    w.stateFile.writeBytes(old)
    w.alarm.current = null
    w.restart()
    w.clock.now = k.at + 2 * MINUTE
    w.clock.sinceBoot = MINUTE
    w.sync(k)
    assertTrue(w.poster.posts.isEmpty())
    assertEquals("missed:not-delivered", w.fate("k"))
  }

  @Test
  fun n4AFailedWriteAnswersIoFromSync() {
    for (step in listOf("pre", "post")) {
      val w = world()
      if (step == "pre") w.fs.failRename = { true } else w.fs.failSyncDir = REMIND_DIR_ONLY
      assertEquals(step, "io", code(w.syncReply(Spec("k", w.clock.now + HOUR))))
      assertTrue(step, "remind-write" in w.logs)
    }
  }

  private enum class Cut { BEFORE_CLAIM, AFTER_CLAIM, AFTER_POST, BEFORE_LAST_ALARM }

  // Runs the alarm pass of `k` and keeps what a process death at `cut` would leave behind.
  private fun cutAt(w: World, cut: Cut): Snapshot {
    var taken: Snapshot? = null
    fun take() {
      if (taken == null) taken = w.snapshot()
    }
    w.alarm.sets = 0
    w.alarm.current.let { set ->
      w.alarm.current = null
      when (cut) {
        Cut.BEFORE_CLAIM -> w.fs.failWrite = { take(); false }
        Cut.AFTER_CLAIM -> w.poster.beforePost = { take() }
        Cut.AFTER_POST -> w.poster.afterPost = { take() }
        Cut.BEFORE_LAST_ALARM -> w.alarm.onSet = { if (w.alarm.sets == 2) take() }
      }
      w.core.pass(RemindPass.ALARM, set!!.from)
    }
    w.fs.failWrite = null
    w.poster.beforePost = null
    w.poster.afterPost = null
    w.alarm.onSet = null
    return taken!!
  }

  @Test
  fun n5ADeathAtAnyStepNeverPostsTwiceAndTheNextReminderKeepsAnAlarm() {
    for (cut in Cut.values()) {
      for (late in listOf(0L, 3 * HOUR)) {
        val next = Spec("next", t + 10 * HOUR)
        val (w, k) = held(next)
        w.clock.advanceTo(k.at + late)
        w.restore(cutAt(w, cut))
        w.restart()
        val name = "$cut late=$late"
        val alarm = w.alarm.current
        assertTrue("$name no alarm", alarm != null && alarm.atMs <= next.at)
        w.clock.advanceTo(maxOf(w.clock.now, alarm!!.atMs))
        w.fire()
        assertTrue(name, w.postCount("k") <= 1)
        val expected = when (cut) {
          Cut.BEFORE_CLAIM -> "notified"
          Cut.AFTER_CLAIM -> "missed:not-delivered"
          Cut.AFTER_POST, Cut.BEFORE_LAST_ALARM -> "notified"
        }
        assertEquals(name, expected, w.fate("k"))
        assertEquals(name, if (cut == Cut.AFTER_CLAIM) 0 else 1, w.postCount("k"))
        assertEquals(name, "held", w.fate("next"))
        assertEquals(name, next.at, w.alarm.current?.atMs)
      }
    }
  }

  @Test
  fun n5ADeathAfterThePostReadsMissedOnceTheNotificationIsGone() {
    val (w, k) = held()
    w.clock.advanceTo(k.at)
    w.restore(cutAt(w, Cut.AFTER_POST))
    w.restart()
    w.poster.active.clear()
    w.sync(k)
    assertEquals("missed:not-delivered", w.fate("k"))
    assertEquals(1, w.postCount("k"))
  }

  @Test
  fun n5ADeathWithNothingToPostKeepsTheAlarmOfTheFutureReminder() {
    val w = world()
    w.plant(
      """{"v":1,"notify":true,"title":"t","items":{"gone":{"at":${t - MINUTE},"text":"a","late":"b","conversationId":"c","claimedAt":1},"next":{"at":${t + HOUR},"text":"a","late":"b","conversationId":"c"}},"outcomes":{}}"""
    )
    w.alarm.current = SetAlarm(t, t)
    var left: Snapshot? = null
    w.fs.failWrite = {
      if (left == null) left = w.snapshot()
      false
    }
    w.fire()
    assertEquals(SetAlarm(t + HOUR, t + HOUR), left!!.alarm)
  }

  private fun clockWorld(vararg items: Pair<String, Long>): World {
    // The phone started at 08:00 and it is 08:00 now.
    val w = world()
    w.clock.now = eight()
    w.clock.sinceBoot = 0
    w.sync(*items.map { Spec(it.first, it.second) }.toTypedArray())
    w.clock.advance(HOUR)
    return w
  }

  private fun eight() = t
  private fun clockTime(hour: Int, minute: Int = 0) = eight() + (hour - 8) * HOUR + minute * MINUTE

  @Test
  fun n6ClockForwardByLessThanTheUptimePostsALateItem() {
    val w = clockWorld("k" to clockTime(9, 15))
    w.clock.now = clockTime(9, 30)
    w.fire()
    assertEquals(1, w.postCount("k"))
    assertEquals("late k", w.poster.posts.single().body)
  }

  @Test
  fun n6ClockForwardByMoreThanTheUptimeDoesNotPostWhatFellBeforeTheNewStart() {
    val w = clockWorld("early" to clockTime(10, 30), "later" to clockTime(11, 30))
    w.clock.now = clockTime(12)
    w.fire()
    assertEquals(0, w.postCount("early"))
    assertEquals(1, w.postCount("later"))
    assertEquals("held", w.fate("early"))
    w.sync(Spec("early", clockTime(10, 30)), Spec("later", clockTime(11, 30)))
    assertEquals("missed:not-delivered", w.fate("early"))
  }

  @Test
  fun n6ClockBackToTheTrueTimeMakesAPassedOverItemWaitAgain() {
    val w = clockWorld("early" to clockTime(10, 30))
    w.clock.now = clockTime(12)
    w.fire()
    assertEquals("held", w.fate("early"))
    w.clock.now = clockTime(9, 5)
    assertNull(w.alarm.current)
    w.core.pass(RemindPass.PACKAGE_REPLACED)
    assertEquals(SetAlarm(clockTime(10, 30), clockTime(10, 30)), w.alarm.current)
    w.clock.advanceTo(clockTime(10, 30))
    w.fire()
    assertEquals(1, w.postCount("early"))
  }

  @Test
  fun n6ClockBackWaitsForTheDueTime() {
    val w = clockWorld("k" to clockTime(9, 15))
    w.clock.now = clockTime(6)
    w.fire()
    assertTrue(w.poster.posts.isEmpty())
    assertEquals(SetAlarm(clockTime(9, 15), clockTime(9, 15)), w.alarm.current)
    w.clock.advanceTo(clockTime(9, 15))
    w.fire()
    assertEquals(1, w.postCount("k"))
  }

  @Test
  fun n6ClockBackBehindAPassedOverItemPostsItOnceUnlessAlreadyMissed() {
    for (recorded in listOf(false, true)) {
      // Made before the phone was switched off across 07:30; it started again at 08:00.
      val w = world()
      w.clock.now = clockTime(7)
      w.sync(Spec("k", clockTime(7, 30)))
      w.restart()
      w.clock.now = clockTime(9)
      w.clock.sinceBoot = HOUR
      if (recorded) w.sync(Spec("k", clockTime(7, 30)))
      w.clock.now = clockTime(7, 40)
      w.sync(Spec("k", clockTime(7, 30)))
      if (recorded) {
        assertEquals("missed:not-delivered", w.fate("k"))
        assertTrue(w.poster.posts.isEmpty())
      } else {
        assertEquals("notified", w.fate("k"))
        w.sync(Spec("k", clockTime(7, 30)))
        assertEquals(1, w.postCount("k"))
      }
    }
  }

  @Test
  fun n6ABootWithAClockBehindFollowsTheCorrectedClock() {
    val w = world()
    w.clock.now = clockTime(7)
    w.sync(Spec("k", clockTime(7, 30)))
    w.restart()
    w.clock.now = clockTime(6)
    w.clock.sinceBoot = MINUTE
    w.core.pass(RemindPass.BOOT)
    w.clock.now = clockTime(8)
    w.sync(Spec("k", clockTime(7, 30)))
    assertEquals("missed:not-delivered", w.fate("k"))
  }

  private enum class Event { BOOT, PACKAGE_REPLACED, SYNC, FIRE, OTHER }

  private fun orders(events: List<Event>): List<List<Event>> =
    if (events.isEmpty()) listOf(emptyList()) else events.flatMap { first -> orders(events - first).map { listOf(first) + it } }

  private class Case(val name: String, val late: Long, val sinceBoot: (Long) -> Long, val fate: String)

  @Test
  fun n10EveryOrderOfThePassesEndsTheSame() {
    val cases = listOf(
      Case("phone off", 30 * MINUTE, { it - MINUTE }, "missed:not-delivered"),
      Case("locked under an hour", 30 * MINUTE, { it + MINUTE }, "notified"),
      Case("locked over an hour", 2 * HOUR, { it + MINUTE }, "missed:not-delivered"),
      Case("force stop under an hour", 30 * MINUTE, { LONG_UP }, "notified"),
      Case("force stop over an hour", 2 * HOUR, { LONG_UP }, "missed:not-delivered"),
      Case("update across due", MINUTE, { LONG_UP }, "notified")
    )
    for (case in cases) {
      for (order in orders(Event.values().toList())) {
        for (live in listOf(true, false)) {
          val w = world()
          val old = Spec("old", w.clock.now + MINUTE)
          val now = old.at + case.late
          val due = Spec("due", now)
          w.sync(old, due)
          w.alarm.current = null
          w.clock.now = now
          w.clock.sinceBoot = case.sinceBoot(case.late)
          for (event in order) {
            if (!live) w.restart()
            when (event) {
              Event.BOOT -> w.core.pass(RemindPass.BOOT)
              Event.PACKAGE_REPLACED -> w.core.pass(RemindPass.PACKAGE_REPLACED)
              Event.SYNC -> w.sync(old, due)
              Event.FIRE -> {
                val alarm = w.alarm.current
                if (alarm != null && alarm.atMs <= w.clock.now + 5 * SECOND) {
                  w.clock.advanceTo(maxOf(w.clock.now, alarm.atMs))
                  w.fire()
                }
              }
              Event.OTHER -> w.core.pass(RemindPass.ALARM, due.at)
            }
          }
          val name = "${case.name} $order live=$live"
          assertEquals(name, case.fate, w.fate("old"))
          assertEquals(name, if (case.fate == "notified") 1 else 0, w.postCount("old"))
          assertEquals(name, 1, w.postCount("due"))
        }
      }
    }
  }

  private fun outcomeWriteFails(w: World, step: String) {
    // The first write of the pass is the claim, the second the outcome.
    if (step == "pre") w.fs.failRename = nth(2) else w.fs.failSyncDir = nth(2, REMIND_DIR_ONLY)
  }

  @Test
  fun n24AnUnwrittenOutcomeNeverPostsAgainAndReadsNotifiedWhereItCanBeProven() {
    for (proof in listOf("process", "active", "none")) {
      val (w, k) = held()
      w.clock.advanceTo(k.at)
      outcomeWriteFails(w, "pre")
      w.fire()
      assertEquals(1, w.postCount("k"))
      assertEquals(SetAlarm(w.clock.now + 10 * MINUTE, w.clock.now), w.alarm.current)
      if (proof != "process") w.restart()
      if (proof != "active") w.poster.active.clear()
      w.clock.advance(10 * MINUTE)
      w.fire()
      assertEquals(proof, 1, w.postCount("k"))
      assertEquals(proof, if (proof == "none") "missed:not-delivered" else "notified", w.fate("k"))
    }
  }

  @Test
  fun n24AnUnwrittenOutcomeAnswersIoFromSync() {
    val (w, k) = held()
    w.clock.advanceTo(k.at)
    outcomeWriteFails(w, "pre")
    assertEquals("io", code(w.syncReply(k)))
    assertTrue(w.alarm.current!!.atMs <= w.clock.now + 10 * MINUTE)
  }

  @Test
  fun n24AnUndurableOutcomeUndoneByAPowerLossReadsMissedWithoutAPost() {
    val (w, k) = held()
    w.clock.advanceTo(k.at)
    var claimed: ByteArray? = null
    w.poster.beforePost = { claimed = w.bytes() }
    outcomeWriteFails(w, "post")
    w.fire()
    assertEquals("notified", w.fate("k"))
    w.stateFile.writeBytes(claimed!!)
    w.restart()
    w.poster.active.clear()
    w.sync(k)
    assertEquals("missed:not-delivered", w.fate("k"))
    assertEquals(1, w.postCount("k"))
  }

  // k is stored for an instant that passed while the phone was off or being updated; the zone then changes.
  @Test
  fun n25AMovedReminderPassedOverByTheStartPassesStillPostsOnce() {
    for (start in listOf(RemindPass.BOOT, RemindPass.PACKAGE_REPLACED)) {
      for (syncFirst in listOf(true, false)) {
        for (other in listOf(false, true)) {
          for (phoneOff in listOf(true, false)) {
            val w = world()
            val old = Spec("k", w.clock.now + MINUTE)
            w.sync(old)
            w.restart()
            w.alarm.current = null
            w.clock.advanceTo(old.at + 3 * HOUR)
            if (phoneOff) w.clock.sinceBoot = MINUTE
            val moved = old.copy(at = w.clock.now + HOUR)
            val name = "$start syncFirst=$syncFirst other=$other off=$phoneOff"
            val steps = mutableListOf<() -> Unit>({ w.core.pass(start) }, { w.sync(moved) })
            if (syncFirst) steps.reverse()
            if (other) steps.add(1) { w.core.pass(RemindPass.ALARM, w.clock.now) }
            steps.forEach { it() }
            assertEquals(name, "held", w.fate("k"))
            assertEquals(name, SetAlarm(moved.at, moved.at), w.alarm.current)
            assertTrue(name, w.poster.posts.isEmpty())
            w.clock.advanceTo(moved.at)
            w.fire()
            assertEquals(name, 1, w.postCount("k"))
            assertEquals(name, "notified", w.fate("k"))
          }
        }
      }
    }
  }

  @Test
  fun n25ASettledKeyDoesNotComeBackInTheSameOrders() {
    for (kind in listOf("posted", "unproven")) {
      for (start in listOf(RemindPass.BOOT, RemindPass.PACKAGE_REPLACED)) {
        for (syncFirst in listOf(true, false)) {
          val (w, k) = held()
          w.clock.advanceTo(k.at)
          if (kind == "unproven") w.fs.failSyncDir = once(REMIND_DIR_ONLY)
          w.fire()
          val posts = w.postCount("k")
          w.restart()
          w.poster.active.clear()
          val moved = k.copy(at = w.clock.now + HOUR)
          val steps = mutableListOf<() -> Unit>({ w.core.pass(start) }, { w.sync(moved) })
          if (syncFirst) steps.reverse()
          steps.forEach { it() }
          w.clock.advanceTo(moved.at)
          w.core.pass(RemindPass.ALARM, moved.at)
          w.sync(moved)
          val name = "$kind $start syncFirst=$syncFirst"
          assertEquals(name, posts, w.postCount("k"))
          assertTrue(name, w.itemKeys().isEmpty())
        }
      }
    }
  }

  @Test
  fun n26AFailedReadInAPassChangesNothingAndRetries() {
    for (pass in RemindPass.values()) {
      val (w, k) = held()
      w.clock.advanceTo(k.at + 3 * HOUR)
      val before = w.bytes()!!
      w.fs.failRead = once()
      w.core.pass(pass, k.at)
      assertArrayEquals(pass.name, before, w.bytes())
      assertTrue(pass.name, w.poster.posts.isEmpty())
      val from = if (pass == RemindPass.ALARM) k.at else w.clock.now
      assertEquals(pass.name, SetAlarm(w.clock.now + 10 * MINUTE, from), w.alarm.current)
      assertTrue(pass.name, w.keptFiles().isEmpty())
      w.clock.advance(10 * MINUTE)
      w.fire()
      assertEquals(pass.name, if (pass == RemindPass.ALARM) 1 else 0, w.postCount("k"))
    }
  }

  @Test
  fun n26AFailedReadAnswersIoFromSyncAndAck() {
    val (w, k) = held()
    val before = w.bytes()!!
    w.alarm.current = null
    w.fs.failRead = once()
    assertEquals("io", code(w.syncReply(k)))
    assertEquals(SetAlarm(w.clock.now + 10 * MINUTE, w.clock.now), w.alarm.current)
    w.fs.failRead = once()
    assertEquals("io", code(w.core.ack(keysText("k"))))
    assertArrayEquals(before, w.bytes())
    assertTrue(w.keptFiles().isEmpty())
  }

  private fun assertNothingArmsOrPosts(w: World, name: String) {
    w.fs.failRead = null
    w.restart()
    for (pass in RemindPass.values()) {
      w.core.pass(pass, 0)
      assertNull("$name $pass", w.alarm.current)
    }
    assertTrue(name, w.poster.posts.isEmpty())
  }

  @Test
  fun n27ClearMovesAsideEveryFileItCannotUse() {
    for (kind in listOf("one failed read", "failing reads", "corrupt", "newer")) {
      val (w, k) = held()
      when (kind) {
        "corrupt" -> w.plant("broken {")
        "newer" -> w.plant(w.text().replace("\"v\":1", "\"v\":2"))
      }
      val before = w.bytes()!!
      if (kind == "one failed read") w.fs.failRead = once()
      if (kind == "failing reads") w.fs.failRead = { true }
      assertNull(kind, code(w.core.clear()))
      assertNull(kind, w.alarm.current)
      if (kind == "one failed read") {
        // The second read succeeded, so the file was cleared in place.
        assertTrue(kind, w.keptFiles().isEmpty())
        assertTrue(kind, w.itemKeys().isEmpty())
      } else {
        assertArrayEquals(kind, before, w.keptFiles().single().readBytes())
        assertNull(kind, w.bytes())
        assertTrue(kind, "remind-set-aside" in w.logs)
      }
      w.clock.advanceTo(k.at)
      assertNothingArmsOrPosts(w, kind)
    }
  }

  @Test
  fun n27ClearAnswersIoWhileTheFileCannotBeMoved() {
    val (w, _) = held()
    w.plant("broken {")
    w.fs.failRename = { true }
    assertEquals("io", code(w.core.clear()))
    assertEquals("broken {", w.text())
    assertTrue(w.keptFiles().isEmpty())
  }

  @Test
  fun n27ARepeatedClearIsOkOnlyOnceTheFolderSyncSucceeded() {
    val (w, _) = held()
    w.plant("broken {")
    w.fs.failSyncDir = REMIND_DIR_ONLY
    assertEquals("io", code(w.core.clear()))
    assertNull(w.bytes())
    assertEquals("io", code(w.core.clear()))
    w.fs.failSyncDir = null
    w.fs.log.clear()
    assertNull(code(w.core.clear()))
    assertEquals(listOf("syncDir:remind"), w.fs.log)
  }
}
