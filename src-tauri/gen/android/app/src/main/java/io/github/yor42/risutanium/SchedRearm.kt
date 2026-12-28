package io.github.yor42.risutanium

// Re-arming of the one alarm and the one job that run scheduled occurrences. Plain Kotlin with no android
// imports: the alarm and the job scheduler are reached through AlarmPort and JobPort.
//
//   - The target is the earliest instant at which some occurrence may be claimed: a valid entry of a
//     readable due file with the switch on, a slot that is not too late and lies above the id's highest
//     claim row and the arm instant, not yet examined in this incarnation, never before now, a deferral
//     or the enqueue backoff. Of the slots of one id at or before now only the latest counts, as on the
//     page (dueSlot in scheduleDue.ts): a schedule catches up once, not on every missed run.
//   - A target in the future sets the alarm there. A target at or before now enqueues the run job and
//     sets the backstop alarm whatever the enqueue did, so a skipped enqueue (a run is live, or the
//     scheduler still tracks the finished job) never loses the occurrence: the alarm re-runs rearm(ALARM).
//     Nothing due moves or cancels the alarm. The backstop is SCHED_BACKSTOP_MS away; when every due slot
//     is more than SCHED_LATE_BACKSTOP_MS old it is that far away, or at the next target when that is
//     earlier, so a run that waits for days (no network) does not wake the device every minute.
//   - rearm runs on the sched worker only and is the only caller of the enqueue. Reads and the sweep
//     happen first; the ports are called with no lock held (I-L1). Every port call is contained.
//   - Reading never creates a file or a directory (I-D2).

const val SCHED_BACKSTOP_MS = 60_000L
const val SCHED_LATE_BACKSTOP_MS = 15L * 60_000L
const val SCHED_DEFER_MS = 5L * 60_000L
const val SCHED_BACKOFF_MS = 5L * 60_000L

enum class RearmReason { BOOT, PACKAGE_REPLACED, VISIBLE, HIDE, PAGE, JOB_END, SYNC, CLEAR, ALARM }

// One slot of a valid entry that may still be claimed. `dueAt` is the slot instant or its deferral,
// whichever is later.
class SchedCandidate(val id: String, val entry: DueEntry, val slot: SchedSlot, val dueAt: Long) {
  val key: String get() = SchedClaims.claimKeyOf(id, slot.key, slot.at)
}

object SchedTarget {
  // Every claimable slot, in due-file order. Call with the store lock held.
  fun candidates(state: SchedState, now: Long): List<SchedCandidate> {
    val ready = state.due.read() as? DueRead.Ready ?: return emptyList()
    if (!ready.switchOn) return emptyList()
    val floors = floorsOf(state, ready.installId)
    val out = ArrayList<SchedCandidate>()
    for ((id, entry) in ready.entries) {
      val floor = floors[id]
      // Slots ascend. The latest due one is chosen before any other test, so none takes its place.
      val latestDue = entry.slots.lastOrNull { it.at <= now }
      for (slot in entry.slots) {
        if (slot.at <= now && slot !== latestDue) continue
        if (ready.caps.tooLate(slot.at, now)) continue
        if (slot.at < entry.arm.at) continue
        if (floor != null && slot.at <= floor) continue
        val key = SchedClaims.claimKeyOf(id, slot.key, slot.at)
        if (state.examined.contains(key)) continue
        out.add(SchedCandidate(id, entry, slot, maxOf(slot.at, state.deferredUntil[key] ?: slot.at)))
      }
    }
    return out
  }

  // The earliest instant to wake at, or null when nothing can be claimed. Lock held.
  fun next(state: SchedState, now: Long): Long? {
    val earliest = candidates(state, now).minOfOrNull { it.dueAt } ?: return null
    return maxOf(earliest, now, state.enqueueBackoffUntil)
  }

  // When to look again while something is due now. Lock held.
  fun backstop(state: SchedState, now: Long): Long {
    val (due, coming) = candidates(state, now).partition { it.dueAt <= now }
    if (due.any { now - it.slot.at <= SCHED_LATE_BACKSTOP_MS }) return now + SCHED_BACKSTOP_MS
    return minOf(now + SCHED_LATE_BACKSTOP_MS, coming.minOfOrNull { it.dueAt } ?: Long.MAX_VALUE)
  }

  // The occurrence a job should claim now: the due candidate with the earliest slot instant. Lock held.
  fun pick(state: SchedState, now: Long): SchedCandidate? =
    candidates(state, now).filter { it.dueAt <= now }.minByOrNull { it.slot.at }

  // The highest slotAt of any claim row per id; a row whose instant cannot be read blocks its id.
  private fun floorsOf(state: SchedState, installId: String): Map<String, Long> {
    val file = state.store.readFile(SCHED_CLAIMS_FILE, installId) as? FileRead.Ok ?: return emptyMap()
    val rows = file.obj["claims"] as? JsonObj ?: return emptyMap()
    val floors = HashMap<String, Long>()
    for ((_, value) in rows.members) {
      val row = value as? JsonObj ?: continue
      val id = row.str("id") ?: continue
      val at = SchedDue.integerAt(row["slotAt"]) ?: Long.MAX_VALUE
      val known = floors[id]
      if (known == null || at > known) floors[id] = at
    }
    return floors
  }
}

class SchedRearm(
  private val state: SchedState,
  private val alarm: AlarmPort,
  private val jobs: JobPort,
  private val sdk: Int,
  private val log: (String) -> Unit
) {
  // Must run on the sched worker.
  fun rearm(reason: RearmReason) {
    val now: Long
    val target: Long?
    val backstop: Long
    try {
      now = state.clock.now()
      if (reason == RearmReason.BOOT || reason == RearmReason.PACKAGE_REPLACED || reason == RearmReason.VISIBLE) {
        state.claims.sweep(now)
      }
      val read = state.withStoreLock {
        if (reason == RearmReason.HIDE) state.deferredUntil.clear()
        SchedTarget.next(state, now) to SchedTarget.backstop(state, now)
      }
      target = read.first
      backstop = read.second
    } catch (e: Throwable) {
      log(SCHED_LOG_REARM)
      return
    }
    when {
      target == null -> guard { alarm.cancel() }
      target > now -> guard { alarm.set(target) }
      else -> {
        enqueueRun(now)
        guard { alarm.set(backstop) }
      }
    }
  }

  // After a restore's clear: live runs are aborted, a pending job is cancelled (a running one never is,
  // because cancelling it would stop it before it settles), the in-memory decisions are dropped and the
  // alarm is cancelled. Must run on the sched worker.
  fun afterClear() {
    for (flag in state.liveAborts) flag.set(true)
    if (!state.runLive.get()) guard { jobs.cancel(HostJobIds.SCHED_RUN) }
    try {
      state.withStoreLock {
        state.examined.clear()
        state.deferredUntil.clear()
      }
    } catch (e: Throwable) {
      log(SCHED_LOG_REARM)
    }
    guard { alarm.cancel() }
    rearm(RearmReason.CLEAR)
  }

  // Only from rearm. A live run or a job the scheduler still tracks is never rescheduled: schedule() on a
  // tracked id stops a running job.
  private fun enqueueRun(now: Long) {
    if (state.runLive.get()) return
    var scheduled = false
    try {
      if (jobs.isTracked(HostJobIds.SCHED_RUN)) return
      if (sdk >= SCHED_EXPEDITED_MIN_SDK) {
        scheduled = try {
          jobs.schedule(jobSpecFor(sdk, true))
        } catch (e: Throwable) {
          log(SCHED_LOG_PORT)
          false
        }
      }
      if (!scheduled) {
        if (state.runLive.get()) return
        scheduled = jobs.schedule(jobSpecFor(sdk, false))
      }
    } catch (e: Throwable) {
      log(SCHED_LOG_PORT)
      scheduled = false
    }
    if (!scheduled) {
      try {
        state.withStoreLock { state.enqueueBackoffUntil = now + SCHED_BACKOFF_MS }
      } catch (e: Throwable) {
        log(SCHED_LOG_REARM)
      }
    }
  }

  private inline fun guard(block: () -> Unit) {
    try {
      block()
    } catch (e: Throwable) {
      log(SCHED_LOG_PORT)
    }
  }
}
