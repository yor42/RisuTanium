package dev.risu.n1probe

import android.app.Application

class ProbeApp : Application() {
    override fun onCreate() {
        super.onCreate()
        N1Log.log(this, "proc_start")
    }
}
