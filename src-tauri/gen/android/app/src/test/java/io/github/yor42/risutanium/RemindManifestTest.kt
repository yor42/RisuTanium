package io.github.yor42.risutanium

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element

class RemindManifestTest {
  private fun manifest(): Element {
    val factory = DocumentBuilderFactory.newInstance()
    factory.isNamespaceAware = true
    return factory.newDocumentBuilder().parse(File("src/main/AndroidManifest.xml")).documentElement
  }

  private fun Element.all(tag: String): List<Element> {
    val nodes = getElementsByTagName(tag)
    return (0 until nodes.length).map { nodes.item(it) as Element }
  }

  private fun Element.attr(name: String): String? = if (hasAttributeNS(ANDROID_NS, name)) getAttributeNS(ANDROID_NS, name) else null

  @Test
  fun n19ThePermissionsAreTheBaseList() {
    val names = listOf(
      "INTERNET", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_DATA_SYNC", "WAKE_LOCK", "POST_NOTIFICATIONS", "VIBRATE",
      "REQUEST_INSTALL_PACKAGES", "ACCESS_NETWORK_STATE", "RECEIVE_BOOT_COMPLETED"
    ).map { "android.permission.$it" }
    assertEquals(names, manifest().all("uses-permission").map { it.attr("name") })
    assertTrue(manifest().all("uses-permission-sdk-23").isEmpty())
    assertTrue(manifest().all("permission").isEmpty())
  }

  @Test
  fun n19TheReminderReceiverIsNotExportedAndHasNoFilter() {
    val receiver = manifest().all("receiver").single { it.attr("name") == ".RemindAlarmReceiver" }
    assertEquals("false", receiver.attr("exported"))
    assertTrue(receiver.all("intent-filter").isEmpty())
    assertTrue(File(schedMainDir(), "RemindAlarmReceiver.kt").readText().contains("class RemindAlarmReceiver : BroadcastReceiver()"))
    assertEquals(3, manifest().all("receiver").size)
  }

  @Test
  fun n19NoComponentRunsInAnotherProcess() {
    val root = manifest()
    for (tag in listOf("application", "activity", "activity-alias", "service", "receiver", "provider")) {
      for (component in root.all(tag)) assertFalse(tag, component.hasAttributeNS(ANDROID_NS, "process"))
    }
  }

  @Test
  fun theOneLauncherActivityIsTheOneThatReadsATap() {
    val launchers = manifest().all("activity").filter { activity ->
      activity.all("category").any { it.attr("name") == "android.intent.category.LAUNCHER" }
    }
    assertEquals(listOf("." + ACTIVITY_SOURCE.removeSuffix(".kt")), launchers.map { it.attr("name") })
    assertTrue(remindSource(ACTIVITY_SOURCE).contains("launchTapFromIntent("))
  }
}
