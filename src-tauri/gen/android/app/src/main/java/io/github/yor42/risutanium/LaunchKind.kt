package io.github.yor42.risutanium

import android.content.SharedPreferences
import android.util.Log

// Whether this MainActivity creation is a real launch of the app, as opposed to the system restoring an
// instance or the app's own renderer-loss relaunch. The page reads it once per page life, through the launch
// options answer, to decide whether a module preset's default applies. Plain Kotlin, so the rules run in
// JVM tests.

// The one-shot flag, in the renderer-loss preferences file, that the renderer-loss relaunch sets just before
// it starts the new task. It is a preference and not an intent extra: makeRestartActivityTask makes that
// intent the task's base intent, which a later start from Recents after a reboot or force-stop delivers
// again, and an extra there would classify those starts as not a launch.
const val KEY_RELAUNCH_PENDING = "relaunchPending"

// No saved instance state and no pending relaunch. A start from Recents after a force-stop, a reboot or a
// Back-exit carries no saved state and is a launch. intentFlags is taken so the test pins that
// FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY does not count: the file, notification and shortcut rule in
// MainActivity keeps its own term for that flag.
@Suppress("UNUSED_PARAMETER")
fun isRealLaunch(hasSavedState: Boolean, intentFlags: Int, relaunchPending: Boolean): Boolean =
  !hasSavedState && !relaunchPending

// Writes synchronously and returns the platform's own result: the process is killed right after, and an
// asynchronous write would be lost with it.
fun markRelaunchPending(prefs: SharedPreferences): Boolean =
  prefs.edit().putBoolean(KEY_RELAUNCH_PENDING, true).commit()

// Reads the flag and removes it, so it skips exactly one start. A read that throws counts as a pending
// relaunch: failing safe means the start is not a launch and no default applies. Nothing is written when the
// flag is absent. A flag whose removal did not commit is logged and counts as absent: it would otherwise skip
// every later start too, so the skip happens at most once.
fun takeRelaunchPending(prefs: SharedPreferences): Boolean {
  val pending = try {
    prefs.getBoolean(KEY_RELAUNCH_PENDING, false)
  } catch (_: Exception) {
    return true
  }
  if (!pending) return false
  if (!prefs.edit().remove(KEY_RELAUNCH_PENDING).commit()) {
    try {
      Log.w("LaunchKind", "the relaunch flag was not removed")
    } catch (_: RuntimeException) {
      // Log is not available in JVM tests.
    }
    return false
  }
  return true
}