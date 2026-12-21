package io.github.yor42.risutanium

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// The wake lock and the stop guard of a native import or export. Each test names the behaviour it protects.
class NativeImportKeepAliveTest {
  // Models PowerManager.WakeLock: reference counted unless the policy says otherwise, as on Android, so a
  // counted lock that was acquired twice and released once stays held.
  private class FakeLock : ImportWakeLock {
    var counted = true
    var count = 0
    val acquires = mutableListOf<Long>()
    var releases = 0

    val held: Boolean get() = count > 0

    override fun setReferenceCounted(counted: Boolean) {
      this.counted = counted
    }

    override fun acquire(timeoutMs: Long) {
      acquires.add(timeoutMs)
      if (counted) count++ else count = 1
    }

    override fun release() {
      releases++
      if (counted) {
        if (count > 0) count--
      } else {
        count = 0
      }
    }
  }

  private class Env {
    var clock = 1_000L
    var bytes = -1L
    val lock = FakeLock()
    val policy = NativeImportKeepAlive({ clock }, lock, { bytes })
  }

  private val timeout = 3_600_000L

  @Test
  fun lock_is_not_reference_counted_so_one_inactive_poll_releases_it_after_progress() {
    val env = Env()
    env.bytes = 10
    env.policy.poll()
    env.bytes = 20
    env.policy.poll()
    assertEquals(2, env.lock.acquires.size)
    assertTrue(env.lock.held)
    env.bytes = -1
    env.policy.poll()
    assertFalse(env.lock.held)
    assertFalse(env.lock.counted)
  }

  @Test
  fun first_copying_poll_at_zero_bytes_acquires_with_the_lock_timeout() {
    val env = Env()
    env.bytes = 0
    env.policy.poll()
    assertEquals(listOf(timeout), env.lock.acquires)
    assertTrue(env.lock.held)
  }

  @Test
  fun only_a_change_of_bytes_acquires_including_a_lower_count_of_a_new_job() {
    val env = Env()
    env.bytes = 500
    env.policy.poll()
    env.policy.poll()
    assertEquals(1, env.lock.acquires.size)
    env.bytes = 900
    env.policy.poll()
    assertEquals(2, env.lock.acquires.size)
    env.bytes = 100
    env.policy.poll()
    assertEquals(3, env.lock.acquires.size)
  }

  @Test
  fun nothing_copying_releases_the_lock_and_never_acquires_before_a_copy() {
    val env = Env()
    env.policy.poll()
    env.policy.poll()
    assertEquals(0, env.lock.acquires.size)
    env.bytes = 5
    env.policy.poll()
    assertTrue(env.lock.held)
    env.bytes = -1
    env.policy.poll()
    assertFalse(env.lock.held)
    assertEquals(1, env.lock.releases)
  }

  @Test
  fun lock_lapses_at_the_deadline_without_progress_and_progress_takes_it_again() {
    val env = Env()
    env.bytes = 7
    env.policy.poll()
    val start = env.clock
    env.clock = start + timeout - 1
    env.policy.poll()
    assertTrue(env.lock.held)
    env.clock = start + timeout
    env.policy.poll()
    assertFalse(env.lock.held)
    env.clock = start + timeout + 15_000
    env.policy.poll()
    assertFalse(env.lock.held)
    assertEquals(1, env.lock.acquires.size)
    env.bytes = 8
    env.policy.poll()
    assertTrue(env.lock.held)
    assertEquals(2, env.lock.acquires.size)
  }

  @Test
  fun service_gone_releases_and_clears_the_deferral_the_tap_and_the_byte_memory() {
    val env = Env()
    env.bytes = 7
    env.policy.poll()
    assertTrue(env.lock.held)
    env.policy.serviceGone()
    assertFalse(env.lock.held)

    // The deferral is gone: the first inactive poll after the reset runs nothing.
    assertFalse(env.policy.pageStop(PageStop.STOP))
    env.policy.serviceGone()
    env.bytes = -1
    assertFalse(env.policy.poll())

    // The tap is gone: a STOP inside the window is deferred instead of honoured.
    env.bytes = 7
    env.policy.stopTapDelivered()
    env.policy.serviceGone()
    assertFalse(env.policy.pageStop(PageStop.STOP))

    // The byte memory is gone: the same unchanged count acquires again.
    env.policy.poll()
    val acquired = env.lock.acquires.size
    env.policy.serviceGone()
    env.policy.poll()
    assertEquals(acquired + 1, env.lock.acquires.size)
    assertTrue(env.lock.held)
  }

  @Test
  fun a_page_stop_while_copying_is_deferred_and_runs_once_at_the_first_inactive_poll() {
    val env = Env()
    env.bytes = 1
    assertFalse(env.policy.pageStop(PageStop.STOP))
    assertFalse(env.policy.poll())
    env.bytes = -1
    assertTrue(env.policy.poll())
    assertFalse(env.policy.poll())
  }

  @Test
  fun a_lingering_stop_while_copying_is_deferred_and_runs_once_at_the_first_inactive_poll() {
    val env = Env()
    env.bytes = 1
    assertFalse(env.policy.pageStop(PageStop.LINGER))
    assertFalse(env.policy.poll())
    env.bytes = -1
    assertTrue(env.policy.poll())
    assertFalse(env.policy.poll())
  }

  @Test
  fun a_page_start_clears_the_deferred_stop() {
    val env = Env()
    env.bytes = 1
    assertFalse(env.policy.pageStop(PageStop.STOP))
    env.policy.pageStarted()
    env.bytes = -1
    assertFalse(env.policy.poll())
  }

  @Test
  fun without_a_copy_every_page_stop_runs_at_once_and_defers_nothing() {
    val env = Env()
    assertTrue(env.policy.pageStop(PageStop.STOP))
    assertTrue(env.policy.pageStop(PageStop.LINGER))
    env.bytes = 1
    env.policy.poll()
    env.bytes = -1
    assertFalse(env.policy.poll())
  }

  @Test
  fun a_stop_after_a_delivered_tap_is_honoured_only_inside_the_window_and_only_once() {
    val env = Env()
    env.bytes = 1
    env.policy.stopTapDelivered()
    env.clock += 10_000
    assertTrue(env.policy.pageStop(PageStop.STOP))

    env.policy.stopTapDelivered()
    env.clock += 10_001
    assertFalse(env.policy.pageStop(PageStop.STOP))

    // A lingering stop never answers a tap and uses it up.
    env.policy.stopTapDelivered()
    assertFalse(env.policy.pageStop(PageStop.LINGER))
    assertFalse(env.policy.pageStop(PageStop.STOP))
  }

  @Test
  fun an_honoured_stop_clears_the_deferral_so_the_copy_end_runs_no_second_stop() {
    val env = Env()
    env.bytes = 1
    assertFalse(env.policy.pageStop(PageStop.STOP))
    env.policy.stopTapDelivered()
    assertTrue(env.policy.pageStop(PageStop.STOP))
    env.bytes = -1
    assertFalse(env.policy.poll())
  }

  @Test
  fun a_page_start_uses_up_a_delivered_tap_so_a_later_stop_is_deferred() {
    val env = Env()
    env.bytes = 1
    env.policy.stopTapDelivered()
    env.policy.pageStarted()
    assertFalse(env.policy.pageStop(PageStop.STOP))
  }

  @Test
  fun a_stop_allowed_after_the_copy_leaves_no_deferral_for_the_next_poll() {
    val env = Env()
    env.bytes = 1
    assertFalse(env.policy.pageStop(PageStop.STOP))
    env.bytes = -1
    assertTrue(env.policy.pageStop(PageStop.STOP))
    assertFalse(env.policy.poll())
  }

  @Test
  fun a_new_job_whose_first_count_equals_the_last_count_of_the_previous_job_acquires() {
    val env = Env()
    env.bytes = 5
    env.policy.poll()
    env.bytes = -1
    env.policy.poll()
    env.bytes = 5
    env.policy.poll()
    assertEquals(2, env.lock.acquires.size)
    assertTrue(env.lock.held)
  }

  // The service feeds the policy nativeJobBytes of the import, export and restore readers.
  private class JobEnv {
    var clock = 1_000L
    var importBytes = -1L
    var exportBytes = -1L
    var restoreBytes = -1L
    val lock = FakeLock()
    val policy = NativeImportKeepAlive({ clock }, lock, { nativeJobBytes(importBytes, exportBytes, restoreBytes) })
  }

  @Test
  fun job_bytes_is_minus_one_only_when_neither_job_runs_and_otherwise_sums_with_saturation() {
    assertEquals(-1L, nativeJobBytes(-1, -1, -1))
    assertEquals(5L, nativeJobBytes(5, -1, -1))
    assertEquals(7L, nativeJobBytes(-1, 7, -1))
    assertEquals(0L, nativeJobBytes(0, -1, -1))
    assertEquals(0L, nativeJobBytes(-1, 0, -1))
    assertEquals(12L, nativeJobBytes(5, 7, -1))
    assertEquals(Long.MAX_VALUE, nativeJobBytes(Long.MAX_VALUE, 1, -1))
    assertEquals(Long.MAX_VALUE, nativeJobBytes(-1, Long.MAX_VALUE, -1))
  }

  @Test
  fun job_bytes_sums_three_terms_minus_one_only_when_none_runs() {
    assertEquals(-1L, nativeJobBytes(-1, -1, -1))
    assertEquals(0L, nativeJobBytes(-1, -1, 0))
    assertEquals(9L, nativeJobBytes(-1, -1, 9))
    assertEquals(21L, nativeJobBytes(5, 7, 9))
    assertEquals(Long.MAX_VALUE, nativeJobBytes(Long.MAX_VALUE, -1, 1))
    assertEquals(Long.MAX_VALUE, nativeJobBytes(-1, 1, Long.MAX_VALUE))
  }

  @Test
  fun a_restore_only_count_takes_the_lock_and_progress_retakes_it() {
    val env = JobEnv()
    env.restoreBytes = 0
    assertFalse(env.policy.poll())
    assertTrue(env.lock.held)
    assertEquals(listOf(timeout), env.lock.acquires)
    env.restoreBytes = 4_096
    env.policy.poll()
    assertEquals(listOf(timeout, timeout), env.lock.acquires)
    assertTrue(env.lock.held)
  }

  @Test
  fun a_restore_end_releases_the_lock() {
    val env = JobEnv()
    env.restoreBytes = 10
    env.policy.poll()
    assertTrue(env.lock.held)
    env.restoreBytes = -1
    assertFalse(env.policy.poll())
    assertFalse(env.lock.held)
  }

  @Test
  fun a_stalled_restore_releases_after_the_timeout_and_keeps_the_stop_deferred() {
    val env = JobEnv()
    env.restoreBytes = 100
    env.policy.poll()
    assertTrue(env.lock.held)
    env.clock += timeout
    env.policy.poll()
    assertFalse(env.lock.held)
    assertFalse(env.policy.pageStop(PageStop.LINGER))
    env.restoreBytes = -1
    assertTrue(env.policy.poll())
  }

  @Test
  fun a_page_stop_during_a_restore_is_deferred_and_runs_once_when_it_ends() {
    val env = JobEnv()
    env.restoreBytes = 50
    env.policy.poll()
    assertFalse(env.policy.pageStop(PageStop.STOP))
    env.restoreBytes = -1
    assertTrue(env.policy.poll())
    assertFalse(env.policy.poll())

    env.restoreBytes = 60
    env.policy.poll()
    assertFalse(env.policy.pageStop(PageStop.LINGER))
    env.restoreBytes = -1
    assertTrue(env.policy.poll())
    assertFalse(env.policy.poll())
  }

  @Test
  fun overlapping_restore_and_export_hold_until_both_end() {
    val env = JobEnv()
    env.restoreBytes = 50
    env.exportBytes = 10
    env.policy.poll()
    assertTrue(env.lock.held)
    assertFalse(env.policy.pageStop(PageStop.LINGER))
    env.exportBytes = -1
    env.restoreBytes = 60
    assertFalse(env.policy.poll())
    assertTrue(env.lock.held)
    env.restoreBytes = -1
    env.exportBytes = 20
    assertFalse(env.policy.poll())
    assertTrue(env.lock.held)
    env.exportBytes = -1
    assertTrue(env.policy.poll())
    assertFalse(env.lock.held)
  }

  @Test
  fun a_writing_export_holds_the_lock_defers_a_lingering_stop_and_its_end_runs_it() {
    val env = JobEnv()
    env.exportBytes = 0
    env.policy.poll()
    assertTrue(env.lock.held)
    assertFalse(env.policy.pageStop(PageStop.LINGER))
    env.exportBytes = 100
    env.policy.poll()
    assertEquals(2, env.lock.acquires.size)
    env.exportBytes = -1
    assertTrue(env.policy.poll())
    assertFalse(env.lock.held)
  }

  @Test
  fun a_stop_during_an_export_is_deferred_unless_it_answers_a_tap_inside_the_window() {
    val env = JobEnv()
    env.exportBytes = 10
    assertFalse(env.policy.pageStop(PageStop.STOP))
    env.policy.stopTapDelivered()
    env.clock += 10_000
    assertTrue(env.policy.pageStop(PageStop.STOP))
  }

  @Test
  fun overlapping_import_and_export_keep_the_lock_and_the_deferral_until_both_end() {
    val env = JobEnv()
    env.importBytes = 50
    env.exportBytes = 10
    env.policy.poll()
    assertTrue(env.lock.held)
    assertFalse(env.policy.pageStop(PageStop.LINGER))
    env.importBytes = -1
    env.exportBytes = 20
    assertFalse(env.policy.poll())
    assertTrue(env.lock.held)
    env.exportBytes = -1
    assertTrue(env.policy.poll())
    assertFalse(env.lock.held)
  }

  @Test
  fun a_page_start_during_an_export_clears_the_deferral_so_the_export_end_runs_no_stop() {
    val env = JobEnv()
    env.exportBytes = 10
    assertFalse(env.policy.pageStop(PageStop.LINGER))
    env.policy.pageStarted()
    env.exportBytes = -1
    assertFalse(env.policy.poll())
  }

  @Test
  fun a_stalled_export_releases_the_lock_after_the_timeout_but_keeps_the_stop_deferred() {
    val env = JobEnv()
    env.exportBytes = 100
    env.policy.poll()
    assertTrue(env.lock.held)
    env.clock += timeout
    env.policy.poll()
    assertFalse(env.lock.held)
    assertFalse(env.policy.pageStop(PageStop.LINGER))
    env.exportBytes = -1
    assertTrue(env.policy.poll())
  }
}
