package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

// The native restore card: its percent, its plan, the repost and chain decisions and the post gate.
// Each test names the behaviour it protects.
class NativeRestoreLineTest {
  private val max = Long.MAX_VALUE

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
    assertNull(restoreLineOf(-1L, 5L))
    assertEquals(RestoreLine(null), restoreLineOf(0L, -1L))
    assertEquals(RestoreLine(50), restoreLineOf(5L, 10L))
  }

  @Test
  fun restore_plan_replaces_a_stoppable_reply_plan_with_no_action() {
    val reply = noticePlan(replyNotice(), false, 33)
    assertEquals("Stop", reply.actionLabel)
    val plan = shownNoticePlan(RestoreLine(42), ::title, 33) { reply }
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
    val plan = shownNoticePlan(RestoreLine(null), ::title, 33) { null }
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
    assertSame(page, shownNoticePlan(null, ::title, 33) { page })
    assertNull(shownNoticePlan(null, ::title, 33) { null })
  }

  @Test
  fun restore_line_repost_only_when_allowed_and_changed() {
    assertFalse(restoreLineRepostWanted(false, RestoreLine(41), RestoreLine(42)))
    assertFalse(restoreLineRepostWanted(true, RestoreLine(41), RestoreLine(41)))
    assertTrue(restoreLineRepostWanted(true, RestoreLine(41), RestoreLine(42)))
    assertTrue(restoreLineRepostWanted(true, RestoreLine(41), null))
    assertTrue(restoreLineRepostWanted(true, null, RestoreLine(0)))
  }

  @Test
  fun restore_bar_is_determinate_with_a_percent_and_indeterminate_without() {
    assertEquals(
      NoticeProgress(100, 42, false),
      restoreNoticePlan(RestoreLine(42), "Restoring backup: 42%", 33).progress
    )
    assertEquals(
      NoticeProgress(100, 0, true),
      restoreNoticePlan(RestoreLine(null), "Restoring backup", 33).progress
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
    assertEquals(2000L, restoreLineDelayMs(true, RestoreLine(5)))
    assertNull(restoreLineDelayMs(false, RestoreLine(5)))
    assertNull(restoreLineDelayMs(true, null))
    assertEquals(2000L, restoreLineDelayMs(true, RestoreLine(null)))
  }
}
