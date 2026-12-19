package io.github.yor42.risutanium

import java.security.MessageDigest
import java.util.Calendar
import java.util.TimeZone
import kotlin.concurrent.withLock

// The native claims store: claims-v1.json, the durable record of which scheduled occurrence a run holds,
// and the rules that grant, gate, settle, mark and sweep it. Plain Kotlin with no android imports.
//
// File shape: {v:1, installId, day:{date, runs, tokens}, claims:{["<id>|<slotKey>|<slotAt>"]: Row}} plus
// any members this build does not know, kept in their order. A Row is {id, slot, slotAt, state, attempt,
// owner:{host, incarnation, instance}, at, startedAt?, recordKey?, reason?, cancel?:{at, cause},
// reported?}. An occurrence is identified by its instant (MC-13604): the map key and the record-key name
// both carry slotAt, and no claim is granted at or below an existing slotAt of the same id.
//
// Every operation takes the one process-wide store lock for its whole length and writes at most once, by
// atomic rename. Nothing is cached: each operation reads its file afresh. An absent file is created only
// by a granted claim. An unreadable, newer or mismatched file is never overwritten here.
//
// Liveness (B3): an android-job claim joins the live set inside the claim's lock hold, only after its
// write fully succeeded, and leaves it inside settle's hold, so a sweep never sees a granted row as
// abandoned. The sweep (B4) resolves in two phases around a resolver call made without the lock.

const val SCHED_HOST_JOB = "android-job"
const val SCHED_HOST_PAGE = "page"
const val SCHED_GRACE_MS = 15L * 60 * 1000
const val SCHED_REPORTED_KEEP_MS = 8L * 24 * 60 * 60 * 1000

// Fixed refusal codes of claim, noteAttempt and settle.
const val SCHED_CODE_CLAIMS_UNREADABLE = "claims-unreadable"
const val SCHED_CODE_SWITCH_OFF = "switch-off"
const val SCHED_CODE_UNARMED = "unarmed"
const val SCHED_CODE_BEFORE_ARM = "before-arm"
const val SCHED_CODE_FUTURE = "future"
const val SCHED_CODE_RESOLVED = "resolved"
const val SCHED_CODE_LATE = "late"
const val SCHED_CODE_DAY_UNREADABLE = "day-unreadable"
const val SCHED_CODE_CAP_RUNS = "cap-runs"
const val SCHED_CODE_CAP_TOKENS = "cap-tokens"
const val SCHED_CODE_NOT_OWNED = "not-owned"
const val SCHED_CODE_CANCELLED = "cancelled"
const val SCHED_CODE_STALE = "stale"
const val SCHED_CODE_BAD_STATE = "bad-state"

const val SCHED_STATE_CLAIMED = "claimed"
const val SCHED_STATE_DONE = "done"
const val SCHED_STATE_FAILED = "failed"
const val SCHED_STATE_SKIPPED = "skipped"
const val SCHED_STATE_MISSED = "missed"

private val SCHED_TERMINAL_STATES = setOf(SCHED_STATE_DONE, SCHED_STATE_FAILED, SCHED_STATE_SKIPPED, SCHED_STATE_MISSED)

// The clock and the device-local day key behind one seam, so tests fix both.
interface SchedClock {
  fun now(): Long

  // The device-local calendar day of an instant as YYYY-MM-DD.
  fun dayKey(at: Long): String
}

// The day key from Calendar and TimeZone, which exist on every supported API level.
fun calendarDayKey(at: Long): String {
  val calendar = Calendar.getInstance(TimeZone.getDefault())
  calendar.timeInMillis = at
  fun pad(value: Int, width: Int): String = value.toString().padStart(width, '0')
  return pad(calendar.get(Calendar.YEAR), 4) + "-" + pad(calendar.get(Calendar.MONTH) + 1, 2) + "-" + pad(calendar.get(Calendar.DAY_OF_MONTH), 2)
}

object SystemSchedClock : SchedClock {
  override fun now(): Long = System.currentTimeMillis()
  override fun dayKey(at: Long): String = calendarDayKey(at)
}

// Three strings. Anything else is never an owner, and two owners are equal only when all three match.
data class SchedOwner(val host: String, val incarnation: String, val instance: String) {
  fun toJson(): JsonObj {
    val o = JsonObj()
    o["host"] = JsonStr(host)
    o["incarnation"] = JsonStr(incarnation)
    o["instance"] = JsonStr(instance)
    return o
  }

  companion object {
    fun read(value: JsonValue?): SchedOwner? {
      val o = value as? JsonObj ?: return null
      val host = o.str("host") ?: return null
      val incarnation = o.str("incarnation") ?: return null
      val instance = o.str("instance") ?: return null
      return SchedOwner(host, incarnation, instance)
    }

    fun equal(a: JsonValue?, b: JsonValue?): Boolean {
      val left = read(a)
      val right = read(b)
      return left != null && right != null && left == right
    }
  }
}

// The per-attempt outbox record key: a lowercase RFC 9562 UUIDv5 over SHA-1 of the namespace bytes and
// the UTF-8 name "<id>\n<slotKey>\n<slotAt>\n<attempt>" (decimal). Not UUID.nameUUIDFromBytes (version 3).
// Namespace derivation (record-key-vectors.json header carries the same command):
//   python -I -c "import uuid;print(uuid.uuid5(uuid.NAMESPACE_URL,'urn:risutanium:sched:record-key:v1'))"
object SchedRecordKey {
  const val NAMESPACE = "bfea0ad8-3343-5ccf-81b4-63097c527e49"

  private val namespaceBytes: ByteArray = run {
    val hex = NAMESPACE.replace("-", "")
    ByteArray(16) { i -> hex.substring(i * 2, i * 2 + 2).toInt(16).toByte() }
  }

  fun of(id: String, slotKey: String, slotAt: Long, attempt: Long): String {
    val name = (id + "\n" + slotKey + "\n" + slotAt + "\n" + attempt).toByteArray(Charsets.UTF_8)
    val digest = MessageDigest.getInstance("SHA-1")
    digest.update(namespaceBytes)
    digest.update(name)
    val h = digest.digest()
    h[6] = ((h[6].toInt() and 0x0f) or 0x50).toByte()
    h[8] = ((h[8].toInt() and 0x3f) or 0x80).toByte()
    val digits = "0123456789abcdef"
    val out = StringBuilder(36)
    for (i in 0 until 16) {
      if (i == 4 || i == 6 || i == 8 || i == 10) out.append('-')
      val v = h[i].toInt() and 0xff
      out.append(digits[v shr 4]).append(digits[v and 0x0f])
    }
    return out.toString()
  }
}

sealed class ClaimResult {
  class Granted(val claimKey: String, val recordKey: String, val attempt: Long) : ClaimResult()
  class Refused(val code: String) : ClaimResult()
}

// The answer of noteAttempt and settle: ok, or a fixed refusal code (or io).
class GateResult(val ok: Boolean, val code: String?) {
  companion object {
    val OK = GateResult(true, null)
    fun refused(code: String): GateResult = GateResult(false, code)
  }
}

enum class RecordVerdict { SUCCESS, OTHER, UNKNOWN }

// An abandoned claimed row as phase 1 of the sweep saw it.
class SweepCandidate(
  val claimKey: String,
  val id: String,
  val slot: String,
  val slotAt: Long,
  val attempt: Long,
  val recordKey: String?,
  val owner: SchedOwner?,
  internal val ownerText: String
)

// Answers what the outbox record of an abandoned claim says. Called without the store lock. No
// production build registers one, so every abandoned claim reads OTHER there.
fun interface RecordVerdictResolver {
  fun verdict(candidate: SweepCandidate): RecordVerdict
}

class SweepResult(val converted: Int, val pruned: Int, val io: Boolean)

class SchedOutcome(
  val claimKey: String,
  val id: String,
  val slot: String,
  val slotAt: Long,
  val state: String,
  val reason: String?,
  val at: Long
)

enum class AckResult { OK, IO }

private enum class ClaimClass { ABANDONED, LIVE, PENDING, FOREIGN }

class SchedClaims(
  private val store: SchedStore,
  // The due store's reader; takes the (reentrant) store lock itself.
  private val due: () -> DueRead,
  private val clock: SchedClock,
  val incarnation: String,
  private val resolver: () -> RecordVerdictResolver? = { null }
) : ClaimMarks {
  private val lock get() = store.lock

  // Guarded by the store lock.
  private val live = HashSet<String>()
  private var pageInstance: String? = null

  fun isLive(claimKey: String): Boolean = lock.withLock { live.contains(claimKey) }

  fun liveKeys(): Set<String> = lock.withLock { HashSet(live) }

  private sealed class Load {
    // No claims file can exist (fresh install) or it is absent and the caller does not create it.
    object NoFile : Load()
    class Fail(val code: String) : Load()
    class Ready(val installId: String, val doc: JsonObj, val rows: JsonObj) : Load()
  }

  private fun load(create: Boolean): Load {
    val installId = when (val state = store.installState()) {
      is InstallState.Lost -> return Load.Fail(SCHED_CODE_INSTALL_LOST)
      is InstallState.Fresh -> return Load.NoFile
      is InstallState.Ready -> state.id
    }
    val doc: JsonObj = when (val file = store.readFile(SCHED_CLAIMS_FILE, installId)) {
      is FileRead.Absent -> {
        if (!create) return Load.NoFile
        val fresh = JsonObj()
        fresh["v"] = JsonNum.of(SCHED_FILE_VERSION)
        fresh["installId"] = JsonStr(installId)
        fresh
      }
      is FileRead.Ok -> file.obj
      else -> return Load.Fail(SCHED_CODE_CLAIMS_UNREADABLE)
    }
    val existing = doc["claims"]
    val rows = when (existing) {
      null -> JsonObj().also { doc["claims"] = it }
      is JsonObj -> existing
      else -> return Load.Fail(SCHED_CODE_CLAIMS_UNREADABLE)
    }
    return Load.Ready(installId, doc, rows)
  }

  private fun classify(owner: SchedOwner?, claimKey: String): ClaimClass {
    if (owner == null || owner.incarnation != incarnation) return ClaimClass.ABANDONED
    if (owner.host == SCHED_HOST_JOB) return if (live.contains(claimKey)) ClaimClass.LIVE else ClaimClass.ABANDONED
    if (owner.host == SCHED_HOST_PAGE) {
      val registered = pageInstance ?: return ClaimClass.PENDING
      return if (owner.instance == registered) ClaimClass.LIVE else ClaimClass.ABANDONED
    }
    return ClaimClass.FOREIGN
  }

  // The day counters as the page reads them (scheduleLedger.ts dayOf): absent, readable, or unreadable.
  private class DayCount(val date: String, val runs: Long, val tokens: Double)

  private sealed class DayRead {
    object Absent : DayRead()
    object Unreadable : DayRead()
    class Ok(val day: DayCount) : DayRead()
  }

  private fun readDay(raw: JsonValue?): DayRead {
    if (raw == null) return DayRead.Absent
    val o = raw as? JsonObj ?: return DayRead.Unreadable
    val date = o.str("date") ?: return DayRead.Unreadable
    if (!isDayDate(date)) return DayRead.Unreadable
    val tokens = o.num("tokens")?.toFiniteDoubleOrNull() ?: return DayRead.Unreadable
    if (tokens < 0) return DayRead.Unreadable
    val runs = o.num("runs")?.toFiniteDoubleOrNull() ?: return DayRead.Unreadable
    if (runs < 0 || runs != Math.floor(runs) || runs > SCHED_MAX_AT.toDouble()) return DayRead.Unreadable
    return DayRead.Ok(DayCount(date, runs.toLong(), tokens))
  }

  private fun isDayDate(text: String): Boolean {
    if (text.length != 10) return false
    for (i in text.indices) {
      val ok = if (i == 4 || i == 7) text[i] == '-' else text[i] in '0'..'9'
      if (!ok) return false
    }
    return true
  }

  private fun rolled(read: DayRead, key: String): DayCount =
    if (read is DayRead.Ok && read.day.date == key) read.day else DayCount(key, 0, 0.0)

  private fun numberOf(value: Double): JsonNum =
    if (value == Math.floor(value) && value < 9.0e15) JsonNum.of(value.toLong()) else JsonNum(value.toString())

  // The stored day member with the counters replaced; members this build does not know stay.
  private fun writeDay(doc: JsonObj, day: DayCount) {
    val target = doc["day"] as? JsonObj ?: JsonObj().also { doc["day"] = it }
    target["date"] = JsonStr(day.date)
    target["runs"] = JsonNum.of(day.runs)
    target["tokens"] = numberOf(day.tokens)
  }

  private fun capsOf(): SchedCaps = (due() as? DueRead.Ready)?.caps ?: SchedCapsReader.of(null)

  private fun used(tokens: Long): Double = if (tokens > 0) tokens.toDouble() else 0.0

  // Grants the occurrence (id, slotKey, slotAt) to `owner`. Checks in order: install, claims readable,
  // due readable, switch, entry present with equal rev and arm hash and the slot listed (unarmed), the
  // slot not before the arm, not in the future, no row of the id at or above slotAt (resolved), within
  // the grace (inclusive), day readable, runs and tokens under the caps. The grant is on disk before
  // this returns; an android-job grant is live from that point on.
  fun claim(owner: SchedOwner, id: String, slotKey: String, slotAt: Long, rev: String, armHash: String, now: Long): ClaimResult =
    lock.withLock {
      val ready = when (val loaded = load(true)) {
        is Load.Fail -> return ClaimResult.Refused(loaded.code)
        is Load.NoFile -> return ClaimResult.Refused(SCHED_CODE_UNARMED)
        is Load.Ready -> loaded
      }
      val dueRead = when (val read = due()) {
        is DueRead.Ready -> read
        is DueRead.Absent -> return ClaimResult.Refused(SCHED_CODE_UNARMED)
        is DueRead.InstallLost -> return ClaimResult.Refused(SCHED_CODE_INSTALL_LOST)
        is DueRead.Unreadable -> return ClaimResult.Refused(SCHED_CODE_DUE_UNREADABLE)
        is DueRead.Newer -> return ClaimResult.Refused(SCHED_CODE_DUE_NEWER)
        is DueRead.Mismatched -> return ClaimResult.Refused(SCHED_CODE_DUE_MISMATCHED)
      }
      if (!dueRead.switchOn) return ClaimResult.Refused(SCHED_CODE_SWITCH_OFF)
      val entry = dueRead.entries[id] ?: return ClaimResult.Refused(SCHED_CODE_UNARMED)
      if (entry.rev != rev || entry.arm.hash != armHash) return ClaimResult.Refused(SCHED_CODE_UNARMED)
      if (entry.slots.none { it.key == slotKey && it.at == slotAt }) return ClaimResult.Refused(SCHED_CODE_UNARMED)
      if (slotAt < entry.arm.at) return ClaimResult.Refused(SCHED_CODE_BEFORE_ARM)
      if (slotAt > now) return ClaimResult.Refused(SCHED_CODE_FUTURE)
      for ((_, value) in ready.rows.members) {
        val row = value as? JsonObj ?: continue
        if (row.str("id") != id) continue
        val at = SchedDue.integerAt(row["slotAt"])
        if (at == null || at >= slotAt) return ClaimResult.Refused(SCHED_CODE_RESOLVED)
      }
      if (now > slotAt + SCHED_GRACE_MS) return ClaimResult.Refused(SCHED_CODE_LATE)
      val dayRead = readDay(ready.doc["day"])
      if (dayRead is DayRead.Unreadable) return ClaimResult.Refused(SCHED_CODE_DAY_UNREADABLE)
      val day = rolled(dayRead, clock.dayKey(now))
      if (day.runs >= dueRead.caps.runsPerDay) return ClaimResult.Refused(SCHED_CODE_CAP_RUNS)
      if (day.tokens >= dueRead.caps.tokensPerDay.toDouble()) return ClaimResult.Refused(SCHED_CODE_CAP_TOKENS)

      val claimKey = claimKeyOf(id, slotKey, slotAt)
      val recordKey = SchedRecordKey.of(id, slotKey, slotAt, 1)
      val row = JsonObj()
      row["id"] = JsonStr(id)
      row["slot"] = JsonStr(slotKey)
      row["slotAt"] = JsonNum.of(slotAt)
      row["state"] = JsonStr(SCHED_STATE_CLAIMED)
      row["attempt"] = JsonNum.of(1)
      row["owner"] = owner.toJson()
      row["at"] = JsonNum.of(now)
      row["startedAt"] = JsonNum.of(now)
      row["recordKey"] = JsonStr(recordKey)
      ready.rows[claimKey] = row
      writeDay(ready.doc, DayCount(day.date, day.runs + 1, day.tokens))
      if (!store.write(SCHED_CLAIMS_FILE, ready.doc).ok) return ClaimResult.Refused(SCHED_CODE_IO)
      if (owner.host == SCHED_HOST_JOB) live.add(claimKey)
      ClaimResult.Granted(claimKey, recordKey, 1)
    }

  // The send gate, called immediately before attempt n's record is opened. In order: install and claims
  // readable; the row exists, is claimed and owned (not-owned); any cancel mark refuses (cancelled) with
  // nothing written; n == 1 is ok only while attempt == 1 and writes nothing; n >= 2 needs attempt + 1
  // (stale); the day must be readable; attempt n-1's tokens join the day, and at the daily token cap only
  // the day is written (cap-tokens); otherwise the day, attempt n and its record key are one write.
  fun noteAttempt(claimKey: String, owner: SchedOwner, n: Long, usedTokens: Long): GateResult = lock.withLock {
    val ready = when (val loaded = load(false)) {
      is Load.Fail -> return GateResult.refused(loaded.code)
      is Load.NoFile -> return GateResult.refused(SCHED_CODE_NOT_OWNED)
      is Load.Ready -> loaded
    }
    val row = ownedRow(ready.rows, claimKey, owner) ?: return GateResult.refused(SCHED_CODE_NOT_OWNED)
    if (row.members.containsKey("cancel")) return GateResult.refused(SCHED_CODE_CANCELLED)
    val attempt = row.num("attempt")?.toLongOrNull() ?: return GateResult.refused(SCHED_CODE_STALE)
    if (n == 1L) return if (attempt == 1L) GateResult.OK else GateResult.refused(SCHED_CODE_STALE)
    if (n < 2 || n != attempt + 1) return GateResult.refused(SCHED_CODE_STALE)
    val id = row.str("id")
    val slot = row.str("slot")
    val slotAt = SchedDue.integerAt(row["slotAt"])
    if (id == null || slot == null || slotAt == null) return GateResult.refused(SCHED_CODE_STALE)

    val dayRead = readDay(ready.doc["day"])
    if (dayRead is DayRead.Unreadable) return GateResult.refused(SCHED_CODE_DAY_UNREADABLE)
    val at = clock.now()
    val base = rolled(dayRead, clock.dayKey(at))
    val day = DayCount(base.date, base.runs, base.tokens + used(usedTokens))
    writeDay(ready.doc, day)
    if (day.tokens >= capsOf().tokensPerDay.toDouble()) {
      return if (store.write(SCHED_CLAIMS_FILE, ready.doc).ok) GateResult.refused(SCHED_CODE_CAP_TOKENS) else GateResult.refused(SCHED_CODE_IO)
    }
    row["attempt"] = JsonNum.of(n)
    row["recordKey"] = JsonStr(SchedRecordKey.of(id, slot, slotAt, n))
    if (!store.write(SCHED_CLAIMS_FILE, ready.doc).ok) return GateResult.refused(SCHED_CODE_IO)
    GateResult.OK
  }

  // Ends a claimed, owned row in a terminal state (no lateness check). The live key leaves the set in this
  // hold whether the row is written, refused or the write fails.
  fun settle(claimKey: String, owner: SchedOwner, state: String, reason: String?, usedTokens: Long): GateResult =
    lock.withLock {
      try {
        if (state !in SCHED_TERMINAL_STATES) return GateResult.refused(SCHED_CODE_BAD_STATE)
        val ready = when (val loaded = load(false)) {
          is Load.Fail -> return GateResult.refused(loaded.code)
          is Load.NoFile -> return GateResult.refused(SCHED_CODE_NOT_OWNED)
          is Load.Ready -> loaded
        }
        val row = ownedRow(ready.rows, claimKey, owner) ?: return GateResult.refused(SCHED_CODE_NOT_OWNED)
        val at = clock.now()
        row["state"] = JsonStr(state)
        if (reason == null) row.members.remove("reason") else row["reason"] = JsonStr(reason)
        row["at"] = JsonNum.of(at)
        row.members.remove("reported")
        val dayRead = readDay(ready.doc["day"])
        if (dayRead !is DayRead.Unreadable) {
          val base = rolled(dayRead, clock.dayKey(at))
          writeDay(ready.doc, DayCount(base.date, base.runs, base.tokens + used(usedTokens)))
        }
        if (!store.write(SCHED_CLAIMS_FILE, ready.doc).ok) GateResult.refused(SCHED_CODE_IO) else GateResult.OK
      } finally {
        live.remove(claimKey)
      }
    }

  // Cancel marks (called by the due store with the lock held): every matching claimed row without a mark
  // gets {at, cause}, in one write. Nothing is written when no row matches or when the file is absent,
  // unreadable, newer or mismatched.
  override fun mark(request: ClaimMarkRequest, now: Long): MarkResult = lock.withLock {
    val ready = load(false) as? Load.Ready ?: return MarkResult.OK
    var changed = false
    for ((_, value) in ready.rows.members) {
      val row = value as? JsonObj ?: continue
      if (row.str("state") != SCHED_STATE_CLAIMED || row.members.containsKey("cancel")) continue
      val id = row.str("id")
      val cause = (if (id != null) request.byId[id] else null) ?: request.all ?: continue
      val mark = JsonObj()
      mark["at"] = JsonNum.of(now)
      mark["cause"] = JsonStr(cause)
      row["cancel"] = mark
      changed = true
    }
    if (!changed) return MarkResult.OK
    if (store.write(SCHED_CLAIMS_FILE, ready.doc).ok) MarkResult.OK else MarkResult.IO
  }

  // Two-phase sweep. Phase 1 (lock) snapshots abandoned claimed rows. Phase 2 (no lock) asks the
  // registered resolver, or reads OTHER when none is registered. Phase 3 (lock) converts only rows that
  // are still claimed, still abandoned and equal on attempt, record key and owner: SUCCESS becomes done
  // (recovered), OTHER failed (interrupted), UNKNOWN stays. It also drops terminal rows reported more
  // than SCHED_REPORTED_KEEP_MS ago. One write at most, none when nothing changed. Callers never hold the
  // store lock.
  fun sweep(now: Long): SweepResult {
    val candidates = lock.withLock {
      val ready = load(false) as? Load.Ready ?: return@withLock emptyList<SweepCandidate>()
      candidatesOf(ready.rows)
    }
    val registered = resolver()
    val verdicts = HashMap<String, RecordVerdict>()
    for (candidate in candidates) {
      verdicts[candidate.claimKey] = if (registered == null) {
        RecordVerdict.OTHER
      } else {
        try {
          registered.verdict(candidate)
        } catch (e: Exception) {
          RecordVerdict.UNKNOWN
        }
      }
    }
    return lock.withLock {
      val ready = load(false) as? Load.Ready ?: return SweepResult(0, 0, false)
      var converted = 0
      for (candidate in candidates) {
        val row = ready.rows[candidate.claimKey] as? JsonObj ?: continue
        if (row.str("state") != SCHED_STATE_CLAIMED) continue
        if (classify(SchedOwner.read(row["owner"]), candidate.claimKey) != ClaimClass.ABANDONED) continue
        if (attemptOf(row) != candidate.attempt || row.str("recordKey") != candidate.recordKey) continue
        if (SchedJson.stringify(row["owner"] ?: JsonNull) != candidate.ownerText) continue
        when (verdicts[candidate.claimKey]) {
          RecordVerdict.SUCCESS -> {
            row["state"] = JsonStr(SCHED_STATE_DONE)
            row["reason"] = JsonStr("recovered")
          }
          RecordVerdict.OTHER -> {
            row["state"] = JsonStr(SCHED_STATE_FAILED)
            row["reason"] = JsonStr("interrupted")
          }
          else -> continue
        }
        row["at"] = JsonNum.of(now)
        row.members.remove("reported")
        converted++
      }
      val pruned = pruneRows(ready.rows, now)
      if (converted == 0 && pruned == 0) return SweepResult(0, 0, false)
      SweepResult(converted, pruned, !store.write(SCHED_CLAIMS_FILE, ready.doc).ok)
    }
  }

  // Drops terminal rows reported more than SCHED_REPORTED_KEEP_MS ago; unknown states and unreported
  // rows stay.
  fun prune(now: Long): SweepResult = lock.withLock {
    val ready = load(false) as? Load.Ready ?: return SweepResult(0, 0, false)
    val pruned = pruneRows(ready.rows, now)
    if (pruned == 0) return SweepResult(0, 0, false)
    SweepResult(0, pruned, !store.write(SCHED_CLAIMS_FILE, ready.doc).ok)
  }

  // Terminal rows the page has not been told about yet, in file order.
  fun listOutcomes(): List<SchedOutcome> = lock.withLock {
    val ready = load(false) as? Load.Ready ?: return emptyList()
    val out = ArrayList<SchedOutcome>()
    for ((key, value) in ready.rows.members) {
      val row = value as? JsonObj ?: continue
      val state = row.str("state") ?: continue
      if (state !in SCHED_TERMINAL_STATES) continue
      if ((row["reported"] as? JsonBool)?.value == true) continue
      val id = row.str("id") ?: continue
      val slot = row.str("slot") ?: continue
      val slotAt = SchedDue.integerAt(row["slotAt"]) ?: continue
      val at = row.num("at")?.toLongOrNull() ?: continue
      out.add(SchedOutcome(key, id, slot, slotAt, state, row.str("reason"), at))
    }
    out
  }

  // Marks the named terminal rows reported (report-once). A post-rename failure may leave the marks
  // visible, or after a crash report again.
  fun ackOutcomes(claimKeys: Collection<String>): AckResult = lock.withLock {
    val ready = load(false) as? Load.Ready ?: return AckResult.OK
    var changed = false
    for (key in claimKeys) {
      val row = ready.rows[key] as? JsonObj ?: continue
      val state = row.str("state") ?: continue
      if (state !in SCHED_TERMINAL_STATES) continue
      if ((row["reported"] as? JsonBool)?.value == true) continue
      row["reported"] = JsonBool(true)
      changed = true
    }
    if (!changed) return AckResult.OK
    if (store.write(SCHED_CLAIMS_FILE, ready.doc).ok) AckResult.OK else AckResult.IO
  }

  // Registers the current page instance, then sweeps: page-owned claims of any other instance of this
  // incarnation are abandoned only from here on.
  fun registerPageInstance(instance: String, now: Long): SweepResult {
    lock.withLock { pageInstance = instance }
    return sweep(now)
  }

  private fun ownedRow(rows: JsonObj, claimKey: String, owner: SchedOwner): JsonObj? {
    val row = rows[claimKey] as? JsonObj ?: return null
    if (row.str("state") != SCHED_STATE_CLAIMED) return null
    if (SchedOwner.read(row["owner"]) != owner) return null
    return row
  }

  private fun attemptOf(row: JsonObj): Long = row.num("attempt")?.toLongOrNull() ?: 0L

  private fun candidatesOf(rows: JsonObj): List<SweepCandidate> {
    val out = ArrayList<SweepCandidate>()
    for ((key, value) in rows.members) {
      val row = value as? JsonObj ?: continue
      if (row.str("state") != SCHED_STATE_CLAIMED) continue
      val owner = SchedOwner.read(row["owner"])
      if (classify(owner, key) != ClaimClass.ABANDONED) continue
      out.add(
        SweepCandidate(
          key,
          row.str("id") ?: "",
          row.str("slot") ?: "",
          SchedDue.integerAt(row["slotAt"]) ?: 0L,
          attemptOf(row),
          row.str("recordKey"),
          owner,
          SchedJson.stringify(row["owner"] ?: JsonNull)
        )
      )
    }
    return out
  }

  private fun pruneRows(rows: JsonObj, now: Long): Int {
    val drop = ArrayList<String>()
    for ((key, value) in rows.members) {
      val row = value as? JsonObj ?: continue
      val state = row.str("state") ?: continue
      if (state !in SCHED_TERMINAL_STATES) continue
      if ((row["reported"] as? JsonBool)?.value != true) continue
      val at = row.num("at")?.toLongOrNull() ?: continue
      if (now - at > SCHED_REPORTED_KEEP_MS) drop.add(key)
    }
    for (key in drop) rows.members.remove(key)
    return drop.size
  }

  companion object {
    // The map key of one occurrence: "<id>|<slotKey>|<slotAt>" with slotAt in plain decimal. Injective
    // because an id never holds '|' and a slot key never does.
    fun claimKeyOf(id: String, slotKey: String, slotAt: Long): String = "$id|$slotKey|$slotAt"
  }
}
