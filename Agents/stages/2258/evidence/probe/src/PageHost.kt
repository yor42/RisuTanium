package dev.risu.n1probe

import android.annotation.SuppressLint
import android.content.Context
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import java.util.concurrent.atomic.AtomicInteger

class Counters {
    val ticks = AtomicInteger()
    val pingOk = AtomicInteger()
    val pingErr = AtomicInteger()
    val chunks = AtomicInteger()
    val jsLines = AtomicInteger()
    fun summary() = "ticks=${ticks.get()} ping_ok=${pingOk.get()} ping_err=${pingErr.get()} chunks=${chunks.get()} js=${jsLines.get()}"
}

/** Hosts the headless probe page in an unattached WebView. All methods must run on the main thread. */
class PageHost(private val ctx: Context) {
    val counters = Counters()
    private var webView: WebView? = null

    private inner class Bridge {
        @JavascriptInterface
        fun log(text: String) {
            counters.jsLines.incrementAndGet()
            when {
                text.startsWith("tick") -> counters.ticks.incrementAndGet()
                text.startsWith("ping ok") -> counters.pingOk.incrementAndGet()
                text.startsWith("ping err") -> counters.pingErr.incrementAndGet()
                text.startsWith("stream chunk") -> counters.chunks.incrementAndGet()
            }
            N1Log.log(ctx, "js", text)
            if (text.startsWith("stream end") || text.startsWith("stream err")) N1Log.log(ctx, "pss", "at=stream_end pss_kb=${N1Log.pssKb()}")
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun create(port: Int): Boolean {
        check(Looper.myLooper() == Looper.getMainLooper()) { "PageHost.create off main thread" }
        return try {
            val wv = WebView(ctx.applicationContext)
            wv.settings.javaScriptEnabled = true
            wv.settings.domStorageEnabled = true
            wv.addJavascriptInterface(Bridge(), "N1")
            wv.onResume()
            wv.resumeTimers()
            webView = wv
            N1Log.log(ctx, "webview_created", "port=$port pss_kb=${N1Log.pssKb()}")
            wv.loadUrl("file:///android_asset/probe.html?port=$port")
            true
        } catch (e: Throwable) {
            N1Log.log(ctx, "webview_create_failed", "ex=${e.javaClass.name} msg=${e.message}")
            false
        }
    }

    fun destroy() {
        val wv = webView ?: return
        webView = null
        try {
            wv.stopLoading()
            wv.destroy()
            N1Log.log(ctx, "webview_destroyed", counters.summary())
        } catch (e: Throwable) {
            N1Log.log(ctx, "webview_destroy_failed", "ex=${e.javaClass.name} msg=${e.message}")
        }
    }
}
