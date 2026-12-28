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
// by a granted claim or a recorded outcome. An unreadable, newer or mismatched file is never overwritten
// here. claimState and snapshot only read.
//
// Liveness (B3): an android-job claim joins the live set inside the claim's lock hold, only after its
// write fully succeeded, and leaves it inside settle's hold, so a sweep never sees a granted row as
// abandoned. The sweep (B4) resolves in two phases around a resolver call made without the lock.

const val SCHED_HOST_JOB = "android-job"
const val SCHED_HOST_PAGE = "page"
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
const val SCHED_CODE_ABSENT = "absent"
const val SCHED_CODE_CHANGED = "changed"
const val SCHED_CODE_BUSY = "busy"

// The reason of a missed or skipped row the user ran by hand (Run now); the row's state becomes done.
const val SCHED_REASON_BY_YOU = "by-you"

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

// The answer of noteAttempt, settle and recordOutcome: ok, or a fixed refusal code (or io). `cause` is
// set only on a `cancelled` refusal and names the cause of the row's cancel mark.
class GateResult(val ok: Boolean, val code: String?, val cause: String? = null) {
  companion object {
    val OK = GateResult(true, null)
    fun refused(code: String): GateResult = GateResult(false, code)
    fun cancelled(cause: String): GateResult = GateResult(false, SCHED_CODE_CANCELLED, cause)
  }
}

// The answer of resolveByYou: the row is now done by you, it already was, or a fixed refusal code (or io).
sealed class ResolveByYouResult {
  object Resolved : ResolveByYouResult()
  object Already : ResolveByYouResult()
  class Refused(val code: String) : ResolveByYouResult()
}

// What claimState reads for one owner: whether the owner holds the claim now (the row is claimed and
// owned), the row's state when the owner matches, and the cause of its cancel mark. Advisory only.
sealed class ClaimStateRead {
  class Ok(val owned: Boolean, val state: String?, val cancel: String?) : ClaimStateRead()
  class Refused(val code: String) : ClaimStateRead()
}

// One item a snapshot is asked about: an entry id and the arm hash the page believes in.
class SnapshotItem(val id: String, val armHash: String?)

// The newest row of an id as a run entry the page can read (the page's `attempts` is the row's attempt).
class SnapshotEntry(
  val slot: String,
  val slotAt: Long,
  val state: String,
  val reason: String?,
  val at: Long,
  val owner: SchedOwner?,
  val attempts: Long?
)

// `armAt` is set only when the due copy holds the id with exactly the asked hash. `entry` is null when no
// row of the id exists; `opaque` is true when a row (or the claims file) cannot be read as a run entry.
class SnapshotView(val id: String, val armAt: Long?, val entry: SnapshotEntry?, val opaque: Boolean)

sealed class SnapshotRead {
  class Ok(val switchOn: Boolean, val caps: SchedCaps, val views: List<SnapshotView>) : SnapshotRead()
  class Refused(val code: String) : SnapshotRead()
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
  // the late-start limit (inclusive), day readable, runs and tokens under the caps. A null `rev` skips the rev
  // comparison; the arm hash still has to match. The grant is on disk before this returns; an android-job
  // grant is live from that point on.
  fun claim(owner: SchedOwner, id: String, slotKey: String, slotAt: Long, rev: String?, armHash: String, now: Long): ClaimResult =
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
      if ((rev != null && entry.rev != rev) || entry.arm.hash != armHash) return ClaimResult.Refused(SCHED_CODE_UNARMED)
      if (entry.slots.none { it.key == slotKey && it.at == slotAt }) return ClaimResult.Refused(SCHED_CODE_UNARMED)
      if (slotAt < entry.arm.at) return ClaimResult.Refused(SCHED_CODE_BEFORE_ARM)
      if (slotAt > now) return ClaimResult.Refused(SCHED_CODE_FUTURE)
      for ((_, value) in ready.rows.members) {
        val row = value as? JsonObj ?: continue
        if (row.str("id") != id) continue
        val at = SchedDue.integerAt(row["slotAt"])
        if (at == null || at >= slotAt) return ClaimResult.Refused(SCHED_CODE_RESOLVED)
      }
      if (dueRead.caps.tooLate(slotAt, now)) return ClaimResult.Refused(SCHED_CODE_LATE)
      val dayRead = readDay(ready.doc["day"])
      if (dayRead is DayRead.Unreadable) return ClaimResult.Refused(SCHED_CODE_DAY_UNREADABLE)
      val day = rolled(dayRead, clock.dayKey(now))
      if (SchedCapsReader.reached(day.runs.toDouble(), dueRead.caps.runsPerDay)) return ClaimResult.Refused(SCHED_CODE_CAP_RUNS)
      if (SchedCapsReader.reached(day.tokens, dueRead.caps.tokensPerDay)) return ClaimResult.Refused(SCHED_CODE_CAP_TOKENS)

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
    if (row.members.containsKey("cancel")) return GateResult.cancelled(causeOf(row))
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
    if (SchedCapsReader.reached(day.tokens, capsOf().tokensPerDay)) {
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

  // The cause of the cancel mark on this owner's claimed row, or null for no cause. Null also for a file
  // that is absent, unreadable, newer or mismatched, a missing row, a row another owner holds and a row
  // with no mark: a read problem is never a cause, and the gate and the settle decide then. Read afresh
  // under the store lock, like every claims operation.
  fun cancelCause(claimKey: String, owner: SchedOwner): String? = lock.withLock {
    val ready = load(false) as? Load.Ready ?: return null
    val row = ownedRow(ready.rows, claimKey, owner) ?: return null
    if (!row.members.containsKey("cancel")) return null
    causeOf(row)
  }

  // The page owner of this incarnation for `instance`, or null when `instance` is not the registered page
  // instance. The host and the incarnation come from here, never from a caller.
  fun pageOwner(instance: String): SchedOwner? = lock.withLock {
    if (pageInstance == instance) SchedOwner(SCHED_HOST_PAGE, incarnation, instance) else null
  }

  // What the row of `claimKey` says to `owner`: owned only while the row is claimed and the owner matches;
  // the state is shown only for a matching owner; the cancel cause (or `unknown` for a mark without one)
  // only while owned. A file that cannot be read answers its code, an absent one a not-owned read.
  fun claimState(claimKey: String, owner: SchedOwner): ClaimStateRead = lock.withLock {
    val ready = when (val loaded = load(false)) {
      is Load.Fail -> return ClaimStateRead.Refused(loaded.code)
      is Load.NoFile -> return ClaimStateRead.Ok(false, null, null)
      is Load.Ready -> loaded
    }
    val row = ready.rows[claimKey] as? JsonObj
    if (row == null || SchedOwner.read(row["owner"]) != owner) return ClaimStateRead.Ok(false, null, null)
    val state = row.str("state")
    val owned = state == SCHED_STATE_CLAIMED
    ClaimStateRead.Ok(owned, state, if (owned && row.members.containsKey("cancel")) causeOf(row) else null)
  }

  // Records a skipped or missed occurrence with no claim: one owner-stamped terminal row, the day counters
  // untouched, written only while the switch is on. Checks in order: state skipped or missed and a valid
  // id, slot key and instant (bad-state); install and claims readable; due readable; switch on
  // (switch-off, also for an install that does not exist); no row of the id at or above slotAt (resolved);
  // the write (io). The row is on disk before this returns.
  fun recordOutcome(owner: SchedOwner, id: String, slotKey: String, slotAt: Long, state: String, reason: String, now: Long): GateResult =
    lock.withLock {
      if (state != SCHED_STATE_SKIPPED && state != SCHED_STATE_MISSED) return GateResult.refused(SCHED_CODE_BAD_STATE)
      if (!SchedDue.isValidId(id) || !SchedDue.isSlotKey(slotKey) || slotAt < 0 || slotAt > SCHED_MAX_AT) {
        return GateResult.refused(SCHED_CODE_BAD_STATE)
      }
      val ready = when (val loaded = load(true)) {
        is Load.Fail -> return GateResult.refused(loaded.code)
        is Load.NoFile -> return GateResult.refused(SCHED_CODE_SWITCH_OFF)
        is Load.Ready -> loaded
      }
      val dueRead = when (val read = due()) {
        is DueRead.Ready -> read
        is DueRead.Absent -> return GateResult.refused(SCHED_CODE_SWITCH_OFF)
        is DueRead.InstallLost -> return GateResult.refused(SCHED_CODE_INSTALL_LOST)
        is DueRead.Unreadable -> return GateResult.refused(SCHED_CODE_DUE_UNREADABLE)
        is DueRead.Newer -> return GateResult.refused(SCHED_CODE_DUE_NEWER)
        is DueRead.Mismatched -> return GateResult.refused(SCHED_CODE_DUE_MISMATCHED)
      }
      if (!dueRead.switchOn) return GateResult.refused(SCHED_CODE_SWITCH_OFF)
      for ((_, value) in ready.rows.members) {
        val row = value as? JsonObj ?: continue
        if (row.str("id") != id) continue
        val at = SchedDue.integerAt(row["slotAt"])
        if (at == null || at >= slotAt) return GateResult.refused(SCHED_CODE_RESOLVED)
      }
      val row = JsonObj()
      row["id"] = JsonStr(id)
      row["slot"] = JsonStr(slotKey)
      row["slotAt"] = JsonNum.of(slotAt)
      row["state"] = JsonStr(state)
      row["owner"] = owner.toJson()
      row["at"] = JsonNum.of(now)
      row["reason"] = JsonStr(reason)
      ready.rows[claimKeyOf(id, slotKey, slotAt)] = row
      if (!store.write(SCHED_CLAIMS_FILE, ready.doc).ok) GateResult.refused(SCHED_CODE_IO) else GateResult.OK
    }

  // Marks the newest row of `id` done by you (Run now) when it still is the missed or skipped outcome the
  // page saw: same slot key and instant, state and reason as asked (null reason: no reason). Only runNow
  // calls it; the op accepts any valid id. It never turns a claimed row into done (busy: the job's settle
  // needs `claimed`), keeps the row's owner, other members and every other row, and drops `reported` so the
  // page is told once more that the slot is finished. It reads no switch, due store or day and writes no
  // counter. Checks in order: state missed or skipped and a valid id, slot key and instant (bad-state);
  // install and claims readable; a row of the id with an unreadable or greater slotAt (resolved); no row of
  // the occurrence (absent); done by you already (Already, nothing written); claimed (busy); state or reason
  // differs (changed); the write (io). The row is on disk before this returns.
  fun resolveByYou(id: String, slotKey: String, slotAt: Long, state: String, reason: String?, now: Long): ResolveByYouResult =
    lock.withLock {
      if (state != SCHED_STATE_SKIPPED && state != SCHED_STATE_MISSED) return ResolveByYouResult.Refused(SCHED_CODE_BAD_STATE)
      if (!SchedDue.isValidId(id) || !SchedDue.isSlotKey(slotKey) || slotAt < 0 || slotAt > SCHED_MAX_AT) {
        return ResolveByYouResult.Refused(SCHED_CODE_BAD_STATE)
      }
      val ready = when (val loaded = load(false)) {
        is Load.Fail -> return ResolveByYouResult.Refused(loaded.code)
        is Load.NoFile -> return ResolveByYouResult.Refused(SCHED_CODE_ABSENT)
        is Load.Ready -> loaded
      }
      for ((_, value) in ready.rows.members) {
        val other = value as? JsonObj ?: continue
        if (other.str("id") != id) continue
        val at = SchedDue.integerAt(other["slotAt"])
        if (at == null || at > slotAt) return ResolveByYouResult.Refused(SCHED_CODE_RESOLVED)
      }
      val row = ready.rows[claimKeyOf(id, slotKey, slotAt)] as? JsonObj ?: return ResolveByYouResult.Refused(SCHED_CODE_ABSENT)
      val current = row.str("state")
      if (current == SCHED_STATE_DONE && row.str("reason") == SCHED_REASON_BY_YOU) return ResolveByYouResult.Already
      if (current == SCHED_STATE_CLAIMED) return ResolveByYouResult.Refused(SCHED_CODE_BUSY)
      if (current != state || row.str("reason") != reason) return ResolveByYouResult.Refused(SCHED_CODE_CHANGED)
      row["state"] = JsonStr(SCHED_STATE_DONE)
      row["reason"] = JsonStr(SCHED_REASON_BY_YOU)
      row["at"] = JsonNum.of(now)
      row.members.remove("reported")
      if (store.write(SCHED_CLAIMS_FILE, ready.doc).ok) ResolveByYouResult.Resolved else ResolveByYouResult.Refused(SCHED_CODE_IO)
    }

  // Read-only: the switch, the caps and, for each asked id, the arm (its instant, only when the hash
  // matches) and the newest row of that id. Nothing is written or created; only the asked ids are read.
  // An id with a row this build cannot read as a run entry, and every id when the claims file cannot be
  // read, is `opaque`. A due or install problem is refused with its code.
  fun snapshot(items: List<SnapshotItem>): SnapshotRead = lock.withLock {
    val dueRead = when (val read = due()) {
      is DueRead.Ready -> read
      is DueRead.Absent -> null
      is DueRead.InstallLost -> return SnapshotRead.Refused(SCHED_CODE_INSTALL_LOST)
      is DueRead.Unreadable -> return SnapshotRead.Refused(SCHED_CODE_DUE_UNREADABLE)
      is DueRead.Newer -> return SnapshotRead.Refused(SCHED_CODE_DUE_NEWER)
      is DueRead.Mismatched -> return SnapshotRead.Refused(SCHED_CODE_DUE_MISMATCHED)
    }
    var rows: JsonObj? = null
    var unreadable = false
    when (val loaded = load(false)) {
      is Load.Fail -> if (loaded.code == SCHED_CODE_CLAIMS_UNREADABLE) unreadable = true else return SnapshotRead.Refused(loaded.code)
      is Load.NoFile -> Unit
      is Load.Ready -> rows = loaded.rows
    }
    val views = ArrayList<SnapshotView>()
    for (item in items) {
      val dueEntry = dueRead?.entries?.get(item.id)
      val armAt = if (dueEntry != null && item.armHash != null && dueEntry.arm.hash == item.armHash) dueEntry.arm.at else null
      views.add(
        when {
          unreadable -> SnapshotView(item.id, armAt, null, true)
          rows == null -> SnapshotView(item.id, armAt, null, false)
          else -> newestView(rows, item.id, armAt)
        }
      )
    }
    SnapshotRead.Ok(dueRead?.switchOn ?: false, dueRead?.caps ?: SchedCapsReader.of(null), views)
  }

  // Two-phase sweep. Phase 1 (lock) snapshots abandoned claimed rows. Phase 2 (no lock) asks the
  // registered resolver, or reads OTHER when none is registered. Phase 3 (lock) converts only rows that
  // are still claimed, still abandoned and equal on attempt, record key and owner: SUCCESS becomes done
  // (recovered), OTHER failed (interrupted), UNKNOWN stays. It also prunes as `prune` does. One write at most, none when nothing changed. Callers never hold the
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
  // rows stay, and so does the newest row of every id: it is what says that an old slot was dealt with, and
  // without it a slot that ran would count as missed and could run again.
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

  // The cause of a row's cancel mark, `unknown` for a mark without a readable cause.
  private fun causeOf(row: JsonObj): String = (row["cancel"] as? JsonObj)?.str("cause") ?: "unknown"

  // The row of `id` with the greatest slotAt, as a run entry. A row of the id whose slotAt or fields cannot
  // be read makes the view opaque; the page never sees such a row's text.
  private fun newestView(rows: JsonObj, id: String, armAt: Long?): SnapshotView {
    var newest: JsonObj? = null
    var newestAt = Long.MIN_VALUE
    for ((_, value) in rows.members) {
      val row = value as? JsonObj ?: continue
      if (row.str("id") != id) continue
      val at = SchedDue.integerAt(row["slotAt"]) ?: return SnapshotView(id, armAt, null, true)
      if (newest == null || at > newestAt) {
        newest = row
        newestAt = at
      }
    }
    val row = newest ?: return SnapshotView(id, armAt, null, false)
    val slot = row.str("slot")
    val state = row.str("state")
    val at = row.num("at")?.toLongOrNull()
    if (slot == null || state == null || at == null || (state != SCHED_STATE_CLAIMED && state !in SCHED_TERMINAL_STATES)) {
      return SnapshotView(id, armAt, null, true)
    }
    val entry = SnapshotEntry(slot, newestAt, state, row.str("reason"), at, SchedOwner.read(row["owner"]), row.num("attempt")?.toLongOrNull())
    return SnapshotView(id, armAt, entry, false)
  }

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
    val newest = HashMap<String, Long>()
    for ((_, value) in rows.members) {
      val row = value as? JsonObj ?: continue
      val id = row.str("id") ?: continue
      val slotAt = SchedDue.integerAt(row["slotAt"]) ?: continue
      newest[id] = maxOf(newest[id] ?: slotAt, slotAt)
    }
    val drop = ArrayList<String>()
    for ((key, value) in rows.members) {
      val row = value as? JsonObj ?: continue
      val state = row.str("state") ?: continue
      if (state !in SCHED_TERMINAL_STATES) continue
      if ((row["reported"] as? JsonBool)?.value != true) continue
      val at = row.num("at")?.toLongOrNull() ?: continue
      val slotAt = SchedDue.integerAt(row["slotAt"])
      if (slotAt != null && slotAt == newest[row.str("id")]) continue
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
