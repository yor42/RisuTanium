package dev.risu.n1probe

import android.app.NotificationManager
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.webkit.WebView
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

/** Shared operations used by the broadcast receiver and the scenario activities. */
object Ops {
    fun arm(ctx: Context, kind: String, delaySec: Int, then: String, port: Int = N1Log.port(ctx), holdSec: Int = if (then == "work") 120 else 180) {
        val id = System.currentTimeMillis().toString(36)
        Alarms.arm(ctx, kind, delaySec, then, id, port, holdSec)
    }

    fun enqueueWork(ctx: Context, type: String, delaySec: Int, fg: Boolean, web: Boolean, hold: Int, port: Int = N1Log.port(ctx),
                    expedited: Boolean = false, network: Boolean = false) {
        val data = Data.Builder().putString("type", type).putBoolean("fg", fg).putBoolean("webview", web)
            .putInt("holdSec", hold).putInt("port", port).build()
        val wm = WorkManager.getInstance(ctx)
        val cons = Constraints.Builder().apply { if (network) setRequiredNetworkType(NetworkType.CONNECTED) }.build()
        if (type == "periodic") {
            val req = PeriodicWorkRequestBuilder<ProbeWorker>(15, TimeUnit.MINUTES).setInputData(data).setConstraints(cons)
                .addTag("n1probe").addTag("periodic").build()
            wm.enqueueUniquePeriodicWork("n1probe_periodic", ExistingPeriodicWorkPolicy.KEEP, req)
        } else {
            val b = OneTimeWorkRequestBuilder<ProbeWorker>().setInputData(data).setConstraints(cons).addTag("n1probe").addTag("oneTime")
            if (delaySec > 0) b.setInitialDelay(delaySec.toLong(), TimeUnit.SECONDS)
            if (expedited && delaySec == 0) b.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            wm.enqueueUniqueWork("n1probe_onetime", ExistingWorkPolicy.REPLACE, b.build())
        }
        N1Log.log(ctx, "work_enqueued", "type=$type delaySec=$delaySec fg=$fg webview=$web holdSec=$hold port=$port expedited=$expedited network=$network")
    }

    fun cancel(ctx: Context) {
        Alarms.clear(ctx)
        WorkManager.getInstance(ctx).cancelAllWork()
        N1Log.log(ctx, "cancelled")
    }

    fun dump(ctx: Context) {
        val exact = if (Build.VERSION.SDK_INT >= 31) Alarms.canExact(ctx).toString() else "n/a"
        val pm = ctx.getSystemService(PowerManager::class.java)
        val ign = pm.isIgnoringBatteryOptimizations(ctx.packageName)
        val bucket = if (Build.VERSION.SDK_INT >= 28)
            ctx.getSystemService(UsageStatsManager::class.java).appStandbyBucket.toString() else "n/a"
        val notif = ctx.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
        val wv = try {
            if (Build.VERSION.SDK_INT >= 26) WebView.getCurrentWebViewPackage()?.let { "${it.packageName}/${it.versionName}" } ?: "none" else "n/a"
        } catch (e: Throwable) { "err:${e.javaClass.simpleName}" }
        N1Log.log(ctx, "dump", "sdk=${Build.VERSION.SDK_INT} model=${Build.MODEL.replace(' ', '_')} webview=$wv canScheduleExact=$exact " +
            "ignoringBatteryOpt=$ign standbyBucket=$bucket notificationsEnabled=$notif port=${N1Log.port(ctx)}")
    }
}

class CtlReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val a = intent.action ?: ""
        N1Log.log(ctx, "ctl", "action=$a")
        try {
            if (intent.hasExtra("port")) N1Log.setPort(ctx, intent.getIntExtra("port", N1Log.port(ctx)))
            when (a) {
                "dev.risu.n1probe.SETPORT" -> N1Log.log(ctx, "port_set", "port=${N1Log.port(ctx)}")
                "dev.risu.n1probe.ARM" -> {
                    val then = intent.getStringExtra("then") ?: "notify"
                    Ops.arm(ctx, intent.getStringExtra("kind") ?: "set", intent.getIntExtra("delaySec", 60), then,
                        holdSec = intent.getIntExtra("holdSec", if (then == "work") 120 else 180))
                }
                "dev.risu.n1probe.WORK" -> Ops.enqueueWork(ctx, intent.getStringExtra("type") ?: "oneTime",
                    intent.getIntExtra("delaySec", 0), intent.getBooleanExtra("fg", false), intent.getBooleanExtra("webview", false),
                    intent.getIntExtra("holdSec", 0), expedited = intent.getBooleanExtra("expedited", false),
                    network = intent.getBooleanExtra("network", false))
                "dev.risu.n1probe.CANCEL" -> Ops.cancel(ctx)
                "dev.risu.n1probe.DUMP" -> Ops.dump(ctx)
                else -> N1Log.log(ctx, "ctl_unknown", "action=$a")
            }
        } catch (e: Exception) {
            N1Log.log(ctx, "ctl_failed", "action=$a ex=${e.javaClass.name} msg=${e.message}")
        }
    }
}
