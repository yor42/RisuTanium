package io.github.yor42.risutanium

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.Process
import android.os.SystemClock
import android.util.Log
import androidx.annotation.RequiresApi
import java.io.File
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

private const val TAG = "ExitRecord"

// The process-wide exit record: the Android side of the store. Every OS, Context and clock call is
// made here, before the worker is called, and never under the store's lock. The object holds no lock
// and its initializer does no I/O and makes no OS call. Every entry point contains every Throwable:
// a failing diagnostics record must never reach a start, the JavaBridge thread or a loss.
object ExitRecorder {
  private val started = AtomicBoolean(false)

  @Volatile private var worker: ExitRecordWorker? = null
  @Volatile private var initFailure: String? = null

  // Idempotent. Builds the store and posts the one exit-reason ingest of the process. Callers
  // run it before anything else uses the recorder.
  fun startProcess(context: Context) {
    try {
      if (!started.compareAndSet(false, true)) return
      val app = context.applicationContext
      val dir = File(app.noBackupFilesDir, "exit-record")
      val executor = Executors.newSingleThreadExecutor { task ->
        Thread(task, "exit-record").apply { isDaemon = true }
      }
      val created = ExitRecordWorker(executor, ExitRecordStore(dir)) { message, error -> Log.w(TAG, message, error) }
      worker = created
      val manager = app.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
      val pkg = app.packageName
      created.ingest(
        { if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) null else lowMemoryReportSupported() }
      ) { if (manager == null) null else fetchExits(manager, pkg) }
    } catch (error: Throwable) {
      initFailure = error.javaClass.simpleName
      try {
        Log.w(TAG, "start failed", error)
      } catch (_: Throwable) {
      }
    }
  }

  // Null below API 30, where the OS keeps no exit list.
  private fun fetchExits(manager: ActivityManager, pkg: String): List<ExitRow>? =
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) null else historicalExits(manager, pkg)

  @RequiresApi(Build.VERSION_CODES.R)
  private fun historicalExits(manager: ActivityManager, pkg: String): List<ExitRow> =
    manager.getHistoricalProcessExitReasons(pkg, 0, EXITS_CAP).map {
      ExitRow(
        t = it.timestamp, pid = it.pid, reason = it.reason, status = it.status, importance = it.importance,
        proc = it.processName ?: "", desc = it.description ?: "", pss = it.pss, rss = it.rss
      )
    }

  @RequiresApi(Build.VERSION_CODES.R)
  private fun lowMemoryReportSupported(): Boolean = ActivityManager.isLowMemoryKillReportSupported()

  // Called under the renderer-loss path: the loss row is written and synced before this returns.
  fun appendLoss(
    context: Context,
    didCrash: Boolean,
    action: RendererLossAction?,
    crashLoop: Boolean?,
    foreground: Boolean?,
    durable: Boolean,
    okBefore: Boolean
  ) {
    try {
      val target = worker ?: return
      val wall = System.currentTimeMillis()
      val elapsed = SystemClock.elapsedRealtime()
      val pid = Process.myPid()
      val info = ActivityManager.MemoryInfo()
      val manager = context.applicationContext.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
      manager?.getMemoryInfo(info)
      val memory = manager != null
      target.loss(
        LossInput(
          t = wall, e = elapsed, pid = pid, crash = didCrash, lowMem = if (memory) info.lowMemory else null,
          action = action, loop = crashLoop, fg = foreground, dur = durable, okb = okBefore,
          av = if (memory) info.availMem else null, tot = if (memory) info.totalMem else null,
          thr = if (memory) info.threshold else null
        )
      )
    } catch (error: Throwable) {
      try {
        Log.w(TAG, "loss not recorded", error)
      } catch (_: Throwable) {
      }
    }
  }

  // The caller reads both clocks; a no-op before startProcess.
  fun mark(wall: Long, elapsed: Long, call: Int, kind: Int, used: Double, limit: Double, bm: BridgeMode?) {
    try {
      worker?.mark(wall, elapsed, call, kind, used, limit, bm)
    } catch (error: Throwable) {
      try {
        Log.w(TAG, "mark not recorded", error)
      } catch (_: Throwable) {
      }
    }
  }

  // The caller reads both clocks; a no-op before startProcess. The write happens on the worker's thread.
  fun stall(kind: Int, reports: Int) {
    try {
      worker?.stall(StallInput(System.currentTimeMillis(), SystemClock.elapsedRealtime(), kind, reports))
    } catch (error: Throwable) {
      try {
        Log.w(TAG, "stall not recorded", error)
      } catch (_: Throwable) {
      }
    }
  }

  // Delivers the view text on the worker's thread; always delivers something.
  fun render(header: String, tz: TimeZone, deliver: (String) -> Unit) {
    try {
      val target = worker
      if (target == null) {
        deliver(header + "\nrecord unavailable: " + (initFailure ?: "not started"))
      } else {
        target.render(header, tz, deliver)
      }
    } catch (error: Throwable) {
      try {
        deliver(header + "\nrecord unavailable: " + error.javaClass.simpleName)
      } catch (_: Throwable) {
      }
    }
  }
}
