package io.github.yor42.risutanium

import java.util.concurrent.Executors

// The page's `remind` requests (sync, ack, clear, askPermission), the permission question and the page hook.
// Plain Kotlin with no android imports; RemindAndroid supplies the process graph and MainActivity the
// question.
//
//   - Every core call runs on the one reminder worker, never on the main thread.
//   - A request that carries an id gets exactly one answer: `busy` when the worker did not accept it (nothing
//     was read or changed), `io` when the call threw.
//   - Replies and logs carry fixed codes only: never a reminder's text, key or conversation id.

const val REMIND_CODE_BUSY = "busy"

const val REMIND_LOG_BRIDGE = "remind-bridge"
const val REMIND_LOG_ASK = "remind-ask"
const val REMIND_LOG_LEGACY = "remind-legacy"

const val REMIND_CHANGED_SCRIPT = "window.__risuTaniumRemindChanged?.()"

class RemindGraph(val core: RemindCore, val worker: SchedWorker)

// One value per process, built on first use, also under concurrent first use.
class RemindOnce<T : Any> {
  private var built: T? = null

  @Synchronized
  fun get(build: () -> T): T = built ?: build().also { built = it }
}

fun remindWorker(log: (String) -> Unit): SchedWorker =
  ExecutorSchedWorker(Executors.newSingleThreadExecutor { task -> Thread(task, "remind-worker").apply { isDaemon = true } }, log)

// Builds the graph without reading or writing anything and without touching the notification channel.
fun remindGraph(
  fs: FsOps,
  noBackupDir: String,
  alarm: RemindAlarmPort,
  clock: RemindClock,
  poster: RemindPoster,
  page: RemindPageHook,
  log: (String) -> Unit
): RemindGraph = RemindGraph(RemindCore(RemindStore(fs, noBackupDir), alarm, clock, poster, page, log), remindWorker(log))

// The due time the alarm answers for. An absent or unreadable one reads as null, which the pass takes as now.
fun remindFrom(read: () -> Long): Long? = try {
  read().takeIf { it >= 0 }
} catch (e: Throwable) {
  null
}

// The page's live view, set by the activity; null while the process has no page.
object RemindPageLink {
  @Volatile
  var send: ((String) -> Unit)? = null
}

// `post` moves the call to the main thread, where the page may be called.
fun remindPageHook(post: (() -> Unit) -> Unit, link: () -> ((String) -> Unit)?, log: (String) -> Unit): RemindPageHook =
  object : RemindPageHook {
    override fun changed() {
      try {
        post {
          try {
            link()?.invoke(REMIND_CHANGED_SCRIPT)
          } catch (e: Throwable) {
            log(REMIND_LOG_PAGE)
          }
        }
      } catch (e: Throwable) {
        log(REMIND_LOG_PAGE)
      }
    }
  }

// Whether the flag "reminders asked for the permission" is set, and the durable store of it.
interface RemindAskFlags {
  fun asked(): Boolean

  // False when the flag was not stored.
  fun storeAsked(): Boolean
}

// The system question exists from API 33. It needs a resumed activity; elsewise nothing is decided and a
// later call asks.
fun remindAskStep(sdk: Int, granted: Boolean, resumed: Boolean, asked: Boolean): Boolean =
  sdk >= 33 && !granted && resumed && !asked

// The one question reminders ever ask. The flag is stored before the question is launched, so a flag that
// cannot be stored asks nothing.
fun askRemindPermission(
  sdk: Int,
  granted: () -> Boolean,
  resumed: () -> Boolean,
  flags: RemindAskFlags,
  prepare: () -> Unit,
  launch: () -> Unit,
  log: (String) -> Unit
) {
  try {
    prepare()
  } catch (e: Throwable) {
    log(REMIND_LOG_ASK)
  }
  try {
    if (!remindAskStep(sdk, granted(), resumed(), flags.asked())) return
    if (!flags.storeAsked()) return
    launch()
  } catch (e: Throwable) {
    log(REMIND_LOG_ASK)
  }
}

// What a `remind` request answers.
sealed class RemindResult {
  object Ok : RemindResult()
  class Synced(val reply: RemindSyncReply.Ok) : RemindResult()
  class Refused(val code: String) : RemindResult()
}

// The reply names its request's id and method (`remind.<method>`); success carries `ok:true`, failure
// `ok:false` and the code.
fun encodeRemindReply(id: Int, method: String, result: RemindResult): String {
  val head = "{\"id\":$id,\"method\":${jsonString("remind.$method")}"
  return when (result) {
    is RemindResult.Ok -> "$head,\"ok\":true}"
    is RemindResult.Refused -> "$head,\"ok\":false,\"code\":${jsonString(result.code)}}"
    is RemindResult.Synced -> {
      val pending = result.reply.pending.joinToString(",", "[", "]") { jsonString(it) }
      val outcomes = result.reply.outcomes.joinToString(",", "[", "]") { outcome ->
        val reason = outcome.reason?.let { ",\"reason\":${jsonString(it)}" } ?: ""
        "{\"key\":${jsonString(outcome.key)},\"state\":${jsonString(outcome.state)}$reason,\"at\":${outcome.at},\"slotAt\":${outcome.slotAt}}"
      }
      "$head,\"ok\":true,\"pending\":$pending,\"outcomes\":$outcomes,\"allowed\":${result.reply.allowed}}"
    }
  }
}

class RemindBridge(
  private val graph: () -> RemindGraph,
  // Called on the thread that runs the command, which is the main thread in the app.
  private val askPermission: () -> Unit,
  private val log: (String) -> Unit
) {
  // Never throws.
  fun run(command: BridgeCommand.RemindCommand, deliver: (String) -> Unit) {
    when (command) {
      is BridgeCommand.RemindSync -> request(command.id, "sync", deliver) { core ->
        when (val reply = core.sync(command.json)) {
          is RemindSyncReply.Ok -> RemindResult.Synced(reply)
          is RemindSyncReply.Refused -> RemindResult.Refused(reply.code)
        }
      }
      is BridgeCommand.RemindAck -> request(command.id, "ack", deliver) { core -> plain(core.ack(command.json)) }
      is BridgeCommand.RemindClear -> request(command.id, "clear", deliver) { core -> plain(core.clear()) }
      is BridgeCommand.RemindAskPermission -> {
        try {
          askPermission()
        } catch (e: Throwable) {
          log(REMIND_LOG_BRIDGE)
        }
        command.id?.let { answer(it, "askPermission", RemindResult.Ok, deliver) }
      }
      is BridgeCommand.RemindMalformed -> answer(command.id, command.method, RemindResult.Refused(REMIND_CODE_MALFORMED), deliver)
    }
  }

  private fun plain(reply: RemindReply): RemindResult = when (reply) {
    is RemindReply.Ok -> RemindResult.Ok
    is RemindReply.Refused -> RemindResult.Refused(reply.code)
  }

  private fun request(id: Int, method: String, deliver: (String) -> Unit, body: (RemindCore) -> RemindResult) {
    val queued = try {
      val current = graph()
      current.worker.post {
        val result = try {
          body(current.core)
        } catch (e: Throwable) {
          log(REMIND_LOG_BRIDGE)
          RemindResult.Refused(REMIND_CODE_IO)
        }
        answer(id, method, result, deliver)
      }
    } catch (e: Throwable) {
      false
    }
    if (!queued) {
      log(REMIND_LOG_BRIDGE)
      answer(id, method, RemindResult.Refused(REMIND_CODE_BUSY), deliver)
    }
  }

  private fun answer(id: Int, method: String, result: RemindResult, deliver: (String) -> Unit) {
    try {
      deliver(encodeRemindReply(id, method, result))
    } catch (e: Throwable) {
      log(REMIND_LOG_BRIDGE)
    }
  }
}

// A page without the message channel cannot reach the reminders, so the native copy is cleared when such a
// page is created. Never throws.
fun clearRemindForLegacy(graph: () -> RemindGraph, log: (String) -> Unit) {
  try {
    val current = graph()
    val queued = current.worker.post {
      try {
        if (current.core.clear() is RemindReply.Refused) log(REMIND_LOG_LEGACY)
      } catch (e: Throwable) {
        log(REMIND_LOG_LEGACY)
      }
    }
    if (!queued) log(REMIND_LOG_LEGACY)
  } catch (e: Throwable) {
    log(REMIND_LOG_LEGACY)
  }
}
