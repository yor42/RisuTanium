package dev.risu.n1probe

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

class HeadlessService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var host: PageHost? = null
    private var finished = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val hold = intent?.getIntExtra("holdSec", 180) ?: 180
        val port = intent?.getIntExtra("port", N1Log.port(this)) ?: N1Log.port(this)
        N1Log.log(this, "fgs_created", "holdSec=$hold port=$port startId=$startId")
        try {
            val n = Notif.build(this, "Probe run in progress", true)
            if (Build.VERSION.SDK_INT >= 29) startForeground(201, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            else startForeground(201, n)
            N1Log.log(this, "startfg_ok")
        } catch (e: Exception) {
            N1Log.log(this, "startfg_refused", "ex=${e.javaClass.name} msg=${e.message}")
            stopSelf()
            return START_NOT_STICKY
        }
        val h = PageHost(this)
        host = h
        h.create(port)
        handler.postDelayed({ finish("hold_elapsed") }, hold * 1000L)
        return START_NOT_STICKY
    }

    // API 34 signature.
    override fun onTimeout(startId: Int) {
        N1Log.log(this, "fgs_timeout", "startId=$startId")
        finish("timeout")
    }

    // API 35 signature.
    override fun onTimeout(startId: Int, fgsType: Int) {
        N1Log.log(this, "fgs_timeout", "startId=$startId fgsType=$fgsType")
        finish("timeout")
    }

    private fun finish(reason: String) {
        if (finished) return
        finished = true
        handler.removeCallbacksAndMessages(null)
        val h = host
        host = null
        val summary = (h?.counters?.summary() ?: "no_host") + " pss_kb=${N1Log.pssKb()}"
        h?.destroy()
        try {
            Notif.post(this, 202, "N1 probe run done")
        } catch (e: Exception) {
            N1Log.log(this, "notify_failed", "ex=${e.javaClass.name} msg=${e.message}")
        }
        N1Log.log(this, "run_done", "reason=$reason $summary")
        stopSelf()
    }

    override fun onDestroy() {
        N1Log.log(this, "fgs_destroyed", "finished=$finished")
        if (!finished) {
            host?.destroy()
            host = null
        }
        super.onDestroy()
    }
}
