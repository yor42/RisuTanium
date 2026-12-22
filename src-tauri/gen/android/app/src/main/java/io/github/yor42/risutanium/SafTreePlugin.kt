package io.github.yor42.risutanium

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors
import org.json.JSONObject

// The Tauri face of the saf-tree adapter, and the only file that names a Tauri type. It forwards each
// command to SafTreeOps and holds no policy. The page cannot reach it: no ACL entry names it, the Rust
// handler refuses page invokes, and nothing here is exposed to the WebView. Wry delivers commands on the
// main looper, so every provider call runs on this plugin's own single worker thread; each one settles
// its invoke exactly once, whatever the task throws. The picker is the one command that does not use the
// worker: it only starts the activity and settles in the result callback, which has no side effect.
// Invariant (S3-I11): every provider call of a tree runs on that one FIFO worker, so a hash or a preview
// queued after a late truncate or write observes it. A worker pool or a second provider route would need
// the late-landing analysis of the write path redone.
@TauriPlugin
class SafTreePlugin(activity: Activity) : Plugin(activity) {
  private val ops = SafTreeOps(activity.applicationContext)

  private val worker = Executors.newSingleThreadExecutor { task ->
    Thread(task, "saf-tree").apply { isDaemon = true }
  }

  @Command
  fun noBackupDir(invoke: Invoke) = onWorker(invoke) { ops.noBackupDir() }

  @Command
  fun pick(invoke: Invoke) {
    try {
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
        Intent.FLAG_GRANT_READ_URI_PERMISSION or
          Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
          Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
          Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
      )
      val requested = try { invoke.getArgs().getString("initialUri") } catch (_: Throwable) { null }
      intent.putExtra(SafTreePolicy.EXTRA_INITIAL_URI, Uri.parse(SafTreePolicy.initialUriFor(requested)))
      startActivityForResult(invoke, intent, "pickResult")
    } catch (error: Throwable) {
      settle(invoke) { it.reject(SafTreePolicy.kindFor(error)) }
    }
  }

  // Reads the result and replies. It takes no grant and touches no provider: Rust examines the string
  // first and then asks for takePersistable.
  @ActivityCallback
  fun pickResult(invoke: Invoke, result: ActivityResult) {
    settle(invoke) { settler ->
      SafTreePolicy.complete({
        val data = result.data
        when (val outcome = SafTreePolicy.pickOutcome(result.resultCode, data?.data?.toString(), data?.flags ?: 0)) {
          is SafTreePolicy.PickOutcome.Cancelled -> JSONObject().put("cancelled", true).toString()
          is SafTreePolicy.PickOutcome.Picked -> {
            val uri = SafTreePolicy.asciiEscape(outcome.uri) ?: throw IllegalStateException("uri has no ascii form")
            JSONObject().put("uri", uri).put("flags", outcome.flags).toString()
          }
          is SafTreePolicy.PickOutcome.Failed -> throw IllegalStateException(outcome.kind)
        }
      }, settler)
    }
  }

  @Command
  fun takePersistable(invoke: Invoke) = onWorker(invoke) { ops.takePersistable(it.getString("uri")) }

  @Command
  fun releasePersistable(invoke: Invoke) = onWorker(invoke) { ops.releasePersistable(it.getString("uri")) }

  @Command
  fun persisted(invoke: Invoke) = onWorker(invoke) { ops.persisted() }

  @Command
  fun rootInfo(invoke: Invoke) = onWorker(invoke) { ops.rootInfo(it.getString("treeUri")) }

  @Command
  fun query(invoke: Invoke) = onWorker(invoke) { ops.query(it.getString("docUri")) }

  @Command
  fun list(invoke: Invoke) = onWorker(invoke) { ops.list(it.getString("treeUri"), it.getString("docUri")) }

  @Command
  fun openRead(invoke: Invoke) = onWorker(invoke, lost = { ops.closeDetached(it) }) { ops.openRead(it.getString("docUri")) }

  @Command
  fun createFile(invoke: Invoke) = onWorker(invoke) { ops.createFile(it.getString("parentUri"), it.getString("nameEnc")) }

  @Command
  fun createDir(invoke: Invoke) = onWorker(invoke) { ops.createDir(it.getString("parentUri"), it.getString("nameEnc")) }

  @Command
  fun openWrite(invoke: Invoke) = onWorker(invoke, lost = { ops.closeDetached(it) }) { ops.openWrite(it.getString("docUri"), it.getString("mode")) }

  @Command
  fun rename(invoke: Invoke) = onWorker(invoke) { ops.rename(it.getString("docUri"), it.getString("nameEnc")) }

  @Command
  fun move(invoke: Invoke) = onWorker(invoke) {
    ops.move(it.getString("docUri"), it.getString("fromParentUri"), it.getString("toParentUri"))
  }

  @Command
  fun deleteFile(invoke: Invoke) = onWorker(invoke) { ops.deleteFile(it.getString("docUri")) }

  private fun settle(invoke: Invoke, run: (Settler) -> Unit) {
    val settler = Settler({ invoke.resolve(JSObject(it)) }, { invoke.reject(it) })
    try {
      run(settler)
    } catch (error: Throwable) {
      settler.reject(SafTreePolicy.kindFor(error))
    }
  }

  private fun onWorker(invoke: Invoke, lost: ((String) -> Unit)? = null, task: (JSObject) -> String) {
    settle(invoke) { settler ->
      worker.execute { SafTreePolicy.complete({ task(invoke.getArgs()) }, settler, lost) }
    }
  }
}
