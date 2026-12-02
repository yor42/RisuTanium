package io.github.yor42.risutanium

import android.os.SystemClock
import android.webkit.JavascriptInterface

// Process-wide state that outlives a replaced activity object; every new page clears it, so a page never holds a token or URI of an earlier one.
object ImportPick {
  val capture = ImportPickCapture { SystemClock.elapsedRealtime() }
}

// The separate-object path, for a WebView without message-listener support. Any frame of the page can reach a legacy
// object, so a frame can replace the arm or read the captured URI strings; whether a frame can also load their bytes is
// not verified. The listener path is answered for the main frame only. The capture is a parameter so JVM tests can drive
// the object without the process-wide one.
class ImportPickBridge(private val capture: ImportPickCapture = ImportPick.capture) {
  @JavascriptInterface
  fun arm(token: String): Boolean = capture.arm(token)

  // "" when nothing is captured for the token.
  @JavascriptInterface
  fun take(token: String): String = capture.take(token) ?: ""

  // Every captured link for the token as JSON array text, the same array the channel reply carries; "[]" when nothing
  // is captured.
  @JavascriptInterface
  fun takeAll(token: String): String = encodeImportPickUris(capture.takeAll(token))
}
