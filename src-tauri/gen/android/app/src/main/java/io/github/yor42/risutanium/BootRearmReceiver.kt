package io.github.yor42.risutanium

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

// One re-arm hook of the shared boot receiver.
class RearmEntry(val name: String, val rearm: (RearmReason) -> Unit)

// The features that re-arm at boot and after an app update. Adding a feature is one line in `entries`.
object RearmRegistry {
  const val ACTION_BOOT = "android.intent.action.BOOT_COMPLETED"
  const val ACTION_PACKAGE_REPLACED = "android.intent.action.MY_PACKAGE_REPLACED"

  // The two actions only; any other action, or none, is ignored.
  fun reasonFor(action: String?): RearmReason? = when (action) {
    ACTION_BOOT -> RearmReason.BOOT
    ACTION_PACKAGE_REPLACED -> RearmReason.PACKAGE_REPLACED
    else -> null
  }

  fun entries(context: Context): List<RearmEntry> = listOf(
    RearmEntry("sched") { reason -> SchedAndroid.rearmInline(context, reason) }
  )

  // Every entry runs once, each contained: a failing entry never stops the next.
  fun rearmAll(entries: List<RearmEntry>, reason: RearmReason, log: (String) -> Unit) {
    for (entry in entries) {
      try {
        entry.rearm(reason)
      } catch (e: Throwable) {
        log(SCHED_LOG_REGISTRY)
      }
    }
  }
}

// Exported, because the system broadcasts BOOT_COMPLETED and MY_PACKAGE_REPLACED to it; the action is
// checked here. It reads no extras, posts nothing and starts no send: a re-arm only reads files and sets
// the alarm.
class BootRearmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    var pending: PendingResult? = null
    try {
      val reason = RearmRegistry.reasonFor(intent?.action) ?: return
      val app = context?.applicationContext ?: return
      pending = try {
        goAsync()
      } catch (e: Throwable) {
        null
      }
      val held = pending
      val graph = SchedAndroid.graph(app)
      val entries = RearmRegistry.entries(app)
      SchedReceiverFlow.run({ task -> graph.worker.post(task) }, { held?.finish() }, SchedAndroid::log) {
        RearmRegistry.rearmAll(entries, reason, SchedAndroid::log)
      }
    } catch (e: Throwable) {
      SchedAndroid.log(SCHED_LOG_RECEIVER)
      try {
        pending?.finish()
      } catch (inner: Throwable) {
        SchedAndroid.log(SCHED_LOG_RECEIVER)
      }
    }
  }
}
