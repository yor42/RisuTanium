package io.github.yor42.risutanium

// What happens to a held, unclaimed reminder whose time has come. Pure, so every row is tested as a table.

// A reminder found this late or later is not posted, unless the alarm that was set for it delivers it.
const val REMIND_LATE_LIMIT_MS = 60L * 60L * 1000L

enum class RemindVerdict { DELIVER, REMINDERS_OFF, NOT_DELIVERED }

// `sinceBoot` is the time since the phone started, so `now - sinceBoot` is when it started. `from` is the
// earliest due time the alarm of this pass answers for; it is null for every pass that is not an alarm.
// The first matching rule decides. The switch comes first, so a reminder that came due while the switch
// was off reads as such however late it is found.
fun remindVerdict(at: Long, now: Long, sinceBoot: Long, from: Long?, on: Boolean): RemindVerdict {
  if (!on) return RemindVerdict.REMINDERS_OFF
  if (at < now - sinceBoot) return RemindVerdict.NOT_DELIVERED
  if (from != null && at >= from) return RemindVerdict.DELIVER
  if (now - at < REMIND_LATE_LIMIT_MS) return RemindVerdict.DELIVER
  return RemindVerdict.NOT_DELIVERED
}
