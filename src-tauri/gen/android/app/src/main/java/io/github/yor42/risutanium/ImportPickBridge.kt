package io.github.yor42.risutanium

import android.os.SystemClock
import android.webkit.JavascriptInterface

// Process-wide state that outlives a replaced activity object; every new page clears it, so a page never holds a token or URI of an earlier one.
object ImportPick {
  val capture = ImportPickCapture { SystemClock.elapsedRealtime() }
}

// The separate-object path, for a WebView without message-listener support. Any frame of the page can reach a legacy
// object, so a frame can replace the arm or read the captured URI string (not the file bytes); the listener path is
// answered for the main frame only.
class ImportPickBridge {
  @JavascriptInterface
  fun arm(token: String): Boolean = ImportPick.capture.arm(token)

  // "" when nothing is captured for the token.
  @JavascriptInterface
  fun take(token: String): String = ImportPick.capture.take(token) ?: ""
}
