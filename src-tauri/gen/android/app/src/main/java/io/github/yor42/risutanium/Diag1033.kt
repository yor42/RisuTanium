package io.github.yor42.risutanium

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

// DIAG-1033 (claude/1033-spike only, throwaway, never merges): measures the order of the page's arm
// and the chooser launch, and what the chooser's result carries. Process-wide so a recreated
// WebView or activity neither loses the log nor the capture.
object Diag1033 {
  private const val TAG = "Diag1033"
  private const val MAX_LINES = 500
  private const val GET_CONTENT = Intent.ACTION_GET_CONTENT

  private val lock = Any()
  private val lines = ArrayDeque<String>()
  private var firstIndex = 0

  // Guarded by lock.
  private var armedToken: String? = null
  private var pendingArm = false
  private var pendingArmNs = 0L
  private var lastGetContentCode = -1
  private var lastUnboundLaunchNs = 0L
  private var capturedUri: String? = null
  private var capturedCode = -1
  private var capturedPresent = false

  fun log(kind: String, build: JSONObject.() -> Unit = {}) {
    val obj = JSONObject()
    obj.put("t", SystemClock.elapsedRealtimeNanos())
    obj.put("kind", kind)
    obj.put("thread", Thread.currentThread().name)
    obj.build()
    val line = obj.toString()
    Log.i(TAG, line)
    synchronized(lock) {
      lines.addLast(line)
      while (lines.size > MAX_LINES) {
        lines.removeFirst()
        firstIndex++
      }
    }
  }

  fun events(sinceIndex: Int): String {
    val out = JSONArray()
    synchronized(lock) {
      lines.forEachIndexed { i, line ->
        if (firstIndex + i >= sinceIndex) {
          out.put(JSONObject(line).put("i", firstIndex + i))
        }
      }
    }
    return out.toString()
  }

  fun clear() {
    synchronized(lock) {
      lines.clear()
      firstIndex = 0
    }
  }

  // Bridge thread: the arm's arrival.
  fun armArrived(token: String) {
    synchronized(lock) { armedToken = token }
    log("arm-bridge") { put("token", token) }
  }

  // Main thread: the arm becomes pending.
  fun armOnMain(token: String) {
    val now = SystemClock.elapsedRealtimeNanos()
    var inverted = 0L
    synchronized(lock) {
      pendingArm = true
      pendingArmNs = now
      capturedPresent = false
      capturedUri = null
      if (lastUnboundLaunchNs != 0L) inverted = now - lastUnboundLaunchNs
      lastUnboundLaunchNs = 0L
    }
    log("arm-main") { put("token", token); put("msSinceUnboundLaunch", inverted / 1_000_000.0) }
  }

  // Called from the startActivityForResult override, on whichever thread the launcher used.
  fun launch(intent: Intent, requestCode: Int) {
    val action = try { intent.action } catch (error: Exception) { null }
    val now = SystemClock.elapsedRealtimeNanos()
    var pending: Boolean
    var deltaMs = -1.0
    synchronized(lock) {
      pending = pendingArm
      if (action == GET_CONTENT) {
        lastGetContentCode = requestCode
        if (pendingArm) {
          deltaMs = (now - pendingArmNs) / 1_000_000.0
          pendingArm = false
        } else {
          lastUnboundLaunchNs = now
        }
      }
    }
    log("launch") {
      put("requestCode", requestCode)
      put("action", action ?: JSONObject.NULL)
      put("armPending", pending)
    }
    if (action == GET_CONTENT) {
      if (pending) log("bind") { put("requestCode", requestCode); put("deltaMs", deltaMs) }
      else log("launch-before-arm") { put("requestCode", requestCode) }
    }
  }

  // Called after checkedActivityResult, before super.onActivityResult.
  fun result(requestCode: Int, resultCode: Int, checked: Intent?) {
    val uri: String? = try {
      checked?.data?.toString()
        ?: checked?.clipData?.let { if (it.itemCount == 1) it.getItemAt(0).uri?.toString() else null }
    } catch (error: Exception) {
      null
    }
    var matches: Boolean
    synchronized(lock) {
      matches = requestCode == lastGetContentCode
      if (matches) {
        capturedUri = uri
        capturedCode = requestCode
        capturedPresent = uri != null
      }
    }
    log("result") {
      put("requestCode", requestCode)
      put("resultCode", resultCode)
      put("matchesGetContent", matches)
      put("uri", uri ?: JSONObject.NULL)
      put("clipItems", checked?.clipData?.itemCount ?: -1)
    }
  }

  fun newPage() {
    synchronized(lock) {
      pendingArm = false
      armedToken = null
      capturedPresent = false
      capturedUri = null
    }
    log("newpage")
  }

  fun take(token: String): String {
    synchronized(lock) {
      if (token != armedToken || !capturedPresent) return ""
      val out = JSONObject().put("uri", capturedUri).put("requestCode", capturedCode).toString()
      capturedPresent = false
      capturedUri = null
      return out
    }
  }
}

// Exposed to the page as window.__risuDiag1033. Kept by name in proguard-rules.pro.
class Diag1033Bridge(private val appContext: Context) {
  private val mainHandler = Handler(Looper.getMainLooper())

  @JavascriptInterface
  fun arm(token: String) {
    Diag1033.armArrived(token)
    mainHandler.post { Diag1033.armOnMain(token) }
  }

  @JavascriptInterface
  fun take(token: String): String = Diag1033.take(token)

  @JavascriptInterface
  fun events(sinceIndex: Int): String = Diag1033.events(sinceIndex)

  @JavascriptInterface
  fun clear() = Diag1033.clear()
}
