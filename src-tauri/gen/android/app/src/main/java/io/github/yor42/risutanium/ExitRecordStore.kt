package io.github.yor42.risutanium

import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException

// What the worker calls. The store implements it; a test fake stands in for it.
interface ExitRecordSink {
  fun ingestExits(rows: List<ExitRow>)
  fun appendMark(t: Long, e: Long, call: Int, kind: Int, used: Double, limit: Double, bm: BridgeMode?)
  fun appendLoss(input: LossInput)
  fun appendStall(input: StallInput)
  fun snapshot(): ExitRecordSnapshot
}

private const val KEPT_DIR = "kept"
private const val KEPT_LIMIT = 8

private class Segment<T>(
  val items: MutableList<T> = ArrayList(),
  var damaged: Int = 0,
  var torn: Int = 0,
  var lines: Int = 0
)

private class Ring<T : Any>(
  val name: String,
  val cap: Int,
  dir: File,
  val parse: (String) -> T?,
  val encode: (T) -> String,
  // A ring whose lines are synced once per batch, not per line: a rotation syncs the outgoing
  // segment first, so no written line is left unsynced when its file is renamed to `.prev`.
  val syncOnRotate: Boolean = false
) {
  val segmentLines = cap / 2
  val cur = File(dir, "$name.cur")
  val prev = File(dir, "$name.prev")
  val fresh = File(dir, "$name.new")
  var disabled: String? = null
  var out: FileOutputStream? = null
  var curSeg = Segment<T>()
  var prevSeg = Segment<T>()

  // The current segment ends in a torn line; the first append adds the newline that seals it.
  var sealPending = false

  // Lines written since the last sync, tracked only for a syncOnRotate ring.
  var unsynced = false
}

private enum class ScanKind { ABSENT, PREFIX, UNKNOWN, OK }

private class Scan<T>(val kind: ScanKind, val segment: ParsedSegment<T>? = null)

private enum class FreshKind { ABSENT, DISCARD, KEEP }

// Four capped, append-only rings in `dir`, each a pair of segment files (`.cur` and `.prev`).
// Bytes are only appended: a full segment becomes the previous one and the old previous is deleted.
// A file of a ring's name whose header is unknown is moved to `kept/` and never read, written or
// deleted; files of any other name are never touched. Every write is one unbuffered write call, so
// a killed process loses nothing it returned from. Only this class locks, and only around bounded
// ring I/O. No public method throws IOException: a failing ring is disabled for the rest of the
// process, nothing more is written to it, and a partial line stays a torn tail that the next
// process skips, counts and seals.
class ExitRecordStore(
  private val dir: File,
  private val sync: (File, FileOutputStream) -> Unit = { _, s -> s.fd.sync() },
  private val open: (File, Boolean) -> FileOutputStream = { f, append -> FileOutputStream(f, append) },
  private val now: () -> Long = { System.currentTimeMillis() }
) : ExitRecordSink {
  private val lock = Any()
  private var opened = false
  private var p = 1
  private var seq = 0L
  private var pendingDropped = 0
  private val bucket = MarkRateBucket()
  private val kept = ArrayList<String>()
  private val marks = Ring(RING_MARKS, MARKS_CAP, dir, ExitRecordFormat::parseMark, ExitRecordFormat::encodeMark)
  private val losses = Ring(RING_LOSSES, LOSSES_CAP, dir, ExitRecordFormat::parseLoss, ExitRecordFormat::encodeLoss)
  private val exits = Ring(RING_EXITS, EXITS_CAP, dir, ExitRecordFormat::parseExit, ExitRecordFormat::encodeExit, true)

  // Activated after the other three rings. Its only couplings to them are the all-or-nothing open
  // scan and the shared kept-files limit.
  private val stalls = Ring(RING_STALLS, STALLS_CAP, dir, ExitRecordFormat::parseStall, ExitRecordFormat::encodeStall)

  override fun ingestExits(rows: List<ExitRow>) {
    synchronized(lock) {
      ensureOpen()
      if (exits.disabled != null) return
      val retained = exits.prevSeg.items + exits.curSeg.items
      val fresh = ExitRecordFormat.newExits(rows, retained).map { it.copy(seen = p) }
      var wrote = false
      for (row in fresh) {
        if (exits.disabled != null) return
        if (appendLine(exits, row)) wrote = true
      }
      val stream = exits.out
      if (wrote && exits.disabled == null && stream != null) guard(exits, "sync") {
        sync(exits.cur, stream)
        exits.unsynced = false
      }
    }
  }

  override fun appendMark(t: Long, e: Long, call: Int, kind: Int, used: Double, limit: Double, bm: BridgeMode?) {
    synchronized(lock) {
      ensureOpen()
      val valid = ExitRecordFormat.validateMark(call, kind, used, limit) ?: return
      if (marks.disabled != null) return
      if (!bucket.tryTake(e)) {
        if (pendingDropped < Int.MAX_VALUE) pendingDropped++
        return
      }
      seq++
      val mark = ExitMark(t, e, p, seq, valid.c, valid.k, valid.u, valid.l, pendingDropped, bm)
      if (appendLine(marks, mark)) pendingDropped = 0
    }
  }

  override fun appendLoss(input: LossInput) {
    synchronized(lock) {
      ensureOpen()
      if (losses.disabled != null) return
      val loss = ExitLoss(
        input.t, input.e, p, input.pid, input.crash, input.lowMem, input.action, input.loop, input.fg,
        input.dur, input.okb, input.av, input.tot, input.thr, pendingDropped
      )
      if (!appendLine(losses, loss)) return
      val stream = losses.out
      if (losses.disabled == null && stream != null) guard(losses, "sync") { sync(losses.cur, stream) }
    }
  }

  // Not synced per line, like marks: the append survives a process kill.
  override fun appendStall(input: StallInput) {
    synchronized(lock) {
      ensureOpen()
      if (stalls.disabled != null) return
      appendLine(stalls, ExitStall(input.t, input.e, p, input.k, input.n))
    }
  }

  override fun snapshot(): ExitRecordSnapshot {
    synchronized(lock) {
      ensureOpen()
      val disabled = LinkedHashMap<String, String>()
      for ((name, reason) in listOf(
        marks.name to marks.disabled, losses.name to losses.disabled, exits.name to exits.disabled,
        stalls.name to stalls.disabled
      )) {
        if (reason != null) disabled[name] = reason
      }
      return ExitRecordSnapshot(
        p = p,
        marks = marks.prevSeg.items + marks.curSeg.items,
        losses = losses.prevSeg.items + losses.curSeg.items,
        exits = exits.prevSeg.items + exits.curSeg.items,
        damaged = mapOf(
          RING_MARKS to marks.prevSeg.damaged + marks.curSeg.damaged,
          RING_LOSSES to losses.prevSeg.damaged + losses.curSeg.damaged,
          RING_EXITS to exits.prevSeg.damaged + exits.curSeg.damaged,
          RING_STALLS to stalls.prevSeg.damaged + stalls.curSeg.damaged
        ),
        torn = mapOf(
          RING_MARKS to marks.prevSeg.torn + marks.curSeg.torn,
          RING_LOSSES to losses.prevSeg.torn + losses.curSeg.torn,
          RING_EXITS to exits.prevSeg.torn + exits.curSeg.torn,
          RING_STALLS to stalls.prevSeg.torn + stalls.curSeg.torn
        ),
        kept = kept.toList(),
        disabled = disabled,
        stalls = stalls.prevSeg.items + stalls.curSeg.items
      )
    }
  }

  // Releases the streams; a process never calls it, a test does before it deletes its folder.
  fun close() {
    synchronized(lock) {
      for (stream in listOf(marks.out, losses.out, exits.out, stalls.out)) closeQuietly(stream)
      marks.out = null
      losses.out = null
      exits.out = null
      stalls.out = null
    }
  }

  // ---- open ----

  private fun ensureOpen() {
    if (opened) return
    opened = true
    val scans: Triple<List<Scan<ExitMark>>, List<Scan<ExitLoss>>, List<Scan<ExitRow>>>
    val stallScans: List<Scan<ExitStall>>
    val freshKinds: List<FreshKind>
    try {
      if (!dir.isDirectory && !dir.mkdirs() && !dir.isDirectory) throw IOException("record folder missing")
      // Everything is read before anything is renamed, deleted or created, so a read failure
      // leaves the folder exactly as it was.
      scans = Triple(scanRing(marks), scanRing(losses), scanRing(exits))
      stallScans = scanRing(stalls)
      freshKinds = listOf(freshKind(marks), freshKind(losses), freshKind(exits), freshKind(stalls))
      kept.addAll(listKept())
    } catch (_: IOException) {
      for (ring in listOf(marks.name to marks, losses.name to losses, exits.name to exits, stalls.name to stalls)) {
        ring.second.disabled = "open scan failed (IOException)"
      }
      return
    }
    var maxP = 0
    for (scan in scans.first) scan.segment?.items?.forEach { if (it.p > maxP) maxP = it.p }
    for (scan in scans.second) scan.segment?.items?.forEach { if (it.p > maxP) maxP = it.p }
    for (scan in scans.third) scan.segment?.items?.forEach { if (it.seen > maxP) maxP = it.seen }
    for (scan in stallScans) scan.segment?.items?.forEach { if (it.p > maxP) maxP = it.p }
    p = maxP + 1
    activate(marks, scans.first, freshKinds[0])
    activate(losses, scans.second, freshKinds[1])
    activate(exits, scans.third, freshKinds[2])
    activate(stalls, stallScans, freshKinds[3])
  }

  private fun <T : Any> scanRing(ring: Ring<T>): List<Scan<T>> =
    listOf(scanFile(ring.cur, ring), scanFile(ring.prev, ring))

  private fun <T : Any> scanFile(file: File, ring: Ring<T>): Scan<T> {
    if (!file.exists()) return Scan(ScanKind.ABSENT)
    val header = ExitRecordFormat.headerBytes(ring.name)
    val head = readHead(file, header.size)
    return when (ExitRecordFormat.classifyHeader(head, ring.name)) {
      HeaderState.PREFIX -> Scan(ScanKind.PREFIX)
      HeaderState.UNKNOWN -> Scan(ScanKind.UNKNOWN)
      HeaderState.OK ->
        if (file.length() > RING_FILE_MAX_BYTES) {
          Scan(ScanKind.UNKNOWN)
        } else {
          Scan(ScanKind.OK, ExitRecordFormat.parseSegment(file.readBytes(), ring.name, ring.parse))
        }
    }
  }

  private fun freshKind(ring: Ring<*>): FreshKind {
    if (!ring.fresh.exists()) return FreshKind.ABSENT
    val headerSize = ExitRecordFormat.headerBytes(ring.name).size
    val head = readHead(ring.fresh, headerSize + 1)
    return when (ExitRecordFormat.classifyHeader(head.copyOf(minOf(head.size, headerSize)), ring.name)) {
      HeaderState.PREFIX -> FreshKind.DISCARD
      HeaderState.OK -> if (head.size == headerSize) FreshKind.DISCARD else FreshKind.KEEP
      HeaderState.UNKNOWN -> FreshKind.KEEP
    }
  }

  private fun readHead(file: File, n: Int): ByteArray {
    val buffer = ByteArray(n)
    var got = 0
    FileInputStream(file).use { stream ->
      while (got < n) {
        val r = stream.read(buffer, got, n - got)
        if (r < 0) break
        got += r
      }
    }
    return buffer.copyOf(got)
  }

  private fun listKept(): List<String> {
    val folder = File(dir, KEPT_DIR)
    if (!folder.exists()) return emptyList()
    val names = folder.list() ?: throw IOException("kept folder unreadable")
    return names.sorted()
  }

  // Acts on what the scan found, one ring at a time. A ring that cannot be made safe is disabled and
  // keeps whatever it read.
  private fun <T : Any> activate(ring: Ring<T>, scans: List<Scan<T>>, freshKind: FreshKind) {
    val curScan = scans[0]
    val prevScan = scans[1]
    if (curScan.kind == ScanKind.OK) loadSegment(ring.curSeg, curScan.segment)
    if (prevScan.kind == ScanKind.OK) loadSegment(ring.prevSeg, prevScan.segment)
    ring.sealPending = curScan.segment?.torn == true

    when (freshKind) {
      FreshKind.ABSENT -> Unit
      FreshKind.DISCARD -> if (!deleteFile(ring, ring.fresh)) return
      FreshKind.KEEP -> if (!setAside(ring, ring.fresh)) return
    }
    when (curScan.kind) {
      ScanKind.UNKNOWN -> if (!setAside(ring, ring.cur)) return
      ScanKind.PREFIX -> if (!deleteFile(ring, ring.cur)) return
      else -> Unit
    }
    when (prevScan.kind) {
      ScanKind.UNKNOWN -> if (!setAside(ring, ring.prev)) return
      ScanKind.PREFIX -> if (!deleteFile(ring, ring.prev)) return
      else -> Unit
    }
    if (curScan.kind == ScanKind.OK) {
      ring.out = guard(ring, "open") { open(ring.cur, true) }
    } else {
      createCur(ring)
    }
  }

  private fun <T : Any> loadSegment(into: Segment<T>, parsed: ParsedSegment<T>?) {
    if (parsed == null) return
    into.items.addAll(parsed.items)
    into.damaged = parsed.damaged
    into.torn = if (parsed.torn) 1 else 0
    into.lines = parsed.lineCount
  }

  private fun deleteFile(ring: Ring<*>, file: File): Boolean {
    if (file.delete() || !file.exists()) return true
    ring.disabled = "cleanup failed"
    return false
  }

  // Moves a file of a known ring name with an unknown header into kept/, under a name that does not
  // exist yet, never replacing anything. With the kept slots used up, or when the move fails, the
  // ring is disabled and nothing is deleted.
  private fun setAside(ring: Ring<*>, file: File): Boolean {
    if (kept.size >= KEPT_LIMIT) {
      ring.disabled = "kept files full"
      return false
    }
    val folder = File(dir, KEPT_DIR)
    folder.mkdirs()
    val base = "${file.name}.${now()}"
    for (i in 0..KEPT_LIMIT - 1) {
      val name = if (i == 0) base else "$base-$i"
      val target = File(folder, name)
      if (target.exists()) continue
      if (file.renameTo(target)) {
        kept.add(name)
        return true
      }
      break
    }
    ring.disabled = "set-aside failed"
    return false
  }

  // ---- append ----

  // Runs one file operation; an IOException disables the ring for the process.
  private fun <R : Any> guard(ring: Ring<*>, what: String, block: () -> R): R? =
    try {
      block()
    } catch (_: IOException) {
      ring.disabled = "$what failed (IOException)"
      null
    }

  private fun closeQuietly(stream: FileOutputStream?) {
    try {
      stream?.close()
    } catch (_: IOException) {
    }
  }

  // The header goes into `<ring>.new`, is synced, and only then is the file renamed to `.cur`, so
  // a `.cur` never exists without its header.
  private fun <T : Any> createCur(ring: Ring<T>): Boolean {
    val stream = guard(ring, "open") { open(ring.fresh, false) } ?: return false
    val written = guard(ring, "write") { stream.write(ExitRecordFormat.headerBytes(ring.name)) }
    val synced = written != null && guard(ring, "sync") { sync(ring.fresh, stream) } != null
    closeQuietly(stream)
    if (!synced) return false
    if (!ring.fresh.renameTo(ring.cur)) {
      ring.disabled = "rename failed"
      return false
    }
    ring.out = guard(ring, "open") { open(ring.cur, true) }
    return ring.out != null
  }

  // True when the current segment is now a fresh one. False when a delete or rename returned false:
  // the current file stays, open for appends, and grows until its hard bound. An IOException
  // disables the ring.
  private fun <T : Any> rotate(ring: Ring<T>): Boolean {
    val outgoing = ring.out
    if (ring.syncOnRotate && ring.unsynced && outgoing != null) {
      guard(ring, "sync") {
        sync(ring.cur, outgoing)
        ring.unsynced = false
      }
    }
    closeQuietly(ring.out)
    ring.out = null
    if (ring.disabled != null) return false
    var blocked = false
    if (ring.prev.exists()) {
      if (ring.prev.delete() || !ring.prev.exists()) {
        ring.prevSeg = Segment()
      } else {
        blocked = true
      }
    }
    if (!blocked && !ring.cur.renameTo(ring.prev)) blocked = true
    if (blocked) {
      ring.out = guard(ring, "open") { open(ring.cur, true) }
      return false
    }
    ring.prevSeg = ring.curSeg
    ring.curSeg = Segment()
    ring.sealPending = false
    return createCur(ring)
  }

  // One unbuffered write call per line (a torn tail's sealing newline rides in the same call).
  // Returns whether the line is on its way to the file.
  private fun <T : Any> appendLine(ring: Ring<T>, item: T): Boolean {
    if (ring.disabled != null) return false
    if (ring.curSeg.lines >= ring.segmentLines) {
      val rotated = rotate(ring)
      if (ring.disabled != null) return false
      if (!rotated && ring.curSeg.lines >= 2 * ring.segmentLines) return false
    }
    val stream = ring.out ?: return false
    val payload = ring.encode(item)
    val line = ExitRecordFormat.encodeLine(payload)
    val bytes = if (ring.sealPending) byteArrayOf('\n'.code.toByte()) + line else line
    guard(ring, "write") { stream.write(bytes) } ?: return false
    val seg = ring.curSeg
    if (ring.sealPending) {
      seg.torn = 0
      seg.damaged++
      ring.sealPending = false
    }
    // The mirror holds what the file now reads back, escape caps included.
    seg.items.add(ring.parse(payload) ?: item)
    seg.lines++
    if (ring.syncOnRotate) ring.unsynced = true
    return true
  }
}
