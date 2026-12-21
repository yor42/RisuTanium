package io.github.yor42.risutanium

// Plain Kotlin with no android imports, so the rules run in JVM tests. While a native import copies, a
// native export writes or a native .rtb restore copies, the process holds a partial wake lock so a
// screen-off suspend cannot stall the job, and a page stop that would end the keep-alive service is deferred
// until the job has ended. Only the Rust job's own state (copiedBytes) decides either: no page input takes
// the lock. For the native restore job this amends MC-5419 and MC-1501 (MC-14291): the job's own counter
// takes the lock, and no page input does. Main thread only.

// How often the service polls the copy's progress.
const val NATIVE_IMPORT_POLL_MS = 15_000L

// The wake lock's own timeout and the longest the policy holds it without progress.
const val NATIVE_IMPORT_LOCK_TIMEOUT_MS = 3_600_000L

// A page stop counts as the answer to a delivered Stop tap up to this long after the tap.
const val NATIVE_IMPORT_TAP_WINDOW_MS = 10_000L

// The slice of PowerManager.WakeLock the policy uses.
interface ImportWakeLock {
  fun setReferenceCounted(counted: Boolean)

  fun acquire(timeoutMs: Long)

  fun release()
}

// The one byte count the policy watches while an import copy, an export write and a native restore copy may
// overlap: -1 when none runs, else the saturating sum (at Long.MAX_VALUE) of the non-negative counts (0
// counts as running). A sum, so a change in any job's count is progress and the stall release needs all of
// them to stand still. The three parameters have no default, so a caller cannot omit the restore term.
fun nativeJobBytes(importBytes: Long, exportBytes: Long, restoreBytes: Long): Long {
  if (importBytes < 0L && exportBytes < 0L && restoreBytes < 0L) {
    return -1L
  }
  var sum = 0L
  for (term in longArrayOf(importBytes, exportBytes, restoreBytes)) {
    if (term > 0L) {
      sum = if (sum > Long.MAX_VALUE - term) Long.MAX_VALUE else sum + term
    }
  }
  return sum
}

// STOP is the page's stop(). LINGER is every stop the page schedules (stopAfter, stopAfterWithOutcome, the
// delayed stop) and the service's early end.
enum class PageStop { STOP, LINGER }

// now must count time the device spends in deep sleep (SystemClock.elapsedRealtime on Android), so the tap
// window and the lock deadline do not stretch while the device sleeps. copiedBytes is the bytes the running
// native import copy, native export write or native restore copy has produced (see nativeJobBytes), or -1
// when no job runs.
class NativeImportKeepAlive(
  private val now: () -> Long,
  private val lock: ImportWakeLock,
  private val copiedBytes: () -> Long
) {
  private var held = false
  private var lastBytes = -1L
  private var deadline = 0L
  private var deferred = false
  private var tapAt: Long? = null

  init {
    // A counted lock would need one release per acquire; the policy holds at most one.
    lock.setReferenceCounted(false)
  }

  // One poll of the copy. It takes the lock on first sight of a copy and on every change of the byte count
  // (progress, or a new job whose count restarted), releases it when nothing copies or when the count has
  // not changed for the lock timeout, and returns true when a deferred page stop must run now.
  fun poll(): Boolean {
    val bytes = copiedBytes()
    if (bytes < 0L) {
      release()
      lastBytes = -1L
      val run = deferred
      deferred = false
      return run
    }
    if (bytes != lastBytes) {
      lastBytes = bytes
      deadline = now() + NATIVE_IMPORT_LOCK_TIMEOUT_MS
      lock.acquire(NATIVE_IMPORT_LOCK_TIMEOUT_MS)
      held = true
    } else if (held && now() >= deadline) {
      release()
    }
    return false
  }

  // True when the page's stop may end the service now. While a copy runs the stop is deferred to the first
  // poll that finds no copy, except a STOP that answers a delivered Stop tap. Any stop-family call uses up
  // the tap.
  fun pageStop(kind: PageStop): Boolean {
    val tap = tapAt
    tapAt = null
    val honour = kind == PageStop.STOP && tap != null && now() - tap <= NATIVE_IMPORT_TAP_WINDOW_MS
    if (honour) {
      deferred = false
      return true
    }
    if (copiedBytes() >= 0L) {
      deferred = true
      return false
    }
    deferred = false
    return true
  }

  // The page started work again, so a stop it sent earlier no longer applies.
  fun pageStarted() {
    deferred = false
    tapAt = null
  }

  // A Stop tap was delivered to the page in this turn; the page's own stop() follows it.
  fun stopTapDelivered() {
    tapAt = now()
  }

  // The service instance is gone: the lock and every pending decision end with it.
  fun serviceGone() {
    release()
    lastBytes = -1L
    deferred = false
    tapAt = null
  }

  private fun release() {
    if (held) {
      lock.release()
      held = false
    }
  }
}
