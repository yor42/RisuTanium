package dev.risu.n1probe

import android.app.Activity
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.widget.TextView

/** Runs one scenario in onCreate, then imitates swipe-away (finishAndRemoveTask) and process reclaim (killProcess). */
abstract class ScenarioActivity(private val scenario: String, private val selfKill: Boolean = true) : Activity() {
    abstract fun run()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply { text = "N1 scenario $scenario" })
        try {
            run()
        } catch (e: Throwable) {
            N1Log.log(this, "scenario_failed", "name=$scenario ex=${e.javaClass.name} msg=${e.message}")
        }
        N1Log.log(this, "scenario", "name=$scenario")
        if (!selfKill) return
        val h = Handler(Looper.getMainLooper())
        h.postDelayed({ finishAndRemoveTask() }, 1000)
        h.postDelayed({
            N1Log.log(applicationContext, "self_kill", "name=$scenario")
            N1Log.flush(800)
            Process.killProcess(Process.myPid())
        }, 3000)
    }
}

class S1InexactFgs : ScenarioActivity("S1InexactFgs") {
    override fun run() = Ops.arm(this, "allowIdle", 120, "fgs")
}

class S2ExactFgs : ScenarioActivity("S2ExactFgs") {
    override fun run() {
        Ops.dump(this)
        Ops.arm(this, "exactAllowIdle", 120, "fgs") // logs exact_denied and arms nothing when not permitted
    }
}

class S3WorkWebView : ScenarioActivity("S3WorkWebView") {
    override fun run() = Ops.enqueueWork(this, "oneTime", 120, fg = false, web = true, hold = 120, network = true)
}

class S4WorkSetFg : ScenarioActivity("S4WorkSetFg") {
    override fun run() = Ops.enqueueWork(this, "oneTime", 120, fg = true, web = true, hold = 120, network = true)
}

class S5AlarmWork : ScenarioActivity("S5AlarmWork") {
    override fun run() = Ops.arm(this, "allowIdle", 120, "work", holdSec = 120)
}

class S6Dump : ScenarioActivity("S6Dump", selfKill = false) {
    override fun run() = Ops.dump(this)
}

class S7Cancel : ScenarioActivity("S7Cancel", selfKill = false) {
    override fun run() = Ops.cancel(this)
}
