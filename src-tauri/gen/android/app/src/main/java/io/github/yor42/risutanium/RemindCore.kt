package io.github.yor42.risutanium

// The reminder passes. Plain Kotlin with no android imports: the alarm, the clock, the notifications and
// the page hook are ports, and every call to one is contained. Every public method runs on the one
// reminder thread, so nothing here locks.
//
// A claim is durable before its post and a claimed reminder is never posted again. The alarm carries the
// earliest due time it answers for (`from`), so an alarm never posts a reminder that a boot pass passed
// over.

const val REMIND_CODE_MALFORMED = "malformed"
const val REMIND_CODE_NEWER = "newer"
const val REMIND_CODE_IO = "io"
const val REMIND_CODE_ALARM = "alarm"

// Log lines carry one of these and nothing else.
const val REMIND_LOG_SET_ASIDE = "remind-set-aside"
const val REMIND_LOG_WRITE = "remind-write"
const val REMIND_LOG_ALARM = "remind-alarm"
const val REMIND_LOG_POSTER = "remind-poster"
const val REMIND_LOG_CLOCK = "remind-clock"
const val REMIND_LOG_PAGE = "remind-page"

const val REMIND_RETRY_MS = 10L * 60L * 1000L
const val REMIND_HANDOFF_MS = 5L * 1000L
const val REMIND_LATE_TEXT_AFTER_MS = 5L * 60L * 1000L

interface RemindAlarmPort {
  fun set(atMs: Long, from: Long)
  fun cancel()
}

// `sinceBoot` counts from the start of the phone, including sleep.
data class RemindTime(val now: Long, val sinceBoot: Long)

interface RemindClock {
  fun read(): RemindTime
}

interface RemindPoster {
  fun prepare()
  fun allowed(): Boolean
  fun isActive(tag: String): Boolean
  fun post(tag: String, title: String, body: String, conversationId: String)
}

interface RemindPageHook {
  fun changed()
}

// The passes that are not a page sync.
enum class RemindPass { ALARM, BOOT, PACKAGE_REPLACED }

sealed class RemindSyncReply {
  class Ok(val pending: List<String>, val outcomes: List<RemindOutcome>, val allowed: Boolean) : RemindSyncReply()
  class Refused(val code: String) : RemindSyncReply()
}

sealed class RemindReply {
  object Ok : RemindReply()
  class Refused(val code: String) : RemindReply()
}

class RemindCore(
  private val store: RemindStore,
  private val alarm: RemindAlarmPort,
  private val clock: RemindClock,
  private val poster: RemindPoster,
  private val page: RemindPageHook,
  private val log: (String) -> Unit
) {
  // The keys this process posted. A claim found for one of them was delivered.
  private val posted = HashSet<String>()

  // `from` is read by an alarm pass only; an alarm without one answers for what comes due from now on.
  fun pass(reason: RemindPass, from: Long? = null) {
    val time = readClock() ?: return
    val answersFrom = from ?: time.now
    when (val read = store.read()) {
      is RemindRead.Failed -> setAlarm(time.now + REMIND_RETRY_MS, if (reason == RemindPass.ALARM) answersFrom else time.now)
      is RemindRead.Absent, is RemindRead.Corrupt, is RemindRead.Newer -> cancelAlarm()
      is RemindRead.Good ->
        if (reason == RemindPass.ALARM) run(time, read.doc, null, answersFrom) else rearmAfterStart(time, read.doc)
    }
  }

  fun sync(json: String): RemindSyncReply {
    val payload = parseRemindPayload(json) ?: return RemindSyncReply.Refused(REMIND_CODE_MALFORMED)
    val time = readClock() ?: return RemindSyncReply.Refused(REMIND_CODE_IO)
    return when (val read = store.read()) {
      is RemindRead.Failed -> {
        setAlarm(time.now + REMIND_RETRY_MS, time.now)
        RemindSyncReply.Refused(REMIND_CODE_IO)
      }
      is RemindRead.Newer -> RemindSyncReply.Refused(REMIND_CODE_NEWER)
      is RemindRead.Corrupt ->
        if (setAside(time.now)) run(time, null, payload, null) else RemindSyncReply.Refused(REMIND_CODE_IO)
      is RemindRead.Absent -> run(time, null, payload, null)
      is RemindRead.Good -> run(time, read.doc, payload, null)
    }
  }

  fun ack(json: String): RemindReply {
    val keys = parseRemindKeys(json) ?: return RemindReply.Refused(REMIND_CODE_MALFORMED)
    return when (val read = store.read()) {
      is RemindRead.Absent -> RemindReply.Ok
      is RemindRead.Failed, is RemindRead.Corrupt -> RemindReply.Refused(REMIND_CODE_IO)
      is RemindRead.Newer -> RemindReply.Refused(REMIND_CODE_NEWER)
      is RemindRead.Good -> {
        val outcomes = outcomesOf(read.doc)
        var removed = false
        for (key in keys) {
          if (remindOutcome(key, outcomes[key]) == null) continue
          outcomes.members.remove(key)
          removed = true
        }
        if (!removed || write(read.doc).ok) RemindReply.Ok else RemindReply.Refused(REMIND_CODE_IO)
      }
    }
  }

  // The restore clear: after an Ok, nothing of the replaced profile is posted or armed.
  fun clear(): RemindReply {
    cancelAlarm()
    var read = store.read()
    if (read is RemindRead.Failed) read = store.read()
    val ok = when (read) {
      is RemindRead.Absent -> store.syncFolderIfPresent()
      is RemindRead.Good -> clearItems(read.doc)
      // A file this build cannot use is moved away, so that no later pass or build reads it and posts.
      is RemindRead.Failed, is RemindRead.Corrupt, is RemindRead.Newer -> setAside(readClock()?.now ?: 0L)
    }
    return if (ok) RemindReply.Ok else RemindReply.Refused(REMIND_CODE_IO)
  }

  private fun clearItems(doc: JsonObj): Boolean {
    val time = readClock() ?: return false
    settleClaims(doc, time.now)
    doc["items"] = JsonObj()
    return write(doc).ok
  }

  // Boot and update passes change only the alarm. A reminder that may still be posted is handed to an
  // alarm a few seconds ahead that answers for it.
  private fun rearmAfterStart(time: RemindTime, doc: JsonObj) {
    val on = isOn(doc)
    val handed = heldOf(doc).filterValues {
      it.claimedAt == null && it.at <= time.now &&
        remindVerdict(it.at, time.now, time.sinceBoot, null, on) == RemindVerdict.DELIVER
    }.keys
    arm(time, doc, handed, retry = false, handOff = true)
  }

  // The alarm pass (no payload) and the page sync, on a readable file or a new one.
  private fun run(time: RemindTime, loaded: JsonObj?, payload: RemindPayload?, from: Long?): RemindSyncReply {
    val now = time.now
    val doc = if (loaded != null) copyRemindDoc(loaded) else freshRemindDoc(payload!!.notify, payload.title)
    val storedOn = isOn(doc)

    settleClaims(doc, now)
    if (payload != null) {
      merge(doc, payload, now)
      if (heldOf(doc).isNotEmpty()) contained(REMIND_LOG_POSTER, Unit) { poster.prepare() }
    }

    val judgedOn = if (payload != null) storedOn && payload.notify else storedOn
    val allowed = contained(REMIND_LOG_POSTER, false) { poster.allowed() }
    val due = LinkedHashSet<String>()
    val toPost = LinkedHashMap<String, RemindItem>()
    for ((key, item) in heldOf(doc)) {
      if (item.claimedAt != null || item.at > now) continue
      when (remindVerdict(item.at, now, time.sinceBoot, from, judgedOn)) {
        RemindVerdict.DELIVER -> {
          due.add(key)
          if (allowed) toPost[key] = item
          else settle(doc, key, item, REMIND_STATE_MISSED, REMIND_REASON_NOTIFICATIONS_OFF, now)
        }
        RemindVerdict.REMINDERS_OFF ->
          if (payload != null) settle(doc, key, item, REMIND_STATE_MISSED, REMIND_REASON_OFF, now)
        RemindVerdict.NOT_DELIVERED ->
          if (payload != null) settle(doc, key, item, REMIND_STATE_MISSED, REMIND_REASON_NOT_DELIVERED, now)
      }
    }

    // Set before anything is written or posted, so that a process that dies from here on is woken again.
    if (isOn(doc)) coverNext(now, doc, toPost.values)

    for (key in toPost.keys) (itemsOf(doc)[key] as JsonObj)["claimedAt"] = JsonNum.of(now)
    var onDisk = loaded
    var failed = false
    if (doc != loaded) {
      val result = write(doc)
      if (result != WriteResult.IO_PRE) onDisk = copyRemindDoc(doc)
      failed = !result.ok
    }

    if (!failed && toPost.isNotEmpty()) {
      val title = doc.str("title")!!
      for ((key, item) in toPost) {
        val body = if (now - item.at > REMIND_LATE_TEXT_AFTER_MS) item.late else item.text
        val sent = contained(REMIND_LOG_POSTER, false) {
          poster.post(key, title, body, item.conversationId)
          true
        }
        if (sent) {
          posted.add(key)
          settle(doc, key, item, REMIND_STATE_NOTIFIED, null, now)
        } else {
          settle(doc, key, item, REMIND_STATE_MISSED, REMIND_REASON_NOT_DELIVERED, now)
        }
      }
      val result = write(doc)
      if (result != WriteResult.IO_PRE) onDisk = doc
      failed = !result.ok
    }

    if (onDisk?.obj("outcomes")?.members.orEmpty() != loaded?.obj("outcomes")?.members.orEmpty()) {
      contained(REMIND_LOG_PAGE, Unit) { page.changed() }
    }

    val armed = arm(time, onDisk, if (failed) due else emptySet(), retry = failed, handOff = false)
    if (failed) return RemindSyncReply.Refused(REMIND_CODE_IO)
    if (!armed) return RemindSyncReply.Refused(REMIND_CODE_ALARM)
    val file = onDisk!!
    val outcomes = outcomesOf(file).members.mapNotNull { (key, value) -> remindOutcome(key, value) }
    return RemindSyncReply.Ok(heldOf(file).keys.toList(), outcomes, allowed)
  }

  // A claim found at the start of a pass was never confirmed: it counts as delivered when this process
  // posted it or the notification is still shown, and is never posted again.
  private fun settleClaims(doc: JsonObj, now: Long) {
    for ((key, item) in heldOf(doc)) {
      if (item.claimedAt == null) continue
      if (key in posted || contained(REMIND_LOG_POSTER, false) { poster.isActive(key) }) {
        settle(doc, key, item, REMIND_STATE_NOTIFIED, null, now)
      } else {
        settle(doc, key, item, REMIND_STATE_MISSED, REMIND_REASON_NOT_DELIVERED, now)
      }
    }
  }

  // Every held key follows the payload, before anything is judged. A key that is not held is added only
  // for a future time and only while it has no outcome, so a settled or long past reminder never returns.
  private fun merge(doc: JsonObj, payload: RemindPayload, now: Long) {
    val items = itemsOf(doc)
    for (key in heldOf(doc).keys) if (!payload.items.containsKey(key)) items.members.remove(key)
    val outcomes = outcomesOf(doc)
    for ((key, item) in payload.items) {
      val stored = items[key]
      if (stored != null) {
        if (remindItem(key, stored) != null) writeRemindFields(stored as JsonObj, item)
      } else if (item.at > now && !outcomes.members.containsKey(key)) {
        items[key] = encodeRemindItem(item)
      }
    }
    doc["notify"] = JsonBool(payload.notify)
    doc["title"] = JsonStr(payload.title)
  }

  // Removes the item and records what became of it. A malformed outcome already under the key is kept.
  private fun settle(doc: JsonObj, key: String, item: RemindItem, state: String, reason: String?, now: Long) {
    val outcomes = outcomesOf(doc)
    val existing = outcomes[key]
    if (existing == null || remindOutcome(key, existing) != null) {
      outcomes[key] = encodeRemindOutcome(RemindOutcome(key, state, reason, now, item.at))
    }
    itemsOf(doc).members.remove(key)
  }

  // The alarm before the claim: the earliest future time, and no later than the retry when something is
  // to be posted. It answers for both, never just for "now".
  private fun coverNext(now: Long, doc: JsonObj, toPost: Collection<RemindItem>) {
    val future = heldOf(doc).values.filter { it.claimedAt == null && it.at > now }.minOfOrNull { it.at }
    val due = toPost.minOfOrNull { it.at }
    if (future == null && due == null) return
    var atMs = future ?: (now + REMIND_RETRY_MS)
    if (due != null) atMs = minOf(atMs, now + REMIND_RETRY_MS)
    setAlarm(atMs, minOf(future ?: Long.MAX_VALUE, due ?: Long.MAX_VALUE))
  }

  // Sets or cancels the alarm from what the file holds. `due` names the items this pass judged deliverable
  // that the alarm must still answer for. False when the alarm could not be set or cancelled.
  private fun arm(time: RemindTime, file: JsonObj?, due: Set<String>, retry: Boolean, handOff: Boolean): Boolean {
    if (file == null || !isOn(file)) return cancelAlarm()
    val now = time.now
    val held = heldOf(file)
    val times = ArrayList<Long>()
    val covered = ArrayList<Long>()
    val future = held.values.filter { it.claimedAt == null && it.at > now }.minOfOrNull { it.at }
    if (future != null) {
      times.add(future)
      covered.add(future)
    }
    if (retry || held.values.any { it.claimedAt != null }) times.add(now + REMIND_RETRY_MS)
    val waiting = held.filter { (key, item) -> key in due && item.claimedAt == null }.values
    if (handOff && waiting.isNotEmpty()) times.add(now + REMIND_HANDOFF_MS)
    for (item in waiting) covered.add(item.at)
    val atMs = times.minOrNull() ?: return cancelAlarm()
    return setAlarm(atMs, covered.minOrNull() ?: now)
  }

  private fun isOn(doc: JsonObj): Boolean = (doc["notify"] as? JsonBool)?.value == true
  private fun itemsOf(doc: JsonObj): JsonObj = doc.obj("items")!!
  private fun outcomesOf(doc: JsonObj): JsonObj = doc.obj("outcomes")!!

  // The well-formed items in file order, as a snapshot that stays valid while the file changes.
  private fun heldOf(doc: JsonObj): Map<String, RemindItem> {
    val held = LinkedHashMap<String, RemindItem>()
    for ((key, value) in itemsOf(doc).members) held[key] = remindItem(key, value) ?: continue
    return held
  }

  private fun write(doc: JsonObj): WriteResult {
    val result = store.write(doc)
    if (!result.ok) say(REMIND_LOG_WRITE)
    return result
  }

  private fun setAside(ms: Long): Boolean {
    val result = store.setAside(ms)
    if (result != WriteResult.IO_PRE) say(REMIND_LOG_SET_ASIDE)
    return result.ok
  }

  private fun readClock(): RemindTime? = contained(REMIND_LOG_CLOCK, null) { clock.read() }

  private fun setAlarm(atMs: Long, from: Long): Boolean = contained(REMIND_LOG_ALARM, false) {
    alarm.set(atMs, from)
    true
  }

  private fun cancelAlarm(): Boolean = contained(REMIND_LOG_ALARM, false) {
    alarm.cancel()
    true
  }

  private fun <T> contained(code: String, fallback: T, call: () -> T): T = try {
    call()
  } catch (e: Throwable) {
    say(code)
    fallback
  }

  private fun say(code: String) {
    try {
      log(code)
    } catch (e: Throwable) {
      // A failing log never reaches the caller.
    }
  }
}
