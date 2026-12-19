package io.github.yor42.risutanium

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

// The "a scheduled reply finished" notice of a hidden run (MC-13650, MC-13656, MC-13657). The decision
// whether to post is SchedNoticePolicy (SchedNotice.kt); this file is how a post looks and where it goes.
//
//   - Its own channel, `scheduled_runs_v1`, created at the first post and never when the graph is built.
//     The reply channel and its opt-in are not involved: this notice is not gated on the reply opt-in.
//   - Private on a locked screen: the full version carries the entry's title; the public version carries
//     only the entry's public title (or the app name). Neither carries a body.
//   - A post never throws into the run's outcome: the sender wraps it and logs a fixed code.

const val SCHED_CHANNEL_ID = "scheduled_runs_v1"

// 7421 is the keep-alive notification and 7422 every reply notification.
const val SCHED_NOTICE_ID = 7423

// What one notice carries. The tag is the record key, so a record has one notice of its own.
class SchedNoticePlan(
  val channel: String,
  val id: Int,
  val tag: String,
  val title: String,
  val publicTitle: String
)

fun schedNoticePlan(recordKey: String, title: String, publicTitle: String, appName: String): SchedNoticePlan =
  SchedNoticePlan(
    SCHED_CHANNEL_ID,
    SCHED_NOTICE_ID,
    recordKey,
    if (title.isEmpty()) appName else title,
    if (publicTitle.isEmpty()) appName else publicTitle
  )

// Notifications are on for the app and the channel is not switched off. Before the channel exists its
// importance is unknown and counts as allowed; below API 26 there is no channel.
fun schedNoticeAllowed(appEnabled: Boolean, sdk: Int, channelImportance: Int?): Boolean =
  appEnabled && (sdk < REPLY_CHANNEL_SDK || channelImportance == null || channelImportance != CHANNEL_IMPORTANCE_NONE)

class SchedNotifier(private val context: Context) : SchedNotice {
  // Idempotent: an existing channel keeps the user's settings.
  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val channel = NotificationChannel(
      SCHED_CHANNEL_ID,
      context.getString(R.string.sched_channel_name),
      NotificationManager.IMPORTANCE_DEFAULT
    )
    channel.description = context.getString(R.string.sched_channel_description)
    context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
  }

  private fun channelImportance(): Int? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
    return context.getSystemService(NotificationManager::class.java).getNotificationChannel(SCHED_CHANNEL_ID)?.importance
  }

  // Unreadable state counts as not allowed.
  override fun allowed(): Boolean = try {
    schedNoticeAllowed(NotificationManagerCompat.from(context).areNotificationsEnabled(), Build.VERSION.SDK_INT, channelImportance())
  } catch (e: Exception) {
    false
  }

  @SuppressLint("MissingPermission")
  override fun post(recordKey: String, title: String, publicTitle: String) {
    ensureChannel()
    if (!allowed()) return
    val plan = schedNoticePlan(recordKey, title, publicTitle, context.getString(R.string.app_name))
    val builder = NotificationCompat.Builder(context, plan.channel)
      .setSmallIcon(R.drawable.ic_stat_risutanium)
      .setColor(KEEP_ALIVE_ACCENT_COLOR)
      .setContentTitle(plan.title)
      .setAutoCancel(true)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(
        NotificationCompat.Builder(context, plan.channel)
          .setSmallIcon(R.drawable.ic_stat_risutanium)
          .setColor(KEEP_ALIVE_ACCENT_COLOR)
          .setContentTitle(plan.publicTitle)
          .build()
      )
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      builder.setDefaults(NotificationCompat.DEFAULT_SOUND)
    }
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    if (launch != null) {
      builder.setContentIntent(
        PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      )
    }
    NotificationManagerCompat.from(context).notify(plan.tag, plan.id, builder.build())
  }
}
