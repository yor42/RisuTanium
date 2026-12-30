package io.github.yor42.risutanium

import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

// The one message channel the page reaches the host bridges through (window.__risuTaniumHost).
// It is injected for the app origin only, and a message is acted on only from the app's main
// frame (acceptsBridgeMessage); any other message is dropped without a reply. A message that is
// malformed, or names an unknown bridge or method, is dropped too, because a bad value never
// throws. The effects go to the same bridge instances the separate-object path uses.
//
// onPostMessage and every reply run on the main thread. A take reads the content providers, so it
// runs on a single worker and its reply is posted back to the main thread. A confirm is handled
// on the main thread as it arrives, ahead of any later take's worker job, so a confirm always
// precedes the snapshot of the take that follows it on the same channel.
class HostMessageListener(
  private val appOrigin: String,
  private val gestureInsets: GestureInsetHolder,
  private val ime: ImeStateHolder,
  private val touchExploration: TouchExplorationHolder,
  private val systemBars: SystemBarsBridge,
  private val keepScreenOn: KeepScreenOnBridge,
  private val keepAlive: KeepAliveBridge,
  private val replyNotifications: ReplyNotificationsBridge,
  private val openedFiles: OpenedFilesBridge,
  private val sched: SchedBridge,
  private val remind: RemindBridge,
  private val battery: BatteryBridge,
  // The device-voice generation this listener was built for; a command of an older WebView's listener is dropped.
  private val ttsGeneration: Long
) : WebViewCompat.WebMessageListener {
  private val mainHandler = Handler(Looper.getMainLooper())
  private val takeWorker: ExecutorService = Executors.newSingleThreadExecutor()

  // The vault's policy and worker are shared by every listener of the process; only the reply
  // goes back through this listener's main handler.
  private val vault = VaultRequestRunner(
    VaultService.shared,
    VaultService.shared.worker,
    { mainHandler.post(it) },
    { Log.w(TAG, it) }
  )

  // Main thread only. The latest main-frame channel that subscribed to the inset, and the last
  // value sent on it.
  private var insetReplyProxy: JavaScriptReplyProxy? = null
  private var lastPushedInset: Double? = null

  // Main thread only. The latest main-frame channel that subscribed to the keyboard state, and the
  // last height sent on it (the visible flag follows from the height).
  private var imeReplyProxy: JavaScriptReplyProxy? = null
  private var lastPushedIme: Double? = null

  // Main thread only. The latest main-frame channel that subscribed to touch exploration, and the
  // last value sent on it.
  private var touchReplyProxy: JavaScriptReplyProxy? = null
  private var lastPushedTouch: Boolean? = null

  override fun onPostMessage(
    view: WebView,
    message: WebMessageCompat,
    sourceOrigin: Uri,
    isMainFrame: Boolean,
    replyProxy: JavaScriptReplyProxy
  ) {
    if (!acceptsBridgeMessage(isMainFrame, sourceOrigin.toString(), appOrigin)) return
    try {
      dispatch(message, replyProxy)
    } catch (error: Exception) {
      // The class name only: the exception text can quote the message, which may hold a key.
      Log.w(TAG, droppedMessageLog(error))
    }
  }

  // The inset listener calls this after it updates the holder; the value is sent only when it
  // changed since the last send.
  fun pushGestureInset(value: Double) {
    val proxy = insetReplyProxy ?: return
    if (lastPushedInset == value) return
    sendInset(proxy, value)
  }

  private fun sendInset(proxy: JavaScriptReplyProxy, value: Double) {
    try {
      proxy.postMessage(encodeInsetEvent(value))
      lastPushedInset = value
    } catch (error: Exception) {
      Log.w(TAG, "inset push failed", error)
      if (insetReplyProxy === proxy) insetReplyProxy = null
    }
  }

  // The inset listener calls this after it updates the holder; the state is sent only when the
  // height changed since the last send.
  fun pushIme(heightDp: Double) {
    val proxy = imeReplyProxy ?: return
    if (lastPushedIme == heightDp) return
    sendIme(proxy, heightDp)
  }

  private fun sendIme(proxy: JavaScriptReplyProxy, heightDp: Double) {
    try {
      proxy.postMessage(encodeImeEvent(heightDp > 0.0, heightDp))
      lastPushedIme = heightDp
    } catch (error: Exception) {
      Log.w(TAG, "ime push failed", error)
      if (imeReplyProxy === proxy) imeReplyProxy = null
    }
  }

  // The accessibility listener calls this after it updates the holder; the value is sent only when
  // it changed since the last send.
  fun pushTouchExploration(enabled: Boolean) {
    val proxy = touchReplyProxy ?: return
    if (lastPushedTouch == enabled) return
    sendTouchExploration(proxy, enabled)
  }

  private fun sendTouchExploration(proxy: JavaScriptReplyProxy, enabled: Boolean) {
    try {
      proxy.postMessage(encodeTouchExplorationEvent(enabled))
      lastPushedTouch = enabled
    } catch (error: Exception) {
      Log.w(TAG, "touch exploration push failed", error)
      if (touchReplyProxy === proxy) touchReplyProxy = null
    }
  }

  private fun dispatch(message: WebMessageCompat, replyProxy: JavaScriptReplyProxy) {
    if (message.type == WebMessageCompat.TYPE_ARRAY_BUFFER) {
      stage(message, replyProxy)
      return
    }
    if (message.type != WebMessageCompat.TYPE_STRING) return
    val text = message.data ?: return
    val request = JSONObject(text)
    val bridge = request.opt("bridge") as? String ?: return
    val method = request.opt("method") as? String ?: return
    val args = request.opt("args") as? JSONArray ?: return
    val id = request.opt("id").takeUnless { it === JSONObject.NULL }
    val command = toCommand(bridge, method, copyOf(args), id) ?: return
    run(command, replyProxy)
  }

  // The binary stage (#1696, #1709). Without the native export the frame is dropped
  // unread and nothing replies. Otherwise the bytes go to Rust unparsed and the ack answers on the
  // main thread. A throwing read or export is turned into a status by stageOnce.
  private fun stage(message: WebMessageCompat, replyProxy: JavaScriptReplyProxy) {
    if (!NativeStreams.stageAvailableOrFalse) return
    reply(replyProxy, stageOnce({ message.arrayBuffer }, NativeStreams::stageChunk, System::nanoTime))
  }

  // JSON null becomes Kotlin null; nested values stay as org.json objects, which toCommand rejects.
  private fun copyOf(args: JSONArray): List<Any?> {
    val copy = ArrayList<Any?>(args.length())
    for (index in 0 until args.length()) {
      val value = args.opt(index)
      copy.add(if (value === JSONObject.NULL) null else value)
    }
    return copy
  }

  private fun run(command: BridgeCommand, replyProxy: JavaScriptReplyProxy) {
    when (command) {
      is BridgeCommand.SubscribeGestureInset -> {
        insetReplyProxy = replyProxy
        sendInset(replyProxy, gestureInsets.leftDp)
      }
      is BridgeCommand.SubscribeIme -> {
        imeReplyProxy = replyProxy
        sendIme(replyProxy, ime.heightDp)
      }
      is BridgeCommand.SubscribeTouchExploration -> {
        touchReplyProxy = replyProxy
        sendTouchExploration(replyProxy, touchExploration.enabled)
      }
      is BridgeCommand.SetBackground -> systemBars.setBackground(command.red, command.green, command.blue)
      is BridgeCommand.SetKeepScreenOn -> keepScreenOn.set(command.on)
      is BridgeCommand.KeepAliveStart -> keepAlive.start(command.title, command.stopLabel)
      is BridgeCommand.KeepAliveUpdate -> keepAlive.update(command.title, command.stopLabel)
      is BridgeCommand.KeepAliveStop -> keepAlive.stop()
      is BridgeCommand.KeepAliveStopAfter -> keepAlive.stopAfter(command.ms)
      is BridgeCommand.KeepAliveStartState -> keepAlive.startState(command.json)
      is BridgeCommand.KeepAliveUpdateState -> keepAlive.updateState(command.json)
      is BridgeCommand.KeepAliveStopAfterWithOutcome -> keepAlive.stopAfterWithOutcome(command.ms, command.json)
      is BridgeCommand.KeepAliveRequestNotificationPermissionOnce -> keepAlive.requestNotificationPermissionOnce()
      is BridgeCommand.KeepAliveRequestOpenTarget -> keepAlive.requestOpenTarget()
      is BridgeCommand.KeepAliveRequestLaunchOptions -> keepAlive.requestLaunchOptions()
      is BridgeCommand.ReplyNotificationsRefresh -> replyNotifications.refresh()
      is BridgeCommand.ReplyNotificationsEnable -> replyNotifications.enable()
      is BridgeCommand.ReplyNotificationsDisable -> replyNotifications.disable()
      is BridgeCommand.ReplyNotificationsOpenSettings -> replyNotifications.openNotificationSettings()
      is BridgeCommand.ReplyNotificationsNotify ->
        replyNotifications.notify(command.key, command.title, command.body, command.silent)
      is BridgeCommand.ReplyNotificationsNotifyState -> replyNotifications.notifyState(command.json)
      is BridgeCommand.ReplyNotificationsArmNative -> replyNotifications.armNative(command.token, command.json)
      is BridgeCommand.ReplyNotificationsCancel -> replyNotifications.cancel(command.key)
      is BridgeCommand.OpenedFilesConfirm -> openedFiles.confirm(command.through)
      is BridgeCommand.OpenedFilesMalformedTake -> reply(replyProxy, encodeTakeReply(command.id, "[]", 0))
      is BridgeCommand.OpenedFilesTake -> take(command.id, replyProxy)
      is BridgeCommand.ImportPickArm -> ImportPick.capture.arm(command.token)
      is BridgeCommand.ImportPickTake -> reply(replyProxy, encodeImportPickReply(command.id, ImportPick.capture.take(command.token)))
      is BridgeCommand.ImportPickMalformedTake -> reply(replyProxy, encodeImportPickReply(command.id, null))
      is BridgeCommand.ImportPickTakeAll ->
        reply(replyProxy, encodeImportPickAllReply(command.id, ImportPick.capture.takeAll(command.token)))
      is BridgeCommand.ImportPickMalformedTakeAll -> reply(replyProxy, encodeImportPickAllReply(command.id, emptyList()))
      is BridgeCommand.VaultAvailable -> vault.run(command) { reply(replyProxy, it) }
      is BridgeCommand.VaultWrap -> vault.run(command) { reply(replyProxy, it) }
      is BridgeCommand.VaultUnwrap -> vault.run(command) { reply(replyProxy, it) }
      is BridgeCommand.KeyVaultMalformed -> vault.run(command) { reply(replyProxy, it) }
      is BridgeCommand.AppUpdateCheck ->
        appUpdate(command.id, "check", replyProxy) { service, deliver -> service.check(command.id, deliver) }
      is BridgeCommand.AppUpdateInstallPermission ->
        appUpdate(command.id, "installPermission", replyProxy) { service, deliver -> service.installPermission(command.id, deliver) }
      is BridgeCommand.AppUpdateOpenInstallSettings ->
        appUpdate(command.id, "openInstallSettings", replyProxy) { service, deliver -> service.openInstallSettings(command.id, deliver) }
      is BridgeCommand.AppUpdateInstall ->
        appUpdate(command.id, "install", replyProxy) { service, deliver ->
          service.install(command.id, command.url, command.size, command.versionCode, deliver)
        }
      is BridgeCommand.AppUpdateCancel -> AppUpdateService.shared.cancel()
      is BridgeCommand.AppUpdateMalformed ->
        reply(replyProxy, encodeUpdateReply(command.id, command.method, UpdateReply.Failure(UpdateErrorCode.OTHER)))
      // The work runs on the sched worker; the answer is posted back to the main thread.
      is BridgeCommand.SchedCommand -> sched.run(command) { answer -> mainHandler.post { reply(replyProxy, answer) } }
      // The work runs on the reminder worker; the answer is posted back to the main thread.
      is BridgeCommand.RemindCommand -> remind.run(command) { answer -> mainHandler.post { reply(replyProxy, answer) } }
      is BridgeCommand.BatteryCommand -> battery.run(command) { reply(replyProxy, it) }
      // The device voice answers each event to the proxy that spoke it, so the proxy of this message is handed over.
      is BridgeCommand.TtsCommand -> TtsHost.shared.handle(ttsGeneration, replyProxy, command)
    }
  }

  // The update service is one per process and answers on the main thread. A throw before the
  // request's terminal reply is answered with an `other` error, so the page's request never waits.
  private fun appUpdate(
    id: Int,
    method: String,
    replyProxy: JavaScriptReplyProxy,
    call: (AppUpdateService, (String) -> Unit) -> Unit
  ) {
    guardedRequest(id, method, { reply(replyProxy, it) }, { Log.w(TAG, it) }) { deliver ->
      call(AppUpdateService.shared, deliver)
    }
  }

  private fun take(id: Int, replyProxy: JavaScriptReplyProxy) {
    takeWorker.execute {
      // A failing provider still gets a reply, with nothing in it and nothing held.
      var answer = encodeTakeReply(id, "[]", 0)
      try {
        val held = openedFiles.takeHeld()
        answer = encodeTakeReply(id, held.json, held.through)
      } catch (error: Exception) {
        Log.w(TAG, "opened files take failed", error)
      }
      mainHandler.post { reply(replyProxy, answer) }
    }
  }

  private fun reply(replyProxy: JavaScriptReplyProxy, answer: String) {
    try {
      replyProxy.postMessage(answer)
    } catch (error: Exception) {
      Log.w(TAG, "host reply failed: ${error.javaClass.name}")
    }
  }

  private companion object {
    const val TAG = "HostMessageListener"
  }
}
