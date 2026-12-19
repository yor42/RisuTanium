package io.github.yor42.risutanium

import java.io.File
import java.nio.file.Files
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeFalse
import org.junit.Test
import org.w3c.dom.Element

const val ANDROID_NS = "http://schemas.android.com/apk/res/android"

fun schedMainDir(): File = File("src/main/java/io/github/yor42/risutanium")

class SchedPlatformTest {
  // B2-T10p: every spec is network ANY, not persisted, extras-free and has no override deadline; the
  // expedited attempt starts at the expedited level only.
  @Test
  fun everyJobSpecHasNoDeadlineNoExtrasNetworkAnyAndIsNotPersisted() {
    for (sdk in listOf(24, 26, 30, 31, 33, 34, 35, 36)) {
      for (expedited in listOf(true, false)) {
        val spec = jobSpecFor(sdk, expedited)
        assertEquals(HostJobIds.SCHED_RUN, spec.id)
        assertTrue(spec.networkAny)
        assertFalse(spec.persisted)
        assertFalse(spec.hasExtras)
        assertNull(spec.overrideDeadlineMs)
        assertEquals(expedited && sdk >= 31, spec.expedited)
      }
    }
  }

  @Test
  fun hostJobIdsAreDistinctAndTheReminderRangeIsReserved() {
    assertEquals(23031, HostJobIds.SCHED_RUN)
    assertTrue(HostJobIds.SCHED_RUN < HostJobIds.RESERVED_FIRST || HostJobIds.SCHED_RUN > HostJobIds.RESERVED_LAST)
    assertEquals(23100, HostJobIds.RESERVED_FIRST)
    assertEquals(23199, HostJobIds.RESERVED_LAST)
  }

  // The alarm intent: explicit component, data URI only, opaque request code, immutable.
  @Test
  fun theAlarmIntentIsExplicitImmutableAndCarriesADataUriOnly() {
    assertEquals(0, SchedAlarmSpec.REQUEST_CODE)
    assertEquals("risutanium-sched:alarm", SchedAlarmSpec.DATA_URI)
    val source = File(schedMainDir(), "SchedPlatform.kt").readText()
    assertTrue(source.contains("PendingIntent.FLAG_IMMUTABLE"))
    assertFalse(source.contains("FLAG_MUTABLE"))
    assertTrue(source.contains("Intent(context, SchedAlarmReceiver::class.java)"))
    assertTrue(source.contains("setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP"))
    assertFalse(source.contains("putExtra"))
    assertFalse(source.contains("setExact"))
  }

  @Test
  fun theProductionFileSystemWritesRenamesAndSyncsTheDirectory() {
    val root = Files.createTempDirectory("sched-platform").toFile()
    try {
      val synced = ArrayList<String>()
      val fs = FileFsOps { synced.add(File(it).name) }
      val base = root.path.replace('\\', '/')
      val store = SchedStore(fs, base)
      assertNull(fs.read("$base/none"))
      assertFalse(fs.exists(store.dir))
      val doc = JsonObj()
      doc["v"] = JsonNum.of(1)
      doc["installId"] = JsonStr("abc")
      assertEquals(WriteResult.OK, store.write(SCHED_INSTALL_FILE, doc))
      assertTrue(File(store.path(SCHED_INSTALL_FILE)).isFile)
      assertFalse(File(store.path(SCHED_INSTALL_FILE + ".tmp")).exists())
      assertEquals(listOf(File(base).name, SCHED_DIR_NAME), synced.toList())
      assertArrayEquals(SchedJson.toBytes(doc), fs.read(store.path(SCHED_INSTALL_FILE)))
    } finally {
      root.deleteRecursively()
    }
  }

  @Test
  fun theProductionRenameReplacesAnExistingFile() {
    assumeFalse(System.getProperty("os.name").startsWith("Windows"))
    val root = Files.createTempDirectory("sched-platform-rename").toFile()
    try {
      val fs = FileFsOps { }
      val base = root.path.replace('\\', '/')
      val store = SchedStore(fs, base)
      val first = JsonObj().also { it["v"] = JsonNum.of(1); it["n"] = JsonNum.of(1) }
      val second = JsonObj().also { it["v"] = JsonNum.of(1); it["n"] = JsonNum.of(2) }
      assertEquals(WriteResult.OK, store.write(SCHED_DUE_FILE, first))
      assertEquals(WriteResult.OK, store.write(SCHED_DUE_FILE, second))
      assertArrayEquals(SchedJson.toBytes(second), fs.read(store.path(SCHED_DUE_FILE)))
    } finally {
      root.deleteRecursively()
    }
  }

  @Test
  fun aFailingDirectorySyncAnswersIoPostWithTheNewFileInPlace() {
    val root = Files.createTempDirectory("sched-platform-post").toFile()
    try {
      var calls = 0
      val fs = FileFsOps { if (++calls > 1) throw java.io.IOException("sync") }
      val base = root.path.replace('\\', '/')
      val store = SchedStore(fs, base)
      val doc = JsonObj().also { it["v"] = JsonNum.of(1) }
      assertEquals(WriteResult.IO_POST, store.write(SCHED_DUE_FILE, doc))
      assertArrayEquals(SchedJson.toBytes(doc), fs.read(store.path(SCHED_DUE_FILE)))
    } finally {
      root.deleteRecursively()
    }
  }

  // B2-T10 (JVM half; the vitest half reads the same source manifest): exports and permissions.
  private fun manifest(): Element {
    val factory = DocumentBuilderFactory.newInstance()
    factory.isNamespaceAware = true
    return factory.newDocumentBuilder().parse(File("src/main/AndroidManifest.xml")).documentElement
  }

  private fun Element.attr(name: String): String? = if (hasAttributeNS(ANDROID_NS, name)) getAttributeNS(ANDROID_NS, name) else null

  private fun Element.children(tag: String): List<Element> {
    val out = ArrayList<Element>()
    val nodes = getElementsByTagName(tag)
    for (i in 0 until nodes.length) out.add(nodes.item(i) as Element)
    return out
  }

  private fun component(tag: String, name: String): Element =
    manifest().children(tag).single { it.attr("name") == name }

  @Test
  fun theManifestExportsExactlyWhatTheSpecSays() {
    val alarm = component("receiver", ".SchedAlarmReceiver")
    assertEquals("false", alarm.attr("exported"))
    assertEquals(0, alarm.children("intent-filter").size)
    val boot = component("receiver", ".BootRearmReceiver")
    assertEquals("true", boot.attr("exported"))
    val actions = boot.children("action").map { it.attr("name")!! }.sorted()
    assertEquals(listOf("android.intent.action.BOOT_COMPLETED", "android.intent.action.MY_PACKAGE_REPLACED"), actions)
    assertEquals(1, boot.children("intent-filter").size)
    val service = component("service", ".SchedJobService")
    assertEquals("false", service.attr("exported"))
    assertEquals("android.permission.BIND_JOB_SERVICE", service.attr("permission"))
    assertEquals(0, service.children("intent-filter").size)
  }

  @Test
  fun thePermissionsAreBootOnlyAndNoActivityHoldsTheSchedComponents() {
    val root = manifest()
    val permissions = root.children("uses-permission").map { it.attr("name") }
    assertTrue(permissions.contains("android.permission.RECEIVE_BOOT_COMPLETED"))
    assertTrue(permissions.none { it!!.contains("EXACT_ALARM") })
    for (activity in root.children("activity")) {
      assertEquals(0, activity.children("receiver").size)
      assertEquals(0, activity.children("service").size)
    }
    val application = root.children("application").single()
    assertNull(application.attr("allowBackup"))
    assertNull(application.attr("dataExtractionRules"))
    assertNull(application.attr("fullBackupContent"))
  }

  @Test
  fun everyComponentTheManifestNamesIsAClassOfTheSource() {
    for (name in listOf("SchedJobService", "SchedAlarmReceiver", "BootRearmReceiver")) {
      assertTrue(File(schedMainDir(), "$name.kt").isFile)
    }
    assertTrue(File(schedMainDir(), "SchedJobService.kt").readText().contains("class SchedJobService : JobService()"))
  }
}
