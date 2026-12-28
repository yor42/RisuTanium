package io.github.yor42.risutanium

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface

// Exposed to the page as window.__risuTaniumKeepScreenOn. Kept by name in proguard-rules.pro. The page holds it for the
// length of a backup restore or a Sync and clears it when that ends. WebView calls this on a bridge thread, so the change
// is posted to the main thread, where the window may be touched.
class KeepScreenOnBridge(private val onChange: (Boolean) -> Unit) {
  private val mainHandler = Handler(Looper.getMainLooper())

  @JavascriptInterface
  fun set(on: Boolean) {
    mainHandler.post { onChange(on) }
  }
}
