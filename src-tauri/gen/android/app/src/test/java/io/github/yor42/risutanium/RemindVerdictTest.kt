package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Test

class RemindVerdictTest {
  private val at = REMIND_T0

  private fun verdict(late: Long, from: Long?, startAfterDue: Long, on: Boolean): RemindVerdict {
    val now = at + late
    // The phone started `startAfterDue` after the due time.
    return remindVerdict(at, now, now - (at + startAfterDue), from, on)
  }

  @Test
  fun n8TheFirstMatchingRowDecides() {
    val starts = listOf(-HOUR, 0L, 1L)
    for (on in listOf(true, false)) {
      for (late in listOf(0L, HOUR - 1, HOUR, 3 * HOUR)) {
        for (from in listOf(at, at + 1, null)) {
          for (start in starts) {
            val expected = when {
              !on -> RemindVerdict.REMINDERS_OFF
              start > 0 -> RemindVerdict.NOT_DELIVERED
              from == at -> RemindVerdict.DELIVER
              late < HOUR -> RemindVerdict.DELIVER
              else -> RemindVerdict.NOT_DELIVERED
            }
            assertEquals("on=$on late=$late from=$from start=$start", expected, verdict(late, from, start, on))
          }
        }
      }
    }
  }

  @Test
  fun n8AnEarlierFromAlsoDeliversAtAnyLateness() {
    assertEquals(RemindVerdict.DELIVER, verdict(30 * 24 * HOUR, at - HOUR, -HOUR, true))
  }
}
