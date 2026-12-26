package io.github.yor42.risutanium

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertTrue

const val SECOND = 1000L
const val MINUTE = 60L * SECOND
const val HOUR = 60L * MINUTE

// The time the worlds start at; a day long after the phone started unless a test says otherwise.
const val REMIND_T0 = 1_800_000_000_000L
const val LONG_UP = 10L * 24 * HOUR

class FakeClock(var now: Long = REMIND_T0, var sinceBoot: Long = LONG_UP) : RemindClock {
  override fun read() = RemindTime(now, sinceBoot)

  // Time passing moves both values; setting the wall clock moves `now` only.
  fun advance(ms: Long) {
    now += ms
    sinceBoot += ms
  }

  fun advanceTo(ms: Long) = advance(ms - now)
}

data class SetAlarm(val atMs: Long, val from: Long)

class FakeAlarm : RemindAlarmPort {
  var current: SetAlarm? = null
  var sets = 0
  var fail = false
  var onSet: (() -> Unit)? = null

  override fun set(atMs: Long, from: Long) {
    sets++
    onSet?.invoke()
    if (fail) throw IllegalStateException("alarm")
    current = SetAlarm(atMs, from)
  }

  override fun cancel() {
    if (fail) throw IllegalStateException("alarm")
    current = null
  }
}

data class Posted(val tag: String, val title: String, val body: String, val conversationId: String)

class FakePoster : RemindPoster {
  val posts = ArrayList<Posted>()
  val active = LinkedHashSet<String>()
  val events = ArrayList<String>()
  var permitted = true
  var failPrepare = false
  var failPost = false
  var beforePost: (() -> Unit)? = null
  var afterPost: (() -> Unit)? = null

  override fun prepare() {
    events.add("prepare")
    if (failPrepare) throw IllegalStateException("prepare")
  }

  override fun allowed() = permitted

  override fun isActive(tag: String) = tag in active

  override fun post(tag: String, title: String, body: String, conversationId: String) {
    events.add("post")
    beforePost?.invoke()
    if (failPost) throw IllegalStateException("post")
    posts.add(Posted(tag, title, body, conversationId))
    active.add(tag)
    afterPost?.invoke()
  }
}

class FakePageHook : RemindPageHook {
  var calls = 0
  var fail = false

  override fun changed() {
    calls++
    if (fail) throw IllegalStateException("page")
  }
}

data class Spec(
  val key: String,
  val at: Long,
  val text: String = "text of $key",
  val late: String = "late $key",
  val conversationId: String = "conv-$key"
)

fun payloadText(items: List<Spec>, notify: Boolean = true, title: String = "Reminder"): String {
  val root = JsonObj()
  root["v"] = JsonNum.of(1)
  root["notify"] = JsonBool(notify)
  root["title"] = JsonStr(title)
  val list = JsonArr()
  for (spec in items) {
    val item = JsonObj()
    item["key"] = JsonStr(spec.key)
    item["at"] = JsonNum.of(spec.at)
    item["text"] = JsonStr(spec.text)
    item["late"] = JsonStr(spec.late)
    item["conversationId"] = JsonStr(spec.conversationId)
    list.items.add(item)
  }
  root["items"] = list
  return SchedJson.stringify(root)
}

fun keysText(vararg keys: String): String = SchedJson.stringify(JsonArr(keys.map { JsonStr(it) as JsonValue }.toMutableList()))

class Snapshot(val file: ByteArray?, val alarm: SetAlarm?, val active: Set<String>, val posts: List<Posted>)

// One phone: its disk, clock, alarm and notifications. `core` is one process; restart() makes another.
class World {
  val root: File = Files.createTempDirectory("remind").toFile()
  val fs = FaultFsOps(TempFsOps(root))
  private val base = root.path.replace('\\', '/')
  val store = RemindStore(fs, base)
  val clock = FakeClock()
  val alarm = FakeAlarm()
  val poster = FakePoster()
  val page = FakePageHook()
  val logs = ArrayList<String>()
  var core = newCore()

  private fun newCore() = RemindCore(store, alarm, clock, poster, page) { logs.add(it) }

  fun restart(): RemindCore {
    core = newCore()
    return core
  }

  fun close() {
    root.deleteRecursively()
  }

  val dir: File get() = File(root, "remind")
  val stateFile: File get() = File(dir, "state-v1.json")

  fun bytes(): ByteArray? = stateFile.takeIf { it.isFile }?.readBytes()
  fun text(): String = String(bytes()!!, Charsets.UTF_8)
  fun doc(): JsonObj = SchedJson.parseText(text()) as JsonObj
  fun itemKeys(): List<String> = doc().obj("items")!!.keys()
  fun outcomes(): Map<String, RemindOutcome> =
    doc().obj("outcomes")!!.members.mapNotNull { (key, value) -> remindOutcome(key, value) }.associateBy { it.key }

  // "notified" or "missed:<reason>", or "held" while the item waits, or "gone".
  fun fate(key: String): String {
    val outcome = outcomes()[key]
    if (outcome != null) return outcome.state + (outcome.reason?.let { ":$it" } ?: "")
    return if (key in itemKeys()) "held" else "gone"
  }

  fun plant(text: String) {
    dir.mkdirs()
    stateFile.writeBytes(text.toByteArray(Charsets.UTF_8))
  }

  fun keptFiles(): List<File> =
    dir.listFiles { file -> file.name.startsWith("state-v1.json.kept-") }?.sortedBy { it.name } ?: emptyList()

  fun syncReply(vararg items: Spec, notify: Boolean = true) = core.sync(payloadText(items.toList(), notify))

  fun sync(vararg items: Spec, notify: Boolean = true): RemindSyncReply.Ok {
    val reply = syncReply(*items, notify = notify)
    assertTrue("sync refused " + (reply as? RemindSyncReply.Refused)?.code, reply is RemindSyncReply.Ok)
    return reply as RemindSyncReply.Ok
  }

  // The alarm fires with the `from` it was set with, and is used up.
  fun fire(): SetAlarm {
    val set = alarm.current!!
    alarm.current = null
    core.pass(RemindPass.ALARM, set.from)
    return set
  }

  fun postCount(key: String): Int = poster.posts.count { it.tag == key }

  fun snapshot() = Snapshot(bytes(), alarm.current, LinkedHashSet(poster.active), ArrayList(poster.posts))

  // What outlives a process death: the disk, the alarm and the notifications.
  fun restore(snapshot: Snapshot) {
    if (snapshot.file == null) stateFile.delete() else stateFile.writeBytes(snapshot.file)
    alarm.current = snapshot.alarm
    poster.active.clear()
    poster.active.addAll(snapshot.active)
    poster.posts.clear()
    poster.posts.addAll(snapshot.posts)
  }
}

// Fails one matching call, then none.
fun once(match: (String) -> Boolean = { true }): (String) -> Boolean {
  var done = false
  return { path ->
    if (!done && match(path)) {
      done = true
      true
    } else false
  }
}

// Fails the n-th matching call only.
fun nth(n: Int, match: (String) -> Boolean = { true }): (String) -> Boolean {
  var seen = 0
  return { path -> match(path) && ++seen == n }
}

val REMIND_DIR_ONLY: (String) -> Boolean = { it.endsWith("/remind") }
