package io.github.yor42.risutanium

import kotlin.concurrent.withLock

// The native due store: due-v1.json, the page's prepared scheduled runs, and the rules that write it.
// Plain Kotlin with no android imports. The page is the only writer, through sync(patch) and clear();
// native code reads it for the alarm and the job.
//
// File shape: {v:1, installId, gen, switch:{on}, caps:{...}, entries:{[id]: Entry}} plus any members this
// build does not know, kept at any depth in their order. A sync replaces only the members it owns
// (entries it names, switch.on, the caps it names, gen); everything else round-trips.
//
// An occurrence is identified by its instant (MC-13604): an id is a non-empty, well-formed UTF-16 string
// without a control character, U+007F or '|', and an entry's slots are a non-empty list of {key, at}
// with distinct ASCII-digit keys and strictly increasing integer instants. So "id|key|at" is injective.
// The credential envelope is opaque (MC-13542): it must be strict base64 that decodes to a vault
// envelope and is never unwrapped or rewritten here.

const val SCHED_MAX_DUE_BYTES = 8 * 1024 * 1024
const val SCHED_MAX_AT = 9007199254740991L

// Fixed refusal and failure codes: replies and logs carry these only, never entry text.
const val SCHED_CODE_INSTALL_LOST = "install-lost"
const val SCHED_CODE_DUE_UNREADABLE = "due-unreadable"
const val SCHED_CODE_DUE_NEWER = "due-newer"
const val SCHED_CODE_DUE_MISMATCHED = "due-mismatched"
const val SCHED_CODE_BAD_PATCH = "bad-patch"
const val SCHED_CODE_INVALID_ENTRY = "invalid-entry"
const val SCHED_CODE_TOO_LARGE = "too-large"
const val SCHED_CODE_IO = "io"

// The cause written into a claim's cancel mark.
const val SCHED_MARK_DELETE = "delete"
const val SCHED_MARK_SWITCH_OFF = "switch-off"
const val SCHED_MARK_STOP = "stop"
const val SCHED_MARK_RESTORE = "restore"

data class SchedSlot(val key: String, val at: Long)

data class DueArm(val hv: Long, val hash: String, val at: Long)

// A valid, readable entry. `raw` is the stored object, untouched.
class DueEntry(val id: String, val rev: String, val arm: DueArm, val slots: List<SchedSlot>, val raw: JsonObj)

data class SchedCaps(
  val replyTokens: Long,
  val minutes: Long,
  val runsPerDay: Long,
  val tokensPerDay: Long,
  val maxSchedules: Long,
  val lateMinutes: Long
) {
  // Whether a slot at `slotAt` may no longer start at `now`; never with the limit off. The edge is inclusive.
  // The minutes are cut before the multiplication, so a huge value cannot overflow.
  fun tooLate(slotAt: Long, now: Long): Boolean =
    lateMinutes != 0L && now > slotAt + Math.min(lateMinutes, SCHED_MAX_AT / 60_000L) * 60_000L
}

// Mirrors CAP_RANGES, capValue and capReached in scheduleLedger.ts: an absent, non-numeric or non-finite
// value reads the fallback, exactly 0 means no limit, and any other value is floored and at least the
// smallest one. There is no largest value.
object SchedCapsReader {
  private class Range(val fallback: Long, val min: Long)

  private val replyTokens = Range(1000, 100)
  private val minutes = Range(5, 1)
  private val runsPerDay = Range(10, 1)
  private val tokensPerDay = Range(100000, 1000)
  private val maxSchedules = Range(20, 1)
  private val lateMinutes = Range(15, 1)

  // Whether `used` has reached the limit; never for a limit that is off.
  fun reached(used: Double, cap: Long): Boolean = cap != 0L && used >= cap.toDouble()

  fun of(raw: JsonValue?): SchedCaps {
    val source = raw as? JsonObj
    fun read(name: String, range: Range): Long {
      val value = (source?.get(name) as? JsonNum)?.toFiniteDoubleOrNull() ?: return range.fallback
      if (value == 0.0) return 0L
      return Math.min(SCHED_MAX_AT.toDouble(), Math.max(range.min.toDouble(), Math.floor(value))).toLong()
    }
    return SchedCaps(
      read("replyTokens", replyTokens),
      read("minutes", minutes),
      read("runsPerDay", runsPerDay),
      read("tokensPerDay", tokensPerDay),
      read("maxSchedules", maxSchedules),
      read("lateMinutes", lateMinutes)
    )
  }
}

class ClaimMarkRequest(
  // id -> cause, for the claimed rows of that id.
  val byId: Map<String, String>,
  // A cause for every other claimed row, or null for none.
  val all: String?
)

enum class MarkResult { OK, IO }

// The claims side of a cancel mark, implemented by SchedClaims. The caller holds the store lock.
// Writes a durable {at, cause} mark on every matching `claimed` row in at most one atomic write, and
// writes nothing when no row matches or when the claims file is absent, unreadable, newer or
// mismatched (answering OK). IO when that write failed before or after its rename.
interface ClaimMarks {
  fun mark(request: ClaimMarkRequest, now: Long): MarkResult
}

object NoClaimMarks : ClaimMarks {
  override fun mark(request: ClaimMarkRequest, now: Long): MarkResult = MarkResult.OK
}

sealed class SyncResult {
  class Ok(val gen: Long) : SyncResult()

  // `id` names the offending entry for invalid-entry and is null for every other code.
  class Refused(val code: String, val id: String? = null) : SyncResult()
}

enum class ClearResult { OK, IO }

sealed class DueRead {
  object Absent : DueRead()
  object InstallLost : DueRead()
  object Unreadable : DueRead()
  object Newer : DueRead()
  object Mismatched : DueRead()

  // `entries` holds the valid entries in file order; `inert` names stored entries this build does not
  // fire (another kind or exec, or a missing or malformed member). They are kept in the file.
  class Ready(
    val installId: String,
    val gen: Long,
    val switchOn: Boolean,
    val caps: SchedCaps,
    val entries: Map<String, DueEntry>,
    val inert: Set<String>
  ) : DueRead()
}

class SchedDue(
  private val store: SchedStore,
  private val claims: ClaimMarks,
  // Strict base64 text to bytes, null when the text does not decode.
  private val base64: (String) -> ByteArray?,
  private val now: () -> Long,
  private val newInstallId: () -> String = ::randomInstallId
) {
  fun read(): DueRead = store.lock.withLock {
    val install = when (val state = store.installState()) {
      is InstallState.Lost -> return DueRead.InstallLost
      is InstallState.Fresh -> return DueRead.Absent
      is InstallState.Ready -> state.id
    }
    when (val file = store.readFile(SCHED_DUE_FILE, install)) {
      is FileRead.Absent -> DueRead.Absent
      is FileRead.Unreadable -> DueRead.Unreadable
      is FileRead.Newer -> DueRead.Newer
      is FileRead.Mismatched -> DueRead.Mismatched
      is FileRead.Ok -> {
        val entriesObj = file.obj["entries"] as? JsonObj ?: return DueRead.Unreadable
        val entries = LinkedHashMap<String, DueEntry>()
        val inert = LinkedHashSet<String>()
        for ((id, value) in entriesObj.members) {
          val entry = (value as? JsonObj)?.let { checkEntry(id, it) }
          if (entry != null) entries[id] = entry else inert.add(id)
        }
        DueRead.Ready(
          install,
          file.obj.num("gen")?.toLongOrNull() ?: 0L,
          (file.obj.obj("switch")?.get("on") as? JsonBool)?.value ?: false,
          SchedCapsReader.of(file.obj["caps"]),
          entries,
          inert
        )
      }
    }
  }

  // Applies a page patch {switch?:{on}, caps?:{...}, entries?:{[id]: Entry|null}, cancel?:[id]}. The whole
  // patch is refused, with nothing written, when the due file is unreadable, newer or mismatched, the
  // install is lost, the patch is malformed, any supplied entry is invalid, or the resulting file is
  // above SCHED_MAX_DUE_BYTES. Claimed rows get a durable cancel mark when their id is deleted, the
  // switch turns off or the id is in `cancel`; the marks are written before the due file and the reply
  // follows both.
  fun sync(patchText: String): SyncResult {
    val patch = SchedJson.parseText(patchText) ?: return SyncResult.Refused(SCHED_CODE_BAD_PATCH)
    return sync(patch)
  }

  fun sync(patch: JsonValue): SyncResult = store.lock.withLock {
    val install = store.installState()
    if (install is InstallState.Lost) return SyncResult.Refused(SCHED_CODE_INSTALL_LOST)

    val current = if (install is InstallState.Ready) store.readFile(SCHED_DUE_FILE, install.id) else FileRead.Absent
    val base: JsonObj? = when (current) {
      is FileRead.Absent -> null
      is FileRead.Ok -> current.obj
      is FileRead.Unreadable -> return SyncResult.Refused(SCHED_CODE_DUE_UNREADABLE)
      is FileRead.Newer -> return SyncResult.Refused(SCHED_CODE_DUE_NEWER)
      is FileRead.Mismatched -> return SyncResult.Refused(SCHED_CODE_DUE_MISMATCHED)
    }
    val parsed = parsePatch(patch) ?: return SyncResult.Refused(SCHED_CODE_BAD_PATCH)
    for ((id, value) in parsed.entries) {
      if (value == null) continue
      if (!isValidId(id) || checkEntry(id, value) == null) return SyncResult.Refused(SCHED_CODE_INVALID_ENTRY, id)
    }

    val installId = if (install is InstallState.Ready) install.id else newInstallId()
    val doc = base ?: freshDoc(installId)
    val entries = doc["entries"] as? JsonObj ?: if (base == null) JsonObj().also { doc["entries"] = it } else {
      return SyncResult.Refused(SCHED_CODE_DUE_UNREADABLE)
    }

    val deleted = LinkedHashSet<String>()
    for ((id, value) in parsed.entries) {
      if (value == null) {
        entries.members.remove(id)
        deleted.add(id)
      } else {
        entries[id] = value
      }
    }
    val previouslyOn = (doc.obj("switch")?.get("on") as? JsonBool)?.value ?: false
    if (parsed.switchOn != null) {
      val switch = doc.obj("switch") ?: JsonObj().also { doc["switch"] = it }
      switch["on"] = JsonBool(parsed.switchOn)
    }
    val nowOn = parsed.switchOn ?: previouslyOn
    if (parsed.caps != null) {
      val caps = doc.obj("caps") ?: JsonObj().also { doc["caps"] = it }
      for ((name, value) in parsed.caps.members) caps[name] = value
    }
    val previousGen = doc.num("gen")?.toLongOrNull() ?: 0L
    val gen = if (previousGen < Long.MAX_VALUE) previousGen + 1 else previousGen
    doc["gen"] = JsonNum.of(gen)

    if (SchedJson.toBytes(doc).size > SCHED_MAX_DUE_BYTES) return SyncResult.Refused(SCHED_CODE_TOO_LARGE)

    val causes = LinkedHashMap<String, String>()
    for (id in deleted) causes[id] = SCHED_MARK_DELETE
    for (id in parsed.cancel) if (!causes.containsKey(id)) causes[id] = SCHED_MARK_STOP
    val all = if (previouslyOn && !nowOn) SCHED_MARK_SWITCH_OFF else null

    if (install is InstallState.Fresh && !store.createInstall(installId).ok) return SyncResult.Refused(SCHED_CODE_IO)
    if (causes.isNotEmpty() || all != null) {
      if (claims.mark(ClaimMarkRequest(causes, all), now()) != MarkResult.OK) return SyncResult.Refused(SCHED_CODE_IO)
    }
    if (!store.write(SCHED_DUE_FILE, doc).ok) return SyncResult.Refused(SCHED_CODE_IO)
    SyncResult.Ok(gen)
  }

  // The restore clear (2194 5.10). Nothing is written or created when neither due nor claims exists.
  // Claimed rows get a durable restore mark first (a readable claims file only). A readable due file
  // becomes an empty v1 keeping its unknown top-level members, switch and caps; an unreadable, newer or
  // mismatched one is replaced by a fresh empty v1 (the consent clear wins). With the install lost the
  // fresh file carries no installId.
  fun clear(): ClearResult = store.lock.withLock {
    val dueExists = store.fileExists(SCHED_DUE_FILE)
    val claimsExists = store.fileExists(SCHED_CLAIMS_FILE)
    if (!dueExists && !claimsExists) return ClearResult.OK

    val install = store.installState()
    if (claimsExists && claims.mark(ClaimMarkRequest(emptyMap(), SCHED_MARK_RESTORE), now()) != MarkResult.OK) {
      return ClearResult.IO
    }
    if (!dueExists) return ClearResult.OK

    val installId = (install as? InstallState.Ready)?.id
    val current = if (installId != null) store.readFile(SCHED_DUE_FILE, installId) else FileRead.Absent
    val doc: JsonObj
    if (current is FileRead.Ok) {
      doc = current.obj
      doc["entries"] = JsonObj()
      val previousGen = doc.num("gen")?.toLongOrNull() ?: 0L
      doc["gen"] = JsonNum.of(if (previousGen < Long.MAX_VALUE) previousGen + 1 else previousGen)
    } else {
      doc = freshDoc(installId)
    }
    if (!store.write(SCHED_DUE_FILE, doc).ok) return ClearResult.IO
    ClearResult.OK
  }

  private class Patch(
    val switchOn: Boolean?,
    val caps: JsonObj?,
    val entries: LinkedHashMap<String, JsonObj?>,
    val cancel: List<String>
  )

  private fun parsePatch(patch: JsonValue): Patch? {
    val root = patch as? JsonObj ?: return null
    var switchOn: Boolean? = null
    root["switch"]?.let {
      val switch = it as? JsonObj ?: return null
      val on = switch["on"] as? JsonBool ?: return null
      switchOn = on.value
    }
    val caps = root["caps"]?.let { it as? JsonObj ?: return null }
    val entries = LinkedHashMap<String, JsonObj?>()
    root["entries"]?.let {
      val map = it as? JsonObj ?: return null
      for ((id, value) in map.members) {
        entries[id] = when (value) {
          is JsonNull -> null
          is JsonObj -> value
          else -> return null
        }
      }
    }
    val cancel = ArrayList<String>()
    root["cancel"]?.let {
      val list = it as? JsonArr ?: return null
      for (item in list.items) cancel.add((item as? JsonStr)?.value ?: return null)
    }
    return Patch(switchOn, caps, entries, cancel)
  }

  private fun freshDoc(installId: String?): JsonObj {
    val doc = JsonObj()
    doc["v"] = JsonNum.of(SCHED_FILE_VERSION)
    if (installId != null) doc["installId"] = JsonStr(installId)
    doc["gen"] = JsonNum.of(0)
    doc["switch"] = JsonObj().also { it["on"] = JsonBool(false) }
    doc["caps"] = JsonObj()
    doc["entries"] = JsonObj()
    return doc
  }

  // The entry when it is a valid v1 run entry this build fires, else null (inert when stored).
  private fun checkEntry(id: String, e: JsonObj): DueEntry? {
    if (!isValidId(id)) return null
    e["v"]?.let { if ((it as? JsonNum)?.toLongOrNull() != 1L) return null }
    if (e.str("kind") != "run" || e.str("exec") != "e1") return null
    val rev = when (val r = e["rev"]) {
      is JsonStr -> if (r.value.isEmpty()) return null else r.value
      is JsonNum -> r.lexeme
      else -> return null
    }
    val armObj = e.obj("arm") ?: return null
    val hv = integerAt(armObj["hv"]) ?: return null
    if (hv != 1L) return null
    val hash = armObj.str("hash")
    if (hash.isNullOrEmpty()) return null
    val armAt = integerAt(armObj["at"]) ?: return null
    when (e["stamp"]) {
      is JsonStr, is JsonNull -> {}
      else -> return null
    }
    if (e.str("conversationId").isNullOrEmpty()) return null
    if (e.str("text") == null) return null
    when (e["preset"]) {
      is JsonObj, is JsonNull -> {}
      else -> return null
    }
    if (integerAt(e["prepAt"]) == null) return null
    val slots = checkSlots(e["slots"]) ?: return null
    val request = e.obj("request") ?: return null
    if (request.str("format") == null || request.str("method") == null || request.str("url").isNullOrEmpty()) return null
    if (!request.members.containsKey("headers") || !request.members.containsKey("body")) return null
    if (!checkCredential(e.obj("credential"))) return null
    if (e.num("maxTokens") == null || e.num("promptTokensEstimate") == null) return null
    if (!e.members.containsKey("convAllowance")) return null
    val notice = e.obj("notice") ?: return null
    if (notice.str("title") == null || notice.str("publicTitle") == null) return null
    return DueEntry(id, rev, DueArm(hv, hash, armAt), slots, e)
  }

  private fun checkCredential(credential: JsonObj?): Boolean {
    if (credential == null) return false
    val envelope = credential.str("envelope") ?: return false
    if (!isStrictBase64(envelope)) return false
    val bytes = base64(envelope) ?: return false
    if (VaultEnvelope.open(bytes) == null) return false
    val placement = credential.obj("placement") ?: return false
    val kind = placement.str("kind")
    if (kind != "bearer" && kind != "header" && kind != "query") return false
    return placement.str("name") != null
  }

  private fun checkSlots(value: JsonValue?): List<SchedSlot>? {
    val list = value as? JsonArr ?: return null
    if (list.items.isEmpty()) return null
    val out = ArrayList<SchedSlot>()
    val seen = HashSet<String>()
    var last = -1L
    for (item in list.items) {
      val slot = item as? JsonObj ?: return null
      val key = slot.str("key") ?: return null
      if (!isSlotKey(key) || !seen.add(key)) return null
      val at = integerAt(slot["at"]) ?: return null
      if (at <= last) return null
      last = at
      out.add(SchedSlot(key, at))
    }
    return out
  }

  companion object {
    // A non-empty, well-formed UTF-16 id without a C0 or C1 control character, U+007F or '|'.
    fun isValidId(id: String): Boolean {
      if (id.isEmpty()) return false
      var i = 0
      while (i < id.length) {
        val c = id[i]
        val code = c.code
        if (c == '|' || code < 0x20 || code == 0x7f || code in 0x80..0x9f) return false
        if (Character.isHighSurrogate(c)) {
          if (i + 1 >= id.length || !Character.isLowSurrogate(id[i + 1])) return false
          i += 2
          continue
        }
        if (Character.isLowSurrogate(c)) return false
        i++
      }
      return true
    }

    // YYYY-MM-DDTHH:mm in ASCII digits.
    fun isSlotKey(key: String): Boolean {
      if (key.length != 16) return false
      for (i in key.indices) {
        val c = key[i]
        val ok = when (i) {
          4, 7 -> c == '-'
          10 -> c == 'T'
          13 -> c == ':'
          else -> c in '0'..'9'
        }
        if (!ok) return false
      }
      return true
    }

    // An integer lexeme (no sign, fraction or exponent, no leading zero) in 0..SCHED_MAX_AT.
    fun integerAt(value: JsonValue?): Long? {
      val lexeme = (value as? JsonNum)?.lexeme ?: return null
      if (lexeme.isEmpty() || lexeme.length > 16) return null
      if (lexeme.length > 1 && lexeme[0] == '0') return null
      for (c in lexeme) if (c !in '0'..'9') return null
      val v = lexeme.toLong()
      return if (v <= SCHED_MAX_AT) v else null
    }

    // Canonical padded base64 over the standard alphabet, nothing else (no whitespace, no missing padding).
    fun isStrictBase64(text: String): Boolean {
      if (text.isEmpty() || text.length % 4 != 0) return false
      var pad = 0
      for (i in text.indices) {
        val c = text[i]
        if (c == '=') {
          if (i < text.length - 2) return false
          pad++
        } else {
          if (pad > 0) return false
          val ok = c in 'A'..'Z' || c in 'a'..'z' || c in '0'..'9' || c == '+' || c == '/'
          if (!ok) return false
        }
      }
      return true
    }
  }
}
