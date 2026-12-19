package io.github.yor42.risutanium

import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

// The native scheduled-run outbox: one record per send attempt under
// noBackupFilesDir/sched/outbox/native-reply/r/<key>/, in the reply_store v1 shape. Plain Kotlin with no
// android imports.
//
// A record is ticket.json (written and flushed before the request is sent), then body.bin and end.json.
// Each file is written to a synced `risu-write-<16 hex>.tmp` in the record directory and renamed into
// place. A write never creates the record directory, so a write that arrives after the record was
// consumed fails instead of recreating it. Consumed records move to x/ and are removed from there.
//
// Locking (INV-2, INV-2a):
//   - One private mutex guards the live set, which holds the keys of records a send is still writing.
//     It is never the SchedState store lock, and no path takes that lock while holding this mutex.
//   - open inserts the key before the record directory exists and releases the mutex before any
//     write. The writer's own writes run outside the mutex.
//   - list (per record), classify, readRange and consume hold the mutex across the live check, the temp
//     sweep, the classification and the act, and skip a live key. So no reader or consume ever sees or
//     removes a record a writer is still creating.
//
// Reader: mirrors reply_store classify and is at least as strict. Any file other than ticket.json,
// body.bin, end.json or a writer temp name makes the record unreadable (parked.json, part.bin and any
// other file included). An unreadable, newer or unknown record is listed and never consumed, swept or
// overwritten. A transient read failure is an IoFailure, never an unreadable record.

const val OUTBOX_MAX_BLOB_BYTES = 1024 * 1024
const val OUTBOX_BODY_CAP = 32L * 1024 * 1024
const val OUTBOX_RANGE_MAX = 64 * 1024

private const val OUTBOX_TICKET_FILE = "ticket.json"
private const val OUTBOX_BODY_FILE = "body.bin"
private const val OUTBOX_END_FILE = "end.json"
private const val OUTBOX_TICKET_MAX_BYTES = 8 * 1024 * 1024
private const val OUTBOX_END_MAX_BYTES = 64 * 1024

// The fixed codes an end record's `error` may hold; any other text is written as "io".
val OUTBOX_ERROR_CODES: Set<String> = setOf("dns", "connect", "timeout", "tls", "io", "aborted", "protocol", "short")

enum class OutboxState { LIVE, UNREADABLE, TERMINAL, INCOMPLETE, DEAD }

// What the listing says about one record. `problem` is a fixed code and only set when unreadable.
class OutboxListing(
  val key: String,
  val state: OutboxState,
  val createdMs: Long? = null,
  val pageVersion: Long? = null,
  val blob: String? = null,
  val outcome: String? = null,
  val status: Int? = null,
  val bodyBytes: Long? = null,
  val visibility: String? = null,
  val detail: String? = null,
  val error: String? = null,
  val announced: Boolean? = null,
  val problem: String? = null
)

sealed class OutboxOpen {
  class Opened(val record: OutboxRecord) : OutboxOpen()

  // invalid-key, blob-too-large, exists or store.
  class Refused(val code: String) : OutboxOpen()
}

sealed class OutboxLookup {
  // No directory, or an empty one.
  object Absent : OutboxLookup()

  class Found(val listing: OutboxListing) : OutboxLookup()

  object Invalid : OutboxLookup()

  object IoFailure : OutboxLookup()
}

sealed class OutboxRange {
  class Bytes(val bytes: ByteArray, val total: Long) : OutboxRange()

  // invalid-key, live, unreadable, state or io.
  class Refused(val code: String) : OutboxRange()
}

sealed class OutboxConsume {
  class Removed(val flushed: Boolean) : OutboxConsume()

  object Absent : OutboxConsume()

  // invalid-key, live, unreadable or io.
  class Refused(val code: String) : OutboxConsume()
}

enum class BodyResult { OK, CAP, STORE_FAIL }

// What the sender asks the record to write as its end. bodyBytes is never an input: a done end takes it
// from the stored body.
class OutboxEnd(
  val outcome: String,
  val status: Int?,
  val detail: String?,
  val error: String?,
  val visibility: String
)

fun isOutboxKey(key: String): Boolean {
  if (key.length != 36) return false
  for (i in key.indices) {
    val c = key[i]
    val ok = if (i == 8 || i == 13 || i == 18 || i == 23) c == '-' else (c in '0'..'9' || c in 'a'..'f')
    if (!ok) return false
  }
  return true
}

// `risu-write-` plus 16 lowercase hex digits plus `.tmp`.
fun isOutboxTempName(name: String): Boolean {
  if (!name.startsWith("risu-write-") || !name.endsWith(".tmp")) return false
  val hex = name.substring("risu-write-".length, name.length - ".tmp".length)
  return hex.length == 16 && hex.all { it in '0'..'9' || it in 'a'..'f' }
}

fun randomOutboxTempName(): String = "risu-write-" + randomInstallId().substring(0, 16) + ".tmp"

class SchedOutbox(
  private val fs: OutboxFs,
  rootDir: String,
  private val nonce: String,
  private val clock: () -> Long,
  private val tempName: () -> String = ::randomOutboxTempName,
  // Runs under the mutex after a reader's or consume's live check found the key not live.
  private val afterLiveCheck: (String) -> Unit = {}
) {
  private val root: String = rootDir.trimEnd('/')
  private val records: String = "$root/r"
  private val consumed: String = "$root/x"
  private val mutex = ReentrantLock()
  private val live = HashSet<String>()

  companion object {
    fun rootUnder(noBackupDir: String): String =
      noBackupDir.trimEnd('/') + "/" + SCHED_DIR_NAME + "/outbox/native-reply"
  }

  private fun parentOf(path: String): String? {
    val i = path.lastIndexOf('/')
    return if (i <= 0) null else path.substring(0, i)
  }

  private fun quietly(block: () -> Unit) {
    try {
      block()
    } catch (e: Exception) {
      // Best effort only.
    }
  }

  // Writes a file through a synced temp and a rename. The record directory must exist. Returns whether
  // the directory flush after the rename succeeded; the file is in place either way.
  internal fun writeDurable(dir: String, name: String, bytes: ByteArray): Boolean {
    val temp = "$dir/${tempName()}"
    val writer = fs.createWriter(temp)
    try {
      writer.write(bytes, 0, bytes.size)
      writer.sync()
      writer.close()
    } catch (e: IOException) {
      quietly { writer.close() }
      quietly { fs.removeTree(temp) }
      throw e
    }
    try {
      fs.rename(temp, "$dir/$name")
    } catch (e: IOException) {
      quietly { fs.removeTree(temp) }
      throw e
    }
    return try {
      fs.syncDir(dir)
      true
    } catch (e: IOException) {
      false
    }
  }

  internal fun newTempPath(dir: String): String = "$dir/${tempName()}"

  internal fun fsOps(): OutboxFs = fs

  internal fun clockNow(): Long = clock()

  internal fun release(key: String) {
    mutex.withLock { live.remove(key) }
  }

  // Opens the record of an attempt that has not been sent: the ticket is durable when this returns.
  fun open(key: String, blob: String): OutboxOpen {
    if (!isOutboxKey(key)) return OutboxOpen.Refused("invalid-key")
    if (blob.toByteArray(Charsets.UTF_8).size > OUTBOX_MAX_BLOB_BYTES) return OutboxOpen.Refused("blob-too-large")
    val dir = "$records/$key"
    // Step 1, under the mutex: not live, no directory; the key joins the live set before the directory exists.
    val gate: String? = mutex.withLock {
      if (live.contains(key)) return@withLock "exists"
      val present = try {
        fs.exists(dir)
      } catch (e: Exception) {
        return@withLock "store"
      }
      if (present) return@withLock "exists"
      live.add(key)
      null
    }
    if (gate != null) return OutboxOpen.Refused(gate)
    var handedOut = false
    try {
      // Steps 2 to 4, outside the mutex.
      val created = ArrayList<String>()
      var p: String? = records
      while (p != null && !fs.exists(p)) {
        created.add(p)
        p = parentOf(p)
      }
      fs.mkdirs(records)
      for (path in created.asReversed()) {
        val parent = parentOf(path)
        if (parent != null) fs.syncDir(parent)
      }
      fs.mkdirs(dir)
      val ticket = ReplyTicket(
        REPLY_TICKET_FORMAT, REPLY_FORMAT_VERSION, key, clock(), nonce, 1L, blob
      )
      val flushed = writeDurable(dir, OUTBOX_TICKET_FILE, ReplyJson.writeTicket(ticket))
      if (!flushed) throw IOException("flush")
      fs.syncDir(records)
      handedOut = true
      return OutboxOpen.Opened(OutboxRecord(this, key, dir))
    } catch (e: IOException) {
      quietly { fs.removeTree(dir) }
      return OutboxOpen.Refused("store")
    } finally {
      if (!handedOut) release(key)
    }
  }

  private sealed class Classified {
    object Nothing : Classified()

    class Found(val listing: OutboxListing) : Classified()

    object Io : Classified()
  }

  private fun unreadable(key: String, problem: String): Classified =
    Classified.Found(OutboxListing(key, OutboxState.UNREADABLE, problem = problem))

  private fun sweepTemps(dir: String) {
    try {
      val names = fs.listNames(dir) ?: return
      for (name in names) if (isOutboxTempName(name)) quietly { fs.removeTree("$dir/$name") }
    } catch (e: IOException) {
      // The classification that follows reports a directory that cannot be listed.
    }
  }

  // The caller holds the mutex and has found the key not live.
  private fun classifyLocked(key: String, dir: String): Classified {
    val names = try {
      fs.listNames(dir)
    } catch (e: IOException) {
      return Classified.Io
    } ?: return Classified.Nothing
    if (names.isEmpty()) return Classified.Nothing
    if (OUTBOX_TICKET_FILE !in names) return unreadable(key, "no-ticket")
    for (name in names) {
      if (name != OUTBOX_TICKET_FILE && name != OUTBOX_BODY_FILE && name != OUTBOX_END_FILE && !isOutboxTempName(name)) {
        return unreadable(key, "stray-file")
      }
    }
    val ticketBytes = try {
      val size = fs.size("$dir/$OUTBOX_TICKET_FILE")
      if (size != null && size > OUTBOX_TICKET_MAX_BYTES) return unreadable(key, "ticket-unreadable")
      fs.readAll("$dir/$OUTBOX_TICKET_FILE", OUTBOX_TICKET_MAX_BYTES)
    } catch (e: IOException) {
      return Classified.Io
    } ?: return unreadable(key, "ticket-unreadable")
    val ticket = ReplyJson.readTicket(ticketBytes) ?: return unreadable(key, "ticket-unreadable")
    if (ticket.format != REPLY_TICKET_FORMAT || ticket.v != REPLY_FORMAT_VERSION) return unreadable(key, "ticket-version")
    if (ticket.key != key) return unreadable(key, "ticket-key")
    if (OUTBOX_END_FILE in names) {
      val endBytes = try {
        val size = fs.size("$dir/$OUTBOX_END_FILE")
        if (size != null && size > OUTBOX_END_MAX_BYTES) return unreadable(key, "end-unreadable")
        fs.readAll("$dir/$OUTBOX_END_FILE", OUTBOX_END_MAX_BYTES)
      } catch (e: IOException) {
        return Classified.Io
      } ?: return unreadable(key, "end-unreadable")
      val end = ReplyJson.readEnd(endBytes) ?: return unreadable(key, "end-unreadable")
      if (end.format != REPLY_END_FORMAT || end.v != REPLY_FORMAT_VERSION) return unreadable(key, "end-version")
      if (end.outcome == "done") {
        val stored = try {
          fs.size("$dir/$OUTBOX_BODY_FILE")
        } catch (e: IOException) {
          return Classified.Io
        }
        if (stored == null || stored != end.bodyBytes) return unreadable(key, "done-body")
      }
      return Classified.Found(
        OutboxListing(
          key, OutboxState.TERMINAL, ticket.createdMs, ticket.pageVersion, ticket.blob,
          end.outcome, end.status, end.bodyBytes, end.visibility, end.detail, end.error,
          if (end.announced) true else null
        )
      )
    }
    val state = if (ticket.process != nonce) OutboxState.DEAD else OutboxState.INCOMPLETE
    return Classified.Found(OutboxListing(key, state, ticket.createdMs, ticket.pageVersion, ticket.blob))
  }

  private fun liveListing(key: String, dir: String): OutboxListing {
    val ticket = try {
      fs.readAll("$dir/$OUTBOX_TICKET_FILE", OUTBOX_TICKET_MAX_BYTES)?.let { ReplyJson.readTicket(it) }
    } catch (e: IOException) {
      null
    }
    return if (ticket != null && ticket.format == REPLY_TICKET_FORMAT && ticket.v == REPLY_FORMAT_VERSION && ticket.key == key) {
      OutboxListing(key, OutboxState.LIVE, ticket.createdMs, ticket.pageVersion, ticket.blob)
    } else {
      OutboxListing(key, OutboxState.LIVE)
    }
  }

  // Removes what an earlier consume left in x/.
  private fun sweepConsumed() {
    val names = try {
      fs.listNames(consumed)
    } catch (e: IOException) {
      null
    } ?: return
    for (name in names) quietly { fs.removeTree("$consumed/$name") }
  }

  // Every record, sorted by key. Null when the records directory cannot be listed. An absent root lists
  // nothing and creates nothing.
  fun list(): List<OutboxListing>? {
    sweepConsumed()
    val names = try {
      fs.listDirNames(records)
    } catch (e: IOException) {
      return null
    } ?: return emptyList()
    val out = ArrayList<OutboxListing>()
    for (name in names.sorted()) {
      mutex.withLock {
        val dir = "$records/$name"
        if (live.contains(name)) {
          out.add(liveListing(name, dir))
          return@withLock
        }
        afterLiveCheck(name)
        sweepTemps(dir)
        when (val result = classifyLocked(name, dir)) {
          is Classified.Found -> out.add(result.listing)
          is Classified.Nothing -> quietly { fs.removeTree(dir) }
          is Classified.Io -> out.add(OutboxListing(name, OutboxState.UNREADABLE, problem = "io"))
        }
      }
    }
    return out
  }

  // The state of one key: single-key classification under the per-record hold.
  fun classify(key: String): OutboxLookup {
    if (!isOutboxKey(key)) return OutboxLookup.Invalid
    val dir = "$records/$key"
    return try {
      mutex.withLock {
        if (live.contains(key)) return@withLock OutboxLookup.Found(liveListing(key, dir))
        afterLiveCheck(key)
        sweepTemps(dir)
        when (val result = classifyLocked(key, dir)) {
          is Classified.Found -> OutboxLookup.Found(result.listing)
          is Classified.Nothing -> OutboxLookup.Absent
          is Classified.Io -> OutboxLookup.IoFailure
        }
      }
    } catch (e: IOException) {
      OutboxLookup.IoFailure
    }
  }

  // A piece of the body of a V1 record (done, status 200 to 299), at most OUTBOX_RANGE_MAX bytes.
  fun readRange(key: String, offset: Long, len: Int): OutboxRange {
    if (!isOutboxKey(key)) return OutboxRange.Refused("invalid-key")
    val dir = "$records/$key"
    return try {
      mutex.withLock {
        if (live.contains(key)) return@withLock OutboxRange.Refused("live")
        afterLiveCheck(key)
        sweepTemps(dir)
        when (val result = classifyLocked(key, dir)) {
          is Classified.Nothing -> OutboxRange.Refused("state")
          is Classified.Io -> OutboxRange.Refused("io")
          is Classified.Found -> {
            val listing = result.listing
            when {
              listing.state == OutboxState.UNREADABLE -> OutboxRange.Refused("unreadable")
              listing.state != OutboxState.TERMINAL || listing.outcome != "done" -> OutboxRange.Refused("state")
              listing.status == null || listing.status !in 200..299 -> OutboxRange.Refused("state")
              else -> {
                val bytes = fs.readRange("$dir/$OUTBOX_BODY_FILE", offset, minOf(len, OUTBOX_RANGE_MAX))
                OutboxRange.Bytes(bytes, listing.bodyBytes ?: 0L)
              }
            }
          }
        }
      }
    } catch (e: IOException) {
      OutboxRange.Refused("io")
    }
  }

  // Removes a finished, incomplete or dead record: rename to x/<key>-<16hex>, sync r and x, remove, sync x.
  // It refuses a live, unreadable or invalid-key record. The state check and the rename out of r/ share
  // one hold of the mutex; the deletion happens after it is released.
  fun consume(key: String): OutboxConsume {
    if (!isOutboxKey(key)) return OutboxConsume.Refused("invalid-key")
    val dir = "$records/$key"
    val retired = "$consumed/$key-${randomInstallId().substring(0, 16)}"
    try {
      val early: OutboxConsume? = mutex.withLock {
        if (live.contains(key)) return@withLock OutboxConsume.Refused("live")
        afterLiveCheck(key)
        when (val result = classifyLocked(key, dir)) {
          is Classified.Nothing -> {
            quietly { fs.removeTree(dir) }
            return@withLock OutboxConsume.Absent
          }
          is Classified.Io -> return@withLock OutboxConsume.Refused("io")
          is Classified.Found -> {
            if (result.listing.state == OutboxState.UNREADABLE) return@withLock OutboxConsume.Refused("unreadable")
          }
        }
        fs.mkdirs(consumed)
        try {
          fs.rename(dir, retired)
        } catch (e: IOException) {
          return@withLock if (!fs.exists(dir)) OutboxConsume.Absent else OutboxConsume.Refused("io")
        }
        null
      }
      if (early != null) return early
    } catch (e: IOException) {
      return OutboxConsume.Refused("io")
    }
    var flushed = true
    for (path in listOf(records, consumed)) {
      try {
        fs.syncDir(path)
      } catch (e: IOException) {
        flushed = false
      }
    }
    try {
      fs.removeTree(retired)
    } catch (e: IOException) {
      flushed = false
    }
    try {
      fs.syncDir(consumed)
    } catch (e: IOException) {
      flushed = false
    }
    return OutboxConsume.Removed(flushed)
  }
}
// The open record a send writes through. Closing it ends the record's live-set membership; the sender
// closes it in a finally after the end write.
class OutboxRecord internal constructor(
  private val outbox: SchedOutbox,
  val key: String,
  private val dir: String
) : java.io.Closeable {
  private val closed = AtomicBoolean(false)
  private var sink: OutboxBodySink? = null

  // The sink for the response body, created once. A failure to create it is reported by its first write.
  fun openBody(): OutboxBodySink {
    sink?.let { return it }
    return OutboxBodySink(outbox, dir).also { sink = it }
  }

  // Writes end.json. Returns false and writes nothing when the record is closed or a done end has no
  // finalised body. A non-done end first removes the writer temp and any finalised body, so the record
  // keeps the shape of the Rust writer's failed and stopped records. Members the outcome does not carry
  // are forced to null: bodyBytes only for done, status never for stopped, detail only for failed.
  fun writeEnd(end: OutboxEnd): Boolean {
    if (closed.get()) return false
    val current = sink
    val done = end.outcome == "done"
    if (done && (current == null || !current.finalised)) return false
    if (end.outcome !in REPLY_OUTCOMES || end.visibility !in REPLY_VISIBILITIES) return false
    if (!done) current?.discard()
    val file = ReplyEndFile(
      format = REPLY_END_FORMAT,
      v = REPLY_FORMAT_VERSION,
      outcome = end.outcome,
      status = if (end.outcome == "stopped") null else end.status,
      bodyBytes = if (done) current!!.bytes else null,
      visibility = end.visibility,
      detail = if (end.outcome == "failed" && end.detail in REPLY_DETAILS) end.detail else null,
      error = if (done) null else end.error?.let { if (it in OUTBOX_ERROR_CODES) it else "io" },
      endedMs = outbox.clockNow(),
      announced = false
    )
    return try {
      outbox.writeDurable(dir, "end.json", ReplyJson.writeEnd(file))
      true
    } catch (e: IOException) {
      false
    }
  }

  override fun close() {
    if (closed.compareAndSet(false, true)) {
      sink?.discardTemp()
      outbox.release(key)
    }
  }
}

// The body of one response, written to a temp and finalised to body.bin. write returns CAP over
// OUTBOX_BODY_CAP and STORE_FAIL on an IO failure; either ends the sink (the temp is removed and every
// later call answers the same). finish fsyncs, renames to body.bin and syncs the directory; a failure
// there is STORE_FAIL, so the transport reports a stored-body failure before any done end can exist.
class OutboxBodySink internal constructor(private val outbox: SchedOutbox, private val dir: String) {
  private val fs = outbox.fsOps()
  private val temp = outbox.newTempPath(dir)
  private var writer: OutboxWriter? = null
  private var failure: BodyResult? = null

  var bytes: Long = 0L
    private set

  var finalised: Boolean = false
    private set

  init {
    try {
      writer = fs.createWriter(temp)
    } catch (e: IOException) {
      failure = BodyResult.STORE_FAIL
    }
  }

  private fun fail(result: BodyResult): BodyResult {
    failure = result
    discardTemp()
    return result
  }

  fun write(buffer: ByteArray, off: Int, len: Int): BodyResult {
    failure?.let { return it }
    if (finalised) return BodyResult.STORE_FAIL
    if (bytes + len > OUTBOX_BODY_CAP) return fail(BodyResult.CAP)
    return try {
      writer!!.write(buffer, off, len)
      bytes += len
      BodyResult.OK
    } catch (e: IOException) {
      fail(BodyResult.STORE_FAIL)
    }
  }

  fun finish(): BodyResult {
    failure?.let { return it }
    if (finalised) return BodyResult.OK
    val w = writer ?: return fail(BodyResult.STORE_FAIL)
    return try {
      w.sync()
      w.close()
      writer = null
      fs.rename(temp, "$dir/body.bin")
      finalised = true
      try {
        fs.syncDir(dir)
      } catch (e: IOException) {
        // A directory flush that fails after the rename leaves the body in place, as the Rust writer does.
      }
      BodyResult.OK
    } catch (e: IOException) {
      fail(BodyResult.STORE_FAIL)
    }
  }

  // Closes the writer and removes the temp, and the finalised body, if any.
  fun discard() {
    discardTemp()
    if (finalised) {
      try {
        fs.removeTree("$dir/body.bin")
      } catch (e: IOException) {
        // A stray body next to a failed or stopped end is valid; consume removes it.
      }
      finalised = false
    }
  }

  internal fun discardTemp() {
    val w = writer
    writer = null
    if (w != null) {
      try {
        w.close()
      } catch (e: IOException) {
        // The temp is removed next.
      }
    }
    try {
      fs.removeTree(temp)
    } catch (e: IOException) {
      // A leftover temp is swept by the next list or classify.
    }
  }
}
