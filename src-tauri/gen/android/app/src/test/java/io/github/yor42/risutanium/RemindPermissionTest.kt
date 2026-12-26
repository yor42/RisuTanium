package io.github.yor42.risutanium

import android.content.SharedPreferences
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// The file the preferences live in; it outlives a process.
private class PrefsFile {
  val values = HashMap<String, Boolean>()
  var failCommit = false

  fun open(): SharedPreferences = FakePrefs(this)
}

private class FakePrefs(private val file: PrefsFile) : SharedPreferences {
  override fun getBoolean(key: String?, defValue: Boolean): Boolean = file.values[key] ?: defValue

  override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
    private val pending = HashMap<String, Boolean>()

    override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor {
      pending[key!!] = value
      return this
    }

    override fun commit(): Boolean {
      if (file.failCommit) return false
      file.values.putAll(pending)
      return true
    }

    override fun apply() = throw AssertionError("the flag must be committed, not applied")
    override fun putString(key: String?, value: String?): SharedPreferences.Editor = throw UnsupportedOperationException()
    override fun putStringSet(key: String?, values: MutableSet<String>?): SharedPreferences.Editor = throw UnsupportedOperationException()
    override fun putInt(key: String?, value: Int): SharedPreferences.Editor = throw UnsupportedOperationException()
    override fun putLong(key: String?, value: Long): SharedPreferences.Editor = throw UnsupportedOperationException()
    override fun putFloat(key: String?, value: Float): SharedPreferences.Editor = throw UnsupportedOperationException()
    override fun remove(key: String?): SharedPreferences.Editor = throw UnsupportedOperationException()
    override fun clear(): SharedPreferences.Editor = throw UnsupportedOperationException()
  }

  override fun getAll(): MutableMap<String, *> = throw UnsupportedOperationException()
  override fun getString(key: String?, defValue: String?): String = throw UnsupportedOperationException()
  override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String> = throw UnsupportedOperationException()
  override fun getInt(key: String?, defValue: Int): Int = throw UnsupportedOperationException()
  override fun getLong(key: String?, defValue: Long): Long = throw UnsupportedOperationException()
  override fun getFloat(key: String?, defValue: Float): Float = throw UnsupportedOperationException()
  override fun contains(key: String?): Boolean = file.values.containsKey(key)
  override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
  override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
}

class RemindPermissionTest {
  private val file = PrefsFile()
  private val logs = ArrayList<String>()
  private val events = ArrayList<String>()
  private var questions = 0

  // One process asking: the flags are built anew over the same file.
  private fun ask(sdk: Int = 34, granted: Boolean = false, resumed: Boolean = true) {
    askRemindPermission(
      sdk,
      { granted },
      { resumed },
      RemindPrefsFlags { file.open() },
      { events.add("prepare") },
      {
        events.add("launch:flag=${file.values[REMIND_KEY_PERMISSION_ASKED]}")
        questions++
      }
    ) { logs.add(it) }
  }

  @Test
  fun n21AsksOnceAndStoresTheFlagBeforeTheQuestion() {
    ask()
    assertEquals(listOf("prepare", "launch:flag=true"), events)
    assertEquals("permissionAsked", REMIND_KEY_PERMISSION_ASKED)
  }

  @Test
  fun n21ASecondProcessNeverAsksAgainWhateverTheAnswerWas() {
    ask()
    // Granted, declined and dismissed all leave the flag as it is.
    for (granted in listOf(true, false, false)) ask(granted = granted)
    ask()
    assertEquals(1, questions)
  }

  @Test
  fun n21BothAskersShareTheOneQuestion() {
    // Whichever of the first creation and the launch comes first is the only question.
    for (round in 0..1) {
      file.values.clear()
      questions = 0
      ask()
      ask()
      assertEquals("round $round", 1, questions)
    }
  }

  @Test
  fun n21NotResumedAsksNothingAndLeavesTheFlagForALaterCall() {
    ask(resumed = false)
    assertEquals(0, questions)
    assertTrue(file.values.isEmpty())
    ask()
    assertEquals(1, questions)
  }

  @Test
  fun n21AFailedFlagStoreAsksNothing() {
    file.failCommit = true
    ask()
    assertEquals(0, questions)
    file.failCommit = false
    ask()
    assertEquals(1, questions)
  }

  @Test
  fun n21GrantedOrBelowApi33AsksNothingAndSetsNoFlag() {
    ask(granted = true)
    ask(sdk = 32)
    ask(sdk = 24)
    assertEquals(0, questions)
    assertTrue(file.values.isEmpty())
    ask(sdk = 33)
    assertEquals(1, questions)
  }

  @Test
  fun n21TheStepTable() {
    for (sdk in listOf(24, 32, 33, 36)) {
      for (granted in listOf(true, false)) {
        for (resumed in listOf(true, false)) {
          for (asked in listOf(true, false)) {
            assertEquals(
              "sdk=$sdk granted=$granted resumed=$resumed asked=$asked",
              sdk >= 33 && !granted && resumed && !asked,
              remindAskStep(sdk, granted, resumed, asked)
            )
          }
        }
      }
    }
  }

  @Test
  fun aThrowingPrepareStillAsksAndAThrowingQuestionIsContained() {
    askRemindPermission(34, { false }, { true }, RemindPrefsFlags { file.open() }, { throw IllegalStateException("x") },
      { throw IllegalStateException("y") }) { logs.add(it) }
    assertEquals(listOf(REMIND_LOG_ASK, REMIND_LOG_ASK), logs)
    assertEquals(true, file.values[REMIND_KEY_PERMISSION_ASKED])
  }

  @Test
  fun thePageHookCallsTheLivePageOnTheMainThread() {
    val tasks = ArrayList<() -> Unit>()
    val scripts = ArrayList<String>()
    var link: ((String) -> Unit)? = { scripts.add(it) }
    val hook = remindPageHook({ tasks.add(it) }, { link }) { logs.add(it) }
    hook.changed()
    assertTrue(scripts.isEmpty())
    tasks.removeAt(0)()
    assertEquals(listOf("window.__risuTaniumRemindChanged?.()"), scripts)
    link = null
    hook.changed()
    tasks.removeAt(0)()
    assertEquals(1, scripts.size)
    assertTrue(logs.isEmpty())
    link = { throw IllegalStateException("x") }
    hook.changed()
    tasks.removeAt(0)()
    remindPageHook({ throw IllegalStateException("x") }, { link }) { logs.add(it) }.changed()
    assertEquals(listOf(REMIND_LOG_PAGE, REMIND_LOG_PAGE), logs)
  }

  // The activity cannot be compiled here, so its wiring is read from the source.
  @Test
  fun n21TheActivityAsksThroughOneLauncherAndItsOwnFlag() {
    val text = remindSource(ACTIVITY_SOURCE)
    assertEquals(1, text.split("RemindPrefsFlags").size - 1)
    assertEquals(1, text.split("REMIND_PREFS_NAME").size - 1)
    assertEquals(1, text.split("remindPermissionRequest.launch(").size - 1)
    assertEquals(1, text.split("askRemindPermission(").size - 1)
    val ask = text.substringAfter("private fun requestRemindNotificationPermission()").substringBefore("private fun sameId")
    assertTrue(ask.contains("RemindPrefsFlags { getSharedPreferences(REMIND_PREFS_NAME, MODE_PRIVATE) }"))
    assertTrue(ask.contains("Lifecycle.State.RESUMED"))
    assertFalse(ask.contains("KEY_NOTIFICATION_PERMISSION_ASKED"))
    assertEquals(1, ask.split("getSharedPreferences(").size - 1)
    assertFalse(ask.contains("Reply" + "Notifier"))
    val result = text.substringAfter("private val remindPermissionRequest =").substringBefore("\n\n")
    assertTrue(result.contains("RemindAndroid.pageHook.changed()"))
    assertEquals("reminders", REMIND_PREFS_NAME)
  }
}
