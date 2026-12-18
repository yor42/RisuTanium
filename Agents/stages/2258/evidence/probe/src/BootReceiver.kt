package dev.risu.n1probe

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        N1Log.log(ctx, "boot_received", "action=${intent.action}")
        val s = Alarms.saved(ctx) ?: return
        val at = s.getLongExtra("at", 0L)
        val kind = s.getStringExtra("kind") ?: "set"
        val then = s.getStringExtra("then") ?: "notify"
        val id = s.getStringExtra("id") ?: "?"
        val port = s.getIntExtra("port", N1Log.port(ctx))
        val hold = s.getIntExtra("holdSec", 120)
        if (at > System.currentTimeMillis()) {
            Alarms.arm(ctx, kind, 0, then, id, port, hold, rearm = true, fixedAt = at)
        } else {
            N1Log.log(ctx, "rearm_past", "id=$id kind=$kind then=$then overdueMs=${System.currentTimeMillis() - at}")
            Alarms.clearSaved(ctx)
            AlarmReceiver.fire(ctx, then, id, port, hold)
        }
    }
}
