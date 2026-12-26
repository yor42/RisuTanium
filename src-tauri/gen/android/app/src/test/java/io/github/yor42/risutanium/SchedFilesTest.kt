package io.github.yor42.risutanium

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

// A real temp-directory FsOps: the same steps as production (synced temp file, atomic rename, directory
// fsync where the platform allows opening a directory).
class TempFsOps(val root: File) : FsOps {
  override fun read(path: String): ByteArray? {
    val file = File(path)
    return if (file.isFile) file.readBytes() else null
  }

  override fun writeSynced(path: String, bytes: ByteArray) {
    FileOutputStream(path).use { out ->
      out.write(bytes)
      out.fd.sync()
    }
  }

  override fun rename(from: String, to: String) {
    Files.move(File(from).toPath(), File(to).toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
  }

  override fun syncDir(path: String) {
    try {
      FileChannel.open(File(path).toPath(), StandardOpenOption.READ).use { it.force(true) }
    } catch (e: IOException) {
      // Windows cannot open a directory for reading; the order of calls is what the tests assert.
    }
  }

  override fun exists(path: String): Boolean = File(path).exists()

  override fun mkdir(path: String) {
    File(path).mkdir()
  }
}

// Wraps a real FsOps and fails chosen steps; `log` records every call in order.
class FaultFsOps(private val inner: FsOps) : FsOps {
  val log = ArrayList<String>()
  var failWrite: ((String) -> Boolean)? = null
  var partialWrite: ((String) -> Boolean)? = null
  var failRename: ((String) -> Boolean)? = null
  var failSyncDir: ((String) -> Boolean)? = null

  // Asked once per read, so a predicate can fail a single read or every one.
  var failRead: ((String) -> Boolean)? = null

  private fun name(path: String) = path.substringAfterLast('/')

  override fun read(path: String): ByteArray? {
    if (failRead?.invoke(path) == true) throw IOException("read")
    return inner.read(path)
  }

  override fun writeSynced(path: String, bytes: ByteArray) {
    log.add("write:" + name(path))
    if (partialWrite?.invoke(path) == true) {
      inner.writeSynced(path, bytes.copyOf(bytes.size / 2))
      throw IOException("partial write")
    }
    if (failWrite?.invoke(path) == true) throw IOException("write")
    inner.writeSynced(path, bytes)
  }

  override fun rename(from: String, to: String) {
    log.add("rename:" + name(to))
    if (failRename?.invoke(to) == true) throw IOException("rename")
    inner.rename(from, to)
  }

  override fun syncDir(path: String) {
    log.add("syncDir:" + name(path))
    if (failSyncDir?.invoke(path) == true) throw IOException("syncDir")
    inner.syncDir(path)
  }

  override fun exists(path: String): Boolean = inner.exists(path)

  override fun mkdir(path: String) {
    log.add("mkdir:" + name(path))
    inner.mkdir(path)
  }
}

class SchedFilesTest {
  private lateinit var root: File
  private lateinit var fs: FaultFsOps
  private lateinit var store: SchedStore

  @Before
  fun setUp() {
    root = Files.createTempDirectory("sched-files").toFile()
    fs = FaultFsOps(TempFsOps(root))
    store = SchedStore(fs, root.path.replace('\\', '/'))
  }

  @After
  fun tearDown() {
    root.deleteRecursively()
  }

  private fun obj(vararg members: Pair<String, JsonValue>): JsonObj {
    val o = JsonObj()
    for ((k, v) in members) o[k] = v
    return o
  }

  private fun v1(extra: Pair<String, JsonValue>? = null): JsonObj {
    val o = obj("v" to JsonNum.of(1), "installId" to JsonStr("i1"))
    if (extra != null) o[extra.first] = extra.second
    return o
  }

  private fun bytesOf(name: String): ByteArray? = File(store.path(name)).takeIf { it.isFile }?.readBytes()

  private fun plant(name: String, text: String) {
    File(store.dir).mkdirs()
    File(store.path(name)).writeBytes(text.toByteArray(Charsets.UTF_8))
  }

  // B2-T5n (c): the order is temp write, rename, directory sync; the first creation also syncs the parent.
  @Test
  fun successOrderIsWriteRenameSyncDirAndFirstCreationSyncsTheParent() {
    assertTrue(store.write(SCHED_DUE_FILE, v1()).ok)
    assertEquals(listOf("mkdir:sched", "syncDir:" + root.name, "write:due-v1.json.tmp", "rename:due-v1.json", "syncDir:sched"), fs.log)
    fs.log.clear()
    assertTrue(store.write(SCHED_DUE_FILE, v1()).ok)
    assertEquals(listOf("write:due-v1.json.tmp", "rename:due-v1.json", "syncDir:sched"), fs.log)
  }

  // B2-T5n (a)
  @Test
  fun failureBeforeTheRenameKeepsTheTargetByteIdentical() {
    assertTrue(store.write(SCHED_DUE_FILE, v1("n" to JsonNum.of(1))).ok)
    val before = bytesOf(SCHED_DUE_FILE)!!
    for (step in listOf("write", "partial", "rename")) {
      fs.failWrite = null
      fs.partialWrite = null
      fs.failRename = null
      when (step) {
        "write" -> fs.failWrite = { true }
        "partial" -> fs.partialWrite = { true }
        else -> fs.failRename = { true }
      }
      assertEquals(step, WriteResult.IO_PRE, store.write(SCHED_DUE_FILE, v1("n" to JsonNum.of(2))))
      assertArrayEquals(step, before, bytesOf(SCHED_DUE_FILE))
    }
  }

  // B2-T23
  @Test
  fun partialTempLeavesTheTargetIntactAndTheNextWriteSucceedsOverIt() {
    assertTrue(store.write(SCHED_DUE_FILE, v1("n" to JsonNum.of(1))).ok)
    val before = bytesOf(SCHED_DUE_FILE)!!
    fs.partialWrite = { true }
    assertEquals(WriteResult.IO_PRE, store.write(SCHED_DUE_FILE, v1("n" to JsonNum.of(2))))
    assertTrue(File(store.path("due-v1.json.tmp")).isFile)
    assertArrayEquals(before, bytesOf(SCHED_DUE_FILE))
    fs.partialWrite = null
    assertTrue(store.write(SCHED_DUE_FILE, v1("n" to JsonNum.of(3))).ok)
    assertEquals(3L, ((store.readFile(SCHED_DUE_FILE, "i1") as FileRead.Ok).obj.num("n"))!!.toLongOrNull())
  }

  // B2-T5n (b)
  @Test
  fun directorySyncFailureAfterTheRenameLeavesTheNewBytesAndAnswersIoPost() {
    assertTrue(store.write(SCHED_DUE_FILE, v1("n" to JsonNum.of(1))).ok)
    fs.failSyncDir = { it.endsWith("/sched") }
    assertEquals(WriteResult.IO_POST, store.write(SCHED_DUE_FILE, v1("n" to JsonNum.of(2))))
    assertEquals(2L, ((store.readFile(SCHED_DUE_FILE, "i1") as FileRead.Ok).obj.num("n"))!!.toLongOrNull())
    assertFalse(File(store.path("due-v1.json.tmp")).exists())
  }

  @Test
  fun directoryCreationFailureWritesNoFile() {
    fs.failSyncDir = { !it.endsWith("/sched") }
    assertEquals(WriteResult.IO_PRE, store.write(SCHED_DUE_FILE, v1()))
    assertEquals(null, bytesOf(SCHED_DUE_FILE))
    assertFalse(File(store.path("due-v1.json.tmp")).exists())
  }

  // A failed parent sync during the install.json creation is retried by the next creation even though the
  // directory already exists.
  @Test
  fun aFailedParentSyncOfTheInstallCreationIsRetriedOnTheNextCreation() {
    fs.failSyncDir = { !it.endsWith("/sched") }
    assertEquals(WriteResult.IO_PRE, store.createInstall("i1"))
    assertEquals(null, bytesOf(SCHED_INSTALL_FILE))
    assertTrue(File(store.dir).isDirectory)
    fs.failSyncDir = null
    fs.log.clear()
    assertTrue(store.createInstall("i1").ok)
    assertEquals(listOf("syncDir:" + root.name, "write:install.json.tmp", "rename:install.json", "syncDir:sched"), fs.log)
    assertTrue(bytesOf(SCHED_INSTALL_FILE) != null)
  }

  // B2-T5n (c): the directory is never synced before the rename of a write.
  @Test
  fun noDirectorySyncPrecedesTheRename() {
    store.write(SCHED_DUE_FILE, v1())
    fs.log.clear()
    store.write(SCHED_DUE_FILE, v1())
    assertTrue(fs.log.indexOf("syncDir:sched") > fs.log.indexOf("rename:due-v1.json"))
    assertEquals(1, fs.log.count { it.startsWith("syncDir") })
  }

  @Test
  fun readClasses() {
    assertTrue(store.readFile(SCHED_DUE_FILE, "i1") is FileRead.Absent)
    plant(SCHED_DUE_FILE, """{"v":1,"installId":"i1"}""")
    assertTrue(store.readFile(SCHED_DUE_FILE, "i1") is FileRead.Ok)
    plant(SCHED_DUE_FILE, """{"v":1,"installId":"other"}""")
    assertTrue(store.readFile(SCHED_DUE_FILE, "i1") is FileRead.Mismatched)
    plant(SCHED_DUE_FILE, """{"v":1}""")
    assertTrue(store.readFile(SCHED_DUE_FILE, "i1") is FileRead.Mismatched)
    plant(SCHED_DUE_FILE, """{"v":2,"installId":"i1"}""")
    assertTrue(store.readFile(SCHED_DUE_FILE, "i1") is FileRead.Newer)
    plant(SCHED_DUE_FILE, """{"v":0,"installId":"i1"}""")
    assertTrue(store.readFile(SCHED_DUE_FILE, "i1") is FileRead.Newer)
    for (bad in listOf("{", "[]", """{"installId":"i1"}""", """{"v":"1","installId":"i1"}""", """{"v":1.5,"installId":"i1"}""", """{"v":1,"v":1}""")) {
      plant(SCHED_DUE_FILE, bad)
      assertTrue(bad, store.readFile(SCHED_DUE_FILE, "i1") is FileRead.Unreadable)
    }
    // Without an expected id (install.json itself) the id is not compared.
    plant(SCHED_DUE_FILE, """{"v":1,"installId":"other"}""")
    assertTrue(store.readFile(SCHED_DUE_FILE, null) is FileRead.Ok)
  }

  // B2-T21
  @Test
  fun installStateRules() {
    assertTrue(store.installState() is InstallState.Fresh)
    assertTrue(store.createInstall("abc").ok)
    assertEquals("abc", (store.installState() as InstallState.Ready).id)
    // Create-only: an existing install.json is never replaced.
    val before = bytesOf(SCHED_INSTALL_FILE)!!
    assertFalse(store.createInstall("zzz").ok)
    assertArrayEquals(before, bytesOf(SCHED_INSTALL_FILE))
  }

  @Test
  fun installAbsentWithDueOrClaimsIsLostButOtherEntriesDoNotCount() {
    assertTrue(store.write(SCHED_DUE_FILE, v1()).ok)
    assertTrue(store.installState() is InstallState.Lost)
    File(store.path(SCHED_DUE_FILE)).delete()
    assertTrue(store.installState() is InstallState.Fresh)
    // E2: a temp leftover and subdirectories are not another sched file.
    plant("install.json.tmp", "{")
    File(store.path("outbox")).mkdirs()
    File(store.path("kept")).mkdirs()
    assertTrue(store.installState() is InstallState.Fresh)
    plant(SCHED_CLAIMS_FILE, """{"v":1}""")
    assertTrue(store.installState() is InstallState.Lost)
  }

  @Test
  fun installPresentButUnreadableOrNewerIsLost() {
    for (text in listOf("{", """{"v":2,"installId":"a"}""", """{"v":1}""", """{"v":1,"installId":""}""")) {
      plant(SCHED_INSTALL_FILE, text)
      assertTrue(text, store.installState() is InstallState.Lost)
    }
  }

  @Test
  fun randomInstallIdIs32LowercaseHex() {
    val id = randomInstallId()
    assertEquals(32, id.length)
    assertTrue(id.all { it in '0'..'9' || it in 'a'..'f' })
    assertNotNull(id)
    assertFalse(id == randomInstallId())
  }
}
