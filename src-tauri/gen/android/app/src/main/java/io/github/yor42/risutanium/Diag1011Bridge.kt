package io.github.yor42.risutanium

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONObject

// DIAG-1011 (claude/1011-slice0 only, MC-5431): reverted with the diag code before any PR (MC-5430).
// The arm and the wake lock live here, process-wide, so a recreated WebView (a new bridge instance)
// can neither orphan the lock nor lose the arm. Everything except the read of the published fields
// runs on the main thread.
object Diag1011State {
  private const val TAG = "Diag1011"
  private const val WAKE_LOCK_TAG = "risutanium:diag1011"
  private const val WAKE_LOCK_TIMEOUT_MS = 30L * 60L * 1000L

  @Volatile private var arm = "none"
  @Volatile private var fgsRequested = false
  @Volatile private var wakeLockHeld = false
  private var wakeLock: PowerManager.WakeLock? = null

  // Main thread only. An fgs arm always launches the service again, even when the arm is unchanged:
  // the page's own boot-time stop may have ended the earlier one, and a launch is idempotent.
  fun apply(context: Context, name: String, policy: DiagArm) {
    if (policy.fgs) {
      try {
        KeepAliveService.launch(context, KeepAliveService.intentFor(context, "Diag 1011", ""))
        fgsRequested = true
      } catch (error: Exception) {
        fgsRequested = false
        Log.w(TAG, "keep-alive service start refused", error)
      }
    } else {
      fgsRequested = false
      try {
        KeepAliveService.stop(context)
      } catch (error: Exception) {
        Log.w(TAG, "keep-alive service stop failed", error)
      }
    }
    if (policy.wakeLock) {
      acquire(context)
    } else {
      release()
    }
    arm = name
  }

  private fun acquire(context: Context) {
    val held = wakeLock
    if (held != null && held.isHeld) {
      wakeLockHeld = true
      return
    }
    try {
      val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      val lock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, WAKE_LOCK_TAG)
      lock.setReferenceCounted(false)
      lock.acquire(WAKE_LOCK_TIMEOUT_MS)
      wakeLock = lock
      wakeLockHeld = lock.isHeld
    } catch (error: Exception) {
      wakeLockHeld = false
      Log.w(TAG, "wake lock not acquired", error)
    }
  }

  private fun release() {
    try {
      wakeLock?.let { if (it.isHeld) it.release() }
    } catch (error: Exception) {
      Log.w(TAG, "wake lock release failed", error)
    }
    wakeLock = null
    wakeLockHeld = false
  }

  // fgsRequested is NOT liveness: the service may have ended since the request. Only
  // `dumpsys activity services io.github.yor42.risutanium` proves it is alive.
  fun stateJson(): String =
    JSONObject()
      .put("arm", arm)
      .put("wakeLockHeld", wakeLock?.isHeld == true)
      .put("fgsRequested", fgsRequested)
      .toString()
}

// Exposed to the page as window.__risuDiag1011. Kept by name in proguard-rules.pro. It only
// delegates to Diag1011State and holds the application context, never the activity.
class Diag1011Bridge(private val appContext: Context) {
  private val mainHandler = Handler(Looper.getMainLooper())

  // Returns false for an unknown name, which changes nothing.
  @JavascriptInterface
  fun arm(name: String): Boolean {
    val policy = parseDiagArm(name) ?: return false
    mainHandler.post { Diag1011State.apply(appContext, name, policy) }
    return true
  }

  @JavascriptInterface
  fun state(): String = Diag1011State.stateJson()
}