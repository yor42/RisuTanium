package io.github.yor42.risutanium

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

// The native restore card: its percent, its stall rule, its plan, the repost and chain decisions and the
// post gate. Each test names the behaviour it protects.
class NativeRestoreLineTest {
  private val max = Long.MAX_VALUE
  private val mib = 1024L * 1024L
  private val stallText = "Restore is waiting on the backup file."

  private class Clock(var t: Long = 0L)

  private fun tracker(clock: Clock) = RestoreStallTracker { clock.t }

  private fun title(line: RestoreLine): String {
    val percent = line.percent
    return if (percent != null) "Restoring backup: $percent%" else "Restoring backup"
  }

  private fun replyNotice() = KeepAliveNotice(
    state = NoticeState.GENERATING,
    title = "Generating a reply…",
    text = "",
    startedAtMs = 1_000_000L,
    stopLabel = "Stop",
    publicTitle = "Generating a reply…",
    stoppingTitle = "Stopping…",
    stoppedTitle = "Stopped",
    identity = NoticeIdentity("alice", "Alice"),
    avatar = null,
    target = NoticeTarget("g1", "c1")
  )

  @Test
  fun restore_percent_floors_clamps_and_reaches_100_only_at_the_end() {
    assertEquals(0, restorePercent(0L, 1000L))
    assertEquals(99, restorePercent(995L, 1000L))
    assertEquals(100, restorePercent(1000L, 1000L))
    assertEquals(100, restorePercent(1500L, 1000L))
    assertEquals(0, restorePercent(1L, 300L))
    assertEquals(33, restorePercent(1L, 3L))
    assertEquals(66, restorePercent(2L, 3L))
  }

  @Test
  fun restore_percent_is_null_without_planned_bytes() {
    assertNull(restorePercent(5L, 0L))
    assertNull(restorePercent(5L, -1L))
    assertNull(restorePercent(-1L, 10L))
  }

  @Test
  fun restore_percent_has_no_overflow_and_no_zero_division() {
    assertEquals(99, restorePercent(max - 1L, max))
    assertEquals(50, restorePercent(max / 2L, max))
    assertEquals(100, restorePercent(max, 1L))
    assertEquals(100, restorePercent(max / 100L + 1L, 50L))
  }

  @Test
  fun restore_line_exists_exactly_while_copying() {
    val stall = tracker(Clock())
    assertNull(restoreLineOf(-1L, 5L, stall))
    assertEquals(RestoreLine(null, false), restoreLineOf(0L, -1L, stall))
    assertEquals(RestoreLine(50, false), restoreLineOf(5L, 10L, stall))
  }

  @Test
  fun restore_plan_replaces_a_stoppable_reply_plan_with_no_action() {
    val reply = noticePlan(replyNotice(), false, 33)
    assertEquals("Stop", reply.actionLabel)
    val plan = shownNoticePlan(RestoreLine(42, false), ::title, { stallText }, 33) { reply }
    assertNotNull(plan)
    plan!!
    assertEquals("Restoring backup: 42%", plan.title)
    assertEquals("", plan.text)
    assertNull(plan.actionLabel)
    assertEquals("Restoring backup: 42%", plan.publicVersion.title)
    assertNull(plan.publicVersion.actionLabel)
    assertFalse(plan.chronometer)
    assertFalse(plan.publicVersion.chronometer)
    assertNull(plan.largeIconKey)
    assertNull(plan.target)
    assertNull(plan.bigText)
  }

  @Test
  fun restore_plan_without_a_page_plan_has_the_line_title_and_no_action() {
    val plan = shownNoticePlan(RestoreLine(null, false), ::title, { stallText }, 33) { null }
    assertNotNull(plan)
    plan!!
    assertEquals("Restoring backup", plan.title)
    assertNull(plan.actionLabel)
    assertNull(plan.publicVersion.actionLabel)
    assertNull(plan.target)
  }

  @Test
  fun the_page_plan_returns_unchanged_when_no_restore_copies() {
    val page = noticePlan(replyNotice(), false, 33)
    assertSame(page, shownNoticePlan(null, ::title, { stallText }, 33) { page })
    assertNull(shownNoticePlan(null, ::title, { stallText }, 33) { null })
  }

  @Test
  fun restore_line_repost_only_when_allowed_and_changed() {
    assertFalse(restoreLineRepostWanted(false, RestoreLine(41, false), RestoreLine(42, false)))
    assertFalse(restoreLineRepostWanted(true, RestoreLine(41, false), RestoreLine(41, false)))
    assertTrue(restoreLineRepostWanted(true, RestoreLine(41, false), RestoreLine(42, false)))
    assertTrue(restoreLineRepostWanted(true, RestoreLine(41, false), null))
    assertTrue(restoreLineRepostWanted(true, null, RestoreLine(0, false)))
  }

  @Test
  fun restore_bar_is_determinate_with_a_percent_and_indeterminate_without() {
    assertEquals(
      NoticeProgress(100, 42, false),
      restoreNoticePlan(RestoreLine(42, false), "Restoring backup: 42%", stallText, 33).progress
    )
    assertEquals(
      NoticeProgress(100, 0, true),
      restoreNoticePlan(RestoreLine(null, false), "Restoring backup", stallText, 33).progress
    )
    assertNull(noticePlan(replyNotice(), false, 33).progress)
  }

  @Test
  fun post_gate_opens_at_the_foreground_start_and_closes_for_good_at_a_stop() {
    val gate = NoticePostGate()
    assertFalse(gate.allowed)
    gate.foregroundStarted()
    assertTrue(gate.allowed)
    gate.stopRequested()
    assertFalse(gate.allowed)
    gate.foregroundStarted()
    assertFalse(gate.allowed)

    val early = NoticePostGate()
    early.stopRequested()
    early.foregroundStarted()
    assertFalse(early.allowed)
  }

  @Test
  fun restore_chain_is_armed_only_while_allowed_and_a_line_is_shown() {
    assertEquals(2000L, restoreLineDelayMs(true, RestoreLine(5, false)))
    assertNull(restoreLineDelayMs(false, RestoreLine(5, false)))
    assertNull(restoreLineDelayMs(true, null))
    assertEquals(2000L, restoreLineDelayMs(true, RestoreLine(null, false)))
  }

  @Test
  fun slow_but_moving_copy_never_stalls() {
    val clock = Clock()
    val stall = tracker(clock)
    assertFalse(stall.observe(0L, 100L * mib))
    for (step in 1..20) {
      clock.t += RESTORE_STALL_MS - 1L
      assertFalse(stall.observe(step * mib, 100L * mib))
      clock.t += 2_000L
      assertFalse(stall.observe(step * mib, 100L * mib))
    }
  }

  @Test
  fun stall_enters_at_the_bound_not_before() {
    val clock = Clock()
    val stall = tracker(clock)
    assertFalse(stall.observe(5L, 10L))
    clock.t = RESTORE_STALL_MS - 1L
    assertFalse(stall.observe(5L, 10L))
    clock.t = RESTORE_STALL_MS
    assertTrue(stall.observe(5L, 10L))
  }

  @Test
  fun moving_bytes_clear_the_stall_and_restart_the_window() {
    val clock = Clock()
    val stall = tracker(clock)
    stall.observe(5L, 10L)
    clock.t = RESTORE_STALL_MS
    assertTrue("stalled before the bytes move", stall.observe(5L, 10L))
    assertFalse(stall.observe(6L, 10L))
    clock.t += RESTORE_STALL_MS - 1L
    assertFalse(stall.observe(6L, 10L))
    clock.t += 1L
    assertTrue(stall.observe(6L, 10L))
  }

  @Test
  fun copy_end_clears_and_forgets_the_pair() {
    val clock = Clock()
    val stall = tracker(clock)
    stall.observe(5L, 10L)
    clock.t = RESTORE_STALL_MS
    assertTrue("stalled before the copy ends", stall.observe(5L, 10L))
    assertFalse(stall.observe(-1L, -1L))
    assertFalse(stall.observe(5L, 10L))
    clock.t += RESTORE_STALL_MS - 1L
    assertFalse(stall.observe(5L, 10L))
    clock.t += 1L
    assertTrue(stall.observe(5L, 10L))
  }

  @Test
  fun new_job_with_a_lower_count_restarts_the_window() {
    val clock = Clock()
    val stall = tracker(clock)
    stall.observe(500L, 1000L)
    clock.t = RESTORE_STALL_MS
    assertTrue("stalled before the new job", stall.observe(500L, 1000L))
    assertFalse(stall.observe(0L, 1000L))
    clock.t += RESTORE_STALL_MS - 1L
    assertFalse(stall.observe(0L, 1000L))
  }

  @Test
  fun same_copied_other_planned_restarts() {
    val clock = Clock()
    val stall = tracker(clock)
    stall.observe(0L, 1000L)
    clock.t = RESTORE_STALL_MS
    assertTrue("stalled before the new plan", stall.observe(0L, 1000L))
    assertFalse(stall.observe(0L, 2000L))
    clock.t += RESTORE_STALL_MS - 1L
    assertFalse(stall.observe(0L, 2000L))
  }

  @Test
  fun deep_sleep_time_counts_toward_the_stall() {
    val clock = Clock()
    val stall = tracker(clock)
    stall.observe(5L, 10L)
    clock.t += 7_200_000L
    assertTrue(stall.observe(5L, 10L))

    val moved = Clock()
    val other = tracker(moved)
    other.observe(5L, 10L)
    moved.t += 7_200_000L
    assertFalse(other.observe(6L, 10L))
  }

  @Test
  fun stall_change_is_a_line_change_and_keeps_the_2s_check() {
    val moving = RestoreLine(42, false)
    val stalled = RestoreLine(42, true)
    assertTrue(moving != stalled)
    assertTrue(restoreLineRepostWanted(true, moving, stalled))
    assertTrue(restoreLineRepostWanted(true, stalled, moving))
    assertFalse(restoreLineRepostWanted(true, stalled, RestoreLine(42, true)))
    assertEquals(RESTORE_LINE_MS, restoreLineDelayMs(true, stalled))
  }

  @Test
  fun stalled_plan_keeps_the_title_and_bar_and_shows_the_line() {
    val stalledTitle = "Restoring backup: 42%"
    val plan = shownNoticePlan(RestoreLine(42, true), ::title, { stallText }, 33) {
      fail("the page plan is not computed while a restore line shows")
      null
    }
    assertNotNull(plan)
    plan!!
    assertEquals(stalledTitle, plan.title)
    assertEquals(stallText, plan.text)
    assertNull(plan.bigText)
    assertNull(plan.actionLabel)
    assertFalse(plan.chronometer)
    assertEquals(NoticeProgress(100, 42, false), plan.progress)
    assertEquals(stallText, plan.publicVersion.title)
    assertNull(plan.publicVersion.actionLabel)
    assertFalse(plan.publicVersion.chronometer)
    assertNull(plan.largeIconKey)
    assertNull(plan.target)

    val unknown = restoreNoticePlan(RestoreLine(null, true), "Restoring backup", stallText, 33)
    assertEquals(NoticeProgress(100, 0, true), unknown.progress)
    assertEquals(stallText, unknown.text)

    var asked = false
    val moving = shownNoticePlan(RestoreLine(42, false), ::title, { asked = true; stallText }, 33) { null }
    assertFalse("the stalled text is only read for a stalled line", asked)
    assertEquals("", moving!!.text)
    assertEquals(stalledTitle, moving.publicVersion.title)
  }

  @Test
  fun restore_line_of_feeds_the_tracker_at_every_read() {
    val clock = Clock()
    val stall = tracker(clock)
    assertEquals(RestoreLine(50, false), restoreLineOf(50L, 100L, stall))
    clock.t = RESTORE_STALL_MS
    assertEquals(RestoreLine(50, true), restoreLineOf(50L, 100L, stall))
    assertNull(restoreLineOf(-1L, -1L, stall))
    assertEquals(RestoreLine(50, false), restoreLineOf(50L, 100L, stall))
    clock.t += RESTORE_STALL_MS
    assertEquals(RestoreLine(50, true), restoreLineOf(50L, 100L, stall))
    assertEquals(RestoreLine(51, false), restoreLineOf(51L, 100L, stall))
  }

  private class CountingLock : ImportWakeLock {
    var acquires = 0
    var releases = 0
    val held: Boolean
      get() = acquires > releases

    override fun setReferenceCounted(counted: Boolean) {}

    override fun acquire(timeoutMs: Long) {
      acquires += 1
    }

    override fun release() {
      releases += 1
    }
  }

  @Test
  fun stall_line_precedes_the_lock_release_and_clears_with_reacquire() {
    assertTrue(RESTORE_LINE_MS * 30L <= RESTORE_STALL_MS)
    assertTrue(RESTORE_STALL_MS < NATIVE_IMPORT_LOCK_TIMEOUT_MS)

    val clock = Clock()
    var bytes = 1000L
    val lock = CountingLock()
    val policy = NativeImportKeepAlive({ clock.t }, lock) { bytes }
    val stall = tracker(clock)
    var line: RestoreLine? = null
    var lockReleasedWhileStalled = false
    var stalledWhileLockHeld = false

    // One tick is a second; the line is read every 2 s and the lock polled every 15 s, as the service does.
    for (tick in 0..3_700) {
      clock.t = tick * 1_000L
      if (tick % 2 == 0) {
        line = restoreLineOf(bytes, 2000L, stall)
      }
      if (tick % 15 == 0) {
        policy.poll()
      }
      if (line!!.stalled && lock.held) {
        stalledWhileLockHeld = true
      }
      if (line.stalled && !lock.held) {
        lockReleasedWhileStalled = true
      }
    }
    assertTrue("the line is stalled while the lock is still held", stalledWhileLockHeld)
    assertTrue("the lock lets go with the line still stalled", lockReleasedWhileStalled)
    assertEquals(1, lock.acquires)
    assertFalse(lock.held)

    bytes += 1L
    policy.poll()
    line = restoreLineOf(bytes, 2000L, stall)
    assertTrue("one byte change takes the lock again", lock.held)
    assertFalse("and clears the line in the same step", line!!.stalled)
  }

  @Test
  fun stalled_key_is_in_every_values_folder() {
    val res = File("src/main/res")
    val folders = listOf("values", "values-de", "values-es", "values-ja", "values-ko", "values-vi", "values-zh-rCN", "values-zh-rTW")
    for (folder in folders) {
      val file = File(res, "$folder/strings.xml")
      assertTrue("$folder/strings.xml is missing", file.isFile)
      val text = file.readText()
      for (key in listOf("keepalive_restore_stalled", "keepalive_restore", "keepalive_restore_percent")) {
        val match = Regex("<string name=\"$key\">([^<]*)</string>").find(text)
        assertTrue("$key missing in $folder", match != null)
        assertTrue("$key empty in $folder", match!!.groupValues[1].trim().isNotEmpty())
      }
    }
  }
}
