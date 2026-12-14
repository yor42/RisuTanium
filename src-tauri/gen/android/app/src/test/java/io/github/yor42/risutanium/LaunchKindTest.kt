package io.github.yor42.risutanium

import android.content.Intent
import android.content.SharedPreferences
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LaunchKindTest {
  private class FakePrefs(private val throwOnRead: Boolean = false, private val commitResult: Boolean = true) : SharedPreferences {
    val flags = mutableMapOf<String, Boolean>()
    val removed = mutableListOf<String>()
    var commitCalls = 0
    var applyCalls = 0

    val editor = object : SharedPreferences.Editor {
      override fun putString(key: String, value: String?): SharedPreferences.Editor = this
      override fun putStringSet(key: String, values: MutableSet<String>?): SharedPreferences.Editor = this
      override fun putInt(key: String, value: Int): SharedPreferences.Editor = this
      override fun putLong(key: String, value: Long): SharedPreferences.Editor = this
      override fun putFloat(key: String, value: Float): SharedPreferences.Editor = this
      override fun putBoolean(key: String, value: Boolean): SharedPreferences.Editor { flags[key] = value; return this }
      override fun remove(key: String): SharedPreferences.Editor { removed.add(key); flags.remove(key); return this }
      override fun clear(): SharedPreferences.Editor = this
      override fun commit(): Boolean { commitCalls++; return commitResult }
      override fun apply() { applyCalls++ }
    }

    override fun getAll(): MutableMap<String, *> = flags
    override fun getString(key: String, defValue: String?): String? = defValue
    override fun getStringSet(key: String, defValues: MutableSet<String>?): MutableSet<String>? = defValues
    override fun getInt(key: String, defValue: Int) = defValue
    override fun getLong(key: String, defValue: Long) = defValue
    override fun getFloat(key: String, defValue: Float) = defValue
    override fun getBoolean(key: String, defValue: Boolean): Boolean {
      if (throwOnRead) throw IllegalStateException("read failed")
      return flags[key] ?: defValue
    }
    override fun contains(key: String) = flags.containsKey(key)
    override fun edit(): SharedPreferences.Editor = editor
    override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener) {}
    override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener) {}
  }

  @Test
  fun aStartWithNoSavedStateAndNoPendingRelaunchIsALaunch() {
    assertTrue(isRealLaunch(false, 0, false))
    assertTrue(isRealLaunch(false, Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED, false))
  }

  @Test
  fun aStartFromRecentsHistoryIsStillALaunch() {
    assertTrue(isRealLaunch(false, Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY, false))
  }

  @Test
  fun savedStateOrAPendingRelaunchIsNotALaunch() {
    assertFalse(isRealLaunch(true, 0, false))
    assertFalse(isRealLaunch(false, 0, true))
    assertFalse(isRealLaunch(true, 0, true))
  }

  @Test
  fun takingAnAbsentFlagWritesNothing() {
    val prefs = FakePrefs()
    assertFalse(takeRelaunchPending(prefs))
    assertEquals(0, prefs.commitCalls)
    assertTrue(prefs.removed.isEmpty())
  }

  @Test
  fun aSetFlagIsTakenOnceAndRemovedSynchronously() {
    val prefs = FakePrefs()
    prefs.flags[KEY_RELAUNCH_PENDING] = true
    assertTrue(takeRelaunchPending(prefs))
    assertEquals(listOf(KEY_RELAUNCH_PENDING), prefs.removed)
    assertEquals(1, prefs.commitCalls)
    assertEquals(0, prefs.applyCalls)
    assertFalse(takeRelaunchPending(prefs))
    assertEquals(1, prefs.commitCalls)
  }

  @Test
  fun aFlagThatCannotBeRemovedCountsAsAbsent() {
    val prefs = FakePrefs(commitResult = false)
    prefs.flags[KEY_RELAUNCH_PENDING] = true
    assertFalse(takeRelaunchPending(prefs))
    assertEquals(1, prefs.commitCalls)
  }

  @Test
  fun aReadThatThrowsCountsAsPending() {
    assertTrue(takeRelaunchPending(FakePrefs(throwOnRead = true)))
  }

  @Test
  fun markingCommitsTheFlagAndNeverApplies() {
    val prefs = FakePrefs()
    assertTrue(markRelaunchPending(prefs))
    assertEquals(true, prefs.flags[KEY_RELAUNCH_PENDING])
    assertEquals(1, prefs.commitCalls)
    assertEquals(0, prefs.applyCalls)
    assertTrue(takeRelaunchPending(prefs))
  }
}