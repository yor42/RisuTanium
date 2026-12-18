package dev.risu.n1probe

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: "?"
        val kind = intent.getStringExtra("kind") ?: "?"
        val then = intent.getStringExtra("then") ?: "notify"
        val at = intent.getLongExtra("at", 0L)
        val port = intent.getIntExtra("port", N1Log.port(ctx))
        val hold = intent.getIntExtra("holdSec", if (then == "work") 120 else 180)
        val late = if (at > 0) System.currentTimeMillis() - at else -1L
        N1Log.log(ctx, "alarm_fired", "id=$id kind=$kind then=$then latenessMs=$late")
        Alarms.clearSaved(ctx)
        fire(ctx, then, id, port, hold)
    }

    companion object {
        fun fire(ctx: Context, then: String, id: String, port: Int, hold: Int) {
            when (then) {
                "notify" -> try {
                    Notif.post(ctx, 101, "Alarm $id fired")
                    N1Log.log(ctx, "notified", "id=$id")
                } catch (e: Exception) {
                    N1Log.log(ctx, "notify_failed", "id=$id ex=${e.javaClass.name} msg=${e.message}")
                }
                "fgs" -> try {
                    val i = Intent(ctx, HeadlessService::class.java).putExtra("holdSec", hold).putExtra("port", port).putExtra("id", id)
                    ctx.startForegroundService(i)
                    N1Log.log(ctx, "fgs_start_ok", "id=$id")
                } catch (e: Exception) {
                    // ForegroundServiceStartNotAllowedException is an IllegalStateException on API 31+.
                    N1Log.log(ctx, "fgs_start_refused", "id=$id ex=${e.javaClass.name} msg=${e.message}")
                }
                "work" -> try {
                    val data = Data.Builder().putString("type", "oneTime").putBoolean("fg", false).putBoolean("webview", true)
                        .putInt("holdSec", hold).putInt("port", port).build()
                    val req = OneTimeWorkRequestBuilder<ProbeWorker>().setInputData(data).addTag("n1probe").addTag("alarm")
                        .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST).build()
                    WorkManager.getInstance(ctx).enqueueUniqueWork("n1probe_alarm", ExistingWorkPolicy.REPLACE, req)
                    N1Log.log(ctx, "work_enqueued", "id=$id expedited=true webview=true holdSec=$hold")
                } catch (e: Exception) {
                    N1Log.log(ctx, "work_enqueue_failed", "id=$id ex=${e.javaClass.name} msg=${e.message}")
                }
                else -> N1Log.log(ctx, "then_unknown", "then=$then")
            }
        }
    }
}
