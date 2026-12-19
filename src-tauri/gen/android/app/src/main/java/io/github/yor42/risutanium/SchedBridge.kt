package io.github.yor42.risutanium

// The channel half of the scheduled-run host: the page's `sched` requests (incarnation, sync, clear,
// registerPage, rearm, busy). Plain Kotlin with no android imports; the activity supplies the process state,
// the worker and the re-arm entry points.
//
//   - Every request runs on the sched worker, never on the main thread, so the page's calls never wait on a
//     file or on a lock. A reply is handed to `deliver` from the worker; the caller posts it to the main thread.
//   - Every request that carries an id gets exactly one answer: a Throwable on the worker, a missing store, a
//     worker that cannot queue, and a malformed call all answer the fixed code `other`.
//   - `sync` answers the fixed refusal `dormant` and touches no file while no RunSender is registered, so no
//     build without a sender ever creates a file under the sched directory (B1).
//   - The sender never runs on the worker (it has its own job thread), so `sync` and `clear` answer while a
//     sender is blocked (B7).
//   - Replies and logs carry fixed codes only: never an entry's text, a URL, a header or a prompt.

const val SCHED_CODE_DORMANT = "dormant"
const val SCHED_CODE_OTHER = "other"
const val SCHED_LOG_BRIDGE = "sched-bridge"
const val SCHED_LOG_LEGACY = "sched-legacy"

class SchedBridge(
  private val state: () -> SchedState?,
  private val worker: () -> SchedWorker,
  // Both run on the sched worker.
  private val rearm: (RearmReason) -> Unit,
  private val afterClear: () -> Unit,
  private val log: (String) -> Unit
) {
  // Never throws. `deliver` is called once for a request with an id, from the worker (or from this thread when
  // the request cannot be queued); a call without an id never calls it.
  fun run(command: BridgeCommand.SchedCommand, deliver: (String) -> Unit) {
    when (command) {
      is BridgeCommand.SchedIncarnation -> request(command.id, "incarnation", deliver) { SchedResult.Incarnation(it.incarnation) }
      is BridgeCommand.SchedSync -> request(command.id, "sync", deliver) { sync(it, command.json) }
      is BridgeCommand.SchedClear -> request(command.id, "clear", deliver) { clear(it) }
      is BridgeCommand.SchedRegisterPage -> request(command.id, "registerPage", deliver) { registerPage(it, command.instance) }
      is BridgeCommand.SchedRearmNow -> request(command.id, "rearm", deliver) {
        rearm(RearmReason.PAGE)
        SchedResult.Ok
      }
      is BridgeCommand.SchedBusy -> request(command.id, "busy", deliver) { busy(it, command.json) }
      is BridgeCommand.SchedMalformed -> answer(command.id, command.method, SchedResult.Error(SCHED_CODE_OTHER), deliver)
    }
  }

  private fun request(id: Int?, method: String, deliver: (String) -> Unit, body: (SchedState) -> SchedResult) {
    val task = {
      val result = try {
        val current = state()
        if (current == null) SchedResult.Error(SCHED_CODE_OTHER) else body(current)
      } catch (e: Throwable) {
        log(SCHED_LOG_BRIDGE)
        SchedResult.Error(SCHED_CODE_OTHER)
      }
      if (id != null) answer(id, method, result, deliver)
    }
    val queued = try {
      worker().post(task)
    } catch (e: Throwable) {
      false
    }
    if (!queued) {
      log(SCHED_LOG_BRIDGE)
      if (id != null) answer(id, method, SchedResult.Error(SCHED_CODE_OTHER), deliver)
    }
  }

  private fun answer(id: Int, method: String, result: SchedResult, deliver: (String) -> Unit) {
    try {
      deliver(encodeSchedReply(id, method, result))
    } catch (e: Throwable) {
      log(SCHED_LOG_BRIDGE)
    }
  }

  private fun sync(current: SchedState, json: String): SchedResult {
    if (current.runSender == null) return SchedResult.Error(SCHED_CODE_DORMANT)
    return when (val result = current.due.sync(json)) {
      is SyncResult.Refused -> SchedResult.Error(result.code, result.id)
      is SyncResult.Ok -> {
        containedRearm(RearmReason.SYNC)
        SchedResult.Gen(result.gen)
      }
    }
  }

  // The native due copy is cleared first; the live runs are then aborted and the alarm and pending job
  // dropped, whether or not the clear fully succeeded (page arms are already cleared).
  private fun clear(current: SchedState): SchedResult {
    val cleared = current.due.clear()
    try {
      afterClear()
    } catch (e: Throwable) {
      log(SCHED_LOG_BRIDGE)
    }
    return if (cleared == ClearResult.OK) SchedResult.Ok else SchedResult.Error(SCHED_CODE_IO)
  }

  private fun registerPage(current: SchedState, instance: String): SchedResult {
    current.registerPageInstance(instance)
    containedRearm(RearmReason.PAGE)
    return SchedResult.Ok
  }

  // The page's whole busy set replaces the previous one. A text that is not a JSON array of strings changes
  // nothing and answers `other`.
  private fun busy(current: SchedState, json: String): SchedResult {
    val ids = (SchedJson.parseText(json) as? JsonArr)?.items?.map { (it as? JsonStr)?.value ?: return SchedResult.Error(SCHED_CODE_OTHER) }
      ?: return SchedResult.Error(SCHED_CODE_OTHER)
    current.withStoreLock {
      current.busy.clear()
      current.busy.addAll(ids)
    }
    return SchedResult.Ok
  }

  private fun containedRearm(reason: RearmReason) {
    try {
      rearm(reason)
    } catch (e: Throwable) {
      log(SCHED_LOG_BRIDGE)
    }
  }
}

// MC-13602: on a WebView without message-listener support the page cannot reach the sched ops, so a page
// creation there clears the native due copy and drops every live run, alarm and pending job. The work runs on
// the sched worker; this function never throws and never blocks.
fun clearSchedForLegacy(
  state: () -> SchedState?,
  worker: () -> SchedWorker,
  afterClear: () -> Unit,
  log: (String) -> Unit
) {
  try {
    val queued = worker().post {
      try {
        state()?.due?.clear()
        afterClear()
      } catch (e: Throwable) {
        log(SCHED_LOG_LEGACY)
      }
    }
    if (!queued) log(SCHED_LOG_LEGACY)
  } catch (e: Throwable) {
    log(SCHED_LOG_LEGACY)
  }
}
