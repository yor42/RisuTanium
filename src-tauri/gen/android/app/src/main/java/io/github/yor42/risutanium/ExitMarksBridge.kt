package io.github.yor42.risutanium

import android.os.SystemClock
import android.util.Log
import android.webkit.JavascriptInterface

// Exposed to every frame as window.__risuTaniumExitMarks. The one method only writes a call mark into
// the exit record and returns nothing: no record data ever leaves through this object (MC-10272).
// The bridge mode is the app's own choice for this process, given at construction and never readable or settable from the page.
// Kept by name in proguard-rules.pro. WebView calls it on a bridge thread; it holds no mutable state, reads
// both clocks itself and contains every Throwable, so a failing record never reaches the page.
class ExitMarksBridge(private val mode: BridgeMode) {
  @JavascriptInterface
  fun mark(call: Int, kind: Int, used: Double, limit: Double) {
    try {
      ExitRecorder.mark(System.currentTimeMillis(), SystemClock.elapsedRealtime(), call, kind, used, limit, mode)
    } catch (error: Throwable) {
      try {
        Log.w("ExitMarksBridge", "mark failed", error)
      } catch (_: Throwable) {
      }
    }
  }
}
