package io.github.yor42.risutanium

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile

// The file layer of the native scheduled-run outbox. Plain Kotlin with no android imports: every
// filesystem effect of SchedOutbox goes through OutboxFs, so the JVM tests run the outbox over a temp
// directory and inject faults or barriers between its steps. Paths use '/'.
//
// A method that fails throws IOException. Absence is an answer (null or false), never an exception.

interface OutboxWriter {
  fun write(bytes: ByteArray, off: Int, len: Int)

  // fsync the file.
  fun sync()

  fun close()
}

interface OutboxFs {
  // Every entry name of a directory, or null when the directory is absent.
  fun listNames(dir: String): List<String>?

  // The names of the subdirectories of a directory, or null when the directory is absent.
  fun listDirNames(dir: String): List<String>?

  // The length of a regular file, or null when the path is absent or not a regular file.
  fun size(path: String): Long?

  // The whole file, or null when absent. IOException when it is longer than maxBytes.
  fun readAll(path: String, maxBytes: Int): ByteArray?

  // At most len bytes from offset; empty at or past the end.
  fun readRange(path: String, offset: Long, len: Int): ByteArray

  // A new file for writing. Never creates a directory; IOException when the file already exists.
  fun createWriter(path: String): OutboxWriter

  // Moves a file or directory to a path that does not exist.
  fun rename(from: String, to: String)

  fun syncDir(path: String)

  // Creates the directory and every missing ancestor; an existing directory is not an error.
  fun mkdirs(path: String)

  // Removes a file, or a directory with everything in it. An absent path is not an error.
  fun removeTree(path: String)

  fun exists(path: String): Boolean
}

// The production OutboxFs over java.io (API 24); the directory fsync is supplied (AndroidDirSync on a device).
class FileOutboxFs(private val dirSync: (String) -> Unit) : OutboxFs {
  override fun listNames(dir: String): List<String>? {
    val file = File(dir)
    if (!file.exists()) return null
    val names = file.list() ?: throw IOException("list")
    return names.toList()
  }

  override fun listDirNames(dir: String): List<String>? {
    val file = File(dir)
    if (!file.exists()) return null
    val entries = file.listFiles() ?: throw IOException("list")
    return entries.filter { it.isDirectory }.map { it.name }
  }

  override fun size(path: String): Long? {
    val file = File(path)
    return if (file.isFile) file.length() else null
  }

  override fun readAll(path: String, maxBytes: Int): ByteArray? {
    val file = File(path)
    if (!file.exists()) return null
    if (file.length() > maxBytes) throw IOException("too large")
    return file.readBytes()
  }

  override fun readRange(path: String, offset: Long, len: Int): ByteArray {
    RandomAccessFile(path, "r").use { raf ->
      val total = raf.length()
      if (offset >= total || len <= 0) return ByteArray(0)
      val take = minOf(len.toLong(), total - offset).toInt()
      val out = ByteArray(take)
      raf.seek(offset)
      raf.readFully(out)
      return out
    }
  }

  override fun createWriter(path: String): OutboxWriter {
    val file = File(path)
    if (!file.createNewFile()) throw IOException("exists")
    val stream = FileOutputStream(file)
    return object : OutboxWriter {
      override fun write(bytes: ByteArray, off: Int, len: Int) = stream.write(bytes, off, len)

      override fun sync() = stream.fd.sync()

      override fun close() = stream.close()
    }
  }

  override fun rename(from: String, to: String) {
    if (File(to).exists()) throw IOException("rename target exists")
    if (!File(from).renameTo(File(to))) throw IOException("rename")
  }

  override fun syncDir(path: String) = dirSync(path)

  override fun mkdirs(path: String) {
    val file = File(path)
    if (!file.isDirectory && !file.mkdirs() && !file.isDirectory) throw IOException("mkdirs")
  }

  // Tolerates a concurrent removal of any entry, and never follows a symbolic link into its target.
  override fun removeTree(path: String) {
    deleteTree(File(path))
  }

  private fun isRealDirectory(file: File): Boolean {
    if (!file.isDirectory) return false
    val parent = file.absoluteFile.parentFile ?: return true
    return try {
      File(parent.canonicalFile, file.name).canonicalPath == file.canonicalPath
    } catch (e: IOException) {
      false
    }
  }

  private fun deleteTree(file: File) {
    if (isRealDirectory(file)) file.listFiles()?.forEach { deleteTree(it) }
    if (!file.delete() && file.exists()) throw IOException("remove")
  }

  override fun exists(path: String): Boolean = File(path).exists()
}
