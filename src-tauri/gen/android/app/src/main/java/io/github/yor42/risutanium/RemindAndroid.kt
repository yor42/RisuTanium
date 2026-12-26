package io.github.yor42.risutanium

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

// The Android side of the reminders: the process graph, the alarm, the clock, the notification and the
// permission flag. The decisions are in RemindCore and RemindBridge; this file only translates them.
//
//   - Its own channel, `reminders_v1`, created by the first call that needs it and never when the graph is
//     built. Android keeps the importance a channel was created with unless the user lowers it, so a change
//     of importance needs a new channel id.
//   - Private on a locked screen: the public version carries the title only.
//   - Every alarm is one PendingIntent: the same data for all of them, so a new one replaces the old extra.

const val REMIND_CHANNEL_ID = "reminders_v1"

// 7421 is the keep-alive notification, 7422 every reply notification and 7423 the scheduled-run notice.
const val REMIND_NOTICE_ID = 7424

const val REMIND_ALARM_DATA_URI = "risutanium-remind:alarm"
const val REMIND_ALARM_REQUEST_CODE = 0
const val REMIND_EXTRA_FROM = "from"

const val REMIND_PREFS_NAME = "reminders"
const val REMIND_KEY_PERMISSION_ASKED = "permissionAsked"

// What one reminder notification carries. The tag is the key, so each version of a reminder has its own.
data class RemindNoticePlan(
  val channel: String,
  val importance: Int,
  val id: Int,
  val tag: String,
  val title: String,
  val body: String,
  val publicTitle: String,
  val publicBody: String?,
  val category: String,
  val visibility: Int,
  // Below API 26 there is no channel, so the post itself asks for a pop-up and a sound.
  val legacyHeadsUp: Boolean,
  val conversationId: String,
  val dataUri: String
)

fun remindNoticePlan(sdk: Int, tag: String, title: String, body: String, conversationId: String): RemindNoticePlan =
  RemindNoticePlan(
    REMIND_CHANNEL_ID,
    NotificationManager.IMPORTANCE_HIGH,
    REMIND_NOTICE_ID,
    tag,
    title,
    body,
    title,
    null,
    NotificationCompat.CATEGORY_REMINDER,
    NotificationCompat.VISIBILITY_PRIVATE,
    sdk < Build.VERSION_CODES.O,
    conversationId,
    conversationDataUri(conversationId)
  )

class RemindPrefsFlags(private val prefs: () -> SharedPreferences) : RemindAskFlags {
  override fun asked(): Boolean = prefs().getBoolean(REMIND_KEY_PERMISSION_ASKED, false)

  override fun storeAsked(): Boolean = prefs().edit().putBoolean(REMIND_KEY_PERMISSION_ASKED, true).commit()
}

object AndroidRemindClock : RemindClock {
  override fun read(): RemindTime = RemindTime(System.currentTimeMillis(), SystemClock.elapsedRealtime())
}

class AndroidRemindAlarm(private val context: Context) : RemindAlarmPort {
  private fun manager(): AlarmManager =
    context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: throw IllegalStateException("no alarm service")

  private fun target(): Intent =
    Intent(context, RemindAlarmReceiver::class.java).setData(Uri.parse(REMIND_ALARM_DATA_URI))

  override fun set(atMs: Long, from: Long) {
    val intent = PendingIntent.getBroadcast(
      context,
      REMIND_ALARM_REQUEST_CODE,
      target().putExtra(REMIND_EXTRA_FROM, from),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    manager().setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, intent)
  }

  // FLAG_NO_CREATE: a cancel with no alarm set registers no PendingIntent record; null means nothing to cancel.
  override fun cancel() {
    val existing = PendingIntent.getBroadcast(
      context,
      REMIND_ALARM_REQUEST_CODE,
      target(),
      PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
    ) ?: return
    manager().cancel(existing)
  }
}

class AndroidRemindPoster(private val context: Context) : RemindPoster {
  private fun manager(): NotificationManager = context.getSystemService(NotificationManager::class.java)

  // Idempotent: an existing channel keeps the user's settings.
  override fun prepare() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val channel = NotificationChannel(
      REMIND_CHANNEL_ID,
      context.getString(R.string.remind_channel_name),
      NotificationManager.IMPORTANCE_HIGH
    )
    channel.description = context.getString(R.string.remind_channel_description)
    manager().createNotificationChannel(channel)
  }

  private fun channelImportance(): Int? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
    return manager().getNotificationChannel(REMIND_CHANNEL_ID)?.importance
  }

  override fun allowed(): Boolean =
    schedNoticeAllowed(NotificationManagerCompat.from(context).areNotificationsEnabled(), Build.VERSION.SDK_INT, channelImportance())

  override fun isActive(tag: String): Boolean =
    manager().activeNotifications.any { it.id == REMIND_NOTICE_ID && it.tag == tag }

  // Throws when the notification cannot be posted: a silent return would be recorded as delivered.
  @SuppressLint("MissingPermission")
  override fun post(tag: String, title: String, body: String, conversationId: String) {
    prepare()
    if (!allowed()) throw IllegalStateException("remind-post")
    val plan = remindNoticePlan(Build.VERSION.SDK_INT, tag, title, body, conversationId)
    val publicVersion = NotificationCompat.Builder(context, plan.channel)
      .setSmallIcon(R.drawable.ic_stat_risutanium)
      .setColor(KEEP_ALIVE_ACCENT_COLOR)
      .setContentTitle(plan.publicTitle)
      .setContentText(plan.publicBody)
      .build()
    val builder = NotificationCompat.Builder(context, plan.channel)
      .setSmallIcon(R.drawable.ic_stat_risutanium)
      .setColor(KEEP_ALIVE_ACCENT_COLOR)
      .setContentTitle(plan.title)
      .setContentText(plan.body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(plan.body))
      .setAutoCancel(true)
      .setCategory(plan.category)
      .setVisibility(plan.visibility)
      .setPublicVersion(publicVersion)
    tapIntent(plan)?.let { builder.setContentIntent(it) }
    if (plan.legacyHeadsUp) {
      builder.setPriority(NotificationCompat.PRIORITY_HIGH)
      builder.setDefaults(NotificationCompat.DEFAULT_SOUND)
    }
    NotificationManagerCompat.from(context).notify(plan.tag, plan.id, builder.build())
  }

  // The launch intent names the app's one launcher activity, so it is explicit; it is immutable, with the
  // conversation as data so that each has a PendingIntent of its own.
  private fun tapIntent(plan: RemindNoticePlan): PendingIntent? {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    return PendingIntent.getActivity(
      context,
      0,
      launch
        .setAction(ACTION_OPEN_CONVERSATION)
        .setData(Uri.parse(plan.dataUri))
        .putExtra(EXTRA_CONVERSATION_ID, plan.conversationId)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
  }
}

object RemindAndroid {
  private const val TAG = "Remind"

  private val once = RemindOnce<RemindGraph>()

  val pageHook: RemindPageHook = remindPageHook(
    { task -> Handler(Looper.getMainLooper()).post { task() } },
    { RemindPageLink.send },
    { code -> log(code) }
  )

  fun log(code: String) {
    try {
      Log.w(TAG, code)
    } catch (e: Throwable) {
      // A failing log never reaches the caller.
    }
  }

  // The one graph of the process: every entry point gets the same core and worker.
  fun graph(context: Context): RemindGraph = once.get {
    val app = context.applicationContext
    remindGraph(
      FileFsOps { path -> AndroidDirSync.sync(path) },
      app.noBackupFilesDir.path.replace('\\', '/'),
      AndroidRemindAlarm(app),
      AndroidRemindClock,
      AndroidRemindPoster(app),
      pageHook,
      { code -> log(code) }
    )
  }
}
