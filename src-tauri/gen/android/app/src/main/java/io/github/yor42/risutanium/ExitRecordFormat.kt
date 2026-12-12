package io.github.yor42.risutanium

import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.zip.CRC32

// The exit record's pure codec: line format, caps, dedupe, mark validation and the view text. Nothing
// here touches the file system, the clock or android.*, so every rule is testable on the JVM.
//
// A ring file is the header "RTXR1 <ring>\n" followed by lines "<crc32 8 hex> <payload>\n". The
// payload is space separated key=value pairs. A value is a decimal number, "-" for null, or percent
// escaped UTF-8 (the exit rows' process name and description only). Unknown keys are ignored. A line
// whose CRC differs, whose required key is missing or whose value does not parse is damaged: it is
// counted and skipped, never thrown. A change old readers cannot parse bumps the header to RTXR2;
// later builds keep reading RTXR1.

const val RING_MARKS = "marks"
const val RING_LOSSES = "losses"
const val RING_EXITS = "exits"
const val RING_STALLS = "stalls"
const val MARKS_CAP = 200
const val LOSSES_CAP = 50
const val EXITS_CAP = 20
const val STALLS_CAP = 20
const val EXIT_PROC_CAP = 64
const val EXIT_DESC_CAP = 160

// A file of a known ring name with the right header is read only up to this size; a bigger one is
// not ours and is kept aside whole.
const val RING_FILE_MAX_BYTES = 1 shl 20

// Stall kinds: the codes a stall line stores. Any other code still reads and renders as "kind<k>".
const val STALL_KIND_UNRESPONSIVE = 0
const val STALL_KIND_RESPONSIVE = 1

const val MARK_KIND_START = 0
const val MARK_KIND_STOPPED_UNSTARTED = 8
const val MARK_BUCKET_CAPACITY = 40
const val MARK_BUCKET_REFILL_MS = 250L

// An end mark within this long before a loss reads as "the call had just ended".
const val MARK_JUST_ENDED_MS = 5_000L

private const val MAX_EXACT_HEAP = 9_007_199_254_740_992.0

data class ExitMark(
  val t: Long,
  val e: Long,
  val p: Int,
  val s: Long,
  val c: Int,
  val k: Int,
  val u: Long?,
  val l: Long?,
  val d: Int = 0,
  // The bridge mode of the process that wrote the mark; absent on a line an older build wrote.
  val bm: BridgeMode? = null
)

data class ExitLoss(
  val t: Long,
  val e: Long,
  val p: Int,
  val pid: Int,
  val crash: Boolean,
  val lowMem: Boolean?,
  val action: RendererLossAction?,
  val loop: Boolean?,
  val fg: Boolean?,
  val dur: Boolean,
  val okb: Boolean,
  val av: Long?,
  val tot: Long?,
  val thr: Long?,
  val md: Int
)

// One OS exit report. `seen` is the process ordinal that ingested it; the OS gives 0. `pss` and
// `rss` are the OS's figures in kilobytes; a line written before they existed reads them as null.
data class ExitRow(
  val t: Long,
  val pid: Int,
  val reason: Int,
  val status: Int,
  val importance: Int,
  val proc: String,
  val desc: String,
  val seen: Int = 0,
  val pss: Long? = null,
  val rss: Long? = null
)

// What a loss event carries before the store adds its process ordinal.
data class LossInput(
  val t: Long,
  val e: Long,
  val pid: Int,
  val crash: Boolean,
  val lowMem: Boolean?,
  val action: RendererLossAction?,
  val loop: Boolean?,
  val fg: Boolean?,
  val dur: Boolean,
  val okb: Boolean,
  val av: Long?,
  val tot: Long?,
  val thr: Long?
)

// One renderer-unresponsive episode event: `k` is a stall kind code, `n` the reports the episode
// had raised when it was written (1 at the first report, the episode's total when responsive again).
data class ExitStall(
  val t: Long,
  val e: Long,
  val p: Int,
  val k: Int,
  val n: Int
)

// What a stall event carries before the store adds its process ordinal.
data class StallInput(
  val t: Long,
  val e: Long,
  val k: Int,
  val n: Int
)

class ValidMark(val c: Int, val k: Int, val u: Long?, val l: Long?)

enum class HeaderState { OK, PREFIX, UNKNOWN }

class ParsedSegment<T>(val items: List<T>, val damaged: Int, val torn: Boolean, val lineCount: Int)

// What the view shows about the OS exit list.
sealed class ExitsStatus {
  object NotRead : ExitsStatus()
  object NeedsApi30 : ExitsStatus()
  // `lowMemoryReport` is the OS's own answer to isLowMemoryKillReportSupported(); null when unread.
  class Ok(val lowMemoryReport: Boolean? = null) : ExitsStatus()
  class Unavailable(val cause: String) : ExitsStatus()
}

class ExitRecordSnapshot(
  val p: Int,
  val marks: List<ExitMark>,
  val losses: List<ExitLoss>,
  val exits: List<ExitRow>,
  val damaged: Map<String, Int>,
  val torn: Map<String, Int>,
  val kept: List<String>,
  val disabled: Map<String, String>,
  val stalls: List<ExitStall> = emptyList()
)

// Marks pass through this bucket under the store's lock, one instance per process: a full bucket
// drops the mark and the store counts the drop.
class MarkRateBucket(
  private val capacity: Int = MARK_BUCKET_CAPACITY,
  private val refillMs: Long = MARK_BUCKET_REFILL_MS
) {
  private var tokens = capacity
  private var last = Long.MIN_VALUE

  fun tryTake(nowMs: Long): Boolean {
    if (last == Long.MIN_VALUE || nowMs < last) last = nowMs
    val add = (nowMs - last) / refillMs
    if (add > 0) {
      tokens = minOf(capacity.toLong(), tokens + add).toInt()
      last += add * refillMs
    }
    if (tokens <= 0) return false
    tokens--
    return true
  }
}

private class DamagedLine : RuntimeException(null, null, false, false)

private class Fields(private val map: Map<String, String>) {
  private fun raw(key: String): String = map[key] ?: throw DamagedLine()

  fun long(key: String): Long = raw(key).toLongOrNull() ?: throw DamagedLine()

  fun int(key: String): Int = raw(key).toIntOrNull() ?: throw DamagedLine()

  fun longOrNull(key: String): Long? = raw(key).let { if (it == "-") null else it.toLongOrNull() ?: throw DamagedLine() }

  fun intOrDefault(key: String, default: Int): Int =
    map[key]?.let { it.toIntOrNull() ?: throw DamagedLine() } ?: default

  // An absent key, or a value that is not exactly one of the two codes, reads as null: a mode this build does not know is
  // not damage.
  fun bridgeModeOrNull(key: String): BridgeMode? = when (map[key]) {
    "L" -> BridgeMode.LISTENER
    "G" -> BridgeMode.LEGACY
    else -> null
  }

  fun longOrNullIfAbsent(key: String): Long? =
    map[key]?.let { if (it == "-") null else it.toLongOrNull() ?: throw DamagedLine() }

  fun bool(key: String): Boolean = when (raw(key)) {
    "1" -> true
    "0" -> false
    else -> throw DamagedLine()
  }

  fun boolOrNull(key: String): Boolean? = when (raw(key)) {
    "1" -> true
    "0" -> false
    "-" -> null
    else -> throw DamagedLine()
  }

  fun text(key: String): String = ExitRecordFormat.unescape(raw(key)) ?: throw DamagedLine()
}

object ExitRecordFormat {
  fun header(ring: String): String = "RTXR1 $ring\n"

  fun headerBytes(ring: String): ByteArray = header(ring).toByteArray(StandardCharsets.US_ASCII)

  fun classifyHeader(head: ByteArray, ring: String): HeaderState {
    val expected = headerBytes(ring)
    val common = minOf(head.size, expected.size)
    for (i in 0 until common) if (head[i] != expected[i]) return HeaderState.UNKNOWN
    return if (head.size < expected.size) HeaderState.PREFIX else HeaderState.OK
  }

  fun headerLine(versionName: String, sdkInt: Int, model: String): String =
    "RisuTanium $versionName, Android API $sdkInt, $model"

  // ---- lines ----

  private fun crcHex(bytes: ByteArray): String {
    val crc = CRC32()
    crc.update(bytes, 0, bytes.size)
    return crc.value.toString(16).padStart(8, '0')
  }

  fun encodeLine(payload: String): ByteArray {
    val body = payload.toByteArray(StandardCharsets.UTF_8)
    return (crcHex(body) + " " + payload + "\n").toByteArray(StandardCharsets.UTF_8)
  }

  // The payload of a line whose CRC holds, or null.
  fun decodeLine(line: String): String? {
    if (line.length < 9 || line[8] != ' ') return null
    val payload = line.substring(9)
    return if (crcHex(payload.toByteArray(StandardCharsets.UTF_8)) == line.substring(0, 8)) payload else null
  }

  private fun fields(payload: String): Fields? {
    val map = HashMap<String, String>()
    for (token in payload.split(' ')) {
      val eq = token.indexOf('=')
      if (eq <= 0) return null
      val key = token.substring(0, eq)
      if (!map.containsKey(key)) map[key] = token.substring(eq + 1)
    }
    return Fields(map)
  }

  private fun <T : Any> build(payload: String, make: (Fields) -> T): T? {
    val f = fields(payload) ?: return null
    return try {
      make(f)
    } catch (_: DamagedLine) {
      null
    }
  }

  private fun n(v: Long?): String = v?.toString() ?: "-"

  private fun b(v: Boolean?): String = when (v) {
    null -> "-"
    true -> "1"
    false -> "0"
  }

  fun encodeMark(m: ExitMark): String {
    val base = "t=${m.t} e=${m.e} p=${m.p} s=${m.s} c=${m.c} k=${m.k} u=${n(m.u)} l=${n(m.l)}"
    val withDropped = if (m.d > 0) "$base d=${m.d}" else base
    return when (m.bm) {
      null -> withDropped
      BridgeMode.LISTENER -> "$withDropped bm=L"
      BridgeMode.LEGACY -> "$withDropped bm=G"
    }
  }

  fun parseMark(payload: String): ExitMark? = build(payload) { f ->
    ExitMark(
      t = f.long("t"), e = f.long("e"), p = f.int("p"), s = f.long("s"), c = f.int("c"), k = f.int("k"),
      u = f.longOrNull("u"), l = f.longOrNull("l"), d = f.intOrDefault("d", 0), bm = f.bridgeModeOrNull("bm")
    )
  }

  private fun actionCode(a: RendererLossAction?): String = when (a) {
    null -> "-"
    RendererLossAction.RELAUNCH -> "0"
    RendererLossAction.EXIT -> "1"
  }

  fun encodeLoss(x: ExitLoss): String =
    "t=${x.t} e=${x.e} p=${x.p} pid=${x.pid} crash=${b(x.crash)} lowMem=${b(x.lowMem)} " +
      "action=${actionCode(x.action)} loop=${b(x.loop)} fg=${b(x.fg)} dur=${b(x.dur)} okb=${b(x.okb)} " +
      "av=${n(x.av)} tot=${n(x.tot)} thr=${n(x.thr)} md=${x.md}"

  fun parseLoss(payload: String): ExitLoss? = build(payload) { f ->
    ExitLoss(
      t = f.long("t"), e = f.long("e"), p = f.int("p"), pid = f.int("pid"), crash = f.bool("crash"),
      lowMem = f.boolOrNull("lowMem"),
      action = when (f.longOrNull("action")) {
        null -> null
        0L -> RendererLossAction.RELAUNCH
        1L -> RendererLossAction.EXIT
        else -> throw DamagedLine()
      },
      loop = f.boolOrNull("loop"), fg = f.boolOrNull("fg"), dur = f.bool("dur"), okb = f.bool("okb"),
      av = f.longOrNull("av"), tot = f.longOrNull("tot"), thr = f.longOrNull("thr"), md = f.int("md")
    )
  }

  fun encodeStall(x: ExitStall): String = "t=${x.t} e=${x.e} p=${x.p} k=${x.k} n=${x.n}"

  fun parseStall(payload: String): ExitStall? = build(payload) { f ->
    ExitStall(t = f.long("t"), e = f.long("e"), p = f.int("p"), k = f.int("k"), n = f.int("n"))
  }

  fun encodeExit(x: ExitRow): String =
    "t=${x.t} pid=${x.pid} reason=${x.reason} status=${x.status} imp=${x.importance} " +
      "proc=${escape(x.proc, EXIT_PROC_CAP)} desc=${escape(x.desc, EXIT_DESC_CAP)} seen=${x.seen} pss=${n(x.pss)} rss=${n(x.rss)}"

  fun parseExit(payload: String): ExitRow? = build(payload) { f ->
    ExitRow(
      t = f.long("t"), pid = f.int("pid"), reason = f.int("reason"), status = f.int("status"),
      importance = f.int("imp"), proc = f.text("proc"), desc = f.text("desc"), seen = f.int("seen"),
      pss = f.longOrNullIfAbsent("pss"), rss = f.longOrNullIfAbsent("rss")
    )
  }

  // ---- escaping ----

  private fun unreserved(c: Int): Boolean =
    c in 'a'.code..'z'.code || c in 'A'.code..'Z'.code || c in '0'.code..'9'.code || c == '.'.code || c == '_'.code

  // Percent escapes UTF-8 and stops before the code point that would push the escaped text past
  // `cap`, so a multi-byte character is never split.
  fun escape(value: String, cap: Int): String {
    val out = StringBuilder()
    var i = 0
    while (i < value.length) {
      val cp = value.codePointAt(i)
      val piece = StringBuilder()
      for (byte in String(Character.toChars(cp)).toByteArray(StandardCharsets.UTF_8)) {
        val v = byte.toInt() and 0xFF
        if (unreserved(v)) {
          piece.append(v.toChar())
        } else {
          piece.append('%').append("0123456789ABCDEF"[v shr 4]).append("0123456789ABCDEF"[v and 15])
        }
      }
      if (out.length + piece.length > cap) break
      out.append(piece)
      i += Character.charCount(cp)
    }
    return out.toString()
  }

  // The decoded text, or null for a bad escape.
  fun unescape(value: String): String? {
    val bytes = ByteArrayOutputStream()
    var i = 0
    while (i < value.length) {
      val c = value[i]
      if (c == '%') {
        if (i + 2 >= value.length) return null
        val hi = Character.digit(value[i + 1], 16)
        val lo = Character.digit(value[i + 2], 16)
        if (hi < 0 || lo < 0) return null
        bytes.write(hi * 16 + lo)
        i += 3
      } else {
        if (c.code > 0x7F) return null
        bytes.write(c.code)
        i++
      }
    }
    return String(bytes.toByteArray(), StandardCharsets.UTF_8)
  }

  // ---- segments ----

  // Reads the lines after a verified header. A last line without its newline is torn: skipped and
  // counted, never parsed.
  fun <T : Any> parseSegment(bytes: ByteArray, ring: String, parse: (String) -> T?): ParsedSegment<T> {
    val start = headerBytes(ring).size
    val items = ArrayList<T>()
    var damaged = 0
    var lines = 0
    var from = start
    var i = start
    while (i < bytes.size) {
      if (bytes[i] == '\n'.code.toByte()) {
        val line = String(bytes, from, i - from, StandardCharsets.UTF_8)
        val payload = decodeLine(line)
        val item = if (payload == null) null else parse(payload)
        if (item == null) damaged++ else items.add(item)
        lines++
        from = i + 1
      }
      i++
    }
    val torn = from < bytes.size
    return ParsedSegment(items, damaged, torn, lines + if (torn) 1 else 0)
  }

  // ---- exit rows ----

  // The incoming rows the ring has not seen, ascending by time. A row is new when it is not in the
  // retained (time, pid) set and is not older than the newest retained row: an old row that rotation
  // already dropped must not return.
  fun newExits(incoming: List<ExitRow>, retained: List<ExitRow>): List<ExitRow> {
    val known = HashSet<Pair<Long, Int>>()
    var newest = Long.MIN_VALUE
    for (r in retained) {
      known.add(r.t to r.pid)
      if (r.t > newest) newest = r.t
    }
    return incoming
      .filter { it.t >= newest && !known.contains(it.t to it.pid) }
      .distinctBy { it.t to it.pid }
      .sortedWith(compareBy<ExitRow>({ it.t }, { it.pid }))
  }

  // ---- marks ----

  // Heap sizes outside what a double holds exactly are stored as null. Starts and ends carry a call
  // ordinal of at least 1; only a stopped-unstarted mark has none.
  fun validateMark(call: Int, kind: Int, used: Double, limit: Double): ValidMark? {
    if (kind < 0 || kind > MARK_KIND_STOPPED_UNSTARTED) return null
    if (kind == MARK_KIND_STOPPED_UNSTARTED) {
      if (call != 0) return null
    } else if (call < 1) {
      return null
    }
    return ValidMark(call, kind, heap(used), heap(limit))
  }

  private fun heap(v: Double): Long? =
    if (v.isNaN() || v < 0.0 || v > MAX_EXACT_HEAP) null else v.toLong()

  // ---- view text ----

  private val kindNames = arrayOf(
    "start", "ran", "stopped", "time-cap", "memory-cap", "lua-error", "bad-result", "unavailable",
    "stopped-unstarted"
  )

  private val reasonNames = arrayOf(
    "UNKNOWN", "EXIT_SELF", "SIGNALED", "LOW_MEMORY", "CRASH", "CRASH_NATIVE", "ANR", "INITIALIZATION_FAILURE",
    "PERMISSION_CHANGE", "EXCESSIVE_RESOURCE_USAGE", "USER_REQUESTED", "USER_STOPPED", "DEPENDENCY_DIED", "OTHER",
    "FREEZER", "PACKAGE_STATE_CHANGE", "PACKAGE_UPDATED"
  )

  fun kindName(kind: Int): String = kindNames.getOrNull(kind) ?: "kind$kind"

  fun reasonName(reason: Int): String = reasonNames.getOrNull(reason) ?: "reason$reason"

  private fun yn(v: Boolean?): String = when (v) {
    null -> "-"
    true -> "yes"
    false -> "no"
  }

  private fun heapPercent(m: ExitMark): String {
    val used = m.u
    val limit = m.l
    return if (used == null || limit == null || limit <= 0L) "n/a" else "${used * 100 / limit}%"
  }

  // The newest mark of the loss's own process other than a stopped-unstarted one, ordered by the
  // process's own sequence, never by time.
  fun lastMark(loss: ExitLoss, marks: List<ExitMark>): ExitMark? =
    marks.filter { it.p == loss.p && it.k != MARK_KIND_STOPPED_UNSTARTED }.maxByOrNull { it.s }

  private fun derivedLine(loss: ExitLoss, marks: List<ExitMark>): String {
    val mark = lastMark(loss, marks) ?: return "    last mark: none in this process"
    val age = loss.e - mark.e
    val phase = when {
      mark.k == MARK_KIND_START -> " [call was running]"
      age < MARK_JUST_ENDED_MS -> " [call had just ended]"
      else -> ""
    }
    val unreliable = if (loss.md > 0) " [${loss.md} marks dropped: may be unreliable]" else ""
    return "    last mark: ${kindName(mark.k)} call ${mark.c}, $age ms before the loss, heap ${heapPercent(mark)}, " +
      "dropped ${mark.d}$phase$unreliable"
  }

  fun render(header: String, tz: TimeZone, snap: ExitRecordSnapshot, exits: ExitsStatus): String {
    val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.US)
    fmt.timeZone = tz
    fun time(t: Long) = fmt.format(Date(t))
    val out = StringBuilder(header).append('\n')

    out.append('\n')
    when (exits) {
      is ExitsStatus.NeedsApi30 -> out.append("exit reasons: needs Android 11 (API 30)\n")
      is ExitsStatus.Unavailable -> out.append("exit reasons unavailable: ${exits.cause}\n")
      is ExitsStatus.NotRead -> out.append("exit reasons: not read yet\n")
      is ExitsStatus.Ok -> {
        out.append("exit reasons (${snap.exits.size}):\n")
        for (x in snap.exits.sortedWith(compareBy<ExitRow>({ -it.t }, { -it.pid }))) {
          out.append("  ${time(x.t)} pid=${x.pid} ${reasonName(x.reason)} status=${x.status} importance=${x.importance} ")
            .append("pssKb=${x.pss ?: "-"} rssKb=${x.rss ?: "-"} ")
            .append("proc=${x.proc} desc=${x.desc} seen=p${x.seen}\n")
        }
      }
    }
    val lowMemory = when (exits) {
      is ExitsStatus.NeedsApi30 -> "needs API 30"
      is ExitsStatus.Ok -> if (exits.lowMemoryReport == null) "unknown" else yn(exits.lowMemoryReport)
      else -> "unknown"
    }
    out.append("low-memory kill report supported: $lowMemory\n")

    out.append('\n').append("losses (${snap.losses.size}):\n")
    for (x in snap.losses.sortedByDescending { it.t }) {
      out.append("  ${time(x.t)} p=${x.p} pid=${x.pid} didCrash=${yn(x.crash)} lowMemory=${yn(x.lowMem)} ")
        .append("decision=${x.action?.name ?: "-"} crashLoop=${yn(x.loop)} foreground=${yn(x.fg)} ")
        .append("persisted=${yn(x.dur)} okBefore=${yn(x.okb)} availMem=${x.av ?: "-"} totalMem=${x.tot ?: "-"} ")
        .append("threshold=${x.thr ?: "-"} droppedMarks=${x.md}\n")
        .append(derivedLine(x, snap.marks)).append('\n')
    }

    out.append('\n').append("renderer unresponsive (${snap.stalls.size}):\n")
    for (s in snap.stalls.sortedWith(compareBy<ExitStall>({ -it.p }, { -it.e }))) {
      out.append("  ${time(s.t)} p=${s.p} ")
        .append(
          when (s.k) {
            STALL_KIND_UNRESPONSIVE -> "unresponsive"
            STALL_KIND_RESPONSIVE -> "responsive again, ${s.n} ${if (s.n == 1) "report" else "reports"}"
            else -> "kind${s.k}"
          }
        ).append('\n')
    }

    out.append('\n').append("marks (${snap.marks.size}):\n")
    for (m in snap.marks.sortedWith(compareBy<ExitMark>({ -it.p }, { -it.s }))) {
      out.append("  ${time(m.t)} p=${m.p} s=${m.s} call=${m.c} ${kindName(m.k)} heap=${m.u ?: "-"}/${m.l ?: "-"}")
      if (m.d > 0) out.append(" dropped=${m.d}")
      when (m.bm) {
        BridgeMode.LISTENER -> out.append(" bridge=listener")
        BridgeMode.LEGACY -> out.append(" bridge=legacy")
        null -> {}
      }
      out.append('\n')
    }

    out.append('\n').append("damaged and torn lines:\n")
    for (ring in listOf(RING_MARKS, RING_LOSSES, RING_EXITS, RING_STALLS)) {
      out.append("  $ring damaged=${snap.damaged[ring] ?: 0} torn=${snap.torn[ring] ?: 0}\n")
    }
    out.append("kept files: ").append(if (snap.kept.isEmpty()) "none" else snap.kept.joinToString(", ")).append('\n')
    if (snap.disabled.isEmpty()) {
      out.append("disabled rings: none\n")
    } else {
      for ((ring, reason) in snap.disabled) out.append("$ring disabled: $reason\n")
    }
    return out.toString()
  }
}
