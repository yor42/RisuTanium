package io.github.yor42.risutanium

import java.util.concurrent.atomic.AtomicBoolean

// One scheduled occurrence per job. Plain Kotlin with no android imports; SchedJobService supplies the
// thread and the JobParameters facts.
//
//   - The run goes to a dedicated job thread, never the sched worker: a sender that blocks cannot hold up
//     a sync, a clear or a re-arm (I-T1). `runLive` is set before the hand-off and cleared when the run
//     ends, outside the store lock.
//   - Eligibility: the earliest candidate that is due now. Visible or busy defers it by SCHED_DEFER_MS.
//     Without a registered RunSender the occurrence joins the examined set and nothing is claimed or
//     written (I-D3). A refused claim joins the examined set too, so a refusal never loops.
//   - Granted: the sender runs only after the grant is on disk and live. The claim always settles: a
//     normal return settles with the sender's own outcome; a throw settles `failed: interrupted (error)`,
//     or `failed: interrupted (system)` after onStopJob, or `failed: stopped` after a clear-driven abort.
//     No second send follows. A sender that returns normally with the reason `stopped` settles
//     `interrupted (system)` only when onStopJob set the system flag; every other reason it returns,
//     including a final provider verdict recorded before the stop, is kept.
//   - No run-time bound is asserted here; reading JobParameters.isExpeditedJob decides `expedited`.

const val SCHED_REASON_INTERRUPTED_ERROR = "interrupted (error)"
const val SCHED_REASON_INTERRUPTED_SYSTEM = "interrupted (system)"
const val SCHED_REASON_STOPPED = "stopped"

class JobScope {
  val abort = AtomicBoolean(false)

  // Set by onStopJob only; a clear sets `abort` alone.
  val systemStop = AtomicBoolean(false)
}

class SchedExecutor(
  private val state: SchedState,
  private val visible: () -> Boolean,
  private val sdk: Int,
  private val log: (String) -> Unit
) {
  // Runs on the job thread. `expeditedJob` is what the platform reported for this job.
  fun runOne(scope: JobScope, expeditedJob: Boolean) {
    val now = state.clock.now()
    // The pick and the caps of the same read, under one lock hold.
    val picked = state.withStoreLock {
      SchedTarget.pick(state, now)?.let { found -> found to ((state.due.read() as? DueRead.Ready)?.caps ?: SchedCapsReader.of(null)) }
    } ?: return
    val pick = picked.first
    val caps = picked.second
    val conversation = pick.entry.raw.str("conversationId")
    val hidden = !visible()
    val idle = conversation == null || !state.withStoreLock { state.busy.contains(conversation) }
    if (!hidden || !idle) {
      state.withStoreLock { state.deferredUntil[pick.key] = now + SCHED_DEFER_MS }
      return
    }
    val sender = state.runSender
    if (sender == null) {
      state.withStoreLock { state.examined.add(pick.key) }
      return
    }
    val owner = SchedOwner(SCHED_HOST_JOB, state.incarnation, "job-" + randomInstallId())
    val claimedAt = state.clock.now()
    val claim = state.claims.claim(owner, pick.id, pick.slot.key, pick.slot.at, pick.entry.rev, pick.entry.arm.hash, claimedAt)
    state.withStoreLock { state.examined.add(pick.key) }
    val granted = claim as? ClaimResult.Granted ?: return
    val claimKey = granted.claimKey
    val context = RunContext(
      claimKey,
      owner,
      pick.entry,
      granted.recordKey,
      scope.abort,
      sdk >= SCHED_EXPEDITED_MIN_SDK && expeditedJob,
      { attempt, tokens -> state.claims.noteAttempt(claimKey, owner, attempt, tokens) },
      pick.id,
      pick.slot.key,
      pick.slot.at,
      claimedAt,
      caps
    )
    var settleState = SCHED_STATE_FAILED
    var settleReason: String? = SCHED_REASON_INTERRUPTED_ERROR
    var tokens = 0L
    try {
      val outcome = sender.send(context)
      if (outcome.state == SCHED_STATE_DONE || outcome.state == SCHED_STATE_FAILED ||
        outcome.state == SCHED_STATE_SKIPPED || outcome.state == SCHED_STATE_MISSED
      ) {
        settleState = outcome.state
        settleReason = outcome.reason
        tokens = outcome.usedTokens
        if (settleState == SCHED_STATE_FAILED && settleReason == SCHED_REASON_STOPPED && scope.systemStop.get()) {
          settleReason = SCHED_REASON_INTERRUPTED_SYSTEM
        }
      }
    } catch (e: Throwable) {
      log(SCHED_LOG_JOB_BODY)
      if (scope.systemStop.get()) {
        settleReason = SCHED_REASON_INTERRUPTED_SYSTEM
      } else if (scope.abort.get()) {
        settleReason = SCHED_REASON_STOPPED
      }
    }
    try {
      state.claims.settle(claimKey, owner, settleState, settleReason, tokens)
    } catch (e: Throwable) {
      log(SCHED_LOG_JOB_BODY)
    }
  }
}

// Owns the live flag and the end-of-run sequence around SchedExecutor.
class SchedJobHost(
  private val state: SchedState,
  private val executor: SchedExecutor,
  private val postRearm: (RearmReason) -> Unit,
  private val log: (String) -> Unit
) {
  @Volatile
  private var scope: JobScope? = null

  // Main thread: claims the run slot before the hand-off. False when a run is already live.
  fun begin(): Boolean {
    if (!state.runLive.compareAndSet(false, true)) return false
    val fresh = JobScope()
    scope = fresh
    state.liveAborts.add(fresh.abort)
    return true
  }

  // Undoes begin() when the job thread could not be started.
  fun abortStart() {
    end(scope)
  }

  // Job thread. Always ends the run: runLive cleared, jobFinished, then a JOB_END re-arm.
  fun body(expeditedJob: Boolean, jobFinished: () -> Unit) {
    val mine = scope
    try {
      if (mine != null) executor.runOne(mine, expeditedJob)
    } catch (e: Throwable) {
      log(SCHED_LOG_JOB_BODY)
    } finally {
      end(mine)
      try {
        jobFinished()
      } catch (e: Throwable) {
        log(SCHED_LOG_JOB_BODY)
      }
      try {
        postRearm(RearmReason.JOB_END)
      } catch (e: Throwable) {
        log(SCHED_LOG_JOB_BODY)
      }
    }
  }

  // onStopJob: the run is aborted and settles as a system interruption unless it already has an outcome.
  fun onStop() {
    val current = scope ?: return
    current.systemStop.set(true)
    current.abort.set(true)
  }

  private fun end(mine: JobScope?) {
    if (mine != null) state.liveAborts.remove(mine.abort)
    state.runLive.set(false)
  }
}
