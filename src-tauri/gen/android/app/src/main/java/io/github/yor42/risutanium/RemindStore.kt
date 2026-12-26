package io.github.yor42.risutanium

// The reminder state file noBackupFilesDir/remind/state-v1.json, its items and outcomes, and the page
// payloads. Plain Kotlin with no android imports. Writes go through SchedStore.write; the reads are made
// here so that a read that throws is never mistaken for a damaged file.
//
// File shape: {v:1, notify, title, items:{[key]: {at, text, late, conversationId, claimedAt?}},
// outcomes:{[key]: {state, reason?, at, slotAt}}} plus any member this build does not know, kept at any
// depth. A malformed item or outcome is left as it is: nothing acts on it and no write drops it, except
// that a clear drops the items.

const val REMIND_DIR_NAME = "remind"
const val REMIND_STATE_FILE = "state-v1.json"
const val REMIND_FILE_VERSION = 1L

const val REMIND_STATE_NOTIFIED = "notified"
const val REMIND_STATE_MISSED = "missed"
const val REMIND_REASON_OFF = "reminders-off"
const val REMIND_REASON_NOTIFICATIONS_OFF = "notifications-off"
const val REMIND_REASON_NOT_DELIVERED = "not-delivered"

// Lengths are UTF-16 units, except the text, which is counted in code points.
const val REMIND_MAX_KEY = 512
const val REMIND_MAX_CONVERSATION_ID = 200
const val REMIND_MAX_TEXT_CODE_POINTS = 500
const val REMIND_MAX_LATE = 1500

data class RemindItem(
  val at: Long,
  val text: String,
  val late: String,
  val conversationId: String,
  val claimedAt: Long?
)

// `at` is when the outcome was recorded and `slotAt` is the due time it is about.
data class RemindOutcome(val key: String, val state: String, val reason: String?, val at: Long, val slotAt: Long)

class RemindPayload(val notify: Boolean, val title: String, val items: Map<String, RemindItem>)

sealed class RemindRead {
  object Absent : RemindRead()
  class Good(val doc: JsonObj) : RemindRead()

  // The read threw: the bytes are unknown and may be fine.
  object Failed : RemindRead()
  object Corrupt : RemindRead()
  object Newer : RemindRead()
}

private fun isRemindName(value: String, max: Int): Boolean =
  value.isNotEmpty() && value.length <= max && value.none { it.code < 0x20 || it.code == 0x7f || it.code in 0x80..0x9f }

// The item stored or sent under `key`, or null when the key or the value is malformed.
fun remindItem(key: String, value: JsonValue?): RemindItem? {
  if (!isRemindName(key, REMIND_MAX_KEY)) return null
  val obj = value as? JsonObj ?: return null
  val at = SchedDue.integerAt(obj["at"]) ?: return null
  val text = obj.str("text") ?: return null
  if (text.codePointCount(0, text.length) > REMIND_MAX_TEXT_CODE_POINTS) return null
  val late = obj.str("late") ?: return null
  if (late.length > REMIND_MAX_LATE) return null
  val conversationId = obj.str("conversationId") ?: return null
  if (!isRemindName(conversationId, REMIND_MAX_CONVERSATION_ID)) return null
  val claimedAt = if (obj["claimedAt"] == null) null else SchedDue.integerAt(obj["claimedAt"]) ?: return null
  return RemindItem(at, text, late, conversationId, claimedAt)
}

fun remindOutcome(key: String, value: JsonValue?): RemindOutcome? {
  val obj = value as? JsonObj ?: return null
  val state = obj.str("state")
  if (state != REMIND_STATE_NOTIFIED && state != REMIND_STATE_MISSED) return null
  val reason = if (obj["reason"] == null) null else obj.str("reason") ?: return null
  val at = SchedDue.integerAt(obj["at"]) ?: return null
  val slotAt = SchedDue.integerAt(obj["slotAt"]) ?: return null
  return RemindOutcome(key, state, reason, at, slotAt)
}

fun encodeRemindItem(item: RemindItem): JsonObj {
  val obj = JsonObj()
  writeRemindFields(obj, item)
  return obj
}

// The four members the page owns; every other member of a stored item stays.
fun writeRemindFields(obj: JsonObj, item: RemindItem) {
  obj["at"] = JsonNum.of(item.at)
  obj["text"] = JsonStr(item.text)
  obj["late"] = JsonStr(item.late)
  obj["conversationId"] = JsonStr(item.conversationId)
}

fun encodeRemindOutcome(outcome: RemindOutcome): JsonObj {
  val obj = JsonObj()
  obj["state"] = JsonStr(outcome.state)
  if (outcome.reason != null) obj["reason"] = JsonStr(outcome.reason)
  obj["at"] = JsonNum.of(outcome.at)
  obj["slotAt"] = JsonNum.of(outcome.slotAt)
  return obj
}

fun freshRemindDoc(notify: Boolean, title: String): JsonObj {
  val doc = JsonObj()
  doc["v"] = JsonNum.of(REMIND_FILE_VERSION)
  doc["notify"] = JsonBool(notify)
  doc["title"] = JsonStr(title)
  doc["items"] = JsonObj()
  doc["outcomes"] = JsonObj()
  return doc
}

fun copyRemindDoc(doc: JsonObj): JsonObj {
  fun copy(value: JsonValue): JsonValue = when (value) {
    is JsonObj -> JsonObj().also { for ((name, member) in value.members) it[name] = copy(member) }
    is JsonArr -> JsonArr(ArrayList<JsonValue>().also { for (item in value.items) it.add(copy(item)) })
    else -> value
  }
  return copy(doc) as JsonObj
}

// {v:1, notify, title, items:[{key, at, text, late, conversationId}]}. Null when the payload as a whole is
// malformed. A malformed item is left out, so the page reads it as not held; of two items with one key the
// first counts.
fun parseRemindPayload(text: String): RemindPayload? {
  val root = SchedJson.parseText(text) as? JsonObj ?: return null
  if (root.num("v")?.toLongOrNull() != REMIND_FILE_VERSION) return null
  val notify = (root["notify"] as? JsonBool)?.value ?: return null
  val title = root.str("title") ?: return null
  val list = root["items"] as? JsonArr ?: return null
  val items = LinkedHashMap<String, RemindItem>()
  for (entry in list.items) {
    val obj = entry as? JsonObj ?: continue
    val key = obj.str("key") ?: continue
    if (items.containsKey(key)) continue
    // A claim is native's own record and is never taken from the page.
    val item = remindItem(key, obj)?.copy(claimedAt = null) ?: continue
    items[key] = item
  }
  return RemindPayload(notify, title, items)
}

// A JSON array of keys, or null when it is anything else.
fun parseRemindKeys(text: String): List<String>? {
  val list = SchedJson.parseText(text) as? JsonArr ?: return null
  return list.items.map { (it as? JsonStr)?.value ?: return null }
}

class RemindStore(private val fs: FsOps, noBackupDir: String) {
  private val files = SchedStore(fs, noBackupDir, dirName = REMIND_DIR_NAME)
  private val path = files.path(REMIND_STATE_FILE)

  fun read(): RemindRead {
    val bytes: ByteArray? = try {
      fs.read(path)
    } catch (e: Exception) {
      return RemindRead.Failed
    }
    if (bytes == null) return RemindRead.Absent
    val doc = SchedJson.parse(bytes) as? JsonObj ?: return RemindRead.Corrupt
    val version = doc.num("v")?.toLongOrNull() ?: return RemindRead.Corrupt
    if (version != REMIND_FILE_VERSION) return RemindRead.Newer
    if (doc["notify"] !is JsonBool || doc.str("title") == null || doc.obj("items") == null || doc.obj("outcomes") == null) {
      return RemindRead.Corrupt
    }
    return RemindRead.Good(doc)
  }

  fun write(doc: JsonObj): WriteResult = files.write(REMIND_STATE_FILE, doc)

  // Renames the state file to a free name that nothing ever reads, so its bytes are kept. IO_PRE when it
  // was not renamed, IO_POST when the rename is not known durable.
  fun setAside(ms: Long): WriteResult {
    try {
      var n = ms
      while (fs.exists("$path.kept-$n")) n++
      fs.rename(path, "$path.kept-$n")
    } catch (e: Exception) {
      return WriteResult.IO_PRE
    }
    return try {
      fs.syncDir(files.dir)
      WriteResult.OK
    } catch (e: Exception) {
      WriteResult.IO_POST
    }
  }

  // Makes an earlier rename in the folder durable. Creates nothing.
  fun syncFolderIfPresent(): Boolean = try {
    if (fs.exists(files.dir)) fs.syncDir(files.dir)
    true
  } catch (e: Exception) {
    false
  }
}
