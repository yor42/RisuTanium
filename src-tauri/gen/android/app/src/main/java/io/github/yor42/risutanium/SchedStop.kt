package io.github.yor42.risutanium

import java.util.concurrent.atomic.AtomicReference

// The stop record of one send and its watchdog. Plain Kotlin with no android imports.
//
//   - SchedStop holds one sticky cause, the first one observed. poll() checks ABORT, MARK and BOUND in that
//     order and never clears a cause once set. The mark source is read uncached; a read problem is never a
//     cause (the gate and the settle decide then).
//   - SchedWatchdog is a daemon thread that polls the record every pollMs and asks the current call to abort
//     while a cause is set. An abort is only a request: nothing waits for it, and it may block or do nothing.
//     The thread ends when send ends (flag plus interrupt) or on any other Throwable, logged by fixed code.

const val SCHED_STOP_POLL_MS = 1000L
const val SCHED_LOG_WATCHDOG = "sched-watchdog"

enum class StopCause(val reason: String) {
  ABORT(SCHED_REASON_STOPPED),
  MARK(SCHED_REASON_STOPPED),
  BOUND("interrupted (bound)")
}

// What a transport sees of the stop record: only whether a cause is set.
interface StopView {
  val isSet: Boolean
}

class SchedStop(
  private val aborted: () -> Boolean,
  private val marked: () -> Boolean,
  private val boundReached: () -> Boolean
) : StopView {
  private val first = AtomicReference<StopCause?>(null)

  override val isSet: Boolean get() = first.get() != null

  fun cause(): StopCause? = first.get()

  fun poll(): StopCause? {
    first.get()?.let { return it }
    val seen = when {
      aborted() -> StopCause.ABORT
      quietly(marked) -> StopCause.MARK
      boundReached() -> StopCause.BOUND
      else -> return null
    }
    first.compareAndSet(null, seen)
    return first.get()
  }

  private fun quietly(source: () -> Boolean): Boolean = try {
    source()
  } catch (e: Exception) {
    false
  }
}

class SchedWatchdog(private val stop: SchedStop, private val pollMs: Long, private val log: (String) -> Unit) {
  private val held = AtomicReference<TransportCall?>(null)

  @Volatile
  private var ended = false

  val thread: Thread = Thread({ loop() }, "sched-watchdog").also { it.isDaemon = true }

  fun start() {
    thread.start()
  }

  // The call of the current attempt; set before run() and cleared after it returns.
  fun hold(call: TransportCall?) {
    held.set(call)
  }

  // Called from send's finally; never waits for the thread.
  fun end() {
    ended = true
    thread.interrupt()
  }

  private fun loop() {
    try {
      while (!ended) {
        stop.poll()
        if (stop.isSet) {
          val call = held.get()
          if (call != null) {
            try {
              call.abort()
            } catch (e: InterruptedException) {
              throw e
            } catch (e: Throwable) {
              // An abort that throws changes nothing; the next poll asks again.
            }
          }
        }
        Thread.sleep(pollMs)
      }
    } catch (e: InterruptedException) {
      // send ended.
    } catch (e: Throwable) {
      log(SCHED_LOG_WATCHDOG)
    }
  }
}
