package dev.risu.n1probe

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build

object Notif {
    const val CHANNEL = "n1probe"

    fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT >= 26) {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "N1 Probe", NotificationManager.IMPORTANCE_DEFAULT))
        }
    }

    fun build(ctx: Context, text: String, ongoing: Boolean): Notification {
        ensureChannel(ctx)
        val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CHANNEL) else Notification.Builder(ctx)
        return b.setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle("N1 Probe")
            .setContentText(text)
            .setOngoing(ongoing)
            .build()
    }

    fun post(ctx: Context, id: Int, text: String) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.notify(id, build(ctx, text, false))
    }
}
