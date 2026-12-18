package dev.risu.n1probe

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build

object Alarms {
    private const val PREFS = "n1probe_prefs"

    private fun pi(ctx: Context, extras: Intent?): PendingIntent {
        val i = Intent(ctx, AlarmReceiver::class.java)
        if (extras != null) i.putExtras(extras)
        return PendingIntent.getBroadcast(ctx, 1, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    fun canExact(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT < 31) return true
        return ctx.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()
    }

    /** Arms (or re-arms) the single probe alarm and persists it. */
    fun arm(ctx: Context, kind: String, delaySec: Int, then: String, id: String, port: Int, holdSec: Int, rearm: Boolean = false, fixedAt: Long = 0L) {
        val at = if (fixedAt > 0) fixedAt else System.currentTimeMillis() + delaySec * 1000L
        val exact = kind == "exactAllowIdle" || kind == "alarmClock"
        if (exact && !canExact(ctx)) {
            N1Log.log(ctx, "exact_denied", "id=$id kind=$kind")
            return
        }
        val extras = Intent().putExtra("then", then).putExtra("id", id).putExtra("kind", kind)
            .putExtra("at", at).putExtra("port", port).putExtra("holdSec", holdSec)
        val p = pi(ctx, extras)
        val am = ctx.getSystemService(AlarmManager::class.java)
        try {
            when (kind) {
                "set" -> am.set(AlarmManager.RTC_WAKEUP, at, p)
                "allowIdle" -> am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p)
                "exactAllowIdle" -> am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p)
                "alarmClock" -> {
                    val show = PendingIntent.getActivity(ctx, 2, Intent().setComponent(ComponentName(ctx, MainActivity::class.java)), PendingIntent.FLAG_IMMUTABLE)
                    am.setAlarmClock(AlarmManager.AlarmClockInfo(at, show), p)
                }
                else -> {
                    N1Log.log(ctx, "arm_bad_kind", "kind=$kind")
                    return
                }
            }
        } catch (e: Exception) {
            N1Log.log(ctx, "arm_failed", "id=$id kind=$kind ex=${e.javaClass.name} msg=${e.message}")
            return
        }
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putLong("at", at).putString("kind", kind).putString("then", then).putString("id", id)
            .putInt("port", port).putInt("holdSec", holdSec).commit()
        N1Log.log(ctx, if (rearm) "rearmed" else "armed", "id=$id kind=$kind then=$then delaySec=$delaySec at=$at port=$port")
    }

    fun clear(ctx: Context) {
        ctx.getSystemService(AlarmManager::class.java).cancel(pi(ctx, null))
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().commit()
    }

    fun clearSaved(ctx: Context) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().commit()
    }

    fun saved(ctx: Context): Intent? {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val at = p.getLong("at", 0L)
        if (at == 0L) return null
        return Intent().putExtra("at", at).putExtra("kind", p.getString("kind", "set")).putExtra("then", p.getString("then", "notify"))
            .putExtra("id", p.getString("id", "?")).putExtra("port", p.getInt("port", N1Log.port(ctx))).putExtra("holdSec", p.getInt("holdSec", 120))
    }
}
