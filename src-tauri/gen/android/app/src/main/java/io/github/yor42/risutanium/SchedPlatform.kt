package io.github.yor42.risutanium

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.system.Os
import android.system.OsConstants
import android.util.Base64
import android.util.Log
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.ProcessLifecycleOwner
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

// The platform side of the scheduled-run host: ports, job ids and specs, the production file system, the
// worker and the thin Android classes. The ports and specs are plain Kotlin so the JVM tests drive the
// logic in SchedRearm and SchedExecutor with fakes; the Android shells below only translate.
//
//   - Main source uses API 24 classes only (minSdk 24, no library desugaring): no JDK 8 date-time classes
//     and no JDK 8 Base64. The day key is Calendar based (SchedClock), base64 is the platform decoder.
//   - Every Android entry point contains every Throwable and logs a fixed code, never a message.
//   - A job spec carries no override deadline: a deadline under 15 minutes with a network constraint makes
//     JobInfo.Builder.build() throw for targetSdk above 34.

object HostJobIds {
  const val SCHED_RUN = 23031

  // Reserved for the reminder jobs.
  const val RESERVED_FIRST = 23100
  const val RESERVED_LAST = 23199
}

// The first level at which an expedited job is attempted. A refusal falls back to the plain job.
const val SCHED_EXPEDITED_MIN_SDK = 31

const val SCHED_LOG_WORKER = "sched-worker"
const val SCHED_LOG_RECEIVER = "sched-receiver"
const val SCHED_LOG_REGISTRY = "sched-registry"
const val SCHED_LOG_REARM = "sched-rearm"
const val SCHED_LOG_PORT = "sched-port"
const val SCHED_LOG_JOB_START = "sched-job-start"
const val SCHED_LOG_JOB_STOP = "sched-job-stop"
const val SCHED_LOG_JOB_BODY = "sched-job-body"
const val SCHED_LOG_OBSERVER = "sched-observer"

class JobSpec(
  val id: Int,
  val expedited: Boolean,
  val networkAny: Boolean = true,
  val persisted: Boolean = false,
  val hasExtras: Boolean = false,
  val overrideDeadlineMs: Long? = null
)

// Expedited only from SCHED_EXPEDITED_MIN_SDK on; every spec is network ANY, not persisted, has no extras
// and no override deadline.
fun jobSpecFor(sdk: Int, expedited: Boolean): JobSpec =
  JobSpec(HostJobIds.SCHED_RUN, expedited && sdk >= SCHED_EXPEDITED_MIN_SDK)

interface AlarmPort {
  fun set(atMs: Long)
  fun cancel()
}

interface JobPort {
  // True while the scheduler still tracks the id: pending, running or finished and not yet retired.
  fun isTracked(id: Int): Boolean

  // True when the scheduler accepted the job.
  fun schedule(spec: JobSpec): Boolean

  fun cancel(id: Int)
}

// The single sched worker. post answers false when the task could not be queued.
interface SchedWorker {
  fun post(task: () -> Unit): Boolean
}

class ExecutorSchedWorker(private val executor: ExecutorService, private val log: (String) -> Unit) : SchedWorker {
  override fun post(task: () -> Unit): Boolean = try {
    executor.execute {
      try {
        task()
      } catch (e: Throwable) {
        log(SCHED_LOG_WORKER)
      }
    }
    true
  } catch (e: Throwable) {
    log(SCHED_LOG_WORKER)
    false
  }

  companion object {
    fun single(log: (String) -> Unit): ExecutorSchedWorker =
      ExecutorSchedWorker(Executors.newSingleThreadExecutor { task -> Thread(task, "sched-worker").apply { isDaemon = true } }, log)
  }
}

// The production FsOps over java.io; the directory fsync is supplied (AndroidDirSync on a device).
class FileFsOps(private val dirSync: (String) -> Unit) : FsOps {
  override fun read(path: String): ByteArray? {
    val file = File(path)
    return if (file.exists()) file.readBytes() else null
  }

  override fun writeSynced(path: String, bytes: ByteArray) {
    FileOutputStream(path).use { out ->
      out.write(bytes)
      out.flush()
      out.fd.sync()
    }
  }

  override fun rename(from: String, to: String) {
    if (!File(from).renameTo(File(to))) throw IOException("rename")
  }

  override fun syncDir(path: String) = dirSync(path)

  override fun exists(path: String): Boolean = File(path).exists()

  override fun mkdir(path: String) {
    val dir = File(path)
    if (!dir.mkdir() && !dir.isDirectory) throw IOException("mkdir")
  }
}

object AndroidDirSync {
  fun sync(path: String) {
    val fd = Os.open(path, OsConstants.O_RDONLY, 0)
    try {
      Os.fsync(fd)
    } finally {
      Os.close(fd)
    }
  }
}

// Strict decoding is checked by the entry validator; a text the platform decoder rejects reads as null.
fun androidBase64(text: String): ByteArray? = try {
  Base64.decode(text, Base64.NO_WRAP)
} catch (e: IllegalArgumentException) {
  null
}

// Posts the work to the worker and finishes the broadcast exactly once when the work ends, whatever
// happens. Never throws.
object SchedReceiverFlow {
  fun run(post: (() -> Unit) -> Boolean, finish: () -> Unit, log: (String) -> Unit, task: () -> Unit) {
    val finished = AtomicBoolean(false)
    fun finishOnce() {
      if (!finished.compareAndSet(false, true)) return
      try {
        finish()
      } catch (e: Throwable) {
        log(SCHED_LOG_RECEIVER)
      }
    }
    val posted = try {
      post {
        try {
          task()
        } catch (e: Throwable) {
          log(SCHED_LOG_RECEIVER)
        } finally {
          finishOnce()
        }
      }
    } catch (e: Throwable) {
      false
    }
    if (!posted) {
      log(SCHED_LOG_RECEIVER)
      finishOnce()
    }
  }
}

// The app's visibility as the job reads it. `visible` follows the process lifecycle's STARTED state; the
// callbacks run on the main thread, post a re-arm and never take a lock.
class SchedVisibility(private val post: (RearmReason) -> Unit, private val log: (String) -> Unit) {
  @Volatile
  var visible: Boolean = false
    private set

  private val observed = AtomicBoolean(false)

  // True for the first caller only: the observer is registered once per process.
  fun claimObservation(): Boolean = observed.compareAndSet(false, true)

  // addObserver replays only up to the current state, so the current state is read first.
  fun seed(startedNow: Boolean) {
    visible = startedNow
  }

  fun onStart() {
    try {
      visible = true
      post(RearmReason.VISIBLE)
    } catch (e: Throwable) {
      log(SCHED_LOG_OBSERVER)
    }
  }

  fun onStop() {
    try {
      visible = false
      post(RearmReason.HIDE)
    } catch (e: Throwable) {
      log(SCHED_LOG_OBSERVER)
    }
  }
}

// Everything one process needs, built once on first touch with no I/O.
class SchedGraph(
  val state: SchedState,
  val worker: SchedWorker,
  val rearm: SchedRearm,
  val host: SchedJobHost,
  val visibility: SchedVisibility
) {
  fun post(reason: RearmReason): Boolean = worker.post { rearm.rearm(reason) }
}

// Entry for the alarm and the job: the intent of the alarm is explicit, immutable and carries a data URI
// only; the request code is opaque.
object SchedAlarmSpec {
  const val REQUEST_CODE = 0
  const val DATA_URI = "risutanium-sched:alarm"
}

class AndroidAlarmPort(private val context: Context) : AlarmPort {
  private val manager: AlarmManager? get() = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager

  private fun target(): Intent =
    Intent(context, SchedAlarmReceiver::class.java).setData(Uri.parse(SchedAlarmSpec.DATA_URI))

  private fun intent(): PendingIntent = PendingIntent.getBroadcast(
    context,
    SchedAlarmSpec.REQUEST_CODE,
    target(),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  )

  override fun set(atMs: Long) {
    manager?.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, intent())
  }

  // FLAG_NO_CREATE: a cancel with no alarm set registers no PendingIntent record; null means nothing to cancel.
  override fun cancel() {
    val existing = PendingIntent.getBroadcast(
      context,
      SchedAlarmSpec.REQUEST_CODE,
      target(),
      PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
    ) ?: return
    manager?.cancel(existing)
  }
}

class AndroidJobPort(private val context: Context) : JobPort {
  private val scheduler: JobScheduler? get() = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler

  override fun isTracked(id: Int): Boolean = scheduler?.getPendingJob(id) != null

  override fun schedule(spec: JobSpec): Boolean {
    val manager = scheduler ?: return false
    val builder = JobInfo.Builder(spec.id, ComponentName(context, SchedJobService::class.java))
    if (spec.networkAny) builder.setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
    builder.setPersisted(spec.persisted)
    if (spec.expedited && Build.VERSION.SDK_INT >= SCHED_EXPEDITED_MIN_SDK) builder.setExpedited(true)
    return manager.schedule(builder.build()) == JobScheduler.RESULT_SUCCESS
  }

  override fun cancel(id: Int) {
    scheduler?.cancel(id)
  }
}

object SchedAndroid {
  private const val TAG = "SchedHost"

  @Volatile
  private var built: SchedGraph? = null

  fun log(code: String) {
    try {
      Log.w(TAG, code)
    } catch (e: Throwable) {
      // A failing log never reaches the caller.
    }
  }

  @Synchronized
  fun graph(context: Context): SchedGraph {
    built?.let { return it }
    val app = context.applicationContext
    val sdk = Build.VERSION.SDK_INT
    // The sender reads `visible` only when a send needs it, after the visibility object below exists; until
    // then the page counts as visible, so nothing is posted.
    val visibilityRef = AtomicReference<SchedVisibility?>(null)
    SchedProcess.configure {
      schedStateWith(
        FileFsOps { path -> AndroidDirSync.sync(path) },
        FileOutboxFs { path -> AndroidDirSync.sync(path) },
        app.noBackupFilesDir.path.replace('\\', '/'),
        ::androidBase64,
        SchedWiring(
          { SchedVault { envelope -> VaultService.shared.policy.unwrap(envelope) } },
          { visibilityRef.get()?.visible ?: true },
          SchedNotifier(app),
          UrlConnectionTransport(),
          { code -> log(code) }
        )
      )
    }
    val state = SchedProcess.state() ?: throw IllegalStateException("no sched state")
    val logger: (String) -> Unit = { code -> log(code) }
    val worker = ExecutorSchedWorker.single(logger)
    val rearm = SchedRearm(state, AndroidAlarmPort(app), AndroidJobPort(app), sdk, logger)
    val post: (RearmReason) -> Unit = { reason -> worker.post { rearm.rearm(reason) } }
    val visibility = SchedVisibility(post, logger)
    visibilityRef.set(visibility)
    val executor = SchedExecutor(state, { visibility.visible }, sdk, logger)
    val host = SchedJobHost(state, executor, post, logger)
    return SchedGraph(state, worker, rearm, host, visibility).also { built = it }
  }

  // Runs one re-arm on the calling thread, which must be the sched worker.
  fun rearmInline(context: Context, reason: RearmReason) {
    graph(context).rearm.rearm(reason)
  }

  // Idempotent; main thread only. Registers the process lifecycle observer that feeds `visible`.
  fun observeVisibility(context: Context) {
    try {
      val graph = graph(context)
      if (!graph.visibility.claimObservation()) return
      val lifecycle = ProcessLifecycleOwner.get().lifecycle
      graph.visibility.seed(lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED))
      lifecycle.addObserver(
        LifecycleEventObserver { _, event ->
          when (event) {
            Lifecycle.Event.ON_START -> graph.visibility.onStart()
            Lifecycle.Event.ON_STOP -> graph.visibility.onStop()
            else -> Unit
          }
        }
      )
    } catch (e: Throwable) {
      log(SCHED_LOG_OBSERVER)
    }
  }
}
