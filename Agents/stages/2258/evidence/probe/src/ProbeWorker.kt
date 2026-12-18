package dev.risu.n1probe

import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

class ProbeWorker(private val ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    override suspend fun getForegroundInfo(): ForegroundInfo {
        val n = Notif.build(ctx, "Probe work running", true)
        return if (Build.VERSION.SDK_INT >= 29)
            ForegroundInfo(301, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        else ForegroundInfo(301, n)
    }

    override suspend fun doWork(): Result {
        val fg = inputData.getBoolean("fg", false)
        val web = inputData.getBoolean("webview", false)
        val hold = inputData.getInt("holdSec", 0)
        val port = inputData.getInt("port", N1Log.port(ctx))
        N1Log.log(ctx, "work_start", "runAttemptCount=$runAttemptCount tags=${tags.sorted()} fg=$fg webview=$web holdSec=$hold")
        if (fg) {
            try {
                setForeground(getForegroundInfo())
                N1Log.log(ctx, "setfg_ok")
            } catch (e: Exception) {
                N1Log.log(ctx, "setfg_refused", "ex=${e.javaClass.name} msg=${e.message}")
            }
        }
        var summary = ""
        try {
            if (web) {
                val host = PageHost(ctx)
                withContext(Dispatchers.Main) { host.create(port) }
                try {
                    delay(hold * 1000L)
                } finally {
                    summary = host.counters.summary() + " pss_kb=${N1Log.pssKb()}"
                    withContext(Dispatchers.Main) { host.destroy() }
                }
            } else if (hold > 0) {
                delay(hold * 1000L)
            }
        } catch (e: Exception) {
            N1Log.log(ctx, "work_interrupted", "ex=${e.javaClass.name} msg=${e.message}")
            throw e
        }
        N1Log.log(ctx, "work_end", "stopped=$isStopped $summary")
        return Result.success()
    }
}
