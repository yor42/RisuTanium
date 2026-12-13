package io.github.yor42.risutanium

import android.os.Build
import android.webkit.WebView
import android.webkit.WebViewRenderProcess
import android.webkit.WebViewRenderProcessClient
import androidx.annotation.RequiresApi

// One recorded stall event: a stall kind code and the reports the episode had raised.
data class StallEvent(val kind: Int, val reports: Int)

// Folds the WebView's repeated unresponsive callbacks into at most two events per hang: the first
// report, and the responsive-again with the episode's report count. Pure, so it is testable on the
// JVM. One instance per WebView; main thread only.
class StallTracker {
  private var active = false
  private var reports = 0

  // The event to record, or null for a repeat inside an episode already recorded.
  fun onUnresponsive(): StallEvent? {
    if (reports < Int.MAX_VALUE) reports++
    if (active) return null
    active = true
    return StallEvent(STALL_KIND_UNRESPONSIVE, 1)
  }

  // Ends the episode. An episode that began before the client was installed has no reports: 0.
  fun onResponsive(): StallEvent {
    val total = if (active) reports else 0
    active = false
    reports = 0
    return StallEvent(STALL_KIND_RESPONSIVE, total)
  }
}

// Reports only. It never terminates the renderer and takes no action on the view.
@RequiresApi(Build.VERSION_CODES.Q)
class RendererStallClient(
  private val tracker: StallTracker,
  private val record: (Int, Int) -> Unit
) : WebViewRenderProcessClient() {
  override fun onRenderProcessUnresponsive(view: WebView, renderer: WebViewRenderProcess?) {
    tracker.onUnresponsive()?.let { record(it.kind, it.reports) }
  }

  override fun onRenderProcessResponsive(view: WebView, renderer: WebViewRenderProcess?) {
    val event = tracker.onResponsive()
    record(event.kind, event.reports)
  }
}
