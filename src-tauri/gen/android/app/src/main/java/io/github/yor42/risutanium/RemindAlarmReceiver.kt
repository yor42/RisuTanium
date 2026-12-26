package io.github.yor42.risutanium

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

// The reminder alarm lands here. Not exported. It reads one extra, the earliest due time the alarm answers
// for, posts the alarm pass to the reminder worker and finishes the broadcast when that ends.
class RemindAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    val pending: PendingResult? = try {
      goAsync()
    } catch (e: Throwable) {
      null
    }
    try {
      val app = context?.applicationContext ?: throw IllegalStateException("no context")
      val from = remindFrom { intent!!.getLongExtra(REMIND_EXTRA_FROM, -1L) }
      val graph = RemindAndroid.graph(app)
      SchedReceiverFlow.run({ task -> graph.worker.post(task) }, { pending?.finish() }, RemindAndroid::log) {
        graph.core.pass(RemindPass.ALARM, from)
      }
    } catch (e: Throwable) {
      RemindAndroid.log(SCHED_LOG_RECEIVER)
      try {
        pending?.finish()
      } catch (inner: Throwable) {
        RemindAndroid.log(SCHED_LOG_RECEIVER)
      }
    }
  }
}
