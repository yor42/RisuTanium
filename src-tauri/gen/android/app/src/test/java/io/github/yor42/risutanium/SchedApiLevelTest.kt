package io.github.yor42.risutanium

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// B2-T37: minSdk 24 and no library desugaring, so main source may not use the JDK 8 date-time classes or
// the JDK 8 Base64. JVM tests cannot see the API level; this guard reads the source.
class SchedApiLevelTest {
  private val banned = listOf("java.time", "java.util.Base64", "LocalDate", "ZonedDateTime", "ZoneId", "java.util.stream")

  private fun schedSources() = schedMainDir().listFiles { file ->
    file.name.endsWith(".kt") &&
      (file.name.startsWith("Sched") || file.name.startsWith("Remind") || file.name == "BootRearmReceiver.kt")
  }!!.toList()

  @Test
  fun theGuardSeesTheSchedSources() {
    val names = schedSources().map { it.name }
    for (name in listOf("SchedJson.kt", "SchedFiles.kt", "SchedDue.kt", "SchedClaims.kt", "SchedState.kt", "SchedRearm.kt",
      "SchedPlatform.kt", "SchedExecutor.kt", "SchedJobService.kt", "SchedAlarmReceiver.kt", "BootRearmReceiver.kt",
      "RemindCore.kt", "RemindStore.kt", "RemindVerdict.kt", "RemindAndroid.kt", "RemindAlarmReceiver.kt", "RemindBridge.kt")) {
      assertTrue("missing $name", names.contains(name))
    }
  }

  @Test
  fun noSchedMainSourceReferencesAnApi26Class() {
    for (file in schedSources()) {
      val text = file.readText()
      for (token in banned) {
        assertFalse("${file.name} uses $token", text.contains(token))
      }
    }
  }

  @Test
  fun theDayKeyIsCalendarBased() {
    val text = schedMainDir().resolve("SchedClaims.kt").readText()
    assertTrue(text.contains("Calendar.getInstance(TimeZone.getDefault())"))
  }
}
