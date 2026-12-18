package dev.risu.n1probe

import android.content.Context
import android.os.Debug
import android.os.Process
import android.os.SystemClock
import android.util.Log
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

object N1Log {
    private val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.US)
    private val lock = Any()
    private const val CFG = "n1probe_cfg"
    private const val DEFAULT_PORT = 6340

    // Best-effort HTTP sink: one daemon thread, bounded queue, oldest-first drop when full.
    private val sink = ThreadPoolExecutor(1, 1, 0L, TimeUnit.SECONDS, ArrayBlockingQueue<Runnable>(1000),
        { r -> Thread(r, "n1sink").apply { isDaemon = true } }, ThreadPoolExecutor.DiscardPolicy())

    fun port(ctx: Context): Int =
        ctx.applicationContext.getSharedPreferences(CFG, Context.MODE_PRIVATE).getInt("port", DEFAULT_PORT)

    fun setPort(ctx: Context, port: Int) {
        ctx.applicationContext.getSharedPreferences(CFG, Context.MODE_PRIVATE).edit().putInt("port", port).commit()
    }

    fun pssKb(): Long = try { Debug.getPss() } catch (_: Throwable) { -1L }

    fun log(ctx: Context, evt: String, kv: String = "") {
        val wall = synchronized(lock) { fmt.format(Date()) }
        val line = "wall=$wall elapsed=${SystemClock.elapsedRealtime()} pid=${Process.myPid()} evt=$evt" +
            (if (kv.isEmpty()) "" else " $kv")
        Log.i("N1PROBE", line)
        try {
            synchronized(lock) {
                File(ctx.applicationContext.filesDir, "events.log").appendText(line + "\n")
            }
        } catch (_: Exception) {
        }
        try {
            val port = port(ctx)
            sink.execute { post(port, line) }
        } catch (_: Throwable) {
        }
    }

    private fun post(port: Int, line: String) {
        try {
            val c = URL("http://127.0.0.1:$port/log").openConnection() as HttpURLConnection
            c.connectTimeout = 2000
            c.readTimeout = 2000
            c.requestMethod = "POST"
            c.doOutput = true
            c.setRequestProperty("Content-Type", "text/plain; charset=utf-8")
            c.outputStream.use { it.write(line.toByteArray(Charsets.UTF_8)) }
            c.responseCode
            c.disconnect()
        } catch (_: Throwable) {
        }
    }

    /** Waits up to timeoutMs for queued sink posts to drain (used before a self-kill). */
    fun flush(timeoutMs: Long) {
        try {
            val f = sink.submit { }
            f.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (_: Throwable) {
        }
    }

    fun tail(ctx: Context, n: Int): String {
        val f = File(ctx.applicationContext.filesDir, "events.log")
        if (!f.exists()) return "(no events yet)"
        return f.readLines().takeLast(n).joinToString("\n")
    }
}
