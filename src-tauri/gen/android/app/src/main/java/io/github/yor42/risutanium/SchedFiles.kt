package io.github.yor42.risutanium

import java.security.SecureRandom
import java.util.concurrent.locks.ReentrantLock

// The file layer of the native scheduled-run store under noBackupFilesDir/sched. Plain Kotlin with no
// android imports: every filesystem effect goes through FsOps, so the JVM tests run it over a temp
// directory and inject faults between the steps of a write.
//
// A write is: temp file (truncate, write, fsync), rename over the target, fsync of the directory.
//   - A failure before the rename answers IO_PRE: the target is byte-identical, a leftover temp file is
//     truncated by the next write and nothing is deleted.
//   - A directory-fsync failure after the rename answers IO_POST: the target holds the new bytes, current
//     but not known durable (a crash may show either version). The old bytes are never restored, and the
//     directory is never synced before the rename. Every caller tolerates both versions.
// Every read goes to the file afresh; nothing is cached.
//
// Read classes: absent, ok (v == 1 and this install's id), unreadable (not a document, not an object, no
// integer v, or a read error), newer (v is another integer) and mismatched (another or missing installId).
// An unreadable, newer or mismatched file is kept and never overwritten here.

const val SCHED_DIR_NAME = "sched"
const val SCHED_DUE_FILE = "due-v1.json"
const val SCHED_CLAIMS_FILE = "claims-v1.json"
const val SCHED_INSTALL_FILE = "install.json"
const val SCHED_FILE_VERSION = 1L

interface FsOps {
  // The bytes of a file, or null when it does not exist. Throws on a read error.
  fun read(path: String): ByteArray?

  // Truncate, write all bytes and fsync the file. Throws on failure.
  fun writeSynced(path: String, bytes: ByteArray)

  // Replace the target with the source in one step. Throws on failure.
  fun rename(from: String, to: String)

  // fsync a directory. Throws on failure.
  fun syncDir(path: String)

  fun exists(path: String): Boolean

  // Create one directory level; an existing directory is not an error.
  fun mkdir(path: String)
}

sealed class FileRead {
  object Absent : FileRead()
  class Ok(val obj: JsonObj) : FileRead()
  object Unreadable : FileRead()
  object Newer : FileRead()
  object Mismatched : FileRead()
}

enum class WriteResult {
  OK,
  IO_PRE,
  IO_POST;

  val ok: Boolean get() = this == OK
}

sealed class InstallState {
  // No install.json and neither due nor claims exists: the first sync may create it.
  object Fresh : InstallState()
  class Ready(val id: String) : InstallState()

  // install.json is present but unreadable or newer, or it is absent while due-v1.json or claims-v1.json
  // exists. Every sync and claim refuses and nothing is created or overwritten.
  object Lost : InstallState()
}

fun randomInstallId(): String {
  val bytes = ByteArray(16)
  SecureRandom().nextBytes(bytes)
  val digits = "0123456789abcdef"
  val out = StringBuilder(32)
  for (b in bytes) {
    val v = b.toInt() and 0xff
    out.append(digits[v shr 4]).append(digits[v and 0x0f])
  }
  return out.toString()
}

// One process-wide lock guards the files; SchedState supplies the shared instance. Callers hold it for
// the whole of one operation.
class SchedStore(
  private val fs: FsOps,
  private val noBackupDir: String,
  val lock: ReentrantLock = ReentrantLock(),
  dirName: String = SCHED_DIR_NAME
) {
  val dir: String = noBackupDir.trimEnd('/') + "/" + dirName

  fun path(name: String): String = "$dir/$name"

  // A file that cannot be asked about counts as present, so the install rules never create over it.
  fun fileExists(name: String): Boolean = try {
    fs.exists(path(name))
  } catch (e: Exception) {
    true
  }

  // The file as a v1 object. A non-null installId also requires the file to carry that id.
  fun readFile(name: String, installId: String?): FileRead {
    val bytes: ByteArray? = try {
      fs.read(path(name))
    } catch (e: Exception) {
      return FileRead.Unreadable
    }
    if (bytes == null) return FileRead.Absent
    val tree = SchedJson.parse(bytes) as? JsonObj ?: return FileRead.Unreadable
    val version = tree.num("v")?.toLongOrNull() ?: return FileRead.Unreadable
    if (version != SCHED_FILE_VERSION) return FileRead.Newer
    if (installId != null && tree.str("installId") != installId) return FileRead.Mismatched
    return FileRead.Ok(tree)
  }

  fun write(name: String, value: JsonObj): WriteResult {
    val bytes = SchedJson.toBytes(value)
    val target = path(name)
    try {
      // The parent is synced when the directory is created and whenever install.json is created, so a failed
      // parent sync is retried by the next sync instead of leaving the directory entry unproven.
      val creating = !fs.exists(dir)
      if (creating) fs.mkdir(dir)
      if (creating || name == SCHED_INSTALL_FILE) fs.syncDir(noBackupDir)
      val temp = "$target.tmp"
      fs.writeSynced(temp, bytes)
      fs.rename(temp, target)
    } catch (e: Exception) {
      return WriteResult.IO_PRE
    }
    return try {
      fs.syncDir(dir)
      WriteResult.OK
    } catch (e: Exception) {
      WriteResult.IO_POST
    }
  }

  // Only due-v1.json and claims-v1.json count as another sched file; temp leftovers and subdirectories
  // do not.
  fun installState(): InstallState {
    return when (val read = readFile(SCHED_INSTALL_FILE, null)) {
      is FileRead.Absent ->
        if (fileExists(SCHED_DUE_FILE) || fileExists(SCHED_CLAIMS_FILE)) InstallState.Lost else InstallState.Fresh
      is FileRead.Ok -> {
        val id = read.obj.str("installId")
        if (id.isNullOrEmpty()) InstallState.Lost else InstallState.Ready(id)
      }
      else -> InstallState.Lost
    }
  }

  // Create-only: an existing install.json is never replaced. IO_PRE when it already exists.
  fun createInstall(id: String): WriteResult {
    if (fileExists(SCHED_INSTALL_FILE)) return WriteResult.IO_PRE
    val obj = JsonObj()
    obj["v"] = JsonNum.of(SCHED_FILE_VERSION)
    obj["installId"] = JsonStr(id)
    return write(SCHED_INSTALL_FILE, obj)
  }
}
