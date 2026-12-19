package io.github.yor42.risutanium

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

// The alarm lands here. Not exported. It reads nothing from the intent: it posts rearm(ALARM) to the sched
// worker and finishes the broadcast when that ends. The re-arm decides whether anything is due, so a wake
// with nothing due moves or cancels the alarm and enqueues nothing.
class SchedAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    val pending: PendingResult? = try {
      goAsync()
    } catch (e: Throwable) {
      null
    }
    try {
      val app = context?.applicationContext ?: throw IllegalStateException("no context")
      val graph = SchedAndroid.graph(app)
      SchedReceiverFlow.run({ task -> graph.worker.post(task) }, { pending?.finish() }, SchedAndroid::log) {
        graph.rearm.rearm(RearmReason.ALARM)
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
