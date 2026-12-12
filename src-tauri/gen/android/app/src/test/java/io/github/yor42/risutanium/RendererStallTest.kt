package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RendererStallTest {
  private fun pair(event: StallEvent?): Pair<Int, Int>? = event?.let { it.kind to it.reports }

  @Test
  fun anEpisodeRecordsItsFirstReportAndOneResponsiveEventWithTheReportCount() {
    val tracker = StallTracker()
    val seen = listOf(
      pair(tracker.onUnresponsive()),
      pair(tracker.onUnresponsive()),
      pair(tracker.onUnresponsive()),
      pair(tracker.onResponsive()),
      pair(tracker.onUnresponsive()),
      pair(tracker.onResponsive())
    )
    // Kind 0 is unresponsive and kind 1 responsive again, as the stall lines store them.
    assertEquals(listOf<Pair<Int, Int>?>(0 to 1, null, null, 1 to 3, 0 to 1, 1 to 1), seen)
  }

  @Test
  fun aResponsiveCallWithNoEpisodeRecordsZeroReports() {
    val tracker = StallTracker()
    assertEquals(1 to 0, pair(tracker.onResponsive()))
    assertEquals(1 to 0, pair(tracker.onResponsive()))
    assertEquals(0 to 1, pair(tracker.onUnresponsive()))
    assertNull(tracker.onUnresponsive())
    assertEquals(1 to 2, pair(tracker.onResponsive()))
  }

  @Test
  fun eachTrackerCountsItsOwnEpisodes() {
    val first = StallTracker()
    val second = StallTracker()
    first.onUnresponsive()
    first.onUnresponsive()
    assertEquals(0 to 1, pair(second.onUnresponsive()))
    assertEquals(1 to 2, pair(first.onResponsive()))
    assertEquals(1 to 1, pair(second.onResponsive()))
  }
}
