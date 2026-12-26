package io.github.yor42.risutanium

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.util.concurrent.atomic.AtomicInteger

// One re-arm hook of the shared boot receiver. `post` queues work on the entry's own worker and answers
// false when it could not be queued; `rearm` runs on that worker.
class RearmEntry(val name: String, val post: (() -> Unit) -> Boolean, val rearm: (RearmReason) -> Unit)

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

  // A worker is looked up only when the entry's work is queued, so a feature whose graph cannot be built
  // stops nothing but itself.
  fun entries(context: Context): List<RearmEntry> = entries(
    { SchedAndroid.graph(context).worker },
    { reason -> SchedAndroid.rearmInline(context, reason) },
    { RemindAndroid.graph(context).worker },
    { pass -> RemindAndroid.graph(context).core.pass(pass) }
  )

  fun entries(
    schedWorker: () -> SchedWorker,
    schedRearm: (RearmReason) -> Unit,
    remindWorker: () -> SchedWorker,
    remindPass: (RemindPass) -> Unit
  ): List<RearmEntry> = listOf(
    RearmEntry("sched", { task -> schedWorker().post(task) }, schedRearm),
    RearmEntry("remind", { task -> remindWorker().post(task) }) { reason ->
      remindPassFor(reason)?.let(remindPass)
    }
  )

  private fun remindPassFor(reason: RearmReason): RemindPass? = when (reason) {
    RearmReason.BOOT -> RemindPass.BOOT
    RearmReason.PACKAGE_REPLACED -> RemindPass.PACKAGE_REPLACED
    else -> null
  }

  // Every entry runs once, each contained on its own worker: a failing entry never stops the others.
  // `finish` is called exactly once, after the last one has ended or was refused.
  fun rearmAll(entries: List<RearmEntry>, reason: RearmReason, finish: () -> Unit, log: (String) -> Unit) {
    // The extra count is held until every entry has been queued.
    val left = AtomicInteger(entries.size + 1)
    val done: () -> Unit = {
      if (left.decrementAndGet() == 0) {
        try {
          finish()
        } catch (e: Throwable) {
          log(SCHED_LOG_RECEIVER)
        }
      }
    }
    for (entry in entries) {
      SchedReceiverFlow.run(entry.post, done, log) {
        try {
          entry.rearm(reason)
        } catch (e: Throwable) {
          log(SCHED_LOG_REGISTRY)
        }
      }
    }
    done()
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
      RearmRegistry.rearmAll(RearmRegistry.entries(app), reason, { held?.finish() }, SchedAndroid::log)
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
